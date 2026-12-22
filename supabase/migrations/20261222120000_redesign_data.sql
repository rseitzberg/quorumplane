-- Data for the redesigned screens: subtasks, manual order, sections inside a project, assigning a task to a bot,
-- and owner-only paged reads for a project page and a bot profile. Nothing here is visible to bots except that a
-- task assigned to a bot can only be claimed by that bot.

-- ---------------------------------------------------------------- sections, subtasks, order, assignment
create table public.project_sections (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 60),
  sort_order integer not null default 1000000,
  created_at timestamptz not null default now()
);
create index project_sections_project_idx on public.project_sections (project_id, sort_order);
alter table public.project_sections enable row level security;
create policy owner_read_sections on public.project_sections for select to authenticated using (public.is_owner());
create policy demo_read_sections on public.project_sections for select to anon
  using (public.public_read_enabled() and not public._project_private(project_id));
grant select on public.project_sections to authenticated, anon;

alter table public.tasks
  add column parent_id   uuid references public.tasks (id) on delete restrict,
  add column sort_order  integer not null default 0,
  add column section_id  uuid references public.project_sections (id) on delete set null,
  add column assigned_to text;
create index tasks_parent_idx on public.tasks (parent_id) where parent_id is not null;
create index tasks_order_idx on public.tasks (project_id, parent_id, sort_order, id);

