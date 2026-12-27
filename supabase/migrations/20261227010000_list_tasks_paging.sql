-- list_tasks gets an offset, so a bot can read a board longer than 20 tasks, 20 at a time.
-- The order is now fully stable (priority, creation time, id), so pages never repeat or skip.
-- A page of fewer than 20 rows is the last one. The answer is still a plain array.
drop function public.list_tasks(uuid, text, uuid, integer);

create function public.list_tasks(p_bot uuid, p_status text default null,
                                  p_project uuid default null, p_limit integer default 20,
                                  p_offset integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._bot(p_bot);
  return coalesce((
    select jsonb_agg(to_jsonb(r) - 'o' order by r.o) from (
      select row_number() over (order by t.priority desc, t.created_at, t.id) as o,
             t.id, t.project_id, (select p.name from public.projects p where p.id = t.project_id and not p.private) as project,
             t.title, t.status, t.kind, t.priority, t.claimed_by, t.due
        from public.tasks t
       where public._visible(b, t)
         and (p_status is null or t.status = p_status)
         and (p_project is null or t.project_id = p_project)
       order by t.priority desc, t.created_at, t.id
      offset least(greatest(coalesce(p_offset, 0), 0), 100000)
       limit least(greatest(coalesce(p_limit, 20), 1), 20)) r), '[]'::jsonb);
end $$;

revoke all on function public.list_tasks(uuid, text, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.list_tasks(uuid, text, uuid, integer, integer) to service_role;
