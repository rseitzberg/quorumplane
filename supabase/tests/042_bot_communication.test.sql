-- Limits per bot and shared by a connection, needs-you items that group, and the closing-suggestion note.
begin;
select plan(15);
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name) values ('99999999-0000-4000-8000-0000000000d1', 'Comms A'), ('99999999-0000-4000-8000-0000000000d2', 'Comms B');
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000d0', 'cm-conn', 'claude', 'worker', '{}', 'cm-c');
insert into public.bots (id, name, platform, role, lane_projects, parent_bot) values
  ('cccccccc-0000-4000-8000-0000000000d1', 'cm-a', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000d1'::uuid], 'cccccccc-0000-4000-8000-0000000000d0'),
  ('cccccccc-0000-4000-8000-0000000000d2', 'cm-b', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000d2'::uuid], 'cccccccc-0000-4000-8000-0000000000d0');
select is((select daily_create_cap from public.bots where name = 'cm-a'), 10, 'a new project bot may add 10 tasks a day');
do $$ begin for i in 1..10 loop perform public.create_task('cccccccc-0000-4000-8000-0000000000d1', '99999999-0000-4000-8000-0000000000d1', 'a task ' || i); end loop; end $$;
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000d1', '99999999-0000-4000-8000-0000000000d1', 'a11')$$, 'P0001', 'daily_cap_reached', 'the eleventh is refused');
select lives_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000d2', '99999999-0000-4000-8000-0000000000d2', 'b first')$$, 'another project bot on the same connection still has its own allowance');
-- shared: the connection together may add 40 a day
update public.bots set daily_create_cap = 30 where name in ('cm-a', 'cm-b');
do $$ begin for i in 1..20 loop perform public.create_task('cccccccc-0000-4000-8000-0000000000d1', '99999999-0000-4000-8000-0000000000d1', 'more a ' || i); end loop; end $$;
do $$ begin for i in 1..9 loop perform public.create_task('cccccccc-0000-4000-8000-0000000000d2', '99999999-0000-4000-8000-0000000000d2', 'more b ' || i); end loop; end $$;
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000d2', '99999999-0000-4000-8000-0000000000d2', 'one too many')$$, 'P0001', 'connection_cap_reached', 'the projects on one connection share a daily limit');
-- needs-you items do not use the new-task limit, and related questions group
insert into public.tasks (id, project_id, title, status, owner, claimed_by, claim_expires) values
  ('dddddddd-0000-4000-8000-0000000000d1', '99999999-0000-4000-8000-0000000000d1', 'Start here', 'doing', 'cm-a', 'cm-a', now() + interval '1 day');
select is((public.flag_needs_human('cccccccc-0000-4000-8000-0000000000d1', 'dddddddd-0000-4000-8000-0000000000d1', '1. Check the drafts'))->>'merged', 'false', 'the first flag makes an item for the owner');
select is((public.flag_needs_human('cccccccc-0000-4000-8000-0000000000d1', 'dddddddd-0000-4000-8000-0000000000d1', '2. Review the plan'))->>'merged', 'true', 'a second flag on the same task joins it');
select is((select count(*) from public.tasks where needs_human and source_task = 'dddddddd-0000-4000-8000-0000000000d1')::int, 1, 'so the owner gets one item');
select ok((select details from public.tasks where needs_human and source_task = 'dddddddd-0000-4000-8000-0000000000d1') like '1. Check the drafts%2. Review the plan', 'with both questions in it');
select is((select status from public.tasks where id = 'dddddddd-0000-4000-8000-0000000000d1'), 'waiting', 'and the task waits');
-- its own limit: 10 items a bot a day (separate tasks)
insert into public.tasks (id, project_id, title, status, owner) select ('dddddddd-0000-4000-8000-0000000000' || lpad(to_hex(i + 32), 2, '0'))::uuid, '99999999-0000-4000-8000-0000000000d2', 'T' || i, 'next', 'cm-b' from generate_series(1, 11) i;
do $$ begin for i in 1..10 loop perform public.flag_needs_human('cccccccc-0000-4000-8000-0000000000d2', ('dddddddd-0000-4000-8000-0000000000' || lpad(to_hex(i + 32), 2, '0'))::uuid, 'q ' || i); end loop; end $$;
select throws_ok($$select public.flag_needs_human('cccccccc-0000-4000-8000-0000000000d2', ('dddddddd-0000-4000-8000-0000000000' || lpad(to_hex(11 + 32), 2, '0'))::uuid, 'q 11')$$, 'P0001', 'needs_you_cap_reached', 'a bot has its own daily limit for flags');
select throws_ok($$select public.flag_needs_human('cccccccc-0000-4000-8000-0000000000d1', 'dddddddd-0000-4000-8000-0000000000d1', repeat('x', 2001))$$, 'P0001', 'note_size', 'a flag has a size limit');
-- a closing suggestion is a plain note on a task in the lane, even the owner's
insert into public.tasks (id, project_id, title, status, owner) values ('dddddddd-0000-4000-8000-0000000000e1', '99999999-0000-4000-8000-0000000000d1', 'Owner task', 'next', 'robert');
select lives_ok($$select public.add_note('cccccccc-0000-4000-8000-0000000000d1', 'dddddddd-0000-4000-8000-0000000000e1', 'Suggest closing: done already')$$, 'a bot may suggest closing a task with a note');
select is((select status from public.tasks where id = 'dddddddd-0000-4000-8000-0000000000e1'), 'next', 'and the task stays as it was');
-- knowledge entries
select lives_ok($$select public.log_entry('cccccccc-0000-4000-8000-0000000000d1', '99999999-0000-4000-8000-0000000000d1', 'note', 'e1', '{}'::jsonb)$$, 'entries still work');
select is((select value from public.deployment_settings where key = 'connection_create_cap'), '40', 'the shared limit is a setting');
select * from finish();
rollback;
