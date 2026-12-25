-- Why a project has or has not woken: one state per bot, in the bot's wake status and in observer_overview (made-up data).
begin;
-- the limits are switched off after a release (migration 20261225000000); these tests check them
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(12);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000c1', 'ws-proj', 'open');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000c1', 'ws-bot', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000c1'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000c2', 'ws-obs', 'claude', 'observer', '{}');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000c1', 'https://api.anthropic.com/v1/claude_code/routines/trig_ws1/fire', 'tok_ws1_abcdefghijklmnop', 2);
select is(public.owner_wake_status('cccccccc-0000-4000-8000-0000000000c1')->'state'->>'state', 'nothing_waiting', 'no work: nothing is waiting');
reset role;
insert into public.tasks (title, project_id, status, level, assigned_to, done_test) values ('ws t1', 'dddddddd-0000-4000-8000-0000000000c1', 'next', 'project', 'ws-bot', 'x');
select is(public._wake_state('cccccccc-0000-4000-8000-0000000000c1')->>'state', 'grouping', 'a new assignment waits out the grouping window');
select is((public._wake_state('cccccccc-0000-4000-8000-0000000000c1')->>'due_at')::timestamptz > now() + interval '50 seconds', true, 'and says when it goes (the 1 minute wait before starting)');
update public.bot_wake set pending_since = now() - interval '11 minutes' where bot_id = 'cccccccc-0000-4000-8000-0000000000c1';
select is(public._wake_state('cccccccc-0000-4000-8000-0000000000c1')->>'state', 'due', 'after the window it is due');
update public.bot_wake set pending_since = null where bot_id = 'cccccccc-0000-4000-8000-0000000000c1';
select is(public._wake_state('cccccccc-0000-4000-8000-0000000000c1')->>'state', 'work_waiting_no_wake_queued', 'work waiting with no wake queued is named');
-- the limit counts over a rolling 24 hours
update public.bot_wake set pending_since = now() - interval '11 minutes' where bot_id = 'cccccccc-0000-4000-8000-0000000000c1';
insert into public.wake_log (bot_id, at, waiting, http_status, ok) values
  ('cccccccc-0000-4000-8000-0000000000c1', now() - interval '20 hours', 1, 200, true),
  ('cccccccc-0000-4000-8000-0000000000c1', now() - interval '3 hours', 1, 200, true),
  ('cccccccc-0000-4000-8000-0000000000c1', now() - interval '30 hours', 1, 200, true);
select is(public._wake_state('cccccccc-0000-4000-8000-0000000000c1')->>'state', 'bot_cap', 'two wakes in the last 24 hours with a limit of two: held');
select is(public._wake_state('cccccccc-0000-4000-8000-0000000000c1')->>'wakes_24h', '2', 'the 30-hour-old wake is not counted');
select is((public._wake_state('cccccccc-0000-4000-8000-0000000000c1')->>'free_at')::timestamptz between now() + interval '3 hours 50 minutes' and now() + interval '4 hours 10 minutes', true, 'it frees up when the 20-hour-old wake turns 24 hours old');
update public.bot_wake set pending_since = now() - interval '11 minutes', enabled = false where bot_id = 'cccccccc-0000-4000-8000-0000000000c1';
select is(public._wake_state('cccccccc-0000-4000-8000-0000000000c1')->>'state', 'off', 'switched off is named');
update public.bot_wake set enabled = true where bot_id = 'cccccccc-0000-4000-8000-0000000000c1';
update public.bots set paused = true where id = 'cccccccc-0000-4000-8000-0000000000c1';
select is(public._wake_state('cccccccc-0000-4000-8000-0000000000c1')->>'state', 'bot_paused', 'a paused bot is named');
-- the observer sees it, and never the address or the token
set local role service_role;
select is((select count(*)::int from jsonb_array_elements(public.observer_overview('cccccccc-0000-4000-8000-0000000000c2')->'wakes'->'bots') e where e->>'bot' = 'ws-bot' and e->>'state' = 'bot_paused'), 1, 'observer_overview lists the bot and why');
select is((public.observer_overview('cccccccc-0000-4000-8000-0000000000c2')->'wakes')::text ~ '(trig_ws1|tok_ws1|https:)', false, 'no address or token in it');
select * from finish();
rollback;
