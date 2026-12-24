-- Tasks a project bot proposes: the chief sees them, is reminded, the owner is told after a day, and sorting one wakes the bot (made-up data).
begin;
select plan(13);
delete from public.notify_state;
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000d1', 'pt-proj', 'focus');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000d1', 'pt-chief', 'grok', 'chief_of_staff', '{}'),
  ('cccccccc-0000-4000-8000-0000000000d2', 'pt-worker', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000d1'::uuid]);
insert into public.bot_wake (bot_id, secret_id, daily_cap) values ('cccccccc-0000-4000-8000-0000000000d2', gen_random_uuid(), 5);
set local role service_role;
select public.create_task('cccccccc-0000-4000-8000-0000000000d2', 'dddddddd-0000-4000-8000-0000000000d1', 'Phase 1: convert the manual');
select public.create_task('cccccccc-0000-4000-8000-0000000000d2', 'dddddddd-0000-4000-8000-0000000000d1', 'Phase 2: index');
select is((public.my_brief('cccccccc-0000-4000-8000-0000000000d1')->'proposed_tasks'->>'count')::int, 2, 'the chief''s brief lists the two proposed tasks');
select is(public.my_brief('cccccccc-0000-4000-8000-0000000000d1')->'proposed_tasks'->'tasks'->0->>'proposed_by', 'pt-worker', 'and who proposed them');
select is(public.my_brief('cccccccc-0000-4000-8000-0000000000d2')->'proposed_tasks', null, 'a worker does not get the list');
reset role;
update public.tasks set created_at = now() - interval '5 minutes' where title like 'Phase %';
select is((public.ping_catchup()->>'tasks')::int, 2, 'the catch-up counts them');
select is((select pending_since from public.bot_wake), null, 'proposing queues no wake for the proposer');
set local role service_role;
select is((public.sort_reminders()->>'remind')::int, 0, 'no reminder before an hour');
reset role;
update public.tasks set created_at = now() - interval '90 minutes' where title like 'Phase %';
set local role service_role;
select is((public.sort_reminders()->>'remind')::int, 2, 'one reminder after an hour');
select is((public.sort_reminders()->>'remind')::int, 0, 'only once');
reset role;
update public.tasks set created_at = now() - interval '26 hours' where title like 'Phase %';
set local role service_role;
select is((public.sort_reminders()->>'escalated')::int, 1, 'after a day one quiet item appears for the owner');
select is((public.sort_reminders()->>'escalated')::int, 0, 'not repeated');
reset role;
select is((select owner_only from public.tasks where title = 'Tasks waiting to be sorted: pt-proj'), true, 'that item is owner-only, so the chief does not "answer" it');
-- sorting wakes the bot
set local role service_role;
select public.update_task('cccccccc-0000-4000-8000-0000000000d1', (select id from public.tasks where title like 'Phase 1%'), '{"owner_bot":"pt-worker","done_test":"converted file exists","status":"next"}'::jsonb);
reset role;
select is((select assigned_to from public.tasks where title like 'Phase 1%'), 'pt-worker', 'sorting with owner_bot also assigns it');
select is((select pending_since is not null from public.bot_wake), true, 'and the project is woken');
select * from finish();
rollback;
