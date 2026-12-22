-- Robert's own sign-off on a bot's finished work.
-- Only a reviewer bot may move a task from review to done (set_status), and there may be none. So the owner can
-- approve it from the app, send it back (with an optional comment the bot sees as a note on the task), or reopen a
-- bot task that was closed too early. Everything is logged as the owner.

create function public.owner_review_task(p_id uuid, p_decision text, p_comment text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; c text; kind text; ns text;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  c := nullif(btrim(coalesce(p_comment, '')), '');
  if c is not null and length(c) > 2000 then raise exception 'note_size'; end if;
  select * into t from public.tasks where id = p_id for update;
  if not found then raise exception 'task_not_found'; end if;
  if p_decision = 'approve' and t.status = 'review' then
    ns := 'done'; kind := 'owner_task_approved';
    update public.tasks set status = 'done', prev_status = 'review', completed_at = now(), updated_at = now() where id = p_id;
  elsif p_decision = 'send_back' and t.status = 'review' then
    ns := 'next'; kind := 'owner_task_sent_back';
    update public.tasks set status = 'next', claimed_by = null, claim_expires = null, updated_at = now() where id = p_id;
  elsif p_decision = 'reopen' and t.status = 'done' and t.level = 'project' and t.claimed_by is not null then
    ns := 'next'; kind := 'owner_task_reopened';
    update public.tasks set status = 'next', claimed_by = null, claim_expires = null, completed_at = null, updated_at = now() where id = p_id;
  else
    raise exception 'status_path_refused';
  end if;
  perform public._owner_log(kind, p_id, jsonb_build_object('from', t.status, 'to', ns, 'bot', t.claimed_by));
  -- the comment is stored as a note the bot can read on the task; it is the owner's words, not bot text
  if c is not null then perform public._owner_log('note', p_id, jsonb_build_object('text', c, 'trust', 'owner')); end if;
  return jsonb_build_object('id', p_id, 'status', ns);
end $$;
revoke all on function public.owner_review_task(uuid, text, text) from public, anon;
grant execute on function public.owner_review_task(uuid, text, text) to authenticated;

-- The chief of staff may sign off routine finished work from OTHER bots (Robert chose this on Dec 22; he can
-- reopen anything it closed). Never a task the chief held itself, never one flagged for a human, never a private one.
-- It changes the task only: it cannot approve a proposal, spend, send or publish, and the note is required.
create function public.chief_review_queue(p_limit integer default 10) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x->>'since'), '[]'::jsonb) from (
    select jsonb_build_object('id', t.id, 'title', t.title, 'bot', t.claimed_by, 'done_test', t.done_test,
             'project', (select p.name from public.projects p where p.id = t.project_id), 'since', t.updated_at) as x
      from public.tasks t
     where t.status = 'review' and t.level = 'project' and not public._task_hidden(t) and not t.needs_human
       and t.claimed_by is not null
       and not exists (select 1 from public.bots c where c.role = 'chief_of_staff' and c.name = t.claimed_by)
     order by t.updated_at limit least(greatest(coalesce(p_limit, 10), 1), 20)) q
$$;
revoke all on function public.chief_review_queue(integer) from public, anon, authenticated;
grant execute on function public.chief_review_queue(integer) to service_role;

create function public.review_task(p_bot uuid, p_task uuid, p_decision text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots; t public.tasks; n text; ns text;
begin
  me := public._cos(p_bot);
  n := btrim(coalesce(p_note, ''));
  if length(n) < 5 or length(n) > 1000 then raise exception 'note_required'; end if;
  select * into t from public.tasks where id = p_task for update;
  if not found or public._task_hidden(t) then raise exception 'task_not_found'; end if;
  if not public._visible(me, t) then raise exception 'out_of_lane'; end if;
  if t.status <> 'review' or p_decision not in ('approve', 'send_back') then raise exception 'status_path_refused'; end if;
  if t.claimed_by is not distinct from me.name or t.claimed_by is null then raise exception 'own_task_refused'; end if;
  if t.needs_human then raise exception 'needs_human_task'; end if;
  if p_decision = 'approve' then
    ns := 'done';
    update public.tasks set status = 'done', prev_status = 'review', completed_at = now(), updated_at = now() where id = p_task;
  else
    ns := case when t.retries + 1 > 2 then 'blocked' else 'next' end;
    update public.tasks set status = ns, retries = t.retries + 1, claimed_by = null, claim_expires = null, updated_at = now() where id = p_task;
  end if;
  perform public._log(me, case p_decision when 'approve' then 'chief_task_approved' else 'chief_task_sent_back' end, p_task,
                      jsonb_build_object('from', 'review', 'to', ns, 'bot', t.claimed_by));
  perform public._log(me, 'note', p_task, jsonb_build_object('text', n, 'trust', 'chief_text'));
  return jsonb_build_object('task', p_task, 'status', ns);
end $$;
revoke all on function public.review_task(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_task(uuid, uuid, text, text) to service_role;

do $$
declare def text;
begin
  select pg_get_functiondef('public.my_brief(uuid)'::regprocedure) into def;
  def := replace(def, $q$'waiting_work', public.waiting_work(20))$q$, $q$'waiting_work', public.waiting_work(20), 'to_review', public.chief_review_queue(10))$q$);
  execute def;
end $$;
