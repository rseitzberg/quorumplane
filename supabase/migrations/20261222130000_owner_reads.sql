-- Owner-only reads for the project page, the project list and the bot profile. Every list is paged with a cursor
-- (newest first, or in the manual order for tasks), so a long history stays fast. Only the owner can call them.

-- Events remember the project of their task when they happen, so a project's activity is one indexed lookup.
alter table public.events add column project_id uuid;
create function public._event_project() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if NEW.project_id is null and NEW.task_id is not null then
    select t.project_id into NEW.project_id from public.tasks t where t.id = NEW.task_id;
  end if;
  return NEW;
end $$;
create trigger events_project before insert on public.events for each row execute function public._event_project();
alter table public.events disable trigger events_no_update;
update public.events e set project_id = t.project_id from public.tasks t where t.id = e.task_id and e.project_id is null;
alter table public.events enable trigger events_no_update;
create index events_project_idx on public.events (project_id, id desc) where project_id is not null;
create index events_actor_id_idx on public.events (actor, id desc);
create index entries_bot_id_idx on public.entries (bot, created_at desc, id desc);

create function public._task_row(t public.tasks) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'title', t.title, 'status', t.status, 'parent_id', t.parent_id, 'section_id', t.section_id,
    'sort_order', t.sort_order, 'assigned_to', t.assigned_to, 'claimed_by', t.claimed_by, 'due', t.due, 'priority', t.priority,
    'private', t.private, 'hidden', public._task_hidden(t), 'level', t.level, 'needs_human', t.needs_human, 'kind', t.kind,
    'project_id', t.project_id, 'created_at', t.created_at, 'updated_at', t.updated_at, 'completed_at', t.completed_at,
    'children', (select count(*) from public.tasks c where c.parent_id = t.id))
$$;

create function public.owner_projects_list(p_limit integer default 200) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return coalesce((select jsonb_agg(r order by r.last_touched desc) from (
    select p.id, p.name, p.area, p.state, p.private, p.last_touched, p.created_at,
      (select count(*) from public.tasks t where t.project_id = p.id and t.status not in ('done', 'dropped')) as open_tasks,
      (select count(*) from public.tasks t where t.project_id = p.id and t.status = 'review') as in_review,
      (select count(*) from public.tasks t where t.project_id = p.id and t.status = 'blocked') as blocked,
      (select count(*) from public.tasks t where t.project_id = p.id and t.status = 'done' and t.completed_at > now() - interval '7 days') as done_this_week,
      coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'display_name', b.display_name, 'role', b.role, 'paused', b.paused) order by b.name)
                  from public.bots b where p.id = any (b.lane_projects)), '[]'::jsonb) as bots
    from public.projects p order by p.last_touched desc limit least(greatest(coalesce(p_limit, 200), 1), 500)) r), '[]'::jsonb);
end $$;

create function public.owner_project_overview(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.projects;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into p from public.projects where id = p_id;
  if not found then raise exception 'project_not_found'; end if;
  return jsonb_build_object(
    'project', to_jsonb(p) - 'lane_bots',
    'counts', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.tasks where project_id = p_id group by status) c), '{}'::jsonb),
    'sections', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'sort_order', s.sort_order,
        'open', (select count(*) from public.tasks t where t.section_id = s.id and t.status not in ('done', 'dropped'))) order by s.sort_order, s.id)
        from public.project_sections s where s.project_id = p_id), '[]'::jsonb),
    'unsectioned_open', (select count(*) from public.tasks t where t.project_id = p_id and t.section_id is null and t.parent_id is null and t.status not in ('done', 'dropped')),
    'bots', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'display_name', b.display_name, 'role', b.role, 'platform', b.platform,
        'paused', b.paused, 'last_seen', b.last_seen) order by b.name) from public.bots b where p_id = any (b.lane_projects)), '[]'::jsonb),
    'knowledge', jsonb_build_object('entries', (select count(*) from public.entries e where e.project_id = p_id),
        'notes', (select count(*) from public.memory_notes m where m.project_id = p_id)),
    'brief', (select jsonb_build_object('version', h.version, 'changed_by', h.changed_by, 'at', h.at) from public._rule_current('project:' || p_id) h where h.key is not null),
    'last_event_at', (select max(e.at) from public.events e where e.project_id = p_id),
    'active_sprint', (select jsonb_build_object('id', s.id, 'goal', s.goal) from public.sprints s where s.project_id = p_id and s.state = 'active' limit 1));
