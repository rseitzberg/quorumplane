-- One connection, several named bots. All Claude projects on one claude.ai account share one connector, so they
-- arrive as the same bot. A "sub-bot" is a named bot that belongs to one connection (parent_bot): it has its own
-- lane, caps, claims and history, but no credentials of its own. A call says which one it is acting as (`as`); the
-- server accepts that only when the sub-bot's parent is the calling connection. Only Robert (app) or the chief of
-- staff can create one. This keeps work organised and stops accidents; it is NOT a hard security wall, because
-- projects on one account share a sign-in and a project's instructions could name another sub-bot of the same
-- connection. A connection can never act as another connection's bot, as the chief of staff, or as a bot that
-- does not exist.

alter table public.bots add column parent_bot uuid references public.bots (id) on delete restrict;
alter table public.bots add constraint bots_sub_bot_shape check (
  parent_bot is null or (token_hash is null and oauth_client_id is null and role in ('worker', 'reviewer', 'scout')));
create index bots_parent_idx on public.bots (parent_bot) where parent_bot is not null;
grant select (parent_bot) on public.bots to authenticated;

-- A sub-bot's parent must be a connection (not a sub-bot, not the chief of staff).
create function public._sub_bot_parent_ok() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.bots;
begin
  if new.parent_bot is null then return new; end if;
  select * into p from public.bots where id = new.parent_bot;
  if not found or p.parent_bot is not null or p.role = 'chief_of_staff' then raise exception 'invalid_connection'; end if;
  return new;
end $$;
revoke all on function public._sub_bot_parent_ok() from public, anon, authenticated;
create trigger bots_sub_bot_parent before insert or update of parent_bot on public.bots
  for each row execute function public._sub_bot_parent_ok();

-- Shared by the owner's screen and the chief of staff's tool.
create function public._add_sub_bot(p_actor text, p_parent uuid, p_name text, p_role text, p_lane uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare par public.bots; nm text; nb public.bots;
begin
  nm := btrim(coalesce(p_name, ''));
  if nm !~ '^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$' then raise exception 'invalid_bot_name'; end if;
  if coalesce(p_role, 'worker') not in ('worker', 'reviewer', 'scout') then raise exception 'invalid_role'; end if;
  select * into par from public.bots where id = p_parent;
  if not found or par.parent_bot is not null or par.role = 'chief_of_staff' then raise exception 'invalid_connection'; end if;
  if par.oauth_client_id is null and par.token_hash is null then raise exception 'invalid_connection'; end if;
  if (select count(*) from public.bots where parent_bot = p_parent) >= 40 then raise exception 'too_many_sub_bots'; end if;
  if exists (select 1 from unnest(coalesce(p_lane, '{}'::uuid[])) u where not exists (select 1 from public.projects where id = u)) then
    raise exception 'project_not_found';
  end if;
  begin
    insert into public.bots (name, platform, role, lane_projects, parent_bot)
    values (nm, par.platform, coalesce(p_role, 'worker'), coalesce(p_lane, '{}'::uuid[]), p_parent) returning * into nb;
  exception when unique_violation then raise exception 'name_taken'; end;
  insert into public.events (actor, kind, payload)
  values (p_actor, 'sub_bot_created', jsonb_build_object('bot', nb.id, 'parent', p_parent, 'name', nb.name));
  return jsonb_build_object('id', nb.id, 'name', nb.name, 'role', nb.role, 'parent_bot', nb.parent_bot, 'lane_projects', nb.lane_projects);
end $$;
revoke all on function public._add_sub_bot(text, uuid, text, text, uuid[]) from public, anon, authenticated;

create function public.create_sub_bot(p_bot uuid, p_parent uuid, p_name text, p_role text default 'worker', p_lane jsonb default '[]') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots;
begin
  me := public._cos(p_bot);
  return public._add_sub_bot(me.name, p_parent, p_name, p_role,
    array(select v::uuid from jsonb_array_elements_text(coalesce(p_lane, '[]'::jsonb)) v));
end $$;

create function public.owner_add_sub_bot(p_parent uuid, p_name text, p_role text default 'worker', p_lane uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return public._add_sub_bot('owner', p_parent, p_name, p_role, p_lane);
end $$;

-- The calling connection asks to act as one of its sub-bots.
create function public.sub_bot_for(p_conn uuid, p_name text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare c public.bots; s public.bots;
begin
  select * into c from public.bots where id = p_conn;
  if not found or c.parent_bot is not null or c.role = 'chief_of_staff' then raise exception 'sub_bot_not_allowed'; end if;
  if c.paused then raise exception 'bot_paused'; end if;
  select * into s from public.bots where parent_bot = p_conn and name = btrim(coalesce(p_name, ''));
  if not found then raise exception 'unknown_sub_bot'; end if;
  return s.id;
end $$;

revoke all on function public.create_sub_bot(uuid, uuid, text, text, jsonb), public.sub_bot_for(uuid, text) from public, anon, authenticated;
grant execute on function public.create_sub_bot(uuid, uuid, text, text, jsonb), public.sub_bot_for(uuid, text) to service_role;
revoke all on function public.owner_add_sub_bot(uuid, text, text, uuid[]) from public, anon;
grant execute on function public.owner_add_sub_bot(uuid, text, text, uuid[]) to authenticated;

create or replace function public.list_bots(p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._cos(p_bot);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'display_name', x.display_name, 'parent_bot', x.parent_bot,
    'platform', x.platform, 'role', x.role, 'lane_projects', x.lane_projects,
    'unattended', x.unattended, 'paused', x.paused, 'doing_cap', x.doing_cap,
    'last_seen', x.last_seen) order by x.created_at) from public.bots x), '[]'::jsonb);
end $$;
