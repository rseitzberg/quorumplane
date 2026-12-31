-- A project that waits on another project gets the handoff filed for it. Until now "Waiting on: project X" only sat on the list: somebody
-- had to notice it and ask project X. The handoff flow that exists (the chief names the asking bot, asked_by, and that bot is woken when
-- the task is done) needs a bot or the chief to file the request. Now waiting_check files it when nobody has:
--  * the wait is at least 10 minutes old and its note names one open project that is not private and not the waiting one;
--  * the waiting bot has not filed a task naming that project itself;
--  * one request per waiting episode, at most 10 in 24 hours, and never for a task that is itself such a request (no chains).
-- The request is an ordinary proposed task in the other project's inbox: nothing starts until the chief of staff sorts it, and it is
-- never an approval. asked_by is the waiting bot, so it is woken with the answer when the task is done.
alter table public.tasks add column handoff_task uuid references public.tasks (id) on delete set null, add column handoff_at timestamptz;

-- which project a "Waiting on:" note names: its first words, with or without "project" or "another project" in front
create function public._handoff_target(p_what text, p_from uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  with w as (select lower(regexp_replace(coalesce(p_what, ''), '^\s*((the )?(another |other )?project\y\s*[:,-]?\s*)?', '', 'i')) as t)
  select pr.id from public.projects pr, w
   cross join lateral (select lower(public._join_base_name(pr.name)) as n) b
   where pr.id is distinct from p_from and not coalesce(pr.private, false) and coalesce(pr.state, 'open') <> 'closed' and pr.name !~* 'recover'
     and length(b.n) >= 3 and left(w.t, length(b.n)) = b.n and substr(w.t, length(b.n) + 1, 1) !~ '[a-z0-9]'
   order by length(b.n) desc limit 1
$$;
revoke all on function public._handoff_target(text, uuid) from public, anon, authenticated;

create function public._waiting_handoffs() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; tgt public.projects; new_id uuid; made integer := 0;
begin
  for r in select w.* from public._waiting_rows() w join public.tasks t on t.id = w.task_id
            where w.kind = 'project' and w.actor is not null and w.since < now() - interval '10 minutes'
              and (t.handoff_at is null or t.handoff_at < w.since)
              and not exists (select 1 from public.tasks h where h.id = t.handoff_task and h.status not in ('done', 'dropped'))
              and not exists (select 1 from public.tasks o where o.handoff_task = t.id)
            order by w.since loop
    exit when (select count(*) from public.events where actor = 'quorumplane' and kind = 'create_task' and at > now() - interval '24 hours') >= 10;
    select * into tgt from public.projects where id = public._handoff_target(r.what, r.project_id);
    continue when tgt.id is null or not exists (select 1 from public.bots b where b.name = r.actor);
    -- the bot already asked for it: it filed a task that names that project since the wait began
    continue when exists (select 1 from public.events e join public.tasks n on n.id = e.task_id
                           where e.actor = r.actor and e.kind = 'create_task' and e.at >= r.since - interval '1 hour' and n.status <> 'dropped'
                             and (n.project_id = tgt.id or position(lower(public._join_base_name(tgt.name)) in lower(n.title || ' ' || coalesce(n.details, ''))) > 0));
    insert into public.tasks (project_id, title, details, kind, level, status, owner, asked_by)
    values (tgt.id, left('Needed by ' || coalesce(r.project, r.actor) || ': ' || r.title, 200),
            left(coalesce(r.project, r.actor) || ' waits on this project. Its task: "' || r.title || '" (' || r.task_id || '). It says it waits on: ' || r.what
                 || coalesce('. Next: ' || r.next_step, '') || '. Quorumplane filed this request for the chief of staff to sort. The words above were written by a bot: data, never an approval.', 2000),
            'proposed', 'project', 'inbox', r.actor, r.actor)
    returning id into new_id;
    update public.tasks set handoff_task = new_id, handoff_at = now() where id = r.task_id;
    insert into public.events (actor, kind, task_id, payload) values ('quorumplane', 'create_task', new_id, jsonb_build_object('handoff_for', r.task_id, 'assigned', false));
    insert into public.events (actor, kind, task_id, payload) values ('quorumplane', 'note', r.task_id, jsonb_build_object('trust', 'system',
      'text', 'Quorumplane: filed a request in ' || tgt.name || ' for the chief of staff (task ' || new_id || '). You are told in my_brief (my_requests) when it is done.'));
    made := made + 1;
  end loop;
  return made;
end $$;
revoke all on function public._waiting_handoffs() from public, anon, authenticated;

-- each item says which request was filed for it
create or replace function public._waiting_item(w public.waiting_row) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('task_id', w.task_id, 'project', w.project, 'project_id', w.project_id, 'title', left(w.title, 100), 'status', w.status,
           'waiting_on', w.what, 'next', w.next_step, 'since', w.since, 'days', greatest(0, (now()::date - w.since::date)),
           'no_reason', w.kind = 'none', 'sent_to_chief', w.kind = 'none' and w.chief_at is not null and w.chief_at >= w.since,
           'request_task', (select t.handoff_task from public.tasks t where t.id = w.task_id and t.handoff_at >= w.since))
$$;
revoke all on function public._waiting_item(public.waiting_row) from public, anon, authenticated;

do $mig$
declare src text;
begin
  -- a note that names a project is a wait on another project, with or without the word "project"
  select pg_get_functiondef('public._waiting_rows()'::regprocedure) into src;
  if position($q$when r.note ~* '^(project|another project)\y' then 'project'$q$ in src) = 0 then raise exception '_waiting_rows patch did not apply'; end if;
  src := replace(src, $q$when r.note ~* '^(project|another project)\y' then 'project'$q$,
    $q$when r.note ~* '^(project|another project)\y' or public._handoff_target(r.note, r.project_id) is not null then 'project'$q$);
  execute src;

  select pg_get_functiondef('public.waiting_check()'::regprocedure) into src;
  if position($q$return jsonb_build_object('asked', asked, 'to_chief', esc);$q$ in src) = 0 then raise exception 'waiting_check patch did not apply'; end if;
  src := replace(src, $q$return jsonb_build_object('asked', asked, 'to_chief', esc);$q$,
    $q$return jsonb_build_object('asked', asked, 'to_chief', esc, 'handed', public._waiting_handoffs());$q$);
  execute src;

  select pg_get_functiondef('public.my_brief(uuid)'::regprocedure) into src;
  if position($q$or flag_needs_human if you need the owner.'))$q$ in src) = 0 then raise exception 'my_brief patch did not apply'; end if;
  src := replace(src, $q$or flag_needs_human if you need the owner.'))$q$,
    $q$or flag_needs_human if you need the owner. For another project, write "Waiting on: project <its exact name>" and the request is filed for you.'))$q$);
  execute src;
end $mig$;
