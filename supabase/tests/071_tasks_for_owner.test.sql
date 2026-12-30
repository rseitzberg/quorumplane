-- Tasks for the owner: a bot files one onto the owner's own list, the chief and the owner can move existing ones, finishing wakes the asker,
-- and no bot can claim, see as available or sort such a task (made-up data).
begin;
select plan(29);
delete from public.notify_state;
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000e1', 'fo-proj', 'focus'), ('dddddddd-0000-4000-8000-0000000000e2', 'fo-other', 'focus');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'fo-chief', 'grok', 'chief_of_staff', '{}'),
  ('cccccccc-0000-4000-8000-0000000000e2', 'fo-worker', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000e1'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000e3', 'fo-other', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000e2'::uuid]);
insert into public.bot_wake (bot_id, secret_id, daily_cap) values ('cccccccc-0000-4000-8000-0000000000e2', gen_random_uuid(), 5);
alter table public.tasks disable trigger tasks_owner_named;   -- so the older state below can be set up
-- two older tasks a bot filed for itself, with the owner's name in the title
insert into public.tasks (id, project_id, title, kind, level, status, owner) values
  ('eeeeeeee-0000-4000-8000-0000000000a1', 'dddddddd-0000-4000-8000-0000000000e1', 'Robert: call the bank', 'proposed', 'project', 'inbox', 'fo-worker'),
  ('eeeeeeee-0000-4000-8000-0000000000a2', 'dddddddd-0000-4000-8000-0000000000e1', 'Robert: sign the form', 'proposed', 'project', 'inbox', 'fo-worker'),
  ('eeeeeeee-0000-4000-8000-0000000000a3', 'dddddddd-0000-4000-8000-0000000000e1', 'Robert: file the receipt', 'proposed', 'project', 'inbox', 'fo-worker'),
  ('eeeeeeee-0000-4000-8000-0000000000a4', 'dddddddd-0000-4000-8000-0000000000e1', 'Robert: busy one', 'proposed', 'project', 'doing', 'fo-worker'),
  -- the live state: sorted to next with the owner's name on it
  ('eeeeeeee-0000-4000-8000-0000000000a5', 'dddddddd-0000-4000-8000-0000000000e1', 'Robert: renew the licence', 'planned', 'project', 'next', 'robert');
insert into public.events (actor, kind, task_id, payload) values ('fo-worker', 'create_task', 'eeeeeeee-0000-4000-8000-0000000000a5', '{}');
alter table public.tasks enable trigger tasks_owner_named;

set local role service_role;
-- a bot files a task for the owner
select public.create_task('cccccccc-0000-4000-8000-0000000000e2', 'dddddddd-0000-4000-8000-0000000000e1', 'Phone the agency', 'Say hello', null, null, null, null, true);
select is((select level || '/' || owner || '/' || status || '/' || kind from public.tasks where title = 'Phone the agency'), 'personal/robert/inbox/owner_todo', 'it lands on the owner''s own list');
select is((select asked_by from public.tasks where title = 'Phone the agency'), 'fo-worker', 'labelled with the bot that asked');
select is((select project_id from public.tasks where title = 'Phone the agency'), 'dddddddd-0000-4000-8000-0000000000e1'::uuid, 'and the project');
select is((select assigned_to from public.tasks where title = 'Phone the agency'), null, 'assigned to no bot');
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000e2', 'dddddddd-0000-4000-8000-0000000000e2', 'Elsewhere', null, null, null, null, null, true)$$, 'P0001', 'out_of_lane', 'a bot still files only in its own projects');
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000e1', 'dddddddd-0000-4000-8000-0000000000e1', 'Mixed', null, 'fo-worker', null, null, null, true)$$, 'P0001', 'for_owner_alone', 'the chief fields cannot be mixed in');
select is(public.create_task('cccccccc-0000-4000-8000-0000000000e2', 'dddddddd-0000-4000-8000-0000000000e1', 'Plain proposal')->>'for_owner', null, 'an ordinary call still proposes a project task');
select is((select level from public.tasks where title = 'Plain proposal'), 'project', 'unchanged');
-- no bot can take it
select is((select count(*)::int from public.tasks t where t.id in (select (x->>'id')::uuid from jsonb_array_elements(public.my_brief('cccccccc-0000-4000-8000-0000000000e2')->'available') x)), 0, 'it is not available work');
select is(jsonb_array_length(public.my_brief('cccccccc-0000-4000-8000-0000000000e2')->'my_requests') >= 1, true, 'the asking bot sees it under my_requests');
select is((select count(*)::int from jsonb_array_elements(public.my_brief('cccccccc-0000-4000-8000-0000000000e1')->'inbox'->'tasks') x where x->>'title' = 'Phone the agency'), 0, 'the chief''s Inbox does not list it');
reset role;
update public.tasks set status = 'next' where title = 'Phone the agency';
set local role service_role;
select throws_ok($$select public.claim_task('cccccccc-0000-4000-8000-0000000000e2', (select id from public.tasks where title = 'Phone the agency'))$$, 'P0001', 'not_claimable', 'even moved to next, no bot can claim it');
select is((select count(*)::int from jsonb_array_elements(public.my_brief('cccccccc-0000-4000-8000-0000000000e2')->'available') x where x->>'title' = 'Phone the agency'), 0, 'nor see it as available');
reset role;
select is((select pending_since from public.bot_wake), null, 'nobody was woken by the filing');

-- the owner's name on a task makes it the owner's, by itself (the backfill and the trigger)
reset role;
insert into public.tasks (id, project_id, title, kind, level, status, owner) values ('eeeeeeee-0000-4000-8000-0000000000a6', 'dddddddd-0000-4000-8000-0000000000e1', 'Named later', 'proposed', 'project', 'inbox', 'fo-worker');
update public.tasks set owner = 'robert' where id = 'eeeeeeee-0000-4000-8000-0000000000a6';
select is((select level || '/' || kind from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000a6'), 'personal/owner_todo', 'naming the owner on a task moves it to the owner''s list');
insert into public.tasks (id, project_id, title, level, status, owner, assigned_to) values ('eeeeeeee-0000-4000-8000-0000000000a7', 'dddddddd-0000-4000-8000-0000000000e1', 'Handed to a bot', 'project', 'next', 'robert', 'fo-worker');
select is((select level from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000a7'), 'project', 'a task assigned to a bot stays a bot task');
-- a task in next with the owner's name is not available work and cannot be claimed
set local role service_role;
select is((select count(*)::int from jsonb_array_elements(public.my_brief('cccccccc-0000-4000-8000-0000000000e2')->'available') x where x->>'title' like 'Robert:%'), 0, 'a next task owned by the owner is not available to a bot');
select throws_ok($$select public.claim_task('cccccccc-0000-4000-8000-0000000000e2', 'eeeeeeee-0000-4000-8000-0000000000a5')$$, 'P0001', 'not_claimable', 'and cannot be claimed');
reset role;
-- the chief moves an old task
set local role service_role;
select public.update_task('cccccccc-0000-4000-8000-0000000000e1', 'eeeeeeee-0000-4000-8000-0000000000a1', '{"for_owner":true}');
select is((select level || '/' || owner || '/' || asked_by from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000a1'), 'personal/robert/fo-worker', 'the chief moves a task: owner''s list, asking bot kept');
select throws_ok($$select public.update_task('cccccccc-0000-4000-8000-0000000000e1', 'eeeeeeee-0000-4000-8000-0000000000a4', '{"for_owner":true}')$$, 'P0001', 'task_in_progress', 'a task a bot is working on is not moved');
select throws_ok($$select public.update_task('cccccccc-0000-4000-8000-0000000000e2', 'eeeeeeee-0000-4000-8000-0000000000a2', '{"for_owner":true}')$$, 'P0001', null, 'a worker cannot move tasks');
reset role;

-- the owner moves many at once, cutting the prefix
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((select public.owner_take_tasks(array['eeeeeeee-0000-4000-8000-0000000000a5']::uuid[], 'Robert:')->>'moved'), '1', 'the owner moves a next task that carries the owner''s name');
select is((select asked_by || '/' || status || '/' || title from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000a5'), 'fo-worker/next/Renew the licence', 'the asker is found from its trail');
select is((public.owner_take_tasks(array['eeeeeeee-0000-4000-8000-0000000000a2', 'eeeeeeee-0000-4000-8000-0000000000a3', 'eeeeeeee-0000-4000-8000-0000000000a4', 'eeeeeeee-0000-4000-8000-0000000000a1']::uuid[], 'Robert:'))::text,
  '{"moved": 2, "skipped": {"already_yours": 1, "task_in_progress": 1}}', 'the owner moves two, the others are skipped with a reason');
select is((select title from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000a2'), 'Sign the form', 'the prefix is cut');
select is((select asked_by from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000a3'), 'fo-worker', 'and the asking bot kept');
-- finishing with a line wakes the asker, and the line reaches it
select public.owner_complete_task((select id from public.tasks where title = 'Phone the agency'), 'Done, they say yes');
reset role;
select is((select pending_since is not null from public.bot_wake), true, 'finishing it wakes the bot that asked');
set local role service_role;
select is((select x->>'answer' from jsonb_array_elements(public.my_brief('cccccccc-0000-4000-8000-0000000000e2')->'my_requests') x where x->>'title' = 'Phone the agency'), 'Answer: Done, they say yes', 'and its line comes back as the answer');
reset role;
-- the owner undoes the chief's move
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.owner_undo_sort('eeeeeeee-0000-4000-8000-0000000000a1');
select is((select level || '/' || owner from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000a1'), 'project/fo-worker', 'undoing a move puts the task back with the bot');
select * from finish();
rollback;
