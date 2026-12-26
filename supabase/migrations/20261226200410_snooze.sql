-- Snooze: the owner can put one of their own tasks away until a chosen date and time, like Gmail. The task leaves Today
-- until then and an alert goes out when the time comes. Snoozing never changes the task's due date, status or project.
-- One column holds it (snoozed_until), on the task row, so the same idea can later cover a question or an approval that
-- waits for the owner (the bot keeps waiting) or a Someday idea; nothing here is specific to a kind of task.
-- Not for urgent and security alerts: those are not tasks and have no snooze.
alter table public.tasks
  add column if not exists snoozed_until timestamptz,
  add column if not exists snooze_alerted_at timestamptz;

-- A task that is finished or dropped has nothing left to snooze.
create function public._clear_snooze() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status in ('done', 'dropped') or new.completed_at is distinct from old.completed_at then
    new.snoozed_until := null;
    new.snooze_alerted_at := null;
  end if;
  return new;
end $$;
create trigger tasks_clear_snooze before update on public.tasks
  for each row when (old.snoozed_until is not null) execute function public._clear_snooze();

create function public.owner_snooze_task(p_id uuid, p_until timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_until is null or p_until <= now() or p_until > now() + interval '400 days' then raise exception 'snooze_time'; end if;
  select * into t from public.tasks where id = p_id for update;
  if not found or t.level <> 'personal' then raise exception 'task_not_found'; end if;
  if t.status in ('done', 'dropped') then raise exception 'status_path_refused'; end if;
  update public.tasks set snoozed_until = p_until, snooze_alerted_at = null where id = p_id;   -- updated_at stays: only the snooze changed
  perform public._owner_log('owner_task_snoozed', p_id, jsonb_build_object('until', p_until));
  return jsonb_build_object('id', p_id, 'snoozed_until', p_until);
end $$;
revoke all on function public.owner_snooze_task(uuid, timestamptz) from public, anon;
grant execute on function public.owner_snooze_task(uuid, timestamptz) to authenticated;

-- End a snooze early (or clear one that has already run out).
create function public.owner_unsnooze_task(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  update public.tasks set snoozed_until = null, snooze_alerted_at = null where id = p_id and level = 'personal';
  if not found then raise exception 'task_not_found'; end if;
  perform public._owner_log('owner_task_unsnoozed', p_id, '{}'::jsonb);
  return jsonb_build_object('id', p_id);
end $$;
revoke all on function public.owner_unsnooze_task(uuid) from public, anon;
grant execute on function public.owner_unsnooze_task(uuid) to authenticated;

-- Called by the rules server every minute: snoozes whose time has come and that have not been announced yet. Each is
-- returned once. A private task (its own mark or a private project) comes back without its title, so the alert says only
-- that a snoozed task is back.
create function public.snooze_due(p_limit integer default 5) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := '[]'::jsonb; x record;
begin
  for x in select t.id, t.title, (t.private or exists (select 1 from public.projects p where p.id = t.project_id and p.private)) as hidden
             from public.tasks t
            where t.snoozed_until <= now() and t.snooze_alerted_at is null and t.status not in ('done', 'dropped')
            order by t.snoozed_until limit greatest(1, least(coalesce(p_limit, 5), 20)) for update of t skip locked loop
    update public.tasks set snooze_alerted_at = now() where id = x.id;
    r := r || jsonb_build_object('id', x.id, 'title', case when x.hidden then null else left(x.title, 100) end);
  end loop;
  return r;
end $$;
revoke all on function public.snooze_due(integer) from public, anon, authenticated;
grant execute on function public.snooze_due(integer) to service_role;

-- A snoozed task is not "due" in the owner's standup or in the chief's project_status (Grok reads that every morning), until its
-- snooze ends. Both functions are patched in place (checked first), so nothing else in them changes.
do $$
declare src text;
begin
  src := pg_get_functiondef('public.project_status(uuid)'::regprocedure);
  if position('and x.due <= current_date + 1 order by x.due limit 6' in src) = 0 then raise exception 'project_status text not as expected'; end if;
  execute replace(src, 'and x.due <= current_date + 1 order by x.due limit 6',
                       'and x.due <= current_date + 1 and (x.snoozed_until is null or x.snoozed_until <= now()) order by x.due limit 6');
  src := pg_get_functiondef('public.owner_standup(timestamptz)'::regprocedure);
  if position('x.due <= current_date order by x.due limit 5' in src) = 0 then raise exception 'owner_standup text not as expected'; end if;
  execute replace(src, 'x.due <= current_date order by x.due limit 5',
                       'x.due <= current_date and (x.snoozed_until is null or x.snoozed_until <= now()) order by x.due limit 5');
end $$;
