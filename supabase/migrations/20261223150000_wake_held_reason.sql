-- When a wake is queued but not sent, say why, so the screen can tell the owner plainly:
--   bot_cap     this bot has had its wakes for today
--   global_cap  all projects together have had their wakes for today
--   empty       the last two wakes led to no work, so this bot is down to one a day
-- (a wake still inside its 10-minute grouping window is simply "queued", not held.)
create or replace function public.owner_wake_status(p_bot uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare w public.bot_wake; today integer; held text;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into w from public.bot_wake where bot_id = p_bot;
  if not found then return jsonb_build_object('configured', false); end if;
  select count(*)::int into today from public.wake_log l where l.bot_id = p_bot and l.at > now() - interval '24 hours';
  if w.enabled and w.pending_since is not null and w.pending_since <= now() - make_interval(secs => public._setting_int('wake_group_seconds', 600)) then
    held := case when w.empty_streak >= 2 and today >= 1 then 'empty'
                 when today >= w.daily_cap then 'bot_cap'
                 when (select count(*) from public.wake_log l where l.at > now() - interval '24 hours') >= public._setting_int('wake_global_daily_cap', 10) then 'global_cap'
            end;
  end if;
  return jsonb_build_object('configured', true, 'enabled', w.enabled, 'daily_cap', w.daily_cap, 'queued', w.pending_since is not null,
    'last_wake_at', w.last_wake_at, 'last_status', w.last_status, 'empty_in_a_row', w.empty_streak, 'wakes_24h', today, 'held', held);
end $$;
revoke all on function public.owner_wake_status(uuid) from public, anon;
grant execute on function public.owner_wake_status(uuid) to authenticated;
