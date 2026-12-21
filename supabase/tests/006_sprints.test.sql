-- Database test (pgTAP): the sprint cycle and its rules.
begin;
select plan(9);

insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, state) values
  ('dddddddd-0000-4000-8000-000000000001', 'sp-focus', 'focus'),
  ('dddddddd-0000-4000-8000-000000000002', 'sp-open', 'open');
insert into public.bots (id, name, platform, role) values
  ('cccccccc-0000-4000-8000-0000000000c1', 'sp-cos', 'test', 'chief_of_staff'),
  ('cccccccc-0000-4000-8000-0000000000b1', 'sp-worker', 'test', 'worker');

-- rules for drafting
select throws_ok($$select public.propose_sprint('cccccccc-0000-4000-8000-0000000000b1', 'dddddddd-0000-4000-8000-000000000001', 'g', 7, '[]')$$,
  'P0001', 'not_chief_of_staff', 'a worker cannot propose a sprint');
select throws_ok($$select public.propose_sprint('cccccccc-0000-4000-8000-0000000000c1', 'dddddddd-0000-4000-8000-000000000002', 'g', 7, '[]')$$,
  'P0001', 'not_focus_project', 'sprints only run on focus projects');
select throws_ok($$select public.propose_sprint('cccccccc-0000-4000-8000-0000000000c1', 'dddddddd-0000-4000-8000-000000000001', 'g', 7, '[{"title":"a","done_test":"x"}]')$$,
  'P0001', 'task_count', 'a sprint needs 3 to 7 tasks');
select throws_ok($$select public.propose_sprint('cccccccc-0000-4000-8000-0000000000c1', 'dddddddd-0000-4000-8000-000000000001', 'g', 7,
  '[{"title":"a","done_test":"x"},{"title":"b","done_test":"x"},{"title":"c"}]')$$, 'P0001', 'done_test_required', 'every task needs a done test');

select public.propose_sprint('cccccccc-0000-4000-8000-0000000000c1', 'dddddddd-0000-4000-8000-000000000001', 'Ship the manual', 7,
  '[{"title":"a","done_test":"x"},{"title":"b","done_test":"y"},{"title":"c","done_test":"z"}]');
select is((select count(*) from public.tasks where status = 'someday' and sprint_id is not null), 3::bigint, 'draft tasks are not claimable before approval');

-- owner approves: tasks become next, sprint active
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.owner_decide_proposal((select id from public.proposals where kind = 'sprint'), true);
reset role;
select is((select count(*) from public.tasks where status = 'next' and sprint_id is not null), 3::bigint, 'approval makes the sprint tasks claimable');
select is((select state from public.sprints limit 1), 'active', 'the sprint is active');

-- one report per bot per sprint
select public.submit_sprint_report('cccccccc-0000-4000-8000-0000000000b1', (select id from public.sprints limit 1), '{}', 'n', null, 'l', null);
select throws_ok($$select public.submit_sprint_report('cccccccc-0000-4000-8000-0000000000b1', (select id from public.sprints limit 1), '{}', 'again', null, null, null)$$,
  'P0001', 'report_already_filed', 'one report per bot per sprint');

-- closing returns leftovers to next
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((select (public.owner_close_sprint((select id from public.sprints limit 1), 'smaller tasks'))->>'leftovers'), '3', 'closing the sprint returns the unfinished tasks');

select * from finish();
rollback;
