-- A bot that finishes a task while more assigned work waits is woken again (made-up data).
begin;
select plan(8);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000d1', 'wl-proj', 'focus');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000d1', 'wl-bot', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000d1'::uuid]);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000d1', 'https://api.anthropic.com/v1/claude_code/routines/trig_wl1/fire', 'tok_wl1_abcdefghijklmnop', 10);
reset role;
insert into public.tasks (id, title, project_id, status, level, assigned_to, claimed_by, done_test) values
  ('eeeeeeee-0000-4000-8000-0000000000d1', 'wl phase 1', 'dddddddd-0000-4000-8000-0000000000d1', 'review', 'project', 'wl-bot', 'wl-bot', 'x');
insert into public.tasks (title, project_id, status, level, assigned_to, done_test) values
  ('wl phase 2', 'dddddddd-0000-4000-8000-0000000000d1', 'next', 'project', 'wl-bot', 'x');
update public.bot_wake set pending_since = null, last_wake_at = now() - interval '3 hours';
-- finishing phase 1 queues the bot again (phase 2 waits)
update public.tasks set status = 'done', completed_at = now() where id = 'eeeeeeee-0000-4000-8000-0000000000d1';
select is((select pending_since is not null from public.bot_wake), true, 'finishing a task queues the bot that held it when more work waits');
-- the sweep: a bot with waiting work, nothing queued and no wake for 2 hours is queued
update public.bot_wake set pending_since = null;
set local role service_role;
select is(public.wake_leftovers(2), 1, 'work waiting, no wake for 3 hours: queued');
reset role;
select is((select pending_since <= now() from public.bot_wake), true, 'and it is due at the next tick');
update public.bot_wake set pending_since = null, last_wake_at = now() - interval '30 minutes';
set local role service_role;
select is(public.wake_leftovers(2), 0, 'woken half an hour ago: left alone');
reset role;
update public.bot_wake set pending_since = null, last_wake_at = now() - interval '3 hours', stopped_reason = 'refused';
set local role service_role;
select is(public.wake_leftovers(2), 0, 'a stopped bot is not queued');
reset role;
update public.bot_wake set stopped_reason = null;
update public.bot_wake set pending_since = null;
update public.tasks set status = 'done', completed_at = now() where title = 'wl phase 2';
select is((select pending_since is null from public.bot_wake), true, 'finishing the last task queues nothing');
set local role service_role;
select is(public.wake_leftovers(2), 0, 'nothing left waiting: not queued');
select is((select count(*)::int from jsonb_array_elements(public.wake_claim(5))), 0, 'and no wake goes out for nothing');
select * from finish();
rollback;
