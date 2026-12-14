'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { Trash2, Plus, Minus, ShoppingBag, ArrowRight, Sparkles, Shield, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useCartStore, type CartAdjustment } from '@/lib/store';
import { useMounted } from '@/lib/use-mounted';
import { MAX_QUANTITY_PER_LINE } from '@/lib/order-limits';
import { promoOrderDiscount, promoUnitPrice } from '@/lib/promo';
import { usePromo } from '@/components/promo/promo-provider';

export default function CartPage() {
  const router = useRouter();
  const { items, removeItem, updateQuantity, getTotalPrice, getTotalItems, clearCart } = useCartStore();
  const applyServerCheck = useCartStore((state) => state.applyServerCheck);
  const coupon = useCartStore((state) => state.coupon);
  const applyCoupon = useCartStore((state) => state.applyCoupon);
  const clearCoupon = useCartStore((state) => state.clearCoupon);
  const [adjustments, setAdjustments] = useState<CartAdjustment[]>([]);
  const [couponInput, setCouponInput] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const autoPromo = usePromo();
  const mounted = useMounted();
  const hasRefreshed = useRef(false);

  // Refresh the cart against live prices and stock once, when the page opens.
  //
  // The cart is persisted in localStorage, so it can be days old. Correcting it here
  // means the customer sees the true total on this page rather than discovering a
  // different amount on the payment page.
  useEffect(() => {
    if (hasRefreshed.current) return;

    const current = useCartStore.getState().items;
    if (current.length === 0) return;

    hasRefreshed.current = true;

    axios
      .post('/api/cart/validate', {
        items: current.map((item) => ({
          product_id: item.productId,
          quantity: item.quantity,
        })),
      })
      .then((response) => {
        const lines = response.data?.lines;
        if (Array.isArray(lines) && lines.length > 0) {
          setAdjustments(applyServerCheck(lines));
        }
      })
      .catch((error) => {
        // A failed refresh must not block the cart: the server re-prices
        // authoritatively at checkout anyway.
        console.error('Cart refresh failed:', error);
      });
  }, [applyServerCheck]);

  const handleCheckout = () => router.push('/checkout');

  const subtotal = getTotalPrice();
  // Preview only - the server re-resolves the code and recomputes this figure at
  // checkout, so a stale or edited coupon cannot change what is actually charged.
  // While the site-wide promo runs, coupon codes are not accepted (the server
  // rejects them too); the promo comes off per unit, matching the sale prices.
  const discount = autoPromo
    ? promoOrderDiscount(items, autoPromo.percent)
    : coupon
      ? promoOrderDiscount(items, coupon.percent)
      : 0;
  const unitPrice = (price: number) =>
    autoPromo ? promoUnitPrice(price, autoPromo.percent) : price;
  const orderTotal = Number((subtotal - discount).toFixed(2));

  const applyCode = async () => {
    const code = couponInput.trim();
    if (!code) return;
    setCouponBusy(true);
    setCouponError(null);
    try {
      const res = await axios.post('/api/coupon/validate', { code });
      if (res.data?.valid) {
        applyCoupon({ code: res.data.code, percent: Number(res.data.percent) });
        setCouponInput('');
      } else {
        setCouponError('That code is invalid or has expired.');
      }
    } catch {
      setCouponError('Could not check that code right now. Please try again.');
    } finally {
      setCouponBusy(false);
    }
  };

  const adjustmentMessage = (adjustment: CartAdjustment) => {
    switch (adjustment.type) {
      case 'removed':
        return `${adjustment.name} is no longer available and has been removed.`;
      case 'quantity_reduced':
        return `Only ${adjustment.newQuantity} of ${adjustment.name} left — your quantity was reduced from ${adjustment.oldQuantity}.`;
      case 'price_changed':
        return `The price of ${adjustment.name} changed from GH₵${adjustment.oldPrice?.toFixed(2)} to GH₵${adjustment.newPrice?.toFixed(2)}.`;
    }
  };

  // The persisted cart is empty during SSR and the first client render even when
  // localStorage has items, so render a neutral skeleton until mounted - rendering
  // the real cart (or the empty state) now would mismatch the server HTML.
  if (!mounted) {
    return (
      <div className="min-h-screen py-12 px-4 sm:px-6 lg:px-8 bg-background">
        <div className="max-w-7xl mx-auto">
          <h1 className="text-2xl md:text-3xl font-bold text-foreground mb-8">Your Cart</h1>
          <div className="animate-pulse space-y-6" aria-hidden="true">
            {[0, 1].map((i) => (
              <div key={i} className="bg-surface rounded-2xl border border-border p-6 flex gap-6">
                <div className="w-28 h-28 bg-muted rounded-2xl" />
                <div className="flex-1 space-y-3 py-2">
                  <div className="h-5 bg-muted rounded w-1/3" />
                  <div className="h-6 bg-muted rounded w-1/4" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center py-12 px-4 bg-background">
        <Card className="max-w-md w-full text-center p-12">
          <CardContent className="p-0">
            <div className="w-24 h-24 mx-auto mb-6 bg-primary/10 rounded-full flex items-center justify-center">
              <ShoppingBag className="w-12 h-12 text-primary" />
            </div>
            <h2 className="text-3xl font-bold mb-3 text-foreground">Your cart is empty</h2>
            <p className="text-gray-600 mb-8">Add some products to get started on your shopping journey.</p>
            <Button onClick={() => router.push('/products')} size="lg">
              Browse Products
              <ArrowRight className="ml-2 w-5 h-5" />
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen py-12 px-4 sm:px-6 lg:px-8 bg-background">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-12">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-primary uppercase tracking-widest mb-3">
            <Sparkles className="w-4 h-4" />
            Shopping Cart
          </span>
          <h1 className="text-2xl md:text-3xl font-bold text-foreground mb-4">
            Your Cart ({getTotalItems()} {getTotalItems() === 1 ? 'item' : 'items'})
          </h1>
          <p className="text-gray-600">Review your items before checkout.</p>
        </div>

        {/* Anything the refresh changed, stated plainly. A silent correction would be
            just as confusing as the stale price it replaced. */}
        {adjustments.length > 0 && (
          <div className="mb-8 p-5 bg-amber-50 border border-amber-200 rounded-2xl">
            <div className="flex items-center gap-2 mb-2">
              <Info className="w-4 h-4 text-amber-700" />
              <p className="font-semibold text-amber-900">Your cart was updated</p>
            </div>
            <ul className="space-y-1 text-sm text-amber-800">
              {adjustments.map((adjustment, index) => (
                <li key={`${adjustment.name}-${adjustment.type}-${index}`}>
                  {adjustmentMessage(adjustment)}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Cart Items */}
          <div className="lg:col-span-2 space-y-6">
            {items.map((item) => (
              <Card key={item.id} className="overflow-hidden hover:border-primary/20 transition-colors">
                <CardContent className="p-6">
                  <div className="flex gap-6">
                    <div className="relative w-28 h-28 bg-muted rounded-2xl flex items-center justify-center flex-shrink-0 overflow-hidden">
                      {item.image ? (
                        <Image src={item.image} alt={item.name} fill unoptimized sizes="112px" className="object-cover" />
                      ) : (
                        <ShoppingBag className="w-12 h-12 text-gray-300" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <h3 className="font-bold text-xl mb-2 text-foreground line-clamp-1">{item.name}</h3>
                      <p className="text-primary font-bold text-2xl mb-4">
                        GH₵{unitPrice(item.price).toFixed(2)}
                        {autoPromo && (
                          <span className="ml-2 text-sm font-normal text-gray-400">
                            Was <span className="line-through">GH₵{item.price.toFixed(2)}</span>
                          </span>
                        )}
                      </p>

                      <div className="flex items-center gap-4">
                        <div className="flex items-center bg-muted rounded-full overflow-hidden border border-border">
                          <button
                            onClick={() => updateQuantity(item.productId, item.quantity - 1)}
                            className="px-4 py-2.5 hover:bg-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            disabled={item.quantity <= 1}
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="px-4 py-2 font-bold text-lg min-w-[50px] text-center">{item.quantity}</span>
                          <button
                            onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                            className="px-4 py-2.5 hover:bg-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            disabled={item.quantity >= MAX_QUANTITY_PER_LINE}
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                        {item.quantity >= MAX_QUANTITY_PER_LINE && (
                          <p className="text-xs text-gray-500 mt-1">
                            Maximum {MAX_QUANTITY_PER_LINE} per order
                          </p>
                        )}

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => removeItem(item.productId)}
                          className="text-red-500 hover:text-red-600 hover:bg-red-50 rounded-full p-2.5"
                        >
                          <Trash2 className="w-5 h-5" />
                        </Button>
                      </div>
                    </div>

                    <div className="text-right flex flex-col justify-center hidden sm:flex">
                      <p className="text-sm text-gray-500 mb-1">Subtotal</p>
                      <p className="text-2xl font-bold text-foreground">GH₵{(unitPrice(item.price) * item.quantity).toFixed(2)}</p>
                      {autoPromo && (
                        <p className="text-sm text-gray-400">
                          Was <span className="line-through">GH₵{(item.price * item.quantity).toFixed(2)}</span>
                        </p>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}

            <Button
              variant="outline"
              onClick={clearCart}
              className="w-full border-red-200 text-red-600 hover:bg-red-50 hover:border-red-300 rounded-full py-3"
            >
              <Trash2 className="w-4 h-4 mr-2" />
              Clear Cart
            </Button>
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
                    <span>
                      {autoPromo ? 'Original price' : 'Subtotal'} ({getTotalItems()} {getTotalItems() === 1 ? 'item' : 'items'})
                    </span>
                    <span className="font-semibold text-foreground">GH₵{subtotal.toFixed(2)}</span>
                  </div>

                  {/* Auto promo + coupon box - the discount shown is a preview;
                      the server re-resolves and recomputes it at checkout. */}
                  {autoPromo ? (
                    <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-3">
                      <p className="text-sm font-semibold text-green-800">
                        {autoPromo.label} &mdash; {autoPromo.percent}% off applied
                      </p>
                      <p className="text-xs text-green-700">-GH₵{discount.toFixed(2)}</p>
                      <p className="text-xs text-green-700 mt-1">
                        Coupon codes cannot be combined with this offer.
                      </p>
                    </div>
                  ) : coupon ? (
                    <div className="flex items-center justify-between bg-green-50 border border-green-200 rounded-xl px-4 py-3">
                      <div>
                        <p className="text-sm font-semibold text-green-800">
                          {coupon.code} applied &mdash; {coupon.percent}% off
                        </p>
                        <p className="text-xs text-green-700">-GH₵{discount.toFixed(2)}</p>
                      </div>
                      <button
                        onClick={clearCoupon}
                        className="text-xs text-green-700 underline hover:text-green-900"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={couponInput}
                          onChange={(e) => setCouponInput(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && applyCode()}
                          placeholder="Coupon code"
                          className="flex-1 px-4 py-2.5 rounded-xl border border-border bg-surface text-sm focus:outline-none focus:border-primary focus:ring-4 focus:ring-primary/10 uppercase"
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={applyCode}
                          disabled={couponBusy || !couponInput.trim()}
                        >
                          {couponBusy ? 'Checking...' : 'Apply'}
                        </Button>
                      </div>
                      {couponError && (
                        <p className="text-xs text-red-600 mt-2">{couponError}</p>
                      )}
                    </div>
                  )}

                  <div className="flex justify-between text-gray-600">
                    <span>Delivery</span>
                    <span className="text-secondary font-medium text-right">Communicated after your order</span>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>Tax</span>
                    <span className="text-secondary font-medium">Included</span>
                  </div>
                  <div className="border-t border-border pt-4">
                    {/* This is also the total charged online: no delivery fee is added
                        at checkout because it is communicated after the order. */}
                    <div className="flex justify-between text-2xl font-bold text-foreground">
                      <span>Total</span>
                      <span className="text-primary">GH₵{orderTotal.toFixed(2)}</span>
                    </div>
                    <p className="text-xs text-gray-500 mt-2">
                      Delivery is not included in this total. We will communicate
                      the delivery fee to you after your order is placed.
                    </p>
                  </div>
                </div>

                <Button size="lg" onClick={handleCheckout} className="w-full">
                  Proceed to Checkout
                  <ArrowRight className="ml-2 w-5 h-5" />
                </Button>

                <div className="mt-6 p-4 bg-primary/5 rounded-2xl border border-primary/10">
                  <div className="flex items-center justify-center gap-2 text-sm text-gray-700">
                    <Shield className="w-4 h-4 text-secondary" />
                    <span>Secure checkout powered by Paystack</span>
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
