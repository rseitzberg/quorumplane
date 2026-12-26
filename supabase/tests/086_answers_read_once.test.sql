-- An answered request is shown in full once; after that only its id and title, and it no longer wakes the asker.
begin;
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(14);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000fe', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own84@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000fe');
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name) values
  ('99999999-0000-4000-8000-0000000000fe', 'Ro Asking P'), ('99999999-0000-4000-8000-0000000000ff', 'Ro Doing P');
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000fe', 'ro-asker', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000fe'::uuid], 'ro-a'),
  ('cccccccc-0000-4000-8000-0000000000ff', 'ro-doer', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000ff'::uuid], 'ro-d'),
  ('cccccccc-0000-4000-8000-0000000000fd', 'ro-chief', 'grok', 'chief_of_staff', '{}', 'ro-c');
select public.create_task('cccccccc-0000-4000-8000-0000000000fe', '99999999-0000-4000-8000-0000000000fe', 'Ro question', 'Ids only');
select public.update_task('cccccccc-0000-4000-8000-0000000000fd', (select id from public.tasks where title = 'Ro question'), '{"project_id":"99999999-0000-4000-8000-0000000000ff","owner_bot":"ro-doer","status":"next","done_test":"A note exists"}'::jsonb);
select public.claim_task('cccccccc-0000-4000-8000-0000000000ff', (select id from public.tasks where title = 'Ro question'));
select public.add_note('cccccccc-0000-4000-8000-0000000000ff', (select id from public.tasks where title = 'Ro question'), 'A' || repeat('a', 1999));
select public.set_status('cccccccc-0000-4000-8000-0000000000ff', (select id from public.tasks where title = 'Ro question'), 'review');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000fe","role":"authenticated"}', true);
set local role authenticated;
select public.owner_review_task((select id from public.tasks where title = 'Ro question'), 'approve', null);
reset role;
select ok((select answer_seen_at is null from public.tasks where title = 'Ro question'), 'an answer nobody has read is unread');
select ok((select count(*) from public.bots b where b.name = 'ro-asker' and public._wake_waiting(b, now() - interval '1 hour') >= 1) = 1, 'and it counts as waiting work for the asker');
create temp table b1 on commit drop as select public.my_brief('cccccccc-0000-4000-8000-0000000000fe') as j;
select is((select (j->'answers_back'->>'count')::int from b1), 1, 'the first brief says one answer came back');
select ok((select length(j->'my_requests'->0->>'answer') from b1) between 700 and 800, 'it shows the answer cut to 800 characters');
select ok((select (j->'my_requests'->0->>'more') is not null from b1), 'and says that get_task has the rest');
select ok((select answer_seen_at is not null from public.tasks where title = 'Ro question'), 'it is now marked as read');
create temp table b2 on commit drop as select public.my_brief('cccccccc-0000-4000-8000-0000000000fe') as j;
select is((select (j->'my_requests'->0->>'read')::boolean from b2), true, 'the second brief marks it read');
select ok((select (j->'my_requests'->0->>'answer') is null from b2), 'and carries no answer text');
select ok((select (j->'my_requests'->0->>'title') = 'Ro question' from b2), 'only its title and id');
select ok((select (j->'answers_back'->>'count') is null from b2), 'answers_back no longer mentions it');
select ok((select count(*) from public.bots b where b.name = 'ro-asker' and public._wake_waiting(b, now() - interval '1 hour') >= 1) = 0, 'a read answer no longer wakes the asker');
select ok((select j::text not like '%say on the board%' from b1), 'the brief does not ask the bot to report that it read an answer');
-- a request closed without any note from anyone else is not an answer and does not wake the asker
insert into public.tasks (project_id, title, level, status, owner, asked_by, completed_at) values
  ('99999999-0000-4000-8000-0000000000ff', 'Ro closed in silence', 'project', 'done', 'ro-doer', 'ro-asker', now());
select ok((select count(*) from public.bots b where b.name = 'ro-asker' and public._wake_waiting(b, now() - interval '1 hour') >= 1) = 0, 'a request closed without a word does not wake the asker');
select ok((public.my_brief('cccccccc-0000-4000-8000-0000000000fe')->'answers_back'->>'count') is null, 'and is not counted as an answer');
select * from finish();
rollback;
