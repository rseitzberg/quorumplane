-- Bot schedules live in Quorumplane, so they work on any platform. Two kinds:
--  * checkin: the times a bot checks for work. A queued start waits for the next of these times. Without one a bot is started
--    whenever work waits, as before. Some work never waits: an urgent task (priority 3, or due today or overdue), anything the
--    owner just did (assigned, answered, commented) and a scheduled job whose time has come.
--  * job: something to do at set times. At each time a task is put on the bot's list (status next), which starts it the usual way.
--    One open copy per job, never a pile.
-- Times are times of day in a named time zone. The owner sets schedules on the screen; the chief of staff sets them for him.
-- Every limit on starts still applies: Pause, Light's number, the waits and the fixed ceilings.
create table public.bot_schedules (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references public.bots (id) on delete cascade,
  kind text not null check (kind in ('checkin', 'job')),
  times time[] not null check (cardinality(times) between 1 and 96),
  days smallint[] not null default '{1,2,3,4,5,6,7}' check (cardinality(days) between 1 and 7 and days <@ '{1,2,3,4,5,6,7}'::smallint[]),  -- 1 = Monday
  tz text not null,
  title text check (title is null or length(title) <= 160),
  details text check (details is null or length(details) <= 2000),
  project_id uuid references public.projects (id) on delete cascade,
  enabled boolean not null default true,
  set_by text not null,
  last_slot timestamptz not null default now(),   -- the last time already dealt with (a job never runs for a time before it was saved)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind = 'checkin' or length(btrim(coalesce(title, ''))) > 0)
);
create unique index bot_schedules_one_checkin on public.bot_schedules (bot_id) where kind = 'checkin';
alter table public.bot_schedules enable row level security;
revoke all on public.bot_schedules from anon, authenticated;

alter table public.tasks add column schedule_id uuid references public.bot_schedules (id) on delete set null;
create index tasks_schedule on public.tasks (schedule_id) where schedule_id is not null;

-- ---------- times ----------
-- the latest scheduled time at or before p_at, and the first one after it (null if none within a week)
create function public._sched_last(p_times time[], p_days smallint[], p_tz text, p_at timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select max(x.s) from (
    select (((p_at at time zone p_tz)::date - i) + t) at time zone p_tz as s, (p_at at time zone p_tz)::date - i as d
      from generate_series(0, 7) i, unnest(p_times) t) x
   where x.s <= p_at and extract(isodow from x.d)::smallint = any (p_days)
$$;
create function public._sched_next(p_times time[], p_days smallint[], p_tz text, p_at timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select min(x.s) from (
    select (((p_at at time zone p_tz)::date + i) + t) at time zone p_tz as s, (p_at at time zone p_tz)::date + i as d
      from generate_series(0, 8) i, unnest(p_times) t) x
   where x.s > p_at and extract(isodow from x.d)::smallint = any (p_days)
$$;

create function public._owner_tz() returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select s.value from public.deployment_settings s where s.key = 'owner_timezone'), 'UTC')
$$;

-- ---------- what does not wait for the next check time ----------
create function public._urgent_waiting(p_bot public.bots, p_since timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.comments c where c.bot = p_bot.name and c.author = 'owner' and c.seen_at is null)
      or exists (select 1 from public.tasks t
                  where t.assigned_to = p_bot.name and t.status = 'next' and t.claimed_by is null and not t.private
                    -- the same projects an automatic start looks at: a private one only for a bot on its access list
                    and not exists (select 1 from public.projects p where p.id = t.project_id
                                     and ((p.private and not exists (select 1 from public.project_access pa where pa.project_id = p.id and pa.bot_id = p_bot.id and not p.never_share))
                                          or p.state in ('parked', 'closed')))
                    and (t.priority >= 3
                         or t.due <= (now() at time zone public._owner_tz())::date
                         or (t.schedule_id is not null and t.created_at > coalesce(p_since, '-infinity'))
                         or exists (select 1 from public.events e where e.task_id = t.id and e.actor = 'owner' and e.at > coalesce(p_since, now() - interval '1 day'))))
      or exists (select 1 from public.tasks t
                  where t.asked_by = p_bot.name and t.status = 'done' and t.answer_seen_at is null and not t.private
                    and t.completed_at > coalesce(p_since, '-infinity')
                    and exists (select 1 from public.events e where e.task_id = t.id and e.actor = 'owner' and e.at > coalesce(p_since, now() - interval '1 day')))
