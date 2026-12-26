-- A picture for every bot and project: one of a built-in set of about twenty, chosen by the owner (the app draws it; nothing is stored but the name).
-- Without a choice the app picks one from the name. Only the owner can set it.
alter table public.bots add column avatar text check (avatar is null or avatar in ('compass','leaf','spark','wave','mountain','bolt','key','book','anchor','moon','sun','hive','house','wrench','globe','person','chat','folder','shield','chart','camera','mail'));
alter table public.projects add column avatar text check (avatar is null or avatar in ('compass','leaf','spark','wave','mountain','bolt','key','book','anchor','moon','sun','hive','house','wrench','globe','person','chat','folder','shield','chart','camera','mail'));
grant select (avatar) on public.bots to authenticated;

create function public.owner_set_avatar(p_kind text, p_id uuid, p_avatar text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a text := nullif(btrim(coalesce(p_avatar, '')), '');
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if a is not null and a not in ('compass','leaf','spark','wave','mountain','bolt','key','book','anchor','moon','sun','hive','house','wrench','globe','person','chat','folder','shield','chart','camera','mail') then raise exception 'unknown_avatar'; end if;
  if p_kind = 'bot' then update public.bots set avatar = a where id = p_id;
  elsif p_kind = 'project' then update public.projects set avatar = a where id = p_id;
  else raise exception 'unknown_kind'; end if;
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('kind', p_kind, 'id', p_id, 'avatar', a);
end $$;
revoke all on function public.owner_set_avatar(text, uuid, text) from public, anon;
grant execute on function public.owner_set_avatar(text, uuid, text) to authenticated;
