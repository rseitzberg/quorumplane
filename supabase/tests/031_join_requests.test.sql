-- A project asks to join; only the owner approves; nothing leaks and nothing duplicates.
begin;
select plan(25);
insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own3@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000a3');
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.bots (id, name, platform, role, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000a1', 'jn-conn', 'claude', 'worker', 'jn-client'),
  ('cccccccc-0000-4000-8000-0000000000a2', 'jn-chief', 'grok', 'chief_of_staff', 'jn-chief-client');
insert into public.projects (id, name, private) values
  ('dddddddd-0000-4000-8000-0000000000a1', 'Existing Project', false),
  ('dddddddd-0000-4000-8000-0000000000a2', 'Secret Project', true);
select is(public._join_slug('Personal - HVAC field notebook'), 'personal-hvac-field-notebook', 'the bot name comes from the project name');
select is(public._join_slug('  HVAC   Field/Notebook! '), 'hvac-field-notebook', 'whatever the capitals and spacing');
select is((public.request_to_join('cccccccc-0000-4000-8000-0000000000a1', 'Personal - HVAC field notebook', 'Field notes')->>'status'), 'pending', 'a new request is pending');
select is((public.request_to_join('cccccccc-0000-4000-8000-0000000000a1', 'personal - hvac FIELD  notebook', 'again')->>'new'), 'false', 'asking again, differently written, makes no duplicate');
select is((select count(*) from public.join_requests), 1::bigint, 'one request');
select throws_ok($$select public.request_to_join('cccccccc-0000-4000-8000-0000000000a1', 'Personal - Recovery', null)$$, 'P0001', 'name_refused', 'recovery names are refused');
select throws_ok($$select public.request_to_join('cccccccc-0000-4000-8000-0000000000a2', 'Chiefs project', null)$$, 'P0001', 'invalid_connection', 'the chief of staff cannot request');
select throws_ok($$select public.request_to_join('cccccccc-0000-4000-8000-0000000000a1', '!', null)$$, 'P0001', 'invalid_project_name', 'a name with nothing usable is refused');
select is(public.request_to_join('cccccccc-0000-4000-8000-0000000000a1', 'Secret Project', 'x')->>'status', 'pending', 'a request matching a private project looks exactly like any other');
select is(public.request_to_join('cccccccc-0000-4000-8000-0000000000a1', 'Secret Project', 'x') - 'new', public.request_to_join('cccccccc-0000-4000-8000-0000000000a1', 'Secret Project', 'x') - 'new', 'and repeats the same');
select ok((select purpose from public.join_requests where project_name = 'Secret Project') = 'x', 'purpose stored');
select is((select _clean_text from (select public._clean_text(E'a<b>`c\nd', 20)) x(_clean_text)), 'a b c d', 'angle brackets, backticks and control characters are stripped');
select throws_ok($$select public.owner_decide_join((select id from public.join_requests limit 1), 'approve')$$, 'P0001', 'not_owner', 'only the owner can decide');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000a3","role":"authenticated"}', true);
set local role authenticated;
select is((select jsonb_array_length(public.owner_join_requests())), 2, 'the owner sees both pending');
select ok((select (x->>'private_match')::boolean from jsonb_array_elements(public.owner_join_requests()) x where x->>'project_name' = 'Secret Project'), 'the owner is told about the private match');
select throws_ok($$select public.owner_decide_join((select id from public.join_requests where project_name = 'Secret Project'), 'approve')$$, 'P0001', 'matches_private_project', 'but it is not linked or duplicated automatically');
select is((public.owner_decide_join((select id from public.join_requests where project_name = 'Personal - HVAC field notebook'), 'approve')->>'bot'), 'personal-hvac-field-notebook', 'approving makes the project bot');
select is((select count(*) from public.projects where name = 'Personal - HVAC field notebook'), 1::bigint, 'and the project');
select is((select lane_projects from public.bots where name = 'personal-hvac-field-notebook'), array[(select id from public.projects where name = 'Personal - HVAC field notebook')], 'the bot''s lane is that project');
select throws_ok($$select public.owner_decide_join((select id from public.join_requests where project_name = 'Personal - HVAC field notebook'), 'approve')$$, 'P0001', 'already_decided', 'a request is decided once');
reset role;
select is((public.request_to_join('cccccccc-0000-4000-8000-0000000000a1', 'Personal - HVAC field notebook', null)->>'as'), 'personal-hvac-field-notebook', 'the project is told which bot to act as');
select ok(public.sub_bot_for('cccccccc-0000-4000-8000-0000000000a1', 'personal-hvac-field-notebook') is not null, 'and that bot can act');
-- decline, edit the name, link an existing project bot and project
insert into public.bots (id, name, platform, role, parent_bot, lane_projects) values ('cccccccc-0000-4000-8000-0000000000a3', 'hand-made', 'claude', 'worker', 'cccccccc-0000-4000-8000-0000000000a1', '{}');
select public.request_to_join('cccccccc-0000-4000-8000-0000000000a1', 'Renamed Project', 'y');
set local role authenticated;
select is((public.owner_decide_join((select id from public.join_requests where project_name = 'Renamed Project'), 'approve', null, 'dddddddd-0000-4000-8000-0000000000a1', 'cccccccc-0000-4000-8000-0000000000a3')->>'bot'), 'hand-made', 'a renamed project links to its existing bot and project');
select is((public.owner_decide_join((select id from public.join_requests where project_name = 'Secret Project'), 'decline')->>'status'), 'declined', 'decline works');
reset role;
select is((public.request_to_join('cccccccc-0000-4000-8000-0000000000a1', 'Secret Project', null)->>'status'), 'declined', 'and the project is told, without creating another');
select * from finish();
rollback;
