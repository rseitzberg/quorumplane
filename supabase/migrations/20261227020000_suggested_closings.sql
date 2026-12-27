-- Suggested closings: a bot that thinks one of the owner's tasks is done leaves a note starting "Suggest closing:" (general rule 16).
-- The owner gets those in one list: see them, close several or all with one tap (each close can be undone with
-- owner_undo_complete), or keep one open. Keeping it open hides that suggestion until a NEWER one is written.
create function public.owner_suggested_closings() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return coalesce((
    select jsonb_agg(r order by r.at desc) from (
      select t.id, t.title, (select p.name from public.projects p where p.id = t.project_id) as project,
             n.actor as by, left(btrim(substr(n.payload->>'text', length('Suggest closing:') + 1)), 300) as reason, n.at
        from public.tasks t
        join lateral (select e.id, e.actor, e.payload, e.at from public.events e
                       where e.task_id = t.id and e.kind = 'note' and e.payload->>'text' like 'Suggest closing:%'
                       order by e.id desc limit 1) n on true
       where t.level = 'personal' and t.status not in ('done', 'dropped')
         and not exists (select 1 from public.events d where d.task_id = t.id and d.kind = 'owner_closing_declined' and d.id > n.id)
       order by n.at desc limit 100) r), '[]'::jsonb);
end $$;
revoke all on function public.owner_suggested_closings() from public, anon;
grant execute on function public.owner_suggested_closings() to authenticated;

-- Close the tasks the owner picked. Only tasks that carry a suggestion are accepted, so a stale list can't close anything else.
create function public.owner_close_suggested(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i uuid; done uuid[] := '{}'; skipped integer := 0;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  foreach i in array coalesce(p_ids, '{}') loop
    if exists (select 1 from jsonb_array_elements(public.owner_suggested_closings()) x where (x->>'id')::uuid = i) then
      perform public.owner_complete_task(i);
      done := done || i;
    else skipped := skipped + 1; end if;
  end loop;
  if cardinality(done) > 0 then
    perform public._owner_log('owner_closed_suggested', null, jsonb_build_object('count', cardinality(done), 'ids', to_jsonb(done)));
  end if;
  return jsonb_build_object('closed', to_jsonb(done), 'skipped', skipped);
end $$;
revoke all on function public.owner_close_suggested(uuid[]) from public, anon;
grant execute on function public.owner_close_suggested(uuid[]) to authenticated;

create function public.owner_decline_suggested(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if not exists (select 1 from public.tasks where id = p_id and level = 'personal') then raise exception 'task_not_found'; end if;
  perform public._owner_log('owner_closing_declined', p_id, '{}'::jsonb);
  return jsonb_build_object('id', p_id);
end $$;
revoke all on function public.owner_decline_suggested(uuid) from public, anon;
grant execute on function public.owner_decline_suggested(uuid) to authenticated;
