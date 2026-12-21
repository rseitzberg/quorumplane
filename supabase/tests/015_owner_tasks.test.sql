-- The owner's task manager: add, edit, complete with undo, repeats, and the bridge to bot tasks.
begin;
select plan(14);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-0000000000b1', 'ot-proj');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000b1', 'ot-worker', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000b1'::uuid]);
insert into public.tasks (id, project_id, title, status, claimed_by) values
  ('eeeeeeee-0000-4000-8000-0000000000b1', 'dddddddd-0000-4000-8000-0000000000b1', 'bot task', 'doing', 'ot-worker');
update public.tasks set claim_expires = now() + interval '1 day' where id = 'eeeeeeee-0000-4000-8000-0000000000b1';

-- the bridge: a bot asks, the task lands on the owner's list under the same project
select public.set_status('cccccccc-0000-4000-8000-0000000000b1', 'eeeeeeee-0000-4000-8000-0000000000b1', 'blocked');
select public.flag_needs_human('cccccccc-0000-4000-8000-0000000000b1', 'eeeeeeee-0000-4000-8000-0000000000b1', 'Which colour?');
select is((select count(*)::int from public.tasks where source_task = 'eeeeeeee-0000-4000-8000-0000000000b1' and level = 'personal' and project_id = 'dddddddd-0000-4000-8000-0000000000b1' and needs_human), 1, 'the question lands on the owner''s list, filed under the bot task''s project');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_add_task('nope')$$, 'P0001', 'not_owner', 'a non-owner cannot add tasks');
select throws_ok($$select public.owner_complete_task(gen_random_uuid())$$, 'P0001', 'not_owner', 'nor complete them');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);

select lives_ok($$select public.owner_add_task('Buy filters', 'dddddddd-0000-4000-8000-0000000000b1', current_date + 1, 2, false, null, 'weekly', 'next')$$, 'the owner adds a task with a project, date, priority and repeat');
select is((select due from public.tasks where title = 'Buy filters'), current_date + 1, 'the due date is saved');
select lives_ok($$select public.owner_complete_task((select id from public.tasks where title = 'Buy filters'))$$, 'completing a repeating task');
select is((select due from public.tasks where title = 'Buy filters'), current_date + 8, 'it moves to the next date instead of closing');
select lives_ok($$select public.owner_undo_complete((select id from public.tasks where title = 'Buy filters'))$$, 'undo');
select is((select due from public.tasks where title = 'Buy filters'), current_date + 1, 'undo restores the date');

-- finishing the owner's task unblocks the bot's task
select public.owner_complete_task((select id from public.tasks where source_task = 'eeeeeeee-0000-4000-8000-0000000000b1'));
select is((select status from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000b1'), 'next', 'completing it sends the bot''s blocked task back to next');
select is((select count(*)::int from public.events where kind = 'human_done' and task_id = 'eeeeeeee-0000-4000-8000-0000000000b1'), 1, 'and the project''s log shows it');
select public.owner_undo_complete((select id from public.tasks where source_task = 'eeeeeeee-0000-4000-8000-0000000000b1'));
select is((select status from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000b1'), 'blocked', 'undo blocks it again');
select throws_ok($$select public.owner_update_task((select id from public.tasks where title = 'Buy filters'), '{"status":"done"}')$$, 'P0001', 'status_path_refused', 'done goes only through complete');
reset role;
select is(public.list_tasks('cccccccc-0000-4000-8000-0000000000b1')::text like '%Buy filters%', true, 'the project''s bots see the owner''s non-private task filed under their project');
select * from finish();
rollback;
