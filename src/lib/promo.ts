/**
 * Site-wide promo price maths, shared by the browser and the server.
 *
 * Imported by BOTH client components (product cards, cart, checkout, the promo
 * ads) and server code (/api/paystack/initiate), so this file must stay pure: no
 * process.env, no axios, no Next APIs.
 *
 * The discount is taken per unit, in pesewas, and the order discount is the sum
 * of those per-unit reductions. That is what makes the "now" price printed on a
 * product exactly the price the customer is charged for it - a percentage taken
 * off the order subtotal instead can differ from the printed prices by a pesewa.
 */

/** The public description of an active promo, as returned by GET /api/coupon/validate. */
export interface ActivePromo {
  /** Whole-number percent off, e.g. 10 for 10%. */
  percent: number;
  /** Customer-facing name, e.g. "Christmas Sale". */
  label: string;
  /** Last day of the promo (inclusive ISO date), when configured. */
  expiresOn?: string;
}

/** Price of one unit after the promo, rounded to a whole pesewa. */
export function promoUnitPrice(price: number, percent: number): number {
  const minor = Math.round(price * 100);
  return Math.round((minor * (100 - percent)) / 100) / 100;
}

/** Total promo discount for an order, in major units (GH₵). */
export function promoOrderDiscount(
  lines: Array<{ price: number; quantity: number }>,
  percent: number
): number {
  const minor = lines.reduce(
    (sum, line) =>
      sum +
      Math.round((line.price - promoUnitPrice(line.price, percent)) * 100) * line.quantity,
    0
  );
  return minor / 100;
}

export interface DisplayPricing {
  /** What the customer pays per unit right now. */
  price: number;
  /** The struck-through "was" price, when the product is discounted. */
  original?: number;
  /** Whole-number percent between `original` and `price`; 0 when not discounted. */
  percentOff: number;
}

/**
 * The was/now prices to print for a product.
 *
 * Covers both discount sources: the site-wide promo, and a per-product sale set
 * in PayGlobe (compareAtPrice is the original, price is already reduced). When
 * both apply the promo comes off the PayGlobe price - which is what checkout
 * charges - and the "was" price stays the PayGlobe original.
 */
export function displayPricing(
  product: { price: number; compareAtPrice?: number; discountPercentage?: number },
  promo: ActivePromo | null
): DisplayPricing {
  const price = promo ? promoUnitPrice(product.price, promo.percent) : product.price;
  const hasCompareAt = !!product.compareAtPrice && product.compareAtPrice > product.price;
  const original = hasCompareAt ? product.compareAtPrice! : product.price;

  if (!(original > price)) return { price, percentOff: 0 };

  const computed = ((original - price) / original) * 100;
  return {
    price,
    original,
    percentOff: Math.round(promo ? computed : (product.discountPercentage ?? computed)),
  };
}

/** The instant a promo stops: the end of its last day, UTC (which is Ghana time). */
export function promoEndsAt(expiresOn: string): Date {
  return new Date(`${expiresOn}T23:59:59Z`);
}

/** "5 Jan" for an ISO date. Empty for a malformed one, so callers can omit it. */
export function formatPromoDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}
