-- Wakes that fail: a refused token or wrong address stops waking and tells the owner; "Anthropic down or busy" is tried a few
-- times and then stops; failed wakes do not use up the day's limits; the waiting work stays on the board (made-up data).
begin;
-- the limits are switched off after a release (migration 20261225000000); these tests check them
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(18);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000b1', 'wf-proj', 'focus');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000b1', 'wf-bot', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000b1'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000b2', 'wf-bot2', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000b1'::uuid]);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000b1', 'https://api.anthropic.com/v1/claude_code/routines/trig_wf1/fire', 'tok_wf1_abcdefghijklmnop', 10);
select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000b2', 'https://api.anthropic.com/v1/claude_code/routines/trig_wf2/fire', 'tok_wf2_abcdefghijklmnop', 10);
reset role;
update public.deployment_settings set value = '0' where key in ('wake_delay_seconds', 'wake_gap_seconds', 'wake_floor_seconds');
insert into public.tasks (title, project_id, status, level, assigned_to, done_test) values ('wf t1', 'dddddddd-0000-4000-8000-0000000000b1', 'next', 'project', 'wf-bot', 'x'), ('wf t2', 'dddddddd-0000-4000-8000-0000000000b1', 'next', 'project', 'wf-bot2', 'x');
-- a refused token (401)
set local role service_role;
create temp table c1 as select e->>'log_id' as lid, e->>'bot_id' as bot from jsonb_array_elements(public.wake_claim(10)) e;
select public.wake_result(lid::uuid, 401, false) from c1 where bot = 'cccccccc-0000-4000-8000-0000000000b1';
reset role;
select is((select enabled from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000b1'), false, 'a refused token pauses waking for that bot');
select is((select pending_since from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000b1'), null, 'and is not retried');
select is((select count(*)::int from public.tasks where needs_human and title = 'Waking stopped working: wf-bot' and status = 'inbox' and owner = 'robert'), 1, 'the owner gets one item on their list');
select is((select details like '%Replace Fire URL and token%' from public.tasks where title = 'Waking stopped working: wf-bot'), true, 'it says what to do');
select is((select status from public.tasks where title = 'wf t1'), 'next', 'the waiting task stays on the board');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(public.owner_wake_status('cccccccc-0000-4000-8000-0000000000b1')->>'stopped', 'refused', 'the bot page can say it was refused');
select is((public.owner_wake_status('cccccccc-0000-4000-8000-0000000000b1')->>'wakes_24h')::int, 0, 'a failed wake does not use up the day''s limit');
reset role;
-- a new task for the stopped bot does not queue another useless wake
insert into public.tasks (title, project_id, status, level, assigned_to, done_test) values ('wf t3', 'dddddddd-0000-4000-8000-0000000000b1', 'next', 'project', 'wf-bot', 'x');
select is((select pending_since from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000b1'), null, 'new work does not queue wakes while it is stopped');
-- replacing the address starts it again
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000b1', 'https://api.anthropic.com/v1/claude_code/routines/trig_wf1b/fire', 'tok_wf1b_abcdefghijklmnop', 10);
select is(public.owner_wake_status('cccccccc-0000-4000-8000-0000000000b1')->>'stopped', null, 'replacing the Fire URL and token clears the stop');
reset role;
-- Anthropic down: 503 is retried, after three in a row it stops and tells the owner
update public.tasks set status = 'next' where title = 'wf t3';
update public.bot_wake set pending_since = now() where bot_id = 'cccccccc-0000-4000-8000-0000000000b1';
set local role service_role;
create temp table c2 as select e->>'log_id' as lid from jsonb_array_elements(public.wake_claim(10)) e where e->>'bot_id' = 'cccccccc-0000-4000-8000-0000000000b1';
select public.wake_result(lid::uuid, 503, false) from c2;
reset role;
select is((select pending_since is not null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000b1'), true, 'a 503 is queued to try again');
set local role service_role;
create temp table c3 as select e->>'log_id' as lid from jsonb_array_elements(public.wake_claim(10)) e where e->>'bot_id' = 'cccccccc-0000-4000-8000-0000000000b1';
select public.wake_result(lid::uuid, 429, false) from c3;
reset role;
select is((select pending_since > now() + interval '10 minutes' from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000b1'), true, 'a rate limit (429) waits longer before trying again');
update public.bot_wake set pending_since = now() where bot_id = 'cccccccc-0000-4000-8000-0000000000b1';
set local role service_role;
create temp table c4 as select e->>'log_id' as lid from jsonb_array_elements(public.wake_claim(10)) e where e->>'bot_id' = 'cccccccc-0000-4000-8000-0000000000b1';
select public.wake_result(lid::uuid, 0, false) from c4;
reset role;
select is((select pending_since from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000b1'), null, 'after three failures in a row it stops trying');
select is((select stopped_reason from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000b1'), 'unreachable', 'and says Anthropic did not answer');
select is((select enabled from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000b1'), true, 'it stays switched on, so the next new task tries again');
select is((select count(*)::int from public.tasks where needs_human and title = 'Waking stopped working: wf-bot' and status = 'inbox'), 1, 'the owner is not told twice while the first item is still open');
select is((select count(*)::int from public.wake_log where bot_id = 'cccccccc-0000-4000-8000-0000000000b1' and ok is distinct from false), 0, 'none of the failed wakes count toward the limit');
-- success clears it
update public.bot_wake set pending_since = now() where bot_id = 'cccccccc-0000-4000-8000-0000000000b1';
set local role service_role;
create temp table c5 as select e->>'log_id' as lid from jsonb_array_elements(public.wake_claim(10)) e where e->>'bot_id' = 'cccccccc-0000-4000-8000-0000000000b1';
select public.wake_result(lid::uuid, 200, true) from c5;
reset role;
select is((select stopped_reason from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000b1'), null, 'a success clears the stopped state');
select is((select fail_streak from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000b1'), 0, 'and the failure count');
select * from finish();
rollback;