end $$;

create function public.owner_project_tasks(p_id uuid, p_status text default 'open', p_limit integer default 200,
                                           p_after_order integer default null, p_after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare lim integer := least(greatest(coalesce(p_limit, 200), 1), 500); rows jsonb; n integer; last public.tasks;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_status not in ('open', 'done', 'all') then raise exception 'status_path_refused'; end if;
  select coalesce(jsonb_agg(public._task_row(x) order by x.sort_order, x.id), '[]'::jsonb), count(*) into rows, n from (
    select t.* from public.tasks t
     where t.project_id = p_id
       and (p_status = 'all' or (p_status = 'open' and t.status not in ('done', 'dropped')) or (p_status = 'done' and t.status = 'done'))
       and (p_after_order is null or (t.sort_order, t.id) > (p_after_order, p_after_id))
     order by t.sort_order, t.id limit lim) x;
  if n = lim then
    select * into last from public.tasks t where t.id = (rows->(n - 1)->>'id')::uuid;
  end if;
  return jsonb_build_object('tasks', rows, 'next', case when n = lim then jsonb_build_object('after_order', last.sort_order, 'after_id', last.id) else null end);
end $$;

create function public.owner_project_activity(p_id uuid, p_before bigint default null, p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare lim integer := least(greatest(coalesce(p_limit, 30), 1), 100); rows jsonb; n integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'at', x.at, 'actor', x.actor, 'kind', x.kind, 'task_id', x.task_id, 'task_title', x.title, 'payload', x.payload) order by x.id desc), '[]'::jsonb), count(*)
    into rows, n from (
    select e.id, e.at, e.actor, e.kind, e.task_id, e.payload, t.title from public.events e left join public.tasks t on t.id = e.task_id
     where e.project_id = p_id and (p_before is null or e.id < p_before) order by e.id desc limit lim) x;
  return jsonb_build_object('events', rows, 'next_before', case when n = lim then (rows->(n - 1)->>'id')::bigint else null end);
end $$;

create function public.owner_project_knowledge(p_id uuid, p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare lim integer := least(greatest(coalesce(p_limit, 30), 1), 100); rows jsonb; n integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'title', x.title, 'trust', x.trust, 'bot', x.bot, 'tags', x.tags, 'created_at', x.created_at)
      order by x.created_at desc, x.id desc), '[]'::jsonb), count(*) into rows, n from (
    select e.* from public.entries e where e.project_id = p_id
       and (p_before_at is null or (e.created_at, e.id) < (p_before_at, p_before_id))
     order by e.created_at desc, e.id desc limit lim) x;
  return jsonb_build_object('entries', rows,
    'notes', case when p_before_at is null then coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'key', m.key, 'version', m.version, 'updated_by', m.updated_by,
        'updated_at', m.updated_at, 'size', length(m.content)) order by m.updated_at desc) from (select * from public.memory_notes where project_id = p_id order by updated_at desc limit 50) m), '[]'::jsonb) else null end,
    'next', case when n = lim then jsonb_build_object('before_at', rows->(n - 1)->>'created_at', 'before_id', rows->(n - 1)->>'id') else null end);
end $$;

create function public.owner_bot_profile(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.bots;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into b from public.bots where id = p_id;
  if not found then raise exception 'unknown_bot'; end if;
  return jsonb_build_object(
    'bot', jsonb_build_object('id', b.id, 'name', b.name, 'display_name', b.display_name, 'platform', b.platform, 'model', b.model, 'role', b.role,
      'paused', b.paused, 'unattended', b.unattended, 'doing_cap', b.doing_cap, 'connection_name', b.connection_name, 'platform_source', b.platform_source,
      'last_seen', b.last_seen, 'created_at', b.created_at, 'parent_bot', b.parent_bot),
    'connection', (select jsonb_build_object('id', c.id, 'name', c.name, 'display_name', c.display_name) from public.bots c where c.id = b.parent_bot),
    'sub_bots', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'display_name', s.display_name, 'role', s.role, 'paused', s.paused) order by s.name)
        from public.bots s where s.parent_bot = b.id), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'private', p.private) order by p.name)
        from public.projects p where p.id = any (b.lane_projects)), '[]'::jsonb),
    'counts', jsonb_build_object(
      'holding', (select count(*) from public.tasks t where t.claimed_by = b.name and t.status = 'doing'),
      'assigned', (select count(*) from public.tasks t where t.assigned_to = b.name and t.status not in ('done', 'dropped')),
      'entries', (select count(*) from public.entries e where e.bot = b.name),
      'events_7d', (select count(*) from public.events e where e.actor = b.name and e.at > now() - interval '7 days')),
    'last_event_at', (select max(e.at) from public.events e where e.actor = b.name),
    'last_capability_report', (select r.created_at from public.capability_reports r where r.bot_id = b.id order by r.created_at desc limit 1));
