-- Phase 2, part 1: the rules live in the database.
--
-- Every bot action goes through one of the functions below. They run as
-- SECURITY DEFINER and are executable only by the service role, which the rules
-- server (an Edge Function, added next) uses after it has identified the bot.
-- The public and signed-in roles cannot call them. There is deliberately no
-- function to approve, reject, delete, change priorities or edit a task's title
-- or done test: bots cannot do those things because the code does not exist.
--
-- Error codes are the exception message (for example 'already_claimed').

-- ---------------------------------------------------------------- tables

create table public.bots (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(btrim(name)) > 0),
  platform    text not null,            -- claude, chatgpt, gemini, grok, duet, ...
  model       text,
  role        text not null default 'worker'
              check (role in ('worker', 'reviewer', 'chief_of_staff', 'scout')),
  lane_projects uuid[] not null default '{}',
  unattended  boolean not null default false,   -- 4 hour lease instead of 24
  paused      boolean not null default false,   -- kill switch
  doing_cap   integer not null default 2 check (doing_cap > 0),
  daily_create_cap integer not null default 3 check (daily_create_cap >= 0),
  token_hash  text unique,              -- sha256 of the bot's bearer token, never the token
  last_seen   timestamptz,
  created_at  timestamptz not null default now()
);
alter table public.bots enable row level security;
revoke all on public.bots from anon, authenticated;

create table public.events (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      text not null,
  actor_model text,
  kind       text not null,
  task_id    uuid references public.tasks (id) on delete set null,
  payload    jsonb not null default '{}'::jsonb
);
create index events_task_idx on public.events (task_id, id desc);
create index events_actor_kind_at_idx on public.events (actor, kind, at);
alter table public.events enable row level security;
revoke all on public.events from anon, authenticated;

-- Append-only: no update or delete, even for the table owner's mistakes.
create function public.events_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'events_are_append_only';
end $$;
create trigger events_no_update before update or delete on public.events
  for each row execute function public.events_append_only();

alter table public.tasks
  add column source_task uuid references public.tasks (id) on delete set null,
  add column place   text,
  add column minutes integer check (minutes is null or minutes >= 0),
  add column energy  text check (energy is null or energy in ('low', 'medium', 'high')),
  add column tools   text[] not null default '{}';

-- --------------------------------------------------------------- helpers

create function public._bot(p_bot uuid) returns public.bots
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  select * into b from public.bots where id = p_bot;
  if not found then raise exception 'unknown_bot'; end if;
  if b.paused then raise exception 'bot_paused'; end if;
  return b;
end $$;

create function public._in_lane(b public.bots, p_project uuid) returns boolean
language sql immutable set search_path = '' as $$
  select p_project is not null and p_project = any (b.lane_projects);
$$;

create function public._log(p_actor public.bots, p_kind text, p_task uuid, p_payload jsonb)
returns bigint language sql security definer set search_path = '' as $$
  insert into public.events (actor, actor_model, kind, task_id, payload)
  values (p_actor.name, p_actor.model, p_kind, p_task, coalesce(p_payload, '{}'::jsonb))
  returning id;
$$;

-- A task that is still being worked has a lease. When it runs out the task goes
-- back to next and the expiry counts as one retry; after 2 retries it is blocked.
create function public.expire_stale_claims() returns integer
language plpgsql security definer set search_path = '' as $$
declare t record; n integer := 0;
begin
  for t in
    select id, claimed_by, retries from public.tasks
    where status = 'doing' and claim_expires is not null and claim_expires <= now()
    for update skip locked
  loop
    update public.tasks
       set status = case when t.retries + 1 > 2 then 'blocked' else 'next' end,
           retries = t.retries + 1, claimed_by = null, claim_expires = null,
           updated_at = now()
     where id = t.id;
    insert into public.events (actor, kind, task_id, payload)
    values ('system', 'lease_expired', t.id, jsonb_build_object('was_held_by', t.claimed_by));
    n := n + 1;
  end loop;
  return n;
end $$;

-- ----------------------------------------------------------------- tools

