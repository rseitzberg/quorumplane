-- Database test (pgTAP): proposals can only be decided by the owner, and bots cannot decide.
begin;
-- the limits are switched off after a release (migration 20261225000000); these tests check them
update public.deployment_settings set value = '1' where key in ('writes_limit_on', 'starts_limit_on');
select plan(6);

insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.bots (id, name, platform) values ('cccccccc-0000-4000-8000-000000000003', 'pt-bot', 'test');
select ok((select (public.submit_proposal('cccccccc-0000-4000-8000-000000000003', 't1', 'b', 'purchase', null)->>'status') = 'pending'), 'a bot can submit a proposal');
select public.submit_proposal('cccccccc-0000-4000-8000-000000000003', 't2', 'b');
select public.submit_proposal('cccccccc-0000-4000-8000-000000000003', 't3', 'b');
select throws_ok($$select public.submit_proposal('cccccccc-0000-4000-8000-000000000003', 't4', 'b')$$, 'P0001', 'daily_cap_reached', 'the fourth proposal in a day is refused');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_decide_proposal((select id from public.proposals limit 1), true)$$, 'P0001', 'not_owner', 'a non-owner cannot decide');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select ok((select public.owner_decide_proposal((select id from public.proposals order by created_at limit 1), true)->>'status') = 'approved', 'the owner approves');
select throws_ok($$select public.owner_decide_proposal((select id from public.proposals where status = 'approved' limit 1), false)$$, 'P0001', 'not_pending', 'a decided proposal cannot be changed');

-- owner can clear a lane with an empty list
reset role;
update public.bots set lane_projects = array[gen_random_uuid()] where name = 'pt-bot';
set local role authenticated;
select public.owner_update_bot('cccccccc-0000-4000-8000-000000000003', '{"lane_projects":[]}'::jsonb);
reset role;
select is((select cardinality(lane_projects) from public.bots where name = 'pt-bot'), 0, 'an empty lane list clears the lane');

select * from finish();
rollback;
