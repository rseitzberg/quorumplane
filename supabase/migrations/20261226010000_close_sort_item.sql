-- The quiet "Tasks waiting to be sorted: <project>" item for the owner closes by itself once the chief has sorted
-- the project's last proposed task (before this, nothing closed it). Runs at the start of every sweep and once now.
create function public._close_sort_items() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with closing as (
    select x.id, x.status from public.tasks x
     where x.kind = 'needs_human' and x.title like 'Tasks waiting to be sorted: %' and x.status <> 'done' and x.completed_at is null
       and not exists (select 1 from public.tasks t join public.projects p on p.id = t.project_id
                        where t.kind = 'proposed' and t.status = 'inbox' and t.level = 'project'
                          and x.title = 'Tasks waiting to be sorted: ' || left(p.name, 80)))
  update public.tasks u set prev_status = c.status, status = 'done', completed_at = now(), updated_at = now() from closing c where u.id = c.id;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._close_sort_items() from public, anon, authenticated;

create or replace function public.sort_reminders(p_remind_minutes integer default 60, p_escalate_hours integer default 24) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare remind integer; esc integer := 0; r record;
begin
  perform public._close_sort_items();
  update public.tasks set sort_pinged_at = now()
   where kind = 'proposed' and status = 'inbox' and level = 'project' and project_id is not null and sort_pinged_at is null
     and created_at < now() - make_interval(mins => greatest(coalesce(p_remind_minutes, 60), 1)) and created_at > now() - interval '3 days';
  get diagnostics remind = row_count;
  for r in select p.name as project, count(*) as n from public.tasks t join public.projects p on p.id = t.project_id
            where t.kind = 'proposed' and t.status = 'inbox' and t.level = 'project' and not public._task_hidden(t) and not p.private
              and t.created_at < now() - make_interval(hours => greatest(coalesce(p_escalate_hours, 24), 1)) and t.created_at > now() - interval '7 days'
            group by p.name loop
    if not exists (select 1 from public.tasks x where x.kind = 'needs_human' and x.title = 'Tasks waiting to be sorted: ' || left(r.project, 80) and x.status <> 'done' and x.completed_at is null) then
      insert into public.tasks (title, details, kind, level, status, owner, needs_human, owner_only)
      values ('Tasks waiting to be sorted: ' || left(r.project, 80), r.n || ' task(s) proposed by bots in this project have not been sorted by your chief of staff for a day, so the project is not starting them. Ask your chief of staff to sort them, or open the project and assign them yourself.', 'needs_human', 'personal', 'inbox', 'robert', true, true);
      esc := esc + 1;
    end if;
  end loop;
  return jsonb_build_object('remind', remind, 'escalated', esc);
end $$;
revoke all on function public.sort_reminders(integer, integer) from public, anon, authenticated;
grant execute on function public.sort_reminders(integer, integer) to service_role;

-- the item already on a board: closes now if its project has nothing left to sort
select public._close_sort_items();
