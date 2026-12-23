-- Daily limits the owner can change from the app (screen: Daily limits).
--  * Per-bot defaults: new tasks use the column default of bots.daily_create_cap (changed here by owner_set_daily_limits);
--    knowledge entries and needs-you requests per bot become the settings entry_cap_per_bot and request_cap_per_bot.
--    Chief of staff: entries get double the per-bot number as before; its task limit is separate (40) and not touched.
--  * Shared per connection: connection_create_cap, connection_entry_cap, connection_flag_cap (already settings).
--  * Changing the per-bot task number moves only the bots that still hold the old default; a number raised by hand stays.
insert into public.deployment_settings (key, value) values ('entry_cap_per_bot', '20'), ('request_cap_per_bot', '10')
  on conflict (key) do nothing;

do $mig$
declare src text;
begin
  select pg_get_functiondef('public.log_entry(uuid, uuid, text, text, jsonb, uuid[], text[])'::regprocedure) into src;
  src := replace(src, $q$  if made >= 20 + (b.role = 'chief_of_staff')::int * 20 then raise exception 'daily_cap_reached'; end if;$q$,
    $q$  if made >= public._setting_int('entry_cap_per_bot', 20) * (1 + (b.role = 'chief_of_staff')::int) then raise exception 'daily_cap_reached'; end if;$q$);
  if src not like '%entry_cap_per_bot%' then raise exception 'log_entry text not as expected'; end if;
  execute src;

  select pg_get_functiondef('public.flag_needs_human(uuid, uuid, text, text, integer, text, text[])'::regprocedure) into src;
  src := replace(src, $q$    if made >= 10 then raise exception 'needs_you_cap_reached'; end if;$q$,
    $q$    if made >= public._setting_int('request_cap_per_bot', 10) then raise exception 'needs_you_cap_reached'; end if;$q$);
  if src not like '%request_cap_per_bot%' then raise exception 'flag_needs_human text not as expected'; end if;
  execute src;
end $mig$;

-- a chief of staff keeps getting 40 whatever the per-bot default is now
create or replace function public._chief_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'chief_of_staff' and (tg_op = 'INSERT' or old.role is distinct from 'chief_of_staff')
     and (new.daily_create_cap in (3, 10) or new.daily_create_cap = public._setting_int('task_cap_per_bot', 10)) then
    new.daily_create_cap := 40;
  end if;
  return new;
end $$;
insert into public.deployment_settings (key, value) values ('task_cap_per_bot', '10') on conflict (key) do nothing;

-- the busiest connection's total over the last 24 hours, for one kind of event
create function public._busiest_connection(p_kind text) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(max(n), 0)::int from (
    select count(*) as n
      from public.events e join public.bots b on b.name = e.actor
     where e.kind = p_kind and e.at > now() - interval '24 hours' and not (e.payload ? 'merged')
     group by coalesce(b.parent_bot, b.id)) x
$$;
revoke all on function public._busiest_connection(text) from public, anon, authenticated;

create function public.owner_get_daily_limits() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  -- used_today = the busiest single connection's total in the last 24 hours (the number the shared limit is checked against)
  return jsonb_build_object(
    'tasks',    jsonb_build_object('per_bot', public._setting_int('task_cap_per_bot', 10), 'shared', public._setting_int('connection_create_cap', 40), 'used_today', public._busiest_connection('create_task')),
    'entries',  jsonb_build_object('per_bot', public._setting_int('entry_cap_per_bot', 20), 'shared', public._setting_int('connection_entry_cap', 60), 'used_today', public._busiest_connection('entry')),
    'requests', jsonb_build_object('per_bot', public._setting_int('request_cap_per_bot', 10), 'shared', public._setting_int('connection_flag_cap', 30), 'used_today', public._busiest_connection('needs_human')));
end $$;
revoke all on function public.owner_get_daily_limits() from public, anon;
grant execute on function public.owner_get_daily_limits() to authenticated;

create function public.owner_set_daily_limits(p_tasks_per_bot integer, p_tasks_shared integer, p_entries_per_bot integer, p_entries_shared integer,
                                               p_requests_per_bot integer, p_requests_shared integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old_tasks integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_tasks_per_bot is null or p_entries_per_bot is null or p_requests_per_bot is null or p_tasks_shared is null or p_entries_shared is null or p_requests_shared is null
     or p_tasks_per_bot not between 1 and 200 or p_entries_per_bot not between 1 and 200 or p_requests_per_bot not between 1 and 200
     or p_tasks_shared not between 1 and 500 or p_entries_shared not between 1 and 500 or p_requests_shared not between 1 and 500
  then raise exception 'limit_out_of_range'; end if;
  if p_tasks_per_bot > p_tasks_shared or p_entries_per_bot > p_entries_shared or p_requests_per_bot > p_requests_shared then raise exception 'limit_per_bot_over_shared'; end if;
  old_tasks := public._setting_int('task_cap_per_bot', 10);
  -- only bots still on the old default move; the chief of staff and bots raised by hand keep their number
  update public.bots set daily_create_cap = p_tasks_per_bot where role <> 'chief_of_staff' and daily_create_cap = old_tasks;
  execute format('alter table public.bots alter column daily_create_cap set default %s', p_tasks_per_bot);
  update public.deployment_settings set value = p_tasks_per_bot::text where key = 'task_cap_per_bot';
  update public.deployment_settings set value = p_tasks_shared::text where key = 'connection_create_cap';
  update public.deployment_settings set value = p_entries_per_bot::text where key = 'entry_cap_per_bot';
  update public.deployment_settings set value = p_entries_shared::text where key = 'connection_entry_cap';
  update public.deployment_settings set value = p_requests_per_bot::text where key = 'request_cap_per_bot';
  update public.deployment_settings set value = p_requests_shared::text where key = 'connection_flag_cap';
  perform public._owner_log('owner_daily_limits', null, jsonb_build_object('tasks', jsonb_build_array(p_tasks_per_bot, p_tasks_shared),
    'entries', jsonb_build_array(p_entries_per_bot, p_entries_shared), 'requests', jsonb_build_array(p_requests_per_bot, p_requests_shared)));
  return public.owner_get_daily_limits();
end $$;
revoke all on function public.owner_set_daily_limits(integer, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.owner_set_daily_limits(integer, integer, integer, integer, integer, integer) to authenticated;
