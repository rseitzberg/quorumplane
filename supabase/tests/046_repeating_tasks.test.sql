-- Repeating tasks: rules, modes, early finishes, skipping, undo guard (made-up data).
begin;
select plan(22);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-0000000000c1', 'rt-proj');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000c1', 'rt-worker', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000c1'::uuid]);
-- the date arithmetic itself
select is(public._rule_after('{"unit":"day","interval":3,"anchor":"2027-01-01"}', '2027-01-01'), '2027-01-04'::date, 'every 3 days counts from the anchor');
select is(public._rule_after('{"unit":"day","interval":3,"anchor":"2027-01-01"}', '2027-01-04'), '2027-01-07'::date, 'and keeps counting');
select is(public._rule_after('{"unit":"week","interval":2,"weekdays":[1],"anchor":"2027-01-04"}', '2027-01-04'), '2027-01-18'::date, 'every 2 weeks skips the off week');
select is(public._rule_after('{"unit":"week","interval":1,"weekdays":[1,2,3,4,5],"anchor":"2027-01-04"}', '2027-01-08'), '2027-01-11'::date, 'weekdays skip the weekend');
select is(public._rule_after('{"unit":"month","interval":3,"anchor":"2027-01-31"}', '2027-01-31'), '2027-04-30'::date, 'every 3 months from the 31st lands on the last day of April');
select is(public._rule_after('{"unit":"month","interval":1,"anchor":"2027-01-31"}', '2027-02-28'), '2027-03-31'::date, 'the 31st comes back after a short month');
select is(public._rule_after('{"unit":"year","interval":1,"anchor":"2028-02-29"}', '2028-02-29'), '2029-02-28'::date, 'a leap day lands on the 28th in other years');
select is((select next_due from public._next_due('{"unit":"week","interval":1,"weekdays":[1],"anchor":"2027-01-04"}', 'schedule', '2027-01-25', '2027-01-20')), '2027-02-01'::date, 'finishing early moves past both today and the due date');
select is((select skipped from public._next_due('{"unit":"day","interval":1,"anchor":"2027-01-01"}', 'schedule', '2027-01-01', '2027-01-05')), 3, 'missed dates are counted');
select is((select next_due from public._next_due('{"unit":"day","interval":10,"anchor":"2027-01-01"}', 'after_done', '2027-01-01', '2027-01-05')), '2027-01-15'::date, 'after done counts from the finish day');
select throws_ok($$select public._next_due('{"unit":"day","interval":0,"anchor":"2027-01-01"}', 'schedule', null, '2027-01-05')$$, 'P0001', 'repeat_rule_invalid', 'a bad rule is refused');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.owner_add_task('Water plants', null, '2027-01-04', 2, false, null, null, 'next');
select lives_ok($$select public.owner_update_task((select id from public.tasks where title = 'Water plants'), '{"repeat_rule":{"unit":"week","interval":2,"weekdays":[1],"anchor":"2027-01-04"}}')$$, 'the owner sets a rule');
select is((select repeat from public.tasks where title = 'Water plants'), 'custom', 'the short label says custom');
select is((select repeat_mode from public.tasks where title = 'Water plants'), 'schedule', 'the mode defaults to schedule');
select is((public.owner_complete_task((select id from public.tasks where title = 'Water plants'), null, '2027-01-04')->>'next_due'), '2027-01-18', 'finishing returns the next date');
select is((select count(*)::int from public.tasks where title = 'Water plants'), 1, 'there is only ever one open copy');
select throws_ok($$select public.owner_undo_complete((select id from public.tasks where title = 'Water plants'), now() - interval '1 day')$$, 'P0001', 'changed_since_finish', 'undo refuses a stale version');
select lives_ok($$select public.owner_update_task((select id from public.tasks where title = 'Water plants'), '{"priority":1}')$$, 'the task is edited');
select throws_ok($$select public.owner_undo_complete((select id from public.tasks where title = 'Water plants'))$$, 'P0001', 'changed_since_finish', 'undo refuses after a change');
select is((public.owner_skip_task((select id from public.tasks where title = 'Water plants'), '2027-01-18')->>'next_due'), '2027-02-01', 'skip moves on without finishing');
select lives_ok($$select public.owner_stop_repeat((select id from public.tasks where title = 'Water plants'))$$, 'stop repeating');
select is((select repeat from public.tasks where title = 'Water plants'), null, 'the label is cleared too');
reset role;
select * from finish();
rollback;
