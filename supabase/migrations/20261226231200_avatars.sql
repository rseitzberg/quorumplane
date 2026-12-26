-- Pictures: a character with a face for every bot, a plain icon for every project. The app draws them (no image files, nothing stored but a key).
-- The set of keys lives in the app's look (web/app/characters.js, avatars.js), so adding a character needs no migration: the database only
-- checks the key is a short lowercase word, and the app shows an automatic picture for a key it does not know.
-- The owner chooses directly. A bot can only ASK for a different picture (propose_picture); it changes when the owner approves.
alter table public.bots add column avatar text check (avatar is null or avatar ~ '^[a-z][a-z_]{1,23}$');
alter table public.projects add column avatar text check (avatar is null or avatar ~ '^[a-z][a-z_]{1,23}$');
grant select (avatar) on public.bots to authenticated;
-- A project keeps one colour everywhere. Without a choice the app picks one from the project's join order (never its name, so a rename changes nothing).
alter table public.projects add column color text check (color is null or color ~ '^#[0-9a-f]{6}$');

create function public.owner_set_project_color(p_id uuid, p_color text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c text := nullif(lower(btrim(coalesce(p_color, ''))), '');
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if c is not null and c !~ '^#[0-9a-f]{6}$' then raise exception 'unknown_color'; end if;
  update public.projects set color = c where id = p_id;
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('id', p_id, 'color', c);
end $$;
revoke all on function public.owner_set_project_color(uuid, text) from public, anon;
grant execute on function public.owner_set_project_color(uuid, text) to authenticated;

create function public.owner_set_avatar(p_kind text, p_id uuid, p_avatar text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a text := nullif(btrim(coalesce(p_avatar, '')), '');
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if a is not null and a !~ '^[a-z][a-z_]{1,23}$' then raise exception 'unknown_avatar'; end if;
  if p_kind = 'bot' then update public.bots set avatar = a where id = p_id;
  elsif p_kind = 'project' then update public.projects set avatar = a where id = p_id;
  else raise exception 'unknown_kind'; end if;
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('kind', p_kind, 'id', p_id, 'avatar', a);
end $$;
revoke all on function public.owner_set_avatar(text, uuid, text) from public, anon;
grant execute on function public.owner_set_avatar(text, uuid, text) to authenticated;

-- A bot asks for a different character (or proposes a new one: the key then waits in the proposal until its drawing is added to the look).
alter table public.proposals drop constraint proposals_kind_check;
alter table public.proposals add constraint proposals_kind_check
  check (kind in ('purchase', 'publish', 'send', 'scope', 'release', 'sprint', 'memory', 'picture', 'other'));

create function public.propose_picture(p_bot uuid, p_key text, p_why text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; k text := btrim(coalesce(p_key, '')); made integer; pid uuid;
begin
  b := public._bot(p_bot);
  if k !~ '^[a-z][a-z_]{1,23}$' then raise exception 'unknown_avatar'; end if;
  select count(*) into made from public.proposals where bot = b.name and kind = 'picture' and created_at > now() - interval '24 hours';
  if made >= 2 then raise exception 'daily_cap_reached'; end if;
  insert into public.proposals (bot, title, body, kind, payload)
  values (b.name, 'New picture: ' || k, left(coalesce(nullif(btrim(p_why), ''), 'I would like to look like this.'), 400), 'picture', jsonb_build_object('key', k))
  returning id into pid;
  perform public._log(b, 'proposal', null, jsonb_build_object('proposal', pid, 'kind', 'picture'));
  return jsonb_build_object('proposal', pid, 'status', 'pending', 'note', 'Robert approves picture changes in the app.');
end $$;
revoke all on function public.propose_picture(uuid, text, text) from public, anon, authenticated;
grant execute on function public.propose_picture(uuid, text, text) to service_role;

-- Approving a picture proposal sets the bot's picture.
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.owner_decide_proposal(uuid, boolean, text)'::regprocedure) into src;
  src := replace(src, $q$  return jsonb_build_object('id', p.id, 'status', p.status);$q$, $q$  if p_approve and p.kind = 'picture' then
    update public.bots set avatar = p.payload->>'key' where name = p.bot;
    insert into public.events (actor, kind, payload)
    values ('owner', 'picture_changed', jsonb_build_object('bot', p.bot, 'key', p.payload->>'key'));
  end if;
  return jsonb_build_object('id', p.id, 'status', p.status);$q$);
  if src not like '%picture_changed%' then raise exception 'owner_decide_proposal text not as expected'; end if;
  execute src;
end $mig$;
