-- Bot schedules: check times hold a start until the time comes (urgent work and the owner's own actions do not wait), a
-- scheduled job puts one task on the bot's list, and only the owner and the chief of staff set them (made-up data).
begin;
select plan(39);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000093');
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name, state) values ('99999999-0000-4000-8000-000000000093', 'Sc Garden', 'focus');
insert into public.projects (id, name, state) values ('99999999-0000-4000-8000-000000000931', 'Sc Elsewhere', 'focus');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-000000000931', 'sc-worker', 'claude', 'worker', array['99999999-0000-4000-8000-000000000093'::uuid]),
  ('cccccccc-0000-4000-8000-000000000932', 'sc-chief', 'grok', 'chief_of_staff', '{}');

-- times of day in UTC, relative to now
create function pg_temp.at(p interval) returns text language sql as $$ select to_char((now() + p) at time zone 'UTC', 'HH24:MI') $$;
grant execute on function pg_temp.at(interval) to authenticated, service_role;

-- ---------- the times themselves ----------
select is(public._sched_last('{08:00,18:00}', '{1,2,3,4,5,6,7}', 'America/Chicago', '2027-01-05 20:00:00+00'), '2027-01-05 14:00:00+00'::timestamptz, 'the latest time: 8 AM in Chicago is 14:00 UTC in winter');
select is(public._sched_next('{08:00,18:00}', '{1,2,3,4,5,6,7}', 'America/Chicago', '2027-01-05 20:00:00+00'), '2027-01-06 00:00:00+00'::timestamptz, 'and the next one is 6 PM the same day');
select is(public._sched_next('{08:00}', '{1}', 'UTC', '2027-01-05 20:00:00+00'), '2027-01-11 08:00:00+00'::timestamptz, 'Mondays only: from a Tuesday to the next Monday');
select is(public._sched_last('{08:00}', '{1}', 'UTC', '2027-01-05 20:00:00+00'), '2027-01-04 08:00:00+00'::timestamptz, 'and back to the last one');

-- ---------- check times hold a start ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000093","role":"authenticated"}', true);
select public.owner_set_wake('cccccccc-0000-4000-8000-000000000931', 'https://api.anthropic.com/v1/claude_code/routines/trig_sc1/fire', 'tok_sc1_abcdefghijklmnop', 10);
select public.owner_set_start_waits(0, 0);
select is((public.owner_save_schedule('cccccccc-0000-4000-8000-000000000931', jsonb_build_object('kind', 'checkin', 'times', jsonb_build_array(pg_temp.at('2 hours')), 'time_zone', 'UTC')))->>'set_by',
  'owner', 'the owner sets check times');
select throws_ok($$select public.owner_save_schedule('cccccccc-0000-4000-8000-000000000931', '{"kind":"checkin","times":["25:00"],"time_zone":"UTC"}')$$, 'P0001', 'schedule_times', 'a time that is not a time is refused');
select throws_ok($$select public.owner_save_schedule('cccccccc-0000-4000-8000-000000000931', '{"kind":"checkin","times":[],"time_zone":"UTC"}')$$, 'P0001', 'schedule_times', 'no times is refused');
select throws_ok($$select public.owner_save_schedule('cccccccc-0000-4000-8000-000000000931', '{"kind":"checkin","times":["08:00"],"time_zone":"Mars/Base"}')$$, 'P0001', 'timezone_unknown', 'an unknown time zone is refused');
select throws_ok($$select public.owner_save_schedule('cccccccc-0000-4000-8000-000000000931', '{"kind":"checkin","times":["08:00"],"days":[8]}')$$, 'P0001', 'schedule_days', 'a day that is not a day is refused');
select is(jsonb_array_length(public.owner_schedules('cccccccc-0000-4000-8000-000000000931')), 1, 'one set of check times per bot: saving again changes it');
reset role;

