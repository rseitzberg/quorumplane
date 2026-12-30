-- A long answer from the doing bot is cut at 8000 characters and says so.
begin;
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(4);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000fb', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own74@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000fb');
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name) values
  ('99999999-0000-4000-8000-0000000000fb', 'Ac Asking P'), ('99999999-0000-4000-8000-0000000000fc', 'Ac Doing P');
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000fb', 'ac-asker', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000fb'::uuid], 'ac-a'),
  ('cccccccc-0000-4000-8000-0000000000fc', 'ac-doer', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000fc'::uuid], 'ac-d'),
  ('cccccccc-0000-4000-8000-0000000000fd', 'ac-chief', 'grok', 'chief_of_staff', '{}', 'ac-c');
select public.create_task('cccccccc-0000-4000-8000-0000000000fb', '99999999-0000-4000-8000-0000000000fb', 'Ac long question', 'Ids only');
select public.update_task('cccccccc-0000-4000-8000-0000000000fd', (select id from public.tasks where title = 'Ac long question'), '{"project_id":"99999999-0000-4000-8000-0000000000fc","owner_bot":"ac-doer","status":"next","done_test":"Notes answer it"}'::jsonb);
select public.claim_task('cccccccc-0000-4000-8000-0000000000fc', (select id from public.tasks where title = 'Ac long question'));
select public.add_note('cccccccc-0000-4000-8000-0000000000fc', (select id from public.tasks where title = 'Ac long question'), 'A' || repeat('a', 1999));
select public.add_note('cccccccc-0000-4000-8000-0000000000fc', (select id from public.tasks where title = 'Ac long question'), 'B' || repeat('b', 1999));
select public.add_note('cccccccc-0000-4000-8000-0000000000fc', (select id from public.tasks where title = 'Ac long question'), 'C' || repeat('c', 1999));
select public.add_note('cccccccc-0000-4000-8000-0000000000fc', (select id from public.tasks where title = 'Ac long question'), 'D' || repeat('d', 1999));
select public.add_note('cccccccc-0000-4000-8000-0000000000fc', (select id from public.tasks where title = 'Ac long question'), 'E' || repeat('e', 1999));
select public.set_status('cccccccc-0000-4000-8000-0000000000fc', (select id from public.tasks where title = 'Ac long question'), 'review');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000fb","role":"authenticated"}', true);
set local role authenticated;
select public.owner_review_task((select id from public.tasks where title = 'Ac long question'), 'approve', null);
reset role;
create temp table ans on commit drop as select public._done_answer((select id from public.tasks where title = 'Ac long question')) as a;   -- the brief shows only a snippet (migration 231400); the whole round is what get_task and the cap work on
select ok((select a from ans) like 'Aaaa%', 'the answer starts with the first note');
select ok((select a from ans) like '%Answer cut at 8000 characters%', 'and says plainly that it was cut and how to get the rest');
select ok((select length(a) from ans) < 8300, 'it stays near 8000 characters');
select ok((select a from ans) not like '%eeee%', 'the last note did not fit');
select * from finish();
rollback;
