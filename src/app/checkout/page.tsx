'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { Lock, Loader2, Sparkles, Shield, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useCartStore } from '@/lib/store';
import { useMounted } from '@/lib/use-mounted';
import { paymentApi } from '@/lib/api-client';
import { apiError } from '@/lib/errors';
import { GHANA_REGIONS, getDeliveryInfo, validateShipping } from '@/lib/shipping';
import { COUNTRIES, HOME_COUNTRY, countryName } from '@/lib/countries';

export default function CheckoutPage() {
  const router = useRouter();
  const { items, getTotalPrice, getTotalItems, coupon, clearCoupon } = useCartStore();
  const mounted = useMounted();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoPromo, setAutoPromo] = useState<{ percent: number; label: string } | null>(null);

  const [formData, setFormData] = useState({
    email: '',
    phone: '',
    fullName: '',
    country: HOME_COUNTRY,
    address: '',
    city: '',
    state: '',
    // GhanaPost GPS digital address (e.g. GA-183-4290). This is what couriers in Ghana
    // actually navigate by; a postal code is meaningless here.
    gpsAddress: '',
    // Postal / ZIP code, for destinations outside Ghana only.
    postalCode: '',
    landmark: '',
  });

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    const { name, value } = e.target;
    // A region picked for one country means nothing in another, so switching country
    // clears it rather than carrying a Ghana region onto a foreign address.
    setFormData(prev => ({ ...prev, [name]: value, ...(name === 'country' ? { state: '' } : {}) }));
  };

  const isDomestic = formData.country === HOME_COUNTRY;

  // No delivery fee is charged online: within Ghana the rider collects their own fee
  // from the customer in person on delivery, and international shipping is quoted
  // after the order. The zone lookup only drives the estimate shown here; the order
  // total charged through Paystack is the subtotal alone.
  // Site-wide promo status - public info, preview only.
  useEffect(() => {
    axios
      .get('/api/coupon/validate')
      .then((res) => res.data?.active && setAutoPromo(res.data))
      .catch(() => {});
  }, []);

  const subtotal = getTotalPrice();
  const shipping = getDeliveryInfo(formData.state, formData.country);
  // Preview only - the server re-resolves the code and recomputes this figure
  // against live PayGlobe prices at initiation. A coupon takes precedence over
  // the auto promo; they never stack.
  const discount = coupon
    ? Number(((subtotal * coupon.percent) / 100).toFixed(2))
    : autoPromo
      ? Number(((subtotal * autoPromo.percent) / 100).toFixed(2))
      : 0;
  const orderTotal = subtotal - discount;

  const handleCheckout = async () => {
    setLoading(true);
    setError(null);

    if (!formData.email.trim() || !formData.fullName.trim()) {
      setError('Please fill in all customer and delivery details.');
      setLoading(false);
      return;
    }

    // The GPS code, landmark and (abroad) the country name travel with the street
    // address because that is what the person handling the parcel needs to read in
    // one place.
    const gps = formData.gpsAddress.trim();
    const shippingCheck = validateShipping({
      country: formData.country,
      address: [
        formData.address.trim(),
        isDomestic && gps ? `GPS: ${gps}` : '',
        formData.landmark.trim() ? `Landmark: ${formData.landmark.trim()}` : '',
        isDomestic ? '' : `Country: ${countryName(formData.country)}`,
      ]
        .filter(Boolean)
        .join(' | '),
      city: formData.city,
      state: formData.state,
      // Ghana's "postal code" is the GhanaPost GPS code; elsewhere it is the real
      // postal / ZIP code, which is optional because many countries have none.
      postalCode: isDomestic ? gps : formData.postalCode,
      phone: formData.phone,
    });
    // Same rules the server enforces, checked here first so the customer gets the
    // message without a round trip.
    if (!shippingCheck.ok || !formData.address.trim()) {
      setError(shippingCheck.ok ? 'Please provide your street address.' : shippingCheck.error);
      setLoading(false);
      return;
    }
    const destination = shippingCheck.value;

    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';

      const paymentResponse = await paymentApi.initiatePaystack({
        email: formData.email,
        callback_url: `${origin}/checkout/success`,
        customer_name: formData.fullName,
        customer_phone: formData.phone,
        shipping_address: destination.address,
        shipping_city: destination.city,
        shipping_state: destination.state,
        shipping_postal_code: destination.postalCode,
        shipping_country: destination.country,
        shipping_phone: destination.phone,
        // Sent as a hint only; initiate re-validates the code and rejects the
        // checkout if it is unknown or expired rather than charging full price.
        coupon: coupon?.code,
        items: items.map(item => ({
          product_id: item.productId,
          quantity: item.quantity,
        })),
      });

      if (paymentResponse.authorization_url && typeof window !== 'undefined') {
        window.location.href = paymentResponse.authorization_url;
      } else {
        throw new Error('Invalid payment response from Paystack');
      }
    } catch (err) {
      console.error('Checkout error:', err);

      // A 409 means an item sold out while this cart was open. The customer has NOT
      // been charged, and telling them exactly what happened is far better than a
      // generic failure that makes them wonder whether their money left.
      if (axios.isAxiosError(err) && err.response?.status === 409) {
        const data = err.response.data as { error?: string };
        setError(
          `${data?.error || 'An item in your cart just sold out.'} ` +
            `You have not been charged. Please adjust your cart and try again.`
        );
      } else if (axios.isAxiosError(err) && err.response?.status === 429) {
        // Throttled. Say how long to wait, otherwise the customer just keeps clicking
        // and digs the hole deeper.
        const data = err.response.data as { retry_after?: number };
        const seconds = Number(data?.retry_after) || 60;
        const wait =
          seconds >= 60
            ? `${Math.ceil(seconds / 60)} minute${Math.ceil(seconds / 60) === 1 ? '' : 's'}`
            : `${seconds} seconds`;
        setError(
          `Too many checkout attempts from this connection. You have not been charged. ` +
            `Please wait about ${wait} and try again, or contact us at info@abessentiagh.com.`
        );
      } else {
        setError(
          apiError(
            err,
            'We could not start your payment. You have not been charged. Please try again.'
          )
        );
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mounted && items.length === 0) {
      router.push('/cart');
    }
  }, [items, router, mounted]);

  // The persisted cart is empty during SSR and the first client render even when
  // localStorage has items, so render a neutral loader until mounted - rendering
  // the form now would mismatch the server HTML (hydration error).
  if (!mounted) {
    return (
      <div className="min-h-screen flex items-center justify-center py-12 px-4 bg-background">
        <Loader2 className="h-8 w-8 text-primary animate-spin" />
      </div>
    );
  }

  if (items.length === 0) {
    return null;
  }

  return (
    <div className="min-h-screen py-12 px-4 sm:px-6 lg:px-8 bg-background">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-12">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-primary uppercase tracking-widest mb-3">
            <Sparkles className="w-4 h-4" />
            Secure Checkout
          </span>
          <h1 className="text-2xl md:text-3xl font-bold text-foreground mb-4">
            Complete Your Order
          </h1>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Checkout Form */}
          <div className="lg:col-span-2 space-y-6">
            <Card className="border-primary/10">
              <CardContent className="p-8">
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-12 h-12 bg-gradient-to-br from-primary to-secondary rounded-2xl flex items-center justify-center shadow-lg shadow-primary/20">
                    <User className="w-6 h-6 text-white" />
                  </div>
                  <h2 className="text-2xl font-bold text-foreground">Customer & Shipping Details</h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Full Name</label>
                    <input
                      type="text"
                      name="fullName"
                      value={formData.fullName}
                      onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                      placeholder="Enter your full name"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
                    <input
                      type="email"
                      name="email"
                      value={formData.email}
                      onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                      placeholder="Enter your email address"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Phone</label>
                    <input
                      type="tel"
                      name="phone"
                      value={formData.phone}
                      onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                      placeholder="Enter your phone number"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Country</label>
                    <select
                      name="country"
                      value={formData.country}
                      onChange={handleInputChange}
                      autoComplete="country"
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all bg-white"
                    >
                      {COUNTRIES.map((country) => (
                        <option key={country.code} value={country.code}>
                          {country.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Address</label>
                    <input
                      type="text"
                      name="address"
                      value={formData.address}
                      onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                      placeholder="Enter your street address"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">City</label>
                    <input
                      type="text"
                      name="city"
                      value={formData.city}
                      onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                      placeholder="Enter your city"
                    />
                  </div>
                  {isDomestic ? (
                    <>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Region</label>
                        <select
                          name="state"
                          value={formData.state}
                          onChange={handleInputChange}
                          className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all bg-white"
                        >
                          <option value="">Select your region</option>
                          {GHANA_REGIONS.map((region) => (
                            <option key={region.name} value={region.name}>
                              {region.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          GhanaPost GPS Address
                        </label>
                        <input
                          type="text"
                          name="gpsAddress"
                          value={formData.gpsAddress}
                          onChange={handleInputChange}
                          className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                          placeholder="e.g. GA-183-4290"
                          required
                        />
                        <p className="text-xs text-gray-500 mt-1">
                          Required — our couriers navigate by this code. Check the GhanaPostGPS app if you are unsure of yours.
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          State / Province / Region
                        </label>
                        <input
                          type="text"
                          name="state"
                          value={formData.state}
                          onChange={handleInputChange}
                          maxLength={100}
                          className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                          placeholder="Enter your state, province or region"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Postal / ZIP Code{' '}
                          <span className="text-gray-400 font-normal">(optional)</span>
                        </label>
                        <input
                          type="text"
                          name="postalCode"
                          value={formData.postalCode}
                          onChange={handleInputChange}
                          maxLength={20}
                          className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                          placeholder="Enter your postal code, if you have one"
                        />
                      </div>
                    </>
                  )}
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Nearest Landmark{' '}
                      <span className="text-gray-400 font-normal">(optional)</span>
                    </label>
                    <input
                      type="text"
                      name="landmark"
                      value={formData.landmark}
                      onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                      placeholder="e.g. Behind Melcom, near Shell filling station"
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-secondary/10">
              <CardContent className="p-8">
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-12 h-12 bg-gradient-to-br from-secondary to-secondary-dark rounded-2xl flex items-center justify-center shadow-lg shadow-secondary/20">
                    <Shield className="w-6 h-6 text-white" />
                  </div>
                  <h2 className="text-2xl font-bold text-foreground">Order Items ({getTotalItems()})</h2>
                </div>
                <div className="space-y-4">
                  {items.map((item) => (
                    <div key={item.id} className="flex justify-between items-center py-4 border-b border-border last:border-0">
                      <div>
                        <p className="font-bold text-lg text-foreground">{item.name}</p>
                        <p className="text-sm text-gray-600">Quantity: {item.quantity}</p>
                      </div>
                      <p className="text-xl font-bold text-primary">GH₵{(item.price * item.quantity).toFixed(2)}</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {error && (
              <div className="p-6 bg-red-50 border border-red-200 rounded-2xl text-red-700">
                {error}
              </div>
            )}
          </div>

          {/* Order Summary */}
          <div className="lg:col-span-1">
            <Card className="sticky top-24 border-primary/10">
              <CardContent className="p-8">
                <div className="flex items-center gap-2 mb-6">
                  <Shield className="w-5 h-5 text-secondary" />
                  <h2 className="text-xl font-bold text-foreground">Order Summary</h2>
                </div>

                <div className="space-y-4 mb-6">
                  <div className="flex justify-between text-gray-600">
                    <span>Subtotal ({getTotalItems()} {getTotalItems() === 1 ? 'item' : 'items'})</span>
                    <span className="font-semibold text-foreground">GH₵{subtotal.toFixed(2)}</span>
                  </div>
                  {coupon && discount > 0 && (
                    <div className="flex justify-between items-center text-green-700">
                      <span className="flex items-center gap-2">
                        Coupon {coupon.code} ({coupon.percent}% off)
                        <button
                          type="button"
                          onClick={clearCoupon}
                          className="text-xs text-gray-400 hover:text-gray-600 underline underline-offset-2"
                        >
                          remove
                        </button>
                      </span>
                      <span>-GH₵{discount.toFixed(2)}</span>
                    </div>
                  )}
                  {!coupon && autoPromo && discount > 0 && (
                    <div className="flex justify-between text-green-700">
                      <span>{autoPromo.label} ({autoPromo.percent}% off)</span>
                      <span>-GH₵{discount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-gray-600">
                    <span>
                      Delivery
                      {formData.state && (
                        <span className="block text-xs text-gray-500">
                          {shipping.label} &middot; {shipping.estimate}
                        </span>
                      )}
                    </span>
                    {!isDomestic ? (
                      <span className="text-secondary font-medium text-right">
                        Quoted after order
                      </span>
                    ) : !formData.state ? (
                      <span className="text-gray-400 text-sm">Select a region</span>
                    ) : (
                      <span className="text-secondary font-medium text-right">
                        Paid to rider
                      </span>
                    )}
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>Tax</span>
                    <span className="text-secondary font-medium">Included</span>
                  </div>

                  {/* The customer must know a rider fee exists and is settled at the
                      door, but the amount is the rider's own - merchant policy is not
                      to publish a figure, so none is shown. */}
                  <p className="text-xs text-gray-500 bg-secondary/5 rounded-xl p-3">
                    {isDomestic
                      ? 'No delivery charge is added to this payment. You pay the delivery fee directly to the rider when your order arrives.'
                      : 'International shipping is not included in this payment. We will contact you with the shipping cost before your order is dispatched.'}
                  </p>

                  <div className="border-t border-border pt-4">
                    <div className="flex justify-between text-2xl font-bold text-foreground">
                      <span>Total</span>
                      <span className="text-primary">GH₵{orderTotal.toFixed(2)}</span>
                    </div>
                  </div>
                </div>

                <Button
                  size="lg"
                  onClick={handleCheckout}
                  disabled={loading}
                  className="w-full"
                >
                  {loading ? (
                    <>
                      <Loader2 className="mr-2 w-5 h-5 animate-spin" />
                      Processing...
                    </>
                  ) : (
                    <>
                      <Lock className="mr-2 w-5 h-5" />
                      Pay with Paystack
                    </>
                  )}
                </Button>

                <div className="mt-6 p-4 bg-primary/5 rounded-2xl border border-primary/10">
                  <div className="flex items-center justify-center gap-2 text-sm text-gray-700">
                    <Shield className="w-4 h-4 text-secondary" />
                    <span>Secure SSL encryption via Paystack</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
