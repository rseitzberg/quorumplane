-- When a wake fails, say so plainly and do not retry for ever.
--   401/403 (token refused), 404/410 (Fire URL not found), other 4xx: retrying cannot help, so waking is paused for that bot
--     and one item lands on the owner's list saying what to do. Replacing the Fire URL and token (or Resume) starts it again.
--   429, 5xx, no answer: tried again later (20 minutes later when rate limited); after 3 in a row it stops trying
--     until new work arrives, and the owner gets one item. A success clears it.
-- A wake that did not go through no longer uses up the day's wake limits. The waiting work stays on the board either way.
alter table public.bot_wake add column if not exists fail_streak integer not null default 0;
alter table public.bot_wake add column if not exists stopped_reason text;

create or replace function public._wake_notice(p_bot uuid, p_title text, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.tasks where kind = 'needs_human' and title = p_title and status <> 'done' and completed_at is null) then return; end if;
  insert into public.tasks (title, details, kind, level, status, owner, needs_human)
  values (p_title, p_text, 'needs_human', 'personal', 'inbox', 'robert', true);
end $$;
revoke all on function public._wake_notice(uuid, text, text) from public, anon, authenticated;

create or replace function public.wake_result(p_log uuid, p_status integer, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.wake_log; w public.bot_wake; bname text; reason text; ttl text;
begin
  update public.wake_log set http_status = p_status, ok = p_ok where id = p_log returning * into l;
  if not found then return; end if;
  select * into w from public.bot_wake where bot_id = l.bot_id;
  select name into bname from public.bots where id = l.bot_id;
  ttl := 'Waking stopped working: ' || coalesce(bname, 'a bot');
  if p_ok then
    update public.bot_wake set last_status = p_status, fail_streak = 0, stopped_reason = null where bot_id = l.bot_id;
  elsif p_status in (400, 401, 403, 404, 405, 410, 422) then
    reason := case when p_status in (401, 403) then 'refused' when p_status in (404, 410) then 'not_found' else 'rejected' end;
    update public.bot_wake set last_status = p_status, pending_since = null, enabled = false, fail_streak = w.fail_streak + 1, stopped_reason = reason where bot_id = l.bot_id;
    perform public._wake_notice(l.bot_id, ttl, case reason
      when 'refused' then 'Anthropic refused the token for ' || coalesce(bname, 'this bot') || ' (it may have been revoked or mistyped). Waking is paused and its tasks wait on the board. Open the bot''s page, choose Replace Fire URL and token, and paste the new ones.'
      when 'not_found' then 'Anthropic could not find the routine for ' || coalesce(bname, 'this bot') || ' (the Fire URL is wrong or the routine was deleted). Waking is paused and its tasks wait on the board. Open the bot''s page, choose Replace Fire URL and token, and paste the new ones.'
      else 'Anthropic turned down the wake for ' || coalesce(bname, 'this bot') || '. Waking is paused and its tasks wait on the board. Open the bot''s page and check the Fire URL and token.' end);
  elsif w.fail_streak + 1 >= 3 then
    update public.bot_wake set last_status = p_status, pending_since = null, fail_streak = w.fail_streak + 1, stopped_reason = 'unreachable' where bot_id = l.bot_id;
    perform public._wake_notice(l.bot_id, ttl, 'Anthropic did not answer three wakes in a row for ' || coalesce(bname, 'this bot') || ' (down, busy or rate limited). Its tasks wait on the board and the next new task tries again. Nothing is lost; you can also just open its project and say start.');
  else
    update public.bot_wake set last_status = p_status, fail_streak = w.fail_streak + 1,
      pending_since = case when p_status = 429 then now() + interval '20 minutes' else now() end where bot_id = l.bot_id;
  end if;
end $$;

-- failed wakes do not count against the daily limits; replacing the address or resuming clears the stopped state
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.wake_claim(integer)'::regprocedure) into src;
  if position($q$where l.bot_id = b.id and l.at > now() - interval '24 hours';$q$ in src) = 0 then raise exception 'wake_claim patch 1 did not apply'; end if;
  src := replace(src, $q$where l.bot_id = b.id and l.at > now() - interval '24 hours';$q$, $q$where l.bot_id = b.id and l.at > now() - interval '24 hours' and l.ok is distinct from false;$q$);
  if position($q$(select count(*) from public.wake_log l where l.at > now() - interval '24 hours') >=$q$ in src) = 0 then raise exception 'wake_claim patch 2 did not apply'; end if;
  src := replace(src, $q$(select count(*) from public.wake_log l where l.at > now() - interval '24 hours') >=$q$, $q$(select count(*) from public.wake_log l where l.at > now() - interval '24 hours' and l.ok is distinct from false) >=$q$);
  execute src;
  select pg_get_functiondef('public.owner_set_wake(uuid,text,text,integer)'::regprocedure) into src;
  if position('empty_streak = 0 where bot_id = p_bot;' in src) = 0 then raise exception 'owner_set_wake patch did not apply'; end if;
  src := replace(src, 'empty_streak = 0 where bot_id = p_bot;', 'empty_streak = 0, fail_streak = 0, stopped_reason = null where bot_id = p_bot;');
  execute src;
  select pg_get_functiondef('public.owner_set_wake_enabled(uuid,boolean)'::regprocedure) into src;
  if position('update public.bot_wake set enabled = coalesce(p_enabled, true),' in src) = 0 then raise exception 'owner_set_wake_enabled patch did not apply'; end if;
  src := replace(src, 'update public.bot_wake set enabled = coalesce(p_enabled, true),', 'update public.bot_wake set fail_streak = case when coalesce(p_enabled, true) then 0 else fail_streak end, stopped_reason = case when coalesce(p_enabled, true) then null else stopped_reason end, enabled = coalesce(p_enabled, true),');
  execute src;
end $mig$;

create or replace function public.owner_wake_status(p_bot uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare w public.bot_wake; today integer; held text;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into w from public.bot_wake where bot_id = p_bot;
  if not found then return jsonb_build_object('configured', false); end if;
  select count(*)::int into today from public.wake_log l where l.bot_id = p_bot and l.at > now() - interval '24 hours' and l.ok is distinct from false;
  if w.enabled and w.pending_since is not null and w.pending_since <= now() - make_interval(secs => public._setting_int('wake_group_seconds', 600)) then
    held := case when w.empty_streak >= 2 and today >= 1 then 'empty'
                 when today >= w.daily_cap then 'bot_cap'
                 when (select count(*) from public.wake_log l where l.at > now() - interval '24 hours' and l.ok is distinct from false) >= public._setting_int('wake_global_daily_cap', 10) then 'global_cap'
            end;
  end if;
  return jsonb_build_object('configured', true, 'enabled', w.enabled, 'daily_cap', w.daily_cap, 'queued', w.pending_since is not null,
    'last_wake_at', w.last_wake_at, 'last_status', w.last_status, 'empty_in_a_row', w.empty_streak, 'wakes_24h', today, 'held', held,
    'stopped', w.stopped_reason, 'failed_in_a_row', w.fail_streak);
end $$;
