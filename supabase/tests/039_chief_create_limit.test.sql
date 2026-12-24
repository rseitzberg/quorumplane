-- The chief's higher daily task limit, the owner's control of it, and creating a task already assigned.
begin;
-- the limits are switched off after a release (migration 20261225000000); these tests check them
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(19);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own10@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000c1');
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name) values ('99999999-0000-4000-8000-0000000000c1', 'Limit P');
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000c1', 'lm-worker', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000c1'::uuid], 'lm-w'),
  ('cccccccc-0000-4000-8000-0000000000c2', 'lm-chief', 'grok', 'chief_of_staff', '{}', 'lm-c'),
  ('cccccccc-0000-4000-8000-0000000000c3', 'lm-outsider', 'claude', 'worker', '{}', 'lm-o');
select is((select daily_create_cap from public.bots where name = 'lm-chief'), 40, 'a new chief of staff starts with 40 new tasks a day');
select is((select daily_create_cap from public.bots where name = 'lm-worker'), 10, 'workers start with 10');
do $$ begin for i in 1..12 loop perform public.create_task('cccccccc-0000-4000-8000-0000000000c2', '99999999-0000-4000-8000-0000000000c1', 'chief task ' || i); end loop; end $$;
select is((select count(*) from public.tasks where owner = 'lm-chief')::int, 12, 'the chief can add many tasks in a day');
do $$ begin for i in 1..10 loop perform public.create_task('cccccccc-0000-4000-8000-0000000000c1', '99999999-0000-4000-8000-0000000000c1', 'worker task ' || i); end loop; end $$;
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000c1', '99999999-0000-4000-8000-0000000000c1', 'one too many')$$, 'P0001', 'daily_cap_reached', 'a worker is still stopped at 10');
-- create and assign in one step
select is((public.create_task('cccccccc-0000-4000-8000-0000000000c2', '99999999-0000-4000-8000-0000000000c1', 'Ready task', 'details', 'lm-worker', 'The page is published', 'next'))->>'status', 'next', 'the chief can create a task that is ready and assigned');
select is((select owner || '/' || assigned_to || '/' || done_test from public.tasks where title = 'Ready task'), 'lm-worker/lm-worker/The page is published', 'with its owner, assignee and done test');
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000c2', '99999999-0000-4000-8000-0000000000c1', 'No test', null, 'lm-worker', null, 'next')$$, 'P0001', 'next_needs_project_owner_done_test', 'a ready task needs a done test');
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000c2', '99999999-0000-4000-8000-0000000000c1', 'Wrong lane', null, 'lm-outsider', 'x', 'next')$$, 'P0001', 'assignee_out_of_lane', 'the assignee must be in the project');
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000c2', '99999999-0000-4000-8000-0000000000c1', 'Ghost', null, 'no-such-bot', 'x', 'next')$$, 'P0001', 'unknown_bot', 'and must exist');
select throws_ok($$select public.create_task('cccccccc-0000-4000-8000-0000000000c1', '99999999-0000-4000-8000-0000000000c1', 'Sneaky', null, 'lm-worker', 'x', 'next')$$, 'P0001', 'chief_only_fields', 'a worker cannot create ready, assigned tasks');
-- limits: the chief cannot raise its own; for others it stays small
select throws_ok($$select public.update_bot('cccccccc-0000-4000-8000-0000000000c2', 'cccccccc-0000-4000-8000-0000000000c2', '{"daily_create_cap": 500}')$$, 'P0001', 'cannot_change_own_limits', 'the chief cannot raise its own limit');
select throws_ok($$select public.update_bot('cccccccc-0000-4000-8000-0000000000c2', 'cccccccc-0000-4000-8000-0000000000c1', '{"daily_create_cap": 500}')$$, 'P0001', 'limit_out_of_range', 'nor set a huge one for another bot');
select lives_ok($$select public.update_bot('cccccccc-0000-4000-8000-0000000000c2', 'cccccccc-0000-4000-8000-0000000000c1', '{"daily_create_cap": 6}')$$, 'a small change for a worker is fine');
-- proposals and knowledge entries: higher for the chief only
do $$ begin for i in 1..10 loop perform public.submit_proposal('cccccccc-0000-4000-8000-0000000000c2', 'p' || i, 'b'); end loop; end $$;
select throws_ok($$select public.submit_proposal('cccccccc-0000-4000-8000-0000000000c2', 'p11', 'b')$$, 'P0001', 'daily_cap_reached', 'the chief can make 10 proposals a day, not more');
do $$ begin for i in 1..3 loop perform public.submit_proposal('cccccccc-0000-4000-8000-0000000000c1', 'w' || i, 'b'); end loop; end $$;
select throws_ok($$select public.submit_proposal('cccccccc-0000-4000-8000-0000000000c1', 'w4', 'b')$$, 'P0001', 'daily_cap_reached', 'a worker stays at 3');
do $$ begin for i in 1..40 loop perform public.log_entry('cccccccc-0000-4000-8000-0000000000c2', '99999999-0000-4000-8000-0000000000c1', 'note', 'entry ' || i, '{}'::jsonb); end loop; end $$;
select throws_ok($$select public.log_entry('cccccccc-0000-4000-8000-0000000000c2', '99999999-0000-4000-8000-0000000000c1', 'note', 'entry 41', '{}'::jsonb)$$, 'P0001', 'daily_cap_reached', 'the chief can log 40 knowledge entries a day');
-- the owner sees and changes them
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
set local role authenticated;
select is((public.owner_bot_profile('cccccccc-0000-4000-8000-0000000000c2')->'bot'->>'daily_create_cap')::int, 40, 'the bot profile shows the limit');
select public.owner_update_bot('cccccccc-0000-4000-8000-0000000000c2', '{"daily_create_cap": 60, "doing_cap": 5}');
select is((select daily_create_cap || '/' || doing_cap from public.bots where name = 'lm-chief'), '60/5', 'the owner can change both limits, the chief included');
select throws_ok($$select public.owner_update_bot('cccccccc-0000-4000-8000-0000000000c2', '{"daily_create_cap": 5000}')$$, 'P0001', 'limit_out_of_range', 'within a sane range');
select * from finish();
rollback;
