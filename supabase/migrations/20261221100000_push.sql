-- Phone notifications (web push). The push carries no text at all: the phone only learns that
-- something needs the owner, then he opens the app. Endpoints are secrets, so they are stored
-- where only the owner and the rules server can reach them.

create table public.push_endpoints (
  endpoint   text primary key check (endpoint ~ '^https://'),
  created_at timestamptz not null default now()
);
alter table public.push_endpoints enable row level security;
revoke all on public.push_endpoints from anon, authenticated;

create function public.owner_save_push(p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  insert into public.push_endpoints (endpoint) values (p_endpoint) on conflict do nothing;
end $$;

create function public.owner_remove_push(p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  delete from public.push_endpoints where endpoint = p_endpoint;
end $$;

create function public.push_list() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(endpoint), '{}') from public.push_endpoints;
$$;

create function public.push_drop(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_endpoints where endpoint = p_endpoint;
$$;

revoke all on function public.owner_save_push(text), public.owner_remove_push(text) from public, anon;
grant execute on function public.owner_save_push(text), public.owner_remove_push(text) to authenticated;
revoke all on function public.push_list(), public.push_drop(text) from public, anon, authenticated;
grant execute on function public.push_list(), public.push_drop(text) to service_role;
