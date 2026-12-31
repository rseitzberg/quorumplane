-- The catch-up count for pings to the chief of staff: questions for the owner and work in review that arrived after the last ping
-- of that kind (made-up data).
begin;
delete from public.notify_state;
-- The seed data has its own task in review, which would be counted too once it is a minute old. Set it aside for this test.
update public.tasks set status = 'done', completed_at = now() where status = 'review' or needs_human;
select plan(8);
insert into public.projects (id, name, state, private) values ('dddddddd-0000-4000-8000-0000000000e1', 'pc-proj', 'focus', false), ('dddddddd-0000-4000-8000-0000000000e2', 'pc-private', 'focus', true);
insert into public.tasks (id, title, project_id, status, level, needs_human, ask_kind, owner, kind, created_at) values
  ('eeeeeeee-0000-4000-8000-0000000000e1', 'Needs you: a', 'dddddddd-0000-4000-8000-0000000000e1', 'inbox', 'personal', true, 'information', 'robert', 'needs_human', now() - interval '5 minutes'),
  ('eeeeeeee-0000-4000-8000-0000000000e2', 'Needs you: b', 'dddddddd-0000-4000-8000-0000000000e1', 'inbox', 'personal', true, 'information', 'robert', 'needs_human', now() - interval '10 seconds'),
  ('eeeeeeee-0000-4000-8000-0000000000e3', 'Needs you: hidden', 'dddddddd-0000-4000-8000-0000000000e2', 'inbox', 'personal', true, 'information', 'robert', 'needs_human', now() - interval '5 minutes');
insert into public.tasks (id, title, project_id, status, level, owner, updated_at) values
  ('eeeeeeee-0000-4000-8000-0000000000e4', 'in review', 'dddddddd-0000-4000-8000-0000000000e1', 'review', 'project', 'bot-x', now() - interval '5 minutes');
select is((public.ping_catchup()->>'needs')::int, 1, 'one question older than a minute is waiting (the newer one is left to its own ping, the private one is never counted)');
select is((public.ping_catchup()->>'review')::int, 1, 'one task in review');
select is((public.ping_catchup(0)->>'needs')::int, 2, 'with no margin both public questions count');
insert into public.notify_state (key, at) values ('grok-needs', now() - interval '2 minutes');
select is((public.ping_catchup()->>'needs')::int, 0, 'once a ping went out after it arrived, it is not counted again');
select is((public.ping_catchup(0)->>'needs')::int, 1, 'but one that arrived after that ping is');
insert into public.notify_state (key, at) values ('grok-review', now());
select is((public.ping_catchup()->>'review')::int, 0, 'review work is covered by a later review ping');
update public.tasks set status = 'done', completed_at = now() where id = 'eeeeeeee-0000-4000-8000-0000000000e2';
select is((public.ping_catchup(0)->>'needs')::int, 0, 'an answered question is not counted');
set local role anon;
select throws_ok($$select public.ping_catchup()$$, '42501', null, 'a stranger cannot call it');
select * from finish();
rollback;
