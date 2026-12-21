-- Chief of staff tools: manage bots without touching the dashboard. Only a bot whose role is
-- chief_of_staff may call them. Everything is logged. They cannot create another chief of
-- staff, approve anything, or touch tasks; approvals stay with Robert.

create function public._cos(p_bot uuid) returns public.bots
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._bot(p_bot);
  if b.role <> 'chief_of_staff' then raise exception 'not_chief_of_staff'; end if;
  return b;
end $$;

create function public.list_bots(p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._cos(p_bot);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name,
    'platform', x.platform, 'role', x.role, 'lane_projects', x.lane_projects,
    'unattended', x.unattended, 'paused', x.paused, 'doing_cap', x.doing_cap,
    'last_seen', x.last_seen) order by x.created_at) from public.bots x), '[]'::jsonb);
end $$;

-- Rename, set platform/model, role (not chief_of_staff), lane, unattended, caps.
create function public.update_bot(p_bot uuid, p_target uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots; t public.bots; nrole text;
begin
  me := public._cos(p_bot);
  select * into t from public.bots where id = p_target;
  if not found then raise exception 'unknown_bot'; end if;
  if t.role = 'chief_of_staff' and t.id <> me.id then raise exception 'status_path_refused'; end if;
  nrole := coalesce(p_changes->>'role', t.role);
  if nrole = 'chief_of_staff' and t.role <> 'chief_of_staff' then raise exception 'status_path_refused'; end if;
  if nrole not in ('worker', 'reviewer', 'chief_of_staff', 'scout') then raise exception 'status_path_refused'; end if;
  update public.bots set
    name = coalesce(nullif(btrim(p_changes->>'name'), ''), name),
    platform = coalesce(nullif(btrim(p_changes->>'platform'), ''), platform),
    model = coalesce(p_changes->>'model', model),
    role = nrole,
    lane_projects = coalesce((select array_agg(v::uuid) from jsonb_array_elements_text(p_changes->'lane_projects') v), lane_projects),
    unattended = coalesce((p_changes->>'unattended')::boolean, unattended),
    doing_cap = coalesce((p_changes->>'doing_cap')::int, doing_cap),
    daily_create_cap = coalesce((p_changes->>'daily_create_cap')::int, daily_create_cap)
  where id = t.id returning * into t;
  perform public._log(me, 'bot_updated', null, jsonb_build_object('bot', t.id, 'changes', p_changes - 'token_hash'));
  return jsonb_build_object('id', t.id, 'name', t.name, 'role', t.role, 'lane_projects', t.lane_projects,
    'unattended', t.unattended, 'paused', t.paused);
end $$;

create function public.set_paused(p_bot uuid, p_target uuid, p_paused boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots;
begin
  me := public._cos(p_bot);
  update public.bots set paused = p_paused where id = p_target;
  if not found then raise exception 'unknown_bot'; end if;
  perform public._log(me, case when p_paused then 'bot_paused' else 'bot_unpaused' end, null,
    jsonb_build_object('bot', p_target));
  return jsonb_build_object('id', p_target, 'paused', p_paused);
end $$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('_cos', 'list_bots', 'update_bot', 'set_paused')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;
