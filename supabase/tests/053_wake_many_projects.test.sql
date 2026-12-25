-- Several project bots, each with its own wake setup and tasks assigned together: each wakes only for its own work,
-- the per-bot and the all-projects caps hold, and the screen can say why a wake is held (made-up data).
begin;
-- the limits are switched off after a release (migration 20261225000000); these tests check them
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(14);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, state) values
  ('dddddddd-0000-4000-8000-0000000000a1', 'mp-one', 'open'), ('dddddddd-0000-4000-8000-0000000000a2', 'mp-two', 'open'),
  ('dddddddd-0000-4000-8000-0000000000a3', 'mp-three', 'open'), ('dddddddd-0000-4000-8000-0000000000a4', 'mp-four', 'open');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000a1', 'mp-bot1', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000a1'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000a2', 'mp-bot2', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000a2'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000a3', 'mp-bot3', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000a3'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000a4', 'mp-bot4', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000a4'::uuid]);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000a1', 'https://api.anthropic.com/v1/claude_code/routines/trig_mp1/fire', 'tok_mp1_abcdefghijklmnop');
select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000a2', 'https://api.anthropic.com/v1/claude_code/routines/trig_mp2/fire', 'tok_mp2_abcdefghijklmnop');
select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000a3', 'https://api.anthropic.com/v1/claude_code/routines/trig_mp3/fire', 'tok_mp3_abcdefghijklmnop');
-- bot 4 is not set up for waking
reset role;
insert into public.tasks (title, project_id, status, level, assigned_to, done_test) values
  ('mp a1', 'dddddddd-0000-4000-8000-0000000000a1', 'next', 'project', 'mp-bot1', 'x'), ('mp a1b', 'dddddddd-0000-4000-8000-0000000000a1', 'next', 'project', 'mp-bot1', 'x'),
  ('mp a2', 'dddddddd-0000-4000-8000-0000000000a2', 'next', 'project', 'mp-bot2', 'x'),
  ('mp a3', 'dddddddd-0000-4000-8000-0000000000a3', 'next', 'project', 'mp-bot3', 'x'),
  ('mp a4', 'dddddddd-0000-4000-8000-0000000000a4', 'next', 'project', 'mp-bot4', 'x');
select is((select count(*)::int from public.bot_wake where pending_since is not null), 3, 'three set-up bots are queued, the fourth has no wake setup');
update public.deployment_settings set value = '0' where key in ('wake_delay_seconds', 'wake_gap_seconds', 'wake_floor_seconds');
set local role service_role;
create temp table claimed as select e->>'bot_id' as bot, (e->>'waiting')::int as waiting, e->>'url' as url from jsonb_array_elements(public.wake_claim(10)) e;
reset role;
select is((select count(*)::int from claimed), 3, 'one wake each for the three bots');
select is((select waiting from claimed where bot = 'cccccccc-0000-4000-8000-0000000000a1'), 2, 'bot 1 wakes for its own 2 tasks');
select is((select waiting from claimed where bot = 'cccccccc-0000-4000-8000-0000000000a2'), 1, 'bot 2 for its own one');
select is((select url from claimed where bot = 'cccccccc-0000-4000-8000-0000000000a2') like '%trig_mp2%', true, 'each wake carries only its own address');
select is((select count(distinct url)::int from claimed), 3, 'three different addresses, none shared');
-- caps: bot 1 gets 2 more tasks later; it has had 1 wake today, cap 3
update public.deployment_settings set value = '1' where key = 'light_starts_per_day';   -- Light is one start a day for this test
insert into public.tasks (title, project_id, status, level, assigned_to, done_test) values ('mp a1c', 'dddddddd-0000-4000-8000-0000000000a1', 'next', 'project', 'mp-bot1', 'x');
set local role service_role;
select is(jsonb_array_length(public.wake_claim(10)), 0, 'a bot at its own daily cap is held');
reset role;
select is((select pending_since is not null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000a1'), true, 'its wake stays queued for later');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(public.owner_wake_status('cccccccc-0000-4000-8000-0000000000a1')->>'held', 'bot_cap', 'the screen can say it is held by the bot''s own limit');
reset role;
-- the all-projects cap: 3 wakes logged so far; allow only 3 in all, give bot 3 a new task
update public.deployment_settings set value = '3' where key = 'wake_global_daily_cap';
update public.projects set state = 'focus' where id = 'dddddddd-0000-4000-8000-0000000000a3';   -- focus has no number of its own
insert into public.tasks (title, project_id, status, level, assigned_to, done_test) values ('mp a3b', 'dddddddd-0000-4000-8000-0000000000a3', 'next', 'project', 'mp-bot3', 'x');
set local role service_role;
select is(jsonb_array_length(public.wake_claim(10)), 0, 'the all-projects cap holds every bot');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(public.owner_wake_status('cccccccc-0000-4000-8000-0000000000a3')->>'held', 'global_cap', 'and the screen can say it is the shared limit');
select is(public.owner_wake_status('cccccccc-0000-4000-8000-0000000000a2')->>'held', null, 'a bot with nothing queued is not "held"');
reset role;
update public.deployment_settings set value = '10' where key = 'wake_global_daily_cap';
set local role service_role;
select is(jsonb_array_length(public.wake_claim(10)), 1, 'raising the shared limit releases the waiting wake (bot 3 only)');
reset role;
select is((select count(*)::int from public.wake_log), 4, 'four wakes in all, counts only');
select * from finish();
rollback;
