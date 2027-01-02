-- Roles and approvals, step 2 (server part): the owner can make roles of their own and give a bot one or more of them.
-- A bot with roles of its own may use what any of them allows, and never more than its built-in kind already could:
-- the checks inside each action still go by the kind. With no roles given, nothing changes for anyone.
alter table public.roles add column created_at timestamptz not null default now();
create table public.bot_roles (
  bot_id uuid not null references public.bots (id) on delete cascade,
  role text not null references public.roles (name) on delete cascade,
  primary key (bot_id, role)
);
alter table public.bot_roles enable row level security;
revoke all on public.bot_roles from public, anon, authenticated;

create or replace function public.can(p_bot uuid, p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bots b join public.role_permissions k on k.role = b.role
    where b.id = p_bot and k.permission = p_permission
      and (p_permission in ('my_brief', 'get_rules', 'heartbeat', 'request_to_join', 'collect_project_key')
        or not exists (select 1 from public.bot_roles h where h.bot_id = b.id)
        or exists (select 1 from public.bot_roles h join public.role_permissions r on r.role = h.role
                    where h.bot_id = b.id and r.permission = p_permission)))
$$;
revoke all on function public.can(uuid, text) from public, anon, authenticated;
grant execute on function public.can(uuid, text) to service_role;

-- what this bot's kind could do and its roles do not allow: the rules server leaves these out and refuses them
create function public.denied_actions(p_bot uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(k.permission), '{}') from public.bots b join public.role_permissions k on k.role = b.role
   where b.id = p_bot and not public.can(b.id, k.permission)
$$;
revoke all on function public.denied_actions(uuid) from public, anon, authenticated;
grant execute on function public.denied_actions(uuid) to service_role;

create function public.owner_roles() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return jsonb_build_object(
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'label', r.label, 'builtin', r.builtin,
        'permissions', (select coalesce(jsonb_agg(p.permission order by p.permission), '[]'::jsonb) from public.role_permissions p where p.role = r.name),
        'bots', (select coalesce(jsonb_agg(h.bot_id), '[]'::jsonb) from public.bot_roles h where h.role = r.name))
      order by r.builtin desc, r.label), '[]'::jsonb) from public.roles r));
end $$;

create function public.owner_save_role(p_label text, p_permissions text[], p_name text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nm text := p_name; lb text := btrim(coalesce(p_label, ''));
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if lb = '' or length(lb) > 60 then raise exception 'title_size'; end if;
  if exists (select 1 from public.roles r where lower(r.label) = lower(lb) and r.name is distinct from nm) then raise exception 'role_exists'; end if;
  -- only what a worker or an observer has today: the chief's actions are not handed out by a role
  if exists (select 1 from unnest(coalesce(p_permissions, '{}')) u
              where not exists (select 1 from public.role_permissions k where k.role in ('worker', 'observer') and k.permission = u and u <> 'observer_overview'))
    then raise exception 'permission_not_allowed'; end if;
  if nm is null then
    if (select count(*) from public.roles where not builtin) >= 40 then raise exception 'too_many_roles'; end if;
    nm := 'custom:' || gen_random_uuid();
    insert into public.roles (name, label) values (nm, lb);
  else
    update public.roles set label = lb where name = nm and not builtin;
    if not found then raise exception 'role_not_found'; end if;
    delete from public.role_permissions where role = nm;
  end if;
  insert into public.role_permissions (role, permission) select distinct nm, u from unnest(coalesce(p_permissions, '{}')) u;
  perform public._owner_log('role_saved', null, jsonb_build_object('role', nm, 'label', lb));
  return jsonb_build_object('name', nm);
end $$;

create function public.owner_delete_role(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  -- taking a role away can widen what a bot may do, so a role in use is not deleted from under its bots
  if exists (select 1 from public.bot_roles where role = p_name) then raise exception 'role_in_use'; end if;
  delete from public.roles where name = p_name and not builtin;
  if not found then raise exception 'role_not_found'; end if;
  perform public._owner_log('role_deleted', null, jsonb_build_object('role', p_name));
end $$;

create function public.owner_set_bot_roles(p_bot uuid, p_roles text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; n text[] := coalesce(p_roles, '{}');
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select role into k from public.bots where id = p_bot;
  if not found then raise exception 'unknown_bot'; end if;
  if k = 'chief_of_staff' then raise exception 'bot_not_eligible'; end if;
  if cardinality(n) > 10 or exists (select 1 from unnest(n) u where not exists (select 1 from public.roles r where r.name = u and r.name <> 'chief_of_staff'))
    then raise exception 'role_not_found'; end if;
  delete from public.bot_roles where bot_id = p_bot;
  insert into public.bot_roles (bot_id, role) select distinct p_bot, u from unnest(n) u;
  perform public._owner_log('bot_roles_set', null, jsonb_build_object('bot', p_bot, 'roles', to_jsonb(n)));
end $$;

revoke all on function public.owner_roles(), public.owner_save_role(text, text[], text), public.owner_delete_role(text), public.owner_set_bot_roles(uuid, text[]) from public, anon;
grant execute on function public.owner_roles(), public.owner_save_role(text, text[], text), public.owner_delete_role(text), public.owner_set_bot_roles(uuid, text[]) to authenticated;
