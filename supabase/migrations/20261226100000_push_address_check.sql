-- A phone-push address is now saved only if it is https and on a known push service (Apple, Google, Mozilla, Microsoft). The rules
-- server later sends a request to every saved address, so an address pointing anywhere else (an internal host, a stranger's server)
-- must never be stored. Only the owner could save one before; this is a second lock. Addresses already saved are left as they are
-- (the rules server skips any that do not match, see supabase/functions/mcp/index.ts).
create function public._push_address_ok(p text) returns boolean
language sql immutable set search_path = '' as $$
  select p ~ '^https://(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)(:443)?/[^[:space:]]+$' and length(p) <= 2000
$$;
revoke all on function public._push_address_ok(text) from public, anon, authenticated;

create or replace function public.owner_save_push(p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if not public._push_address_ok(p_endpoint) then raise exception 'push_address_not_allowed'; end if;
  insert into public.push_endpoints (endpoint) values (p_endpoint) on conflict do nothing;
end $$;
