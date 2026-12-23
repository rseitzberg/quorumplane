-- Standup data: privacy, the window, plans, and the owner's page.
begin;
select plan(22);
insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own45@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000a1');
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.projects (id, name, state) values
  ('99999999-0000-4000-8000-0000000000a1', 'Pub Alpha', 'open'), ('99999999-0000-4000-8000-0000000000a2', 'Pub Quiet', 'open');
insert into public.projects (id, name, state, private) values ('99999999-0000-4000-8000-0000000000a3', 'SECRETPROJ', 'open', true);
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000a1', 'su-chief', 'grok', 'chief_of_staff', '{}', 'su-c'),
  ('cccccccc-0000-4000-8000-0000000000a2', 'su-worker', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000a1'::uuid, '99999999-0000-4000-8000-0000000000a3'::uuid], 'su-w'),
  ('cccccccc-0000-4000-8000-0000000000a3', 'su-observer', 'claude', 'observer', '{}', 'su-o');
-- visible work
insert into public.tasks (id, project_id, title, level, status, owner) values
  ('dddddddd-0000-4000-8000-0000000000a1', '99999999-0000-4000-8000-0000000000a1', 'Visible next one', 'project', 'next', 'su-worker'),
  ('dddddddd-0000-4000-8000-0000000000a2', '99999999-0000-4000-8000-0000000000a1', 'Visible blocked one', 'project', 'blocked', 'su-worker'),
  ('dddddddd-0000-4000-8000-0000000000a3', '99999999-0000-4000-8000-0000000000a1', 'Visible finished one', 'project', 'done', 'su-worker');
insert into public.events (actor, kind, task_id, payload) values ('su-worker', 'status', 'dddddddd-0000-4000-8000-0000000000a3', '{"result":"done"}');
create temp table base as select public.standup_facts('cccccccc-0000-4000-8000-0000000000a1') as f;
-- hidden work of every kind
insert into public.tasks (id, project_id, title, level, status, owner, private) values
  ('dddddddd-0000-4000-8000-0000000000b1', '99999999-0000-4000-8000-0000000000a1', 'SECRETTASK private task', 'project', 'next', 'su-worker', true),
  ('dddddddd-0000-4000-8000-0000000000b2', '99999999-0000-4000-8000-0000000000a3', 'SECRETINPRIVATE task', 'project', 'blocked', 'su-worker', false),
  ('dddddddd-0000-4000-8000-0000000000b3', '99999999-0000-4000-8000-0000000000a1', 'Recover the SECRETRECOVERY key', 'project', 'blocked', 'su-worker', false);
insert into public.tasks (id, project_id, title, level, status, owner, parent_id) values
  ('dddddddd-0000-4000-8000-0000000000b4', '99999999-0000-4000-8000-0000000000a1', 'SECRETCHILD under private', 'project', 'next', 'su-worker', 'dddddddd-0000-4000-8000-0000000000b1');
insert into public.tasks (id, project_id, title, level, status, owner, needs_human, asked_by) values
  ('dddddddd-0000-4000-8000-0000000000b5', '99999999-0000-4000-8000-0000000000a3', 'SECRETASK needs you in private', 'personal', 'inbox', 'robert', true, 'su-worker');
insert into public.events (actor, kind, task_id, payload)
  select 'su-worker', 'status', id, '{"result":"done"}' from public.tasks where title like 'SECRET%' or title like 'Recover the SECRET%';
insert into public.bot_plans (bot, project_id, day, line) values ('su-worker', '99999999-0000-4000-8000-0000000000a3', (now() at time zone 'utc')::date, 'SECRETPLAN in a private project');
select is((public.standup_facts('cccccccc-0000-4000-8000-0000000000a1')->'counts'), (select f->'counts' from base), 'private tasks, private projects and recovery items change no count');
select is(public.standup_facts('cccccccc-0000-4000-8000-0000000000a1')->'projects', (select f->'projects' from base), 'nor any project row');
select is(public.standup_facts('cccccccc-0000-4000-8000-0000000000a1')->'needs_owner', (select f->'needs_owner' from base), 'nor the count of requests waiting on the owner');
select is(public.standup_facts('cccccccc-0000-4000-8000-0000000000a1')->'quiet_left_out', (select f->'quiet_left_out' from base), 'nor the number of quiet projects');
select is(position('SECRET' in public.standup_facts('cccccccc-0000-4000-8000-0000000000a1')::text), 0, 'the secret words appear nowhere in the output');
select is(position('SECRET' in (public.standup_facts('cccccccc-0000-4000-8000-0000000000a1') - 'note')::text), 0, 'not even under another key');
select is((public.standup_facts('cccccccc-0000-4000-8000-0000000000a1')->'counts'->>'done')::int, 1, 'the visible finished task counts');
select ok(public.standup_facts('cccccccc-0000-4000-8000-0000000000a1')::text like '%Visible blocked one%', 'visible titles are listed');
select ok((public.standup_facts('cccccccc-0000-4000-8000-0000000000a1')->>'quiet_left_out')::int >= 1, 'quiet projects are left out and counted');
-- who may call
select throws_ok($$select public.standup_facts('cccccccc-0000-4000-8000-0000000000a2')$$, 'P0001', 'not_chief_of_staff', 'a worker cannot read the standup page');
select throws_ok($$select public.standup_facts('cccccccc-0000-4000-8000-0000000000a3')$$, 'P0001', 'not_chief_of_staff', 'nor an observer');
-- plans
select is((public.set_plan('cccccccc-0000-4000-8000-0000000000a2', E'Write the\nintro  today', '99999999-0000-4000-8000-0000000000a1')->>'plan'), 'Write the intro today', 'a bot sets a one-line plan for a project in its lane');
select throws_ok($$select public.set_plan('cccccccc-0000-4000-8000-0000000000a3', 'x', '99999999-0000-4000-8000-0000000000a1')$$, 'P0001', 'observer_read_only', 'an observer cannot');
select throws_ok($$select public.set_plan('cccccccc-0000-4000-8000-0000000000a2', repeat('x', 201), '99999999-0000-4000-8000-0000000000a1')$$, 'P0001', 'note_size', 'a plan is at most 200 characters');
select throws_ok($$select public.set_plan('cccccccc-0000-4000-8000-0000000000a2', 'x', '99999999-0000-4000-8000-0000000000a2')$$, 'P0001', 'out_of_lane', 'only for a project in its lane');
select throws_ok($$select public.set_plan('cccccccc-0000-4000-8000-0000000000a2', 'x', '99999999-0000-4000-8000-0000000000a3')$$, 'P0001', 'out_of_lane', 'never for a private project');
select ok(public.standup_facts('cccccccc-0000-4000-8000-0000000000a1')::text like '%Write the intro today%', 'the plan shows on its project');
-- the window
select ok((select since from public.standup_windows where day = (now() at time zone 'utc')::date) > now() - interval '25 hours', 'the first standup ever covers the last 24 hours');
delete from public.standup_windows;
insert into public.daily_briefs (day, bot, body, created_at) values ((now() at time zone 'utc')::date - 3, 'su-chief', 'old brief', now() - interval '3 days 2 hours');
select is((select since from public._standup_window()), (select created_at from public.daily_briefs where body = 'old brief'), 'the window starts when the previous brief was filed, so a gap widens it');
select is((select since from public._standup_window()), (select created_at from public.daily_briefs where body = 'old brief'), 'a second run the same day keeps the same window');
delete from public.standup_windows; update public.daily_briefs set created_at = now() - interval '12 days';
select is((select capped from public._standup_window()), true, 'a window never reaches back more than 7 days, and says so');
-- the owner's page
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select ok(public.owner_standup() ? 'yours' and position('SECRETPROJ' in public.owner_standup()::text) = 0, 'the owner page adds his own tasks but still lists no private project work');
reset role;
select * from finish();
rollback;
