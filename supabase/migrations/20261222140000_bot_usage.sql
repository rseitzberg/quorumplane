-- How much each bot does inside Quorumplane, and a brake for a bot that runs away.
-- Only small hourly totals are kept (no request content, no inputs): the number of calls, reads and changes, refusals,
-- bytes in and out, items added, tasks finished, and counters for repeated identical calls (a short hash, never the call).
-- Hours older than 8 days roll into daily totals. What a bot uses on its own platform (tokens, cost) is not visible here.

create table public.bot_usage_hourly (
  bot_id uuid not null references public.bots (id) on delete cascade,
  hour timestamptz not null,
  calls integer not null default 0, reads integer not null default 0, changes integer not null default 0,
  refused integer not null default 0, blocked integer not null default 0,
  bytes_in bigint not null default 0, bytes_out bigint not null default 0,
  tasks_added integer not null default 0, notes_added integer not null default 0, entries_added integer not null default 0,
  finished integer not null default 0, claims integer not null default 0, releases integer not null default 0,
  primary key (bot_id, hour)
);
create table public.bot_usage_daily (
  bot_id uuid not null references public.bots (id) on delete cascade,
  day date not null,
  calls integer not null default 0, reads integer not null default 0, changes integer not null default 0,
  refused integer not null default 0, blocked integer not null default 0,
  bytes_in bigint not null default 0, bytes_out bigint not null default 0,
  tasks_added integer not null default 0, notes_added integer not null default 0, entries_added integer not null default 0,
  finished integer not null default 0, claims integer not null default 0, releases integer not null default 0,
  primary key (bot_id, day)
);
create table public.bot_usage_sigs (
  bot_id uuid not null references public.bots (id) on delete cascade,
  bucket timestamptz not null,
  sig text not null,
  action text not null,
  n integer not null default 0,
  primary key (bot_id, bucket, sig)
);
create table public.bot_usage_live (
  bot_id uuid primary key references public.bots (id) on delete cascade,
  refused_streak integer not null default 0,
  last_call_at timestamptz
);
create table public.bot_usage_episodes (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references public.bots (id) on delete cascade,
  level text not null check (level in ('warning', 'block')),
  code text not null,
  text text not null,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ended_at timestamptz,
  ask_deadline timestamptz,
  blocked_until timestamptz,
  owner_answer text check (owner_answer in ('leave', 'pause')),
  answered_by text,
  answered_at timestamptz,
  ping_early_at timestamptz, ping_second_at timestamptz, ping_block_at timestamptz,
  end_reason text
);
create unique index bot_usage_one_open on public.bot_usage_episodes (bot_id) where ended_at is null;
create index bot_usage_episodes_recent on public.bot_usage_episodes (started_at desc);
alter table public.bot_usage_hourly enable row level security;
alter table public.bot_usage_daily enable row level security;
alter table public.bot_usage_sigs enable row level security;
alter table public.bot_usage_live enable row level security;
alter table public.bot_usage_episodes enable row level security;   -- no policies: read only through the owner and chief functions

-- Starting limits (per hour; all are owner settings). Chosen from what normal work looks like: one task is about 20 to 30 calls,
-- a heartbeat adds up to 12 an hour, an hourly check-in 2 or 3. A very busy worker hour is about 100; a chief's review sweep
-- over 17 projects about 100 to 150. Warning at 1.5x a very busy hour, block at 4x; the chief gets double; a connection with
-- project bots under it gets its own higher limit for the whole family.
insert into public.deployment_settings (key, value) values
  ('usage_brake_on', '1'), ('usage_ask_minutes', '15'), ('usage_block_minutes', '30'),
  ('usage_warn_bot', '150'), ('usage_block_bot', '400'), ('usage_warn_chief', '300'), ('usage_block_chief', '800'),
  ('usage_warn_family', '500'), ('usage_block_family', '1200'),
  ('usage_loop_warn', '30'), ('usage_loop_block', '100'), ('usage_refused_warn', '15'), ('usage_refused_block', '100')
on conflict (key) do nothing;

