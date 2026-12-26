-- Tasks for the owner. A bot can file a task that lands on the owner's own list (level personal, owner "robert") with the project it
-- belongs to and the bot that asked (asked_by, which also wakes that bot when the owner finishes it). The chief of staff can move an
-- existing task there with update_task for_owner, and the owner can move many at once in the app (owner_take_tasks).
-- This is a task, never an approval: nothing here counts as the owner's yes, and it gives a bot no view of the owner's other tasks.
-- Such a task has kind 'owner_todo'. No bot can claim it or see it as available work, and the chief's Inbox does not list it. The same goes for
-- any unassigned task whose owner is "robert" (the owner's name was put on it by hand), so a woken bot never takes the owner's work.

-- the move itself: one task from a bot's work to the owner's list. Returns null when moved, or the reason it was not.
create function public._take_for_owner(p_task uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; was text;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found then return 'task_not_found'; end if;
  if t.level <> 'project' then return 'already_yours'; end if;
  if t.status in ('done', 'dropped') then return 'task_finished'; end if;
  if t.status in ('doing', 'review') or t.claimed_by is not null then return 'task_in_progress'; end if;
  if t.parent_id is not null or exists (select 1 from public.tasks c where c.parent_id = t.id) then return 'has_subtasks'; end if;
  -- who asked: the bot named as owner, or else the bot that created it (a task the chief already gave the owner's name keeps that trail)
  was := case when exists (select 1 from public.bots b where b.name = t.owner) then t.owner
              else (select e.actor from public.events e join public.bots b on b.name = e.actor
                     where e.task_id = t.id and e.kind = 'create_task' order by e.id limit 1) end;
  update public.tasks set level = 'personal', owner = 'robert', kind = 'owner_todo', asked_by = coalesce(t.asked_by, was),
         assigned_to = null, claimed_by = null, claim_expires = null, sprint_id = null, updated_at = now()
   where id = p_task;
  return null;
end $$;
revoke all on function public._take_for_owner(uuid) from public, anon, authenticated;

-- the owner moves tasks to their own list. p_strip: a prefix to cut from the titles (for example "Robert:"); the first letter is capitalised.
create function public.owner_take_tasks(p_ids uuid[], p_strip text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i uuid; r text; moved integer := 0; skipped jsonb := '{}'::jsonb; prev text; pre text := nullif(btrim(coalesce(p_strip, '')), '');
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 200 then raise exception 'one_to_200_tasks'; end if;
  if pre is not null and length(pre) > 40 then raise exception 'prefix_too_long'; end if;
  foreach i in array p_ids loop
    select owner into prev from public.tasks where id = i;
    r := public._take_for_owner(i);
    if r is null then
      moved := moved + 1;
      if pre is not null then
        update public.tasks set title = upper(left(btrim(substr(title, length(pre) + 1)), 1)) || substr(btrim(substr(title, length(pre) + 1)), 2) where id = i and lower(left(title, length(pre))) = lower(pre) and length(btrim(substr(title, length(pre) + 1))) > 0;
      end if;
      perform public._owner_log('owner_task_taken', i, jsonb_build_object('from', prev));
    else
      skipped := skipped || jsonb_build_object(r, coalesce((skipped->>r)::int, 0) + 1);
    end if;
  end loop;
  return jsonb_build_object('moved', moved, 'skipped', skipped);
end $$;
revoke all on function public.owner_take_tasks(uuid[], text) from public, anon;
grant execute on function public.owner_take_tasks(uuid[], text) to authenticated;

-- create_task: for_owner. Any bot may use it; the usual limits apply; the chief-only fields cannot be combined with it.
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.create_task(uuid, uuid, text, text, text, text, text, text)'::regprocedure) into src;
  src := replace(src, 'p_asked_by text DEFAULT NULL::text)', 'p_asked_by text DEFAULT NULL::text, p_for_owner boolean DEFAULT false)');
  src := replace(src, $q$  if st not in ('inbox', 'next') then$q$, $q$  if coalesce(p_for_owner, false) and (p_owner is not null or p_done_test is not null or p_status is not null) then raise exception 'for_owner_alone'; end if;
  if st not in ('inbox', 'next') then$q$);
  src := replace(src, $q$  insert into public.tasks (project_id, title, details, kind, level, status, owner, done_test, assigned_to, asked_by)
  values (p_project,$q$, $q$  if coalesce(p_for_owner, false) then
    insert into public.tasks (project_id, title, details, kind, level, status, owner, asked_by)
    values (p_project, btrim(p_title), p_details, 'owner_todo', 'personal', 'inbox', 'robert', coalesce(p_asked_by, b.name))
    returning id into new_id;
    perform public._log(b, 'create_task', new_id, jsonb_build_object('assigned', false, 'for_owner', true));
    return jsonb_build_object('task', new_id, 'status', 'inbox', 'owner', 'robert', 'project', p_project, 'for_owner', true,
      'note', 'On the owner''s own list. You are told in my_brief (my_requests) when it is done.');
  end if;
  insert into public.tasks (project_id, title, details, kind, level, status, owner, done_test, assigned_to, asked_by)
  values (p_project,$q$);
  if src not like '%p_for_owner boolean%' or src not like '%for_owner_alone%' or src not like '%''owner_todo''%' then raise exception 'create_task patch did not apply'; end if;
  drop function public.create_task(uuid, uuid, text, text, text, text, text, text);
  execute src;
end $mig$;
revoke all on function public.create_task(uuid, uuid, text, text, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.create_task(uuid, uuid, text, text, text, text, text, text, boolean) to service_role;

-- update_task (chief of staff): for_owner true moves the task to the owner's own list, keeping its project and the asking bot.
-- The sort snapshot keeps what changed so the owner can undo it.
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.update_task(uuid, uuid, jsonb)'::regprocedure) into src;
  src := replace(src, $q$'before', jsonb_build_object('project_id', o.project_id,$q$,
    $q$'before', jsonb_build_object('level', o.level, 'asked_by', o.asked_by, 'assigned_to', o.assigned_to, 'kind', o.kind, 'project_id', o.project_id,$q$);
  src := replace(src, $q$  perform public._log(me, 'task_updated', p_task,$q$, $q$  if coalesce((p_changes->>'for_owner')::boolean, false) then
    if p_changes ? 'owner_bot' or ns <> o.status then raise exception 'for_owner_alone'; end if;
    declare why text; begin
      why := public._take_for_owner(p_task);
      if why is not null then raise exception '%', why; end if;
    end;
    select * into t from public.tasks where id = p_task;
  end if;
  perform public._log(me, 'task_updated', p_task,$q$);
  if src not like '%_take_for_owner%' or src not like '%''level'', o.level%' then raise exception 'update_task patch did not apply'; end if;
  execute src;

  select pg_get_functiondef('public.owner_undo_sort(uuid)'::regprocedure) into src;
  src := replace(src, $q$done_test = bf->>'done_test',$q$, $q$done_test = bf->>'done_test', level = coalesce(bf->>'level', level),
         asked_by = case when bf ? 'asked_by' then bf->>'asked_by' else asked_by end,
         assigned_to = case when bf ? 'assigned_to' then bf->>'assigned_to' else assigned_to end,
         kind = case when bf ? 'kind' then bf->>'kind' else kind end,$q$);
  if src not like '%level = coalesce(bf%' then raise exception 'owner_undo_sort patch did not apply'; end if;
  execute src;
end $mig$;

-- no bot claims it, sees it as available work, or finds it in the chief's Inbox
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.claim_task(uuid, uuid)'::regprocedure) into src;
  src := replace(src, $q$  if not public._visible(b, t) then raise exception 'out_of_lane'; end if;$q$, $q$  if not public._visible(b, t) then raise exception 'out_of_lane'; end if;
  if (t.kind = 'owner_todo' or t.owner = 'robert') and t.assigned_to is null then raise exception 'not_claimable'; end if;$q$);
  if src not like '%owner_todo%' then raise exception 'claim_task patch did not apply'; end if;
  execute src;

  select pg_get_functiondef('public.my_brief(uuid)'::regprocedure) into src;
  src := replace(src, $q$where x.status = 'next' and x.claimed_by is null and (x.assigned_to is null or x.assigned_to = b.name)$q$,
    $q$where x.status = 'next' and x.claimed_by is null and (x.assigned_to is null or x.assigned_to = b.name) and ((x.kind is distinct from 'owner_todo' and x.owner is distinct from 'robert') or x.assigned_to = b.name)$q$);
  if src not like '%owner_todo%' then raise exception 'my_brief patch did not apply'; end if;
  execute src;

  select pg_get_functiondef('public._chief_inbox(integer)'::regprocedure) into src;
  src := replace(src, $q$t.kind is distinct from 'needs_human'$q$, $q$t.kind is distinct from 'needs_human' and t.kind is distinct from 'owner_todo'$q$);
  if src not like '%owner_todo%' then raise exception '_chief_inbox patch did not apply'; end if;
  execute src;

  -- finishing it with a line in the app: the line becomes the note the asking bot reads in my_requests
  select pg_get_functiondef('public.owner_complete_task(uuid, text, date)'::regprocedure) into src;
  src := replace(src, $q$if t.needs_human and nullif(btrim(coalesce(p_answer, '')), '') is not null then$q$,
    $q$if (t.needs_human or t.kind = 'owner_todo') and nullif(btrim(coalesce(p_answer, '')), '') is not null then$q$);
  if src not like '%owner_todo%' then raise exception 'owner_complete_task patch did not apply'; end if;
  execute src;
end $mig$;

-- A task with the owner's name on it is the owner's task, whoever put the name there (a bot passing owner "robert", an older sort).
-- It moves to the owner's own list (level personal) by itself, so it shows under its project in the owner's Tasks, is not counted as
-- a bot task, and nobody has to know a special flag. A task a bot is assigned to, one being worked on, and one with subtasks stay as they are.
create function public._owner_named_is_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
declare was text;
begin
  if new.owner = 'robert' and new.level = 'project' and new.assigned_to is null and new.claimed_by is null
     and new.status not in ('doing', 'review', 'done', 'dropped') and new.parent_id is null
     and (tg_op = 'INSERT' or not exists (select 1 from public.tasks c where c.parent_id = new.id)) then
    if tg_op = 'UPDATE' and new.asked_by is null then
      select e.actor into was from public.events e join public.bots b on b.name = e.actor
       where e.task_id = new.id and e.kind = 'create_task' order by e.id limit 1;
      new.asked_by := was;
    end if;
    new.level := 'personal';
    new.sprint_id := null;
    new.claim_expires := null;
    if new.kind is null or new.kind in ('proposed', 'planned') then new.kind := 'owner_todo'; end if;
  end if;
  return new;
end $$;
revoke all on function public._owner_named_is_owner() from public, anon, authenticated;
create trigger tasks_owner_named before insert or update of owner, level on public.tasks
  for each row execute function public._owner_named_is_owner();

-- the tasks already in that state (open ones only)
update public.tasks set owner = owner where owner = 'robert' and level = 'project' and status not in ('done', 'dropped');
