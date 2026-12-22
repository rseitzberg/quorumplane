-- Clearer bots: say what a connection called itself, when it connected, and let Robert remove a bot that never did anything.
-- A bot row is created on the first signed-in request of a connection (even if no tool is called), so a
-- repeated sign-in leaves an extra row. Nothing is guessed silently: the platform taken from the connection's
-- registered name is marked "self-reported", and Robert's own edits mark it "owner".

alter table public.bots add column connection_name text check (connection_name is null or length(connection_name) <= 80);
alter table public.bots add column platform_source text check (platform_source in ('self_reported', 'owner'));
grant select (connection_name, platform_source) on public.bots to authenticated;

create function public._guess_platform(p_name text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_name ~* 'claude|anthropic' then 'claude'
    when p_name ~* 'chatgpt|openai|gpt' then 'chatgpt'
    when p_name ~* 'grok|xai' then 'grok'
    when p_name ~* 'gemini|google' then 'gemini'
    when p_name ~* 'muse|meta' then 'muse'
    when p_name ~* 'duet' then 'duet'
  end
$$;

create or replace function public.bot_for_oauth(p_client text, p_user uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare b public.bots; cname text; n text; plat text;
begin
  if p_client is null or p_user is null then raise exception 'unknown_bot'; end if;
  if not exists (select 1 from public.owners where user_id = p_user) then raise exception 'unknown_bot'; end if;
  select * into b from public.bots where oauth_client_id = p_client;
  if found then return b.id; end if;
  select left(btrim(c.client_name), 80) into cname from auth.oauth_clients c where c.id::text = p_client;
  cname := nullif(cname, '');
  plat := public._guess_platform(cname);
  n := left(coalesce(regexp_replace(cname, '[^A-Za-z0-9 ._-]', '', 'g'), nullif(btrim(p_name), ''), 'bot'), 30) || ' ' || left(p_client, 6);
  insert into public.bots (name, platform, oauth_client_id, connection_name, platform_source)
  values (n, coalesce(plat, 'unknown'), p_client, cname, case when plat is not null then 'self_reported' end) returning * into b;
  perform public._log(b, 'bot_enrolled', null, jsonb_build_object('via', 'oauth'));
  return b.id;
end $$;

-- Robert's own platform edit overrides the self-reported one.
create function public._bot_platform_source() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.platform is distinct from old.platform then new.platform_source := 'owner'; end if;
  return new;
end $$;
create trigger bots_platform_source before update of platform on public.bots
  for each row execute function public._bot_platform_source();

-- Fill the new columns for bots that already exist.
update public.bots b set connection_name = left(nullif(btrim(c.client_name), ''), 80)
  from auth.oauth_clients c where c.id::text = b.oauth_client_id and b.connection_name is null;
update public.bots set platform = public._guess_platform(connection_name), platform_source = 'self_reported'
 where platform = 'unknown' and public._guess_platform(connection_name) is not null;

-- Remove a bot that has no history: never held, filed, proposed or noted anything. Not the chief of staff, not a
-- bot with project bots under it. If the connection is still in use it simply enrolls again on its next request.
create function public.owner_remove_bot(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into b from public.bots where id = p_id;
  if not found then raise exception 'unknown_bot'; end if;
  if b.role = 'chief_of_staff' or exists (select 1 from public.bots c where c.parent_bot = b.id)
     or exists (select 1 from public.events e where e.actor = b.name and e.kind <> 'bot_enrolled')
     or exists (select 1 from public.tasks t where t.claimed_by = b.name)
     or exists (select 1 from public.entries e where e.bot = b.name)
     or exists (select 1 from public.proposals p where p.bot = b.name)
     or exists (select 1 from public.memory_notes m where m.bot_id = b.id or m.updated_by = b.name)
     or exists (select 1 from public.capability_reports r where r.bot_id = b.id) then
    raise exception 'bot_has_history';
  end if;
  delete from public.bots where id = b.id;
  insert into public.events (actor, kind, payload) values ('owner', 'bot_removed', jsonb_build_object('name', b.name));
  return jsonb_build_object('removed', b.name);
end $$;
revoke all on function public.owner_remove_bot(uuid), public._guess_platform(text), public._bot_platform_source() from public, anon;
grant execute on function public.owner_remove_bot(uuid) to authenticated;
