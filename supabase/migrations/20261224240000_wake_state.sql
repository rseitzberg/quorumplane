-- Why has this project not woken? One plain answer per project bot, shown to the owner (the bot's Wake box in the app) and to the
-- observer (observer_overview 'wakes', with the last 30 wakes and how each went). Nothing here returns the fire address or the token.
create or replace function public._wake_state(p_bot uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare w public.bot_wake; b public.bots; n integer; today integer; glob integer; cap integer; gcap integer; st text; free_at timestamptz; due_at timestamptz;
        win integer := public._setting_int('wake_group_seconds', 600);
begin
  select * into w from public.bot_wake where bot_id = p_bot;
  if not found then return null; end if;
  select * into b from public.bots where id = p_bot;
  n := public._wake_waiting(b, w.last_wake_at);
  select count(*)::int into today from public.wake_log l where l.bot_id = p_bot and l.at > now() - interval '24 hours' and l.ok is distinct from false;
  select count(*)::int into glob from public.wake_log l where l.at > now() - interval '24 hours' and l.ok is distinct from false;
  gcap := public._setting_int('wake_global_daily_cap', 10);
  cap := case when w.empty_streak >= 2 then 1 else w.daily_cap end;
  due_at := w.pending_since + make_interval(secs => win);
  st := case
    when w.stopped_reason is not null then 'stopped'
    when not w.enabled then 'off'
    when b.paused then 'bot_paused'
    when exists (select 1 from public.bot_usage_episodes e where e.bot_id = b.id and e.level = 'block' and e.ended_at is null and (e.blocked_until is null or e.blocked_until > now())) then 'bot_blocked'
    when cardinality(b.lane_projects) > 0 and not exists (select 1 from public.projects p where p.id = any (b.lane_projects) and p.state in ('open', 'focus')) then 'project_parked'
    when w.pending_since is null and n = 0 then 'nothing_waiting'
    when w.pending_since is null then 'work_waiting_no_wake_queued'
    when n = 0 then 'queued_but_nothing_waiting'
    when due_at > now() then 'grouping'
    when today >= cap then case when w.empty_streak >= 2 then 'empty_streak' else 'bot_cap' end
    when glob >= gcap then 'global_cap'
    else 'due' end;
  if st in ('bot_cap', 'empty_streak') then
    select min(x.at) + interval '24 hours' into free_at from (select l.at from public.wake_log l where l.bot_id = p_bot and l.at > now() - interval '24 hours' and l.ok is distinct from false
                                                              order by l.at offset greatest(today - cap, 0) limit 1) x;
  elsif st = 'global_cap' then
    select min(x.at) + interval '24 hours' into free_at from (select l.at from public.wake_log l where l.at > now() - interval '24 hours' and l.ok is distinct from false
                                                              order by l.at offset greatest(glob - gcap, 0) limit 1) x;
  end if;
  return jsonb_build_object('state', st, 'waiting', n, 'wakes_24h', today, 'bot_cap', cap, 'all_bots_24h', glob, 'all_bots_cap', gcap,
    'queued_since', w.pending_since, 'due_at', case when w.pending_since is null then null else due_at end, 'free_at', free_at,
    'last_wake_at', w.last_wake_at, 'last_status', w.last_status, 'stopped', w.stopped_reason);
end $$;
revoke all on function public._wake_state(uuid) from public, anon, authenticated;

do $mig$
declare src text;
begin
  select pg_get_functiondef('public.observer_overview(uuid)'::regprocedure) into src;
  if position($q$    'recent_refusals',$q$ in src) = 0 then raise exception 'observer_overview patch did not apply'; end if;
  src := replace(src, $q$    'recent_refusals',$q$, $q$    'wakes', jsonb_build_object(
      'bots', coalesce((select jsonb_agg(jsonb_build_object('bot', bt.name, 'display_name', bt.display_name) || public._wake_state(bt.id) order by bt.name)
                          from public.bot_wake bw join public.bots bt on bt.id = bw.bot_id), '[]'::jsonb),
      'recent', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'bot', bt.name, 'waiting', l.waiting, 'http_status', l.http_status, 'ok', l.ok) order by l.at desc)
                            from (select * from public.wake_log order by at desc limit 30) l join public.bots bt on bt.id = l.bot_id), '[]'::jsonb),
      'note', 'state says why a project has or has not woken; free_at is when the 24-hour count drops enough for the next wake. The limits count over a rolling 24 hours, not a calendar day.'),
    'recent_refusals',$q$);
  execute src;
  select pg_get_functiondef('public.owner_wake_status(uuid)'::regprocedure) into src;
  if position($q$'held', held,$q$ in src) = 0 then raise exception 'owner_wake_status patch did not apply'; end if;
  src := replace(src, $q$'held', held,$q$, $q$'held', held, 'state', public._wake_state(p_bot),$q$);
  execute src;
end $mig$;
