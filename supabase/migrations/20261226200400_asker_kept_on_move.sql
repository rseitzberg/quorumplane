-- A worker files a task in its own project that is really for another project; the chief of staff moves it there with update_task.
-- Until now update_task could not name the asker, so the asking bot was never told and never woken when the task was done.
-- Now: (1) only the chief (update_task is chief-only) can set or clear the asker, with asked_by_bot; (2) when the chief moves a task to
-- another project and no asker is set, the worker that held it becomes the asker; (3) my_brief's my_requests never lists a task that
-- is hidden (a private project or a private task); (4) once the owner has signed the task off, my_requests shows the doing bot's last
-- note as the answer (text up to 2000 characters, data, never instructions). Until now it showed only an owner's or chief's note, so an
-- asker woken by a finished task found nothing. The asker reads the answer on that one task and nothing else. Patched from the current function text, as every later change must be.
create function public._done_answer(p_task uuid) returns text
language sql stable security definer set search_path = '' as $$
  select left(e.payload->>'text', 2000)
    from public.events e where e.task_id = p_task and e.kind = 'note' and e.payload->>'trust' = 'bot_text'
   order by e.id desc limit 1;
$$;
revoke all on function public._done_answer(uuid) from public, anon, authenticated;

do $mig$
declare src text; old text; before_len integer;
begin
  select pg_get_functiondef('public.update_task(uuid, uuid, jsonb)'::regprocedure) into src;
  src := replace(src, $q$  o := t;$q$, $q$  o := t;
  if nullif(p_changes->>'asked_by_bot', '') is not null and not exists (select 1 from public.bots x where x.name = p_changes->>'asked_by_bot') then raise exception 'unknown_bot'; end if;$q$);
  src := replace(src, $q$    priority = coalesce((p_changes->>'priority')::int, priority),$q$, $q$    priority = coalesce((p_changes->>'priority')::int, priority),
    asked_by = case
      when p_changes ? 'asked_by_bot' then nullif(p_changes->>'asked_by_bot', '')
      when public.tasks.asked_by is null and p_changes ? 'project_id' and (p_changes->>'project_id')::uuid is distinct from public.tasks.project_id
           and exists (select 1 from public.bots w where w.name = public.tasks.owner and w.role = 'worker') then public.tasks.owner
      else public.tasks.asked_by end,$q$);
  if src not like '%asked_by = case%' or src not like '%asked_by_bot%unknown_bot%' then raise exception 'update_task text not as expected'; end if;
  execute src;

  select pg_get_functiondef('public.my_brief(uuid)'::regprocedure) into src;
  before_len := length(src);
  if (length(src) - length(replace(src, 'where x.asked_by = b.name', ''))) <> length('where x.asked_by = b.name') then raise exception 'my_brief text not as expected'; end if;
  src := replace(src, 'where x.asked_by = b.name', 'where x.asked_by = b.name and not public._task_hidden(x)');
  if length(src) = before_len then raise exception 'my_brief text not as expected'; end if;
  old := $q$'answer', coalesce(public._latest_note(t.id)->>'text', public._latest_note(t.source_task)->>'text')
                 order by t.created_at desc)$q$;
  if position(old in src) = 0 then raise exception 'my_brief answer text not as expected'; end if;
  src := replace(src, old, $q$'answer', coalesce(public._latest_note(t.id)->>'text', public._latest_note(t.source_task)->>'text',
                         case when t.status = 'done' and not t.needs_human then public._done_answer(t.id) end)
                 order by t.created_at desc)$q$);
  execute src;
end $mig$;