-- Calls in the last 60 minutes, estimated from this hour and the weighted rest of the last one.
create function public._calls_sliding(p_bots uuid[]) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case when h.hour = date_trunc('hour', now()) then h.calls
                           else h.calls * (1 - extract(minute from now()) / 60.0) end), 0)
    from public.bot_usage_hourly h
   where h.bot_id = any (p_bots) and h.hour >= date_trunc('hour', now()) - interval '1 hour'
$$;

create function public._normal_per_hour(p_bot uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select case when count(*) >= 6 then percentile_cont(0.5) within group (order by calls) end
    from public.bot_usage_hourly where bot_id = p_bot and hour > now() - interval '7 days' and hour < date_trunc('hour', now()) and calls > 0
$$;

-- Called by the rules server after every tool call. Never raises (the server also ignores errors): counting must not break a call.
create function public.usage_record(p_bot uuid, p_tool text, p_mode text, p_refused boolean, p_in integer, p_out integer,
  p_tasks integer default 0, p_notes integer default 0, p_entries integer default 0, p_finished integer default 0,
  p_claim integer default 0, p_release integer default 0, p_sig text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; h public.bot_usage_hourly; hr timestamptz := date_trunc('hour', now()); bkt timestamptz;
  streak integer; sign integer := 0; slide numeric; fam uuid[]; conn uuid; famslide numeric; has_kids boolean;
  v_lvl text := null; v_code text; v_msg text; ep public.bot_usage_episodes; epbot uuid; ping text := null; eid uuid;
  warn_lim integer; block_lim integer; norm numeric; fin2 integer; brake boolean;
begin
  select * into b from public.bots where id = p_bot;
  if not found then return null; end if;
  insert into public.bot_usage_hourly as u (bot_id, hour, calls, reads, changes, refused, bytes_in, bytes_out, tasks_added, notes_added, entries_added, finished, claims, releases)
  values (p_bot, hr, 1, case when p_mode = 'read' then 1 else 0 end, case when p_mode = 'read' then 0 else 1 end, case when p_refused then 1 else 0 end,
          greatest(coalesce(p_in, 0), 0), greatest(coalesce(p_out, 0), 0), p_tasks, p_notes, p_entries, p_finished, p_claim, p_release)
  on conflict (bot_id, hour) do update set calls = u.calls + 1, reads = u.reads + excluded.reads, changes = u.changes + excluded.changes,
    refused = u.refused + excluded.refused, bytes_in = u.bytes_in + excluded.bytes_in, bytes_out = u.bytes_out + excluded.bytes_out,
    tasks_added = u.tasks_added + excluded.tasks_added, notes_added = u.notes_added + excluded.notes_added, entries_added = u.entries_added + excluded.entries_added,
    finished = u.finished + excluded.finished, claims = u.claims + excluded.claims, releases = u.releases + excluded.releases
  returning * into h;
  insert into public.bot_usage_live as l (bot_id, refused_streak, last_call_at) values (p_bot, case when p_refused then 1 else 0 end, now())
  on conflict (bot_id) do update set refused_streak = case when p_refused then l.refused_streak + 1 else 0 end, last_call_at = now()
  returning refused_streak into streak;
  if p_sig is not null and p_tool <> 'heartbeat' then
    bkt := hr + (floor(extract(minute from now()) / 10) * interval '10 minutes');
    insert into public.bot_usage_sigs as s (bot_id, bucket, sig, action, n) values (p_bot, bkt, p_sig, left(p_tool, 60), 1)
    on conflict (bot_id, bucket, sig) do update set n = s.n + 1 returning n into sign;
  end if;
  brake := public._setting_int('usage_brake_on', 1) = 1;
  -- how busy: this bot alone, and its whole connection when it has project bots
  slide := public._calls_sliding(array[p_bot]);
  if b.role = 'chief_of_staff' then warn_lim := public._setting_int('usage_warn_chief', 300); block_lim := public._setting_int('usage_block_chief', 800);
  else warn_lim := public._setting_int('usage_warn_bot', 150); block_lim := public._setting_int('usage_block_bot', 400); end if;
  epbot := p_bot;
  if sign >= public._setting_int('usage_loop_block', 100) then v_lvl := 'block'; v_code := 'repeat';
    v_msg := 'It made the same request ' || sign || ' times in 10 minutes (' || left(p_tool, 40) || ').';
  elsif streak >= public._setting_int('usage_refused_block', 100) then v_lvl := 'block'; v_code := 'refused';
    v_msg := 'Its last ' || streak || ' calls in a row were refused.';
  elsif slide >= block_lim then v_lvl := 'block'; v_code := 'rate';
    v_msg := 'About ' || round(slide) || ' calls in the last hour, over the limit of ' || block_lim || '.';
  elsif sign >= public._setting_int('usage_loop_warn', 30) then v_lvl := 'warning'; v_code := 'repeat';
    v_msg := 'It made the same request ' || sign || ' times in 10 minutes (' || left(p_tool, 40) || ').';
  elsif streak >= public._setting_int('usage_refused_warn', 15) then v_lvl := 'warning'; v_code := 'refused';
    v_msg := 'Its last ' || streak || ' calls in a row were refused.';
  elsif h.claims >= 8 and h.releases >= 8 then v_lvl := 'warning'; v_code := 'churn';
    v_msg := 'It picked up and gave back tasks ' || h.claims || ' and ' || h.releases || ' times this hour.';
  elsif slide >= warn_lim then v_lvl := 'warning'; v_code := 'busy';
    v_msg := 'About ' || round(slide) || ' calls in the last hour, well above its warning level of ' || warn_lim || '.';
  elsif h.calls >= 100 then
    norm := public._normal_per_hour(p_bot);
    select coalesce(sum(finished), 0) into fin2 from public.bot_usage_hourly where bot_id = p_bot and hour >= hr - interval '1 hour';
    if norm is not null and h.calls >= 5 * norm and fin2 = 0 then v_lvl := 'warning'; v_code := 'over_normal';
      v_msg := h.calls || ' calls this hour, over 5 times its normal ' || round(norm) || ', and nothing finished in the last two hours.'; end if;
  end if;
  -- the connection as a whole (a connection with project bots under it has its own, higher limit)
  conn := coalesce(b.parent_bot, b.id);
  select exists (select 1 from public.bots k where k.parent_bot = conn) into has_kids;
  if has_kids and (v_lvl is distinct from 'block') then
    select array_agg(id) into fam from public.bots where id = conn or parent_bot = conn;
    famslide := public._calls_sliding(fam);
    if famslide >= public._setting_int('usage_block_family', 1200) then v_lvl := 'block'; v_code := 'rate_family'; epbot := conn;
      v_msg := 'About ' || round(famslide) || ' calls in the last hour across the whole connection, over its limit of ' || public._setting_int('usage_block_family', 1200) || '.';
    elsif famslide >= public._setting_int('usage_warn_family', 500) and v_lvl is null then v_lvl := 'warning'; v_code := 'busy_family'; epbot := conn;
      v_msg := 'About ' || round(famslide) || ' calls in the last hour across the whole connection.';
    end if;
  end if;
  if v_lvl is null then return jsonb_build_object('ping', null); end if;
  if v_lvl = 'block' and not brake then v_lvl := 'warning'; end if;
  select * into ep from public.bot_usage_episodes where bot_id = epbot and ended_at is null for update;
  if not found then
    insert into public.bot_usage_episodes (bot_id, level, code, text, ask_deadline, blocked_until, ping_early_at, ping_block_at)
    values (epbot, v_lvl, v_code, v_msg, now() + make_interval(mins => public._setting_int('usage_ask_minutes', 15)),
            case when v_lvl = 'block' then now() + make_interval(mins => public._setting_int('usage_block_minutes', 30)) end,
            case when v_lvl = 'warning' then now() end, case when v_lvl = 'block' then now() end)
    returning id into eid;
    ping := case when v_lvl = 'block' then 'block' else 'early' end;
    perform public._log(b, case when v_lvl = 'block' then 'usage_blocked' else 'usage_warning' end, null, jsonb_build_object('episode', eid, 'code', v_code));
  else
    eid := ep.id;
    if v_lvl = 'block' and ep.level = 'warning' then
      update public.bot_usage_episodes set level = 'block', code = v_code, text = v_msg, last_seen_at = now(), blocked_until = now() + make_interval(mins => public._setting_int('usage_block_minutes', 30)),
             ping_block_at = coalesce(ping_block_at, now()) where id = ep.id;
      if ep.ping_block_at is null then ping := 'block'; end if;
      perform public._log(b, 'usage_blocked', null, jsonb_build_object('episode', eid, 'code', v_code));
    elsif v_lvl = 'block' and ep.level = 'block' then
      update public.bot_usage_episodes set last_seen_at = now(), text = v_msg,
             blocked_until = case when ep.blocked_until is null or ep.blocked_until < now() then now() + make_interval(mins => public._setting_int('usage_block_minutes', 30)) else ep.blocked_until end where id = ep.id;
    else
      update public.bot_usage_episodes set last_seen_at = now(), text = case when ep.level = 'warning' then v_msg else ep.text end where id = ep.id;
    end if;
  end if;
  return jsonb_build_object('ping', ping, 'episode', eid);
exception when others then
  return null;
end $$;

-- Asked before a tool call: is this bot (or its whole connection) blocked right now? Counts the refused attempt.
create function public.usage_gate(p_conn uuid, p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.bot_usage_episodes;
begin
  select * into e from public.bot_usage_episodes
   where bot_id in (p_conn, p_bot) and ended_at is null and level = 'block' and blocked_until > now()
   order by blocked_until desc limit 1;
  if not found then return null; end if;
  insert into public.bot_usage_hourly as u (bot_id, hour, blocked) values (p_bot, date_trunc('hour', now()), 1)
  on conflict (bot_id, hour) do update set blocked = u.blocked + 1;
  return jsonb_build_object('blocked', true, 'until', e.blocked_until, 'code', e.code, 'scope', case when e.bot_id = p_bot then 'bot' else 'connection' end);
exception when others then
  return null;
end $$;

-- Every 5 minutes: second ask when the wait ran out, end episodes that went quiet, roll old hours into days, tidy.
create function public.usage_tick() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pings jsonb := '[]'::jsonb; r record;
begin
  update public.bot_usage_episodes e set ended_at = now(), end_reason = 'paused'
   where e.ended_at is null and exists (select 1 from public.bots b where b.id = e.bot_id and b.paused);
  update public.bot_usage_episodes set ended_at = now(), end_reason = 'quiet'
   where ended_at is null and last_seen_at < now() - interval '30 minutes' and (blocked_until is null or blocked_until < now());
  for r in
    update public.bot_usage_episodes e set ping_second_at = now()
     where e.ended_at is null and e.level = 'warning' and e.ask_deadline < now() and e.owner_answer is null and e.ping_second_at is null
       and e.last_seen_at > now() - interval '10 minutes'
    returning e.id loop
    pings := pings || jsonb_build_array(jsonb_build_object('episode', r.id, 'kind', 'second'));
  end loop;
  begin
    insert into public.bot_usage_daily as d (bot_id, day, calls, reads, changes, refused, blocked, bytes_in, bytes_out, tasks_added, notes_added, entries_added, finished, claims, releases)
    select bot_id, hour::date, sum(calls), sum(reads), sum(changes), sum(refused), sum(blocked), sum(bytes_in), sum(bytes_out), sum(tasks_added), sum(notes_added), sum(entries_added), sum(finished), sum(claims), sum(releases)
      from public.bot_usage_hourly where hour < date_trunc('day', now()) - interval '7 days' group by bot_id, hour::date
    on conflict (bot_id, day) do update set calls = d.calls + excluded.calls, reads = d.reads + excluded.reads, changes = d.changes + excluded.changes,
      refused = d.refused + excluded.refused, blocked = d.blocked + excluded.blocked, bytes_in = d.bytes_in + excluded.bytes_in, bytes_out = d.bytes_out + excluded.bytes_out,
      tasks_added = d.tasks_added + excluded.tasks_added, notes_added = d.notes_added + excluded.notes_added, entries_added = d.entries_added + excluded.entries_added,
      finished = d.finished + excluded.finished, claims = d.claims + excluded.claims, releases = d.releases + excluded.releases;
    delete from public.bot_usage_hourly where hour < date_trunc('day', now()) - interval '7 days';
    delete from public.bot_usage_daily where day < current_date - 120;
    delete from public.bot_usage_sigs where bucket < now() - interval '3 hours';
  end;
  return pings;
end $$;

-- Usage totals for every bot over a range (24h, 7d or 30d), with each bot's normal level and its current state.
create function public._bots_usage(p_range text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare since timestamptz;
begin
  since := case p_range when '24h' then now() - interval '24 hours' when '7d' then now() - interval '7 days' when '30d' then now() - interval '30 days' else null end;
  if since is null then raise exception 'status_path_refused'; end if;
  return coalesce((select jsonb_agg(r order by (r->'totals'->>'calls')::bigint desc, r->>'name') from (
    select jsonb_build_object('id', b.id, 'name', b.name, 'display_name', b.display_name, 'role', b.role, 'platform', b.platform, 'parent_bot', b.parent_bot, 'paused', b.paused,
      'totals', jsonb_build_object('calls', coalesce(u.calls, 0), 'reads', coalesce(u.reads, 0), 'changes', coalesce(u.changes, 0), 'refused', coalesce(u.refused, 0),
        'blocked', coalesce(u.blocked, 0), 'bytes_in', coalesce(u.bytes_in, 0), 'bytes_out', coalesce(u.bytes_out, 0),
        'added', coalesce(u.tasks_added + u.notes_added + u.entries_added, 0), 'tasks_added', coalesce(u.tasks_added, 0), 'notes_added', coalesce(u.notes_added, 0),
        'entries_added', coalesce(u.entries_added, 0), 'finished', coalesce(u.finished, 0)),
      'normal_per_hour', (select round(public._normal_per_hour(b.id))),
      'state', (select jsonb_build_object('episode', e.id, 'level', e.level, 'code', e.code, 'text', e.text, 'since', e.started_at, 'blocked_until', e.blocked_until,
                  'ask_deadline', e.ask_deadline, 'owner_answer', e.owner_answer)
                 from public.bot_usage_episodes e where e.bot_id = b.id and e.ended_at is null)) as r
    from public.bots b
    left join lateral (
      select sum(x.calls) calls, sum(x.reads) reads, sum(x.changes) changes, sum(x.refused) refused, sum(x.blocked) blocked, sum(x.bytes_in) bytes_in, sum(x.bytes_out) bytes_out,
             sum(x.tasks_added) tasks_added, sum(x.notes_added) notes_added, sum(x.entries_added) entries_added, sum(x.finished) finished
        from (select calls, reads, changes, refused, blocked, bytes_in, bytes_out, tasks_added, notes_added, entries_added, finished from public.bot_usage_hourly where bot_id = b.id and hour >= since
              union all
              select calls, reads, changes, refused, blocked, bytes_in, bytes_out, tasks_added, notes_added, entries_added, finished from public.bot_usage_daily where bot_id = b.id and day >= since::date) x) u on true) t), '[]'::jsonb);
end $$;

create function public.owner_bots_usage(p_range text default '24h') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return public._bots_usage(p_range);
end $$;

-- One bot: hourly series with the per-hour baseline (median of the same hour of day over the previous 7 days), totals, episodes, top repeated calls.
create function public.owner_bot_usage(p_id uuid, p_hours integer default 24) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.bots; n integer := least(greatest(coalesce(p_hours, 24), 1), 168);
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into b from public.bots where id = p_id;
  if not found then raise exception 'unknown_bot'; end if;
  return jsonb_build_object(
    'bot', jsonb_build_object('id', b.id, 'name', b.name, 'display_name', b.display_name, 'role', b.role),
    'normal_per_hour', (select round(public._normal_per_hour(b.id))),
    'series', coalesce((select jsonb_agg(jsonb_build_object('hour', g.h, 'calls', coalesce(u.calls, 0), 'reads', coalesce(u.reads, 0), 'changes', coalesce(u.changes, 0),
          'refused', coalesce(u.refused, 0), 'blocked', coalesce(u.blocked, 0), 'bytes_in', coalesce(u.bytes_in, 0), 'bytes_out', coalesce(u.bytes_out, 0),
          'added', coalesce(u.tasks_added + u.notes_added + u.entries_added, 0), 'finished', coalesce(u.finished, 0),
          'baseline', (select case when count(*) >= 3 then round(percentile_cont(0.5) within group (order by x.calls)) end
                         from public.bot_usage_hourly x where x.bot_id = b.id and x.calls > 0 and x.hour >= g.h - interval '7 days' and x.hour < g.h
                          and extract(hour from x.hour at time zone 'UTC') = extract(hour from g.h at time zone 'UTC'))) order by g.h)
        from generate_series(date_trunc('hour', now()) - make_interval(hours => n - 1), date_trunc('hour', now()), interval '1 hour') g(h)
        left join public.bot_usage_hourly u on u.bot_id = b.id and u.hour = g.h), '[]'::jsonb),
    'episodes', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'level', e.level, 'code', e.code, 'text', e.text, 'started_at', e.started_at, 'ended_at', e.ended_at,
          'blocked_until', e.blocked_until, 'owner_answer', e.owner_answer, 'answered_by', e.answered_by, 'end_reason', e.end_reason) order by e.started_at desc)
        from (select * from public.bot_usage_episodes where bot_id = b.id order by started_at desc limit 10) e), '[]'::jsonb),
    'top_repeats', coalesce((select jsonb_agg(jsonb_build_object('action', s.action, 'times', s.n, 'bucket', s.bucket) order by s.n desc)
        from (select * from public.bot_usage_sigs where bot_id = b.id and bucket > now() - interval '3 hours' order by n desc limit 5) s), '[]'::jsonb));
