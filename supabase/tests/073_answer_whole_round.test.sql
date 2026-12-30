-- The exact round trip: a worker files a task, the chief moves it to another project's bot, that bot answers in several notes, the owner
-- signs off with a line. The asker reads every note, the sign-off apart, and my_brief says an answer came back. Nothing hidden is shown.
begin;
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(9);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000f7', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own73@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000f7');
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name, private) values
  ('99999999-0000-4000-8000-0000000000f7', 'An Asking P', false), ('99999999-0000-4000-8000-0000000000f8', 'An Doing P', false), ('99999999-0000-4000-8000-0000000000f9', 'An Closed P', true);
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000f7', 'an-asker', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000f7'::uuid], 'an-a'),
  ('cccccccc-0000-4000-8000-0000000000f8', 'an-doer', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000f8'::uuid], 'an-d'),
  ('cccccccc-0000-4000-8000-0000000000f9', 'an-chief', 'grok', 'chief_of_staff', '{}', 'an-c'),
  ('cccccccc-0000-4000-8000-0000000000fa', 'an-other', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000f7'::uuid], 'an-o');
select public.create_task('cccccccc-0000-4000-8000-0000000000f7', '99999999-0000-4000-8000-0000000000f7', 'An question for the doing project', 'Ids only');
select public.update_task('cccccccc-0000-4000-8000-0000000000f9', (select id from public.tasks where title = 'An question for the doing project'), '{"project_id":"99999999-0000-4000-8000-0000000000f8","owner_bot":"an-doer","status":"next","done_test":"Notes answer it"}'::jsonb);
select public.claim_task('cccccccc-0000-4000-8000-0000000000f8', (select id from public.tasks where title = 'An question for the doing project'));
select public.add_note('cccccccc-0000-4000-8000-0000000000f8', (select id from public.tasks where title = 'An question for the doing project'), 'First: blue');
select public.add_note('cccccccc-0000-4000-8000-0000000000f8', (select id from public.tasks where title = 'An question for the doing project'), 'Second: green');
select public.add_note('cccccccc-0000-4000-8000-0000000000f8', (select id from public.tasks where title = 'An question for the doing project'), 'Third: red');
select public.set_status('cccccccc-0000-4000-8000-0000000000f8', (select id from public.tasks where title = 'An question for the doing project'), 'review');
select is(public.my_brief('cccccccc-0000-4000-8000-0000000000f7')->'answers_back'->>'count', null, 'before sign-off nothing is said to be answered');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000f7","role":"authenticated"}', true);
set local role authenticated;
select public.owner_review_task((select id from public.tasks where title = 'An question for the doing project'), 'approve', 'Signed off, thanks');
reset role;
create temp table brief73 on commit drop as select public.my_brief('cccccccc-0000-4000-8000-0000000000f7') as j;   -- an answer is shown in full once, so read the brief once
select is((select r->>'answer' from brief73, jsonb_array_elements(j->'my_requests') r where r->>'title' = 'An question for the doing project'), E'First: blue\n---\nSecond: green\n---\nThird: red', 'the asker reads all three notes, oldest first');
select is((select r->>'signoff' from brief73, jsonb_array_elements(j->'my_requests') r where r->>'title' = 'An question for the doing project'), 'Signed off, thanks', 'and the sign-off line apart');
select is((select (r->>'answer') like '%Signed off%' from brief73, jsonb_array_elements(j->'my_requests') r where r->>'title' = 'An question for the doing project'), false, 'the sign-off is not mixed into the answer');
select is((select (j->'answers_back'->>'count')::int from brief73), 1, 'my_brief says one request was answered');
select ok((select j->'answers_back'->>'say' from brief73) like '%my_requests%', 'in plain words that point at my_requests');
select is(public.my_brief('cccccccc-0000-4000-8000-0000000000fa')->'answers_back'->>'count', null, 'another bot is told nothing');
select throws_ok($$select public.get_task('cccccccc-0000-4000-8000-0000000000f7', (select id from public.tasks where title = 'An question for the doing project'))$$, 'P0001', null, 'the asker still cannot open the task');
-- a hidden task is not counted or shown
insert into public.tasks (project_id, title, level, status, owner, asked_by, completed_at) values
  ('99999999-0000-4000-8000-0000000000f9', 'An closed question', 'project', 'done', 'an-doer', 'an-asker', now());
select is(public.my_brief('cccccccc-0000-4000-8000-0000000000f7')->'answers_back'->>'count', null, 'a task in a private project is not counted (the visible answer was already read)');
select * from finish();
rollback;
