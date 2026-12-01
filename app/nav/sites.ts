export type Category = {
  id: string;
  name: string;
  sort_order: number;
};

export type Site = {
  id: string;
  category_id: string;
  category_ids?: string[];
  category_sort_orders?: Record<string, number>;
  name: string;
  description: string;
  url: string;
  icon_url: string | null;
  sort_order: number;
  is_favorite: boolean;
  favorite_sort_order?: number | null;
};

export function siteCategoryIds(site: Site): string[] {
  return site.category_ids && site.category_ids.length > 0 ? site.category_ids : [site.category_id];
}
