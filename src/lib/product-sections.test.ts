import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectHomeProductSections } from './product-sections';

const products = (ids: Array<string | number>) => ids.map((id) => ({ id }));

test('featured keeps its ranking and limited size', () => {
  const result = selectHomeProductSections(products([5, 4, 3, 2, 1]), products([9, 8, 7, 6, 5]));

  assert.deepEqual(result.featuredList.map((p) => p.id), [5, 4, 3, 2]);
});

test('trending excludes every product shown in featured', () => {
  const result = selectHomeProductSections(products([1, 2, 3, 4]), products([1, 5, 2, 6, 7, 8]));

  assert.deepEqual(result.trendingList.map((p) => p.id), [5, 6, 7, 8]);
  const overlap = result.trendingList.filter((product) =>
    result.featuredList.some((featured) => String(featured.id) === String(product.id))
  );
  assert.deepEqual(overlap, []);
});

test('identical endpoint responses do not duplicate products', () => {
  const result = selectHomeProductSections(products([1, 2, 3, 4, 5, 6]), products([1, 2, 3, 4, 5, 6]));

  assert.deepEqual(result.featuredList.map((p) => p.id), [1, 2, 3, 4]);
  assert.deepEqual(result.trendingList.map((p) => p.id), [5, 6]);
});

test('sparse featured results are not backfilled with duplicates', () => {
  const result = selectHomeProductSections(products([1, 2]), products([1, 2, 3]));

  assert.deepEqual(result.featuredList.map((p) => p.id), [1, 2]);
  assert.deepEqual(result.trendingList.map((p) => p.id), [3]);
});

test('mixed string and numeric ids are treated as the same product', () => {
  const result = selectHomeProductSections(products(['1', 2]), products([1, '2', 3]));

  assert.deepEqual(result.trendingList.map((p) => p.id), [3]);
});
