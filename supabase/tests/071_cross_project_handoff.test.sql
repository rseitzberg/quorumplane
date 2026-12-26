-- A worker in one project cannot hand a task to another project; the chief of staff can, and the asking bot is woken when it is done.
begin;
-- the limits are switched off after a release (migration 20261225000000); these tests check them
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(12);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own71@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000d1');
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name) values ('99999999-0000-4000-8000-0000000000d1', 'Ho Asking P'), ('99999999-0000-4000-8000-0000000000d2', 'Ho Doing P');
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000d1', 'ho-asker', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000d1'::uuid], 'ho-a'),
  ('cccccccc-0000-4000-8000-0000000000d2', 'ho-doer', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000d2'::uuid], 'ho-d'),
  ('cccccccc-0000-4000-8000-0000000000d3', 'ho-chief', 'grok', 'chief_of_staff', '{}', 'ho-c');
insert into public.bot_wake (bot_id, secret_id, daily_cap) values
  ('cccccccc-0000-4000-8000-0000000000d1', gen_random_uuid(), 6), ('cccccccc-0000-4000-8000-0000000000d2', gen_random_uuid(), 6);
-- a worker cannot reach into another project, nor use the chief-only fields
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000d1', '99999999-0000-4000-8000-0000000000d2', 'Add the agency')$$, 'P0001', 'out_of_lane', 'a worker cannot create a task in another project');
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000d1', '99999999-0000-4000-8000-0000000000d1', 'Add the agency', null, 'ho-doer', 'x', 'next', 'ho-asker')$$, 'P0001', 'chief_only_owner_bot', 'a worker cannot assign or name an asking bot');
-- the chief creates it, assigned and marked as asked for by the other project's bot
select lives_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000d3', '99999999-0000-4000-8000-0000000000d2', 'Plan a call to the made-up agency', 'Only ids and the link, no contact details', 'ho-doer', 'The call is planned and its review link is in the task', 'next', 'ho-asker')$$, 'the chief creates and assigns a task in the other project');
select is((select asked_by from public.tasks where title = 'Plan a call to the made-up agency'), 'ho-asker', 'it records which bot asked');
select is((select assigned_to from public.tasks where title = 'Plan a call to the made-up agency'), 'ho-doer', 'and who does it');
select is((select pending_since is not null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000d2'), true, 'the doing bot is woken when the task is assigned');
select is((select pending_since is null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000d1'), true, 'the asking bot is not woken yet');
select public.claim_task('cccccccc-0000-4000-8000-0000000000d2', (select id from public.tasks where title = 'Plan a call to the made-up agency'));
select public.set_status('cccccccc-0000-4000-8000-0000000000d2', (select id from public.tasks where title = 'Plan a call to the made-up agency'), 'review');
select is((select pending_since is null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000d1'), true, 'handing in for review does not wake the asking bot');
-- the owner signs it off
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000d1","role":"authenticated"}', true);
set local role authenticated;
select public.owner_review_task((select id from public.tasks where title = 'Plan a call to the made-up agency'), 'approve', 'Planned');
reset role;
select is((select status from public.tasks where title = 'Plan a call to the made-up agency'), 'done', 'the owner signs it off');
select is((select pending_since is not null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000d1'), true, 'now the asking bot is woken');
select ok(jsonb_array_length(public.my_brief('cccccccc-0000-4000-8000-0000000000d1')->'my_requests') >= 1, 'its my_brief lists the request');
select is((select count(*)::int from public.tasks where title = 'Plan a call to the made-up agency' and project_id = '99999999-0000-4000-8000-0000000000d1'), 0, 'nothing was created in the asking bot''s own project');
select * from finish();
rollback;
