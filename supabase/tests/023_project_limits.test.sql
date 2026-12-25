-- Project limits: last_touched follows activity, quiet projects are flagged, open projects have a weekly
-- cap on claims outside a sprint, parked/closed take no work, at most 3 in focus, limits are Robert's to change.
begin;
-- the limits are switched off after a release (migration 20261225000000); these tests check them
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(19);
insert into public.projects (id, name, last_touched, state) values
  ('dddddddd-0000-4000-8000-0000000000e1', 'lim-open', now(), 'open'),
  ('dddddddd-0000-4000-8000-0000000000e2', 'lim-quiet', now() - interval '20 days', 'open'),
  ('dddddddd-0000-4000-8000-0000000000e3', 'lim-quiet-empty', now() - interval '20 days', 'open'),
  ('dddddddd-0000-4000-8000-0000000000e4', 'lim-focus', now(), 'open'),
  ('dddddddd-0000-4000-8000-0000000000e5', 'lim-parked', now(), 'open'),
  ('dddddddd-0000-4000-8000-0000000000e6', 'lim-private-quiet', now() - interval '30 days', 'open');
update public.projects set state = 'focus' where id = 'dddddddd-0000-4000-8000-0000000000e4';
update public.projects set state = 'parked' where id = 'dddddddd-0000-4000-8000-0000000000e5';
update public.projects set private = true where id = 'dddddddd-0000-4000-8000-0000000000e6';
insert into public.bots (id, name, platform, role, lane_projects, doing_cap) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'lim-bot', 'test', 'worker',
   array['dddddddd-0000-4000-8000-0000000000e1'::uuid, 'dddddddd-0000-4000-8000-0000000000e4'::uuid, 'dddddddd-0000-4000-8000-0000000000e5'::uuid], 20),
  ('cccccccc-0000-4000-8000-0000000000e2', 'lim-chief', 'test', 'chief_of_staff', '{}', 3);
update public.bots set paused = true where role = 'chief_of_staff' and name <> 'lim-chief';
-- a quiet project with unfinished work, one without, and a private one
insert into public.tasks (project_id, title, status) values
  ('dddddddd-0000-4000-8000-0000000000e2', 'old unfinished', 'next'),
  ('dddddddd-0000-4000-8000-0000000000e6', 'private quiet', 'next');
update public.projects set last_touched = now() - interval '20 days' where id in ('dddddddd-0000-4000-8000-0000000000e2');
update public.projects set last_touched = now() - interval '30 days' where id = 'dddddddd-0000-4000-8000-0000000000e6';

select is((select jsonb_array_length(public.quiet_projects(10))), 1, 'only the quiet project with unfinished work is flagged');
select is((public.quiet_projects(10)->0->>'name'), 'lim-quiet', 'it is the right one');
select ok((public.my_brief('cccccccc-0000-4000-8000-0000000000e2')->'quiet_projects') is not null, 'the chief of staff brief carries quiet projects');
select ok(not (public.my_brief('cccccccc-0000-4000-8000-0000000000e1') ? 'quiet_projects'), 'a worker brief does not');
-- activity touches the project
update public.projects set last_touched = now() - interval '5 days' where id = 'dddddddd-0000-4000-8000-0000000000e1';
insert into public.tasks (project_id, title, status) values ('dddddddd-0000-4000-8000-0000000000e1', 'touch me', 'next');
select ok((select last_touched > now() - interval '1 minute' from public.projects where id = 'dddddddd-0000-4000-8000-0000000000e1'), 'a new task touches its project');
select is((select jsonb_array_length(public.quiet_projects(10))), 1, 'a touched project is not quiet');

-- the cap: open project, default 5 claims a week outside a sprint
insert into public.tasks (project_id, title, status)
  select 'dddddddd-0000-4000-8000-0000000000e1', 'bg ' || g, 'next' from generate_series(1, 7) g;
select lives_ok(format($$select public.claim_task('cccccccc-0000-4000-8000-0000000000e1', %L)$$, (select id from public.tasks where title = 'bg 1')), 'claim 1 of the weekly cap');
select lives_ok(format($$select public.claim_task('cccccccc-0000-4000-8000-0000000000e1', %L)$$, (select id from public.tasks where title = 'bg 2')), 'claim 2');
select lives_ok(format($$select public.claim_task('cccccccc-0000-4000-8000-0000000000e1', %L)$$, (select id from public.tasks where title = 'bg 3')), 'claim 3');
select lives_ok(format($$select public.claim_task('cccccccc-0000-4000-8000-0000000000e1', %L)$$, (select id from public.tasks where title = 'bg 4')), 'claim 4');
select lives_ok(format($$select public.claim_task('cccccccc-0000-4000-8000-0000000000e1', %L)$$, (select id from public.tasks where title = 'bg 5')), 'claim 5');
select throws_ok(format($$select public.claim_task('cccccccc-0000-4000-8000-0000000000e1', %L)$$, (select id from public.tasks where title = 'bg 6')), 'P0001', 'project_cap_reached', 'claim 6 is over the weekly cap');
-- Robert changes the numbers
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-0000000000a1') on conflict do nothing;
set local role authenticated; select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
select is((public.owner_set_limits(14, 6)->>'open_cap')::int, 6, 'Robert raises the cap');
select throws_ok($$select public.owner_set_limits(0, 6)$$, 'P0001', 'limit_out_of_range', 'a silly value is refused');
select public.owner_set_project_state('dddddddd-0000-4000-8000-0000000000e1', 'focus');
reset role;
select lives_ok(format($$select public.claim_task('cccccccc-0000-4000-8000-0000000000e1', %L)$$, (select id from public.tasks where title = 'bg 6')), 'a focus project has no cap');
insert into public.tasks (project_id, title, status) values ('dddddddd-0000-4000-8000-0000000000e5', 'parked work', 'next');
select throws_ok(format($$select public.claim_task('cccccccc-0000-4000-8000-0000000000e1', %L)$$, (select id from public.tasks where title = 'parked work')), 'P0001', 'project_parked', 'a parked project takes no claims');
-- at most 3 in focus
update public.projects set state = 'focus' where id in ('dddddddd-0000-4000-8000-0000000000e2', 'dddddddd-0000-4000-8000-0000000000e3');
set local role authenticated; select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
select lives_ok($$select public.owner_set_project_state('dddddddd-0000-4000-8000-0000000000e5', 'focus')$$, 'there is no limit on focus projects any more');
select throws_ok($$select public.owner_set_project_state('dddddddd-0000-4000-8000-0000000000e5', 'nonsense')$$, 'P0001', 'invalid_project_state', 'an unknown state is refused');
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$select public.owner_set_limits(14, 6)$$, 'P0001', 'not_owner', 'anyone but the owner is refused');
select * from finish();
rollback;
