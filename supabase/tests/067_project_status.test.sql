-- project_status: the chief's one-page status (made-up data). Reasons are plain, private projects stay out, only the chief may call it.
begin;
select plan(7);
insert into public.projects (id, name, state) values
  ('11111111-0000-4000-8000-0000000000a1', 'ps Stalled', 'open'), ('11111111-0000-4000-8000-0000000000a2', 'ps Empty', 'open'),
  ('11111111-0000-4000-8000-0000000000a3', 'ps Hidden', 'open');
update public.projects set private = true where id = '11111111-0000-4000-8000-0000000000a3';
insert into public.bots (id, name, platform, role, lane_projects, token_hash, paused) values
  ('22222222-0000-4000-8000-0000000000a1', 'ps-worker', 'claude', 'worker', array['11111111-0000-4000-8000-0000000000a1'::uuid], 'h1', true),
  ('22222222-0000-4000-8000-0000000000a2', 'ps-worker2', 'claude', 'worker', '{}', 'h3', false),
  ('22222222-0000-4000-8000-0000000000a9', 'ps-chief', 'grok', 'chief_of_staff', '{}', 'h2', false);
insert into public.tasks (project_id, title, status, assigned_to) values ('11111111-0000-4000-8000-0000000000a1', 'ps do it', 'next', 'ps-worker'),
  ('11111111-0000-4000-8000-0000000000a3', 'ps hidden task', 'next', null);
create temp table r as select public.project_status('22222222-0000-4000-8000-0000000000a9') j;
select is((select p->>'status' from r, jsonb_array_elements(j->'projects') p where p->>'project' = 'ps Stalled'), 'stalled', 'waiting work with a paused bot is stalled');
select is((select p->>'why' from r, jsonb_array_elements(j->'projects') p where p->>'project' = 'ps Stalled'), '1 task waiting, but the bot is paused.', 'and says why in plain words');
select is((select p->>'status' from r, jsonb_array_elements(j->'projects') p where p->>'project' = 'ps Empty'), 'empty', 'a project with nothing set up is empty');
select is((select count(*)::int from r, jsonb_array_elements(j->'projects') p where p->>'project' = 'ps Hidden'), 0, 'a private project is left out');
select ok((select length(j->>'say') < 700 from r), 'the line to read aloud is short');
select throws_ok($$select public.project_status('22222222-0000-4000-8000-0000000000a2')$$, 'not_chief_of_staff', 'a worker cannot call it');
select ok(not has_function_privilege('anon', 'public.project_status(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.project_status(uuid)', 'execute'), 'only the service role may run it');
select * from finish();
rollback;
