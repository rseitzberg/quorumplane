-- Limits per bot and shared by a connection (needs the owner's approval of the numbers).
begin;
-- the limits are switched off after a release (migration 20261225000000); these tests check them
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(7);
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
update public.bots set daily_create_cap = 30 where name in ('cm-a', 'cm-b');
do $$ begin for i in 1..20 loop perform public.create_task('cccccccc-0000-4000-8000-0000000000d1', '99999999-0000-4000-8000-0000000000d1', 'more a ' || i); end loop; end $$;
do $$ begin for i in 1..9 loop perform public.create_task('cccccccc-0000-4000-8000-0000000000d2', '99999999-0000-4000-8000-0000000000d2', 'more b ' || i); end loop; end $$;
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000d2', '99999999-0000-4000-8000-0000000000d2', 'one too many')$$, 'P0001', 'connection_cap_reached', 'the projects on one connection share a daily limit');
insert into public.tasks (id, project_id, title, status, owner) select ('dddddddd-0000-4000-8000-0000000000' || lpad(to_hex(i + 32), 2, '0'))::uuid, '99999999-0000-4000-8000-0000000000d2', 'T' || i, 'next', 'cm-b' from generate_series(1, 11) i;
do $$ begin for i in 1..10 loop perform public.flag_needs_human('cccccccc-0000-4000-8000-0000000000d2', ('dddddddd-0000-4000-8000-0000000000' || lpad(to_hex(i + 32), 2, '0'))::uuid, 'q ' || i); end loop; end $$;
select throws_ok($$select public.flag_needs_human('cccccccc-0000-4000-8000-0000000000d2', ('dddddddd-0000-4000-8000-0000000000' || lpad(to_hex(11 + 32), 2, '0'))::uuid, 'q 11')$$, 'P0001', 'needs_you_cap_reached', 'a bot has its own daily limit for flags');
select lives_ok($$select public.log_entry('cccccccc-0000-4000-8000-0000000000d1', '99999999-0000-4000-8000-0000000000d1', 'note', 'e1', '{}'::jsonb)$$, 'entries still work');
select is((select value from public.deployment_settings where key = 'connection_create_cap'), '40', 'the shared limit is a setting');
select * from finish();
rollback;
