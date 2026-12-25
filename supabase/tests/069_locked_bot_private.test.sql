-- A locked project bot sees and works on its own PRIVATE project's tasks; nobody else does, and the usual exceptions stay hidden.
begin;
select plan(16);
insert into public.bots (id, name, platform, role, lane_projects, token_hash) values
  ('cccccccc-0000-4000-8000-0000000000f1', 'lb-conn', 'claude', 'worker', '{}', 'h-lb-conn'),
  ('cccccccc-0000-4000-8000-0000000000f2', 'lb-chief', 'grok', 'chief_of_staff', '{}', 'h-lb-chief');
update public.bots set paused = true where role = 'chief_of_staff' and name <> 'lb-chief';
insert into public.projects (id, name, state, private) values
  ('dddddddd-0000-4000-8000-0000000000f1', 'lb-Health private', 'open', true),
  ('dddddddd-0000-4000-8000-0000000000f2', 'lb-recover vault', 'open', true),
  ('dddddddd-0000-4000-8000-0000000000f3', 'lb-Open project', 'open', false);
select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000f1', 'lb-locked', 'worker', array['dddddddd-0000-4000-8000-0000000000f1','dddddddd-0000-4000-8000-0000000000f2']::uuid[]);
select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000f1', 'lb-plain', 'worker', array['dddddddd-0000-4000-8000-0000000000f1']::uuid[]);
select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000f1', 'lb-other', 'worker', array['dddddddd-0000-4000-8000-0000000000f3']::uuid[]);
update public.bots set key_required = true where name = 'lb-locked';
insert into public.tasks (id, project_id, title, status) values
  ('eeeeeeee-0000-4000-8000-0000000000f1', 'dddddddd-0000-4000-8000-0000000000f1', 'lb ordinary task', 'next'),
  ('eeeeeeee-0000-4000-8000-0000000000f5', 'dddddddd-0000-4000-8000-0000000000f1', 'lb recovery codes', 'next'),
  ('eeeeeeee-0000-4000-8000-0000000000f6', 'dddddddd-0000-4000-8000-0000000000f2', 'lb task in a recovery project', 'next');
insert into public.tasks (id, project_id, title, status, private) values
  ('eeeeeeee-0000-4000-8000-0000000000f2', 'dddddddd-0000-4000-8000-0000000000f1', 'lb hand-marked private', 'next', true);
insert into public.tasks (id, project_id, parent_id, title, status) values
  ('eeeeeeee-0000-4000-8000-0000000000f3', 'dddddddd-0000-4000-8000-0000000000f1', 'eeeeeeee-0000-4000-8000-0000000000f2', 'lb child of the private one', 'next'),
  ('eeeeeeee-0000-4000-8000-0000000000f4', 'dddddddd-0000-4000-8000-0000000000f1', 'eeeeeeee-0000-4000-8000-0000000000f1', 'lb child of the ordinary one', 'next');
create temp table b as select name, id from public.bots where name like 'lb-%';
grant all on b to public;
select is((public.get_task((select id from b where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f1')->'task'->>'title'), 'lb ordinary task', 'the locked bot reads a task of its own private project');
select lives_ok($$select public.claim_task((select id from b where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f1')$$, 'and works on it');
select ok((select count(*) from jsonb_array_elements(public.list_tasks((select id from b where name = 'lb-locked'))) x where x->>'title' = 'lb child of the ordinary one') = 1, 'its task list shows the private project''s tasks');
select ok(exists (select 1 from jsonb_array_elements(public.list_projects((select id from b where name = 'lb-locked'))) x where x->>'name' = 'lb-Health private'), 'and its project list names the project');
select throws_ok($$select public.get_task((select id from b where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f2')$$, 'P0001', 'task_not_found', 'a task Robert marked private by hand stays hidden even from it');
select throws_ok($$select public.get_task((select id from b where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f3')$$, 'P0001', null, 'and so does a task under a hand-marked private one');
select throws_ok($$select public.get_task((select id from b where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f5')$$, 'P0001', null, 'a recovery-named task stays hidden');
select throws_ok($$select public.get_task((select id from b where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f6')$$, 'P0001', null, 'a task in a recovery-named project stays hidden');
select throws_ok($$select public.get_task((select id from b where name = 'lb-plain'), 'eeeeeeee-0000-4000-8000-0000000000f1')$$, 'P0001', 'task_not_found', 'an unlocked bot with the same lane sees nothing');
select throws_ok($$select public.get_task((select id from b where name = 'lb-chief'), 'eeeeeeee-0000-4000-8000-0000000000f1')$$, 'P0001', 'task_not_found', 'the chief of staff sees nothing');
select throws_ok($$select public.get_task((select id from b where name = 'lb-other'), 'eeeeeeee-0000-4000-8000-0000000000f1')$$, 'P0001', null, 'a bot of another project sees nothing');
select ok(not exists (select 1 from jsonb_array_elements(public.list_tasks((select id from b where name = 'lb-chief'), null, null, 200)) x where x->>'title' like 'lb %'), 'the chief''s task list holds none of them');
select ok(not exists (select 1 from jsonb_array_elements(public.my_brief((select id from b where name = 'lb-chief'))->'avail') x where x->>'title' like 'lb %'), 'the chief''s brief shows none of them');
select ok(public.my_brief((select id from b where name = 'lb-locked'))::text like '%lb ordinary task%' or public.my_brief((select id from b where name = 'lb-locked'))::text like '%lb child of the ordinary one%', 'the locked bot''s own brief lists its work');
select lives_ok($$select public.add_note((select id from b where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f1', 'a note')$$, 'it can add a note');
update public.bots set key_required = false where name = 'lb-locked';
select throws_ok($$select public.get_task((select id from b where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f1')$$, 'P0001', 'task_not_found', 'taking the lock off hides the project again at once');
select * from finish();
rollback;
