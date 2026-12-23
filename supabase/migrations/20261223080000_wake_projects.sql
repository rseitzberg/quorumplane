-- Waking a Claude project when work is waiting for its bot (design: docs/WAKE_TEST.md).
-- A Claude scheduled task can have an API trigger (a fire URL and a token). Each project bot gets its own.
--  * The URL and token are stored only in Supabase Vault (encrypted), written by the owner through owner_set_wake
--    (write-only: nothing ever returns them) and read only by wake_claim, which only the rules server (service role) may call.
--    No bot tool, no app screen and no log shows them.
--  * A wake is queued when a task is assigned to the bot (status next) or when the owner answers something the bot asked.
--    Several changes inside the grouping window become one wake. Nothing wakes a paused bot, a blocked bot, a bot whose
--    project is parked or closed, or a bot with no waiting work. Daily cap per bot (default 3) and one across all projects (default 10). After two wakes in a row
--    in which the bot wrote nothing, at most one wake a day until it does.
--  * wake_log keeps counts and HTTP status only.
insert into public.deployment_settings (key, value) values ('wake_group_seconds', '600'), ('wake_global_daily_cap', '10') on conflict (key) do nothing;

create table public.bot_wake (
  bot_id uuid primary key references public.bots (id) on delete cascade,
  secret_id uuid not null,
  enabled boolean not null default true,
  daily_cap integer not null default 3 check (daily_cap between 1 and 30),
  pending_since timestamptz,
  last_wake_at timestamptz,
  last_status integer,
  empty_streak integer not null default 0,
  created_at timestamptz not null default now()
);
create table public.wake_log (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references public.bots (id) on delete cascade,
  at timestamptz not null default now(),
  waiting integer not null,
  http_status integer,
  ok boolean
);
create index wake_log_bot_at on public.wake_log (bot_id, at desc);
alter table public.bot_wake enable row level security;
alter table public.wake_log enable row level security;
revoke all on public.bot_wake, public.wake_log from anon, authenticated;

-- queue a wake
create function public._wake_mark(p_bot_name text) returns void
language sql security definer set search_path = '' as $$
  update public.bot_wake w set pending_since = coalesce(w.pending_since, now())
   from public.bots b where b.id = w.bot_id and b.name = p_bot_name and w.enabled
$$;
revoke all on function public._wake_mark(text) from public, anon, authenticated;

create function public._tasks_wake() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.private or (new.project_id is not null and exists (select 1 from public.projects p where p.id = new.project_id and p.private)) then return new; end if;
  if new.status = 'next' and new.assigned_to is not null and new.level = 'project'
     and (tg_op = 'INSERT' or old.status is distinct from 'next' or old.assigned_to is distinct from new.assigned_to) then
    perform public._wake_mark(new.assigned_to);
  end if;
  if new.status = 'done' and new.asked_by is not null and tg_op = 'UPDATE' and old.status is distinct from 'done' then
    perform public._wake_mark(new.asked_by);
  end if;
  return new;
end $$;
create trigger tasks_wake after insert or update of status, assigned_to on public.tasks
  for each row execute function public._tasks_wake();

-- how much work is waiting for this bot (assigned and unclaimed, plus answers since the last wake)
create function public._wake_waiting(p_bot public.bots, p_since timestamptz) returns integer
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.tasks t where t.assigned_to = p_bot.name and t.status = 'next' and t.claimed_by is null and not t.private
            and not exists (select 1 from public.projects p where p.id = t.project_id and p.private))::int
       + (select count(*) from public.tasks t where t.asked_by = p_bot.name and t.status = 'done' and t.completed_at > coalesce(p_since, '-infinity') and not t.private)::int
$$;
revoke all on function public._wake_waiting(public.bots, timestamptz) from public, anon, authenticated;

-- the rules server asks for wakes that are due; this returns the fire URL and token, so only the service role may call it
create function public.wake_claim(p_limit integer default 5) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; b public.bots; w public.bot_wake; n integer; today integer; streak integer; cap integer; sec jsonb; lid uuid; out jsonb := '[]'::jsonb;
        win integer := public._setting_int('wake_group_seconds', 600); active boolean;
