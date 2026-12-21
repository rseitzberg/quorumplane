-- Knowledge-base log: lane-bound filing, unreviewed start, only the owner changes trust.
begin;
select plan(8);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-0000000000e1', 'kb-proj');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'kb-in', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000e1'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000e2', 'kb-out', 'test', 'worker', '{}');

select lives_ok($$select public.log_entry('cccccccc-0000-4000-8000-0000000000e1', 'dddddddd-0000-4000-8000-0000000000e1', 'job_log', 'Job', '{"fix":"x"}')$$, 'a bot in lane files a record');
select throws_ok($$select public.log_entry('cccccccc-0000-4000-8000-0000000000e2', 'dddddddd-0000-4000-8000-0000000000e1', 'job_log', 'Job', '{}')$$, 'P0001', 'out_of_lane', 'a bot outside the lane cannot');
select is((select trust from public.entries limit 1), 'unreviewed', 'records start unreviewed');
select throws_ok($$select public.log_entry('cccccccc-0000-4000-8000-0000000000e1', 'dddddddd-0000-4000-8000-0000000000e1', 'job_log', 'Job', '{}', array[gen_random_uuid()])$$, 'P0001', 'link_not_found', 'a link must point at a record in the project');
select is(jsonb_array_length(public.list_entries('cccccccc-0000-4000-8000-0000000000e2')), 0, 'a bot with no lane reads nothing');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_set_entry_trust((select id from public.entries limit 1), 'approved')$$, 'P0001', 'not_owner', 'a non-owner cannot raise trust');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.owner_set_entry_trust((select id from public.entries limit 1), 'approved')$$, 'the owner approves a record');
reset role;
select is((select trust from public.entries limit 1), 'approved', 'trust is now approved');

select * from finish();
rollback;
