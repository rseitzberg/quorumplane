-- A locked project bot (key required) may see and work on the tasks of its own PRIVATE project. Nobody else may: the chief,
-- other bots, search, standup, observer, pings and phone alerts keep using the old rules, which hide a private project whole.
-- Still hidden from the locked bot: recovery-named projects and tasks, and any task (or task above it) Robert marked private one by one.
-- Automatic starts for such a project are not covered: the wake paths still skip private projects.

create function public._locked_lane(b public.bots, p_project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(b.key_required, false) and b.parent_bot is not null and b.role <> 'chief_of_staff' and not b.paused
    and p_project is not null and p_project = any (b.lane_projects)
    and exists (select 1 from public.projects pr where pr.id = p_project and pr.private and pr.name !~* 'recover')
$$;
-- a task marked private by hand, here or anywhere above it (the project being private does not count)
create function public._chain_task_private(p_parent uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with recursive up as (
    select t.id, t.parent_id, t.private, 1 as d from public.tasks t where t.id = p_parent
    union all
    select t.id, t.parent_id, t.private, up.d + 1 from public.tasks t join up on t.id = up.parent_id where up.d < 6)
  select coalesce(bool_or(up.private), false) from up
$$;
create function public._hidden_from(b public.bots, t public.tasks) returns boolean
language sql stable security definer set search_path = '' as $$
  select public._task_hidden(t) and not (
    public._locked_lane(b, t.project_id) and not t.private and t.title !~* 'recover' and not public._chain_task_private(t.parent_id))
$$;
revoke all on function public._locked_lane(public.bots, uuid), public._chain_task_private(uuid), public._hidden_from(public.bots, public.tasks) from public, anon, authenticated;

-- The bot functions were patched in place by earlier migrations, so patch their current text the same way (and fail loudly
-- if a pattern no longer matches, so this never silently does nothing).
create function pg_temp._patch(p_name text, p_bv text) returns void language plpgsql as $f$
declare oid_ oid; def text; new text;
begin
  select p.oid into strict oid_ from pg_proc p where p.proname = p_name and p.pronamespace = 'public'::regnamespace;
  def := pg_get_functiondef(oid_); new := def;
  new := regexp_replace(new, 'public\._task_hidden\((\w+)\)', 'public._hidden_from(' || p_bv || ', \1)', 'g');
  new := replace(new, 'and not p.private)', 'and (not p.private or public._locked_lane(' || p_bv || ', p.id)))');
  new := replace(new, 'where not p.private and p.name', 'where (not p.private or public._locked_lane(' || p_bv || ', p.id)) and p.name');
  new := replace(new, 'or exists (select 1 from public.projects p where p.id = pid and p.private)', 'or (exists (select 1 from public.projects p where p.id = pid and p.private) and not public._locked_lane(' || p_bv || ', pid))');
  new := replace(new, 'not exists (select 1 from public.projects pr where pr.id = p_project and pr.private)', '(not exists (select 1 from public.projects pr where pr.id = p_project and pr.private) or public._locked_lane(b, p_project))');
  if new = def then raise exception 'locked_bot_patch_nothing_changed: %', p_name; end if;
  execute new;
end $f$;
select pg_temp._patch('_in_lane', 'b');
select pg_temp._patch('_visible', 'b');
select pg_temp._patch('get_task', 'b');
select pg_temp._patch('claim_task', 'b');
select pg_temp._patch('update_task', 'me');
select pg_temp._patch('set_status', 'b');
select pg_temp._patch('add_note', 'b');
select pg_temp._patch('flag_needs_human', 'b');
select pg_temp._patch('submit_proposal', 'b');
select pg_temp._patch('my_brief', 'b');
select pg_temp._patch('list_tasks', 'b');
select pg_temp._patch('set_plan', 'b');
select pg_temp._patch('list_projects', 'b');
