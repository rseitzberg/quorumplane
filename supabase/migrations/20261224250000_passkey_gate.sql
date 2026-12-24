-- Second step with a passkey (a security key), for a Supabase project that refuses security-key MFA but accepts passkey sign-in.
-- Mode switch: deployment_settings.second_step_mode = 'passkey_and_password' (default 'aal2' keeps the existing behaviour).
-- In that mode is_owner() is true only for a session that (1) was started with an APPROVED passkey, (2) was checked in
-- within minutes of a password sign-in by the same account, and (3) while no unapproved passkey exists on the account.
--   * A password alone is never enough. A key alone is never enough.
--   * Anyone with the password can register a passkey through Supabase's own API, so a new passkey counts for nothing
--     until an already checked-in session approves it. An unapproved key makes the gate fail CLOSED (the owner is locked out
--     until the emergency key clears it), it never opens anything.
--   * The password-then-key time check is made ONCE, when the passkey session starts (owner_passkey_checkin), so a session
--     keeps working on refresh; it ends when the session ends. Other devices do their own sign-in and check-in.
insert into public.deployment_settings (key, value) values ('second_step_mode', 'aal2') on conflict (key) do nothing;

create table public.passkey_ok (          -- passkeys the owner has approved (auth.webauthn_credentials.id)
  credential_id uuid primary key, user_id uuid not null, approved_at timestamptz not null default now());
create table public.passkey_sessions (    -- sessions that passed the check-in
  session_id uuid primary key, user_id uuid not null, at timestamptz not null default now());
create table public.passkey_recovery (    -- the session that just used the emergency key may adopt new keys for 15 minutes
  session_id uuid primary key, user_id uuid not null, at timestamptz not null default now());
alter table public.passkey_ok enable row level security;
alter table public.passkey_sessions enable row level security;
alter table public.passkey_recovery enable row level security;
revoke all on public.passkey_ok, public.passkey_sessions, public.passkey_recovery from public, anon, authenticated;

create function public._passkey_mode() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select value = 'passkey_and_password' from public.deployment_settings where key = 'second_step_mode'), false);
$$;
revoke all on function public._passkey_mode() from public, anon, authenticated;

create function public._jwt_session() returns uuid
language sql stable as $$ select nullif(auth.jwt() ->> 'session_id', '')::uuid $$;

-- this session was checked in and still exists
create function public._passkey_session_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.passkey_sessions p join auth.sessions s on s.id = p.session_id
                  where p.session_id = public._jwt_session() and p.user_id = auth.uid() and s.user_id = auth.uid());
$$;
revoke all on function public._passkey_session_ok() from public, anon, authenticated;

create function public._passkey_gate() returns boolean
language sql stable security definer set search_path = '' as $$
  select public._passkey_session_ok()
     and exists (select 1 from public.passkey_ok o join auth.webauthn_credentials c on c.id = o.credential_id where c.user_id = auth.uid())
     and not exists (select 1 from auth.webauthn_credentials c where c.user_id = auth.uid()
                      and not exists (select 1 from public.passkey_ok o where o.credential_id = c.id));
$$;
revoke all on function public._passkey_gate() from public, anon, authenticated;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select public._owner_any()
     and (not public._second_step_required()
          or case when public._passkey_mode() then public._passkey_gate()
                  else coalesce(auth.jwt() ->> 'aal', '') = 'aal2' end);
$$;

-- Called right after a passkey sign-in. Passes only if this session came from an approved key (the key Auth just stamped
-- as used) and a password sign-in by the same account happened within 10 minutes either side of it.
create function public.owner_passkey_checkin() returns boolean
language plpgsql security definer set search_path = '' as $$
declare s auth.sessions; cid uuid;
begin
  if not public._owner_any() then raise exception 'owner_only'; end if;
  select * into s from auth.sessions where id = public._jwt_session() and user_id = auth.uid();
  -- must follow the key sign-in at once: the sooner it is, the fewer other key uses can be mistaken for this one
  if s.id is null or s.created_at < now() - interval '30 seconds' then return false; end if;
  if not exists (select 1 from auth.mfa_amr_claims where session_id = s.id and authentication_method = 'passkey') then return false; end if;
  -- Auth does not record which key made a session, so match by time: the key used closest to the session's start (within
  -- 3 seconds) must be an approved one, and no unapproved key may exist on the account.
  select c.id into cid from auth.webauthn_credentials c where c.user_id = auth.uid() and c.last_used_at is not null
   order by abs(extract(epoch from (c.last_used_at - s.created_at))) limit 1;
  if cid is null or abs(extract(epoch from ((select last_used_at from auth.webauthn_credentials where id = cid) - s.created_at))) > 3
     or not exists (select 1 from public.passkey_ok o where o.credential_id = cid)
     or exists (select 1 from auth.webauthn_credentials c where c.user_id = auth.uid()
                  and not exists (select 1 from public.passkey_ok o where o.credential_id = c.id)) then
    insert into public.security_events (kind) values ('passkey_checkin_refused'); return false; end if;
  if not exists (select 1 from auth.sessions p join auth.mfa_amr_claims a on a.session_id = p.id
                  where p.user_id = auth.uid() and a.authentication_method = 'password'
                    and abs(extract(epoch from (p.created_at - s.created_at))) <= 600) then
    insert into public.security_events (kind) values ('passkey_checkin_refused'); return false; end if;
  insert into public.passkey_sessions (session_id, user_id) values (s.id, auth.uid()) on conflict do nothing;
  return true;
