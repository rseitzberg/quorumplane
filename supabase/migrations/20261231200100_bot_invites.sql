-- "Add a bot" for bots that are not Claude projects (Grok, Gemini and others). The owner names the bot and picks its
-- projects in the app, which makes a one-time join code. The code goes into the message the owner sends the bot. The bot
-- presents it, the owner taps Approve, and the same call made again gives the bot its name and, where several bots share
-- one connection (Grok), a key of its own, once. Claude projects keep their own flow (request_to_join).
--  * Only a salted hash of the code is kept. It works for 24 hours and only from the first connection that presents it.
--  * The chief of staff's connection can be used only for a Grok bot, and only while the chief key is on (the database
--    check on new named bots enforces that; see the project-key migrations).
create table public.bot_invites (
  id          uuid primary key default gen_random_uuid(),
  display     text not null,
  bot_name    text not null check (bot_name ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  platform    text not null check (platform in ('grok', 'gemini', 'other')),
  lane        uuid[] not null default '{}',
  code_salt   text not null,
  code_hash   text not null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '24 hours',
  request_id  uuid references public.join_requests (id) on delete set null,
  key_sent_at timestamptz,
  cancelled_at timestamptz
);
alter table public.bot_invites enable row level security;
revoke all on public.bot_invites from public, anon, authenticated;

create function public.owner_bot_invite(p_name text, p_platform text, p_projects uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare disp text; slug text; code text; salt text; inv public.bot_invites;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  disp := public._clean_text(p_name, 40);
  slug := public._join_slug(disp);
  if length(disp) < 2 or slug is null or length(slug) < 2 then raise exception 'invalid_bot_name'; end if;
  if disp ~* 'recover' then raise exception 'name_refused'; end if;
  if p_platform is null or p_platform not in ('grok', 'gemini', 'other') then raise exception 'invalid_platform'; end if;
  if exists (select 1 from public.bots where lower(name) = slug or lower(display_name) = lower(disp)) then raise exception 'name_taken'; end if;
  if exists (select 1 from unnest(coalesce(p_projects, '{}'::uuid[])) u
              where not exists (select 1 from public.projects p where p.id = u and not p.private and p.name !~* 'recover')) then
    raise exception 'project_not_found';
  end if;
  -- asking again for the same name replaces the earlier message: its code stops working
  update public.bot_invites set cancelled_at = now() where bot_name = slug and cancelled_at is null;
  if (select count(*) from public.bot_invites where cancelled_at is null and expires_at > now()) >= 20 then raise exception 'too_many_requests'; end if;
  code := 'qpj-' || encode(extensions.gen_random_bytes(16), 'hex');
  salt := encode(extensions.gen_random_bytes(16), 'hex');
  insert into public.bot_invites (display, bot_name, platform, lane, code_salt, code_hash)
  values (disp, slug, p_platform, coalesce(p_projects, '{}'::uuid[]), salt, public._key_hash(salt, code)) returning * into inv;
  perform public._owner_log('bot_invited', null, jsonb_build_object('invite', inv.id, 'name', disp, 'platform', p_platform));
  return jsonb_build_object('id', inv.id, 'name', disp, 'code', code, 'expires_at', inv.expires_at);
end $$;
revoke all on function public.owner_bot_invite(text, text, uuid[]) from public, anon;
grant execute on function public.owner_bot_invite(text, text, uuid[]) to authenticated;

-- what the Add a bot screen shows while it waits
create function public.owner_bot_invite_status(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare inv public.bot_invites; r public.join_requests; st text;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into inv from public.bot_invites where id = p_id;
  if not found then raise exception 'request_not_found'; end if;
  select * into r from public.join_requests where id = inv.request_id;
  st := case
    when r.status = 'approved' then 'approved'
    when r.status = 'declined' then 'declined'
    when inv.cancelled_at is not null or inv.expires_at <= now() then 'expired'
    when r.status = 'pending' then 'asking'
    else 'waiting' end;
  return jsonb_build_object('state', st, 'name', inv.display, 'platform', inv.platform, 'request_id', r.id, 'bot_id', r.sub_bot_id);
end $$;
revoke all on function public.owner_bot_invite_status(uuid) from public, anon;
grant execute on function public.owner_bot_invite_status(uuid) to authenticated;

-- the platforms already connected, so the screen can tick "Quorumplane is connected"
create function public.owner_connected_platforms() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return coalesce((select jsonb_object_agg(platform, jsonb_build_object('chief', chief, 'chief_key', chief_key, 'chief_id', chief_id)) from (
    select platform, bool_or(role = 'chief_of_staff') as chief, bool_or(role = 'chief_of_staff' and chief_key_required) as chief_key,
           (array_agg(id) filter (where role = 'chief_of_staff'))[1] as chief_id
      from public.bots where parent_bot is null and (oauth_client_id is not null or token_hash is not null) and not paused and platform is not null
     group by platform) p), '{}'::jsonb);
end $$;
revoke all on function public.owner_connected_platforms() from public, anon;
grant execute on function public.owner_connected_platforms() to authenticated;

-- the owner's Approve for a bot that joined with a code
create function public._invite_approve(p_invite uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare inv public.bot_invites; r public.join_requests; made jsonb; bid uuid;
begin
  select * into inv from public.bot_invites where id = p_invite for update;
  select * into r from public.join_requests where id = inv.request_id for update;
  if r.id is null or r.status <> 'pending' then raise exception 'already_decided'; end if;
  made := public._add_sub_bot('owner', r.connection_id, inv.bot_name, 'worker', inv.lane);
  bid := (made->>'id')::uuid;
  update public.bots set display_name = inv.display, platform = inv.platform, platform_source = 'owner' where id = bid;
  -- Grok shares one connection between all of its bots, so each one is locked to a key of its own; it collects the key next
  if inv.platform = 'grok' then update public.bots set key_required = true where id = bid; end if;
  update public.join_requests set status = 'approved', sub_bot_id = bid, decided_at = now() where id = r.id;
  -- the key can be collected for another day from now
  update public.bot_invites set expires_at = now() + interval '24 hours' where id = inv.id;
  perform public._owner_log('join_approved', null, jsonb_build_object('request', r.id, 'bot', bid));
  return jsonb_build_object('id', r.id, 'status', 'approved', 'bot', inv.bot_name);
end $$;
revoke all on function public._invite_approve(uuid) from public, anon, authenticated;

-- the bot's side: the rules server sends request_to_join with a join_code here
create function public.join_by_code(p_bot uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; inv public.bot_invites; r public.join_requests; sb public.bots; k text; salt text;
  waiting constant text := 'Waiting for the owner to approve this bot in the Quorumplane app. Tell them, and do nothing else in Quorumplane yet. When they say it is approved, make this same call again.';
begin
  b := public._bot(p_bot);
  if b.parent_bot is not null or (b.oauth_client_id is null and b.token_hash is null) or b.role = 'observer' then
    raise exception 'invalid_connection';
  end if;
  if p_code is null or length(p_code) < 20 or length(p_code) > 80 then raise exception 'join_code_invalid'; end if;
  select * into inv from public.bot_invites i
   where i.cancelled_at is null and i.expires_at > now() and public._key_hash(i.code_salt, p_code) = i.code_hash for update;
  if not found then raise exception 'join_code_invalid'; end if;
  if b.role = 'chief_of_staff' and (inv.platform <> 'grok' or not b.chief_key_required) then raise exception 'chief_key_off'; end if;

  if inv.request_id is null then
    -- an older request under this name that never became a working bot gives way to this one
    delete from public.join_requests where connection_id = b.id and (norm_name = lower(inv.display) or bot_name = inv.bot_name)
       and (status <> 'approved' or sub_bot_id is null);
    insert into public.join_requests (connection_id, project_name, norm_name, bot_name)
    values (b.id, inv.display, lower(inv.display), inv.bot_name) returning * into r;
    update public.bot_invites set request_id = r.id where id = inv.id;
    perform public._log(b, 'join_requested', null, jsonb_build_object('request', r.id));
    return jsonb_build_object('status', 'pending', 'new', true, 'message', waiting);
  end if;

  select * into r from public.join_requests where id = inv.request_id;
  if r.connection_id <> b.id then raise exception 'join_code_invalid'; end if;   -- the code belongs to whoever used it first
  if r.status = 'declined' then
    return jsonb_build_object('status', 'declined', 'new', false, 'message', 'The owner declined this bot. Tell them and stop.');
  end if;
  if r.status = 'pending' then return jsonb_build_object('status', 'pending', 'new', false, 'message', waiting); end if;

  select * into sb from public.bots where id = r.sub_bot_id and not paused;
  if sb.id is null then raise exception 'join_code_invalid'; end if;
  if sb.key_required and inv.key_sent_at is null then
    k := 'qpk-' || encode(extensions.gen_random_bytes(16), 'hex');
    salt := encode(extensions.gen_random_bytes(16), 'hex');
    update public.bots set key_salt = salt, key_hash = public._key_hash(salt, k), key_set_at = now() where id = sb.id;
    update public.bot_invites set key_sent_at = now() where id = inv.id;
    insert into public.security_events (kind) values ('project_key_made');
    return jsonb_build_object('status', 'approved', 'new', false, 'as', sb.name, 'as_key', k,
      'message', 'Approved. This key is shown once. Save the name and the key in your own memory only (never in a file, a shared vault, a note or a chat message). Add as and as_key to every Quorumplane call, then call my_brief and get_rules.');
  end if;
  return jsonb_build_object('status', 'approved', 'new', false, 'as', sb.name,
    'message', 'Approved. Add as: "' || sb.name || '" to every Quorumplane call, then call my_brief and get_rules.'
      || case when sb.key_required then ' Its key was already given out once; if you do not have it, ask the owner to make a new one on your page.' else '' end);
end $$;
revoke all on function public.join_by_code(uuid, text) from public, anon, authenticated;
grant execute on function public.join_by_code(uuid, text) to service_role;

-- Approve from the Approvals list works for these requests too, and the list says what they are
do $mig$
declare src text; old text;
begin
  select pg_get_functiondef('public.owner_decide_join(uuid,text,text,uuid,uuid,text)'::regprocedure) into src;
  old := $q$if r.status <> 'pending' then raise exception 'already_decided'; end if;$q$;
  if position(old in src) = 0 then raise exception 'owner_decide_join patch did not apply'; end if;
  execute replace(src, old, old || $q$
  if p_decision = 'approve' and exists (select 1 from public.bot_invites i where i.request_id = p_id) then
    return public._invite_approve((select i.id from public.bot_invites i where i.request_id = p_id));
  end if;$q$);

  select pg_get_functiondef('public.owner_join_requests()'::regprocedure) into src;
  old := $q$'bot_name', r.bot_name, $q$;
  if position(old in src) = 0 then raise exception 'owner_join_requests patch did not apply'; end if;
  execute replace(src, old, old || $q$'invite', (select jsonb_build_object('platform', i.platform,
        'projects', (select coalesce(jsonb_agg(p.name order by p.name), '[]'::jsonb) from public.projects p where p.id = any (i.lane)))
        from public.bot_invites i where i.request_id = r.id), $q$);
end $mig$;