begin
  delete from public.wake_log where at < now() - interval '14 days';
  for r in select bw.bot_id from public.bot_wake bw
            where bw.enabled and bw.pending_since is not null and bw.pending_since <= now() - make_interval(secs => win)
            order by bw.pending_since limit least(greatest(coalesce(p_limit, 5), 1), 20) for update skip locked loop
    select * into w from public.bot_wake where bot_id = r.bot_id;
    select * into b from public.bots where id = r.bot_id;
    -- paused, blocked, or its project parked or closed: drop the queued wake, a new assignment queues it again
    active := not b.paused
      and not exists (select 1 from public.bot_usage_episodes e where e.bot_id = b.id and e.level = 'block' and e.ended_at is null and (e.blocked_until is null or e.blocked_until > now()))
      and (cardinality(b.lane_projects) = 0 or exists (select 1 from public.projects p where p.id = any (b.lane_projects) and p.state in ('open', 'focus')));
    n := public._wake_waiting(b, w.last_wake_at);
    if not active or n = 0 then update public.bot_wake set pending_since = null where bot_id = r.bot_id; continue; end if;
    -- did the last wake lead to any write by the bot?
    streak := case when w.last_wake_at is null then 0
                   when exists (select 1 from public.events ev where ev.actor = b.name and ev.at > w.last_wake_at) then 0 else w.empty_streak + 1 end;
    select count(*)::int into today from public.wake_log l where l.bot_id = b.id and l.at > now() - interval '24 hours';
    cap := case when streak >= 2 then 1 else w.daily_cap end;
    if today >= cap then continue; end if;   -- stays queued; tried again once the day's count drops
    if (select count(*) from public.wake_log l where l.at > now() - interval '24 hours') >= public._setting_int('wake_global_daily_cap', 10) then continue; end if;
    select decrypted_secret::jsonb into sec from vault.decrypted_secrets where id = w.secret_id;
    if sec is null then update public.bot_wake set pending_since = null where bot_id = r.bot_id; continue; end if;
    insert into public.wake_log (bot_id, waiting) values (b.id, n) returning id into lid;
    update public.bot_wake set pending_since = null, last_wake_at = now(), empty_streak = streak where bot_id = r.bot_id;
    out := out || jsonb_build_array(jsonb_build_object('log_id', lid, 'bot_id', b.id, 'waiting', n, 'empty_streak', streak, 'url', sec->>'url', 'token', sec->>'token'));
  end loop;
  return out;
end $$;
revoke all on function public.wake_claim(integer) from public, anon, authenticated;
grant execute on function public.wake_claim(integer) to service_role;