end $$;
revoke all on function public.owner_passkey_checkin() from public, anon;
grant execute on function public.owner_passkey_checkin() to authenticated;

-- readable before the check-in so the sign-in screen can decide what to show
create function public.owner_passkey_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.owner_recovery;
begin
  if not public._owner_any() then raise exception 'owner_only'; end if;
  select * into r from public.owner_recovery where user_id = auth.uid();
  return jsonb_build_object(
    'mode', case when public._passkey_mode() then 'passkey' else 'aal2' end,
    'required', public._second_step_required(),
    'checked_in', public._passkey_session_ok(),
    'open', public.is_owner(),
    'recovering', exists (select 1 from public.passkey_recovery where session_id = public._jwt_session() and at > now() - interval '15 minutes'),
    'keys', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.friendly_name, 'created_at', c.created_at,
        'last_used_at', c.last_used_at, 'approved', o.credential_id is not null) order by c.created_at)
      from auth.webauthn_credentials c left join public.passkey_ok o on o.credential_id = c.id where c.user_id = auth.uid()), '[]'::jsonb),
    'recovery', jsonb_build_object('exists', r.user_id is not null and r.used_at is null, 'tested', r.tested_at is not null));
end $$;
revoke all on function public.owner_passkey_state() from public, anon;
grant execute on function public.owner_passkey_state() to authenticated;

-- approve a passkey: while the requirement is off the password session of the owner may; once on, only a checked-in
-- session, or the session that has just used the emergency key
create function public.owner_passkey_approve(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public._owner_any() then raise exception 'owner_only'; end if;
  if not exists (select 1 from auth.webauthn_credentials where id = p_id and user_id = auth.uid()) then raise exception 'no_such_key'; end if;
  if public._second_step_required() and public._passkey_mode() and not public._passkey_session_ok()
     and not exists (select 1 from public.passkey_recovery where session_id = public._jwt_session() and at > now() - interval '15 minutes') then
    raise exception 'owner_only'; end if;
  insert into public.passkey_ok (credential_id, user_id) values (p_id, auth.uid()) on conflict do nothing;
  insert into public.security_events (kind) values ('passkey_approved');
end $$;
revoke all on function public.owner_passkey_approve(uuid) from public, anon;
grant execute on function public.owner_passkey_approve(uuid) to authenticated;

-- turn the requirement on or off. On: two approved keys, a tested emergency key, and a checked-in session.
create function public.owner_passkey_set_required(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public._owner_any() then raise exception 'owner_only'; end if;
  if public._second_step_required() and not public.is_owner() then raise exception 'owner_only'; end if;
  if p_on then
    if (select count(*) from public.passkey_ok o join auth.webauthn_credentials c on c.id = o.credential_id where c.user_id = auth.uid()) < 2 then
      raise exception 'two_keys_needed'; end if;
    if exists (select 1 from auth.webauthn_credentials c where c.user_id = auth.uid() and not exists (select 1 from public.passkey_ok o where o.credential_id = c.id)) then
      raise exception 'unapproved_key_present'; end if;
    if not exists (select 1 from public.owner_recovery where user_id = auth.uid() and used_at is null and tested_at is not null) then
      raise exception 'tested_recovery_key_needed'; end if;
    if not public._passkey_session_ok() then raise exception 'sign_in_with_a_key_first'; end if;
    update public.deployment_settings set value = 'passkey_and_password' where key = 'second_step_mode';
  end if;
  update public.deployment_settings set value = p_on::text where key = 'second_step_required';
  insert into public.security_events (kind) values (case when p_on then 'second_step_required_on' else 'second_step_required_off' end);
end $$;
revoke all on function public.owner_passkey_set_required(boolean) from public, anon;
grant execute on function public.owner_passkey_set_required(boolean) to authenticated;

-- the emergency key also clears every passkey and approval, and lets THIS session adopt a new key for 15 minutes
create or replace function public.owner_recovery_use(p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public._owner_any() then raise exception 'owner_only'; end if;
  if not public._recovery_check(p_key, true) then return false; end if;
  delete from auth.mfa_factors where user_id = auth.uid();
  delete from public.second_step_tests where factor_id not in (select id from auth.mfa_factors);
  delete from auth.webauthn_credentials where user_id = auth.uid();
  delete from public.passkey_ok where user_id = auth.uid();
  delete from public.passkey_sessions where user_id = auth.uid();
  if public._jwt_session() is not null then
    insert into public.passkey_recovery (session_id, user_id) values (public._jwt_session(), auth.uid()) on conflict (session_id) do update set at = now();
  end if;
  insert into public.security_events (kind) values ('recovery_key_used');
  return true;
end $$;