end $$;

create function public.owner_bot_activity(p_id uuid, p_before bigint default null, p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.bots; lim integer := least(greatest(coalesce(p_limit, 30), 1), 100); rows jsonb; n integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into b from public.bots where id = p_id;
  if not found then raise exception 'unknown_bot'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'at', x.at, 'kind', x.kind, 'task_id', x.task_id, 'task_title', x.title, 'project_id', x.project_id, 'payload', x.payload) order by x.id desc), '[]'::jsonb), count(*)
    into rows, n from (
    select e.id, e.at, e.kind, e.task_id, e.project_id, e.payload, t.title from public.events e left join public.tasks t on t.id = e.task_id
     where e.actor = b.name and (p_before is null or e.id < p_before) order by e.id desc limit lim) x;
  return jsonb_build_object('events', rows, 'next_before', case when n = lim then (rows->(n - 1)->>'id')::bigint else null end);
end $$;

create function public.owner_bot_knowledge(p_id uuid, p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.bots; lim integer := least(greatest(coalesce(p_limit, 30), 1), 100); rows jsonb; n integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into b from public.bots where id = p_id;
  if not found then raise exception 'unknown_bot'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'title', x.title, 'trust', x.trust, 'project_id', x.project_id, 'tags', x.tags, 'created_at', x.created_at)
      order by x.created_at desc, x.id desc), '[]'::jsonb), count(*) into rows, n from (
    select e.* from public.entries e where e.bot = b.name
       and (p_before_at is null or (e.created_at, e.id) < (p_before_at, p_before_id))
     order by e.created_at desc, e.id desc limit lim) x;
  return jsonb_build_object('entries', rows,
    'notes', case when p_before_at is null then coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'key', m.key, 'scope', m.scope, 'project_id', m.project_id, 'version', m.version,
        'updated_at', m.updated_at, 'size', length(m.content)) order by m.updated_at desc) from (select * from public.memory_notes where updated_by = b.name order by updated_at desc limit 50) m), '[]'::jsonb) else null end,
    'next', case when n = lim then jsonb_build_object('before_at', rows->(n - 1)->>'created_at', 'before_id', rows->(n - 1)->>'id') else null end);
end $$;

create function public.owner_bot_tasks(p_id uuid, p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.bots;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into b from public.bots where id = p_id;
  if not found then raise exception 'unknown_bot'; end if;
  return coalesce((select jsonb_agg(public._task_row(x) order by x.updated_at desc) from (
    select t.* from public.tasks t where t.claimed_by = b.name or t.assigned_to = b.name order by t.updated_at desc
     limit least(greatest(coalesce(p_limit, 50), 1), 200)) x), '[]'::jsonb);
end $$;

revoke all on function public._event_project(), public._task_row(public.tasks), public.owner_projects_list(integer), public.owner_project_overview(uuid),
  public.owner_project_tasks(uuid, text, integer, integer, uuid), public.owner_project_activity(uuid, bigint, integer),
  public.owner_project_knowledge(uuid, timestamptz, uuid, integer), public.owner_bot_profile(uuid), public.owner_bot_activity(uuid, bigint, integer),
  public.owner_bot_knowledge(uuid, timestamptz, uuid, integer), public.owner_bot_tasks(uuid, integer) from public, anon, authenticated;
grant execute on function public.owner_projects_list(integer), public.owner_project_overview(uuid), public.owner_project_tasks(uuid, text, integer, integer, uuid),
  public.owner_project_activity(uuid, bigint, integer), public.owner_project_knowledge(uuid, timestamptz, uuid, integer), public.owner_bot_profile(uuid),
  public.owner_bot_activity(uuid, bigint, integer), public.owner_bot_knowledge(uuid, timestamptz, uuid, integer), public.owner_bot_tasks(uuid, integer) to authenticated;
