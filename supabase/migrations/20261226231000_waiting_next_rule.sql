-- waiting_on, ready work a woken bot ignored (found in live test 2): the first rule asked "has the bot written anything anywhere since its first wake",
-- so one question to the owner on another task hid a task it left untouched, and a wake just before the task was assigned started the clock early.
-- New rule for a ready task (status next, assigned to a bot, unclaimed), counted as waiting with no reason when:
--  * the clock starts at the bot's first successful wake AFTER the task was assigned (or last changed), and that was 20+ minutes ago;
--  * the bot has written nothing on THIS task since then (a "Waiting on:" note or a question about it also counts as a reason);
--  * the bot is not still working: it holds no task in progress and has logged nothing (refusals and read-only looks excepted) in the last 20 minutes.
-- One reminder per bot at a time: waiting_check writes one note on the oldest or highest-priority such task, naming the others, then marks all of them.
-- After the reminder, a task still without a reason goes to the chief once, as before.
do $mig$
declare src text;
begin
  select pg_get_functiondef('public._waiting_rows()'::regprocedure) into src;
  if position($q$and l.at > coalesce((select max(e.at) from public.events e where e.task_id = t.id and e.kind = 'status' and e.payload->>'result' = 'next'), t.created_at)$q$ in src) = 0
     or position($q$and not exists (select 1 from public.events e where e.actor = t.assigned_to and e.at > wk.first_wake and e.kind not in ('refused', 'observer_read'))))$q$ in src) = 0 then
    raise exception '_waiting_rows patch did not apply';
  end if;
  src := replace(src, $q$and l.at > coalesce((select max(e.at) from public.events e where e.task_id = t.id and e.kind = 'status' and e.payload->>'result' = 'next'), t.created_at)$q$,
    $q$and l.at > coalesce((select max(e.at) from public.events e where e.task_id = t.id and e.kind in ('status', 'task_updated', 'create_task')), t.created_at)$q$);
  src := replace(src, $q$and not exists (select 1 from public.events e where e.actor = t.assigned_to and e.at > wk.first_wake and e.kind not in ('refused', 'observer_read'))))$q$,
    $q$and not exists (select 1 from public.events e where e.task_id = t.id and e.actor = t.assigned_to and e.at > wk.first_wake and e.kind not in ('refused', 'observer_read'))
                and not exists (select 1 from public.tasks h where h.claimed_by = t.assigned_to and h.status = 'doing')
                and not exists (select 1 from public.events e where e.actor = t.assigned_to and e.at > now() - interval '20 minutes' and e.kind not in ('refused', 'observer_read'))))$q$);
  execute src;
end $mig$;

create or replace function public.waiting_check() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; a record; ids uuid[]; titles text[]; asked integer := 0; esc integer := 0; msg text;
begin
  -- blocked or waiting tasks: one note each
  for r in select * from public._waiting_rows() w where w.kind = 'none' and w.status <> 'next' and w.since < now() - interval '10 minutes' and (w.asked_at is null or w.asked_at < w.since) loop
    update public.tasks set waiting_asked_at = now() where id = r.task_id;
    insert into public.events (actor, kind, task_id, payload) values ('quorumplane', 'note', r.task_id,
      jsonb_build_object('text', 'Quorumplane: this task is ' || r.status || ' and says nothing about what it waits on. Add a note that starts "Waiting on:" with who or what (the owner, another project, a person, or a date), then "Next:" with what happens next. If it needs the owner, use flag_needs_human instead.', 'trust', 'system'));
    if r.actor is not null then perform public._wake_mark(r.actor); end if;
    asked := asked + 1;
  end loop;
  -- ready tasks a woken bot left alone: one reminder per bot, naming all of them
  for a in select distinct w.actor from public._waiting_rows() w where w.kind = 'none' and w.status = 'next' and w.actor is not null
             and w.since < now() - interval '10 minutes' and (w.asked_at is null or w.asked_at < w.since) loop
    select array_agg(x.task_id order by x.pri desc, x.since, x.task_id), array_agg(left(x.title, 60) order by x.pri desc, x.since, x.task_id) into ids, titles
      from (select w.task_id, w.title, w.since, tk.priority as pri from public._waiting_rows() w join public.tasks tk on tk.id = w.task_id
             where w.kind = 'none' and w.status = 'next' and w.actor = a.actor and w.since < now() - interval '10 minutes' and (w.asked_at is null or w.asked_at < w.since)) x;
    update public.tasks set waiting_asked_at = now() where id = any (ids);
    msg := 'Quorumplane: this task is ready and you were started, but nothing was claimed and no reason was given. Claim it, or add a note that starts "Waiting on:" with who or what (the owner, another project, a person, or a date), then "Next:" with what happens next. If it needs the owner, use flag_needs_human instead.';
    if array_length(ids, 1) > 1 then msg := msg || ' Also ready and untouched: ' || array_to_string(titles[2:array_length(titles, 1)], '; ') || '.'; end if;
    insert into public.events (actor, kind, task_id, payload) values ('quorumplane', 'note', ids[1], jsonb_build_object('text', left(msg, 1900), 'trust', 'system'));
    perform public._wake_mark(a.actor);
    asked := asked + 1;
  end loop;
  for r in select * from public._waiting_rows() w where w.kind = 'none' and w.asked_at >= w.since and w.asked_at < now() - interval '30 minutes' and (w.chief_at is null or w.chief_at < w.since) loop
    update public.tasks set waiting_chief_at = now() where id = r.task_id;
    esc := esc + 1;
  end loop;
  return jsonb_build_object('asked', asked, 'to_chief', esc);
end $$;
revoke all on function public.waiting_check() from public, anon, authenticated;
grant execute on function public.waiting_check() to service_role;
