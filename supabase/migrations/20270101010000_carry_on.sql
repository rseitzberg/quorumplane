-- "Done, carry on": the owner clears a wait that was on them. Until now a task that said "Waiting on: owner" could only be moved by a bot,
-- and a worker may not move its own task out of waiting, so the owner's "I did it" changed nothing. This puts the task back to ready for
-- the same bot, says so in a note in the owner's name, and wakes it. It only moves a wait that is on the owner; it approves nothing.
create function public.owner_carry_on(p_task uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; w public.waiting_row; c text; who text;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  c := nullif(btrim(coalesce(p_note, '')), '');
  if c is not null and length(c) > 1000 then raise exception 'note_size'; end if;
  select * into t from public.tasks where id = p_task for update;
  if not found then raise exception 'task_not_found'; end if;
  select * into w from public._waiting_rows() r where r.task_id = p_task and r.kind = 'owner';
  -- a question standing on its own is answered as a question, not here
  if w.task_id is null or t.needs_human then raise exception 'status_path_refused'; end if;
  who := coalesce(t.assigned_to, (select b.name from public.bots b where b.name = w.actor));
  perform public._owner_log('owner_carry_on', p_task, jsonb_build_object('from', t.status, 'to', 'next', 'bot', who));
  perform public._owner_log('status', p_task, jsonb_build_object('result', 'next'));
  perform public._owner_log('note', p_task, jsonb_build_object('trust', 'owner',
    'text', 'Done, carry on: what this task was waiting on me for is dealt with.' || coalesce(' ' || c, '')));
  if t.status <> 'next' then
    update public.tasks set status = 'next', claimed_by = null, claim_expires = null,
           assigned_to = case when level = 'project' then who else assigned_to end, updated_at = now() where id = p_task;
  end if;
  if who is not null then perform public._wake_mark(who); end if;
  return jsonb_build_object('id', p_task, 'status', 'next', 'bot', who);
end $$;
revoke all on function public.owner_carry_on(uuid, text) from public, anon;
grant execute on function public.owner_carry_on(uuid, text) to authenticated;
