-- Subtasks, manual order, sections, moves that never expose a hidden task, and assigning a task to a bot.
begin;
select plan(23);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own7@example.test'),
  ('eeeeeeee-0000-4000-8000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'notowner@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000b1');
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.projects (id, name) values ('99999999-0000-4000-8000-0000000000e1', 'Redesign P1');
insert into public.projects (id, name, private) values ('99999999-0000-4000-8000-0000000000e2', 'Redesign Private', true);
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'rd-bot-a', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000e1'::uuid], 'rd-a'),
  ('cccccccc-0000-4000-8000-0000000000e2', 'rd-bot-b', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000e1'::uuid], 'rd-b'),
  ('cccccccc-0000-4000-8000-0000000000e3', 'rd-bot-out', 'claude', 'worker', '{}', 'rd-out');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000b2","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select public.owner_move_task('00000000-0000-0000-0000-000000000000', '{}')$$, 'P0001', 'not_owner', 'only the owner can move tasks');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;
insert into ids select 'a', (public.owner_add_task('Task A', '99999999-0000-4000-8000-0000000000e1')->>'id')::uuid;
insert into ids select 'b', (public.owner_add_task('Task B', '99999999-0000-4000-8000-0000000000e1')->>'id')::uuid;
insert into ids select 'c', (public.owner_add_task('Task C', '99999999-0000-4000-8000-0000000000e1')->>'id')::uuid;
select public.owner_indent_task((select id from ids where k = 'b'));
select is((select parent_id from public.tasks where id = (select id from ids where k = 'b')), (select id from ids where k = 'a'), 'indent makes a task the child of the one above');
select public.owner_indent_task((select id from ids where k = 'c'));
select public.owner_indent_task((select id from ids where k = 'c'));
select is((select parent_id from public.tasks where id = (select id from ids where k = 'c')), (select id from ids where k = 'b'), 'indent twice makes a second-level subtask');
select throws_ok($$select public.owner_add_subtask((select id from ids where k = 'c'), 'too deep')$$, 'P0001', 'too_deep', 'a third level of subtasks is refused');
select throws_ok($$select public.owner_move_task((select id from ids where k = 'a'), jsonb_build_object('parent_id', (select id from ids where k = 'c')))$$, 'P0001', 'task_loop', 'a task cannot go under its own subtask');
select throws_ok($$select public.owner_move_task((select id from ids where k = 'a'), jsonb_build_object('parent_id', (select id from ids where k = 'a')))$$, 'P0001', 'task_loop', 'nor under itself');
select public.owner_outdent_task((select id from ids where k = 'c'));
select is((select parent_id from public.tasks where id = (select id from ids where k = 'c')), (select id from ids where k = 'a'), 'outdent moves a task up one level');
select public.owner_reorder_task((select id from ids where k = 'c'), (select id from ids where k = 'b'));
select ok((select sort_order from public.tasks where id = (select id from ids where k = 'c')) < (select sort_order from public.tasks where id = (select id from ids where k = 'b')), 'reordering puts a task before its sibling');
select throws_ok($$select public.owner_reorder_task((select id from ids where k = 'c'), (select id from ids where k = 'a'))$$, 'P0001', 'before_not_sibling', 'only a sibling can be named as the place');
-- privacy
select public.owner_update_task((select id from ids where k = 'a'), '{"private": true}');
reset role;
select ok(not public._visible((select b from public.bots b where name = 'rd-bot-a'), (select t from public.tasks t where id = (select id from ids where k = 'b'))), 'a private parent hides its subtasks from bots');
select ok(public._task_hidden((select t from public.tasks t where id = (select id from ids where k = 'c'))), 'and the hidden flag says so');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;
select public.owner_outdent_task((select id from ids where k = 'c'));
reset role;
select ok((select private from public.tasks where id = (select id from ids where k = 'c')), 'moving a hidden subtask out of its private parent turns it private, never visible');
select ok(not public._visible((select b from public.bots b where name = 'rd-bot-a'), (select t from public.tasks t where id = (select id from ids where k = 'c'))), 'so bots still cannot see it');
-- a task in a private project moved to a public one stays hidden
insert into public.tasks (id, project_id, title, level, status) values ('dddddddd-0000-4000-8000-0000000000e9', '99999999-0000-4000-8000-0000000000e2', 'Secret task', 'personal', 'next');
set local role authenticated;
select public.owner_move_task('dddddddd-0000-4000-8000-0000000000e9', '{"project_id": "99999999-0000-4000-8000-0000000000e1"}');
reset role;
select ok((select private from public.tasks where id = 'dddddddd-0000-4000-8000-0000000000e9'), 'a task moved out of a private project turns private');
-- sections
set local role authenticated;
insert into ids select 's1', (public.owner_add_section('99999999-0000-4000-8000-0000000000e1', 'Phase one')->>'id')::uuid;
select public.owner_move_task((select id from ids where k = 'b'), jsonb_build_object('section_id', (select id from ids where k = 's1')));
select is((select section_id from public.tasks where id = (select id from ids where k = 'b')), (select id from ids where k = 's1'), 'a task can be moved into a section');
select throws_ok($$select public.owner_move_task((select id from ids where k = 'b'), jsonb_build_object('project_id', '99999999-0000-4000-8000-0000000000e1', 'section_id', gen_random_uuid()))$$, 'P0001', 'section_not_in_project', 'a section from another project is refused');
select public.owner_delete_section((select id from ids where k = 's1'));
select is((select section_id from public.tasks where id = (select id from ids where k = 'b')), null, 'deleting a section keeps its tasks');
-- assigning to a bot
insert into ids select 'd', (public.owner_add_task('Task D', '99999999-0000-4000-8000-0000000000e1')->>'id')::uuid;
select is((public.owner_assign_task((select id from ids where k = 'd'), 'cccccccc-0000-4000-8000-0000000000e1')->>'assigned_to'), 'rd-bot-a', 'a task can be assigned to a bot in its project');
select throws_ok($$select public.owner_assign_task((select id from ids where k = 'd'), 'cccccccc-0000-4000-8000-0000000000e3')$$, 'P0001', 'out_of_lane', 'not to a bot outside the project');
select throws_ok($$select public.owner_assign_task((select id from ids where k = 'a'), 'cccccccc-0000-4000-8000-0000000000e1')$$, 'P0001', 'task_hidden_from_bots', 'not a private task');
reset role;
select throws_ok($$select public.claim_task('cccccccc-0000-4000-8000-0000000000e2', (select id from ids where k = 'd'))$$, 'P0001', 'assigned_to_other', 'another bot cannot claim it');
select ok((public.claim_task('cccccccc-0000-4000-8000-0000000000e1', (select id from ids where k = 'd'))->>'status') = 'doing', 'the assigned bot can');
select ok(not exists (select 1 from jsonb_array_elements(public.my_brief('cccccccc-0000-4000-8000-0000000000e2')->'available') x where x->>'title' = 'Task D'), 'and it is not offered to other bots');
select * from finish();
rollback;
