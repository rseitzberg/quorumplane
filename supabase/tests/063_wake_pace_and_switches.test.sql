-- Waking pace per project, the two limit switches (off after a release), the fixed ceilings, the chief's controls and the alerts (made-up data).
begin;
select plan(37);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, state) values
  ('dddddddd-0000-4000-8000-0000000000a1', 'pc-focus', 'focus'), ('dddddddd-0000-4000-8000-0000000000a2', 'pc-open', 'open'), ('dddddddd-0000-4000-8000-0000000000a3', 'pc-parked', 'parked');
insert into public.bots (id, name, platform, role, lane_projects, daily_create_cap) values
  ('cccccccc-0000-4000-8000-0000000000a1', 'pc-botf', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000a1'::uuid], 2),
  ('cccccccc-0000-4000-8000-0000000000a2', 'pc-boto', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000a2'::uuid], 2),
  ('cccccccc-0000-4000-8000-0000000000a3', 'pc-botp', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000a3'::uuid], 2),
  ('cccccccc-0000-4000-8000-0000000000a4', 'pc-chief', 'grok', 'chief_of_staff', '{}', 40),
  ('cccccccc-0000-4000-8000-0000000000a5', 'pc-plain', 'claude', 'worker', '{}', 2);
update public.bots set paused = true where role = 'chief_of_staff' and name <> 'pc-chief';

-- both switches are off after a release
select is((select value from public.deployment_settings where key = 'starts_limit_on'), '0', 'the starts limit is off');
select is((select value from public.deployment_settings where key = 'writes_limit_on'), '0', 'the writes limit is off');
-- the pace follows the project's state, and a hand-set pace wins
select is(public._wake_pace((select b from public.bots b where name = 'pc-botf')), 'focus', 'a focus project starts its bot at the focus pace');
select is(public._wake_pace((select b from public.bots b where name = 'pc-boto')), 'light', 'an open project is light');
select is(public._wake_pace((select b from public.bots b where name = 'pc-botp')), 'off', 'a parked project is off');
select is(public._wake_pace((select b from public.bots b where name = 'pc-plain')), 'light', 'a bot with no project counts as light');
-- with the starts limit off: light and focus are held back only by the ceiling; off is never started
select is(public._wake_cap((select b from public.bots b where name = 'pc-boto'), 5), 75, 'light is only held by the ceiling while the limit is off, empty starts included');
select is(public._wake_cap((select b from public.bots b where name = 'pc-botp'), 0), 0, 'off is never started, limit or not');
select is(public._wake_global_cap(), 200, 'and all projects together are held by the ceiling');
update public.deployment_settings set value = '1' where key = 'starts_limit_on';
select is(public._wake_cap((select b from public.bots b where name = 'pc-boto'), 0), 2, 'with the limit on, light has its number (2)');
select is(public._wake_cap((select b from public.bots b where name = 'pc-boto'), 2), 1, 'and slows to one a day after two empty starts');
select is(public._wake_cap((select b from public.bots b where name = 'pc-botf'), 2), 75, 'focus never has a number, even with the limit on');
update public.deployment_settings set value = '24' where key = 'wake_global_daily_cap';
select is(public._wake_global_cap(), 24, 'the total for all projects is the setting while the limit is on');
update public.deployment_settings set value = '9999' where key = 'wake_global_daily_cap';
select is(public._wake_global_cap(), 200, 'a setting can never go past the ceiling');
update public.deployment_settings set value = '0' where key = 'starts_limit_on';

-- writes: off lets a bot add past its own number; the ceiling still holds; on holds it to its number
select lives_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000a5', null, 't' || g) from generate_series(1, 4) g$$, 'with the writes limit off a bot adds past its own number (2)');
update public.deployment_settings set value = '1' where key = 'writes_limit_on';
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000a5', null, 'one more')$$, 'P0001', 'daily_cap_reached', 'with it on the bot is held to its number');
update public.deployment_settings set value = '0' where key = 'writes_limit_on';
insert into public.events (actor, kind, payload) select 'pc-plain', 'create_task', '{}'::jsonb from generate_series(1, 500);
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000a5', null, 'past the ceiling')$$, 'P0001', 'daily_cap_reached', 'the ceiling (500 a day) holds with the limit off');

-- the owner chooses a pace for a project
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.owner_set_project_wake_pace('dddddddd-0000-4000-8000-0000000000a2', 'off')$$, 'the owner switches a project off');
reset role;
select is(public._wake_pace((select b from public.bots b where name = 'pc-boto')), 'off', 'and its bot is never started');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((select state from public.projects where name = 'pc-open'), 'parked', 'off is the one setting None: the project is parked');
select lives_ok($$select public.owner_set_project_wake_pace('dddddddd-0000-4000-8000-0000000000a2', 'follow')$$, 'follow changes nothing, there is only one setting now');
select lives_ok($$select public.owner_set_project_level('dddddddd-0000-4000-8000-0000000000a2', 'light')$$, 'and the level can be set back to Light');
select throws_ok($$select public.owner_set_project_wake_pace('dddddddd-0000-4000-8000-0000000000a2', 'turbo')$$, 'P0001', 'invalid_pace', 'a made-up pace is refused');
select is((public.owner_wake_overview()->'projects')::jsonb @> '[{"name": "pc-focus", "pace": "focus"}]'::jsonb, true, 'the overview lists each project with its pace');
select is(jsonb_array_length(public.owner_limits_overview()->'bots') >= 5, true, 'the usage overview lists the bots');
reset role;

-- the chief of staff: other bots' limits and pace up to the ceiling, never its own
select is((public.set_bot_limits('cccccccc-0000-4000-8000-0000000000a4', 'cccccccc-0000-4000-8000-0000000000a5', 7, 8, 9)->>'tasks')::int, 7, 'the chief sets another bot''s limits');
select throws_ok($$select public.set_bot_limits('cccccccc-0000-4000-8000-0000000000a4', 'cccccccc-0000-4000-8000-0000000000a4', 7)$$, 'P0001', 'cannot_change_own_limits', 'but not its own');
select throws_ok($$select public.set_bot_limits('cccccccc-0000-4000-8000-0000000000a4', 'cccccccc-0000-4000-8000-0000000000a5', 501)$$, 'P0001', 'limit_out_of_range', 'and never past the ceiling');
select throws_ok($$select public.set_bot_limits('cccccccc-0000-4000-8000-0000000000a5', 'cccccccc-0000-4000-8000-0000000000a1', 7)$$, 'P0001', 'not_chief_of_staff', 'a bot that is not the chief cannot');
select lives_ok($$select public.set_project_pace('cccccccc-0000-4000-8000-0000000000a4', 'dddddddd-0000-4000-8000-0000000000a2', 'focus'), public.set_limit_switch('cccccccc-0000-4000-8000-0000000000a4', 'writes', false)$$, 'the chief sets a project''s pace and a switch');
select is((select count(*)::int from public.events where actor = 'pc-chief' and kind in ('bot_limits_changed', 'project_pace_changed', 'limit_switch_changed')), 3, 'all three changes are logged');

-- alerts: near (80%) and reached, once each per limit per day; the all-requests alert has no near step
update public.bots set daily_create_cap = 10 where name = 'pc-botf';
update public.deployment_settings set value = '1' where key = 'writes_limit_on';
insert into public.events (actor, kind, payload) select 'pc-botf', 'create_task', '{}'::jsonb from generate_series(1, 8);
select public._limit_scan();   -- (the bot that went past the ceiling above is reported too)
select is((select string_agg(level, ',') from public.limit_alerts where bot_id = 'cccccccc-0000-4000-8000-0000000000a1' and limit_key = 'tasks'), 'near', '8 of 10 raises one alert (near)');
select is(jsonb_array_length(public._limit_scan()), 0, 'a second scan raises nothing new');
insert into public.events (actor, kind, payload) select 'pc-botf', 'create_task', '{}'::jsonb from generate_series(1, 2);
select is(jsonb_array_length(public._limit_scan()), 1, '10 of 10 raises the reached alert');
select is((select string_agg(level, ',' order by level) from public.limit_alerts where bot_id = 'cccccccc-0000-4000-8000-0000000000a1' and limit_key = 'tasks'), 'near,reached', 'near and reached, once each');
insert into public.bot_usage_hourly (bot_id, hour, calls) values ('cccccccc-0000-4000-8000-0000000000a1', date_trunc('hour', now()), 2800);
select is((select count(*)::int from public.limit_alerts where limit_key = 'requests_total' and level = 'near'), 0, 'no near alert for all requests together');
select is(public._limit_scan()::text like '%All bots together%', true, 'passing 2700 requests a day raises its alert');
select * from finish();
rollback;
