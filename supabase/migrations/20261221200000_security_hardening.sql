-- Security pass, Dec 22.
-- 1. No more "first signed-in user becomes the owner". An owner exists only if it was put there on
--    purpose (the personal sign-in workflow, or the SQL editor). Before this, anyone who could sign up
--    and finish an OAuth sign-in while the owners table was empty would have become the owner.
-- 2. Logged-out read access can only be switched on in a project marked as the demo. A mistaken run of
--    the demo setup against a private project now fails instead of exposing data.

create or replace function public.bot_for_oauth(p_client text, p_user uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare b public.bots; n text;
begin
  if p_client is null or p_user is null then raise exception 'unknown_bot'; end if;
  if not exists (select 1 from public.owners where user_id = p_user) then raise exception 'unknown_bot'; end if;
  select * into b from public.bots where oauth_client_id = p_client;
  if found then return b.id; end if;
  n := left(coalesce(nullif(btrim(p_name), ''), 'bot'), 40) || ' ' || left(p_client, 6);
  insert into public.bots (name, platform, oauth_client_id)
  values (n, 'unknown', p_client) returning * into b;
  perform public._log(b, 'bot_enrolled', null, jsonb_build_object('via', 'oauth'));
  return b.id;
end $$;

create function public._guard_public_read() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.key = 'public_read' and new.value = 'true'
     and not exists (select 1 from public.deployment_settings where key = 'environment' and value = 'demo') then
    raise exception 'public_read_only_on_demo';
  end if;
  return new;
end $$;
revoke all on function public._guard_public_read() from public, anon, authenticated;
create trigger deployment_settings_guard before insert or update on public.deployment_settings
  for each row execute function public._guard_public_read();

-- the existing demo project already has public read on: mark it as the demo only if it does
insert into public.deployment_settings (key, value)
  select 'environment', 'demo' where exists (select 1 from public.deployment_settings where key = 'public_read' and value = 'true')
on conflict (key) do nothing;

-- 3. Shared memory notes: size limits (a bot could store unlimited text) and nothing about recovery.
create or replace function public.read_memory(p_bot uuid, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; m public.memory_notes;
begin
  b := public._bot(p_bot);
  if p_key is null or length(p_key) > 100 or p_key ~* 'recover' then raise exception 'memory_key_refused'; end if;
  select * into m from public.memory_notes where key = p_key;
  if not found then return jsonb_build_object('key', p_key, 'version', 0, 'content', ''); end if;
  return jsonb_build_object('key', m.key, 'version', m.version, 'content', m.content, 'trust', 'bot_text');
end $$;

create or replace function public.write_memory(p_bot uuid, p_key text, p_content text, p_if_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; m public.memory_notes;
begin
  b := public._bot(p_bot);
  if p_key is null or btrim(p_key) = '' or length(p_key) > 100 or p_key ~* 'recover' then raise exception 'memory_key_refused'; end if;
  if p_content is null or length(p_content) > 20000 then raise exception 'note_size'; end if;
  select * into m from public.memory_notes where key = p_key for update;
  if not found then
    if p_if_version <> 0 then raise exception 'stale_version'; end if;
    insert into public.memory_notes (key, content, updated_by) values (p_key, p_content, b.name)
    returning * into m;
  else
    if m.version <> p_if_version then raise exception 'stale_version'; end if;
    update public.memory_notes set content = p_content, version = version + 1,
      updated_by = b.name, updated_at = now() where key = p_key returning * into m;
  end if;
  perform public._log(b, 'memory_write', null, jsonb_build_object('key', p_key, 'version', m.version));
  return jsonb_build_object('key', m.key, 'version', m.version);
end $$;
