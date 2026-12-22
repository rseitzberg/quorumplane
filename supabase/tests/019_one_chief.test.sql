-- Only one active chief of staff; a paused standby is allowed.
begin;
select plan(7);
insert into public.bots (id, name, platform, role) values ('cccccccc-0000-4000-8000-0000000000e1', 'oc-chief', 'test', 'chief_of_staff');
select throws_ok($$insert into public.bots (name, platform, role) values ('oc-second', 'test', 'chief_of_staff')$$, 'P0001', 'only_one_active_chief_of_staff', 'a second active chief cannot be added');
select lives_ok($$insert into public.bots (id, name, platform, role, paused) values ('cccccccc-0000-4000-8000-0000000000e2', 'oc-standby', 'test', 'chief_of_staff', true)$$, 'a paused standby chief can');
select throws_ok($$update public.bots set paused = false where id = 'cccccccc-0000-4000-8000-0000000000e2'$$, 'P0001', 'only_one_active_chief_of_staff', 'the standby cannot be switched on while the chief is active');
insert into public.bots (id, name, platform, role) values ('cccccccc-0000-4000-8000-0000000000e3', 'oc-worker', 'test', 'worker');
select throws_ok($$update public.bots set role = 'chief_of_staff' where id = 'cccccccc-0000-4000-8000-0000000000e3'$$, 'P0001', 'only_one_active_chief_of_staff', 'a worker cannot be promoted while a chief is active');
select lives_ok($$update public.bots set paused = true where id = 'cccccccc-0000-4000-8000-0000000000e1'$$, 'pausing the chief is fine');
select lives_ok($$update public.bots set paused = false where id = 'cccccccc-0000-4000-8000-0000000000e2'$$, 'then the standby can take over');
select is((select count(*)::int from public.bots where role = 'chief_of_staff' and not paused and name like 'oc-%'), 1, 'exactly one active chief');
select * from finish();
rollback;
