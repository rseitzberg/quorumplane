-- Suggested closings: the owner sees tasks a bot suggested closing, closes several at once, keeps one open, and undoes a close.
begin;
select plan(11);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own88@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000e2');
insert into public.tasks (id, title, status, level, kind, owner) values
  ('dddddddd-0000-4000-8000-0000000000a1', 'Sc one', 'next', 'personal', 'owner_todo', 'robert'),
  ('dddddddd-0000-4000-8000-0000000000a2', 'Sc two', 'next', 'personal', 'owner_todo', 'robert'),
  ('dddddddd-0000-4000-8000-0000000000a3', 'Sc three no note', 'next', 'personal', 'owner_todo', 'robert'),
  ('dddddddd-0000-4000-8000-0000000000a4', 'Sc four ordinary note', 'next', 'personal', 'owner_todo', 'robert');
insert into public.events (actor, kind, task_id, payload) values
  ('bot-x', 'note', 'dddddddd-0000-4000-8000-0000000000a1', '{"text":"Suggest closing: backup repo exists"}'),
  ('bot-x', 'note', 'dddddddd-0000-4000-8000-0000000000a2', '{"text":"Suggest closing: chosen already"}'),
  ('bot-x', 'note', 'dddddddd-0000-4000-8000-0000000000a4', '{"text":"just a note"}');
select throws_ok($$select public.owner_suggested_closings()$$, 'not_owner', 'only the owner can list suggestions');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000e2","role":"authenticated"}', true);
set local role authenticated;
select is(jsonb_array_length(public.owner_suggested_closings()), 2, 'two tasks carry a suggestion');
select is((select x->>'reason' from jsonb_array_elements(public.owner_suggested_closings()) x where x->>'title' = 'Sc one'), 'backup repo exists', 'the reason is the note without its prefix');
select is((select x->>'by' from jsonb_array_elements(public.owner_suggested_closings()) x where x->>'title' = 'Sc one'), 'bot-x', 'and says who suggested it');
select public.owner_decline_suggested('dddddddd-0000-4000-8000-0000000000a2');
select is(jsonb_array_length(public.owner_suggested_closings()), 1, 'keeping one open hides its suggestion');
reset role;
insert into public.events (actor, kind, task_id, payload) values ('bot-x', 'note', 'dddddddd-0000-4000-8000-0000000000a2', '{"text":"Suggest closing: still looks done"}');
set local role authenticated;
select is(jsonb_array_length(public.owner_suggested_closings()), 2, 'a newer suggestion shows it again');
select is(public.owner_close_suggested(array['dddddddd-0000-4000-8000-0000000000a1','dddddddd-0000-4000-8000-0000000000a3']::uuid[])->>'skipped', '1', 'a task with no suggestion is skipped, not closed');
reset role;
select is((select status from public.tasks where title = 'Sc one'), 'done', 'the suggested task is done');
select is((select status from public.tasks where title = 'Sc three no note'), 'next', 'the other one is untouched');
set local role authenticated;
select public.owner_undo_complete('dddddddd-0000-4000-8000-0000000000a1');
reset role;
select is((select status from public.tasks where title = 'Sc one'), 'next', 'undo brings it back');
select ok((select count(*) from public.events where kind = 'owner_closed_suggested') = 1, 'the close is logged once');
select * from finish();
rollback;
