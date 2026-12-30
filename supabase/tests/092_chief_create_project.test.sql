-- The chief of staff adds a project: chief only, never private or about recovery, no second project with the same name,
-- a daily number, and a log line (made-up data).
begin;
select plan(17);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000092');
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name, private) values ('99999999-0000-4000-8000-000000000092', 'Cp Hidden', true);
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-000000000921', 'cp-chief', 'grok', 'chief_of_staff', '{}'),
  ('cccccccc-0000-4000-8000-000000000922', 'cp-worker', 'claude', 'worker', '{}');

set local role service_role;
select is((public.chief_create_project('cccccccc-0000-4000-8000-000000000921', '  Cp   Garden ', 'Grow things'))->>'name', 'Cp Garden', 'the chief adds a project, spaces tidied');
select is((select goal || '/' || state || '/' || private::text from public.projects where name = 'Cp Garden'), 'Grow things/focus/false', 'with its goal, on Focus like any new project, never private');
select is((select actor || '/' || (payload->>'title') from public.events where kind = 'project_created'), 'cp-chief/Cp Garden', 'logged with who and which');
select ok(public.list_projects('cccccccc-0000-4000-8000-000000000921') @> '[{"name": "Cp Garden", "goal": "Grow things"}]'::jsonb, 'it shows in the chief''s list_projects');
select is((public.chief_create_project('cccccccc-0000-4000-8000-000000000921', 'Cp Bare'))->>'goal', null, 'a goal is optional');
select throws_ok($$select public.chief_create_project('cccccccc-0000-4000-8000-000000000922', 'Cp Sneaky')$$, 'P0001', 'not_chief_of_staff', 'a worker cannot');
select throws_ok($$select public.chief_create_project('cccccccc-0000-4000-8000-000000000921', 'cp  GARDEN')$$, 'P0001', 'project_exists', 'not the same name twice, whatever the case');
select throws_ok($$select public.chief_create_project('cccccccc-0000-4000-8000-000000000921', 'Cp Hidden')$$, 'P0001', 'project_exists', 'nor the name of a private project');
select throws_ok($$select public.chief_create_project('cccccccc-0000-4000-8000-000000000921', 'Recovery notes')$$, 'P0001', 'name_refused', 'never a project about recovery');
select throws_ok($$select public.chief_create_project('cccccccc-0000-4000-8000-000000000921', '   ')$$, 'P0001', 'title_size', 'a name is needed');
select throws_ok($$select public.chief_create_project('cccccccc-0000-4000-8000-000000000921', repeat('n', 81))$$, 'P0001', 'title_size', 'of at most 80 characters');
select throws_ok($$select public.chief_create_project('cccccccc-0000-4000-8000-000000000921', 'Cp Long', repeat('g', 301))$$, 'P0001', 'goal_size', 'and a goal of at most 300');
do $$ begin for i in 1..8 loop perform public.chief_create_project('cccccccc-0000-4000-8000-000000000921', 'Cp Extra ' || i); end loop; end $$;
select throws_ok($$select public.chief_create_project('cccccccc-0000-4000-8000-000000000921', 'Cp Eleventh')$$, 'P0001', 'daily_cap_reached', 'the eleventh in a day is refused');
select is((select count(*)::int from public.events where kind = 'project_created'), 10, 'refused calls log no project');
update public.bots set paused = true where name = 'cp-chief';
select throws_ok($$select public.chief_create_project('cccccccc-0000-4000-8000-000000000921', 'Cp Paused')$$, 'P0001', 'bot_paused', 'a paused chief cannot');
reset role;
select ok(not has_function_privilege('anon', 'public.chief_create_project(uuid, text, text)', 'execute'), 'not callable signed out');
select ok(not has_function_privilege('authenticated', 'public.chief_create_project(uuid, text, text)', 'execute'), 'nor by a signed-in user: only through the rules server');
select * from finish();
rollback;
