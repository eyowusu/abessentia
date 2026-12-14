import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  displayPricing,
  formatPromoDate,
  promoEndsAt,
  promoOrderDiscount,
  promoUnitPrice,
} from './promo';

const PROMO = { percent: 10, label: 'Christmas Sale', expiresOn: '2027-01-05' };

test('promoUnitPrice takes the percent off and lands on a whole pesewa', () => {
  assert.equal(promoUnitPrice(35, 10), 31.5);
  assert.equal(promoUnitPrice(24, 10), 21.6);
  assert.equal(promoUnitPrice(90, 10), 81);
  assert.equal(promoUnitPrice(400, 10), 360);
  // 33.33 less 10% is 29.997 - must round to a chargeable amount.
  assert.equal(promoUnitPrice(33.33, 10), 30);
  assert.equal(promoUnitPrice(0, 10), 0);
});

test('promoOrderDiscount is the sum of the per-unit reductions', () => {
  assert.equal(promoOrderDiscount([{ price: 35, quantity: 1 }], 10), 3.5);
  assert.equal(
    promoOrderDiscount(
      [
        { price: 35, quantity: 2 },
        { price: 150, quantity: 1 },
      ],
      10
    ),
    22
  );
  assert.equal(promoOrderDiscount([], 10), 0);
});

test('the charged total always equals the printed now-prices added up', () => {
  const lines = [
    { price: 33.33, quantity: 3 },
    { price: 19.99, quantity: 7 },
    { price: 0.05, quantity: 9 },
    { price: 150, quantity: 2 },
  ];
  for (const percent of [5, 10, 15, 33]) {
    const subtotalMinor = lines.reduce((s, l) => s + Math.round(l.price * 100) * l.quantity, 0);
    const discountMinor = Math.round(promoOrderDiscount(lines, percent) * 100);
    const printedMinor = lines.reduce(
      (s, l) => s + Math.round(promoUnitPrice(l.price, percent) * 100) * l.quantity,
      0
    );
    assert.equal(subtotalMinor - discountMinor, printedMinor);
  }
});

test('displayPricing shows no discount without a promo or a compare-at price', () => {
  assert.deepEqual(displayPricing({ price: 90 }, null), { price: 90, percentOff: 0 });
  // PayGlobe sends 0.00 for "no compare-at price" on some products.
  assert.deepEqual(displayPricing({ price: 35, compareAtPrice: 0, discountPercentage: 0 }, null), {
    price: 35,
    percentOff: 0,
  });
});

test('displayPricing prints was/now for the site-wide promo', () => {
  assert.deepEqual(displayPricing({ price: 90 }, PROMO), {
    price: 81,
    original: 90,
    percentOff: 10,
  });
  assert.deepEqual(displayPricing({ price: 35, compareAtPrice: 0, discountPercentage: 0 }, PROMO), {
    price: 31.5,
    original: 35,
    percentOff: 10,
  });
});

test('displayPricing keeps a PayGlobe per-product sale, and combines it with the promo', () => {
  assert.deepEqual(
    displayPricing({ price: 80, compareAtPrice: 100, discountPercentage: 20 }, null),
    { price: 80, original: 100, percentOff: 20 }
  );
  assert.deepEqual(
    displayPricing({ price: 80, compareAtPrice: 100, discountPercentage: 20 }, PROMO),
    { price: 72, original: 100, percentOff: 28 }
  );
});

test('promoEndsAt is the end of the last day and formatPromoDate reads naturally', () => {
  assert.equal(promoEndsAt('2027-01-05').toISOString(), '2027-01-05T23:59:59.000Z');
  assert.equal(formatPromoDate('2027-01-05'), '5 Jan');
  assert.equal(formatPromoDate('2026-12-14'), '14 Dec');
  assert.equal(formatPromoDate('nonsense'), '');
});

test('unit rounding matches PayGlobe', () => {
  // Same vectors as PayGlobe's test_external_order_discount.py. Both sides round
  // each unit half-up to a whole pesewa; if they ever disagree, every discounted
  // order is flagged as an amount mismatch.
  const vectors: Array<[number, number, number]> = [
    [35.0, 10, 31.5],
    [24.0, 10, 21.6],
    [90.0, 10, 81.0],
    [400.0, 10, 360.0],
    [33.33, 10, 30.0],
    [33.35, 10, 30.02],
    [19.99, 15, 16.99],
    [0.05, 10, 0.05],
    [0.05, 33, 0.03],
    [150.0, 33, 100.5],
    [35.0, 100, 0],
  ];
  for (const [original, percent, expected] of vectors) {
    assert.equal(promoUnitPrice(original, percent), expected, `${original} at ${percent}%`);
  }
});
