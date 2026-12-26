-- Snooze, second step: a bot's question can be snoozed unless urgent (the bot's task is untouched), a Someday idea returns to the
-- Inbox when its snooze ends, and the alert kinds are right. (made-up data)
begin;
select plan(9);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.tasks (id, title, level, status, owner, needs_human, asked_by, priority) values
  ('eeeeeeee-0000-4000-8000-0000000000b1', 'Which supplier?', 'personal', 'inbox', 'robert', true, 'bot-x', 0),
  ('eeeeeeee-0000-4000-8000-0000000000b2', 'Urgent one', 'personal', 'inbox', 'robert', true, 'bot-x', 3),
  ('eeeeeeee-0000-4000-8000-0000000000b4', 'Due today ask', 'personal', 'inbox', 'robert', true, 'bot-x', 0);
update public.tasks set due = current_date where id = 'eeeeeeee-0000-4000-8000-0000000000b4';
insert into public.tasks (id, title, level, status, owner) values
  ('eeeeeeee-0000-4000-8000-0000000000b3', 'Learn to weld', 'personal', 'someday', 'robert');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.owner_snooze_task('eeeeeeee-0000-4000-8000-0000000000b1', now() + interval '3 hours')$$, 'a bot question can be snoozed');
select throws_ok($$select public.owner_snooze_task('eeeeeeee-0000-4000-8000-0000000000b2', now() + interval '3 hours')$$, 'P0001', 'urgent_not_snoozable', 'an urgent question cannot');
select throws_ok($$select public.owner_snooze_task('eeeeeeee-0000-4000-8000-0000000000b4', now() + interval '3 hours')$$, 'P0001', 'urgent_not_snoozable', 'a question due today cannot');
select lives_ok($$select public.owner_snooze_task('eeeeeeee-0000-4000-8000-0000000000b3', now() + interval '3 days')$$, 'a Someday idea can be snoozed');
reset role;
select is((select status from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000b1'), 'inbox', 'the question itself is untouched (the bot keeps waiting)');
update public.tasks set snoozed_until = now() - interval '1 minute' where id in ('eeeeeeee-0000-4000-8000-0000000000b1', 'eeeeeeee-0000-4000-8000-0000000000b3');
create temp table due as select jsonb_array_elements(public.snooze_due(10)) as j;
select is((select j->>'kind' from due where j->>'id' = 'eeeeeeee-0000-4000-8000-0000000000b1'), 'question', 'the question comes back as a question');
select is((select j->'title' from due where j->>'id' = 'eeeeeeee-0000-4000-8000-0000000000b1'), 'null'::jsonb, 'with none of the bot''s words');
select is((select j->>'kind' || ':' || (j->>'title') from due where j->>'id' = 'eeeeeeee-0000-4000-8000-0000000000b3'), 'idea:Learn to weld', 'the idea comes back as an idea');
select is((select status from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000b3'), 'inbox', 'and is back in the Inbox');
select * from finish();
rollback;
