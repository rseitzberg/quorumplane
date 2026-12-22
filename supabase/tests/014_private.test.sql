-- Private tasks and projects: invisible to every bot, the chief of staff included, enforced in the database.
begin;
select plan(23);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, private) values
  ('dddddddd-0000-4000-8000-0000000000a1', 'pv-open', false),
  ('dddddddd-0000-4000-8000-0000000000a2', 'pv-secret', true),
  ('dddddddd-0000-4000-8000-0000000000a3', 'Personal - Recovery', false);
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000a1', 'pv-worker', 'test', 'worker',
     array['dddddddd-0000-4000-8000-0000000000a1'::uuid, 'dddddddd-0000-4000-8000-0000000000a2'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000a2', 'pv-chief', 'test', 'chief_of_staff', '{}');
insert into public.tasks (id, project_id, title, status, private, level, needs_human) values
  ('eeeeeeee-0000-4000-8000-0000000000a1', 'dddddddd-0000-4000-8000-0000000000a1', 'visible task', 'next', false, 'project', false),
  ('eeeeeeee-0000-4000-8000-0000000000a2', 'dddddddd-0000-4000-8000-0000000000a1', 'private task', 'next', true, 'project', false),
  ('eeeeeeee-0000-4000-8000-0000000000a3', 'dddddddd-0000-4000-8000-0000000000a2', 'task in private project', 'next', false, 'project', false),
  ('eeeeeeee-0000-4000-8000-0000000000a4', null, 'shared personal task', 'inbox', false, 'personal', false),
  ('eeeeeeee-0000-4000-8000-0000000000a5', null, 'private personal task', 'inbox', true, 'personal', false),
  ('eeeeeeee-0000-4000-8000-0000000000a6', null, 'recovery codes', 'inbox', false, 'personal', false),
  ('eeeeeeee-0000-4000-8000-0000000000a7', 'dddddddd-0000-4000-8000-0000000000a1', 'private blocked', 'blocked', true, 'project', false),
  ('eeeeeeee-0000-4000-8000-0000000000a8', 'dddddddd-0000-4000-8000-0000000000a1', 'private needs me', 'inbox', true, 'personal', true);

-- lists
select ok(public.list_tasks('cccccccc-0000-4000-8000-0000000000a1')::text like '%visible task%'
      and public.list_tasks('cccccccc-0000-4000-8000-0000000000a1')::text not like '%private%', 'a worker sees only the non-private task');
select ok(public.list_tasks('cccccccc-0000-4000-8000-0000000000a2')::text like '%shared personal task%', 'the chief of staff sees a non-private personal task');
select ok(public.list_tasks('cccccccc-0000-4000-8000-0000000000a2')::text not like '%private%' and public.list_tasks('cccccccc-0000-4000-8000-0000000000a2')::text not like '%recovery%',
          'the chief never sees a private task, a private project, or a recovery item');
-- by id
select throws_ok($$select public.get_task('cccccccc-0000-4000-8000-0000000000a1', 'eeeeeeee-0000-4000-8000-0000000000a2')$$, 'P0001', 'task_not_found', 'a worker cannot open a private task');
select throws_ok($$select public.get_task('cccccccc-0000-4000-8000-0000000000a2', 'eeeeeeee-0000-4000-8000-0000000000a2')$$, 'P0001', 'task_not_found', 'neither can the chief of staff');
select throws_ok($$select public.get_task('cccccccc-0000-4000-8000-0000000000a2', 'eeeeeeee-0000-4000-8000-0000000000a3')$$, 'P0001', 'task_not_found', 'a task in a private project is private');
select throws_ok($$select public.claim_task('cccccccc-0000-4000-8000-0000000000a1', 'eeeeeeee-0000-4000-8000-0000000000a2')$$, 'P0001', 'task_not_found', 'a private task cannot be claimed');
select throws_ok($$select public.add_note('cccccccc-0000-4000-8000-0000000000a1', 'eeeeeeee-0000-4000-8000-0000000000a3', 'hi')$$, 'P0001', 'task_not_found', 'nor given a note, even by a bot whose lane lists the private project');
select throws_ok($$select public.flag_needs_human('cccccccc-0000-4000-8000-0000000000a1', 'eeeeeeee-0000-4000-8000-0000000000a2', 'q')$$, 'P0001', 'task_not_found', 'nor flagged');
select throws_ok($$select public.update_task('cccccccc-0000-4000-8000-0000000000a2', 'eeeeeeee-0000-4000-8000-0000000000a5', '{"title":"x"}')$$, 'P0001', 'task_not_found', 'the chief cannot edit a private personal task');
select throws_ok($$select public.get_task('cccccccc-0000-4000-8000-0000000000a2', 'eeeeeeee-0000-4000-8000-0000000000a6')$$, 'P0001', 'out_of_lane', 'the chief cannot open a recovery-titled personal task');
-- briefs, counts, alerts
select ok(public.my_brief('cccccccc-0000-4000-8000-0000000000a1')::text not like '%private%', 'the brief never lists a private task');
select ok(public.brief_facts('cccccccc-0000-4000-8000-0000000000a2')::text not like '%private%', 'the daily-brief facts leave private items out');
select is(public.review_overdue(), 0, 'overdue counts leave private items out');
select throws_ok($$select public.log_entry('cccccccc-0000-4000-8000-0000000000a1', 'dddddddd-0000-4000-8000-0000000000a2', 'job_log', 't', '{}')$$, 'P0001', 'out_of_lane', 'no record can be filed in a private project');
select is((public.ping_context('eeeeeeee-0000-4000-8000-0000000000a2', null)->>'hidden')::boolean, true, 'no alert is sent for a private task');
select is((public.ping_context('eeeeeeee-0000-4000-8000-0000000000a1', null)->>'hidden')::boolean, false, 'but there is for a normal one');
-- later privacy hides the past
select public.add_note('cccccccc-0000-4000-8000-0000000000a1', 'eeeeeeee-0000-4000-8000-0000000000a1', 'earlier note');
select ok(public.get_task('cccccccc-0000-4000-8000-0000000000a1', 'eeeeeeee-0000-4000-8000-0000000000a1')::text like '%earlier note%', 'a note is visible while the task is open');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_update_task('eeeeeeee-0000-4000-8000-0000000000a1', '{"private":true}')$$, 'P0001', 'not_owner', 'only the owner can make something private');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.owner_update_task('eeeeeeee-0000-4000-8000-0000000000a1', '{"private":true}')$$, 'the owner makes it private later');
reset role;
select throws_ok($$select public.get_task('cccccccc-0000-4000-8000-0000000000a1', 'eeeeeeee-0000-4000-8000-0000000000a1')$$, 'P0001', 'task_not_found', 'its past notes and activity are now hidden from bots');
-- the public demo
insert into public.deployment_settings (key, value) values ('environment', 'demo') on conflict (key) do nothing;
insert into public.deployment_settings (key, value) values ('public_read', 'true') on conflict (key) do update set value = 'true';
set local role anon;
select is((select count(*)::int from public.tasks where title like 'private%' or title = 'task in private project'), 0, 'a public visitor on the demo never sees private rows');
select is((select count(*)::int from public.projects where name = 'pv-secret'), 0, 'nor a private project');
reset role;
select * from finish();
rollback;
