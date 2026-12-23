-- Bot communication fixes, part 2: the daily limits. Robert approves these numbers before release.
--  * New tasks: 10 a day per bot (was 3) and 40 a day shared by all the project bots on one connection, so one busy
--    project cannot use up the day for the others but a runaway is still stopped. Knowledge entries: 20 a day per bot
--    (chief 40) and 60 shared per connection. Needs-you flags: 10 a day per bot and 30 shared, apart from new tasks.
--    The shared numbers are the deployment settings connection_create_cap, connection_entry_cap, connection_flag_cap.

update public.bots set daily_create_cap = 10 where role <> 'chief_of_staff' and daily_create_cap = 3;
alter table public.bots alter column daily_create_cap set default 10;
update public.bots set daily_create_cap = 40 where role = 'chief_of_staff' and daily_create_cap in (3, 10);
create or replace function public._chief_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'chief_of_staff' and (tg_op = 'INSERT' or old.role is distinct from 'chief_of_staff') and new.daily_create_cap in (3, 10) then
    new.daily_create_cap := 40;
  end if;
  return new;
end $$;

insert into public.deployment_settings (key, value) values ('connection_create_cap', '40'), ('connection_entry_cap', '60'), ('connection_flag_cap', '30')
  on conflict (key) do nothing;

-- what one connection (the parent bot and all its project bots) did in the last 24 hours
create function public._family_count(p_bot public.bots, p_kind text) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.events e
   where e.kind = p_kind and e.at > now() - interval '24 hours' and not (e.payload ? 'merged')
     and e.actor in (select x.name from public.bots x
                      where x.id = coalesce(p_bot.parent_bot, p_bot.id) or x.parent_bot = coalesce(p_bot.parent_bot, p_bot.id))
$$;
revoke all on function public._family_count(public.bots, text) from public, anon, authenticated;

do $mig$
declare src text;
begin
  select pg_get_functiondef('public.create_task(uuid, uuid, text, text, text, text, text)'::regprocedure) into src;
  src := replace(src, $q$  if made >= b.daily_create_cap then raise exception 'daily_cap_reached'; end if;$q$,
    $q$  if made >= b.daily_create_cap then raise exception 'daily_cap_reached'; end if;
  if b.parent_bot is not null and public._family_count(b, 'create_task') >= public._setting_int('connection_create_cap', 40) then raise exception 'connection_cap_reached'; end if;$q$);
  if src not like '%connection_cap_reached%' then raise exception 'create_task text not as expected'; end if;
  execute src;

  select pg_get_functiondef('public.log_entry(uuid, uuid, text, text, jsonb, uuid[], text[])'::regprocedure) into src;
  src := replace(src, $q$  if made >= 10 + (b.role = 'chief_of_staff')::int * 30 then raise exception 'daily_cap_reached'; end if;$q$,
    $q$  if made >= 20 + (b.role = 'chief_of_staff')::int * 20 then raise exception 'daily_cap_reached'; end if;
  if b.parent_bot is not null and public._family_count(b, 'entry') >= public._setting_int('connection_entry_cap', 60) then raise exception 'connection_cap_reached'; end if;$q$);
  if src not like '%connection_cap_reached%' then raise exception 'log_entry text not as expected'; end if;
  execute src;
end $mig$;

do $mig2$
declare src text;
begin
  select pg_get_functiondef('public.flag_needs_human(uuid, uuid, text, text, integer, text, text[])'::regprocedure) into src;
  src := replace(src, 'new_id uuid; open_id uuid;', 'new_id uuid; open_id uuid; made integer;');
  src := replace(src, '    insert into public.tasks (project_id, title, details, kind, level, status, owner,', $q$    select count(*) into made from public.events
     where actor = b.name and kind = 'needs_human' and at > now() - interval '24 hours' and not (payload ? 'merged');
    if made >= 10 then raise exception 'needs_you_cap_reached'; end if;
    if b.parent_bot is not null and public._family_count(b, 'needs_human') >= public._setting_int('connection_flag_cap', 30) then raise exception 'connection_cap_reached'; end if;
    insert into public.tasks (project_id, title, details, kind, level, status, owner,$q$);
  if src not like '%needs_you_cap_reached%' or src not like '%made integer%' then raise exception 'flag_needs_human text not as expected'; end if;
  execute src;
end $mig2$;
