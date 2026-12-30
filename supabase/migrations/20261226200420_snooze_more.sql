-- Snooze, second step: the owner can also snooze a bot's question or approval request ("not now, ask me tonight") and a Someday idea.
--  * A question or approval stays exactly as it is: the bot keeps waiting until it is answered. Only the owner's screens hide it
--    until the time, and an alert says it is waiting again. An urgent one (priority 3 or more, or due today or earlier) cannot be snoozed.
--  * A Someday idea comes back to the Inbox when its snooze ends, like a tickler file; it is then an ordinary Inbox item.
-- Urgent and security alerts are not tasks and have no snooze.
create or replace function public.owner_snooze_task(p_id uuid, p_until timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_until is null or p_until <= now() or p_until > now() + interval '400 days' then raise exception 'snooze_time'; end if;
  select * into t from public.tasks where id = p_id for update;
  if not found or t.level <> 'personal' then raise exception 'task_not_found'; end if;
  if t.status in ('done', 'dropped') then raise exception 'status_path_refused'; end if;
  if t.needs_human and (coalesce(t.priority, 0) >= 3 or (t.due is not null and t.due <= current_date)) then raise exception 'urgent_not_snoozable'; end if;
  update public.tasks set snoozed_until = p_until, snooze_alerted_at = null where id = p_id;
  perform public._owner_log('owner_task_snoozed', p_id, jsonb_build_object('until', p_until));
  return jsonb_build_object('id', p_id, 'snoozed_until', p_until);
end $$;

-- Each due snooze is handed out once, with its kind: task, question (a bot's words never go into the alert) or idea (moved to the Inbox).
create or replace function public.snooze_due(p_limit integer default 5) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := '[]'::jsonb; x record; k text;
begin
  for x in select t.id, t.title, t.status, t.needs_human, (t.private or exists (select 1 from public.projects p where p.id = t.project_id and p.private)) as hidden
             from public.tasks t
            where t.snoozed_until <= now() and t.snooze_alerted_at is null and t.status not in ('done', 'dropped')
            order by t.snoozed_until limit greatest(1, least(coalesce(p_limit, 5), 20)) for update of t skip locked loop
    k := case when x.needs_human then 'question' when x.status = 'someday' then 'idea' else 'task' end;
    update public.tasks set snooze_alerted_at = now(), status = case when k = 'idea' then 'inbox' else status end,
                            updated_at = case when k = 'idea' then now() else updated_at end where id = x.id;
    if k = 'idea' then perform public._owner_log('snooze_returned_to_inbox', x.id, '{}'::jsonb); end if;
    r := r || jsonb_build_object('id', x.id, 'kind', k, 'title', case when x.hidden or k = 'question' then null else left(x.title, 100) end);
  end loop;
  return r;
end $$;
revoke all on function public.snooze_due(integer) from public, anon, authenticated;
grant execute on function public.snooze_due(integer) to service_role;
