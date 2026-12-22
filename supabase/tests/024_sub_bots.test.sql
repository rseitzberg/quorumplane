-- Sub-bots: a connection can act only as its own sub-bots; never as another connection's, the chief, or nothing.
begin;
select plan(11);
insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-0000000000f1', 'sub-A'), ('dddddddd-0000-4000-8000-0000000000f2', 'sub-B');
insert into public.bots (id, name, platform, role, lane_projects, token_hash) values
  ('cccccccc-0000-4000-8000-0000000000f1', 'conn-1', 'claude', 'worker', '{}', 'h-conn-1'),
  ('cccccccc-0000-4000-8000-0000000000f2', 'conn-2', 'claude', 'worker', '{}', 'h-conn-2'),
  ('cccccccc-0000-4000-8000-0000000000f3', 'conn-chief', 'grok', 'chief_of_staff', '{}', 'h-conn-chief');
update public.bots set paused = true where role = 'chief_of_staff' and name <> 'conn-chief';
select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000f1', 'sub-a', 'worker', array['dddddddd-0000-4000-8000-0000000000f1'::uuid]);
select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000f2', 'sub-b', 'reviewer', array['dddddddd-0000-4000-8000-0000000000f2'::uuid]);

select is((select parent_bot from public.bots where name = 'sub-a'), 'cccccccc-0000-4000-8000-0000000000f1'::uuid, 'a sub-bot belongs to its connection');
select ok(public.sub_bot_for('cccccccc-0000-4000-8000-0000000000f1', 'sub-a') is not null, 'the connection can act as its own sub-bot');
select throws_ok($$select public.sub_bot_for('cccccccc-0000-4000-8000-0000000000f1', 'sub-b')$$, 'P0001', 'unknown_sub_bot', 'not as another connection''s sub-bot');
select throws_ok($$select public.sub_bot_for('cccccccc-0000-4000-8000-0000000000f1', 'conn-2')$$, 'P0001', 'unknown_sub_bot', 'not as another connection');
select throws_ok($$select public.sub_bot_for('cccccccc-0000-4000-8000-0000000000f1', 'nobody')$$, 'P0001', 'unknown_sub_bot', 'not as one that does not exist');
select throws_ok($$select public.sub_bot_for('cccccccc-0000-4000-8000-0000000000f3', 'sub-a')$$, 'P0001', 'sub_bot_not_allowed', 'the chief of staff connection cannot use it');
select throws_ok($$select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000f3', 'sub-c', 'worker', '{}')$$, 'P0001', 'invalid_connection', 'no sub-bot under the chief of staff');
select throws_ok($$select public._add_sub_bot('test', (select id from public.bots where name = 'sub-a'), 'sub-d', 'worker', '{}')$$, 'P0001', 'invalid_connection', 'no sub-bot under a sub-bot');
select throws_ok($$update public.bots set role = 'chief_of_staff', paused = true where name = 'sub-a'$$, '23514', null, 'a sub-bot can never become the chief of staff');
update public.bots set paused = true where id = 'cccccccc-0000-4000-8000-0000000000f1';
select throws_ok($$select public.sub_bot_for('cccccccc-0000-4000-8000-0000000000f1', 'sub-a')$$, 'P0001', 'bot_paused', 'a paused connection stops its sub-bots');
select throws_ok($$select public.owner_add_sub_bot('cccccccc-0000-4000-8000-0000000000f2', 'sub-e', 'worker', '{}')$$, 'P0001', 'not_owner', 'only the owner (or the chief) creates one');
select * from finish();
rollback;
