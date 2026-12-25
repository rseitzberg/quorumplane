-- The two waits before a bot is started: before starting, and between starts (made-up data).
begin;
select plan(15);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-0000000000f8');
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000f8', 'sw-proj', 'focus');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000f8', 'sw-bot', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000f8'::uuid]);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000f8","role":"authenticated"}', true);
select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000f8', 'https://api.anthropic.com/v1/claude_code/routines/trig_sw1/fire', 'tok_sw1_abcdefghijklmnop', 10);
select is((public.owner_wake_overview()->>'wait_before')::int, 60, 'the wait before starting is 1 minute to begin with');
select is((public.owner_wake_overview()->>'wait_between')::int, 600, 'the wait between starts is 10 minutes to begin with');
select throws_ok($$select public.owner_set_start_waits(-1, 600)$$, 'P0001', 'wait_out_of_range', 'a negative wait is refused');
select throws_ok($$select public.owner_set_start_waits(60, 99999)$$, 'P0001', 'wait_out_of_range', 'a wait of more than 4 hours is refused');
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-0000000000f8","role":"authenticated"}', true);
select throws_ok($$select public.owner_set_start_waits(60, 600)$$, 'P0001', 'not_owner', 'only the owner sets them');
insert into public.tasks (title, project_id, status, level, assigned_to, done_test) values ('sw task', 'dddddddd-0000-4000-8000-0000000000f8', 'next', 'project', 'sw-bot', 'x');
set local role service_role;
-- before starting
update public.bot_wake set pending_since = now() - interval '30 seconds', last_wake_at = null, empty_streak = 0;
select is((select count(*)::int from jsonb_array_elements(public.wake_claim(5))), 0, 'work assigned 30 seconds ago waits for the 1 minute');
update public.bot_wake set pending_since = now() - interval '90 seconds', empty_streak = 0;
select is((select count(*)::int from jsonb_array_elements(public.wake_claim(5))), 1, 'after the minute the bot is started');
-- between starts: work that arrives during the wait stays queued, then starts the bot
update public.bot_wake set pending_since = now() - interval '90 seconds', last_wake_at = now() - interval '5 minutes', empty_streak = 0;
select is((select count(*)::int from jsonb_array_elements(public.wake_claim(5))), 0, 'a start 5 minutes ago holds the next one (10 minute wait)');
select is((select pending_since is not null from public.bot_wake), true, 'and the work stays queued, not lost');
update public.bot_wake set last_wake_at = now() - interval '11 minutes', empty_streak = 0;
select is((select count(*)::int from jsonb_array_elements(public.wake_claim(5))), 1, 'after the 10 minutes it is started');
-- right away, no wait
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000f8","role":"authenticated"}', true);
select public.owner_set_start_waits(0, 0);
reset role;
set local role service_role;
update public.bot_wake set pending_since = now(), last_wake_at = now() - interval '1 minute', empty_streak = 0;
select is((select count(*)::int from jsonb_array_elements(public.wake_claim(5))), 0, 'even with both waits at zero, a start 1 minute ago holds the next (2 minute floor)');
update public.bot_wake set pending_since = now(), last_wake_at = now() - interval '3 minutes', empty_streak = 0;
select is((select count(*)::int from jsonb_array_elements(public.wake_claim(5))), 1, 'and after 3 minutes with no wait it goes out at once');
-- near 100 starts an hour for all projects together: held, still queued
insert into public.wake_log (bot_id, waiting, ok) select 'cccccccc-0000-4000-8000-0000000000f8', 1, true from generate_series(1, 90);
update public.bot_wake set pending_since = now() - interval '5 minutes', last_wake_at = now() - interval '30 minutes', empty_streak = 0, daily_cap = 10;
update public.deployment_settings set value = '200' where key = 'wake_global_daily_cap';
select is((select count(*)::int from jsonb_array_elements(public.wake_claim(5))), 0, 'with 90 starts in the last hour nothing more goes out');
select is((select pending_since is not null from public.bot_wake), true, 'and the work stays queued for later');
delete from public.wake_log;
-- three starts in a row that did nothing: one item on the owner's list
update public.bot_wake set pending_since = now() - interval '2 minutes', last_wake_at = now() - interval '1 hour', empty_streak = 2;
update public.deployment_settings set value = '100' where key = 'wake_global_daily_cap';
update public.bot_wake set daily_cap = 10;
select public.wake_claim(5);
select is((select count(*)::int from public.tasks where kind = 'needs_human' and title like 'Stuck: sw-bot%'), 1, 'a third start in a row that did nothing puts one "stuck" item on the owner''s list');
select * from finish();
rollback;
