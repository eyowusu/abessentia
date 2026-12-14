import { NextRequest, NextResponse } from 'next/server';
import axios from 'axios';
import { randomUUID } from 'crypto';
import {
  priceOrder,
  reserveStock,
  releaseStock,
  StockUnavailableError,
  type OrderItemInput,
} from '@/lib/server/payglobe';
import { initializeTransaction, type PaystackOrderMetadata } from '@/lib/server/paystack';
import { resolveCallbackUrl, withQueryParam } from '@/lib/server/site';
import { getDeliveryInfo, validateShipping, SHIPPING_LIMITS } from '@/lib/shipping';
import { EMAIL_RE } from '@/lib/validation';
import { resolveAutoPromo, resolveCoupon } from '@/lib/server/coupons';
import { promoOrderDiscount } from '@/lib/promo';
import { OrderLimitError } from '@/lib/order-limits';
import { RATE_LIMITS, rateLimit, rateLimitedResponse } from '@/lib/server/rate-limit';

/**
 * Initialize a Paystack payment for an AB Essentia order.
 *
 * The order total is computed AUTHORITATIVELY from PayGlobe product prices on the
 * server; the client-supplied amount is never trusted. All order details are stored
 * inside the Paystack transaction metadata so the payment can be fulfilled by either
 * the success callback or the webhook, without depending on the browser.
 */
/**
 * Trim and bound a caller-supplied free-text field before it goes into the
 * Paystack transaction metadata and, later, the PayGlobe order. Unbounded input
 * would only produce opaque failures far downstream.
 */
function capped(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;
}

