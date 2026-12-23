-- The observer sees refusals with tool and code, and counts by code (made-up data).
begin;
select plan(4);
insert into public.bots (id, name, platform, role) values
  ('cccccccc-0000-4000-8000-0000000000f1', 'obs-r', 'test', 'observer'),
  ('cccccccc-0000-4000-8000-0000000000f2', 'wrk-r', 'test', 'worker');
select public.log_refusal('cccccccc-0000-4000-8000-0000000000f2', 'create_task', 'daily_cap_reached');
select public.log_refusal('cccccccc-0000-4000-8000-0000000000f2', 'create_task', 'daily_cap_reached');
select public.log_refusal('cccccccc-0000-4000-8000-0000000000f2', 'claim_task', 'connection_cap_reached');
select is(public.observer_overview('cccccccc-0000-4000-8000-0000000000f1')->'recent_refusals'->0->>'code', 'connection_cap_reached', 'the newest refusal comes first with its code');
select is(public.observer_overview('cccccccc-0000-4000-8000-0000000000f1')->'recent_refusals'->0->>'tool', 'claim_task', 'and its tool');
select is((public.observer_overview('cccccccc-0000-4000-8000-0000000000f1')->'refusals_24h_by_code'->>'daily_cap_reached')::int, 2, 'counts by code');
select is(public.observer_overview('cccccccc-0000-4000-8000-0000000000f1')::text like '%arguments%', false, 'no arguments are returned');
select * from finish();
rollback;
