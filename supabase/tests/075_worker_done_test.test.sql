-- A worker may suggest a done test when it files a task; owner, ready status and the asking bot stay with the chief, and each refusal names its field.
begin;
select plan(13);
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name) values ('99999999-0000-4000-8000-0000000000f1', 'Suggest P');
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000f1', 'sg-worker', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000f1'::uuid], 'sg-w'),
  ('cccccccc-0000-4000-8000-0000000000f2', 'sg-chief', 'grok', 'chief_of_staff', '{}', 'sg-c');
-- four tasks in a row, each with a suggested done test (a new project filing its first tasks)
do $$ begin for i in 1..4 loop perform public.create_task('cccccccc-0000-4000-8000-0000000000f1', '99999999-0000-4000-8000-0000000000f1', 'First task ' || i, 'details', null, 'The post is written ' || i); end loop; end $$;
select is((select count(*) from public.tasks where title like 'First task %')::int, 4, 'a project bot can file four tasks at once with done tests');
select is((select count(*) from public.tasks where title like 'First task %' and status = 'inbox' and kind = 'proposed' and assigned_to is null)::int, 4, 'they land unassigned in the inbox as proposals');
select is((select done_test from public.tasks where title = 'First task 2'), 'The post is written 2', 'the suggested done test is kept');
select lives_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000f1', '99999999-0000-4000-8000-0000000000f1', 'Explicit inbox', null, null, 'x', 'inbox')$$, 'status inbox spelled out is fine');
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000f1', '99999999-0000-4000-8000-0000000000f1', 'Assigned', null, 'sg-worker', 'x')$$, 'P0001', 'chief_only_owner_bot', 'assigning is refused and names owner_bot');
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000f1', '99999999-0000-4000-8000-0000000000f1', 'Ready', null, null, 'x', 'next')$$, 'P0001', 'chief_only_status', 'making it ready is refused and names status');
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000f1', '99999999-0000-4000-8000-0000000000f1', 'Asked', null, null, null, null, 'sg-chief')$$, 'P0001', 'chief_only_asked_by_bot', 'naming an asking bot is refused and names asked_by_bot');
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000f1', '99999999-0000-4000-8000-0000000000f1', 'Long', null, null, repeat('x', 1001))$$, 'P0001', 'note_size', 'a done test is still limited to 1000 characters');
select is((select count(*) from public.events where kind = 'create_task' and actor = 'sg-worker')::int, 5, 'only the five accepted tasks were created');
select is((select (t->>'suggested_done_test') from jsonb_array_elements(public._chief_proposed(10)->'tasks') t where t->>'title' = 'First task 3'), 'The post is written 3', 'the chief sees the suggested done test when sorting');
select ok((public._chief_proposed(10)->>'note') like '%suggested_done_test%', 'and is told it is only a suggestion');
select is((public.update_task('cccccccc-0000-4000-8000-0000000000f2', (select id from public.tasks where title = 'First task 1'), '{"done_test":"Approved version","owner_bot":"sg-worker","status":"next"}'::jsonb))->>'status', 'next', 'the chief confirms or changes it and sorts the task');
select is((select done_test from public.tasks where title = 'First task 1'), 'Approved version', 'the chief''s version replaces the suggestion');
select * from finish();
rollback;
