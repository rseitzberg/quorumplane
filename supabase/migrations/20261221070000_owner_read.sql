-- The screen: a signed-in owner may read the board, the bots (never their token hashes)
-- and the event log. Anyone else who signs in still sees nothing. No write access is granted.

create function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.owners where user_id = auth.uid());
$$;
revoke all on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated, service_role;

revoke all on public.projects, public.tasks, public.events, public.bots from authenticated;
grant select on public.projects, public.tasks, public.events to authenticated;
grant select (id, name, platform, model, role, lane_projects, unattended, paused,
              doing_cap, daily_create_cap, last_seen, created_at) on public.bots to authenticated;

create policy owner_read_projects on public.projects for select to authenticated using (public.is_owner());
create policy owner_read_tasks    on public.tasks    for select to authenticated using (public.is_owner());
create policy owner_read_events   on public.events   for select to authenticated using (public.is_owner());
create policy owner_read_bots     on public.bots     for select to authenticated using (public.is_owner());
