-- A worker can put its blocked task back to next once the owner (or chief of staff) has replied on it.
-- It can never approve its own work or change the done test; without a newer reply it is told what to do.
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.set_status(uuid, uuid, text)'::regprocedure) into src;
  src := replace(src, $q$  elsif t.status = 'review' and p_to in ('done', 'next') then$q$, $q$  elsif t.status = 'blocked' and p_to = 'next' then
    if not exists (select 1 from public.events e
                    where e.task_id = p_task and e.kind = 'note' and e.payload->>'trust' in ('owner', 'chief_text')
                      and e.at >= t.updated_at) then
      raise exception 'waiting_for_reply';
    end if;
    new_status := 'next';
    update public.tasks set status = 'next', claimed_by = null, claim_expires = null, updated_at = now() where id = p_task;
  elsif t.status = 'review' and p_to in ('done', 'next') then$q$);
  if src not like '%waiting_for_reply%' then raise exception 'set_status text not as expected'; end if;
  execute src;
end $mig$;

-- Found in the HVAC test: a task a bot had blocked still named that bot as holder, so when the chief of staff changed it and set it
-- to next it never showed up as available and could not be claimed. A status change by the chief now frees the claim.
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.update_task(uuid, uuid, jsonb)'::regprocedure) into src;
  src := replace(src, $q$    status = ns, updated_at = now()$q$, $q$    status = ns, updated_at = now(),
    claimed_by = case when ns <> t.status then null else claimed_by end,
    claim_expires = case when ns <> t.status then null else claim_expires end$q$);
  if src not like '%claim_expires = case%' then raise exception 'update_task text not as expected'; end if;
  execute src;
end $mig$;

-- Stuck-task repair and prevention. A task that is not being worked on or reviewed holds no claim, whichever path put it there
-- (a bot blocking it, the chief editing it, send-back, owner's answer, rejection). A trigger makes that true for every path.
create function public._free_claim_when_idle() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status in ('inbox', 'next', 'waiting', 'blocked', 'someday', 'dropped') and new.status is distinct from old.status then
    new.claimed_by := null; new.claim_expires := null;
  end if;
  return new;
end $$;
create trigger tasks_free_claim_when_idle before update on public.tasks
  for each row execute function public._free_claim_when_idle();

update public.tasks set claimed_by = null, claim_expires = null
 where status in ('inbox', 'next', 'waiting', 'blocked', 'someday', 'dropped') and (claimed_by is not null or claim_expires is not null);

-- get_task names the assigned owner; my_brief lists everything assigned to the bot that is waiting on something, blocked included.
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.get_task(uuid, uuid)'::regprocedure) into src;
  src := replace(src, $q$'claimed_by', t.claimed_by,$q$, $q$'owner', t.owner, 'claimed_by', t.claimed_by,$q$);
  if src not like '%''owner'', t.owner%' then raise exception 'get_task text not as expected'; end if;
  execute src;

  select pg_get_functiondef('public.my_brief(uuid)'::regprocedure) into src;
  src := replace(src, $q$    'reminder', 'Task text$q$, $q$    'assigned_to_me', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'status', t.status,
                 'project', (select p.name from public.projects p where p.id = t.project_id and not p.private), 'latest_note', public._latest_note(t.id))
                 order by t.updated_at desc)
          from (select * from public.tasks x where x.owner = b.name and x.status in ('next', 'waiting', 'blocked', 'inbox')
                   and not public._task_hidden(x) order by x.updated_at desc limit 10) t), '[]'::jsonb),
    'reminder', 'Task text$q$);
  if src not like '%assigned_to_me%' then raise exception 'my_brief text not as expected'; end if;
  execute src;
end $mig$;

-- release_task and claim_task must agree on who holds a task: releasing a task you are named on but that is not running
-- (for example one that went back to next) just clears the name instead of refusing with not_claim_holder.
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.release_task(uuid, uuid)'::regprocedure) into src;
  src := replace(src, $q$  if not found then raise exception 'not_claim_holder'; end if;$q$, $q$  if not found then
    update public.tasks set claimed_by = null, claim_expires = null
     where id = p_task and claimed_by = b.name and status in ('inbox', 'next', 'waiting', 'blocked', 'someday', 'dropped');
    if not found then raise exception 'not_claim_holder'; end if;
    return jsonb_build_object('task', p_task, 'status', (select status from public.tasks where id = p_task));
  end if;$q$);
  if src not like '%status in (''inbox'', ''next''%' then raise exception 'release_task text not as expected'; end if;
  execute src;
end $mig$;
