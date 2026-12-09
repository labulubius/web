-- Drop any legacy RLS policies that still call public.navigator_is_admin(),
-- whose EXECUTE privilege was revoked from authenticated in 202612010002_harden_admin_functions.sql.
do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where coalesce(qual, '') ilike '%navigator_is_admin%'
       or coalesce(with_check, '') ilike '%navigator_is_admin%'
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  end loop;
end
$$;

-- Ensure navigator-icons storage policies use public.site_is_admin().
drop policy if exists "site admins read navigator icon objects" on storage.objects;
create policy "site admins read navigator icon objects"
on storage.objects for select
to authenticated
using (bucket_id = 'navigator-icons' and public.site_is_admin());

drop policy if exists "site admins upload navigator icon objects" on storage.objects;
create policy "site admins upload navigator icon objects"
on storage.objects for insert
to authenticated
with check (bucket_id = 'navigator-icons' and public.site_is_admin());

drop policy if exists "site admins update navigator icon objects" on storage.objects;
create policy "site admins update navigator icon objects"
on storage.objects for update
to authenticated
using (bucket_id = 'navigator-icons' and public.site_is_admin())
with check (bucket_id = 'navigator-icons' and public.site_is_admin());

drop policy if exists "site admins delete navigator icon objects" on storage.objects;
create policy "site admins delete navigator icon objects"
on storage.objects for delete
to authenticated
using (bucket_id = 'navigator-icons' and public.site_is_admin());