export async function POST(request: NextRequest) {
  // Throttle FIRST, before any PayGlobe call. This endpoint reserves real stock, so an
  // unthrottled caller can hold inventory off the shelf without ever paying. Doing this
  // ahead of validation also keeps a flood from burning the shared PayGlobe API key's
  // rate limit, which genuine customers depend on.
  const limit = rateLimit(
    request,
    'checkout',
    RATE_LIMITS.checkout.limit,
    RATE_LIMITS.checkout.windowSeconds
  );
  if (!limit.ok) {
    return rateLimitedResponse(limit);
  }

  try {
    const body = await request.json();

    const {
      email,
      items,
      customer_name,
      customer_phone,
      shipping_address,
      shipping_city,
      shipping_state,
      shipping_postal_code,
      shipping_country,
      shipping_phone,
      callback_url,
      coupon,
    } = body ?? {};

    // Currency is decided HERE, never by the request body. The amount is computed in
    // the store's currency (GHS) from PayGlobe prices; if a caller could set the
    // charge currency independently, the minor units would still match every amount
    // check while the real value differed wildly - NGN 100 (~GH₵0.70) would record a
    // GH₵100 order as fully paid. PayGlobe also enforces currency == store.currency
    // on its side, so this is belt and the braces live there.
    const currency = 'GHS';

    if (!email || typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
      return NextResponse.json(
        { error: 'Please provide a valid email address.' },
        { status: 400 }
      );
    }

    // Validated in full BEFORE stock is reserved or a payment is started: anything
    // PayGlobe would reject at order recording has to be caught here, because by then
    // the customer has already been charged. Errors use form labels, not API field
    // names - "shipping_postal_code" means nothing to someone filling in a GhanaPost
    // GPS box.
    const shippingCheck = validateShipping({
      country: shipping_country,
      address: shipping_address,
      city: shipping_city,
      state: shipping_state,
      postalCode: shipping_postal_code,
      phone: shipping_phone,
    });
    if (!shippingCheck.ok) {
      return NextResponse.json({ error: shippingCheck.error }, { status: 400 });
    }
    const destination = shippingCheck.value;

    const normalizedItems: OrderItemInput[] = Array.isArray(items)
      ? items.map((i: { product_id: string | number; quantity: string | number }) => ({
          product_id: Number(i.product_id),
          quantity: Number(i.quantity),
        }))
      : [];

    if (normalizedItems.length === 0) {
      return NextResponse.json({ error: 'At least one item is required' }, { status: 400 });
    }

    // Authoritative pricing from PayGlobe (client amount is ignored on purpose).
    const priced = await priceOrder(normalizedItems);
    if (priced.subtotal <= 0) {
      return NextResponse.json({ error: 'Order total must be greater than zero' }, { status: 400 });
    }

    // Coupon resolution happens here too, not just in /api/coupon/validate - the
    // browser preview is advisory; this is the figure the customer is charged. An
    // unknown or expired code rejects the checkout rather than silently charging
    // full price, which would read as the coupon having been ignored.
    let discount = 0;
    let appliedCoupon: string | undefined;
    let appliedPromo: string | undefined;
    let discountPercent: number | undefined;
    let discountLabel: string | undefined;
    const promo = resolveAutoPromo();
    if (typeof coupon === 'string' && coupon.trim()) {
      // Codes are not accepted while the site-wide promo runs: its discount is
      // already in every price shown, and the two must never stack. Rejected
      // rather than ignored, so the customer is never charged a different amount
      // from the one their cart showed with the code applied.
      if (promo) {
        return NextResponse.json(
          {
            error: `Coupon codes cannot be combined with the ${promo.label}. Remove the code and try again - the ${promo.percent}% discount is applied automatically.`,
          },
          { status: 400 }
        );
      }
      const resolved = resolveCoupon(coupon);
      if (!resolved) {
        return NextResponse.json(
          { error: 'That coupon code is invalid or has expired. Remove it and try again.' },
          { status: 400 }
        );
      }
      discount = promoOrderDiscount(priced.items, resolved.percent);
      appliedCoupon = resolved.code;
      discountPercent = resolved.percent;
      discountLabel = `Coupon ${resolved.code}`;
    } else if (promo) {
      discount = promoOrderDiscount(priced.items, promo.percent);
      appliedPromo = promo.label;
      discountPercent = promo.percent;
      discountLabel = promo.label;
    }
    // Both discounts are taken per unit (see lib/promo.ts): the charge is the sum
    // of the discounted unit prices, which is exactly how PayGlobe re-prices the
    // order when it is told the percent - so the recorded order, the customer's
    // confirmation and the Paystack charge all carry the same total.

    // No delivery fee is charged online - the merchant communicates the delivery
    // fee (or, abroad, the shipping cost) to the customer after the order. The zone
    // still travels with the order so the merchant knows the destination band, and
    // the customer is charged the subtotal alone.
    const shipping = getDeliveryInfo(destination.state, destination.country);
    const orderTotal = Number((priced.subtotal - discount).toFixed(2));
    const amountMinor = Math.round(orderTotal * 100);

    if (amountMinor <= 0) {
      return NextResponse.json({ error: 'Order total must be greater than zero' }, { status: 400 });
    }

    const externalOrderId = randomUUID();
    const reference = `abess-${externalOrderId}`;

    // Hold the stock BEFORE sending anyone to a payment page. If this fails the
    // customer is told the item just sold out and is never charged - which is the
    // whole point. Charging first and discovering the shortfall afterwards leaves the
    // merchant owing a manual refund.
    await reserveStock(
      externalOrderId,
      priced.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity }))
    );

    // The canonical site URL wins over the request's Origin. Preview deployments have
    // their own hostname, and a callback pointing at one sends the customer to a URL
    // that disappears on the next deploy. A caller-supplied callback is accepted only
    // if it is same-origin with this site.
    const baseCallback = resolveCallbackUrl(callback_url, request.headers.get('origin'));
    const finalCallbackUrl = withQueryParam(baseCallback, 'external_order_id', externalOrderId);

    const metadata: PaystackOrderMetadata = {
      external_order_id: externalOrderId,
      source: 'ab_essentia',
      expected_amount_minor: amountMinor,
      currency: currency.toUpperCase(),
      // Carried in the transaction metadata so fulfillment can tell an intentional
      // discount from a paid-amount discrepancy.
      coupon_code: appliedCoupon,
      promo_label: appliedPromo,
      discount_minor: Math.round(discount * 100),
      discount_percent: discountPercent,
      discount_label: discountLabel,
      shipping_method: `standard-${shipping.zone}`,
      shipping_cost: 0,
      customer_name: capped(customer_name, 200),
      customer_email: String(email).trim(),
      customer_phone: capped(customer_phone, SHIPPING_LIMITS.phone),
      shipping_address: destination.address,
      shipping_city: destination.city,
      shipping_state: destination.state,
      shipping_postal_code: destination.postalCode,
      shipping_country: destination.country,
      shipping_phone: destination.phone,
      items: priced.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
    };

    let result;
    try {
      result = await initializeTransaction({
        email,
        amountMinor,
        currency,
        reference,
        callbackUrl: finalCallbackUrl,
        metadata,
      });
    } catch (error) {
      // We hold stock but will never charge for it, so give it straight back rather
      // than making the next shopper wait out the reservation TTL.
      await releaseStock(externalOrderId);
      throw error;
    }

    return NextResponse.json({
      authorization_url: result.authorization_url,
      reference: result.reference,
      access_code: result.access_code,
      external_order_id: externalOrderId,
      amount: orderTotal,
      subtotal: priced.subtotal,
      discount,
      coupon_code: appliedCoupon ?? null,
      promo: appliedPromo ?? null,
      shipping_cost: 0,
    });
  } catch (error: unknown) {
    // The basket breaches a purchase ceiling. A plain 400 with the reason, since this is
    // the customer's input to correct - and nothing has been reserved or charged.
    if (error instanceof OrderLimitError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          limit: error.limit,
          product_id: error.productId,
        },
        { status: 400 }
      );
    }

    // Stock ran out while the customer was filling in the form. This is an expected
    // outcome, not a server fault, and the customer has NOT been charged.
    if (error instanceof StockUnavailableError) {
      return NextResponse.json(
        {
          error: error.message,
          code: 'stock_unavailable',
          product_id: error.productId,
          available: error.available,
        },
        { status: 409 }
      );
    }

    const message = axios.isAxiosError(error)
      ? ((error.response?.data as { message?: string })?.message || error.message)
      : error instanceof Error
        ? error.message
        : 'Failed to initialize Paystack payment';
    console.error('Paystack initiate error:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
