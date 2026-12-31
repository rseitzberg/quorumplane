-- Private projects with an access list (replaces the single-bot lock idea). A bot on the list sees and works inside a private project;
-- everyone else (the chief, other bots, search, standup, observer, pings, phone alerts) keeps the old rule and sees at most a lock.
-- Never visible to a bot, listed or not: recovery projects (by name or the never_share flag) and tasks the owner marked private by hand.

-- ============ private projects with an access list ============
-- A private project is hidden from every bot (and the chief) EXCEPT the members on its access list. A member is a bot (a person
-- column is there for later team members; no sign-in for people is built yet). The owner grants and removes members; a bot can
-- only ask. A project bot that shares a Claude connection needs its key (it proves who is asking); a bot with its own connection
-- needs just the grant. Recovery projects (by name, or the never_share flag) can never be listed, asked for or granted.

alter table public.projects add column hide_name boolean not null default false, add column never_share boolean not null default false;

create table public.project_access (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  bot_id uuid references public.bots (id) on delete cascade,
  person_id uuid,                       -- later: a signed-in team member
  granted_at timestamptz not null default now(),
  check ((bot_id is null) <> (person_id is null)),
  unique (project_id, bot_id)
);
alter table public.project_access enable row level security;
revoke all on public.project_access from public, anon, authenticated;

create table public.access_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  bot_id uuid not null references public.bots (id) on delete cascade,     -- who would get access
  conn_id uuid not null references public.bots (id) on delete cascade,    -- the connection that asked
  mode text not null check (mode in ('plain', 'wake', 'code')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'refused', 'collected', 'expired')),
  code_hash text,                       -- sha256 of the one-time ticket (code mode) or start code (wake mode); never the secret
  short_code text,                      -- code mode only: shown in the asking chat, typed by the owner
  tries integer not null default 0,
  fired_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 hour',
  approved_at timestamptz,
  collect_until timestamptz,
  collected_at timestamptz
);
alter table public.access_requests enable row level security;
revoke all on public.access_requests from public, anon, authenticated;
create index on public.access_requests (conn_id, created_at);
create table public.access_misses (conn uuid not null, at timestamptz not null default now());
alter table public.access_misses enable row level security;
revoke all on public.access_misses from public, anon, authenticated;

