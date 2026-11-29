-- The signup trigger is SECURITY DEFINER. Revoke RPC execution so anon,
-- authenticated, and public cannot call public.handle_new_user() directly.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