end $$;

-- Owner: answers, lifting a block, limits.
create function public.owner_usage_alerts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('episode', e.id, 'bot_id', b.id, 'name', b.name, 'display_name', b.display_name, 'level', e.level, 'code', e.code, 'text', e.text,
      'since', e.started_at, 'blocked_until', e.blocked_until, 'ask_deadline', e.ask_deadline, 'owner_answer', e.owner_answer, 'answered_by', e.answered_by)
      order by (e.level = 'block') desc, e.started_at)
    from public.bot_usage_episodes e join public.bots b on b.id = e.bot_id where e.ended_at is null), '[]'::jsonb);
end $$;

create function public.owner_usage_answer(p_episode uuid, p_answer text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.bot_usage_episodes;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_answer not in ('leave', 'pause') then raise exception 'status_path_refused'; end if;
  select * into e from public.bot_usage_episodes where id = p_episode and ended_at is null for update;
  if not found then raise exception 'episode_not_found'; end if;
  update public.bot_usage_episodes set owner_answer = p_answer, answered_by = 'owner', answered_at = now() where id = p_episode;
  if p_answer = 'pause' then
    update public.bots set paused = true where id = e.bot_id;
    update public.bot_usage_episodes set ended_at = now(), end_reason = 'paused' where id = p_episode;
  end if;
  perform public._owner_log('usage_answered', null, jsonb_build_object('episode', p_episode, 'answer', p_answer));
  return jsonb_build_object('episode', p_episode, 'answer', p_answer);
end $$;

create function public.owner_lift_block(p_episode uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  update public.bot_usage_episodes set blocked_until = now(), ended_at = now(), end_reason = 'lifted by the owner' where id = p_episode and ended_at is null;
  if not found then raise exception 'episode_not_found'; end if;
  delete from public.bot_usage_sigs where bot_id = (select bot_id from public.bot_usage_episodes where id = p_episode);
  perform public._owner_log('usage_block_lifted', null, jsonb_build_object('episode', p_episode));
  return jsonb_build_object('episode', p_episode, 'lifted', true);
end $$;

create function public.owner_usage_limits() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare k text; o jsonb := '{}'::jsonb;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  foreach k in array array['usage_brake_on','usage_ask_minutes','usage_block_minutes','usage_warn_bot','usage_block_bot','usage_warn_chief','usage_block_chief','usage_warn_family','usage_block_family','usage_loop_warn','usage_loop_block','usage_refused_warn','usage_refused_block'] loop
    o := o || jsonb_build_object(k, public._setting_int(k, 0));
  end loop;
  return o;
end $$;

create function public.owner_set_usage_limits(p_limits jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text; v integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  for k in select jsonb_object_keys(p_limits) loop
    if k not in ('usage_brake_on','usage_ask_minutes','usage_block_minutes','usage_warn_bot','usage_block_bot','usage_warn_chief','usage_block_chief','usage_warn_family','usage_block_family','usage_loop_warn','usage_loop_block','usage_refused_warn','usage_refused_block') then
      raise exception 'limit_out_of_range'; end if;
    v := (p_limits->>k)::integer;
    if v is null or v < (case when k = 'usage_brake_on' then 0 else 1 end) or v > (case when k = 'usage_brake_on' then 1 when k like '%minutes' then 1440 else 100000 end) then raise exception 'limit_out_of_range'; end if;
    insert into public.deployment_settings (key, value) values (k, v::text) on conflict (key) do update set value = excluded.value;
  end loop;
  perform public._owner_log('usage_limits_changed', null, p_limits);
  return public.owner_usage_limits();
end $$;

-- Chief of staff: sees alerts in its brief and an overview, records the owner's answer, and may pause a bot (but never itself).
create function public._usage_alerts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('episode', e.id, 'bot', b.name, 'display_name', b.display_name, 'level', e.level, 'code', e.code, 'text', e.text,
      'since', e.started_at, 'blocked_until', e.blocked_until, 'ask_deadline', e.ask_deadline, 'owner_answer', e.owner_answer,
      'may_pause', (e.level = 'warning' and e.owner_answer is null and e.ask_deadline < now() and b.role <> 'chief_of_staff') or e.owner_answer = 'pause')
      order by (e.level = 'block') desc, e.started_at), '[]'::jsonb)
    from public.bot_usage_episodes e join public.bots b on b.id = e.bot_id where e.ended_at is null
$$;

create function public.usage_overview(p_bot uuid, p_range text default '24h') returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public._cos(p_bot);
  return public._bots_usage(p_range);
end $$;

create function public.usage_owner_answer(p_bot uuid, p_episode uuid, p_answer text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots; e public.bot_usage_episodes; tgt public.bots;
begin
  me := public._cos(p_bot);
  if p_answer not in ('leave', 'pause') then raise exception 'status_path_refused'; end if;
  select * into e from public.bot_usage_episodes where id = p_episode and ended_at is null for update;
  if not found then raise exception 'episode_not_found'; end if;
  select * into tgt from public.bots where id = e.bot_id;
  if tgt.id = me.id or tgt.parent_bot = me.id then raise exception 'cannot_answer_for_itself'; end if;
  update public.bot_usage_episodes set owner_answer = p_answer, answered_by = 'chief of staff, relaying the owner', answered_at = now() where id = p_episode;
  perform public._log(me, 'usage_answer_recorded', null, jsonb_build_object('episode', p_episode, 'answer', p_answer));
  return jsonb_build_object('episode', p_episode, 'answer', p_answer);
end $$;

-- The chief cannot pause itself (that would dodge the log); everything else about pausing is unchanged.
create or replace function public.set_paused(p_bot uuid, p_target uuid, p_paused boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots;
begin
  me := public._cos(p_bot);
  if p_target = me.id then raise exception 'cannot_pause_self'; end if;
  update public.bots set paused = p_paused where id = p_target;
  if not found then raise exception 'unknown_bot'; end if;
  perform public._log(me, case when p_paused then 'bot_paused' else 'bot_unpaused' end, null, jsonb_build_object('bot', p_target));
  return jsonb_build_object('id', p_target, 'paused', p_paused);
end $$;

-- The chief's brief carries the alerts.
do $$
declare def text;
begin
  select pg_get_functiondef('public.my_brief(uuid)'::regprocedure) into def;
  if position($q$'rules_version', public._rules_version(b),$q$ in def) = 0 then raise exception 'my_brief anchor missing'; end if;
  def := replace(def, $q$'rules_version', public._rules_version(b),$q$,
    $q$'rules_version', public._rules_version(b), 'usage_alerts', case when b.role = 'chief_of_staff' then public._usage_alerts() end,$q$);
  execute def;
end $$;

-- A default rule the owner already edited is never overwritten: the new default waits as a proposal on the Rules screen.
create or replace function public._seed_rule(p_key text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare cur public.rule_history; nb text := btrim(p_body);
begin
  cur := public._rule_current(p_key);
  if cur.key is null or (cur.changed_by = 'seed' and cur.body is distinct from nb) then
    perform public._rule_put(p_key, p_body, 'seed', 'default');
  elsif cur.changed_by <> 'seed' and cur.body is distinct from nb
        and not exists (select 1 from public.rule_proposals where key = p_key and body = nb) then
    insert into public.rule_proposals (key, body, reason, bot, base_version)
    values (p_key, nb, 'New default wording from a Quorumplane update. You edited this rule, so nothing was changed; compare and approve if you want it.', 'quorumplane update', cur.version);
  end if;
end $$;

revoke all on function public._calls_sliding(uuid[]), public._normal_per_hour(uuid),
  public.usage_record(uuid, text, text, boolean, integer, integer, integer, integer, integer, integer, integer, integer, text),
  public.usage_gate(uuid, uuid), public.usage_tick(), public._bots_usage(text), public.owner_bots_usage(text), public.owner_bot_usage(uuid, integer),
  public.owner_usage_alerts(), public.owner_usage_answer(uuid, text), public.owner_lift_block(uuid), public.owner_usage_limits(), public.owner_set_usage_limits(jsonb),
  public._usage_alerts(), public.usage_overview(uuid, text), public.usage_owner_answer(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.usage_record(uuid, text, text, boolean, integer, integer, integer, integer, integer, integer, integer, integer, text),
  public.usage_gate(uuid, uuid), public.usage_tick(), public.usage_overview(uuid, text), public.usage_owner_answer(uuid, uuid, text) to service_role;
grant execute on function public.owner_bots_usage(text), public.owner_bot_usage(uuid, integer), public.owner_usage_alerts(), public.owner_usage_answer(uuid, text),
  public.owner_lift_block(uuid), public.owner_usage_limits(), public.owner_set_usage_limits(jsonb) to authenticated;

-- Chief of staff rule: the ask-first steps for usage alerts (an edited rule is kept and the new text waits as a proposal).
select public._seed_rule('role:chief_of_staff', $rule$You are the chief of staff. In my_brief, read to_review, waiting_work and quiet_projects. Sign off other bots' finished work with review_task (approve or send_back; a note is always required; never your own tasks or ones flagged for the owner). Signing off a task approves nothing else. You prepare, the owner confirms: you never approve your own proposals, spend or move money, send messages as the owner to new people, see passwords, keys or account settings, change your own permissions or create another chief of staff, delete anything for good, or touch anything about recovery. You may create project bots, pause bots and propose changes. Once a month, call request_capability_reports so each bot files its capability report. Use waiting_work to see which projects have tasks nobody is working on, and tell the owner in your own channel, not by creating extra tasks. Usage alerts: my_brief has usage_alerts, bots that may be stuck or overused (the same request over and over, many refusals, tasks picked up and dropped, far busier than normal). For each one: 1) tell the owner at once in plain words, with the bot and the reason, and ask whether to leave it running or pause it; 2) record their answer with usage_owner_answer (leave or pause) when they give it to you, since they can also answer in the app; 3) if they have not answered when may_pause turns true (normally after 15 minutes) and the problem continues, pause the bot with pause_bot and tell them; if they said leave, do not pause it. A block (level block) is the server's own stop: do not try to work around it and tell the owner. Never pause yourself, raise limits or lift a block: only the owner can. If the alert is about you, say so and stop what you are doing. usage_overview shows how much each bot does.$rule$);
