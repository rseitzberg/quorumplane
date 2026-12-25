-- Chief of staff reads every project (not recovery) but cannot change its own lane.
begin;
select plan(13);
insert into public.projects (id, name) values
  ('dddddddd-0000-4000-8000-0000000000f1', 'cr-open'),
  ('dddddddd-0000-4000-8000-0000000000f2', 'Personal - Recovery');
insert into public.tasks (id, project_id, title, status) values
  ('eeeeeeee-0000-4000-8000-0000000000f1', 'dddddddd-0000-4000-8000-0000000000f1', 'open task', 'next'),
  ('eeeeeeee-0000-4000-8000-0000000000f2', 'dddddddd-0000-4000-8000-0000000000f2', 'recovery task', 'next');
insert into public.bots (id, name, platform, role) values
  ('cccccccc-0000-4000-8000-0000000000f1', 'cr-cos', 'test', 'chief_of_staff'),
  ('cccccccc-0000-4000-8000-0000000000f2', 'cr-worker', 'test', 'worker');

select ok(public.list_tasks('cccccccc-0000-4000-8000-0000000000f1')::text like '%open task%', 'the chief of staff lists tasks outside any lane');
select ok(public.list_tasks('cccccccc-0000-4000-8000-0000000000f1')::text not like '%recovery task%', 'recovery tasks are never listed');
select throws_ok($$select public.get_task('cccccccc-0000-4000-8000-0000000000f1', 'eeeeeeee-0000-4000-8000-0000000000f2')$$, 'P0001', 'task_not_found', 'a recovery task cannot be opened');
select lives_ok($$select public.get_task('cccccccc-0000-4000-8000-0000000000f1', 'eeeeeeee-0000-4000-8000-0000000000f1')$$, 'an open task can be opened');
select is(public.list_tasks('cccccccc-0000-4000-8000-0000000000f2')::text, '[]', 'a worker with no lane still sees nothing');
select throws_ok($$select public.update_bot('cccccccc-0000-4000-8000-0000000000f1', 'cccccccc-0000-4000-8000-0000000000f1', '{"lane_projects":[]}')$$, 'P0001', 'cannot_change_own_role_or_lane', 'the chief of staff cannot change its own lane');
select lives_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000f1', 'dddddddd-0000-4000-8000-0000000000f1', 'chief made', null)$$, 'the chief of staff creates a task in any project');
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000f1', 'dddddddd-0000-4000-8000-0000000000f2', 'x', null)$$, 'P0001', 'out_of_lane', 'but not in a recovery project');
select lives_ok($$select public.update_task('cccccccc-0000-4000-8000-0000000000f1', 'eeeeeeee-0000-4000-8000-0000000000f1', '{"owner_bot":"cr-worker","priority":3,"title":"renamed"}')$$, 'it edits and assigns a task');
select is((select owner from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000f1'), 'cr-worker', 'the assignment took');
select throws_ok($$select public.update_task('cccccccc-0000-4000-8000-0000000000f1', 'eeeeeeee-0000-4000-8000-0000000000f1', '{"status":"done"}')$$, 'P0001', 'status_change_not_allowed_here', 'it cannot mark work done this way');
select throws_ok($$select public.update_task('cccccccc-0000-4000-8000-0000000000f2', 'eeeeeeee-0000-4000-8000-0000000000f1', '{"title":"x"}')$$, 'P0001', 'not_chief_of_staff', 'a worker cannot use the chief tools');
select throws_ok($$select public.update_bot('cccccccc-0000-4000-8000-0000000000f1', 'cccccccc-0000-4000-8000-0000000000f1', '{"role":"worker"}')$$, 'P0001', 'cannot_change_own_role_or_lane', 'it cannot change its own role either');
select * from finish();
rollback;
