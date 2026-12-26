-- "Waiting on": a waiting task states what it waits on; one list for the chief, the standup and the owner; one reminder, then the chief.
begin;
select plan(23);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own76@example.test'),
  ('eeeeeeee-0000-4000-8000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'not76@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000a1');
update public.bots set role = 'worker' where role = 'chief_of_staff';
update public.tasks set status = 'done' where status in ('blocked', 'waiting') or needs_human;
insert into public.projects (id, name) values ('11111111-0000-4000-8000-000000000076', 'Test - Waiting');
insert into public.projects (id, name, private) values ('11111111-0000-4000-8000-000000000077', 'Test - Hidden', true);
insert into public.bots (id, name, platform, role, oauth_client_id, lane_projects) values
  ('cccccccc-0000-4000-8000-000000000076', 'wo-chief', 'grok', 'chief_of_staff', 'wo-c', '{}'),
  ('cccccccc-0000-4000-8000-000000000077', 'wo-worker', 'claude', 'worker', 'wo-w', '{11111111-0000-4000-8000-000000000076}');
insert into public.tasks (id, project_id, title, status, level, private) values
  ('aaaaaaaa-0000-4000-8000-000000000071', '11111111-0000-4000-8000-000000000076', 'No reason', 'blocked', 'project', false),
  ('aaaaaaaa-0000-4000-8000-000000000072', '11111111-0000-4000-8000-000000000076', 'Owner reason', 'waiting', 'project', false),
  ('aaaaaaaa-0000-4000-8000-000000000073', '11111111-0000-4000-8000-000000000076', 'Date reason', 'waiting', 'project', false),
  ('aaaaaaaa-0000-4000-8000-000000000074', '11111111-0000-4000-8000-000000000077', 'Hidden blocked', 'blocked', 'project', false),
  ('aaaaaaaa-0000-4000-8000-000000000075', '11111111-0000-4000-8000-000000000076', 'Private one', 'blocked', 'project', true);
insert into public.events (actor, kind, task_id, payload, at) values
  ('wo-worker', 'status', 'aaaaaaaa-0000-4000-8000-000000000071', '{"result":"blocked"}', now() - interval '60 minutes'),
  ('wo-worker', 'status', 'aaaaaaaa-0000-4000-8000-000000000072', '{"result":"waiting"}', now() - interval '60 minutes'),
  ('wo-worker', 'note', 'aaaaaaaa-0000-4000-8000-000000000072', '{"text":"Waiting on: the owner: trips and photos. Next: build the page"}', now() - interval '59 minutes'),
  ('wo-worker', 'status', 'aaaaaaaa-0000-4000-8000-000000000073', '{"result":"waiting"}', now() - interval '60 minutes'),
  ('wo-worker', 'note', 'aaaaaaaa-0000-4000-8000-000000000073', '{"text":"waiting on: the vendor reply, 2027-01-05"}', now() - interval '59 minutes');

select is((select kind from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000071'), 'none', 'a blocked task with no note has no reason');
select is((select kind from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000072'), 'owner', 'Waiting on: the owner is waiting on the owner');
select is((select next_step from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000072'), 'build the page', 'Next: is kept');
select is((select kind from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000073'), 'date', 'a date in the note makes it a date wait');
select is((select count(*)::int from public._waiting_rows() where title in ('Hidden blocked', 'Private one')), 0, 'private projects and tasks never appear');

-- the first check asks once; a second check changes nothing
select is((public.waiting_check())->>'asked', '1', 'one task with no reason is asked');
select is((select count(*)::int from public.events where actor = 'quorumplane' and task_id = 'aaaaaaaa-0000-4000-8000-000000000071'), 1, 'by one note on the task');
select is((public.waiting_check())->>'asked', '0', 'a second check asks nobody again');
select is((public.waiting_check())->>'to_chief', '0', 'and it is too early for the chief');
-- 31 minutes after the ask, the chief is told, once
update public.tasks set waiting_asked_at = now() - interval '31 minutes' where id = 'aaaaaaaa-0000-4000-8000-000000000071';
select is((public.waiting_check())->>'to_chief', '1', 'still no reason after the wait: it goes to the chief');
select is((public.waiting_check())->>'to_chief', '0', 'only once');

-- the chief, the standup and project_status read the same list
select is((public.waiting_on('cccccccc-0000-4000-8000-000000000076'))->'counts'->>'owner', '1', 'the chief sees the owner wait');
select throws_ok($$select public.waiting_on('cccccccc-0000-4000-8000-000000000077')$$, 'P0001', 'not_chief_of_staff', 'only the chief reads it');
select is((select p->>'status' from jsonb_array_elements(public.project_status('cccccccc-0000-4000-8000-000000000076')->'projects') p where p->>'project' = 'Test - Waiting'), 'waiting', 'a project with only waiting work is waiting, not idle');
select is((public._standup_page(now() - interval '1 day'))->'waiting_on'->>'total', '3', 'the standup carries the list');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select public.owner_waiting_on()$$, 'P0001', 'not_owner', 'only the owner reads it in the app');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
select is((public.owner_waiting_on())->>'total', '3', 'the owner sees three');
reset role;
reset role;
-- a bot is woken, leaves a ready task unclaimed and writes nothing: that is a wait with no reason too
insert into public.tasks (id, project_id, title, status, level, assigned_to, created_at) values
  ('aaaaaaaa-0000-4000-8000-000000000081', '11111111-0000-4000-8000-000000000076', 'Ready but untouched', 'next', 'project', 'wo-worker', now() - interval '3 hours'),
  ('aaaaaaaa-0000-4000-8000-000000000082', '11111111-0000-4000-8000-000000000076', 'Ready, bot not woken', 'next', 'project', 'wo-quiet', now() - interval '3 hours');
insert into public.bots (id, name, platform, role, oauth_client_id, lane_projects) values ('cccccccc-0000-4000-8000-000000000078', 'wo-quiet', 'claude', 'worker', 'wo-q', '{11111111-0000-4000-8000-000000000076}');
select is((select count(*)::int from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000081'), 0, 'a ready task before any wake is not waiting');
insert into public.bot_wake (bot_id, secret_id) values ('cccccccc-0000-4000-8000-000000000077', gen_random_uuid());
insert into public.wake_log (bot_id, at, waiting, http_status, ok) values ('cccccccc-0000-4000-8000-000000000077', now() - interval '45 minutes', 1, 200, true);
select is((select kind from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000081'), 'none', 'woken 45 minutes ago, nothing written, task unclaimed: no reason given');
select is((select count(*)::int from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000082'), 0, 'a bot that was never woken is not blamed');
select ok((public.waiting_check())->>'asked' = '1', 'the check asks that bot once');
insert into public.events (actor, kind, payload) values ('wo-worker', 'refused', '{"tool":"add_note","code":"out_of_lane"}');
select is((select kind from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000081'), 'none', 'a refused call does not count as working');
insert into public.events (actor, kind, task_id, payload) values ('wo-worker', 'note', 'aaaaaaaa-0000-4000-8000-000000000081', '{"text":"Waiting on: the owner: photos. Next: build the page"}');
select is((select kind from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000081'), null::text, 'once the bot writes on the board it is no longer counted as silent');
select * from finish();
rollback;