-- A task is hidden from bots when it, its project, or any task above it is private.
create function public._chain_private(p_parent uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with recursive up as (
    select t.id, t.parent_id, t.private, t.project_id, 1 as d from public.tasks t where t.id = p_parent
    union all
    select t.id, t.parent_id, t.private, t.project_id, up.d + 1 from public.tasks t join up on t.id = up.parent_id where up.d < 6)
  select coalesce(bool_or(up.private or exists (select 1 from public.projects pr where pr.id = up.project_id and pr.private)), false) from up
$$;
create or replace function public._task_hidden(t public.tasks) returns boolean
language sql stable security definer set search_path = '' as $$
  select t.private or exists (select 1 from public.projects pr where pr.id = t.project_id and pr.private) or public._chain_private(t.parent_id)
$$;
drop policy "demo: public may read tasks" on public.tasks;
create policy "demo: public may read tasks" on public.tasks for select to anon
  using (public.public_read_enabled() and not private and not public._project_private(project_id) and not public._chain_private(parent_id));

create function public._task_depth(p_id uuid) returns integer
language sql stable security definer set search_path = '' as $$
  with recursive up as (
    select t.parent_id, 0 as d from public.tasks t where t.id = p_id
    union all
    select t.parent_id, up.d + 1 from public.tasks t join up on t.id = up.parent_id where up.d < 8)
  select coalesce(max(d), 0) from up where parent_id is null
$$;
create function public._subtree_height(p_id uuid) returns integer
language sql stable security definer set search_path = '' as $$
  with recursive down as (
    select t.id, 0 as d from public.tasks t where t.id = p_id
    union all
    select t.id, down.d + 1 from public.tasks t join down on t.parent_id = down.id where down.d < 8)
  select coalesce(max(d), 0) from down
$$;
create function public._is_descendant(p_candidate uuid, p_of uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with recursive down as (
    select t.id, 0 as d from public.tasks t where t.parent_id = p_of
    union all
    select t.id, down.d + 1 from public.tasks t join down on t.parent_id = down.id where down.d < 8)
  select exists (select 1 from down where id = p_candidate)
$$;

-- Tree rules (one parent, at most two levels of subtasks, no loops, same project and kind as the parent) and the
-- exposure rule: a hidden task never becomes visible just because it was moved; it turns private itself.
create function public._task_tree_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare par public.tasks; was boolean; now_h boolean;
begin
  if NEW.parent_id is not null and (TG_OP = 'INSERT' or NEW.parent_id is distinct from OLD.parent_id) then
    select * into par from public.tasks where id = NEW.parent_id;
    if not found then raise exception 'parent_not_found'; end if;
    if TG_OP = 'UPDATE' and (NEW.parent_id = NEW.id or public._is_descendant(NEW.parent_id, NEW.id)) then raise exception 'task_loop'; end if;
    if par.project_id is distinct from NEW.project_id then raise exception 'parent_project_mismatch'; end if;
    if par.level <> NEW.level then raise exception 'parent_level_mismatch'; end if;
    if public._task_depth(par.id) + 1 + (case when TG_OP = 'UPDATE' then public._subtree_height(NEW.id) else 0 end) > 2 then
      raise exception 'too_deep';
    end if;
  end if;
  if TG_OP = 'UPDATE' and (NEW.parent_id is distinct from OLD.parent_id or NEW.project_id is distinct from OLD.project_id) then
    was := public._task_hidden(OLD);
    now_h := public._task_hidden(NEW);
    if was and not now_h and NEW.private is not distinct from OLD.private then NEW.private := true; end if;
  end if;
  return NEW;
end $$;
create trigger tasks_tree_guard before insert or update of parent_id, project_id on public.tasks
  for each row execute function public._task_tree_guard();

-- A new task goes last among its siblings.
create function public._task_order_default() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if NEW.sort_order = 0 then
    select coalesce(max(t.sort_order), 0) + 10 into NEW.sort_order from public.tasks t
     where t.parent_id is not distinct from NEW.parent_id and t.project_id is not distinct from NEW.project_id and t.level = NEW.level;
  end if;
  return NEW;
end $$;
create trigger tasks_order_default before insert on public.tasks for each row execute function public._task_order_default();

-- Owner functions: sections.
create function public.owner_add_section(p_project uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if not exists (select 1 from public.projects where id = p_project) then raise exception 'project_not_found'; end if;
  if (select count(*) from public.project_sections where project_id = p_project) >= 40 then raise exception 'too_many_sections'; end if;
  insert into public.project_sections (project_id, name, sort_order)
  values (p_project, public._clean_text(p_name, 60), coalesce((select max(sort_order) from public.project_sections where project_id = p_project), 0) + 10)
  returning id into sid;
  perform public._owner_log('owner_section_added', null, jsonb_build_object('section', sid));
  return jsonb_build_object('id', sid);
end $$;
create function public.owner_rename_section(p_id uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  update public.project_sections set name = public._clean_text(p_name, 60) where id = p_id;
  if not found then raise exception 'section_not_found'; end if;
  return jsonb_build_object('id', p_id);
end $$;
create function public.owner_delete_section(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  delete from public.project_sections where id = p_id;   -- its tasks keep everything and just lose the section
  if not found then raise exception 'section_not_found'; end if;
  perform public._owner_log('owner_section_deleted', null, jsonb_build_object('section', p_id));
  return jsonb_build_object('id', p_id);
end $$;
create function public.owner_reorder_section(p_id uuid, p_before uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.project_sections; ids uuid[]; pos integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into s from public.project_sections where id = p_id;
  if not found then raise exception 'section_not_found'; end if;
  select coalesce(array_agg(id order by sort_order, created_at, id), '{}') into ids from public.project_sections where project_id = s.project_id and id <> p_id;
  if p_before is not null then
    pos := array_position(ids, p_before);
    if pos is null then raise exception 'before_not_sibling'; end if;
    ids := ids[1:pos - 1] || p_id || ids[pos:];
  else ids := ids || p_id; end if;
  update public.project_sections s2 set sort_order = o.n * 10 from unnest(ids) with ordinality as o(id, n) where s2.id = o.id;
  return jsonb_build_object('id', p_id);
end $$;

-- Siblings in order (same parent, project and kind), and writing an order back.
create function public._siblings(p_parent uuid, p_project uuid, p_level text, p_skip uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id order by sort_order, created_at, id), '{}') from public.tasks
   where parent_id is not distinct from p_parent and project_id is not distinct from p_project and level = p_level and id is distinct from p_skip
$$;
create function public._write_order(p_ids uuid[]) returns void
language sql security definer set search_path = '' as $$
  update public.tasks x set sort_order = o.n * 10 from unnest(p_ids) with ordinality as o(id, n) where x.id = o.id and x.sort_order is distinct from o.n * 10
$$;

-- One function for every move: to another project, section or parent (indent), and to a place in the order.
-- p_to keys (all optional): project_id, section_id, parent_id (null = top level), before (a sibling's id; absent or null = last).
create function public.owner_move_task(p_id uuid, p_to jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; par public.tasks; np uuid; nproj uuid; nsec uuid; bef uuid; ids uuid[]; hid uuid[]; sibs uuid[]; pos integer; moved_project boolean;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into t from public.tasks where id = p_id for update;
  if not found then raise exception 'task_not_found'; end if;
  np := case when p_to ? 'parent_id' then nullif(p_to->>'parent_id', '')::uuid else t.parent_id end;
  if np is not null then
    select * into par from public.tasks where id = np;
    if not found then raise exception 'parent_not_found'; end if;
  end if;
  nproj := case when p_to ? 'project_id' then nullif(p_to->>'project_id', '')::uuid
                when p_to ? 'parent_id' and np is not null then par.project_id
                else t.project_id end;
  if nproj is not null and not exists (select 1 from public.projects where id = nproj) then raise exception 'project_not_found'; end if;
  if np is not null and par.project_id is distinct from nproj then raise exception 'parent_project_mismatch'; end if;
  moved_project := nproj is distinct from t.project_id;
  nsec := case when p_to ? 'section_id' then nullif(p_to->>'section_id', '')::uuid
               when np is not null then par.section_id
               when moved_project then null
               else t.section_id end;
  if nsec is not null and not exists (select 1 from public.project_sections where id = nsec and project_id = nproj) then raise exception 'section_not_in_project'; end if;
  bef := nullif(p_to->>'before', '')::uuid;
  with recursive down as (
    select x.id, 0 as d from public.tasks x where x.id = p_id
    union all
    select x.id, down.d + 1 from public.tasks x join down on x.parent_id = down.id where down.d < 8)
  select array_agg(id) into ids from down;
  if moved_project and exists (select 1 from public.tasks where id = any (ids) and claimed_by is not null) then raise exception 'task_claimed'; end if;
  select coalesce(array_agg(x.id), '{}') into hid from public.tasks x where x.id = any (ids) and public._task_hidden(x);
  update public.tasks set parent_id = np, project_id = nproj, section_id = nsec, updated_at = now(),
         sprint_id = case when moved_project then null else sprint_id end where id = p_id;
  update public.tasks set project_id = nproj, section_id = nsec, sprint_id = case when moved_project then null else sprint_id end
   where id = any (ids) and id <> p_id;
  -- a hidden task never becomes visible by moving: it turns private itself
  update public.tasks x set private = true where x.id = any (hid) and not public._task_hidden(x);
  sibs := public._siblings(np, nproj, t.level, p_id);
  if bef is not null then
    pos := array_position(sibs, bef);
    if pos is null then raise exception 'before_not_sibling'; end if;
    sibs := sibs[1:pos - 1] || p_id || sibs[pos:];
  else sibs := sibs || p_id; end if;
  perform public._write_order(sibs);
  perform public._owner_log('owner_task_moved', p_id, jsonb_build_object('parent', np, 'project', nproj, 'section', nsec));
  return jsonb_build_object('id', p_id, 'parent_id', np, 'project_id', nproj, 'section_id', nsec);
end $$;

create function public.owner_reorder_task(p_id uuid, p_before uuid default null) returns jsonb
language sql security definer set search_path = '' as $$
  select public.owner_move_task(p_id, jsonb_build_object('before', p_before))
$$;

create function public.owner_indent_task(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; sibs uuid[]; pos integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into t from public.tasks where id = p_id;
  if not found then raise exception 'task_not_found'; end if;
  sibs := public._siblings(t.parent_id, t.project_id, t.level, null);
  pos := array_position(sibs, p_id);
  if pos is null or pos < 2 then raise exception 'no_previous_sibling'; end if;
  return public.owner_move_task(p_id, jsonb_build_object('parent_id', sibs[pos - 1]));
end $$;

create function public.owner_outdent_task(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; par public.tasks; sibs uuid[]; pos integer; nxt uuid;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into t from public.tasks where id = p_id;
  if not found then raise exception 'task_not_found'; end if;
  if t.parent_id is null then raise exception 'already_top_level'; end if;
  select * into par from public.tasks where id = t.parent_id;
  sibs := public._siblings(par.parent_id, par.project_id, par.level, null);
  pos := array_position(sibs, par.id);
  nxt := case when pos is not null and pos < cardinality(sibs) then sibs[pos + 1] else null end;
  return public.owner_move_task(p_id, jsonb_build_object('parent_id', par.parent_id, 'before', nxt));
end $$;

create function public.owner_add_subtask(p_parent uuid, p_title text, p_details text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare par public.tasks; nid uuid;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_title is null or length(btrim(p_title)) = 0 or length(p_title) > 200 then raise exception 'title_size'; end if;
  select * into par from public.tasks where id = p_parent;
  if not found then raise exception 'parent_not_found'; end if;
  insert into public.tasks (project_id, parent_id, section_id, title, details, level, status, owner, sort_order)
  values (par.project_id, par.id, par.section_id, btrim(p_title), p_details, par.level, 'inbox', 'robert',
          coalesce((select max(sort_order) from public.tasks where parent_id = par.id), 0) + 10)
  returning id into nid;
  perform public._owner_log('owner_task_added', nid, '{}'::jsonb);
  return jsonb_build_object('id', nid);
end $$;

-- Assign a task to a bot (or clear it). Only that bot can then claim it. A hidden task cannot be assigned: bots must not see it.
create function public.owner_assign_task(p_id uuid, p_bot uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; b public.bots;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into t from public.tasks where id = p_id for update;
  if not found then raise exception 'task_not_found'; end if;
  if p_bot is null then
    update public.tasks set assigned_to = null, updated_at = now() where id = p_id;
    perform public._owner_log('owner_task_unassigned', p_id, '{}'::jsonb);
    return jsonb_build_object('id', p_id, 'assigned_to', null);
  end if;
  select * into b from public.bots where id = p_bot;
  if not found then raise exception 'unknown_bot'; end if;
  if public._task_hidden(t) then raise exception 'task_hidden_from_bots'; end if;
  if t.project_id is null then raise exception 'project_required'; end if;
  if t.status in ('done', 'dropped') then raise exception 'task_finished'; end if;
  if not public._in_lane(b, t.project_id) then raise exception 'out_of_lane'; end if;
  update public.tasks set assigned_to = b.name, updated_at = now(),
         status = case when status in ('inbox', 'waiting', 'someday') then 'next' else status end where id = p_id;
  perform public._owner_log('owner_task_assigned', p_id, jsonb_build_object('bot', b.name));
  return jsonb_build_object('id', p_id, 'assigned_to', b.name);
end $$;

-- claim_task: an assigned task is for its bot only; the bot's brief lists only what it may claim.
do $$
declare def text;
begin
  select pg_get_functiondef('public.claim_task(uuid, uuid)'::regprocedure) into def;
  if position($q$if not public._visible(b, t) then raise exception 'out_of_lane'; end if;$q$ in def) = 0 then raise exception 'claim_task anchor missing'; end if;
  def := replace(def, $q$if not public._visible(b, t) then raise exception 'out_of_lane'; end if;$q$,
    $q$if not public._visible(b, t) then raise exception 'out_of_lane'; end if;
  if t.assigned_to is not null and t.assigned_to <> b.name then raise exception 'assigned_to_other'; end if;$q$);
  execute def;
  select pg_get_functiondef('public.my_brief(uuid)'::regprocedure) into def;
  if position($q$where x.status = 'next' and x.claimed_by is null$q$ in def) = 0 then raise exception 'my_brief anchor missing'; end if;
  def := replace(def, $q$where x.status = 'next' and x.claimed_by is null$q$, $q$where x.status = 'next' and x.claimed_by is null and (x.assigned_to is null or x.assigned_to = b.name)$q$);
  execute def;
end $$;

revoke all on function public._task_depth(uuid), public._subtree_height(uuid), public._is_descendant(uuid, uuid),
  public._task_tree_guard(), public._task_order_default(), public._siblings(uuid, uuid, text, uuid), public._write_order(uuid[]),
  public.owner_add_section(uuid, text), public.owner_rename_section(uuid, text), public.owner_delete_section(uuid), public.owner_reorder_section(uuid, uuid),
  public.owner_move_task(uuid, jsonb), public.owner_reorder_task(uuid, uuid), public.owner_indent_task(uuid), public.owner_outdent_task(uuid),
  public.owner_add_subtask(uuid, text, text), public.owner_assign_task(uuid, uuid) from public, anon, authenticated;
grant execute on function public._chain_private(uuid) to anon, authenticated;   -- used by the demo read policy, like _project_private
grant execute on function public.owner_add_section(uuid, text), public.owner_rename_section(uuid, text), public.owner_delete_section(uuid),
  public.owner_reorder_section(uuid, uuid), public.owner_move_task(uuid, jsonb), public.owner_reorder_task(uuid, uuid),
  public.owner_indent_task(uuid), public.owner_outdent_task(uuid), public.owner_add_subtask(uuid, text, text), public.owner_assign_task(uuid, uuid) to authenticated;
