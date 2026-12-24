-- Second step with our own security-key check (WebAuthn verified by the `key` Edge Function with SimpleWebAuthn), for a project
-- whose Supabase refuses security-key MFA. Switch: deployment_settings.second_step_mode = 'key_check' (default 'aal2' keeps the
-- existing behaviour). In that mode, once the requirement is on, is_owner() is true only for a session the function has
-- VERIFIED: the server issued a one-time challenge for that exact session and user, a registered key signed it, with its PIN
-- (user verification), for this site address, with a counter that went up. The mark lives in verified_sessions and dies with
-- the session. No timing windows: a session is verified because of the signature on ITS challenge, nothing else.
insert into public.deployment_settings (key, value) values
  ('second_step_mode', 'aal2'), ('key_rp_id', 'localhost'), ('key_origins', 'http://localhost:8099')
  on conflict (key) do nothing;

create table public.owner_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  credential_id text not null unique,          -- base64url
  public_key text not null,                    -- base64url COSE key
  counter bigint not null default 0,
  transports jsonb not null default '[]',
  name text not null default 'Security key',
  aaguid text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz);
create table public.key_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null, session_id uuid not null, kind text not null check (kind in ('register', 'verify')),
  challenge text not null, expires_at timestamptz not null default now() + interval '2 minutes', used_at timestamptz);
create table public.verified_sessions (
  session_id uuid primary key, user_id uuid not null, key_id uuid references public.owner_keys (id) on delete cascade,   -- null = the emergency key
  at timestamptz not null default now());
alter table public.owner_keys enable row level security;
alter table public.key_challenges enable row level security;
alter table public.verified_sessions enable row level security;
revoke all on public.owner_keys, public.key_challenges, public.verified_sessions from public, anon, authenticated;

create function public._keycheck_mode() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select value = 'key_check' from public.deployment_settings where key = 'second_step_mode'), false);
$$;
revoke all on function public._keycheck_mode() from public, anon, authenticated;
create function public._jwt_session() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'session_id', '')::uuid $$;
revoke all on function public._jwt_session() from public, anon, authenticated;

create function public._session_verified(p_user uuid, p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.verified_sessions v join auth.sessions s on s.id = v.session_id
                  where v.session_id = p_session and v.user_id = p_user and s.user_id = p_user);
$$;
revoke all on function public._session_verified(uuid, uuid) from public, anon, authenticated;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select public._owner_any()
     and (not public._second_step_required()
          or case when public._keycheck_mode() then public._session_verified(auth.uid(), public._jwt_session())
                  else coalesce(auth.jwt() ->> 'aal', '') = 'aal2' end);
$$;

-- ---- called by the Edge Function only (service role) ----
create function public.key_may_register(p_user uuid, p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.owners where user_id = p_user)
     and exists (select 1 from auth.sessions where id = p_session and user_id = p_user)
     and (not (public._second_step_required() and public._keycheck_mode()) or public._session_verified(p_user, p_session));
