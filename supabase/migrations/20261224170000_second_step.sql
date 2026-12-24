-- Second step for the owner: security keys (WebAuthn), an optional authenticator app, and one recovery key.
--
-- The factors themselves (keys, authenticator app) live in Supabase Auth, which already refuses to add or
-- remove a factor from a password-only session once one is verified ("AAL2 required").
-- This migration adds the parts Supabase Auth does not provide:
--   1. A switch (deployment_settings.second_step_required). When it is 'true', is_owner() is only true for a
--      session that completed the second step (the token says aal2). Every owner-only function and policy
--      already goes through is_owner(), so one change gates all of them.
--   2. One recovery key: random, long, stored only as a salted hash, shown once, single use, rate limited,
--      replaced on regeneration. Using it (after the password) removes the owner's registered factors so a new
--      key can be enrolled; it does NOT make the session an owner session. Everything is logged in
--      security_events, which the rules server turns into a phone alert.
--   3. Guards for turning enforcement on: two tested keys and a tested recovery key first.
-- A new bot can only be enrolled after the owner approved it from a session that completed the second step, when required.
--
-- Way back in if everything is lost (needs the Supabase dashboard login, which has its own two-step sign-in):
--   update public.deployment_settings set value = 'false' where key = 'second_step_required';
--   delete from auth.mfa_factors where user_id = '<the owner user id>';

insert into public.deployment_settings (key, value) values ('second_step_required', 'false') on conflict (key) do nothing;

create table public.owner_recovery (
  user_id      uuid primary key,
  salt         text not null,
  hash         text not null,
  created_at   timestamptz not null default now(),
  tested_at    timestamptz,
  used_at      timestamptz,
  fails        integer not null default 0,
  locked_until timestamptz
);
alter table public.owner_recovery enable row level security;
revoke all on public.owner_recovery from anon, authenticated;

create table public.second_step_tests (
  factor_id uuid primary key,
  tested_at timestamptz not null default now()
);
alter table public.second_step_tests enable row level security;
revoke all on public.second_step_tests from anon, authenticated;

create table public.security_events (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  kind        text not null,
  notified_at timestamptz
);
alter table public.security_events enable row level security;
revoke all on public.security_events from anon, authenticated;
revoke update, delete, truncate on public.security_events from service_role;
grant update (notified_at) on public.security_events to service_role;

-- an owner by identity, whatever the sign-in level (used before and while the second step is done)
create function public._owner_any() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.owners where user_id = auth.uid());
$$;
revoke all on function public._owner_any() from public, anon;
grant execute on function public._owner_any() to authenticated, service_role;

create or replace function public._second_step_required() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select value = 'true' from public.deployment_settings where key = 'second_step_required'), false);
$$;
revoke all on function public._second_step_required() from public, anon, authenticated;

-- every owner-only function and policy calls this one
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select public._owner_any()
     and (not public._second_step_required() or coalesce(auth.jwt() ->> 'aal', '') = 'aal2');
$$;

-- what the Settings screen needs, readable before the second step so the sign-in screen can offer the right choices
create function public.owner_second_step_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.owner_recovery;
begin
  if not public._owner_any() then raise exception 'owner_only'; end if;
  select * into r from public.owner_recovery where user_id = auth.uid();
  return jsonb_build_object(
    'required', public._second_step_required(),
    'aal', coalesce(auth.jwt() ->> 'aal', ''),
    'factors', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'type', f.factor_type::text, 'name', f.friendly_name,
        'status', f.status::text, 'tested', t.tested_at is not null) order by f.created_at)
      from auth.mfa_factors f left join public.second_step_tests t on t.factor_id = f.id
      where f.user_id = auth.uid()), '[]'::jsonb),
    'recovery', jsonb_build_object('exists', r.user_id is not null and r.used_at is null, 'created_at', r.created_at,
      'tested', r.tested_at is not null, 'used_at', r.used_at, 'locked', coalesce(r.locked_until > now(), false)));
end $$;
revoke all on function public.owner_second_step_state() from public, anon;
grant execute on function public.owner_second_step_state() to authenticated;

