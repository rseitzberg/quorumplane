-- A chief key: the chief of staff's connection can be made to need a secret on every call.
-- Why: Grok shares its connected apps between all of one account's bots, so a second Grok bot (a scout, a tester) that opens the
-- chief's connection would act as the chief. With a key, only a bot that holds the key (kept in the main Grok bot's own memory,
-- not in Vault or Files, which Grok shares) gets chief powers. It guards against mistakes; it is not a wall against a bot that
-- is talked into asking for the key.
--  * Off by default. The owner turns it on from the chief's page, which makes a key (shown once) and stores only a salted hash.
--    A new key makes the old one stop at once; removing it turns the requirement off.
--  * With the key required, a call without the right key is refused before anything else happens (only get_rules and list_actions
--    still answer). The refusal says what to do and never says what the key is.
--  * Misses are kept (at most one row a minute); three in fifteen minutes make one security event (a phone alert). The key is never
--    written to a log, error, event or alert.

alter table public.bots
  add column chief_key_required boolean not null default false,
  add column chief_key_salt text,
  add column chief_key_hash text,
  add column chief_key_set_at timestamptz;
grant select (chief_key_required, chief_key_set_at) on public.bots to authenticated;   -- never the salt or the hash

create table public.chief_key_misses (
  id bigserial primary key,
  at timestamptz not null default now(),
  bot uuid not null references public.bots (id) on delete cascade
);
alter table public.chief_key_misses enable row level security;
revoke all on public.chief_key_misses from public, anon, authenticated;
create index chief_key_misses_at_idx on public.chief_key_misses (at);

-- the same text whether it was typed with dashes or spaces: lower case, letters and digits only
create function public._ckey_hash(p_salt text, p_key text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(p_salt || lower(regexp_replace(coalesce(p_key, ''), '[^A-Za-z0-9]', '', 'g')), 'sha256'), 'hex')
$$;
revoke all on function public._ckey_hash(text, text) from public, anon, authenticated;

-- owner: make (or replace) the chief's key and require it. The key comes back once.
create function public.owner_chief_key_make(p_bot uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare b public.bots; k text; salt text;
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  select * into b from public.bots where id = p_bot;
  if not found or b.role <> 'chief_of_staff' then raise exception 'not_the_chief'; end if;
  k := 'qpc-' || encode(extensions.gen_random_bytes(16), 'hex');
  salt := encode(extensions.gen_random_bytes(16), 'hex');
  update public.bots set chief_key_required = true, chief_key_salt = salt, chief_key_hash = public._ckey_hash(salt, k), chief_key_set_at = now() where id = p_bot;
  insert into public.security_events (kind) values ('chief_key_made');
  return k;
end $$;
revoke all on function public.owner_chief_key_make(uuid) from public, anon;
grant execute on function public.owner_chief_key_make(uuid) to authenticated;

create function public.owner_chief_key_remove(p_bot uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  update public.bots set chief_key_required = false, chief_key_salt = null, chief_key_hash = null, chief_key_set_at = null where id = p_bot and chief_key_required;
  if found then insert into public.security_events (kind) values ('chief_key_removed'); end if;
end $$;
revoke all on function public.owner_chief_key_remove(uuid) from public, anon;
grant execute on function public.owner_chief_key_remove(uuid) to authenticated;

-- Rules server (service role only): may this call act as the connection? True when the connection is not a locked chief, or the key is right.
create function public.chief_key_ok(p_conn uuid, p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare b public.bots; ok boolean; n integer;
begin
  select * into b from public.bots where id = p_conn;
  if not found or b.role <> 'chief_of_staff' or not b.chief_key_required then return true; end if;
  ok := p_key is not null and length(p_key) between 20 and 80 and public._ckey_hash(b.chief_key_salt, p_key) = b.chief_key_hash;
  if ok then return true; end if;
  if not exists (select 1 from public.chief_key_misses where bot = b.id and at > now() - interval '1 minute') then
    insert into public.chief_key_misses (bot) values (b.id);
    delete from public.chief_key_misses where at < now() - interval '1 day';
    select count(*) into n from public.chief_key_misses where bot = b.id and at > now() - interval '15 minutes';
    if n >= 3 and not exists (select 1 from public.security_events where kind = 'chief_key_misses' and at > now() - interval '15 minutes') then
      insert into public.security_events (kind) values ('chief_key_misses');
    end if;
  end if;
  return false;   -- returns instead of raising, so the miss record above is kept
end $$;
revoke all on function public.chief_key_ok(uuid, text) from public, anon, authenticated;
grant execute on function public.chief_key_ok(uuid, text) to service_role;
