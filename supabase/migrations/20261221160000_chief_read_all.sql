-- The chief of staff can read tasks in every project (not Robert's personal list, and never a
-- recovery project), read-only, so it can see the details behind an alert. It can no longer
-- change its own lane; only the owner can.

create function public._can_read(b public.bots, p_project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public._in_lane(b, p_project) or (
    b.role = 'chief_of_staff' and p_project is not null
    and not exists (select 1 from public.projects pr where pr.id = p_project and pr.name ~* 'recover'))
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
  -- The chief of staff cannot change its own lane (hostile text could widen its reach); the owner can.
  if p_target = me.id and p_changes ? 'lane_projects' then raise exception 'status_path_refused'; end if;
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
