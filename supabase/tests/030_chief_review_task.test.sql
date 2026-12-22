-- The chief of staff may sign off other bots' finished work, with a note, and nothing else.
begin;
select plan(15);
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-0000000000f1', 'cr-proj');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'cr-chief', 'grok', 'chief_of_staff', '{}'),
  ('cccccccc-0000-4000-8000-0000000000e2', 'cr-worker', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000f1'::uuid]);
insert into public.tasks (id, project_id, title, level, status, claimed_by, done_test, needs_human) values
  ('11111111-0000-4000-8000-0000000000c1', 'dddddddd-0000-4000-8000-0000000000f1', 'cr approve', 'project', 'review', 'cr-worker', 'file exists', false),
  ('11111111-0000-4000-8000-0000000000c2', 'dddddddd-0000-4000-8000-0000000000f1', 'cr send back', 'project', 'review', 'cr-worker', null, false),
  ('11111111-0000-4000-8000-0000000000c3', 'dddddddd-0000-4000-8000-0000000000f1', 'cr chiefs own', 'project', 'review', 'cr-chief', null, false),
  ('11111111-0000-4000-8000-0000000000c4', 'dddddddd-0000-4000-8000-0000000000f1', 'cr flagged', 'project', 'review', 'cr-worker', null, true),
  ('11111111-0000-4000-8000-0000000000c5', 'dddddddd-0000-4000-8000-0000000000f1', 'cr doing', 'project', 'doing', 'cr-worker', null, false);
insert into public.proposals (bot, title, body, kind) values ('cr-worker', 'cr spend', 'buy a thing', 'purchase');
select is((select jsonb_array_length(public.chief_review_queue())), 2, 'the queue lists review tasks of other bots, not the chief''s own or flagged ones');
select ok((public.my_brief('cccccccc-0000-4000-8000-0000000000e1') ? 'to_review'), 'the chief''s brief carries it');
select ok(not (public.my_brief('cccccccc-0000-4000-8000-0000000000e2') ? 'to_review'), 'a worker''s brief does not');
select throws_ok($$select public.review_task('cccccccc-0000-4000-8000-0000000000e2', '11111111-0000-4000-8000-0000000000c1', 'approve', 'looks fine to me')$$, 'P0001', 'not_chief_of_staff', 'a worker cannot sign off');
select throws_ok($$select public.review_task('cccccccc-0000-4000-8000-0000000000e1', '11111111-0000-4000-8000-0000000000c1', 'approve', '')$$, 'P0001', 'note_required', 'a note is required');
select throws_ok($$select public.review_task('cccccccc-0000-4000-8000-0000000000e1', '11111111-0000-4000-8000-0000000000c3', 'approve', 'my own work is fine')$$, 'P0001', 'own_task_refused', 'not its own task');
select throws_ok($$select public.review_task('cccccccc-0000-4000-8000-0000000000e1', '11111111-0000-4000-8000-0000000000c4', 'approve', 'flagged but fine')$$, 'P0001', 'needs_human_task', 'not a task flagged for Robert');
select throws_ok($$select public.review_task('cccccccc-0000-4000-8000-0000000000e1', '11111111-0000-4000-8000-0000000000c5', 'approve', 'still being worked on')$$, 'P0001', 'status_path_refused', 'only tasks in review');
select is((public.review_task('cccccccc-0000-4000-8000-0000000000e1', '11111111-0000-4000-8000-0000000000c1', 'approve', 'The file exists, done test met')->>'status'), 'done', 'approve moves it to done');
select is((public.review_task('cccccccc-0000-4000-8000-0000000000e1', '11111111-0000-4000-8000-0000000000c2', 'send_back', 'Add the date to the page')->>'status'), 'next', 'send back moves it to next');
select is((select count(*) from public.events where actor = 'cr-chief' and kind in ('chief_task_approved', 'chief_task_sent_back')), 2::bigint, 'both are logged as the chief');
select is((select payload->>'text' from public.events where actor = 'cr-chief' and kind = 'note' and task_id = '11111111-0000-4000-8000-0000000000c2'), 'Add the date to the page', 'the reason is a note on the task');
select is((select status from public.proposals where title = 'cr spend'), 'pending', 'a proposal is untouched: sign-off never approves one');
select is((select count(*) from public.events where kind like '%proposal%' and actor = 'cr-chief'), 0::bigint, 'and no proposal event is made');
select is((select claimed_by from public.tasks where id = '11111111-0000-4000-8000-0000000000c1'), 'cr-worker', 'the finishing bot stays on a done task so Robert can reopen it');
select * from finish();
rollback;
