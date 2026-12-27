-- Who asked, requests that are not about a task, and the owner's answer reaching the bot.
begin;
select plan(17);
insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own43@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000f1');
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.projects (id, name) values ('99999999-0000-4000-8000-0000000000f1', 'Req P'), ('99999999-0000-4000-8000-0000000000f2', 'Other P');
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values ('cccccccc-0000-4000-8000-0000000000f0', 'rq-conn', 'claude', 'worker', '{}', 'rq-c');
insert into public.bots (id, name, platform, role, lane_projects, parent_bot) values
  ('cccccccc-0000-4000-8000-0000000000f1', 'rq-a', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000f1'::uuid], 'cccccccc-0000-4000-8000-0000000000f0'),
  ('cccccccc-0000-4000-8000-0000000000f2', 'rq-b', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000f2'::uuid], 'cccccccc-0000-4000-8000-0000000000f0');
insert into public.tasks (id, project_id, title, level, status, owner) values
  ('dddddddd-0000-4000-8000-0000000000f1', '99999999-0000-4000-8000-0000000000f1', 'Waiting task', 'project', 'next', 'rq-a'),
  ('dddddddd-0000-4000-8000-0000000000f2', '99999999-0000-4000-8000-0000000000f1', 'Idle task', 'project', 'next', 'rq-a');
select public.claim_task('cccccccc-0000-4000-8000-0000000000f1', 'dddddddd-0000-4000-8000-0000000000f1');
-- asked_by is the acting project bot
select public.flag_needs_human('cccccccc-0000-4000-8000-0000000000f1', 'dddddddd-0000-4000-8000-0000000000f1', 'Which edition?');
select public.flag_needs_human('cccccccc-0000-4000-8000-0000000000f1', 'dddddddd-0000-4000-8000-0000000000f2', 'Which colour?');
select is((select asked_by from public.tasks where needs_human and source_task = 'dddddddd-0000-4000-8000-0000000000f1'), 'rq-a', 'a needs-you item records the project bot that asked');
-- a request that is not about a task
select is((public.ask_owner('cccccccc-0000-4000-8000-0000000000f1', '1. Pick a weekly hours limit', 'Weekly hours', '99999999-0000-4000-8000-0000000000f1')->>'merged'), 'false', 'a bot can ask about something that is not a task');
select is((public.ask_owner('cccccccc-0000-4000-8000-0000000000f1', '2. And a start date', null, '99999999-0000-4000-8000-0000000000f1')->>'merged'), 'true', 'related questions join the open request');
select is((select count(*) from public.tasks where needs_human and source_task is null and asked_by = 'rq-a')::int, 1, 'one item for the owner');
select is((select title from public.tasks where needs_human and source_task is null), 'Needs you: Weekly hours', 'with the title the bot gave');
select throws_ok($$select public.ask_owner('cccccccc-0000-4000-8000-0000000000f1', 'x', null, '99999999-0000-4000-8000-0000000000f2')$$, 'P0001', 'out_of_lane', 'a bot cannot ask in a project outside its lane');
select is((select asked_by from public.tasks where needs_human and source_task is null), 'rq-a', 'a general request records who asked');
select is(jsonb_array_length(public.my_brief('cccccccc-0000-4000-8000-0000000000f1')->'my_requests'), 3, 'my_brief lists the bot''s own requests');
select is(jsonb_array_length(public.my_brief('cccccccc-0000-4000-8000-0000000000f2')->'my_requests'), 0, 'and not another bot''s');
-- the owner answers
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
set local role authenticated;
select public.owner_complete_task((select id from public.tasks where needs_human and source_task = 'dddddddd-0000-4000-8000-0000000000f1'), 'The paperback');
select public.owner_complete_task((select id from public.tasks where needs_human and source_task = 'dddddddd-0000-4000-8000-0000000000f2'), 'Blue');
select public.owner_complete_task((select id from public.tasks where needs_human and source_task is null), '20 hours, from Monday');
reset role;
select is((select status from public.tasks where id = 'dddddddd-0000-4000-8000-0000000000f1'), 'next', 'a waiting task returns to next after the answer');
select is((public._latest_note('dddddddd-0000-4000-8000-0000000000f1'))->>'text', 'Answer: The paperback', 'with the answer on it');
select is((public._latest_note('dddddddd-0000-4000-8000-0000000000f2'))->>'text', 'Answer: Blue', 'an answer reaches a task that was not waiting too');
create temp table brief43 on commit drop as select public.my_brief('cccccccc-0000-4000-8000-0000000000f1') as j;   -- an answer is shown in full once, so read the brief once
select ok((select r->>'answer' from brief43, jsonb_array_elements(j->'my_requests') r where r->>'title' = 'Needs you: Weekly hours') = 'Answer: 20 hours, from Monday', 'the answer to a general request shows in my_brief');
select ok((select r->>'answer' from brief43, jsonb_array_elements(j->'my_requests') r where r->>'about_task' = 'dddddddd-0000-4000-8000-0000000000f1') = 'Answer: The paperback', 'and so does the answer to a task request');
select is((select count(*) from public.proposals where status = 'approved')::int, 0, 'an answer never approves anything');
select is((select payload->>'trust' from public.events where task_id = 'dddddddd-0000-4000-8000-0000000000f2' and kind = 'note' order by id desc limit 1), 'owner', 'it is a note marked as the owner''s words (data)');
select is((select count(*) from information_schema.columns where table_name = 'tasks' and column_name = 'asked_by')::int, 1, 'asked_by is a column the screen can read');
select * from finish();
rollback;