-- 40 random hex characters (160 bits), shown once in groups of five; only a salted hash is kept
create function public.owner_recovery_regenerate() returns text
language plpgsql security definer set search_path = '' as $$
declare k text; s text;
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  k := substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 40);
  s := gen_random_uuid()::text;
  insert into public.owner_recovery (user_id, salt, hash) values (auth.uid(), s, encode(sha256(convert_to(s || k, 'utf8')), 'hex'))
  on conflict (user_id) do update set salt = excluded.salt, hash = excluded.hash, created_at = now(), tested_at = null,
    used_at = null, fails = 0, locked_until = null;
  insert into public.security_events (kind) values ('recovery_key_regenerated');
  return regexp_replace(k, '(.{5})(?=.)', '\1-', 'g');
end $$;
revoke all on function public.owner_recovery_regenerate() from public, anon;
grant execute on function public.owner_recovery_regenerate() to authenticated;

-- shared by the test and the real use: constant-time-ish compare, 5 wrong tries lock it for an hour
create function public._recovery_check(p_key text, p_consume boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare r public.owner_recovery; k text; good boolean;
begin
  if not public._owner_any() then raise exception 'owner_only'; end if;
  select * into r from public.owner_recovery where user_id = auth.uid() for update;
  if not found or r.used_at is not null then raise exception 'recovery_key_unavailable'; end if;
  if r.locked_until is not null and r.locked_until > now() then raise exception 'recovery_locked'; end if;
  k := lower(regexp_replace(coalesce(p_key, ''), '[^0-9a-fA-F]', '', 'g'));
  good := length(k) = 40 and encode(sha256(convert_to(r.salt || k, 'utf8')), 'hex') = r.hash;
  if not good then
    update public.owner_recovery set locked_until = case when fails + 1 >= 5 then now() + interval '1 hour' else null end,
      fails = case when fails + 1 >= 5 then 0 else fails + 1 end where user_id = auth.uid();
    insert into public.security_events (kind) values (case when r.fails + 1 >= 5 then 'recovery_key_locked' else 'recovery_key_wrong' end);
    return false;
  end if;
  update public.owner_recovery set fails = 0, locked_until = null,
    tested_at = case when p_consume then tested_at else now() end,
    used_at = case when p_consume then now() else null end where user_id = auth.uid();
  return true;
end $$;
revoke all on function public._recovery_check(text, boolean) from public, anon, authenticated;

-- check the key without using it (the owner's own test, while signed in)
create function public.owner_recovery_test(p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  return public._recovery_check(p_key, false);
end $$;
revoke all on function public.owner_recovery_test(text) from public, anon;
grant execute on function public.owner_recovery_test(text) to authenticated;

-- lost every key: after the password, the recovery key removes the owner's registered keys and authenticator app so a new
-- key can be enrolled. It does not make this session an owner session: that still needs the new key. The key is spent.
create function public.owner_recovery_use(p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public._owner_any() then raise exception 'owner_only'; end if;
  if not public._recovery_check(p_key, true) then return false; end if;
  delete from auth.mfa_factors where user_id = auth.uid();
  delete from public.second_step_tests where factor_id not in (select id from auth.mfa_factors);
  insert into public.security_events (kind) values ('recovery_key_used');
  return true;
end $$;
revoke all on function public.owner_recovery_use(text) from public, anon;
grant execute on function public.owner_recovery_use(text) to authenticated;

-- a key counts as tested once it has just signed this session in at the second step (Auth stamps the challenge time)
create function public.owner_factor_mark_tested(p_factor uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public._owner_any() or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then raise exception 'owner_only'; end if;
  if not exists (select 1 from auth.mfa_factors where id = p_factor and user_id = auth.uid() and status::text = 'verified'
                 and last_challenged_at > now() - interval '2 minutes') then raise exception 'not_just_used'; end if;
  insert into public.second_step_tests (factor_id) values (p_factor) on conflict (factor_id) do update set tested_at = now();
end $$;
revoke all on function public.owner_factor_mark_tested(uuid) from public, anon;
grant execute on function public.owner_factor_mark_tested(uuid) to authenticated;

-- turning enforcement on needs two tested security keys and a tested recovery key; turning it off needs the second step itself
create function public.owner_second_step_set_required(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  if p_on then
    if (select count(*) from auth.mfa_factors f join public.second_step_tests t on t.factor_id = f.id
        where f.user_id = auth.uid() and f.factor_type::text = 'webauthn' and f.status::text = 'verified') < 2 then
      raise exception 'two_tested_keys_needed'; end if;
    if not exists (select 1 from public.owner_recovery where user_id = auth.uid() and used_at is null and tested_at is not null) then
      raise exception 'tested_recovery_key_needed'; end if;
    if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then raise exception 'second_step_needed_to_turn_on'; end if;
  end if;
  update public.deployment_settings set value = p_on::text where key = 'second_step_required';
  insert into public.security_events (kind) values (case when p_on then 'second_step_required_on' else 'second_step_required_off' end);
end $$;
revoke all on function public.owner_second_step_set_required(boolean) from public, anon;
grant execute on function public.owner_second_step_set_required(boolean) to authenticated;

-- the rules server reads unsent events and tells the owner (fixed sentences only)
create function public.security_events_take() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  with t as (update public.security_events set notified_at = now() where notified_at is null returning id, at, kind)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', at, 'kind', kind) order by id), '[]'::jsonb) into r from t;
  return r;
end $$;
revoke all on function public.security_events_take() from public, anon, authenticated;
grant execute on function public.security_events_take() to service_role;

create function public.owner_security_log() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_owner() then coalesce((select jsonb_agg(jsonb_build_object('at', at, 'kind', kind) order by id desc)
    from (select * from public.security_events order by id desc limit 50) e), '[]'::jsonb) else null end;
$$;
revoke all on function public.owner_security_log() from public, anon;
grant execute on function public.owner_security_log() to authenticated;

-- A new bot is enrolled only after the owner approved its client from a session that finished the second step.
-- (The bot's own token cannot show that: Supabase Auth gives OAuth tokens the password level, whatever the approver used.)
-- The consent page calls owner_allow_bot just before approving; the permission is good for 15 minutes.
create table public.bot_enroll_ok (
  client_id text primary key,
  until     timestamptz not null
);
alter table public.bot_enroll_ok enable row level security;
revoke all on public.bot_enroll_ok from anon, authenticated;

create function public.owner_allow_bot(p_client text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  if p_client is null or length(p_client) > 100 then raise exception 'bad_client'; end if;
  insert into public.bot_enroll_ok (client_id, until) values (p_client, now() + interval '15 minutes')
  on conflict (client_id) do update set until = excluded.until;
end $$;
revoke all on function public.owner_allow_bot(text) from public, anon;
grant execute on function public.owner_allow_bot(text) to authenticated;

-- same body as before, plus the check for a new client
drop function public.bot_for_oauth(text, uuid, text);
create function public.bot_for_oauth(p_client text, p_user uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare b public.bots; cname text; n text; plat text;
begin
  if p_client is null or p_user is null then raise exception 'unknown_bot'; end if;
  if not exists (select 1 from public.owners where user_id = p_user) then raise exception 'unknown_bot'; end if;
  select * into b from public.bots where oauth_client_id = p_client;
  if found then return b.id; end if;
  if public._second_step_required() and not exists (select 1 from public.bot_enroll_ok where client_id = p_client and until > now()) then
    raise exception 'second_step_required';
  end if;
  select left(btrim(c.client_name), 80) into cname from auth.oauth_clients c where c.id::text = p_client;
  cname := nullif(cname, '');
  plat := public._guess_platform(cname);
  n := left(coalesce(regexp_replace(cname, '[^A-Za-z0-9 ._-]', '', 'g'), nullif(btrim(p_name), ''), 'bot'), 30) || ' ' || left(p_client, 6);
  insert into public.bots (name, platform, oauth_client_id, connection_name, platform_source)
  values (n, coalesce(plat, 'unknown'), p_client, cname, case when plat is not null then 'self_reported' end) returning * into b;
  perform public._log(b, 'bot_enrolled', null, jsonb_build_object('via', 'oauth'));
  return b.id;
end $$;
revoke all on function public.bot_for_oauth(text, uuid, text) from public, anon, authenticated;
grant execute on function public.bot_for_oauth(text, uuid, text) to service_role;
