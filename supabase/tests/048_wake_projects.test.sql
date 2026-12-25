-- Waking a project: queueing, grouping, limits, and the secret never leaving (made-up data and a made-up token).
begin;
-- the limits are switched off after a release (migration 20261225000000); these tests check them
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(28);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000f1', 'wk-proj', 'open'), ('dddddddd-0000-4000-8000-0000000000f2', 'wk-parked', 'parked');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000f1', 'wk-bot', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000f1'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000f2', 'wk-parked-bot', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000f2'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000f3', 'wk-obs', 'test', 'observer', '{}');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000f1', 'https://api.anthropic.com/v1/claude_code/routines/trig_test1/fire', 'tok_abcdefghijklmnop1234')$$, 'P0001', 'not_owner', 'a non-owner cannot set it up');
select throws_ok($$select * from public.bot_wake$$, '42501', null, 'nobody signed in can read the wake table');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select * from public.bot_wake$$, '42501', null, 'not even the owner reads the table directly');
select throws_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000f1', 'https://evil.example/v1/claude_code/routines/trig_test1/fire', 'tok_abcdefghijklmnop1234')$$, 'P0001', 'wake_url_invalid', 'a URL on another host is refused');
select throws_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000f1', 'https://api.anthropic.com/v1/claude_code/routines/trig_test1/fire', 'short')$$, 'P0001', 'wake_token_invalid', 'a short token is refused');
select throws_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000f3', 'https://api.anthropic.com/v1/claude_code/routines/trig_test1/fire', 'tok_abcdefghijklmnop1234')$$, 'P0001', 'wake_not_for_role', 'an observer cannot be woken');
select lives_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000f1', 'https://api.anthropic.com/v1/claude_code/routines/trig_test1/fire', 'tok_abcdefghijklmnop1234', 2)$$, 'the owner sets it up');
select is(public.owner_wake_status('cccccccc-0000-4000-8000-0000000000f1')::text like '%tok_abcdef%' or public.owner_wake_status('cccccccc-0000-4000-8000-0000000000f1')::text like '%trig_test1%', false, 'the status never shows the URL or token');
select is((public.owner_wake_status('cccccccc-0000-4000-8000-0000000000f1')->>'configured')::boolean, true, 'and says it is configured');
reset role;
select is((select count(*)::int from public.events where kind = 'owner_wake_set' and payload::text like '%tok_%'), 0, 'the log has no token');
-- parked project's bot
insert into public.bot_wake (bot_id, secret_id, daily_cap) values ('cccccccc-0000-4000-8000-0000000000f2', gen_random_uuid(), 6);
-- an assignment queues a wake; the window groups
insert into public.tasks (title, project_id, status, level, assigned_to, done_test) values ('wk t1', 'dddddddd-0000-4000-8000-0000000000f1', 'next', 'project', 'wk-bot', 'x'), ('wk t2', 'dddddddd-0000-4000-8000-0000000000f1', 'next', 'project', 'wk-bot', 'x'),
  ('wk t3', 'dddddddd-0000-4000-8000-0000000000f2', 'next', 'project', 'wk-parked-bot', 'x');
select is((select pending_since is not null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000f1'), true, 'assigning a task queues a wake');
set local role service_role;
select is(jsonb_array_length(public.wake_claim()), 0, 'nothing is due inside the grouping window');
reset role;
update public.deployment_settings set value = '0' where key in ('wake_delay_seconds', 'wake_gap_seconds', 'wake_floor_seconds');
set local role service_role;
select is(public.wake_claim()->0->>'waiting', '2', 'two assignments become one wake for 2 waiting tasks');
select is(public.wake_claim()->0->>'url', null, 'a second call finds nothing queued');
reset role;
select is((select pending_since from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000f2'), null, 'a parked project''s bot is dropped, not woken');
select is((select count(*)::int from public.wake_log), 1, 'one wake was logged, counts only');
-- the result is recorded; a failure re-queues
set local role service_role;
select public.wake_result((select id from public.wake_log limit 1), 503, false);
reset role;
select is((select pending_since is not null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000f1'), true, 'a failed fire queues a retry');
-- daily cap of 2: the second wake is allowed, the third is held (the first wake got through in the end: failed wakes do not count)
update public.wake_log set ok = true, http_status = 200;
update public.bot_wake set last_wake_at = now() - interval '1 hour' where bot_id = 'cccccccc-0000-4000-8000-0000000000f1';
insert into public.events (actor, kind) values ('wk-bot', 'note');
set local role service_role;
select is(jsonb_array_length(public.wake_claim()), 1, 'the second wake of the day goes out');
reset role;
update public.bot_wake set pending_since = now() where bot_id = 'cccccccc-0000-4000-8000-0000000000f1';
insert into public.events (actor, kind) values ('wk-bot', 'note');
set local role service_role;
select is(jsonb_array_length(public.wake_claim()), 0, 'the third wake is held by the daily cap of 2');
reset role;
-- a paused bot is never woken
update public.bots set paused = true where id = 'cccccccc-0000-4000-8000-0000000000f1';
delete from public.wake_log;
set local role service_role;
select is(jsonb_array_length(public.wake_claim()), 0, 'a paused bot is not woken');
reset role;
select is((select pending_since from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000f1'), null, 'and its queued wake is dropped');
update public.bots set paused = false where id = 'cccccccc-0000-4000-8000-0000000000f1';
-- two empty wakes in a row: at most one a day
update public.bot_wake set last_wake_at = now() + interval '1 minute', empty_streak = 1, pending_since = now() where bot_id = 'cccccccc-0000-4000-8000-0000000000f1';   -- no write by the bot after that wake
set local role service_role;
select is(public.wake_claim()->0->>'empty_streak', '2', 'a wake after another with no writes counts as the second empty one');
reset role;
update public.bot_wake set pending_since = now() where bot_id = 'cccccccc-0000-4000-8000-0000000000f1';
set local role service_role;
select is(jsonb_array_length(public.wake_claim()), 0, 'after two empty wakes, no second wake the same day');
reset role;
-- one cap across all projects
update public.bot_wake set pending_since = now(), last_wake_at = null, empty_streak = 0, daily_cap = 30 where bot_id = 'cccccccc-0000-4000-8000-0000000000f1';
delete from public.wake_log;
insert into public.wake_log (bot_id, waiting) select 'cccccccc-0000-4000-8000-0000000000f2', 1 from generate_series(1, 10);
set local role service_role;
select is(jsonb_array_length(public.wake_claim()), 0, 'the global daily cap of 10 holds a wake');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((public.owner_set_wake_limits(20)->>'global_daily_cap')::int, 20, 'the owner raises the global cap');
reset role;
set local role service_role;
select is(jsonb_array_length(public.wake_claim()), 1, 'and the held wake goes out');
reset role;
-- clearing removes the secret
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((public.owner_clear_wake('cccccccc-0000-4000-8000-0000000000f1')->>'configured')::boolean, false, 'the owner can remove it');
reset role;
select is((select count(*)::int from vault.secrets where name = 'wake:cccccccc-0000-4000-8000-0000000000f1'), 0, 'and the stored secret is gone');
select * from finish();
rollback;
