-- A wait on another project files the request for the chief of staff: once, never for private projects, never in a chain.
begin;
select plan(13);
update public.tasks set status = 'done' where status in ('blocked', 'waiting', 'next', 'doing') or needs_human;
insert into public.projects (id, name, private) values
  ('11111111-0000-4000-8000-000000000101', 'Test - Asking', false),
  ('11111111-0000-4000-8000-000000000102', 'Test - Answering (Nick)', false),
  ('11111111-0000-4000-8000-000000000103', 'Test - Closed Door', true);
insert into public.bots (id, name, platform, role, oauth_client_id, lane_projects)
  select 'cccccccc-0000-4000-8000-000000000101'::uuid, 'ho-asker', 'claude', 'worker', 'ho-asker', '{11111111-0000-4000-8000-000000000101}';
insert into public.tasks (id, project_id, title, status, level, created_at, updated_at) values
  ('aaaaaaaa-0000-4000-8000-000000000101', '11111111-0000-4000-8000-000000000101', 'Ship the page', 'blocked', 'project', now() - interval '3 hours', now() - interval '1 hour'),
  ('aaaaaaaa-0000-4000-8000-000000000102', '11111111-0000-4000-8000-000000000101', 'Secret wait', 'blocked', 'project', now() - interval '3 hours', now() - interval '1 hour'),
  ('aaaaaaaa-0000-4000-8000-000000000103', '11111111-0000-4000-8000-000000000101', 'Already asked', 'waiting', 'project', now() - interval '3 hours', now() - interval '1 hour');
insert into public.events (actor, kind, task_id, payload, at) values
  ('ho-asker', 'status', 'aaaaaaaa-0000-4000-8000-000000000101', '{"result":"blocked"}', now() - interval '30 minutes'),
  ('ho-asker', 'note', 'aaaaaaaa-0000-4000-8000-000000000101', '{"text":"Waiting on: Test - Answering, for the logo. Next: add it"}', now() - interval '29 minutes'),
  ('ho-asker', 'status', 'aaaaaaaa-0000-4000-8000-000000000102', '{"result":"blocked"}', now() - interval '30 minutes'),
  ('ho-asker', 'note', 'aaaaaaaa-0000-4000-8000-000000000102', '{"text":"Waiting on: project Test - Closed Door"}', now() - interval '29 minutes');

select is((select kind from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000101'), 'project', 'a note that names a project is a wait on another project');
select is(public._handoff_target('Test - Closed Door', null), null, 'a private project is never a target');
select is(public._handoff_target('Test - Answeringly', null), null, 'the name must end where the word ends');
select is((public.waiting_check())->>'handed', '1', 'one request is filed');
select is((select project_id::text || ' ' || status || ' ' || asked_by from public.tasks where id = (select handoff_task from public.tasks where id = 'aaaaaaaa-0000-4000-8000-000000000101')),
          '11111111-0000-4000-8000-000000000102 inbox ho-asker', 'in the other project inbox, asked by the waiting bot, not started');
select ok((select assigned_to is null and kind = 'proposed' from public.tasks where id = (select handoff_task from public.tasks where id = 'aaaaaaaa-0000-4000-8000-000000000101')), 'proposed and unassigned: the chief sorts it');
select ok((select public._waiting_item(w)->>'request_task' from public._waiting_rows() w where w.task_id = 'aaaaaaaa-0000-4000-8000-000000000101') is not null, 'the waiting item shows the request');
select is((public.waiting_check())->>'handed', '0', 'only once');
update public.tasks set status = 'done' where id = (select handoff_task from public.tasks where id = 'aaaaaaaa-0000-4000-8000-000000000101');
select is((public.waiting_check())->>'handed', '0', 'not filed again when the request is done and the task still waits');
-- the bot filed its own request: nothing more
insert into public.tasks (id, project_id, title, status, level) values ('aaaaaaaa-0000-4000-8000-000000000104', '11111111-0000-4000-8000-000000000101', 'Please Test - Answering make the icon', 'inbox', 'project');
insert into public.events (actor, kind, task_id, payload, at) values
  ('ho-asker', 'create_task', 'aaaaaaaa-0000-4000-8000-000000000104', '{}', now() - interval '20 minutes'),
  ('ho-asker', 'status', 'aaaaaaaa-0000-4000-8000-000000000103', '{"result":"waiting"}', now() - interval '30 minutes'),
  ('ho-asker', 'note', 'aaaaaaaa-0000-4000-8000-000000000103', '{"text":"Waiting on: another project: Test - Answering"}', now() - interval '29 minutes');
select is((public.waiting_check())->>'handed', '0', 'the bot asked itself, so nothing is filed');
-- no chains: the request itself waiting on a project files nothing
update public.tasks set status = 'blocked' where id = (select handoff_task from public.tasks where id = 'aaaaaaaa-0000-4000-8000-000000000101');
insert into public.events (actor, kind, task_id, payload, at)
  select 'ho-asker', k, handoff_task, p::jsonb, now() - interval '25 minutes' from public.tasks,
    (values ('status', '{"result":"blocked"}'), ('note', '{"text":"Waiting on: project Test - Asking"}')) v(k, p)
   where id = 'aaaaaaaa-0000-4000-8000-000000000101';
select is((public.waiting_check())->>'handed', '0', 'a filed request never files another');
select is((select count(*)::int from public.events where actor = 'quorumplane' and kind = 'create_task'), 1, 'one request in all');
select ok(not has_function_privilege('authenticated', 'public._waiting_handoffs()', 'execute') and not has_function_privilege('anon', 'public._handoff_target(text, uuid)', 'execute'), 'not callable from outside');
select * from finish();
rollback;
