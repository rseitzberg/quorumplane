-- The owner's Today screen can warn when the chief of staff has gone quiet while things wait for the owner.
-- Counts and times only: no titles, no names of other bots.
insert into public.deployment_settings (key, value) values ('chief_silent_hours', '6') on conflict (key) do nothing;

create function public.owner_chief_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.bots; hrs numeric; wait_review integer; wait_prop integer; wait_join integer; blk timestamptz; lim integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into c from public.bots where role = 'chief_of_staff' order by paused, created_at limit 1;
  if not found then return jsonb_build_object('exists', false); end if;
  lim := public._setting_int('chief_silent_hours', 6);
  hrs := case when c.last_seen is null then null else round((extract(epoch from now() - c.last_seen) / 3600)::numeric, 1) end;
  select count(*) into wait_review from public.tasks t where t.status = 'review' and not public._task_hidden(t);
  select count(*) into wait_prop from public.proposals where status = 'pending';
  select count(*) into wait_join from public.join_requests where status = 'pending';
  select max(blocked_until) into blk from public.bot_usage_episodes where bot_id = c.id and ended_at is null and level = 'block' and blocked_until > now();
  return jsonb_build_object('exists', true, 'name', c.name, 'display_name', c.display_name, 'last_seen', c.last_seen, 'silent_hours', hrs,
    'paused', c.paused, 'blocked_until', blk, 'limit_hours', lim,
    'waiting', jsonb_build_object('review', wait_review, 'proposals', wait_prop, 'joins', wait_join),
    'silent', (hrs is null or hrs >= lim) and (wait_review + wait_prop + wait_join) > 0,
    'stopped', c.paused or blk is not null);
end $$;
revoke all on function public.owner_chief_status() from public, anon;
grant execute on function public.owner_chief_status() to authenticated;
