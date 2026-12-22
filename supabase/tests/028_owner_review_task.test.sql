-- The owner can approve, send back or reopen a bot's work; nobody else can; it is all logged.
begin;
select plan(14);
insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own2@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000a2');
insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-0000000000e1', 'rv-proj');
insert into public.tasks (id, project_id, title, level, status, claimed_by, done_test) values
  ('11111111-0000-4000-8000-0000000000a1', 'dddddddd-0000-4000-8000-0000000000e1', 'rv approve me', 'project', 'review', 'rv-bot', 'a file exists'),
  ('11111111-0000-4000-8000-0000000000a2', 'dddddddd-0000-4000-8000-0000000000e1', 'rv send me back', 'project', 'review', 'rv-bot', null),
  ('11111111-0000-4000-8000-0000000000a3', 'dddddddd-0000-4000-8000-0000000000e1', 'rv closed too early', 'project', 'done', 'rv-bot', null),
  ('11111111-0000-4000-8000-0000000000a4', 'dddddddd-0000-4000-8000-0000000000e1', 'rv not reviewed', 'project', 'doing', 'rv-bot', null),
  ('11111111-0000-4000-8000-0000000000a5', null, 'rv owners own task', 'personal', 'done', 'robert', null);
select throws_ok($$select public.owner_review_task('11111111-0000-4000-8000-0000000000a1', 'approve')$$, 'P0001', 'not_owner', 'only the owner can sign off');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
select is((public.owner_review_task('11111111-0000-4000-8000-0000000000a1', 'approve', 'looks good')->>'status'), 'done', 'approve moves review to done');
select is((public.owner_review_task('11111111-0000-4000-8000-0000000000a2', 'send_back', 'please add the date')->>'status'), 'next', 'send back puts it in next');
select is((public.owner_review_task('11111111-0000-4000-8000-0000000000a3', 'reopen')->>'status'), 'next', 'reopen puts a closed bot task back in next');
select throws_ok($$select public.owner_review_task('11111111-0000-4000-8000-0000000000a4', 'approve')$$, 'P0001', 'status_path_refused', 'a task still being worked on cannot be approved');
select throws_ok($$select public.owner_review_task('11111111-0000-4000-8000-0000000000a1', 'approve')$$, 'P0001', 'status_path_refused', 'nor one already done');
select throws_ok($$select public.owner_review_task('11111111-0000-4000-8000-0000000000a5', 'reopen')$$, 'P0001', 'status_path_refused', 'the owner''s own done tasks are not bot work to reopen');
select throws_ok($$select public.owner_review_task('11111111-0000-4000-8000-0000000000a2', 'explode')$$, 'P0001', 'status_path_refused', 'an unknown decision is refused');
reset role;
select is((select claimed_by from public.tasks where id = '11111111-0000-4000-8000-0000000000a2'), null, 'a sent-back task is free for a bot to claim again');
select is((select count(*) from public.events where actor = 'owner' and kind in ('owner_task_approved', 'owner_task_sent_back', 'owner_task_reopened')), 3::bigint, 'each decision is logged as the owner');
select is((select payload->>'text' from public.events where actor = 'owner' and kind = 'note' and task_id = '11111111-0000-4000-8000-0000000000a2'), 'please add the date', 'the comment becomes a note on the task');
select ok((select completed_at is not null from public.tasks where id = '11111111-0000-4000-8000-0000000000a1'), 'approval records when it was finished');
select ok((select completed_at is null from public.tasks where id = '11111111-0000-4000-8000-0000000000a3'), 'reopening clears it');
select is((select count(*) from public.events where task_id = '11111111-0000-4000-8000-0000000000a4'), 0::bigint, 'a refused call logs nothing');
select * from finish();
rollback;
