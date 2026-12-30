-- Snooze: only the owner can snooze their own task; the due date and status do not change; a due snooze is handed out once;
-- a private task comes back without its title; finishing a task clears its snooze. (made-up data)
begin;
select plan(17);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, private) values ('dddddddd-0000-4000-8000-0000000000f1', 'Snooze secret', true);
insert into public.tasks (id, title, level, status, owner, due) values
  ('eeeeeeee-0000-4000-8000-0000000000a1', 'Call the agencies', 'personal', 'next', 'robert', current_date),
  ('eeeeeeee-0000-4000-8000-0000000000a2', 'Hidden thing', 'personal', 'next', 'robert', current_date),
  ('eeeeeeee-0000-4000-8000-0000000000a3', 'A bot task', 'project', 'next', null, current_date);
update public.tasks set private = true where id = 'eeeeeeee-0000-4000-8000-0000000000a2';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_snooze_task('eeeeeeee-0000-4000-8000-0000000000a1', now() + interval '1 day')$$, 'P0001', 'not_owner', 'a non-owner cannot snooze');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.owner_snooze_task('eeeeeeee-0000-4000-8000-0000000000a1', now() - interval '1 minute')$$, 'P0001', 'snooze_time', 'a time in the past is refused');
select throws_ok($$select public.owner_snooze_task('eeeeeeee-0000-4000-8000-0000000000a1', now() + interval '2 years')$$, 'P0001', 'snooze_time', 'more than about a year away is refused');
select throws_ok($$select public.owner_snooze_task('eeeeeeee-0000-4000-8000-0000000000a3', now() + interval '1 day')$$, 'P0001', 'task_not_found', 'a project task of a bot cannot be snoozed');
select lives_ok($$select public.owner_snooze_task('eeeeeeee-0000-4000-8000-0000000000a1', now() + interval '2 days')$$, 'the owner snoozes a task');
select is((select due from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000a1'), current_date, 'the due date did not change');
select is((select status from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000a1'), 'next', 'the status did not change');
select lives_ok($$select public.owner_snooze_task('eeeeeeee-0000-4000-8000-0000000000a2', now() + interval '2 days')$$, 'a private task can be snoozed too');
select lives_ok($$select public.owner_unsnooze_task('eeeeeeee-0000-4000-8000-0000000000a2')$$, 'the owner ends a snooze early');
reset role;
-- the time comes for the first task
update public.tasks set snoozed_until = now() - interval '1 minute' where id = 'eeeeeeee-0000-4000-8000-0000000000a1';
select is((select jsonb_array_length(public.snooze_due())), 1, 'a snooze whose time has come is handed out');
select is((select jsonb_array_length(public.snooze_due())), 0, 'and only once');
-- a private task is announced without its title
update public.tasks set snoozed_until = now() - interval '1 minute', snooze_alerted_at = null where id = 'eeeeeeee-0000-4000-8000-0000000000a2';
select is((select public.snooze_due()->0->'title'), 'null'::jsonb, 'a private task comes back without its title');
-- finishing clears a snooze
update public.tasks set snoozed_until = now() + interval '1 day' where id = 'eeeeeeee-0000-4000-8000-0000000000a1';
update public.tasks set status = 'done', completed_at = now() where id = 'eeeeeeee-0000-4000-8000-0000000000a1';
select is((select snoozed_until from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000a1'), null, 'a finished task has no snooze');
-- the standup and project_status leave a snoozed task out of what is due
insert into public.tasks (id, title, level, status, owner, due) values ('eeeeeeee-0000-4000-8000-0000000000a4', 'Due and snoozed', 'personal', 'next', 'robert', current_date);
insert into public.bots (id, name, platform, role, token_hash) values ('cccccccc-0000-4000-8000-0000000000c1', 'snz-chief', 'grok', 'chief_of_staff', 'snz1');
select ok(position('Due and snoozed' in (public.project_status('cccccccc-0000-4000-8000-0000000000c1')->'owner_next'->>'own_tasks_due')) > 0, 'project_status lists a due task');
update public.tasks set snoozed_until = now() + interval '1 day' where id = 'eeeeeeee-0000-4000-8000-0000000000a4';
select ok(position('Due and snoozed' in (public.project_status('cccccccc-0000-4000-8000-0000000000c1')->'owner_next'->>'own_tasks_due')) = 0, 'project_status leaves it out while it is snoozed');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select ok(position('Due and snoozed' in (public.owner_standup()->'yours'->>'due')) = 0, 'the standup leaves it out while it is snoozed');
reset role;
select throws_ok($$set local role anon; select public.snooze_due()$$, '42501', null, 'logged-out calls cannot read due snoozes');
select * from finish();
rollback;
