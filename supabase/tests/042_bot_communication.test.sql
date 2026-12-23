-- Needs-you items group, and the closing-suggestion note.
begin;
select plan(8);
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name) values ('99999999-0000-4000-8000-0000000000d1', 'Comms A');
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000d0', 'cm-conn', 'claude', 'worker', '{}', 'cm-c');
insert into public.bots (id, name, platform, role, lane_projects, parent_bot) values
  ('cccccccc-0000-4000-8000-0000000000d1', 'cm-a', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000d1'::uuid], 'cccccccc-0000-4000-8000-0000000000d0');
insert into public.tasks (id, project_id, title, status, owner, claimed_by, claim_expires) values
  ('dddddddd-0000-4000-8000-0000000000d1', '99999999-0000-4000-8000-0000000000d1', 'Start here', 'doing', 'cm-a', 'cm-a', now() + interval '1 day');
select is((public.flag_needs_human('cccccccc-0000-4000-8000-0000000000d1', 'dddddddd-0000-4000-8000-0000000000d1', '1. Check the drafts'))->>'merged', 'false', 'the first flag makes an item for the owner');
select is((public.flag_needs_human('cccccccc-0000-4000-8000-0000000000d1', 'dddddddd-0000-4000-8000-0000000000d1', '2. Review the plan'))->>'merged', 'true', 'a second flag on the same task joins it');
select is((select count(*) from public.tasks where needs_human and source_task = 'dddddddd-0000-4000-8000-0000000000d1')::int, 1, 'so the owner gets one item');
select ok((select details from public.tasks where needs_human and source_task = 'dddddddd-0000-4000-8000-0000000000d1') like '1. Check the drafts%2. Review the plan', 'with both questions in it');
select is((select status from public.tasks where id = 'dddddddd-0000-4000-8000-0000000000d1'), 'waiting', 'and the task waits');
select throws_ok($$select public.flag_needs_human('cccccccc-0000-4000-8000-0000000000d1', 'dddddddd-0000-4000-8000-0000000000d1', repeat('x', 2001))$$, 'P0001', 'note_size', 'a flag has a size limit');
insert into public.tasks (id, project_id, title, status, owner) values ('dddddddd-0000-4000-8000-0000000000e1', '99999999-0000-4000-8000-0000000000d1', 'Owner task', 'next', 'robert');
select lives_ok($$select public.add_note('cccccccc-0000-4000-8000-0000000000d1', 'dddddddd-0000-4000-8000-0000000000e1', 'Suggest closing: done already')$$, 'a bot may suggest closing a task with a note');
select is((select status from public.tasks where id = 'dddddddd-0000-4000-8000-0000000000e1'), 'next', 'and the task stays as it was');
select * from finish();
rollback;
