-- The owner's "Tasks waiting to be sorted" item closes by itself once the project has no unsorted proposed task left (made-up data).
begin;
select plan(6);
delete from public.notify_state;
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000e1', 'cs-proj', 'focus');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'cs-chief', 'grok', 'chief_of_staff', '{}'),
  ('cccccccc-0000-4000-8000-0000000000e2', 'cs-worker', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000e1'::uuid]);
insert into public.bot_wake (bot_id, secret_id, daily_cap) values ('cccccccc-0000-4000-8000-0000000000e2', gen_random_uuid(), 5);
set local role service_role;
select public.create_task('cccccccc-0000-4000-8000-0000000000e2', 'dddddddd-0000-4000-8000-0000000000e1', 'Phase 1: first');
select public.create_task('cccccccc-0000-4000-8000-0000000000e2', 'dddddddd-0000-4000-8000-0000000000e1', 'Phase 2: second');
reset role;
update public.tasks set created_at = now() - interval '26 hours' where title like 'Phase %';
set local role service_role;
select is((public.sort_reminders()->>'escalated')::int, 1, 'after a day the item appears');
select is((public.sort_reminders()->>'escalated')::int, 0, 'once');
select public.update_task('cccccccc-0000-4000-8000-0000000000e1', (select id from public.tasks where title like 'Phase 1%'), '{"owner_bot":"cs-worker","done_test":"x exists","status":"next"}'::jsonb);
select public.sort_reminders();
select isnt((select status from public.tasks where title = 'Tasks waiting to be sorted: cs-proj'), 'done', 'one task still unsorted: the item stays');
select public.update_task('cccccccc-0000-4000-8000-0000000000e1', (select id from public.tasks where title like 'Phase 2%'), '{"owner_bot":"cs-worker","done_test":"y exists","status":"someday"}'::jsonb);
select public.sort_reminders();
select is((select status from public.tasks where title = 'Tasks waiting to be sorted: cs-proj'), 'done', 'the last one sorted: the item closes by itself');
select isnt((select completed_at from public.tasks where title = 'Tasks waiting to be sorted: cs-proj'), null, 'and is marked completed');
reset role;
select is(public._close_sort_items(), 0, 'nothing left to close');
select * from finish();
rollback;
