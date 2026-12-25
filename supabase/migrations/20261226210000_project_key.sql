-- A project key: a project bot can be made to need a secret (its "key") whenever a connection acts as it with `as`.
-- All Claude projects on one account share one connection, so without this any project that knows another project's bot name can
-- act as it. With a key, only a chat that holds the key (it sits in that Claude project's own instructions) can.
--  * Off by default. The owner turns it on per project bot on the Bots screen, which makes a key (shown once) and stores only a
--    salted hash. Replacing the key makes the old one stop working at once; removing it turns the requirement off.
--  * A missing or wrong key gets the same refusal as a name that does not exist, so a probe learns nothing.
--  * Misses are kept in a small table; three in fifteen minutes make one security event, which the rules server turns into a phone
--    alert with a fixed sentence. The key is never written to a log, an error, an event or an alert.
--  * The older sub_bot_for() now refuses a locked bot, so nothing can reach it without the key by another route.

alter table public.bots
  add column key_required boolean not null default false,
  add column key_salt text,
  add column key_hash text,
  add column key_set_at timestamptz;
grant select (key_required, key_set_at) on public.bots to authenticated;   -- never key_salt or key_hash

create table public.bot_key_misses (
  id bigserial primary key,
  at timestamptz not null default now(),
  bot uuid not null references public.bots (id) on delete cascade
);
alter table public.bot_key_misses enable row level security;
revoke all on public.bot_key_misses from public, anon, authenticated;
create index bot_key_misses_at_idx on public.bot_key_misses (at);

-- the same text goes in whether a person typed dashes or spaces: lower case, letters and digits only
create function public._key_norm(p_key text) returns text
language sql immutable set search_path = '' as $$ select lower(regexp_replace(coalesce(p_key, ''), '[^A-Za-z0-9]', '', 'g')) $$;
create function public._key_hash(p_salt text, p_key text) returns text
language sql immutable set search_path = '' as $$ select encode(extensions.digest(p_salt || public._key_norm(p_key), 'sha256'), 'hex') $$;
revoke all on function public._key_norm(text), public._key_hash(text, text) from public, anon, authenticated;

-- owner: make (or replace) the key of a project bot and require it. The key comes back once.
create function public.owner_bot_key_make(p_bot uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare b public.bots; k text; salt text;
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  select * into b from public.bots where id = p_bot;
  if not found or b.parent_bot is null or b.role = 'chief_of_staff' then raise exception 'not_a_project_bot'; end if;
  k := 'qpk-' || encode(extensions.gen_random_bytes(16), 'hex');
  salt := encode(extensions.gen_random_bytes(16), 'hex');
  update public.bots set key_required = true, key_salt = salt, key_hash = public._key_hash(salt, k), key_set_at = now() where id = p_bot;
  insert into public.security_events (kind) values ('project_key_made');
  return k;
end $$;
revoke all on function public.owner_bot_key_make(uuid) from public, anon;
grant execute on function public.owner_bot_key_make(uuid) to authenticated;

create function public.owner_bot_key_remove(p_bot uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  update public.bots set key_required = false, key_salt = null, key_hash = null, key_set_at = null where id = p_bot and key_required;
  if found then insert into public.security_events (kind) values ('project_key_removed'); end if;
end $$;
revoke all on function public.owner_bot_key_remove(uuid) from public, anon;
grant execute on function public.owner_bot_key_remove(uuid) to authenticated;

-- the plain route refuses a locked bot, whatever else calls it
create or replace function public.sub_bot_for(p_conn uuid, p_name text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare c public.bots; s public.bots;
begin
  select * into c from public.bots where id = p_conn;
  if not found or c.parent_bot is not null or c.role = 'chief_of_staff' then raise exception 'sub_bot_not_allowed'; end if;
  if c.paused then raise exception 'bot_paused'; end if;
  select * into s from public.bots where parent_bot = p_conn and name = btrim(coalesce(p_name, ''));
  if not found or s.key_required then raise exception 'unknown_sub_bot'; end if;
  return s.id;
end $$;

-- the keyed route used by the rules server for every call that names `as`
create function public.sub_bot_for_key(p_conn uuid, p_name text, p_key text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.bots; s public.bots; ok boolean; n integer;
begin
  select * into c from public.bots where id = p_conn;
  if not found or c.parent_bot is not null or c.role = 'chief_of_staff' then raise exception 'sub_bot_not_allowed'; end if;
  if c.paused then raise exception 'bot_paused'; end if;
  select * into s from public.bots where parent_bot = p_conn and name = btrim(coalesce(p_name, ''));
  if not found then perform public._key_hash('x', p_key); raise exception 'unknown_sub_bot'; end if;   -- same work, so timing says nothing
  if not s.key_required then return s.id; end if;
  ok := p_key is not null and length(public._key_norm(p_key)) between 20 and 80 and public._key_hash(s.key_salt, p_key) = s.key_hash;
  if ok then return s.id; end if;
  -- a miss: remember it (at most one row a minute per bot), and after three in fifteen minutes raise one alert for the next quarter hour
  if not exists (select 1 from public.bot_key_misses where bot = s.id and at > now() - interval '1 minute') then
    insert into public.bot_key_misses (bot) values (s.id);
    delete from public.bot_key_misses where at < now() - interval '1 day';
    select count(*) into n from public.bot_key_misses where bot = s.id and at > now() - interval '15 minutes';
    if n >= 3 and not exists (select 1 from public.security_events where kind = 'project_key_misses' and at > now() - interval '15 minutes') then
      insert into public.security_events (kind) values ('project_key_misses');
    end if;
  end if;
  return null;   -- a miss returns nothing instead of raising, so the record above is kept (a raise would undo it); the caller refuses like an unknown name
end $$;
revoke all on function public.sub_bot_for_key(uuid, text, text) from public, anon, authenticated;
grant execute on function public.sub_bot_for_key(uuid, text, text) to service_role;

-- the chief of staff sees which project bots are locked (a yes or no, never anything about the key)
create or replace function public.list_bots(p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._cos(p_bot);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'display_name', x.display_name, 'parent_bot', x.parent_bot,
    'platform', x.platform, 'role', x.role, 'lane_projects', x.lane_projects,
    'unattended', x.unattended, 'paused', x.paused, 'doing_cap', x.doing_cap,
    'last_seen', x.last_seen, 'key_required', x.key_required) order by x.created_at) from public.bots x), '[]'::jsonb);
end $$;