$$;
create function public.key_begin(p_user uuid, p_session uuid, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ch text; cid uuid;
begin
  if not exists (select 1 from public.owners where user_id = p_user) then raise exception 'owner_only'; end if;
  if not exists (select 1 from auth.sessions where id = p_session and user_id = p_user) then raise exception 'no_session'; end if;
  if p_kind = 'register' and not public.key_may_register(p_user, p_session) then raise exception 'not_allowed'; end if;
  if p_kind = 'verify' and not exists (select 1 from public.owner_keys where user_id = p_user) then raise exception 'no_keys'; end if;
  delete from public.key_challenges where expires_at < now() - interval '1 hour' or (session_id = p_session and kind = p_kind);
  ch := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  insert into public.key_challenges (user_id, session_id, kind, challenge) values (p_user, p_session, p_kind, ch) returning id into cid;
  return jsonb_build_object('challenge_id', cid, 'challenge', ch,
    'rp_id', (select value from public.deployment_settings where key = 'key_rp_id'),
    'origins', (select value from public.deployment_settings where key = 'key_origins'),
    'email', (select email from auth.users where id = p_user),
    'keys', coalesce((select jsonb_agg(jsonb_build_object('credential_id', credential_id, 'transports', transports)) from public.owner_keys where user_id = p_user), '[]'::jsonb));
end $$;
create function public.key_begin_site() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('rp_id', (select value from public.deployment_settings where key = 'key_rp_id'),
                            'origins', (select value from public.deployment_settings where key = 'key_origins'));
$$;
-- one use, two minutes, same user, same session, same purpose
create function public.key_take_challenge(p_id uuid, p_user uuid, p_session uuid, p_kind text) returns text
language plpgsql security definer set search_path = '' as $$
declare ch text;
begin
  update public.key_challenges set used_at = now()
   where id = p_id and user_id = p_user and session_id = p_session and kind = p_kind and used_at is null and expires_at > now() returning challenge into ch;
  if ch is null then raise exception 'bad_challenge'; end if;
  return ch;
end $$;
create function public.key_lookup(p_user uuid, p_credential text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', id, 'public_key', public_key, 'counter', counter, 'transports', transports)
    from public.owner_keys where user_id = p_user and credential_id = p_credential;
$$;
create function public.key_store(p_user uuid, p_session uuid, p_credential text, p_public_key text, p_counter bigint,
                                 p_transports jsonb, p_name text, p_aaguid text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare kid uuid;
begin
  if not public.key_may_register(p_user, p_session) then raise exception 'not_allowed'; end if;
  insert into public.owner_keys (user_id, credential_id, public_key, counter, transports, name, aaguid)
    values (p_user, p_credential, p_public_key, p_counter, coalesce(p_transports, '[]'), left(coalesce(nullif(p_name, ''), 'Security key'), 40), p_aaguid) returning id into kid;
  insert into public.security_events (kind) values ('key_added');
  return kid;
end $$;
create function public.key_mark_verified(p_user uuid, p_session uuid, p_key uuid, p_counter bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.owner_keys set counter = p_counter, last_used_at = now()
   where id = p_key and user_id = p_user and (counter < p_counter or (counter = 0 and p_counter = 0));
  if not found then raise exception 'counter'; end if;
  if not exists (select 1 from auth.sessions where id = p_session and user_id = p_user) then raise exception 'no_session'; end if;
  insert into public.verified_sessions (session_id, user_id, key_id) values (p_session, p_user, p_key) on conflict (session_id) do nothing;
end $$;
revoke all on function public.key_begin_site(), public.key_may_register(uuid, uuid), public.key_begin(uuid, uuid, text), public.key_take_challenge(uuid, uuid, uuid, text),
  public.key_lookup(uuid, text), public.key_store(uuid, uuid, text, text, bigint, jsonb, text, text), public.key_mark_verified(uuid, uuid, uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.key_begin_site(), public.key_may_register(uuid, uuid), public.key_begin(uuid, uuid, text), public.key_take_challenge(uuid, uuid, uuid, text),
  public.key_lookup(uuid, text), public.key_store(uuid, uuid, text, text, bigint, jsonb, text, text), public.key_mark_verified(uuid, uuid, uuid, bigint) to service_role;

-- ---- called by the app ----
-- Readable by a password-only session: only yes/no facts. The key list (names, dates) needs a verified session or the requirement off.
create function public.owner_keycheck_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.owner_recovery; allowed boolean;
begin
  if not public._owner_any() then raise exception 'owner_only'; end if;
  select * into r from public.owner_recovery where user_id = auth.uid();
  allowed := public.is_owner();
  return jsonb_build_object(
    'mode', case when public._keycheck_mode() then 'key_check' else 'aal2' end,
    'required', public._second_step_required(),
    'verified', public._session_verified(auth.uid(), public._jwt_session()),
    'has_keys', exists (select 1 from public.owner_keys where user_id = auth.uid()),
    'recovery', case when allowed then jsonb_build_object('exists', r.user_id is not null and r.used_at is null, 'tested', r.tested_at is not null) else null end,
    'site', case when allowed then jsonb_build_object('rp_id', (select value from public.deployment_settings where key = 'key_rp_id'),
                                                    'origins', (select value from public.deployment_settings where key = 'key_origins')) else null end,
    'keys', case when allowed then coalesce((select jsonb_agg(jsonb_build_object('id', id, 'credential_id', credential_id, 'name', name, 'created_at', created_at,
        'last_used_at', last_used_at) order by created_at) from public.owner_keys where user_id = auth.uid()), '[]'::jsonb) else null end);
end $$;
revoke all on function public.owner_keycheck_state() from public, anon;
grant execute on function public.owner_keycheck_state() to authenticated;

-- removing a key ends the sessions it verified (they are signed out) and cannot leave the account without a key while required
create function public.owner_key_remove(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  if not exists (select 1 from public.owner_keys where id = p_id and user_id = auth.uid()) then raise exception 'no_such_key'; end if;
  if public._second_step_required() and public._keycheck_mode() and (select count(*) from public.owner_keys where user_id = auth.uid()) < 2 then raise exception 'last_key'; end if;
  delete from auth.sessions where id in (select session_id from public.verified_sessions where key_id = p_id);
  delete from public.owner_keys where id = p_id;
  insert into public.security_events (kind) values ('key_removed');
end $$;
revoke all on function public.owner_key_remove(uuid) from public, anon;
grant execute on function public.owner_key_remove(uuid) to authenticated;

-- the address the keys are tied to (changing it makes existing keys useless, so only while not required)
create function public.owner_keycheck_set_site(p_rp text, p_origins text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() or public._second_step_required() then raise exception 'owner_only'; end if;
  if p_rp !~ '^[a-z0-9.-]+$' or p_origins !~ '^https?://[a-z0-9.:,/-]+$' then raise exception 'bad_site'; end if;
  update public.deployment_settings set value = p_rp where key = 'key_rp_id';
  update public.deployment_settings set value = p_origins where key = 'key_origins';
end $$;
revoke all on function public.owner_keycheck_set_site(text, text) from public, anon;
grant execute on function public.owner_keycheck_set_site(text, text) to authenticated;

-- on: two keys that have each been used once, a tested emergency key, and this session verified. off: a verified session.
create function public.owner_keycheck_set_required(p_on boolean, p_keys uuid[] default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public._owner_any() then raise exception 'owner_only'; end if;
  if public._second_step_required() and not public.is_owner() then raise exception 'owner_only'; end if;
  if p_on then
    if (select count(*) from public.owner_keys where user_id = auth.uid() and last_used_at is not null) < 2 then raise exception 'two_tested_keys_needed'; end if;
    if exists (select 1 from public.owner_keys where user_id = auth.uid() and last_used_at is null) then raise exception 'untested_key_present'; end if;
    -- the owner names every key that exists: a key someone with the password slipped in while the requirement was off would not be on the list
    if (select coalesce(array_agg(id order by id), '{}') from public.owner_keys where user_id = auth.uid())
       is distinct from (select coalesce(array_agg(x order by x), '{}') from unnest(coalesce(p_keys, '{}')) x) then raise exception 'confirm_keys'; end if;
    if not exists (select 1 from public.owner_recovery where user_id = auth.uid() and used_at is null and tested_at is not null) then raise exception 'tested_recovery_key_needed'; end if;
    if not public._session_verified(auth.uid(), public._jwt_session()) then raise exception 'sign_in_with_a_key_first'; end if;
    update public.deployment_settings set value = 'key_check' where key = 'second_step_mode';
  end if;
  update public.deployment_settings set value = p_on::text where key = 'second_step_required';
  insert into public.security_events (kind) values (case when p_on then 'second_step_required_on' else 'second_step_required_off' end);
end $$;
revoke all on function public.owner_keycheck_set_required(boolean, uuid[]) from public, anon;
grant execute on function public.owner_keycheck_set_required(boolean, uuid[]) to authenticated;

-- the emergency key: in key-check mode it signs THIS session in once (the key is spent; the owner makes a new one and reviews the
-- keys afterwards). It works when the function or every key is gone. In the older mode it keeps its old meaning.
create or replace function public.owner_recovery_use(p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public._owner_any() then raise exception 'owner_only'; end if;
  if not public._recovery_check(p_key, true) then return false; end if;
  if public._keycheck_mode() and public._jwt_session() is not null then
    insert into public.verified_sessions (session_id, user_id, key_id) values (public._jwt_session(), auth.uid(), null) on conflict (session_id) do nothing;
  else
    delete from auth.mfa_factors where user_id = auth.uid();
    delete from public.second_step_tests where factor_id not in (select id from auth.mfa_factors);
  end if;
  insert into public.security_events (kind) values ('recovery_key_used');
  return true;
end $$;