-- may this bot see inside this private project? (granted, not paused, recovery never; a project bot also needs its key on)
create function public._has_access(b public.bots, p_project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_project is not null and not b.paused and b.role <> 'observer' and (b.parent_bot is null or coalesce(b.key_required, false))
    and exists (select 1 from public.project_access a join public.projects pr on pr.id = a.project_id
                 where a.project_id = p_project and a.bot_id = b.id and pr.private and not pr.never_share and pr.name !~* 'recover')
$$;
create function public._locked_lane(b public.bots, p_project uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select public._has_access(b, p_project) $$;

-- ---- proof: a call that shows a valid key (or a run pass) is let into the private projects it was granted; a call without one works as before but sees nothing private ----
alter table public.bots add column proof_id uuid;
create unique index bots_proof_id on public.bots (proof_id) where proof_id is not null;
create table public.bot_passes (hash text primary key, bot_id uuid not null references public.bots (id) on delete cascade, expires_at timestamptz not null);
alter table public.bot_passes enable row level security;
revoke all on public.bot_passes from public, anon, authenticated;
-- _bot also takes a proof alias: the rules server passes it only after checking a key or pass. The row comes back marked as proven for this call only.
do $do$
declare def text; new text;
begin
  def := pg_get_functiondef('public._bot(uuid)'::regprocedure);
  new := replace(def, 'select * into b from public.bots where id = p_bot;', 'select * into b from public.bots where id = p_bot;
  if not found then
    select * into b from public.bots where proof_id = p_bot;
    if found then b.key_required := true; end if;   -- proven for this call (not saved)
  end if;');
  if new = def then raise exception 'bot_patch_nothing_changed'; end if;
  execute new;
end $do$;

create function public._mint_bot_key(p_bot uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare k text; salt text;
begin
  k := 'qpk-' || encode(extensions.gen_random_bytes(16), 'hex');
  salt := encode(extensions.gen_random_bytes(16), 'hex');
  -- the key proves who is calling for private projects; it does NOT lock the bot's ordinary work (an owner who wants that uses 'Require a key')
  update public.bots set key_salt = salt, key_hash = public._key_hash(salt, k), key_set_at = now(), proof_id = gen_random_uuid() where id = p_bot;
  insert into public.security_events (kind) values ('project_key_made');
  return k;
end $$;
-- a bot that may be on an access list: not an observer, and not a connection that has project bots under it (that would open the
-- project to every chat on the connection)
create function public._may_hold_access(p_bot uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when not exists (select 1 from public.bots where id = p_bot) then 'unknown_bot'
              when (select role from public.bots where id = p_bot) = 'observer' then 'bot_not_eligible'
              when exists (select 1 from public.bots where parent_bot = p_bot)
                   and not exists (select 1 from public.bots c where c.id = p_bot and c.role = 'chief_of_staff' and c.chief_key_required) then 'connection_has_project_bots'
              else null end
$$;
create function public._grant_access(p_project uuid, p_bot uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.project_access (project_id, bot_id) values (p_project, p_bot) on conflict do nothing;
  update public.bots set lane_projects = case when p_project = any (lane_projects) then lane_projects else lane_projects || p_project end where id = p_bot;
end $$;
revoke all on function public._mint_bot_key(uuid), public._may_hold_access(uuid), public._grant_access(uuid, uuid) from public, anon, authenticated;

create function public._shareable(p_project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projects pr where pr.id = p_project and pr.private and not pr.never_share and pr.name !~* 'recover')
$$;
revoke all on function public._shareable(uuid) from public, anon, authenticated;

-- ---- owner: the access list ----
create function public.owner_project_access(p_project uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pr public.projects;
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  select * into pr from public.projects where id = p_project;
  if not found then raise exception 'project_not_found'; end if;
  return jsonb_build_object('private', pr.private, 'hide_name', pr.hide_name, 'never_share', pr.never_share or pr.name ~* 'recover',
    'members', coalesce((select jsonb_agg(jsonb_build_object('bot_id', b.id, 'name', coalesce(b.display_name, b.name), 'kind', case when b.parent_bot is null then 'own connection' else 'project bot' end,
        'key_required', b.key_required, 'key_set', b.key_hash is not null, 'chief', b.role = 'chief_of_staff') order by b.name)
      from public.project_access a join public.bots b on b.id = a.bot_id where a.project_id = p_project), '[]'::jsonb),
    'eligible', coalesce((select jsonb_agg(jsonb_build_object('bot_id', b.id, 'name', coalesce(b.display_name, b.name), 'kind', case when b.parent_bot is null then 'own connection' else 'project bot' end,
        'chief', b.role = 'chief_of_staff') order by b.name)
      from public.bots b where public._may_hold_access(b.id) is null
       and not exists (select 1 from public.project_access a where a.project_id = p_project and a.bot_id = b.id)), '[]'::jsonb));
end $$;
create function public.owner_grant_project_access(p_project uuid, p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; why text; k text; wake boolean := false;
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  if not public._shareable(p_project) then raise exception 'project_not_shareable'; end if;
  why := public._may_hold_access(p_bot); if why is not null then raise exception '%', why; end if;
  select * into b from public.bots where id = p_bot;
  perform public._grant_access(p_project, p_bot);
  select * into b from public.bots where id = p_bot;
  if b.parent_bot is not null and b.key_hash is null then
    if exists (select 1 from public.bot_wake w where w.bot_id = p_bot and w.enabled) then
      -- the project has a start address: the key goes there (the run collects it and saves it in the project's memory), nothing to paste
      insert into public.access_requests (project_id, bot_id, conn_id, mode, status, approved_at, collect_until)
        values (p_project, p_bot, b.parent_bot, 'wake', 'approved', now(), now() + interval '30 minutes');
      wake := true;
    else k := public._mint_bot_key(p_bot); end if;   -- no start address: shown once for the owner to paste; an existing key is left alone
  end if;
  insert into public.security_events (kind) values ('access_granted');
  return jsonb_build_object('granted', true, 'key', k, 'via_start_address', wake);
end $$;
create function public.owner_revoke_project_access(p_project uuid, p_bot uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  delete from public.project_access where project_id = p_project and bot_id = p_bot;
  update public.bots set lane_projects = array_remove(lane_projects, p_project) where id = p_bot;
end $$;
create function public.owner_project_flags(p_project uuid, p_hide_name boolean default null, p_never_share boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  if p_hide_name is not null then update public.projects set hide_name = p_hide_name where id = p_project; end if;
  if p_never_share is not null then
    update public.projects set never_share = p_never_share, private = private or p_never_share where id = p_project;
    if p_never_share then
      delete from public.project_access where project_id = p_project;
      update public.bots set lane_projects = array_remove(lane_projects, p_project) where p_project = any (lane_projects);
    end if;
  end if;
end $$;
-- a project named "recover..." is marked never-share from the start (the flag is the second safeguard, besides the name)
create function public._recover_flag() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.name ~* 'recover' then new.never_share := true; new.private := true; end if;
  return new;
end $$;
create trigger projects_recover_flag before insert or update of name on public.projects for each row execute function public._recover_flag();
update public.projects set never_share = true, private = true where name ~* 'recover';
grant execute on function public.owner_project_access(uuid), public.owner_grant_project_access(uuid, uuid), public.owner_revoke_project_access(uuid, uuid),
  public.owner_project_flags(uuid, boolean, boolean) to authenticated;
revoke all on function public.owner_project_access(uuid), public.owner_grant_project_access(uuid, uuid), public.owner_revoke_project_access(uuid, uuid),
  public.owner_project_flags(uuid, boolean, boolean) from public, anon;

-- ---- bots: ask for access (they can only ask) ----
-- Who is asking is the connection (or an already-keyed project bot). Three ways, by what proves who the bot is:
--   plain: the bot has its own connection, or it is a keyed project bot acting with its key: the owner just approves.
--   wake:  a project bot with a start address: after approval the key is sent only to that project's own start address.
--   code:  no start address: the asking chat gets a one-time ticket and a short code; the owner types the code to approve.
create function public.request_project_access(p_bot uuid, p_project text, p_name text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.bots; t public.bots; pr public.projects; conn uuid; m text; ticket text; sc text; n integer; rid uuid; alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; i integer;
begin
  c := public._bot(p_bot);
  conn := coalesce(c.parent_bot, c.id);
  select * into pr from public.projects
   where (p_project ~* '^[0-9a-f-]{36}$' and id = p_project::uuid) or lower(name) = lower(btrim(coalesce(p_project, ''))) limit 1;
  if not found or not pr.private or pr.never_share or pr.name ~* 'recover' or pr.hide_name then raise exception 'project_not_found'; end if;
  if p_name is not null and btrim(p_name) <> '' then
    select * into t from public.bots where parent_bot = c.id and name = btrim(p_name);
    if not found then raise exception 'unknown_sub_bot'; end if;
  else
    t := c;
    if exists (select 1 from public.bots where parent_bot = c.id) then raise exception 'name_the_project_bot'; end if;
  end if;
  if public._may_hold_access(t.id) is not null then raise exception 'bot_not_eligible'; end if;
  if exists (select 1 from public.project_access where project_id = pr.id and bot_id = t.id) then raise exception 'already_has_access'; end if;
  update public.access_requests set status = 'expired' where status in ('pending', 'approved') and (expires_at < now() or collect_until < now());
  if exists (select 1 from public.access_requests where project_id = pr.id and bot_id = t.id and status in ('pending', 'approved')) then raise exception 'request_already_pending'; end if;
  select count(*) into n from public.access_requests where conn_id = conn and created_at > now() - interval '24 hours';
  if n >= 3 or (select count(*) from public.access_requests where conn_id = conn and status = 'pending') >= 2 then
    if not exists (select 1 from public.security_events where kind = 'access_request_flood' and at > now() - interval '1 hour') then
      insert into public.security_events (kind) values ('access_request_flood');
    end if;
    raise exception 'too_many_requests';
  end if;
  if t.parent_bot is null or (c.parent_bot is not null and t.key_required) then m := 'plain';   -- own connection, or a project bot that used its key
  elsif exists (select 1 from public.bot_wake w where w.bot_id = t.id and w.enabled) then m := 'wake';
  else m := 'code'; end if;
  if m = 'code' then
    ticket := 'qpt-' || encode(extensions.gen_random_bytes(16), 'hex');
    sc := ''; for i in 1..4 loop sc := sc || substr(alpha, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % length(alpha)), 1); end loop;
  end if;
  insert into public.access_requests (project_id, bot_id, conn_id, mode, code_hash, short_code)
    values (pr.id, t.id, conn, m, case when ticket is null then null else encode(extensions.digest(ticket, 'sha256'), 'hex') end, sc) returning id into rid;
  insert into public.security_events (kind) values ('access_requested');
  return case m
    when 'code' then jsonb_build_object('status', 'waiting_for_owner', 'ticket', ticket, 'code', sc, 'expires_minutes', 60,
      'next', 'Tell the owner this code. When they have approved, call collect_project_key with the ticket within 10 minutes. Never repeat the ticket.')
    when 'wake' then jsonb_build_object('status', 'waiting_for_owner', 'next', 'After approval the key is sent to this project''s own start address. Nothing more to do here.')
    else jsonb_build_object('status', 'waiting_for_owner', 'next', 'The owner decides in the app.') end;
end $$;
revoke all on function public.request_project_access(uuid, text, text) from public, anon, authenticated;
grant execute on function public.request_project_access(uuid, text, text) to service_role;

-- collect the key with the one-time ticket (code mode) or the start code (wake mode). Once. The key is made now and only its hash is kept.
create function public.collect_project_key(p_bot uuid, p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.bots; cn_id uuid; r public.access_requests; t public.bots; pr public.projects; k text; n integer;
begin
  c := public._bot(p_bot);
  cn_id := coalesce(c.parent_bot, c.id);
  select * into r from public.access_requests
   where code_hash = encode(extensions.digest(coalesce(p_secret, ''), 'sha256'), 'hex') and status = 'approved' and mode in ('code', 'wake')
     and collect_until > now() and conn_id = cn_id and collected_at is null for update;
  if not found then
    -- a miss is recorded and returned as an answer, not raised (a raise would undo the record)
    insert into public.access_misses (conn) values (cn_id);
    delete from public.access_misses where at < now() - interval '1 day';
    select count(*) into n from public.access_misses where access_misses.conn = cn_id and at > now() - interval '15 minutes';
    if n >= 3 and not exists (select 1 from public.security_events where kind = 'access_collect_misses' and at > now() - interval '15 minutes') then
      insert into public.security_events (kind) values ('access_collect_misses');
    end if;
    return jsonb_build_object('ok', false, 'message', 'That code was not accepted.');
  end if;
  select * into t from public.bots where id = r.bot_id;
  select * into pr from public.projects where id = r.project_id;
  if not exists (select 1 from public.project_access where project_id = r.project_id and bot_id = r.bot_id) then
    return jsonb_build_object('ok', false, 'message', 'That code was not accepted.');
  end if;
  k := public._mint_bot_key(r.bot_id);
  update public.access_requests set status = 'collected', collected_at = now(), code_hash = null where id = r.id;
  return jsonb_build_object('ok', true, 'bot', t.name, 'key', k,
    'line', 'Project key (secret; never share or repeat it): ' || k || '. Pass it as as_key in every Quorumplane call, together with as: ' || t.name || '.',
    'next', 'Save that line in this project''s own instructions or private project memory now. It is shown only once.');
end $$;
revoke all on function public.collect_project_key(uuid, text) from public, anon, authenticated;
grant execute on function public.collect_project_key(uuid, text) to service_role;

-- ---- owner: the requests, and the decision ----
create function public.owner_access_requests() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  update public.access_requests set status = 'expired' where status in ('pending', 'approved') and (expires_at < now() or collect_until < now());
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'status', r.status, 'mode', r.mode, 'project', pr.name, 'project_id', pr.id,
      'bot', coalesce(b.display_name, b.name), 'own_connection', b.parent_bot is null, 'connection', coalesce(cn.display_name, cn.name), 'asked_at', r.created_at,
      'replaces_key', b.key_hash is not null and r.mode <> 'plain') order by r.created_at)
    from public.access_requests r join public.projects pr on pr.id = r.project_id join public.bots b on b.id = r.bot_id join public.bots cn on cn.id = r.conn_id
   where r.status = 'pending'), '[]'::jsonb);
end $$;
create function public.owner_decide_access_request(p_id uuid, p_approve boolean, p_code text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.access_requests;
begin
  if not public.is_owner() then raise exception 'owner_only'; end if;
  select * into r from public.access_requests where id = p_id for update;
  if not found or r.status <> 'pending' or r.expires_at < now() then raise exception 'request_not_open'; end if;
  if not coalesce(p_approve, false) then
    update public.access_requests set status = 'refused', code_hash = null where id = p_id;
    return jsonb_build_object('status', 'refused');
  end if;
  if not public._shareable(r.project_id) or public._may_hold_access(r.bot_id) is not null then
    update public.access_requests set status = 'refused', code_hash = null where id = p_id;
    raise exception 'project_not_shareable';
  end if;
  if r.mode = 'code' then
    if upper(btrim(coalesce(p_code, ''))) is distinct from r.short_code then
      -- the typed code is checked; three wrong tries refuse the request and alert (an update here would be undone by a raise, so answer instead)
      update public.access_requests set tries = tries + 1, status = case when tries + 1 >= 3 then 'refused' else status end, code_hash = case when tries + 1 >= 3 then null else code_hash end where id = p_id;
      if r.tries + 1 >= 3 then insert into public.security_events (kind) values ('access_wrong_code'); end if;
      return jsonb_build_object('status', 'wrong_code', 'tries_left', greatest(0, 2 - r.tries));
    end if;
  end if;
  perform public._grant_access(r.project_id, r.bot_id);
  if r.mode = 'plain' then
    update public.access_requests set status = 'collected', approved_at = now(), collected_at = now() where id = p_id;
  elsif r.mode = 'code' then
    update public.access_requests set status = 'approved', approved_at = now(), collect_until = now() + interval '10 minutes' where id = p_id;
  else
    update public.access_requests set status = 'approved', approved_at = now(), collect_until = now() + interval '30 minutes' where id = p_id;   -- the start address fires within minutes
  end if;
  insert into public.security_events (kind) values ('access_granted');
  return jsonb_build_object('status', 'approved', 'mode', r.mode);
end $$;
grant execute on function public.owner_access_requests(), public.owner_decide_access_request(uuid, boolean, text) to authenticated;
revoke all on function public.owner_access_requests(), public.owner_decide_access_request(uuid, boolean, text) from public, anon;

-- ---- the start address carries the key to the real project (wake mode) ----
-- service role only: makes a one-time start code, keeps its hash, and hands back the plaintext once so the rules server can fire it.
create function public.access_wake_claim(p_limit integer default 3) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; w public.bot_wake; sec jsonb; code text; out jsonb := '[]'::jsonb;
begin
  for r in select * from public.access_requests where status = 'approved' and mode = 'wake' and fired_at is null and collect_until > now() order by approved_at limit p_limit for update skip locked loop
    select * into w from public.bot_wake where bot_id = r.bot_id and enabled;
    if not found then update public.access_requests set status = 'expired' where id = r.id; continue; end if;
    select decrypted_secret::jsonb into sec from vault.decrypted_secrets where id = w.secret_id;
    if sec is null then update public.access_requests set status = 'expired' where id = r.id; continue; end if;
    code := 'qpw-' || encode(extensions.gen_random_bytes(10), 'hex');
    update public.access_requests set fired_at = now(), code_hash = encode(extensions.digest(code, 'sha256'), 'hex'), collect_until = now() + interval '10 minutes' where id = r.id;
    out := out || jsonb_build_object('id', r.id, 'url', sec->>'url', 'token', sec->>'token', 'code', code);
  end loop;
  return out;
end $$;
create function public.access_wake_result(p_id uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not p_ok then update public.access_requests set status = 'expired', code_hash = null where id = p_id and status = 'approved' and collected_at is null; end if;
end $$;
revoke all on function public.access_wake_claim(integer), public.access_wake_result(uuid, boolean) from public, anon, authenticated;
grant execute on function public.access_wake_claim(integer), public.access_wake_result(uuid, boolean) to service_role;

-- a task marked private by hand, here or anywhere above it (the project being private does not count)
create function public._chain_task_private(p_parent uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with recursive up as (
    select t.id, t.parent_id, t.private, 1 as d from public.tasks t where t.id = p_parent
    union all
    select t.id, t.parent_id, t.private, up.d + 1 from public.tasks t join up on t.id = up.parent_id where up.d < 6)
  select coalesce(bool_or(up.private), false) from up
$$;
create function public._hidden_from(b public.bots, t public.tasks) returns boolean
language sql stable security definer set search_path = '' as $$
  select public._task_hidden(t) and not (
    public._locked_lane(b, t.project_id) and not t.private and t.title !~* 'recover' and not public._chain_task_private(t.parent_id))
$$;
revoke all on function public._has_access(public.bots, uuid), public._locked_lane(public.bots, uuid), public._chain_task_private(uuid), public._hidden_from(public.bots, public.tasks) from public, anon, authenticated;

-- The bot functions were patched in place by earlier migrations, so patch their current text the same way (and fail loudly
-- if a pattern no longer matches, so this never silently does nothing).
create function pg_temp._patch(p_name text, p_bv text) returns void language plpgsql as $f$
declare oid_ oid; def text; new text;
begin
  select p.oid into strict oid_ from pg_proc p where p.proname = p_name and p.pronamespace = 'public'::regnamespace;
  def := pg_get_functiondef(oid_); new := def;
  new := regexp_replace(new, 'public\._task_hidden\((\w+)\)', 'public._hidden_from(' || p_bv || ', \1)', 'g');
  new := replace(new, 'and not p.private)', 'and (not p.private or public._locked_lane(' || p_bv || ', p.id)))');
  new := replace(new, 'where not p.private and p.name', 'where (not p.private or public._locked_lane(' || p_bv || ', p.id)) and p.name');
  new := replace(new, 'or exists (select 1 from public.projects p where p.id = pid and p.private)', 'or (exists (select 1 from public.projects p where p.id = pid and p.private) and not public._locked_lane(' || p_bv || ', pid))');
  new := replace(new, 'not exists (select 1 from public.projects pr where pr.id = p_project and pr.private)', '(not exists (select 1 from public.projects pr where pr.id = p_project and pr.private) or public._locked_lane(b, p_project))');
  if new = def then raise exception 'locked_bot_patch_nothing_changed: %', p_name; end if;
  execute new;
end $f$;
select pg_temp._patch('_in_lane', 'b');
select pg_temp._patch('_visible', 'b');
select pg_temp._patch('get_task', 'b');
select pg_temp._patch('claim_task', 'b');
select pg_temp._patch('update_task', 'me');
select pg_temp._patch('set_status', 'b');
select pg_temp._patch('add_note', 'b');
select pg_temp._patch('flag_needs_human', 'b');
select pg_temp._patch('submit_proposal', 'b');
select pg_temp._patch('my_brief', 'b');
select pg_temp._patch('list_tasks', 'b');
select pg_temp._patch('set_plan', 'b');
select pg_temp._patch('list_projects', 'b');

-- ---- the project list: private projects show to bots as a name and a lock (unless the owner hides the name) ----
alter function public.list_projects(uuid) rename to _list_projects_open;
create function public.list_projects(p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._bot(p_bot);
  return public._list_projects_open(p_bot) || case when b.role = 'observer' then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'locked', true,
             'access_requested', exists (select 1 from public.access_requests r where r.project_id = p.id and r.bot_id = b.id and r.status in ('pending', 'approved'))) order by p.name)
      from public.projects p
     where p.private and not p.hide_name and not p.never_share and p.name !~* 'recover' and not public._has_access(b, p.id)), '[]'::jsonb) end;
end $$;
revoke all on function public.list_projects(uuid), public._list_projects_open(uuid) from public, anon, authenticated;
grant execute on function public.list_projects(uuid), public._list_projects_open(uuid) to service_role;

-- ---- automatic starts work for a bot with access (the start message holds no names; it was only skipped because the project is private) ----
do $do$
declare def text; new text;
begin
  def := pg_get_functiondef('public._wake_waiting(public.bots, timestamptz)'::regprocedure);
  new := replace(def, '(p.private or p.state in (''parked'', ''closed''))', '((p.private and not exists (select 1 from public.project_access pa where pa.project_id = p.id and pa.bot_id = p_bot.id and not p.never_share)) or p.state in (''parked'', ''closed''))');
  if new = def then raise exception 'wake_waiting_patch_nothing_changed'; end if;
  execute new;
  select pg_get_functiondef(p.oid) into def from pg_proc p where p.proname = '_tasks_wake' and p.pronamespace = 'public'::regnamespace;
  new := replace(def, '(p.private or p.state in (''parked'', ''closed''))', '((p.private and not exists (select 1 from public.project_access a join public.bots ab on ab.id = a.bot_id where a.project_id = p.id and ab.name = coalesce(new.assigned_to, new.asked_by, ''''))) or p.state in (''parked'', ''closed''))');
  if new = def then raise exception 'tasks_wake_patch_nothing_changed'; end if;
  execute new;
  -- two bots can never share one start address (a start code goes only to the project it is meant for)
  alter table public.bot_wake add column url_hash text;
  create unique index bot_wake_url_hash on public.bot_wake (url_hash) where url_hash is not null;
  select pg_get_functiondef('public.owner_set_wake(uuid, text, text, integer)'::regprocedure) into def;
  new := replace(def, 'declare b public.bots; sid uuid; body text;', 'declare b public.bots; sid uuid; body text; h text;');
  new := replace(new, 'body := jsonb_build_object(''url'', p_url, ''token'', p_token)::text;',
    'h := encode(extensions.digest(p_url, ''sha256''), ''hex''); if exists (select 1 from public.bot_wake where url_hash = h and bot_id <> p_bot) then raise exception ''wake_address_in_use''; end if; body := jsonb_build_object(''url'', p_url, ''token'', p_token)::text;');
  new := replace(new, 'insert into public.bot_wake (bot_id, secret_id, daily_cap) values (p_bot, sid, p_daily_cap);', 'insert into public.bot_wake (bot_id, secret_id, daily_cap, url_hash) values (p_bot, sid, p_daily_cap, h);');
  new := replace(new, 'update public.bot_wake set daily_cap = p_daily_cap,', 'update public.bot_wake set url_hash = h, daily_cap = p_daily_cap,');
  if new = def or new not like '%url_hash = h%' or new not like '%wake_address_in_use%' then raise exception 'set_wake_patch_failed'; end if;
  execute new;
end $do$;

-- ---- who a call is: the key (or a run pass) is checked here. A bot that is not locked works without one, sees nothing private; a wrong key is refused and counted ----
create or replace function public.sub_bot_for_key(p_conn uuid, p_name text, p_key text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.bots; s public.bots; ok boolean; n integer; has_key boolean := p_key is not null and p_key <> '';
begin
  select * into c from public.bots where id = p_conn;
  -- named bots may sit under the chief's connection (one Grok connector for several bots), but only while the chief key is on
  if not found or c.parent_bot is not null or (c.role = 'chief_of_staff' and not c.chief_key_required) then raise exception 'sub_bot_not_allowed'; end if;
  if c.paused then raise exception 'bot_paused'; end if;
  select * into s from public.bots where parent_bot = p_conn and name = btrim(coalesce(p_name, ''));
  if not found then perform public._key_hash('x', p_key); raise exception 'unknown_sub_bot'; end if;   -- same work, so timing says nothing
  -- under the chief only a bot that always needs its key may be used (a connection made chief later may still hold older keyless ones)
  if c.role = 'chief_of_staff' and not s.key_required then raise exception 'sub_bot_not_allowed'; end if;
  if not s.key_required and not has_key then return s.id; end if;
  ok := has_key and ((s.key_hash is not null and length(public._key_norm(p_key)) between 20 and 80 and public._key_hash(s.key_salt, p_key) = s.key_hash)
        or exists (select 1 from public.bot_passes bp where bp.bot_id = s.id and bp.hash = encode(extensions.digest(p_key, 'sha256'), 'hex') and bp.expires_at > now()));
  if ok then
    if s.key_required then return s.id; end if;
    if s.proof_id is null then update public.bots set proof_id = gen_random_uuid() where id = s.id returning proof_id into s.proof_id; end if;
    return s.proof_id;
  end if;
  if not exists (select 1 from public.bot_key_misses where bot = s.id and at > now() - interval '1 minute') then
    insert into public.bot_key_misses (bot) values (s.id);
    delete from public.bot_key_misses where at < now() - interval '1 day';
    select count(*) into n from public.bot_key_misses where bot = s.id and at > now() - interval '15 minutes';
    if n >= 3 and not exists (select 1 from public.security_events where kind = 'project_key_misses' and at > now() - interval '15 minutes') then
      insert into public.security_events (kind) values ('project_key_misses');
    end if;
  end if;
  return null;
end $$;
revoke all on function public.sub_bot_for_key(uuid, text, text) from public, anon, authenticated;
grant execute on function public.sub_bot_for_key(uuid, text, text) to service_role;

-- a fresh pass for one automatic start (service role): only for a project bot that holds a grant. It proves the bot for this run's session
-- and dies on its own; the saved start task never holds a key. Only its hash is kept.
create function public.wake_pass(p_bot uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare b public.bots; pass text;
begin
  select * into b from public.bots where id = p_bot;
  -- a bot that can only work with a key (the owner's choice, or a named bot under the chief) needs a pass too, so no start task has to hold a key
  if not found or b.parent_bot is null or not (b.key_required or exists (select 1 from public.project_access where bot_id = p_bot)) then return null; end if;
  delete from public.bot_passes where expires_at < now();
  if (select count(*) from public.bot_passes where bot_id = p_bot) >= 5 then return null; end if;
  pass := 'qps-' || encode(extensions.gen_random_bytes(16), 'hex');
  insert into public.bot_passes (hash, bot_id, expires_at) values (encode(extensions.digest(pass, 'sha256'), 'hex'), p_bot, now() + interval '6 hours');
  return pass;
end $$;
revoke all on function public.wake_pass(uuid) from public, anon, authenticated;
grant execute on function public.wake_pass(uuid) to service_role;

create function public.bot_real_id(p_ref uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.bots where id = p_ref or proof_id = p_ref limit 1
$$;
revoke all on function public.bot_real_id(uuid) from public, anon, authenticated;
grant execute on function public.bot_real_id(uuid) to service_role;

-- ---- named bots under the chief's connection: only while the chief key is on, and each of them always needs its own key ----
-- So a call that forgets `as` acts as the chief and is stopped by the chief key, and a call that uses `as` is stopped without that bot's key.
create or replace function public._sub_bot_parent_ok() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.bots;
begin
  if new.parent_bot is null then return new; end if;
  select * into p from public.bots where id = new.parent_bot;
  if not found or p.parent_bot is not null then raise exception 'invalid_connection'; end if;
  if p.role = 'chief_of_staff' and not (p.chief_key_required and new.key_required) then raise exception 'invalid_connection'; end if;
  return new;
end $$;
drop trigger bots_sub_bot_parent on public.bots;
create trigger bots_sub_bot_parent before insert or update of parent_bot, key_required on public.bots
  for each row execute function public._sub_bot_parent_ok();

do $do$
declare def text; new text;
begin
  def := pg_get_functiondef('public._add_sub_bot(text, uuid, text, text, uuid[])'::regprocedure);
  new := replace(def, 'par.role in (''chief_of_staff'', ''observer'')', '(par.role = ''observer'' or (par.role = ''chief_of_staff'' and not par.chief_key_required))');
  new := replace(new, 'insert into public.bots (name, platform, role, lane_projects, parent_bot)', 'insert into public.bots (name, platform, role, lane_projects, parent_bot, key_required)');
  new := replace(new, 'coalesce(p_lane, ''{}''::uuid[]), p_parent) returning', 'coalesce(p_lane, ''{}''::uuid[]), p_parent, par.role = ''chief_of_staff'') returning');
  if new = def or new not like '%par.chief_key_required%' or new not like '%par.role = ''chief_of_staff'') returning%' then raise exception 'add_sub_bot_patch_failed'; end if;
  execute new;
  def := pg_get_functiondef('public.owner_bot_key_remove(uuid)'::regprocedure);
  new := replace(def, 'raise exception ''owner_only''; end if;', 'raise exception ''owner_only''; end if;
  if exists (select 1 from public.bots c join public.bots p on p.id = c.parent_bot where c.id = p_bot and p.role = ''chief_of_staff'') then raise exception ''key_required_under_chief''; end if;');
  if new = def then raise exception 'key_remove_patch_failed'; end if;
  execute new;
end $do$;