$$;

-- may a start queued since p_pending go now?
create function public._checkin_ok(p_bot uuid, p_pending timestamptz, p_last_wake timestamptz) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare s public.bot_schedules; b public.bots; slot timestamptz;
begin
  select * into s from public.bot_schedules where bot_id = p_bot and kind = 'checkin' and enabled;
  if not found then return true; end if;
  slot := public._sched_last(s.times, s.days, s.tz, now());
  if slot is not null and p_pending is not null and slot >= p_pending then return true; end if;
  select * into b from public.bots where id = p_bot;
  return public._urgent_waiting(b, p_last_wake);
end $$;
revoke all on function public._sched_last(time[], smallint[], text, timestamptz), public._sched_next(time[], smallint[], text, timestamptz),
  public._owner_tz(), public._urgent_waiting(public.bots, timestamptz), public._checkin_ok(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- a start that waits for its time is left in the queue (chosen out before the limit, so it never blocks the others), and the
-- state shown to the owner says when it is
do $mig$
declare src text; old_s text;
begin
  select pg_get_functiondef('public.wake_claim(integer)'::regprocedure) into src;
  old_s := 'order by bw.pending_since limit';
  if position(old_s in src) = 0 then raise exception 'wake_claim schedule patch did not apply'; end if;
  execute replace(src, old_s, 'and public._checkin_ok(bw.bot_id, bw.pending_since, bw.last_wake_at)
            order by bw.pending_since limit');

  select pg_get_functiondef('public._wake_state(uuid)'::regprocedure) into src;
  old_s := 'when due_at > now() then ''grouping''';
  if position(old_s in src) = 0 then raise exception '_wake_state schedule patch did not apply'; end if;
  src := replace(src, old_s, 'when not public._checkin_ok(p_bot, w.pending_since, w.last_wake_at) then ''scheduled''
    ' || old_s);
  old_s := 'if st in (''bot_cap'', ''empty_streak'') then';
  if position(old_s in src) = 0 then raise exception '_wake_state schedule time patch did not apply'; end if;
  src := replace(src, old_s, 'if st = ''scheduled'' then
    select greatest(public._sched_next(s.times, s.days, s.tz, now()), due_at) into due_at from public.bot_schedules s where s.bot_id = p_bot and s.kind = ''checkin'' and s.enabled;
  end if;
  ' || old_s);
  execute src;
end $mig$;

-- ---------- scheduled jobs ----------
-- run by the rules server's one-minute tick. A time missed by more than 12 hours is skipped.
create function public.schedules_tick() returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.bot_schedules; b public.bots; slot timestamptz; n integer := 0; tid uuid;
begin
  for s in select * from public.bot_schedules where kind = 'job' and enabled for update skip locked loop
    slot := public._sched_last(s.times, s.days, s.tz, now());
    continue when slot is null or slot <= s.last_slot;
    update public.bot_schedules set last_slot = slot where id = s.id;
    continue when slot < now() - interval '12 hours';
    select * into b from public.bots where id = s.bot_id;
    continue when b.paused or b.role = 'observer'
      or exists (select 1 from public.projects p where p.id = s.project_id and (p.private or p.state in ('parked', 'closed')))
      or exists (select 1 from public.tasks t where t.schedule_id = s.id and t.status in ('inbox', 'next', 'doing', 'blocked', 'waiting', 'someday'));
    insert into public.tasks (project_id, title, details, kind, level, status, owner, assigned_to, done_test, schedule_id)
    values (s.project_id, s.title, s.details, 'scheduled', 'project', 'next', b.name, b.name, 'Do what this task says, add a note with the result, and hand it in.', s.id)
    returning id into tid;
    insert into public.events (actor, kind, task_id, payload) values ('Schedule', 'schedule_run', tid, jsonb_build_object('bot', b.name, 'title', s.title));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.schedules_tick() from public, anon, authenticated;
grant execute on function public.schedules_tick() to service_role;

-- ---------- setting them ----------
create function public._schedule_view(s public.bot_schedules) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'kind', s.kind, 'bot_id', s.bot_id,
    'bot', (select b.name from public.bots b where b.id = s.bot_id),
    'times', (select jsonb_agg(to_char(t, 'HH24:MI') order by t) from unnest(s.times) t), 'days', to_jsonb(s.days), 'time_zone', s.tz,
    'title', s.title, 'details', s.details, 'project_id', s.project_id, 'enabled', s.enabled, 'set_by', s.set_by,
    'next', case when s.enabled then public._sched_next(s.times, s.days, s.tz, now()) end)
$$;

-- p: id (to change one), kind, times ["08:00", ...], days [1..7], time_zone, title, details, project_id, enabled. A field left
-- out of a change keeps its value. p_clean strips bot-written text the way other bot text is.
create function public._schedule_save(p_actor text, b public.bots, p jsonb, p_clean boolean) returns public.bot_schedules
language plpgsql security definer set search_path = '' as $$
declare s public.bot_schedules; old public.bot_schedules; v_times time[]; v_days smallint[]; v_tz text; v_title text; v_details text; v_project uuid; v_kind text; raw text;
begin
  if b.role = 'observer' then raise exception 'schedule_not_for_role'; end if;
  if nullif(p->>'id', '') is not null then
    select * into old from public.bot_schedules where id = (p->>'id')::uuid and bot_id = b.id for update;
    if not found then raise exception 'unknown_schedule'; end if;
  elsif p->>'kind' = 'checkin' then
    select * into old from public.bot_schedules where bot_id = b.id and kind = 'checkin' for update;
  end if;
  v_kind := coalesce(old.kind, p->>'kind');
  if v_kind is null or v_kind not in ('checkin', 'job') then raise exception 'schedule_kind'; end if;

  if p ? 'times' then
    if jsonb_typeof(p->'times') <> 'array' or exists (select 1 from jsonb_array_elements_text(p->'times') x where x !~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$') then raise exception 'schedule_times'; end if;
    select array_agg(distinct x::time order by x::time) into v_times from jsonb_array_elements_text(p->'times') x;
  else v_times := old.times; end if;
  if v_times is null or cardinality(v_times) > (case v_kind when 'job' then 24 else 96 end) then raise exception 'schedule_times'; end if;
  if p ? 'days' then
    if jsonb_typeof(p->'days') <> 'array' or exists (select 1 from jsonb_array_elements_text(p->'days') x where x !~ '^[1-7]$') then raise exception 'schedule_days'; end if;
    select array_agg(distinct x::smallint order by x::smallint) into v_days from jsonb_array_elements_text(p->'days') x;
  else v_days := coalesce(old.days, '{1,2,3,4,5,6,7}'); end if;
  if v_days is null then raise exception 'schedule_days'; end if;
  v_tz := coalesce(nullif(p->>'time_zone', ''), old.tz, (select value from public.deployment_settings where key = 'owner_timezone'));
  if v_tz is null then raise exception 'timezone_needed'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = v_tz) then raise exception 'timezone_unknown'; end if;

  if v_kind = 'job' then
    raw := case when p ? 'title' then p->>'title' else old.title end;
    v_title := case when p_clean then public._clean_text(raw, 160) else btrim(coalesce(raw, '')) end;
    if v_title = '' or length(v_title) > 160 then raise exception 'schedule_title'; end if;
    raw := case when p ? 'details' then p->>'details' else old.details end;
    if length(coalesce(raw, '')) > 2000 then raise exception 'note_size'; end if;
    v_details := nullif(case when p_clean then public._clean_text(raw, 2000) else btrim(coalesce(raw, '')) end, '');
    if v_title || ' ' || coalesce(v_details, '') ~* 'recovery (code|key|phrase)' then raise exception 'name_refused'; end if;
    v_project := case when p ? 'project_id' then nullif(p->>'project_id', '')::uuid else old.project_id end;
    if v_project is null and b.role <> 'chief_of_staff' and cardinality(b.lane_projects) = 1 then v_project := b.lane_projects[1]; end if;
    if v_project is null and b.role <> 'chief_of_staff' then raise exception 'schedule_project'; end if;
    if v_project is not null and (not exists (select 1 from public.projects x where x.id = v_project and not x.private and x.state <> 'closed')
         or not public._in_lane(b, v_project)) then raise exception 'schedule_project'; end if;
    if old.id is null and ((select count(*) from public.bot_schedules x where x.bot_id = b.id and x.kind = 'job') >= 10
         or (select count(*) from public.bot_schedules x where x.kind = 'job') >= 100) then raise exception 'schedule_limit'; end if;
  end if;

  if old.id is null then
    insert into public.bot_schedules (bot_id, kind, times, days, tz, title, details, project_id, enabled, set_by)
    values (b.id, v_kind, v_times, v_days, v_tz, v_title, v_details, v_project, coalesce((p->>'enabled')::boolean, true), p_actor) returning * into s;
  else
    update public.bot_schedules set times = v_times, days = v_days, tz = v_tz, title = v_title, details = v_details, project_id = v_project,
           enabled = coalesce((p->>'enabled')::boolean, enabled), set_by = p_actor, updated_at = now(),
           -- a new time or switching back on starts from now: nothing runs for a time already past
           last_slot = case when v_times <> times or v_days <> days or v_tz <> tz or (not enabled and coalesce((p->>'enabled')::boolean, false)) then now() else last_slot end
     where id = old.id returning * into s;
  end if;
  insert into public.events (actor, kind, payload) values (p_actor, 'schedule_set', jsonb_build_object('bot', b.name, 'schedule', s.id, 'kind', s.kind,
    'title', coalesce(s.title, 'Check times'), 'times', (public._schedule_view(s))->'times', 'days', to_jsonb(s.days), 'enabled', s.enabled));
  return s;
end $$;

create function public._schedule_remove(p_actor text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.bot_schedules;
begin
  delete from public.bot_schedules where id = p_id returning * into s;
  if not found then raise exception 'unknown_schedule'; end if;
  insert into public.events (actor, kind, payload) values (p_actor, 'schedule_removed', jsonb_build_object(
    'bot', (select name from public.bots where id = s.bot_id), 'schedule', s.id, 'kind', s.kind, 'title', coalesce(s.title, 'Check times')));
  return jsonb_build_object('removed', p_id);
end $$;
revoke all on function public._schedule_view(public.bot_schedules), public._schedule_save(text, public.bots, jsonb, boolean), public._schedule_remove(text, uuid) from public, anon, authenticated;

-- owner
create function public.owner_schedules(p_bot uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return coalesce((select jsonb_agg(public._schedule_view(s) order by s.kind, s.times[1], s.created_at)
                     from public.bot_schedules s where p_bot is null or s.bot_id = p_bot), '[]'::jsonb);
end $$;

create function public.owner_save_schedule(p_bot uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; s public.bot_schedules;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into b from public.bots where id = p_bot;
  if not found then raise exception 'unknown_bot'; end if;
  s := public._schedule_save('owner', b, p, false);
  -- the screen sends the owner's own time zone: it is what the chief of staff's schedules use too
  insert into public.deployment_settings (key, value) values ('owner_timezone', s.tz) on conflict (key) do update set value = excluded.value;
  return public._schedule_view(s);
end $$;

create function public.owner_remove_schedule(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return public._schedule_remove('owner', p_id);
end $$;
revoke all on function public.owner_schedules(uuid), public.owner_save_schedule(uuid, jsonb), public.owner_remove_schedule(uuid) from public, anon;
grant execute on function public.owner_schedules(uuid), public.owner_save_schedule(uuid, jsonb), public.owner_remove_schedule(uuid) to authenticated;

-- a job in a project that was made private after the job was saved: it does not run, and only the owner sees it
create function public._schedule_private(s public.bot_schedules) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projects p where p.id = s.project_id and p.private)
$$;
revoke all on function public._schedule_private(public.bot_schedules) from public, anon, authenticated;

-- chief of staff (through the rules server only)
create function public.chief_schedules(p_bot uuid, p_name text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public._cos(p_bot);
  if p_name is not null and not exists (select 1 from public.bots where name = p_name) then raise exception 'unknown_bot'; end if;
  return coalesce((select jsonb_agg(public._schedule_view(s) - 'bot_id' order by b.name, s.kind, s.times[1])
                     from public.bot_schedules s join public.bots b on b.id = s.bot_id
                    where (p_name is null or b.name = p_name) and not public._schedule_private(s)), '[]'::jsonb);
end $$;

create function public.chief_set_schedule(p_bot uuid, p_schedule jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots; b public.bots; s public.bot_schedules; sid uuid;
begin
  me := public._cos(p_bot);
  if (select count(*) from public.events e where e.actor = me.name and e.kind in ('schedule_set', 'schedule_removed') and e.at > now() - interval '24 hours') >= 30 then
    raise exception 'daily_cap_reached';
  end if;
  if coalesce((p_schedule->>'remove')::boolean, false) then
    sid := nullif(p_schedule->>'id', '')::uuid;
    if sid is null or exists (select 1 from public.bot_schedules x where x.id = sid and public._schedule_private(x)) then raise exception 'unknown_schedule'; end if;
    return public._schedule_remove(me.name, sid);
  end if;
  select * into b from public.bots where name = p_schedule->>'bot';
  if not found then raise exception 'unknown_bot'; end if;
  s := public._schedule_save(me.name, b, p_schedule, true);
  return public._schedule_view(s) - 'bot_id';
end $$;
revoke all on function public.chief_schedules(uuid, text), public.chief_set_schedule(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.chief_schedules(uuid, text), public.chief_set_schedule(uuid, jsonb) to service_role;

-- ---------- what a bot is told ----------
create function public._brief_schedule(b public.bots) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when count(*) = 0 then '{}'::jsonb else jsonb_build_object('schedule', jsonb_build_object(
      'check_times', (select jsonb_build_object('times', v->'times', 'days', v->'days', 'time_zone', v->'time_zone')
                        from (select public._schedule_view(c) v from public.bot_schedules c where c.bot_id = b.id and c.kind = 'checkin' and c.enabled) x),
      'jobs', (select jsonb_agg(jsonb_build_object('title', j.title, 'next', public._sched_next(j.times, j.days, j.tz, now())) order by j.title)
                 from public.bot_schedules j where j.bot_id = b.id and j.kind = 'job' and j.enabled and not public._schedule_private(j)),
      'say', case when exists (select 1 from public.bot_wake w where w.bot_id = b.id and w.enabled)
                  then 'Quorumplane starts you at these times when work waits. Scheduled jobs arrive as tasks.'
                  else 'Days count from 1 = Monday. If your platform can run you on its own routine, set it to these times (ask the owner first). Scheduled jobs arrive as tasks.' end)) end
    from public.bot_schedules s where s.bot_id = b.id and s.enabled
$$;
revoke all on function public._brief_schedule(public.bots) from public, anon, authenticated;

do $mig$
declare src text; old_s text := '|| case when b.role = ''chief_of_staff'' then jsonb_build_object(''quiet_projects''';
begin
  select pg_get_functiondef('public.my_brief(uuid)'::regprocedure) into src;
  if position(old_s in src) = 0 then raise exception 'my_brief schedule patch did not apply'; end if;
  execute replace(src, old_s, '|| public._brief_schedule(b) ' || old_s);
end $mig$;
