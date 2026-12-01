-- Restrict SECURITY DEFINER helper functions so anon cannot execute them via RPC.
revoke execute on function public.site_is_admin() from public, anon;
grant execute on function public.site_is_admin() to authenticated;

revoke execute on function public.navigator_is_admin() from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
