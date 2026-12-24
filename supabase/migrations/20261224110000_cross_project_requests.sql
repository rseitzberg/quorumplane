-- Work passing between projects: the chief of staff can name the bot that asked for a task (asked_by). When that task is done the
-- asking bot is woken, and its my_brief shows the request and the answer (the latest note), the same as a question put to the owner.
drop function public.create_task(uuid, uuid, text, text, text, text, text);
CREATE OR REPLACE FUNCTION public.create_task(p_bot uuid, p_project uuid, p_title text, p_details text DEFAULT NULL::text, p_owner text DEFAULT NULL::text, p_done_test text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_asked_by text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b public.bots; made integer; new_id uuid; tgt public.bots; st text := coalesce(p_status, 'inbox');
begin
  b := public._bot(p_bot);
  if p_title is null or length(btrim(p_title)) = 0 or length(p_title) > 200 then raise exception 'title_size'; end if;
  if p_details is not null and length(p_details) > 2000 then raise exception 'note_size'; end if;
  if p_done_test is not null and length(p_done_test) > 1000 then raise exception 'note_size'; end if;
  if (p_owner is not null or p_done_test is not null or p_status is not null or p_asked_by is not null) and b.role <> 'chief_of_staff' then raise exception 'chief_only_fields'; end if;
  if p_asked_by is not null and not exists (select 1 from public.bots x where x.name = p_asked_by) then raise exception 'unknown_bot'; end if;
  if st not in ('inbox', 'next') then raise exception 'status_change_not_allowed_here'; end if;
  if p_project is null then
    if cardinality(b.lane_projects) > 0 then raise exception 'out_of_lane'; end if;
  elsif not public._in_lane(b, p_project) then
    raise exception 'out_of_lane';
  end if;
  if p_owner is not null then
    select * into tgt from public.bots where name = p_owner;
    if not found then raise exception 'unknown_bot'; end if;
    if p_project is not null and not public._in_lane(tgt, p_project) then raise exception 'assignee_out_of_lane'; end if;
  end if;
  if st = 'next' and (p_project is null or p_owner is null or p_done_test is null or length(btrim(p_done_test)) = 0) then raise exception 'next_needs_project_owner_done_test'; end if;
  select count(*) into made from public.events
   where actor = b.name and kind = 'create_task' and at > now() - interval '24 hours';
  if made >= b.daily_create_cap then raise exception 'daily_cap_reached'; end if;
  if b.parent_bot is not null and public._family_count(b, 'create_task') >= public._setting_int('connection_create_cap', 40) then raise exception 'connection_cap_reached'; end if;
  insert into public.tasks (project_id, title, details, kind, level, status, owner, done_test, assigned_to, asked_by)
  values (p_project, p_title, p_details, case when b.role = 'chief_of_staff' and p_owner is not null then 'planned' else 'proposed' end, 'project', st,
          coalesce(p_owner, b.name), p_done_test, p_owner, p_asked_by)
  returning id into new_id;
  perform public._log(b, 'create_task', new_id, jsonb_build_object('assigned', p_owner is not null));
  return jsonb_build_object('task', new_id, 'status', st, 'owner', coalesce(p_owner, b.name));
end $function$;

revoke all on function public.create_task(uuid, uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_task(uuid, uuid, text, text, text, text, text, text) to service_role;

do $mig$
declare src text;
begin
  select pg_get_functiondef('public.my_brief(uuid)'::regprocedure) into src;
  if position('where x.needs_human and x.asked_by = b.name' in src) = 0 then raise exception 'my_brief patch did not apply'; end if;
  src := replace(src, 'where x.needs_human and x.asked_by = b.name', 'where x.asked_by = b.name');
  execute src;
end $mig$;
