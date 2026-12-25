-- Bots see project names (never private or recovery projects), and refusals say why.
begin;
select plan(9);
insert into public.projects (id, name, private) values
  ('dddddddd-0000-4000-8000-0000000000b1', 'pn-open', false),
  ('dddddddd-0000-4000-8000-0000000000b2', 'pn-secret', true),
  ('dddddddd-0000-4000-8000-0000000000b3', 'Personal - Recovery', false);
insert into public.bots (id, name, platform, role, lane_projects, paused) values
  ('cccccccc-0000-4000-8000-0000000000b1', 'pn-worker', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000b1'::uuid], false),
  ('cccccccc-0000-4000-8000-0000000000b2', 'pn-chief', 'test', 'chief_of_staff', '{}', false),
  ('cccccccc-0000-4000-8000-0000000000b3', 'pn-chief2', 'test', 'chief_of_staff', '{}', true);
insert into public.tasks (id, project_id, title, status) values
  ('eeeeeeee-0000-4000-8000-0000000000b1', 'dddddddd-0000-4000-8000-0000000000b1', 'named task', 'next');

select ok(public.list_projects('cccccccc-0000-4000-8000-0000000000b2')::text like '%pn-open%', 'the chief of staff sees project names');
select ok(coalesce((select bool_and((x->>'locked')::boolean) from jsonb_array_elements(public.list_projects('cccccccc-0000-4000-8000-0000000000b2')) x where x->>'name' = 'pn-secret'), true), 'a private project shows only as a lock, never as work');
select ok(public.list_projects('cccccccc-0000-4000-8000-0000000000b2')::text not like '%Recovery%', 'recovery is not listed');
select ok(public.list_projects('cccccccc-0000-4000-8000-0000000000b1')::text like '%pn-open%', 'a worker sees its lane project by name');
select is((select count(*)::int from jsonb_array_elements(public.list_projects('cccccccc-0000-4000-8000-0000000000b1')) x where x->>'locked' is null), 1, 'and only that one is open to it');
select ok(public.list_tasks('cccccccc-0000-4000-8000-0000000000b1')::text like '%"project": "pn-open"%', 'list_tasks carries the project name');
select throws_ok($$select public.update_bot('cccccccc-0000-4000-8000-0000000000b2', 'cccccccc-0000-4000-8000-0000000000b3', '{"name":"x"}')$$, 'P0001', 'cannot_edit_another_chief_of_staff', 'editing another chief says so');
select throws_ok($$select public.update_bot('cccccccc-0000-4000-8000-0000000000b2', 'cccccccc-0000-4000-8000-0000000000b1', '{"role":"chief_of_staff"}')$$, 'P0001', 'only_owner_makes_chief_of_staff', 'making a chief says only the owner can');
select throws_ok($$select public.update_task('cccccccc-0000-4000-8000-0000000000b2', 'eeeeeeee-0000-4000-8000-0000000000b1', '{"priority":9}')$$, 'P0001', 'priority_must_be_0_to_3', 'a bad priority says why');
select * from finish();
rollback;
