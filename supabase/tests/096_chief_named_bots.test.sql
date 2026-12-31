-- Named bots under the chief's connection (one Grok connector for several bots): only while the chief key is on, each always keyed.
begin;
select plan(14);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-0000000000c5');
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.bots (id, name, platform, role, lane_projects, token_hash) values
  ('cccccccc-0000-4000-8000-0000000000c5', 'cn-chief', 'grok', 'chief_of_staff', '{}', 'h-cn-chief'),
  ('cccccccc-0000-4000-8000-0000000000c6', 'cn-conn', 'claude', 'worker', '{}', 'h-cn-conn');
select throws_ok($$select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000c5', 'cn-scout', 'scout', '{}')$$, 'P0001', 'invalid_connection', 'no named bot under a chief without a chief key');
update public.bots set chief_key_required = true, chief_key_salt = 's', chief_key_hash = 'h' where id = 'cccccccc-0000-4000-8000-0000000000c5';
select lives_ok($$select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000c5', 'cn-scout', 'scout', '{}')$$, 'with the chief key on, a named bot can be added');
select ok((select key_required and key_hash is null from public.bots where name = 'cn-scout'), 'it needs a key from the start');
select is(public.sub_bot_for_key('cccccccc-0000-4000-8000-0000000000c5', 'cn-scout', null), null, 'without its key it cannot be used');
create temp table k as select public._mint_bot_key((select id from public.bots where name = 'cn-scout')) as key;
select is(public.sub_bot_for_key('cccccccc-0000-4000-8000-0000000000c5', 'cn-scout', (select key from k)), (select id from public.bots where name = 'cn-scout'), 'with its key it works');
select ok(public.wake_pass((select id from public.bots where name = 'cn-scout')) like 'qps-%', 'its automatic start can carry a pass');
select throws_ok($$update public.bots set key_required = false where name = 'cn-scout'$$, 'P0001', 'invalid_connection', 'the key requirement cannot be switched off');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000c5","role":"authenticated"}', true);
select throws_ok(format($$select public.owner_bot_key_remove(%L)$$, (select id from public.bots where name = 'cn-scout')), 'P0001', 'key_required_under_chief', 'the owner cannot remove it either');
reset role;
select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000c6', 'cn-proj', 'worker', '{}');
update public.bots set role = 'worker' where id = 'cccccccc-0000-4000-8000-0000000000c5';
update public.bots set role = 'chief_of_staff', chief_key_required = true, chief_key_salt = 's', chief_key_hash = 'h' where id = 'cccccccc-0000-4000-8000-0000000000c6';
select throws_ok($$select public.sub_bot_for_key('cccccccc-0000-4000-8000-0000000000c6', 'cn-proj', null)$$, 'P0001', 'sub_bot_not_allowed', 'an older keyless bot under a connection made chief later cannot be used');
update public.bots set role = 'worker' where id = 'cccccccc-0000-4000-8000-0000000000c6';
update public.bots set role = 'chief_of_staff' where id = 'cccccccc-0000-4000-8000-0000000000c5';
select is(public._may_hold_access('cccccccc-0000-4000-8000-0000000000c5'), null, 'a keyed chief with named bots can still be given private access');
select is(public._may_hold_access('cccccccc-0000-4000-8000-0000000000c6'), 'connection_has_project_bots', 'a shared connection still cannot');
update public.bots set chief_key_required = false where id = 'cccccccc-0000-4000-8000-0000000000c5';
select throws_ok($$select public.sub_bot_for_key('cccccccc-0000-4000-8000-0000000000c5', 'cn-scout', 'x')$$, 'P0001', 'sub_bot_not_allowed', 'with the chief key off the named bots stop working');
select is(public._may_hold_access('cccccccc-0000-4000-8000-0000000000c5'), 'connection_has_project_bots', 'and the chief connection can no longer be granted');
select throws_ok($$select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000c5', 'cn-two', 'worker', '{}')$$, 'P0001', 'invalid_connection', 'and no new one can be added');
select * from finish();
rollback;
