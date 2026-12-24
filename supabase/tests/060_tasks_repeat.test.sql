-- Unsorted proposed tasks are pinged again every 6 hours, not before (made-up data).
begin;
select plan(4);
delete from public.notify_state;
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000fb', 'tr-proj', 'focus');
insert into public.tasks (title, project_id, status, level, kind, owner, created_at) values
  ('tr one', 'dddddddd-0000-4000-8000-0000000000fb', 'inbox', 'project', 'proposed', 'tr-bot', now() - interval '3 hours'),
  ('tr two', 'dddddddd-0000-4000-8000-0000000000fb', 'inbox', 'project', 'proposed', 'tr-bot', now() - interval '30 minutes');
set local role service_role;
select is(public.tasks_repeat(6), 2 - 1, 'with no earlier ping, the task older than an hour counts');
reset role;
insert into public.notify_state (key, at) values ('grok-tasks', now() - interval '2 hours');
set local role service_role;
select is(public.tasks_repeat(6), 0, 'two hours after a ping, nothing is repeated');
reset role;
update public.notify_state set at = now() - interval '7 hours' where key = 'grok-tasks';
set local role service_role;
select is(public.tasks_repeat(6), 1, 'seven hours after, the unsorted task is pinged again');
reset role;
update public.tasks set status = 'next' where title = 'tr one';
set local role service_role;
select is(public.tasks_repeat(6), 0, 'a sorted task is not pinged');
select * from finish();
rollback;
