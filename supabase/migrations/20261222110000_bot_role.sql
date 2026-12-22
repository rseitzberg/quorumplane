-- The rules server shows each connection only the tools its role can use. This returns the role, for the service role only.
create function public.bot_role(p_bot uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.bots where id = p_bot
$$;
revoke all on function public.bot_role(uuid) from public, anon, authenticated;
grant execute on function public.bot_role(uuid) to service_role;
