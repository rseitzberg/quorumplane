-- The owner reads and sets the daily limits; only bots still on the old default move (made-up data).
begin;
select plan(14);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.bots (id, name, platform, role, daily_create_cap) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'lim-default', 'test', 'worker', 10),
  ('cccccccc-0000-4000-8000-0000000000e2', 'lim-raised', 'test', 'worker', 25);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_get_daily_limits()$$, 'P0001', 'not_owner', 'a non-owner cannot read the limits');
select throws_ok($$select public.owner_set_daily_limits(10,40,20,60,10,30)$$, 'P0001', 'not_owner', 'a non-owner cannot set them');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(public.owner_get_daily_limits()->'tasks'->>'per_bot', '10', 'tasks per bot starts at 10');
select is(public.owner_get_daily_limits()->'entries'->>'shared', '60', 'entries shared starts at 60');
select is(public.owner_get_daily_limits()->'requests'->>'per_bot', '10', 'requests per bot starts at 10');
select throws_ok($$select public.owner_set_daily_limits(0,40,20,60,10,30)$$, 'P0001', 'limit_out_of_range', 'zero is out of range');
select throws_ok($$select public.owner_set_daily_limits(10,501,20,60,10,30)$$, 'P0001', 'limit_out_of_range', 'shared over 500 is out of range');
select throws_ok($$select public.owner_set_daily_limits(50,40,20,60,10,30)$$, 'P0001', 'limit_per_bot_over_shared', 'per bot over shared is refused');
select is(public.owner_set_daily_limits(15,50,25,80,12,36)->'tasks'->>'per_bot', '15', 'a valid change is returned');
reset role;
select is((select daily_create_cap from public.bots where name = 'lim-default'), 15, 'a bot on the old default moves');
select is((select daily_create_cap from public.bots where name = 'lim-raised'), 25, 'a bot raised by hand keeps its number');
select is((select column_default from information_schema.columns where table_schema='public' and table_name='bots' and column_name='daily_create_cap'), '15', 'new bots get the new default');
select is((select count(*)::int from public.events where kind = 'owner_daily_limits'), 1, 'the change is logged');
select throws_ok($$set local role anon; select public.owner_get_daily_limits()$$, '42501', null, 'logged-out calls are refused');
select * from finish();
rollback;
