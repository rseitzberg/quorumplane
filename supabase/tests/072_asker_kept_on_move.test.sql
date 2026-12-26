-- The chief of staff moves a worker's task to another project: the worker stays the asker, is woken when it is done, and reads the
-- answer on that one task. Private tasks stay closed. Only the chief can set or clear the asker.
begin;
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(13);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own72@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000e1');
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name, private) values
  ('99999999-0000-4000-8000-0000000000e1', 'Ak Asking P', false), ('99999999-0000-4000-8000-0000000000e2', 'Ak Doing P', false), ('99999999-0000-4000-8000-0000000000e3', 'Ak Closed P', true);
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'ak-asker', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000e1'::uuid], 'ak-a'),
  ('cccccccc-0000-4000-8000-0000000000e2', 'ak-doer', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000e2'::uuid], 'ak-d'),
  ('cccccccc-0000-4000-8000-0000000000e3', 'ak-chief', 'grok', 'chief_of_staff', '{}', 'ak-c'),
  ('cccccccc-0000-4000-8000-0000000000e4', 'ak-other', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000e1'::uuid], 'ak-o');
insert into public.bot_wake (bot_id, secret_id, daily_cap) values ('cccccccc-0000-4000-8000-0000000000e1', gen_random_uuid(), 6);
-- the worker files a task in its own project
select public.create_task('cccccccc-0000-4000-8000-0000000000e1', '99999999-0000-4000-8000-0000000000e1', 'Ak question for the other project', 'Ids only');
select throws_ok($$select public.update_task('cccccccc-0000-4000-8000-0000000000e1', (select id from public.tasks where title = 'Ak question for the other project'), '{"asked_by_bot":"ak-other"}'::jsonb)$$, 'P0001', null, 'a worker cannot set the asker');
-- the chief moves and assigns it
select lives_ok($$select public.update_task('cccccccc-0000-4000-8000-0000000000e3', (select id from public.tasks where title = 'Ak question for the other project'), '{"project_id":"99999999-0000-4000-8000-0000000000e2","owner_bot":"ak-doer","status":"next","done_test":"A note answers it"}'::jsonb)$$, 'the chief moves it to the other project');
select is((select asked_by from public.tasks where title = 'Ak question for the other project'), 'ak-asker', 'the worker that filed it is kept as the asker');
select throws_ok($$select public.update_task('cccccccc-0000-4000-8000-0000000000e3', (select id from public.tasks where title = 'Ak question for the other project'), '{"asked_by_bot":"ak-nobody"}'::jsonb)$$, 'P0001', 'unknown_bot', 'an unknown asker is refused');
select lives_ok($$select public.update_task('cccccccc-0000-4000-8000-0000000000e3', (select id from public.tasks where title = 'Ak question for the other project'), '{"asked_by_bot":"ak-other"}'::jsonb)$$, 'the chief can change the asker');
select is((select asked_by from public.tasks where title = 'Ak question for the other project'), 'ak-other', 'and it changed');
select public.update_task('cccccccc-0000-4000-8000-0000000000e3', (select id from public.tasks where title = 'Ak question for the other project'), '{"asked_by_bot":"ak-asker"}'::jsonb);
-- the doer answers
select public.claim_task('cccccccc-0000-4000-8000-0000000000e2', (select id from public.tasks where title = 'Ak question for the other project'));
select public.add_note('cccccccc-0000-4000-8000-0000000000e2', (select id from public.tasks where title = 'Ak question for the other project'), 'The answer is blue');
select public.set_status('cccccccc-0000-4000-8000-0000000000e2', (select id from public.tasks where title = 'Ak question for the other project'), 'review');
select is((select pending_since is null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000e1'), true, 'the asker is not woken at review');
select is((select r->>'answer' from jsonb_array_elements(public.my_brief('cccccccc-0000-4000-8000-0000000000e1')->'my_requests') r where r->>'title' = 'Ak question for the other project'), null, 'before sign-off the asker sees no answer');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
set local role authenticated;
select public.owner_review_task((select id from public.tasks where title = 'Ak question for the other project'), 'approve', null);
reset role;
select is((select pending_since is not null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000e1'), true, 'the asker is woken when the owner signs it off');
select is((select r->>'answer' from jsonb_array_elements(public.my_brief('cccccccc-0000-4000-8000-0000000000e1')->'my_requests') r where r->>'title' = 'Ak question for the other project'), 'The answer is blue', 'the asker reads the answer in my_brief');
select throws_ok($$select public.get_task('cccccccc-0000-4000-8000-0000000000e1', (select id from public.tasks where title = 'Ak question for the other project'))$$, 'P0001', null, 'but cannot open the task or anything else in the other project');
select is(jsonb_array_length(public.my_brief('cccccccc-0000-4000-8000-0000000000e4')->'my_requests'), 0, 'another bot sees nothing');
-- a task in a private project, or marked private, is never listed
insert into public.tasks (project_id, title, level, status, owner, asked_by) values
  ('99999999-0000-4000-8000-0000000000e3', 'Ak closed question', 'project', 'review', 'ak-doer', 'ak-asker');
insert into public.tasks (project_id, title, level, status, owner, asked_by, private) values
  ('99999999-0000-4000-8000-0000000000e2', 'Ak hand private question', 'project', 'review', 'ak-doer', 'ak-asker', true);
select is((select count(*)::int from jsonb_array_elements(public.my_brief('cccccccc-0000-4000-8000-0000000000e1')->'my_requests') r where r->>'title' like 'Ak closed%' or r->>'title' like 'Ak hand private%'), 0, 'a private project or a private task is never listed');
select * from finish();
rollback;
