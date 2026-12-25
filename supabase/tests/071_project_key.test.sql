-- The project key: a locked project bot is reachable only with its key; the hash is never readable; the owner alone makes keys.
begin;
select plan(11);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-0000000000e1');
insert into public.bots (id, name, platform, role, lane_projects, token_hash) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'pk-conn', 'claude', 'worker', '{}', 'h-pk-conn');
update public.bots set paused = true where role = 'chief_of_staff';
select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000e1', 'pk-sub', 'worker', '{}');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
create temp table k as select public.owner_bot_key_make((select id from public.bots where name = 'pk-sub')) as key;
grant all on k to public;
select matches((select key from k), '^qpk-[0-9a-f]{32}$', 'the owner gets a key of the expected shape');
select throws_ok($$select public.owner_bot_key_make((select id from public.bots where name = 'pk-conn'))$$, 'P0001', 'not_a_project_bot', 'a connection cannot be locked, only a project bot');
select throws_ok($$select key_hash from public.bots$$, '42501', null, 'the hash is not readable by a signed-in user');
select throws_ok($$select key_salt from public.bots$$, '42501', null, 'the salt is not readable by a signed-in user');
select ok((select key_required from public.bots where name = 'pk-sub'), 'the lock shows as on');
reset role;
select is(public.sub_bot_for_key('cccccccc-0000-4000-8000-0000000000e1', 'pk-sub', (select key from k)), (select id from public.bots where name = 'pk-sub'), 'the right key gives the bot');
select is(public.sub_bot_for_key('cccccccc-0000-4000-8000-0000000000e1', 'pk-sub', 'qpk-wrong'), null, 'a wrong key gives nothing');
select is(public.sub_bot_for_key('cccccccc-0000-4000-8000-0000000000e1', 'pk-sub', null), null, 'no key gives nothing');
select throws_ok($$select public.sub_bot_for('cccccccc-0000-4000-8000-0000000000e1', 'pk-sub')$$, 'P0001', 'unknown_sub_bot', 'the plain lookup refuses a locked bot');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-0000000000e2","role":"authenticated"}', true);
select throws_ok($$select public.owner_bot_key_make((select id from public.bots where name = 'pk-sub'))$$, 'P0001', 'owner_only', 'only the owner makes a key');
reset role;
select is((select count(*)::int from public.security_events where kind = 'project_key_made'), 1, 'making a key leaves one security event with no key in it');
select * from finish();
rollback;