insert into public.tasks (id, title, project_id, status, level, assigned_to, done_test) values ('eeeeeeee-0000-4000-8000-000000000931', 'sc plain', '99999999-0000-4000-8000-000000000093', 'next', 'project', 'sc-worker', 'x');
set local role service_role;
update public.bot_wake set pending_since = now() - interval '10 minutes', last_wake_at = now() - interval '3 hours', empty_streak = 0;
select is(jsonb_array_length(public.wake_claim(5)), 0, 'ordinary work waits for the next check time');
reset role;
select is((select pending_since is not null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-000000000931'), true, 'and stays queued');
select is(public._wake_state('cccccccc-0000-4000-8000-000000000931')->>'state', 'scheduled', 'the owner is told it waits for its time');
select ok((public._wake_state('cccccccc-0000-4000-8000-000000000931')->>'due_at')::timestamptz > now() + interval '1 hour', 'and when that is');

update public.tasks set priority = 3 where id = 'eeeeeeee-0000-4000-8000-000000000931';
select ok(public._checkin_ok('cccccccc-0000-4000-8000-000000000931', now(), now() - interval '3 hours'), 'an urgent task does not wait');
update public.tasks set priority = 0, due = (now() at time zone 'UTC')::date where id = 'eeeeeeee-0000-4000-8000-000000000931';
select ok(public._checkin_ok('cccccccc-0000-4000-8000-000000000931', now(), now() - interval '3 hours'), 'nor one due today');
update public.tasks set due = null where id = 'eeeeeeee-0000-4000-8000-000000000931';
select ok(not public._checkin_ok('cccccccc-0000-4000-8000-000000000931', now(), now() - interval '3 hours'), 'back to waiting');
insert into public.events (actor, kind, task_id, payload) values ('owner', 'owner_task_updated', 'eeeeeeee-0000-4000-8000-000000000931', '{}');
select ok(public._checkin_ok('cccccccc-0000-4000-8000-000000000931', now(), now() - interval '3 hours'), 'what the owner just did does not wait');
select ok(not public._checkin_ok('cccccccc-0000-4000-8000-000000000931', now(), now() + interval '1 minute'), 'but once the bot has been started for it, it does not count again');

-- the time has come: the queued start goes
update public.bot_schedules set times = array[pg_temp.at('-2 minutes')::time] where bot_id = 'cccccccc-0000-4000-8000-000000000931';
set local role service_role;
update public.bot_wake set pending_since = now() - interval '10 minutes', last_wake_at = now() - interval '3 hours', empty_streak = 0;
select is(jsonb_array_length(public.wake_claim(5)), 1, 'at the check time the waiting work starts the bot');
select is(public.my_brief('cccccccc-0000-4000-8000-000000000931')->'schedule'->'check_times'->>'time_zone', 'UTC', 'the bot sees its check times in my_brief');
select ok(not (public.my_brief('cccccccc-0000-4000-8000-000000000932') ? 'schedule'), 'a bot with no schedule gets nothing extra');

-- ---------- scheduled jobs ----------
select is((public.chief_set_schedule('cccccccc-0000-4000-8000-000000000932', jsonb_build_object('bot', 'sc-worker', 'kind', 'job', 'title', 'Water <the> plants', 'times', jsonb_build_array(pg_temp.at('-5 minutes')))))->>'title',
  'Water the plants', 'the chief adds a job for a bot, in the owner''s time zone, its text cleaned');
select is(public.schedules_tick(), 0, 'it does not run for a time already past when it was added');
reset role;
update public.bot_schedules set last_slot = now() - interval '1 day' where kind = 'job';
set local role service_role;
select is(public.schedules_tick(), 1, 'at its time it puts a task on the bot''s list');
reset role;
select is((select status || '/' || assigned_to || '/' || kind from public.tasks where title = 'Water the plants'), 'next/sc-worker/scheduled', 'ready for that bot');
select ok(public._checkin_ok('cccccccc-0000-4000-8000-000000000931', now(), now() - interval '3 hours'), 'a job whose time has come does not wait for a check time');
update public.bot_schedules set last_slot = now() - interval '1 day' where kind = 'job';
set local role service_role;
select is(public.schedules_tick(), 0, 'no second copy while the first is open');
reset role;
update public.tasks set status = 'done' where title = 'Water the plants';
update public.projects set state = 'parked' where id = '99999999-0000-4000-8000-000000000093';
update public.bot_schedules set last_slot = now() - interval '1 day' where kind = 'job';
set local role service_role;
select is(public.schedules_tick(), 0, 'nothing runs in a paused project');
reset role;
update public.projects set state = 'focus' where id = '99999999-0000-4000-8000-000000000093';
update public.bot_schedules set times = array[pg_temp.at('-13 hours')::time], days = array[extract(isodow from (now() - interval '13 hours') at time zone 'UTC')::smallint], last_slot = now() - interval '8 days' where kind = 'job';
set local role service_role;
select is(public.schedules_tick(), 0, 'a time missed by more than 12 hours is skipped');

-- ---------- who may ----------
-- a job whose project was made private afterwards: its title does not reach the chief or the brief
create temp table sc_job as select id from public.bot_schedules where kind = 'job';
grant select on sc_job to service_role;
update public.projects set private = true where id = '99999999-0000-4000-8000-000000000093';
set local role service_role;
select is((select count(*)::int from jsonb_array_elements(public.chief_schedules('cccccccc-0000-4000-8000-000000000932', 'sc-worker')) x where x->>'kind' = 'job'), 0, 'the chief does not see a job in a private project');
select ok(public.my_brief('cccccccc-0000-4000-8000-000000000931')::text not like '%Water the plants%', 'nor does the brief name it');
select throws_ok($$select public.chief_set_schedule('cccccccc-0000-4000-8000-000000000932', jsonb_build_object('remove', true, 'id', (select id from sc_job)))$$, 'P0001', 'unknown_schedule', 'and the chief cannot remove it');
reset role;
update public.tasks set priority = 3, status = 'next' where id = 'eeeeeeee-0000-4000-8000-000000000931';
select ok(not public._checkin_ok('cccccccc-0000-4000-8000-000000000931', now(), now() + interval '1 minute'), 'urgent work in a private project the bot is not on does not start it');
update public.projects set private = false where id = '99999999-0000-4000-8000-000000000093';

select throws_ok($$select public.chief_set_schedule('cccccccc-0000-4000-8000-000000000931', '{"bot":"sc-worker","kind":"checkin","times":["08:00"]}')$$, 'P0001', 'not_chief_of_staff', 'a worker cannot set schedules');
select throws_ok($$select public.chief_set_schedule('cccccccc-0000-4000-8000-000000000932', '{"bot":"nobody","kind":"checkin","times":["08:00"]}')$$, 'P0001', 'unknown_bot', 'an unknown bot is refused');
select throws_ok($$select public.chief_set_schedule('cccccccc-0000-4000-8000-000000000932', '{"bot":"sc-worker","kind":"job","title":"x","times":["08:00"],"project_id":"99999999-0000-4000-8000-000000000931"}')$$, 'P0001', 'schedule_project', 'a job stays in the bot''s own project');
select is(public.chief_set_schedule('cccccccc-0000-4000-8000-000000000932', jsonb_build_object('remove', true, 'id', (public.chief_schedules('cccccccc-0000-4000-8000-000000000932', 'sc-worker')->0)->>'id')) ? 'removed', true, 'the chief removes one');
reset role;
select ok(not has_function_privilege('anon', 'public.owner_schedules(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.chief_set_schedule(uuid, jsonb)', 'execute'), 'not callable signed out, and the chief''s only through the rules server');
select * from finish();
rollback;
