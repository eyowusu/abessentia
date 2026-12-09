export interface ProductSectionItem {
  id: string | number;
}

/**
 * Select homepage product sections without repeating a product.
 *
 * Featured/best sellers keep their API ranking. Trending starts after those
 * products are removed, so the two sections cannot mirror each other even
 * when one endpoint is sparse or temporarily unavailable.
 */
export function selectHomeProductSections<T extends ProductSectionItem>(
  featured: T[],
  trending: T[],
  limit = 4
): { featuredList: T[]; trendingList: T[] } {
  const featuredList = featured.slice(0, limit);
  const featuredIds = new Set(featuredList.map((product) => String(product.id)));
  const trendingList = trending
    .filter((product) => !featuredIds.has(String(product.id)))
    .slice(0, limit);

  return { featuredList, trendingList };
}
