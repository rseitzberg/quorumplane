-- A bot with private access never leaves a question in the Inbox by forgetting the project.
begin;
select plan(5);
insert into public.projects (id, name, private) values ('bbbbbbbb-0000-4000-8000-000000000106', 'PQ private', true), ('bbbbbbbb-0000-4000-8000-000000000107', 'PQ other', false);
insert into public.bots (id, name, platform, role, lane_projects, token_hash) values
  ('cccccccc-0000-4000-8000-000000000106', 'pq-own', 'claude', 'worker', '{}', 'h-pq-own'),
  ('cccccccc-0000-4000-8000-000000000107', 'pq-plain', 'claude', 'worker', array['bbbbbbbb-0000-4000-8000-000000000107'::uuid], 'h-pq-plain');
select public._grant_access('bbbbbbbb-0000-4000-8000-000000000106', 'cccccccc-0000-4000-8000-000000000106');
select lives_ok($$select public.ask_owner('cccccccc-0000-4000-8000-000000000106', 'PQ one?')$$, 'it may ask without naming the project');
select is((select project_id from public.tasks where details = 'PQ one?'), 'bbbbbbbb-0000-4000-8000-000000000106'::uuid, 'the question goes into its private project');
select ok((select public._task_hidden(t) from public.tasks t where details = 'PQ one?'), 'so it is hidden from other bots');
update public.bots set lane_projects = lane_projects || 'bbbbbbbb-0000-4000-8000-000000000107'::uuid where name = 'pq-own';
select throws_ok($$select public.ask_owner('cccccccc-0000-4000-8000-000000000106', 'PQ two?')$$, 'P0001', 'project_required', 'with several projects it must say which');
select public.ask_owner('cccccccc-0000-4000-8000-000000000107', 'PQ plain?');
select is((select project_id from public.tasks where details = 'PQ plain?'), null::uuid, 'other bots ask as before');
select * from finish();
rollback;
