-- Allow each Navigator website to belong to multiple groups with per-group sort order.
-- Run this file once in the Supabase SQL Editor.

create table if not exists public.navigator_site_categories (
  site_id uuid not null references public.navigator_sites(id) on delete cascade,
  category_id uuid not null references public.navigator_categories(id) on delete cascade,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (site_id, category_id)
);

create index if not exists navigator_site_categories_cat_order_idx
  on public.navigator_site_categories(category_id, sort_order);

insert into public.navigator_site_categories (site_id, category_id, sort_order)
select id, category_id, sort_order
from public.navigator_sites
on conflict (site_id, category_id) do nothing;

alter table public.navigator_site_categories enable row level security;

revoke all on table public.navigator_site_categories from anon, authenticated;
grant select, insert, update, delete on table public.navigator_site_categories to authenticated;

drop policy if exists "site admins manage navigator site categories" on public.navigator_site_categories;
create policy "site admins manage navigator site categories"
on public.navigator_site_categories for all to authenticated
using (public.site_is_admin())
with check (public.site_is_admin());