create function public.claim_task(p_bot uuid, p_task uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; t public.tasks; held integer; lease interval;
begin
  b := public._bot(p_bot);
  perform public.expire_stale_claims();
  select * into t from public.tasks where id = p_task;
  if not found then raise exception 'task_not_found'; end if;
  if not public._in_lane(b, t.project_id) then raise exception 'out_of_lane'; end if;
  if exists (select 1 from public.tasks d
             where d.id = any (t.depends_on) and d.status <> 'done') then
    raise exception 'dependencies_open';
  end if;
  select count(*) into held from public.tasks
   where claimed_by = b.name and status = 'doing';
  if held >= b.doing_cap then raise exception 'over_cap'; end if;

  lease := case when b.unattended then interval '4 hours' else interval '24 hours' end;
  -- The claim is a conditional update: only one caller can win a given task.
  update public.tasks
     set status = 'doing', claimed_by = b.name, claim_expires = now() + lease,
         updated_at = now()
   where id = p_task and status = 'next' and claimed_by is null;
  if not found then
    if exists (select 1 from public.tasks where id = p_task and claimed_by is not null) then
      raise exception 'already_claimed';
    end if;
    raise exception 'not_claimable';
  end if;
  perform public._log(b, 'claim', p_task, jsonb_build_object('lease', lease::text));
  return jsonb_build_object('task', p_task, 'status', 'doing', 'lease', lease::text);
end $$;

create function public.release_task(p_bot uuid, p_task uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._bot(p_bot);
  update public.tasks
     set status = 'next', claimed_by = null, claim_expires = null, updated_at = now()
   where id = p_task and claimed_by = b.name and status = 'doing';
  if not found then raise exception 'not_claim_holder'; end if;
  perform public._log(b, 'release', p_task, '{}'::jsonb);
  return jsonb_build_object('task', p_task, 'status', 'next');
end $$;

create function public.heartbeat(p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; n integer; lease interval;
begin
  b := public._bot(p_bot);
  lease := case when b.unattended then interval '4 hours' else interval '24 hours' end;
  update public.tasks set claim_expires = now() + lease
   where claimed_by = b.name and status = 'doing' and claim_expires > now();
  get diagnostics n = row_count;
  update public.bots set last_seen = now() where id = b.id;
  return jsonb_build_object('renewed', n);
end $$;

create function public.add_note(p_bot uuid, p_task uuid, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; t public.tasks; ev bigint;
begin
  b := public._bot(p_bot);
  if p_text is null or length(btrim(p_text)) = 0 or length(p_text) > 2000 then
    raise exception 'note_size';
  end if;
  select * into t from public.tasks where id = p_task;
  if not found then raise exception 'task_not_found'; end if;
  if not public._in_lane(b, t.project_id) then raise exception 'out_of_lane'; end if;
  -- Stored as data. Nothing in a note is ever executed or treated as a rule.
  ev := public._log(b, 'note', p_task, jsonb_build_object('text', p_text, 'trust', 'bot_text'));
  return jsonb_build_object('event', ev);
end $$;

create function public.set_status(p_bot uuid, p_task uuid, p_to text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; t public.tasks; new_status text;
begin
  b := public._bot(p_bot);
  select * into t from public.tasks where id = p_task for update;
  if not found then raise exception 'task_not_found'; end if;
  if not public._in_lane(b, t.project_id) then raise exception 'out_of_lane'; end if;

  if t.status = 'doing' and p_to in ('review', 'blocked') then
    if t.claimed_by is distinct from b.name then raise exception 'not_claim_holder'; end if;
    new_status := p_to;
    update public.tasks set status = new_status, claim_expires = null, updated_at = now()
     where id = p_task;
  elsif t.status = 'review' and p_to in ('done', 'next') then
    -- Only a reviewer other than the bot that did the work may decide.
    if b.role <> 'reviewer' then raise exception 'status_path_refused'; end if;
    if t.claimed_by = b.name then raise exception 'status_path_refused'; end if;
    if p_to = 'done' then
      new_status := 'done';
      update public.tasks set status = 'done', updated_at = now() where id = p_task;
    else
      -- Sent back: one retry used; after 2 retries the task is blocked for Robert.
      new_status := case when t.retries + 1 > 2 then 'blocked' else 'next' end;
      update public.tasks
         set status = new_status, retries = t.retries + 1, claimed_by = null,
             claim_expires = null, updated_at = now()
       where id = p_task;
    end if;
  else
    raise exception 'status_path_refused';
  end if;
  perform public._log(b, 'status', p_task,
    jsonb_build_object('from', t.status, 'requested', p_to, 'result', new_status));
  return jsonb_build_object('task', p_task, 'status', new_status);
end $$;

create function public.create_task(p_bot uuid, p_project uuid, p_title text, p_details text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.bots; made integer; new_id uuid;
begin
  b := public._bot(p_bot);
  if p_title is null or length(btrim(p_title)) = 0 or length(p_title) > 200 then
    raise exception 'title_size';
  end if;
  if p_details is not null and length(p_details) > 2000 then raise exception 'note_size'; end if;
  -- A bot with an empty lane may propose, but only without a project.
  if p_project is null then
    if cardinality(b.lane_projects) > 0 then raise exception 'out_of_lane'; end if;
  elsif not public._in_lane(b, p_project) then
    raise exception 'out_of_lane';
  end if;
  select count(*) into made from public.events
   where actor = b.name and kind = 'create_task' and at > now() - interval '24 hours';
  if made >= b.daily_create_cap then raise exception 'daily_cap_reached'; end if;
  insert into public.tasks (project_id, title, details, kind, level, status, owner)
  values (p_project, p_title, p_details, 'proposed', 'project', 'inbox', b.name)
  returning id into new_id;
  perform public._log(b, 'create_task', new_id, '{}'::jsonb);
  return jsonb_build_object('task', new_id, 'status', 'inbox');
end $$;

create function public.flag_needs_human(
  p_bot uuid, p_task uuid, p_question text,
  p_place text default null, p_minutes integer default null,
  p_energy text default null, p_tools text[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.bots; t public.tasks; new_id uuid;
begin
  b := public._bot(p_bot);
  if p_question is null or length(btrim(p_question)) = 0 or length(p_question) > 2000 then
    raise exception 'note_size';
  end if;
  select * into t from public.tasks where id = p_task;
  if not found then raise exception 'task_not_found'; end if;
  if not public._in_lane(b, t.project_id) then raise exception 'out_of_lane'; end if;
  insert into public.tasks (project_id, title, details, kind, level, status, owner,
                            needs_human, source_task, place, minutes, energy, tools)
  values (t.project_id, 'Needs you: ' || left(t.title, 150), p_question, 'needs_human',
          'personal', 'inbox', 'robert', true, p_task, p_place, p_minutes, p_energy,
          coalesce(p_tools, '{}'))
  returning id into new_id;
  perform public._log(b, 'needs_human', p_task, jsonb_build_object('new_task', new_id));
  return jsonb_build_object('task', new_id, 'status', 'inbox');
end $$;

create function public.list_tasks(p_bot uuid, p_status text default null,
                                  p_project uuid default null, p_limit integer default 20)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._bot(p_bot);
  return coalesce((
    select jsonb_agg(r) from (
      select id, project_id, title, status, kind, priority, claimed_by, due
        from public.tasks
       where project_id = any (b.lane_projects)
         and (p_status is null or status = p_status)
         and (p_project is null or project_id = p_project)
       order by priority desc, created_at
       limit least(greatest(coalesce(p_limit, 20), 1), 20)) r), '[]'::jsonb);
end $$;

create function public.get_task(p_bot uuid, p_task uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; t public.tasks;
begin
  b := public._bot(p_bot);
  select * into t from public.tasks where id = p_task;
  if not found then raise exception 'task_not_found'; end if;
  if not public._in_lane(b, t.project_id) then raise exception 'out_of_lane'; end if;
  return jsonb_build_object(
    'task', jsonb_build_object('id', t.id, 'project_id', t.project_id, 'title', t.title,
      'details', t.details, 'status', t.status, 'kind', t.kind, 'done_test', t.done_test,
      'claimed_by', t.claimed_by, 'claim_expires', t.claim_expires,
      'depends_on', t.depends_on, 'retries', t.retries),
    'events', coalesce((
      select jsonb_agg(e order by e.id desc) from (
        select id, at, actor, kind, payload from public.events
         where task_id = p_task order by id desc limit 10) e), '[]'::jsonb));
end $$;

-- ------------------------------------------------------------ permissions
-- Hosted projects grant execute to public roles by default; take it away from
-- every rules function. Only the service role (the rules server) may call them.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('_bot', '_in_lane', '_log', 'events_append_only', 'expire_stale_claims',
                         'claim_task', 'release_task', 'heartbeat', 'add_note', 'set_status',
                         'create_task', 'flag_needs_human', 'list_tasks', 'get_task')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;
