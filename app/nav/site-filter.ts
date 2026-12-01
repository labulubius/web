import type { Category, Site } from "./sites";

function siteCategoryIds(site: Site): string[] {
  return site.category_ids && site.category_ids.length > 0 ? site.category_ids : [site.category_id];
}

/**
 * Sites shown for the selected category ("favorites" or a category ID) and search query.
 * Favorites follow their own order, then category order; categories follow per-group order, then name.
 */
export function visibleSites(sites: Site[], categories: Category[], categoryId: string, query: string) {
  const keyword = query.trim().toLowerCase();
  const categoryOrder = new Map(categories.map((category, index) => [category.id, index]));
  const categoryNameById = new Map(categories.map((category) => [category.id, category.name]));

  return sites
    .filter((site) => {
      const ids = siteCategoryIds(site);
      const inCategory = categoryId === "favorites" ? site.is_favorite : ids.includes(categoryId);
      const categoryNames = ids.map((id) => categoryNameById.get(id) ?? "").join(" ");
      const searchable = `${site.name} ${site.description} ${site.url} ${categoryNames}`.toLowerCase();
      return inCategory && (!keyword || searchable.includes(keyword));
    })
    .sort((a, b) => {
      if (categoryId === "favorites") {
        const favoriteDifference = (a.favorite_sort_order ?? a.sort_order) - (b.favorite_sort_order ?? b.sort_order);
        if (favoriteDifference !== 0) return favoriteDifference;
        const categoryDifference = (categoryOrder.get(a.category_id) ?? Number.MAX_SAFE_INTEGER) - (categoryOrder.get(b.category_id) ?? Number.MAX_SAFE_INTEGER);
        if (categoryDifference !== 0) return categoryDifference;
      }
      const orderA = a.category_sort_orders?.[categoryId] ?? a.sort_order;
      const orderB = b.category_sort_orders?.[categoryId] ?? b.sort_order;
      return orderA - orderB || a.name.localeCompare(b.name);
    });
}
