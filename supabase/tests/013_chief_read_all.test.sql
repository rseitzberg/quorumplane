-- Chief of staff reads every project (not recovery) but cannot change its own lane.
begin;
select plan(6);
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
select throws_ok($$select public.get_task('cccccccc-0000-4000-8000-0000000000f1', 'eeeeeeee-0000-4000-8000-0000000000f2')$$, 'P0001', 'out_of_lane', 'a recovery task cannot be opened');
select lives_ok($$select public.get_task('cccccccc-0000-4000-8000-0000000000f1', 'eeeeeeee-0000-4000-8000-0000000000f1')$$, 'an open task can be opened');
select is(public.list_tasks('cccccccc-0000-4000-8000-0000000000f2')::text, '[]', 'a worker with no lane still sees nothing');
select throws_ok($$select public.update_bot('cccccccc-0000-4000-8000-0000000000f1', 'cccccccc-0000-4000-8000-0000000000f1', '{"lane_projects":[]}')$$, 'P0001', 'status_path_refused', 'the chief of staff cannot change its own lane');
select * from finish();
rollback;
