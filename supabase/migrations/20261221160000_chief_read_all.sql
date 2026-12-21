-- Full working access for the chief of staff (Robert's decision, Dec 21): it reads and works
-- tasks in every project without needing a lane (never Robert's personal list, never a project
-- whose name mentions recovery). It can create, update, assign, comment on and move tasks.
-- It cannot approve proposals, make another chief of staff, change its own role or lane, or
-- delete anything (events stay append-only). Every action is logged as before.

create function public._can_read(b public.bots, p_project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public._in_lane(b, p_project)
$$;

-- Every tool that checks "is this project in my lane" now also lets the chief of staff in.
create or replace function public._in_lane(b public.bots, p_project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_project is not null and (p_project = any (b.lane_projects) or (
    b.role = 'chief_of_staff'
    and not exists (select 1 from public.projects pr where pr.id = p_project and pr.name ~* 'recover')))
$$;

create or replace function public.list_tasks(p_bot uuid, p_status text default null,
                                             p_project uuid default null, p_limit integer default 20)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._bot(p_bot);
  return coalesce((
    select jsonb_agg(r) from (
      select id, project_id, title, status, kind, priority, claimed_by, due
        from public.tasks
       where public._can_read(b, project_id)
         and (p_status is null or status = p_status)
         and (p_project is null or project_id = p_project)
       order by priority desc, created_at
       limit least(greatest(coalesce(p_limit, 20), 1), 20)) r), '[]'::jsonb);
end $$;

create or replace function public.get_task(p_bot uuid, p_task uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; t public.tasks;
begin
  b := public._bot(p_bot);
  select * into t from public.tasks where id = p_task;
  if not found then raise exception 'task_not_found'; end if;
  if not public._can_read(b, t.project_id) then raise exception 'out_of_lane'; end if;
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

revoke all on function public._can_read(public.bots, uuid) from public, anon, authenticated;

create or replace function public.update_bot(p_bot uuid, p_target uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots; t public.bots; nrole text;
begin
  me := public._cos(p_bot);
  -- The chief of staff cannot change its own role or lane; the owner can.
  if p_target = me.id and (p_changes ? 'lane_projects' or p_changes ? 'role') then raise exception 'status_path_refused'; end if;
  select * into t from public.bots where id = p_target;
  if not found then raise exception 'unknown_bot'; end if;
  if t.role = 'chief_of_staff' and t.id <> me.id then raise exception 'status_path_refused'; end if;
  nrole := coalesce(p_changes->>'role', t.role);
  if nrole = 'chief_of_staff' and t.role <> 'chief_of_staff' then raise exception 'status_path_refused'; end if;
  if nrole not in ('worker', 'reviewer', 'chief_of_staff', 'scout') then raise exception 'status_path_refused'; end if;
  update public.bots set
    name = coalesce(nullif(btrim(p_changes->>'name'), ''), name),
    platform = coalesce(nullif(btrim(p_changes->>'platform'), ''), platform),
    model = coalesce(p_changes->>'model', model),
    role = nrole,
    lane_projects = case when p_changes ? 'lane_projects'
      then array(select v::uuid from jsonb_array_elements_text(p_changes->'lane_projects') v) else lane_projects end,
    unattended = coalesce((p_changes->>'unattended')::boolean, unattended),
    doing_cap = coalesce((p_changes->>'doing_cap')::int, doing_cap),
    daily_create_cap = coalesce((p_changes->>'daily_create_cap')::int, daily_create_cap)
  where id = t.id returning * into t;
  perform public._log(me, 'bot_updated', null, jsonb_build_object('bot', t.id, 'changes', p_changes));
  return jsonb_build_object('id', t.id, 'name', t.name, 'role', t.role, 'lane_projects', t.lane_projects,
    'unattended', t.unattended, 'paused', t.paused);
end $$;

-- Chief of staff only: edit and assign any task in its reach. Not done/doing/review (those follow
-- the claim and review paths), no deleting. Logged with the fields it changed.
create function public.update_task(p_bot uuid, p_task uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots; t public.tasks; ns text;
begin
  me := public._cos(p_bot);
  select * into t from public.tasks where id = p_task for update;
  if not found then raise exception 'task_not_found'; end if;
  if not public._in_lane(me, t.project_id) then raise exception 'out_of_lane'; end if;
  ns := coalesce(p_changes->>'status', t.status);
  if ns <> t.status and (ns not in ('inbox', 'next', 'waiting', 'someday', 'dropped') or t.status in ('doing', 'review', 'done')) then
    raise exception 'status_path_refused';
  end if;
  if p_changes ? 'project_id' and not public._in_lane(me, (p_changes->>'project_id')::uuid) then raise exception 'out_of_lane'; end if;
  if length(coalesce(p_changes->>'title', 'x')) > 200 or length(coalesce(p_changes->>'details', '')) > 2000 then raise exception 'note_size'; end if;
  update public.tasks set
    title = coalesce(nullif(btrim(p_changes->>'title'), ''), title),
    details = case when p_changes ? 'details' then p_changes->>'details' else details end,
    done_test = case when p_changes ? 'done_test' then p_changes->>'done_test' else done_test end,
    owner = case when p_changes ? 'owner_bot' then nullif(p_changes->>'owner_bot', '') else owner end,
    priority = coalesce((p_changes->>'priority')::int, priority),
    project_id = coalesce((p_changes->>'project_id')::uuid, project_id),
    status = ns,
    updated_at = now()
   where id = p_task returning * into t;
  perform public._log(me, 'task_updated', p_task, jsonb_build_object('fields', (select jsonb_agg(k) from jsonb_object_keys(p_changes) k)));
  return jsonb_build_object('task', t.id, 'status', t.status, 'owner', t.owner);
end $$;
revoke all on function public.update_task(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_task(uuid, uuid, jsonb) to service_role;

-- Knowledge-base records follow the same reach.
create or replace function public.list_entries(p_bot uuid, p_project uuid default null, p_kind text default null,
                                               p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._bot(p_bot);
  return coalesce((select jsonb_agg(x) from (
    select e.id, e.project_id, e.kind, e.title, e.data, e.trust, e.links, e.bot, e.created_at
      from public.entries e
     where public._in_lane(b, e.project_id)
       and (p_project is null or e.project_id = p_project)
       and (p_kind is null or e.kind = p_kind)
     order by e.created_at desc limit least(greatest(coalesce(p_limit, 20), 1), 50)) x), '[]'::jsonb);
end $$;
