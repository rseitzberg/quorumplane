-- How a bot handles a comment: a comment wakes its bot; a bot passes one it should not handle to the chief of staff; one unseen for 2 hours
-- goes to the chief once; the chief sees what is handed to it; a bot can send only its own finished task back. (made-up data)
begin;
select plan(16);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000f2', 'ch-proj', 'focus'), ('dddddddd-0000-4000-8000-0000000000f3', 'ch-other', 'focus');
insert into public.bots (id, name, platform, role, token_hash, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'ch-quill', 'claude', 'worker', 'ch1', array['dddddddd-0000-4000-8000-0000000000f2'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000e2', 'ch-marlow', 'claude', 'worker', 'ch2', array['dddddddd-0000-4000-8000-0000000000f2'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000e3', 'ch-chief', 'grok', 'chief_of_staff', 'ch3', '{}');
insert into public.bot_wake (bot_id, secret_id) values ('cccccccc-0000-4000-8000-0000000000e1', gen_random_uuid());
insert into public.tasks (id, title, project_id, status, level, assigned_to, claimed_by, done_test, completed_at) values
  ('eeeeeeee-0000-4000-8000-0000000000e1', 'ch done task', 'dddddddd-0000-4000-8000-0000000000f2', 'done', 'project', 'ch-quill', 'ch-quill', 'x', now()),
  ('eeeeeeee-0000-4000-8000-0000000000e2', 'ch marlow task', 'dddddddd-0000-4000-8000-0000000000f2', 'done', 'project', 'ch-marlow', 'ch-marlow', 'x', now()),
  ('eeeeeeee-0000-4000-8000-0000000000e3', 'ch other project', 'dddddddd-0000-4000-8000-0000000000f3', 'done', 'project', 'ch-quill', 'ch-quill', 'x', now()),
  ('eeeeeeee-0000-4000-8000-0000000000e4', 'ch open task', 'dddddddd-0000-4000-8000-0000000000f2', 'next', 'project', 'ch-quill', null, 'x', null);
insert into public.events (id, actor, kind, payload) overriding system value values (910001, 'ch-quill', 'note', '{}'), (910002, 'ch-quill', 'note', '{}');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.owner_add_comment(910001, 'Please redo the second part');
select public.owner_add_comment(910002, 'What is the weather?');
reset role;
select is((select pending_since is not null from public.bot_wake), true, 'a comment queues a wake for its bot');
update public.bot_wake set pending_since = null, last_wake_at = now() - interval '3 hours';
select is(public.wake_leftovers(2), 1, 'an unread comment counts as waiting work, so the sweep queues the bot');
-- hand off
select throws_ok($$select public.hand_off_comment('cccccccc-0000-4000-8000-0000000000e2', (select id from public.comments where event_id = 910002), 'x')$$, 'P0001', 'comment_not_found', 'another bot cannot hand it off');
select throws_ok($$select public.hand_off_comment('cccccccc-0000-4000-8000-0000000000e3', (select id from public.comments where event_id = 910002), 'x')$$, 'P0001', 'comment_not_found', 'the chief cannot hand off a comment on another bot''s work');
select is((public.hand_off_comment('cccccccc-0000-4000-8000-0000000000e1', (select id from public.comments where event_id = 910002 and author = 'owner'), 'not about my work')->>'handed_to'), 'ch-chief', 'the bot passes it to the chief of staff');
select throws_ok($$select public.hand_off_comment('cccccccc-0000-4000-8000-0000000000e1', (select id from public.comments where event_id = 910002 and author = 'owner'), 'again')$$, 'P0001', 'already_handed_off', 'only once');
select is((select count(*)::int from public.comments where event_id = 910002 and author = 'ch-quill' and text like 'Passed to%'), 1, 'a one-line reply under the comment says it was passed on');
select is((public.my_brief('cccccccc-0000-4000-8000-0000000000e3')->'comments'->'handed_to_you'->'items'->0->>'for_bot'), 'ch-quill', 'the chief sees it in its brief');
select is(public.my_brief('cccccccc-0000-4000-8000-0000000000e3')->'comments'->'handed_to_you'->'items'->0->>'for_bot', null, 'and only once');
-- sweep
select is(public.comments_sweep(2), 0, 'a comment unseen for under 2 hours stays');
update public.comments set created_at = now() - interval '3 hours' where event_id = 910001 and author = 'owner';
select is(public.comments_sweep(2), 1, 'a comment unseen for 3 hours goes to the chief');
select is(public.comments_sweep(2), 0, 'and only once');
select is((public.my_brief('cccccccc-0000-4000-8000-0000000000e1')->'comments'->'items'->0->>'text'), 'Please redo the second part', 'the owning bot still gets it');
-- reopen
select throws_ok($$select public.reopen_task('cccccccc-0000-4000-8000-0000000000e1', 'eeeeeeee-0000-4000-8000-0000000000e2')$$, 'P0001', 'not_your_task', 'a bot cannot send back another bot''s task');
select throws_ok($$select public.reopen_task('cccccccc-0000-4000-8000-0000000000e1', 'eeeeeeee-0000-4000-8000-0000000000e3')$$, 'P0001', 'out_of_lane', 'nor one outside its lane');
select lives_ok($$select public.reopen_task('cccccccc-0000-4000-8000-0000000000e1', 'eeeeeeee-0000-4000-8000-0000000000e1', 'owner wants more')$$, 'a bot sends its own finished task back');
select * from finish();
rollback;
