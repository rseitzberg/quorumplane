-- The chief of staff runs many projects, so it gets a higher daily limit on new tasks (40, workers keep 3).
-- The owner sees and changes both limits per bot (owner_update_bot, shown in owner_bot_profile). The chief cannot
-- change its own limits, and what it sets for others stays small. The chief can also create a task already
-- assigned (owner, done test, status next) in one step.

-- 1. the chief's default, now and whenever a bot becomes the chief
update public.bots set daily_create_cap = 40 where role = 'chief_of_staff' and daily_create_cap <= 3;
create function public._chief_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'chief_of_staff' and (tg_op = 'INSERT' or old.role is distinct from 'chief_of_staff') and new.daily_create_cap <= 3 then
    new.daily_create_cap := 40;
  end if;
  return new;
end $$;
revoke all on function public._chief_defaults() from public, anon, authenticated;
create trigger bots_chief_defaults before insert or update of role on public.bots
  for each row execute function public._chief_defaults();

-- 2. the owner can change the limits; the profile shows them
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.owner_update_bot(uuid, jsonb)'::regprocedure) into src;
  src := replace(src, $q$  update public.bots set
$q$, $q$  if (p_changes ? 'daily_create_cap' and (p_changes->>'daily_create_cap')::int not between 0 and 200)
     or (p_changes ? 'doing_cap' and (p_changes->>'doing_cap')::int not between 1 and 20) then raise exception 'limit_out_of_range'; end if;
  update public.bots set
$q$);
  src := replace(src, $q$paused = coalesce((p_changes->>'paused')::boolean, paused)$q$,
    $q$paused = coalesce((p_changes->>'paused')::boolean, paused),
    doing_cap = coalesce((p_changes->>'doing_cap')::int, doing_cap),
    daily_create_cap = coalesce((p_changes->>'daily_create_cap')::int, daily_create_cap)$q$);
  if src not like '%limit_out_of_range%' or src not like '%daily_create_cap = coalesce%' then raise exception 'owner_update_bot text not as expected'; end if;
  execute src;
  select pg_get_functiondef('public.owner_bot_profile(uuid)'::regprocedure) into src;
  src := replace(src, $q$'doing_cap', b.doing_cap,$q$, $q$'doing_cap', b.doing_cap, 'daily_create_cap', b.daily_create_cap,$q$);
  if src not like '%daily_create_cap%' then raise exception 'owner_bot_profile text not as expected'; end if;
  execute src;
  -- 3. the chief cannot change its own limits, and sets small values for others
  select pg_get_functiondef('public.update_bot(uuid, uuid, jsonb)'::regprocedure) into src;
  src := replace(src, $q$raise exception 'cannot_change_own_role_or_lane'; end if;$q$,
    $q$raise exception 'cannot_change_own_role_or_lane'; end if;
  if p_target = me.id and (p_changes ? 'doing_cap' or p_changes ? 'daily_create_cap' or p_changes ? 'unattended') then raise exception 'cannot_change_own_limits'; end if;
  if (p_changes ? 'daily_create_cap' and (p_changes->>'daily_create_cap')::int not between 0 and 20)
     or (p_changes ? 'doing_cap' and (p_changes->>'doing_cap')::int not between 1 and 10) then raise exception 'limit_out_of_range'; end if;$q$);
  if src not like '%cannot_change_own_limits%' then raise exception 'update_bot text not as expected'; end if;
  execute src;
end $mig$;

-- 4. create_task: the chief may add owner, done test and status in the same call
drop function public.create_task(uuid, uuid, text, text);
create function public.create_task(p_bot uuid, p_project uuid, p_title text, p_details text default null,
  p_owner text default null, p_done_test text default null, p_status text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.bots; made integer; new_id uuid; tgt public.bots; st text := coalesce(p_status, 'inbox');
begin
  b := public._bot(p_bot);
  if p_title is null or length(btrim(p_title)) = 0 or length(p_title) > 200 then raise exception 'title_size'; end if;
  if p_details is not null and length(p_details) > 2000 then raise exception 'note_size'; end if;
  if p_done_test is not null and length(p_done_test) > 1000 then raise exception 'note_size'; end if;
  if (p_owner is not null or p_done_test is not null or p_status is not null) and b.role <> 'chief_of_staff' then raise exception 'chief_only_fields'; end if;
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
  insert into public.tasks (project_id, title, details, kind, level, status, owner, done_test, assigned_to)
  values (p_project, p_title, p_details, case when b.role = 'chief_of_staff' and p_owner is not null then 'planned' else 'proposed' end, 'project', st,
          coalesce(p_owner, b.name), p_done_test, p_owner)
  returning id into new_id;
  perform public._log(b, 'create_task', new_id, jsonb_build_object('assigned', p_owner is not null));
  return jsonb_build_object('task', new_id, 'status', st, 'owner', coalesce(p_owner, b.name));
end $$;
revoke all on function public.create_task(uuid, uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_task(uuid, uuid, text, text, text, text, text) to service_role;
