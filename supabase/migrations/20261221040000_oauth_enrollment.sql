-- OAuth enrollment: a bot connects through OAuth with dynamic client registration and is
-- created on its first call. Robert's consent (approving that client on the consent page)
-- is what authorises it; a brand new bot has no lane and no powers until a lane is assigned.

alter table public.bots add column oauth_client_id text unique;

-- People allowed to approve bots. Empty at first: the first signed-in user becomes the owner
-- (trust on first use), so the project must have sign-ups disabled and one invited user.
create table public.owners (
  user_id    uuid primary key,
  created_at timestamptz not null default now()
);
alter table public.owners enable row level security;
revoke all on public.owners from anon, authenticated;

-- Maps a verified OAuth token (client id + user) to a bot, creating the bot on first use.
create function public.bot_for_oauth(p_client text, p_user uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare b public.bots; n text;
begin
  if p_client is null or p_user is null then raise exception 'unknown_bot'; end if;
  if not exists (select 1 from public.owners) then
    insert into public.owners (user_id) values (p_user) on conflict do nothing;
  end if;
  if not exists (select 1 from public.owners where user_id = p_user) then
    raise exception 'unknown_bot';
  end if;
  select * into b from public.bots where oauth_client_id = p_client;
  if found then return b.id; end if;
  n := left(coalesce(nullif(btrim(p_name), ''), 'bot'), 40) || ' ' || left(p_client, 6);
  insert into public.bots (name, platform, oauth_client_id)
  values (n, 'unknown', p_client) returning * into b;
  perform public._log(b, 'bot_enrolled', null, jsonb_build_object('via', 'oauth'));
  return b.id;
end $$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'bot_for_oauth'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;
