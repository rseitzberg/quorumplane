-- "Done, carry on" moves a wait that is on the owner back to ready for the same bot, and nothing else.
begin;
select plan(11);
update public.tasks set status = 'done' where status in ('blocked', 'waiting', 'next', 'doing') or needs_human;
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, private) values ('11111111-0000-4000-8000-000000000104', 'Test - Carry on', false);
insert into public.bots (id, name, platform, role, oauth_client_id, lane_projects)
  select 'cccccccc-0000-4000-8000-000000000104'::uuid, 'co-bot', 'claude', 'worker', 'co-bot', '{11111111-0000-4000-8000-000000000104}';
insert into public.tasks (id, project_id, title, status, level, claimed_by, created_at, updated_at) values
  ('aaaaaaaa-0000-4000-8000-000000000141', '11111111-0000-4000-8000-000000000104', 'Wait on the owner', 'waiting', 'project', 'co-bot', now() - interval '3 hours', now() - interval '1 hour'),
  ('aaaaaaaa-0000-4000-8000-000000000142', '11111111-0000-4000-8000-000000000104', 'Wait on a person', 'waiting', 'project', null, now() - interval '3 hours', now() - interval '1 hour');
insert into public.events (actor, kind, task_id, payload, at) values
  ('co-bot', 'status', 'aaaaaaaa-0000-4000-8000-000000000141', '{"result":"waiting"}', now() - interval '30 minutes'),
  ('co-bot', 'note', 'aaaaaaaa-0000-4000-8000-000000000141', '{"text":"Waiting on: owner to pick a sender address"}', now() - interval '29 minutes'),
  ('co-bot', 'status', 'aaaaaaaa-0000-4000-8000-000000000142', '{"result":"waiting"}', now() - interval '30 minutes'),
  ('co-bot', 'note', 'aaaaaaaa-0000-4000-8000-000000000142', '{"text":"Waiting on: the sign maker"}', now() - interval '29 minutes');

select ok(not has_function_privilege('anon', 'public.owner_carry_on(uuid, text)', 'execute'), 'logged-out calls are refused');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_carry_on('aaaaaaaa-0000-4000-8000-000000000141')$$, 'P0001', 'not_owner', 'only the owner');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.owner_carry_on('00000000-0000-0000-0000-000000000000')$$, 'P0001', 'task_not_found', 'unknown task');
select throws_ok($$select public.owner_carry_on('aaaaaaaa-0000-4000-8000-000000000142')$$, 'P0001', 'status_path_refused', 'a wait on someone else is not moved');
select is((public.owner_carry_on('aaaaaaaa-0000-4000-8000-000000000141', 'Use hello@'))->>'bot', 'co-bot', 'the bot that waited gets it back');
select throws_ok($$select public.owner_carry_on('aaaaaaaa-0000-4000-8000-000000000141')$$, 'P0001', 'status_path_refused', 'a second tap changes nothing');
reset role;
select is((select status || ' ' || coalesce(claimed_by, '-') || ' ' || assigned_to from public.tasks where id = 'aaaaaaaa-0000-4000-8000-000000000141'), 'next - co-bot', 'ready again, unclaimed, assigned to the same bot');
select is((select payload->>'trust' from public.events where task_id = 'aaaaaaaa-0000-4000-8000-000000000141' and kind = 'note' and actor = 'owner'), 'owner', 'the note is in the owner''s name');
select alike((select payload->>'text' from public.events where task_id = 'aaaaaaaa-0000-4000-8000-000000000141' and kind = 'note' and actor = 'owner'), 'Done, carry on%Use hello@', 'with the words');
select is((select count(*)::int from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000141'), 0, 'it is no longer listed as waiting');
select is((select count(*)::int from public.events where actor = 'owner' and kind = 'owner_carry_on'), 1, 'logged once');
select * from finish();
rollback;
