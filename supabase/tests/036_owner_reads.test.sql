-- Owner-only, paged reads for the project list, the project page and the bot profile.
begin;
select plan(18);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own8@example.test'),
  ('eeeeeeee-0000-4000-8000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'notowner8@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000c1');
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.projects (id, name) values ('99999999-0000-4000-8000-0000000000f1', 'Reads P1'), ('99999999-0000-4000-8000-0000000000f2', 'Reads Mine');
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000f1', 'rr-bot', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000f1'::uuid], 'rr-1');
insert into public.tasks (project_id, title, level, status) select '99999999-0000-4000-8000-0000000000f1', 'Read task ' || g, 'personal', 'next' from generate_series(1, 5) g;
insert into public.events (actor, kind, task_id, payload) select 'rr-bot', 'note', t.id, '{}' from public.tasks t where t.project_id = '99999999-0000-4000-8000-0000000000f1';
insert into public.entries (project_id, kind, title, data, bot) select '99999999-0000-4000-8000-0000000000f1', 'job_log', 'Entry ' || g, '{}', 'rr-bot' from generate_series(1, 3) g;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000c2","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select public.owner_project_overview('99999999-0000-4000-8000-0000000000f1')$$, 'P0001', 'not_owner', 'a login that is not the owner cannot read a project page');
select throws_ok($$select public.owner_bot_profile('cccccccc-0000-4000-8000-0000000000f1')$$, 'P0001', 'not_owner', 'nor a bot profile');
select throws_ok($$select public.owner_projects_list()$$, 'P0001', 'not_owner', 'nor the project list');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
select is((select (x->'bots'->0->>'name') from jsonb_array_elements(public.owner_projects_list()) x where x->>'name' = 'Reads P1'), 'rr-bot', 'the project list shows the bots working in each project');
select is((select jsonb_array_length(x->'bots') from jsonb_array_elements(public.owner_projects_list()) x where x->>'name' = 'Reads Mine'), 0, 'and an empty list for a project only the owner works on');
select is((public.owner_project_overview('99999999-0000-4000-8000-0000000000f1')->'counts'->>'next')::int, 5, 'the overview counts tasks by status');
select is((public.owner_project_overview('99999999-0000-4000-8000-0000000000f1')->'knowledge'->>'entries')::int, 3, 'and knowledge entries');
select is(jsonb_array_length(public.owner_project_tasks('99999999-0000-4000-8000-0000000000f1', 'open', 2)->'tasks'), 2, 'tasks come in pages');
select ok((public.owner_project_tasks('99999999-0000-4000-8000-0000000000f1', 'open', 2)->'next') is not null and (public.owner_project_tasks('99999999-0000-4000-8000-0000000000f1', 'open', 2)->>'next') <> 'null', 'with a cursor for the next page');
select is(jsonb_array_length(public.owner_project_tasks('99999999-0000-4000-8000-0000000000f1', 'open', 2,
   (public.owner_project_tasks('99999999-0000-4000-8000-0000000000f1', 'open', 2)->'next'->>'after_order')::bigint,
   (public.owner_project_tasks('99999999-0000-4000-8000-0000000000f1', 'open', 2)->'next'->>'after_id')::uuid)->'tasks'), 2, 'the next page has the next two');
select is(jsonb_array_length(public.owner_project_activity('99999999-0000-4000-8000-0000000000f1', null, 3)->'events'), 3, 'project activity is paged');
select ok(public.owner_project_activity('99999999-0000-4000-8000-0000000000f1', (public.owner_project_activity('99999999-0000-4000-8000-0000000000f1', null, 3)->>'next_before')::bigint, 3)->'events'->0->>'id' < (public.owner_project_activity('99999999-0000-4000-8000-0000000000f1', null, 3)->'events'->2->>'id'), 'the second page continues after the first');
select is(jsonb_array_length(public.owner_project_knowledge('99999999-0000-4000-8000-0000000000f1', null, null, 2)->'entries'), 2, 'knowledge is paged');
select is((public.owner_bot_profile('cccccccc-0000-4000-8000-0000000000f1')->'projects'->0->>'name'), 'Reads P1', 'a bot profile shows its projects');
select is((public.owner_bot_profile('cccccccc-0000-4000-8000-0000000000f1')->'counts'->>'entries')::int, 3, 'and its entry count');
select is(jsonb_array_length(public.owner_bot_activity('cccccccc-0000-4000-8000-0000000000f1', null, 100)->'events'), 5, 'its activity');
select is(jsonb_array_length(public.owner_bot_knowledge('cccccccc-0000-4000-8000-0000000000f1', null, null, 100)->'entries'), 3, 'its knowledge entries');
select ok(public.owner_project_activity('99999999-0000-4000-8000-0000000000f1', null, 100)->'events'->0 ? 'task_title', 'activity rows carry the task title');
select * from finish();
rollback;