create function public.wake_result(p_log uuid, p_status integer, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.wake_log;
begin
  update public.wake_log set http_status = p_status, ok = p_ok where id = p_log returning * into l;
  if not found then return; end if;
  update public.bot_wake set last_status = p_status, pending_since = case when p_ok then pending_since else now() end where bot_id = l.bot_id;
end $$;
revoke all on function public.wake_result(uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.wake_result(uuid, integer, boolean) to service_role;

-- owner: set up (write-only), switch off, status
create function public.owner_set_wake(p_bot uuid, p_url text, p_token text, p_daily_cap integer default 3) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; sid uuid; body text;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into b from public.bots where id = p_bot;
  if not found then raise exception 'unknown_bot'; end if;
  if b.role in ('observer', 'chief_of_staff') then raise exception 'wake_not_for_role'; end if;
  if p_url is null or p_url !~ '^https://api\.anthropic\.com/v1/claude_code/routines/[A-Za-z0-9_]{6,100}/fire$' then raise exception 'wake_url_invalid'; end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_.~+/=-]{16,255}$' then raise exception 'wake_token_invalid'; end if;
  if p_daily_cap is null or p_daily_cap < 1 or p_daily_cap > 30 then raise exception 'wake_cap_invalid'; end if;
  body := jsonb_build_object('url', p_url, 'token', p_token)::text;
  select secret_id into sid from public.bot_wake where bot_id = p_bot;
  if sid is null then
    sid := vault.create_secret(body, 'wake:' || p_bot::text, 'fire URL and token for waking a project');
    insert into public.bot_wake (bot_id, secret_id, daily_cap) values (p_bot, sid, p_daily_cap);
  else
    perform vault.update_secret(sid, body);
    update public.bot_wake set daily_cap = p_daily_cap, enabled = true, empty_streak = 0 where bot_id = p_bot;
  end if;
  perform public._owner_log('owner_wake_set', null, jsonb_build_object('bot', b.name, 'daily_cap', p_daily_cap));
  return jsonb_build_object('configured', true, 'daily_cap', p_daily_cap);
end $$;
revoke all on function public.owner_set_wake(uuid, text, text, integer) from public, anon;
grant execute on function public.owner_set_wake(uuid, text, text, integer) to authenticated;

create function public.owner_clear_wake(p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare sid uuid; nm text;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  delete from public.bot_wake where bot_id = p_bot returning secret_id into sid;
  if sid is null then return jsonb_build_object('configured', false); end if;
  delete from vault.secrets where id = sid;
  select name into nm from public.bots where id = p_bot;
  perform public._owner_log('owner_wake_cleared', null, jsonb_build_object('bot', nm));
  return jsonb_build_object('configured', false);
end $$;
revoke all on function public.owner_clear_wake(uuid) from public, anon;
grant execute on function public.owner_clear_wake(uuid) to authenticated;

create function public.owner_set_wake_enabled(p_bot uuid, p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  update public.bot_wake set enabled = coalesce(p_enabled, true), pending_since = case when coalesce(p_enabled, true) then pending_since else null end where bot_id = p_bot;
  if not found then raise exception 'wake_not_set_up'; end if;
  return jsonb_build_object('enabled', coalesce(p_enabled, true));
end $$;
revoke all on function public.owner_set_wake_enabled(uuid, boolean) from public, anon;
grant execute on function public.owner_set_wake_enabled(uuid, boolean) to authenticated;

-- never returns the URL or token
create function public.owner_wake_status(p_bot uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare w public.bot_wake;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into w from public.bot_wake where bot_id = p_bot;
  if not found then return jsonb_build_object('configured', false); end if;
  return jsonb_build_object('configured', true, 'enabled', w.enabled, 'daily_cap', w.daily_cap, 'queued', w.pending_since is not null,
    'last_wake_at', w.last_wake_at, 'last_status', w.last_status, 'empty_in_a_row', w.empty_streak,
    'wakes_24h', (select count(*) from public.wake_log l where l.bot_id = p_bot and l.at > now() - interval '24 hours'));
end $$;
revoke all on function public.owner_wake_status(uuid) from public, anon;
grant execute on function public.owner_wake_status(uuid) to authenticated;

-- the two shared numbers, adjustable by the owner (the per-bot cap is set with owner_set_wake)
create function public.owner_wake_limits() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return jsonb_build_object('global_daily_cap', public._setting_int('wake_global_daily_cap', 10), 'group_seconds', public._setting_int('wake_group_seconds', 600),
    'wakes_24h', (select count(*) from public.wake_log l where l.at > now() - interval '24 hours'));
end $$;
revoke all on function public.owner_wake_limits() from public, anon;
grant execute on function public.owner_wake_limits() to authenticated;

create function public.owner_set_wake_limits(p_global_daily_cap integer, p_group_seconds integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_global_daily_cap is null or p_global_daily_cap < 0 or p_global_daily_cap > 200 then raise exception 'wake_cap_invalid'; end if;
  if p_group_seconds is not null and (p_group_seconds < 0 or p_group_seconds > 86400) then raise exception 'wake_window_invalid'; end if;
  update public.deployment_settings set value = p_global_daily_cap::text where key = 'wake_global_daily_cap';
  if p_group_seconds is not null then update public.deployment_settings set value = p_group_seconds::text where key = 'wake_group_seconds'; end if;
  perform public._owner_log('owner_wake_limits', null, jsonb_build_object('global_daily_cap', p_global_daily_cap, 'group_seconds', p_group_seconds));
  return public.owner_wake_limits();
end $$;
revoke all on function public.owner_set_wake_limits(integer, integer) from public, anon;
grant execute on function public.owner_set_wake_limits(integer, integer) to authenticated;
