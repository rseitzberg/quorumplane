-- Bots get a display name. The bot's `name` stays fixed: tasks, notes, reports and the activity
-- log record it as text (claimed_by, actor, updated_by), so renaming it would orphan a held task and
-- split history. Robert (and the chief of staff) now set `display_name`; a `name` change sent to
-- either update function is treated as a display name. The app and the chief's bot list show it.

alter table public.bots add column display_name text check (display_name is null or length(btrim(display_name)) between 1 and 40);

-- the owner's app reads bots by column (token_hash stays unreadable)
grant select (display_name) on public.bots to authenticated;

create or replace function public.list_bots(p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._cos(p_bot);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'display_name', x.display_name,
    'platform', x.platform, 'role', x.role, 'lane_projects', x.lane_projects,
    'unattended', x.unattended, 'paused', x.paused, 'doing_cap', x.doing_cap,
    'last_seen', x.last_seen) order by x.created_at) from public.bots x), '[]'::jsonb);
end $$;

create or replace function public.update_bot(p_bot uuid, p_target uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots; t public.bots; nrole text;
begin
  me := public._cos(p_bot);
  if p_target = me.id and (p_changes ? 'lane_projects' or p_changes ? 'role') then raise exception 'cannot_change_own_role_or_lane'; end if;
  select * into t from public.bots where id = p_target;
  if not found then raise exception 'unknown_bot'; end if;
  if t.role = 'chief_of_staff' and t.id <> me.id then raise exception 'cannot_edit_another_chief_of_staff'; end if;
  nrole := coalesce(p_changes->>'role', t.role);
  if nrole = 'chief_of_staff' and t.role <> 'chief_of_staff' then raise exception 'only_owner_makes_chief_of_staff'; end if;
  if nrole not in ('worker', 'reviewer', 'chief_of_staff', 'scout') then raise exception 'invalid_role'; end if;
  update public.bots set
    display_name = left(coalesce(nullif(btrim(coalesce(p_changes->>'display_name', p_changes->>'name')), ''), display_name), 40),
    platform = coalesce(nullif(btrim(p_changes->>'platform'), ''), platform),
    model = coalesce(p_changes->>'model', model),
    role = nrole,
    lane_projects = case when p_changes ? 'lane_projects'
      then array(select v::uuid from jsonb_array_elements_text(p_changes->'lane_projects') v) else lane_projects end,
    unattended = coalesce((p_changes->>'unattended')::boolean, unattended),
    doing_cap = coalesce((p_changes->>'doing_cap')::int, doing_cap),
    daily_create_cap = coalesce((p_changes->>'daily_create_cap')::int, daily_create_cap)
  where id = t.id returning * into t;
  perform public._log(me, 'bot_updated', null, jsonb_build_object('bot', t.id, 'changes', p_changes));
  return jsonb_build_object('id', t.id, 'name', t.name, 'display_name', t.display_name, 'role', t.role, 'lane_projects', t.lane_projects,
    'unattended', t.unattended, 'paused', t.paused);
end $$;

create or replace function public.owner_update_bot(p_target uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.bots; nrole text;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into t from public.bots where id = p_target;
  if not found then raise exception 'unknown_bot'; end if;
  nrole := coalesce(p_changes->>'role', t.role);
  if nrole not in ('worker', 'reviewer', 'chief_of_staff', 'scout') then raise exception 'status_path_refused'; end if;
  update public.bots set
    display_name = left(coalesce(nullif(btrim(coalesce(p_changes->>'display_name', p_changes->>'name')), ''), display_name), 40),
    platform = coalesce(nullif(btrim(p_changes->>'platform'), ''), platform),
    role = nrole,
    lane_projects = case when p_changes ? 'lane_projects'
      then array(select v::uuid from jsonb_array_elements_text(p_changes->'lane_projects') v) else lane_projects end,
    unattended = coalesce((p_changes->>'unattended')::boolean, unattended),
    paused = coalesce((p_changes->>'paused')::boolean, paused)
  where id = t.id returning * into t;
  insert into public.events (actor, kind, payload)
  values ('owner', 'bot_updated', jsonb_build_object('bot', t.id, 'changes', p_changes));
  return jsonb_build_object('id', t.id, 'name', t.name, 'display_name', t.display_name, 'role', t.role, 'paused', t.paused);
end $$;
