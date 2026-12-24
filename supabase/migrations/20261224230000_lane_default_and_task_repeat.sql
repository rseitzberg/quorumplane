-- 1. A project bot with exactly one project in its lane may leave project_id out of create_task: the task goes to that project
--    (it used to be refused as out_of_lane with no explanation). The answer now names the project.
do $mig$
declare src text;
begin
  select pg_get_functiondef(p.oid) into src from pg_proc p where p.proname = 'create_task' and p.pronamespace = 'public'::regnamespace;
  if position($q$  if p_project is null then
    if cardinality(b.lane_projects) > 0 then raise exception 'out_of_lane'; end if;$q$ in src) = 0 then raise exception 'create_task patch 1 did not apply'; end if;
  src := replace(src, $q$  if p_project is null then
    if cardinality(b.lane_projects) > 0 then raise exception 'out_of_lane'; end if;$q$,
  $q$  if p_project is null and cardinality(b.lane_projects) = 1 then p_project := b.lane_projects[1]; end if;
  if p_project is null then
    if cardinality(b.lane_projects) > 0 then raise exception 'out_of_lane'; end if;$q$);
  if position($q$return jsonb_build_object('task', new_id, 'status', st, 'owner', coalesce(p_owner, b.name));$q$ in src) = 0 then raise exception 'create_task patch 2 did not apply'; end if;
  src := replace(src, $q$return jsonb_build_object('task', new_id, 'status', st, 'owner', coalesce(p_owner, b.name));$q$,
                      $q$return jsonb_build_object('task', new_id, 'status', st, 'owner', coalesce(p_owner, b.name), 'project', p_project);$q$);
  execute src;
end $mig$;

-- 2. Proposed tasks that stay unsorted are pinged again every 6 hours (the first ping and the one-hour reminder are not repeated before that),
--    so a chief of staff that was down or not yet set up still hears about them.
create or replace function public.tasks_repeat(p_hours integer default 6) returns integer
language sql stable security definer set search_path = '' as $$
  select case when coalesce((select max(at) from public.notify_state where key in ('grok-tasks', 'grok-tasks-remind', 'grok-tasks-repeat')), '-infinity') < now() - make_interval(hours => greatest(coalesce(p_hours, 6), 1))
         then (select count(*)::int from public.tasks t join public.projects p on p.id = t.project_id
                where t.kind = 'proposed' and t.status = 'inbox' and t.level = 'project' and not public._task_hidden(t) and not p.private
                  and t.created_at < now() - interval '1 hour' and t.created_at > now() - interval '7 days')
         else 0 end
$$;
revoke all on function public.tasks_repeat(integer) from public, anon, authenticated;
grant execute on function public.tasks_repeat(integer) to service_role;
