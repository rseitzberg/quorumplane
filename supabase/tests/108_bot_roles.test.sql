-- Roles of the owner's own: they only take away from what a bot's kind could do, and only the owner changes them.
begin;
select plan(14);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000108');
insert into public.bots (id, name, platform, role, lane_projects, token_hash) values
  ('cccccccc-0000-4000-8000-000000000181', 'br-worker', 'claude', 'worker', '{}', 'h-br-1'),
  ('cccccccc-0000-4000-8000-000000000182', 'br-chief', 'grok', 'chief_of_staff', '{}', 'h-br-2');
select ok(public.can('cccccccc-0000-4000-8000-000000000181', 'create_task'), 'with no roles given the kind decides');
select is(cardinality(public.denied_actions('cccccccc-0000-4000-8000-000000000181')), 0, 'and nothing is denied');
set local role authenticated;
set local request.jwt.claims to '{"sub":"aaaaaaaa-0000-4000-8000-000000000108","role":"authenticated"}';
create temp table made as select public.owner_save_role('Quiet', array['list_tasks'])->>'name' as quiet, public.owner_save_role('Writer', array['add_note'])->>'name' as writer;
select throws_ok($$select public.owner_save_role('Boss', array['pause_bot'])$$, 'P0001', 'permission_not_allowed', 'a role cannot hand out chief actions');
select throws_ok($$select public.owner_save_role('quiet', array['add_note'])$$, 'P0001', 'role_exists', 'names are not repeated');
select public.owner_set_bot_roles('cccccccc-0000-4000-8000-000000000181', array[(select quiet from made)]);
select throws_ok($$select public.owner_set_bot_roles('cccccccc-0000-4000-8000-000000000182', array[(select quiet from made)])$$, 'P0001', 'bot_not_eligible', 'the chief keeps its role');
select throws_ok($$select public.owner_delete_role((select quiet from made))$$, 'P0001', 'role_in_use', 'a role in use is not deleted');
reset role;
select ok(not public.can('cccccccc-0000-4000-8000-000000000181', 'create_task'), 'a role takes away');
select ok(public.can('cccccccc-0000-4000-8000-000000000181', 'list_tasks'), 'and keeps what it names');
select ok(public.can('cccccccc-0000-4000-8000-000000000181', 'get_rules'), 'the rules can always be read');
set local role authenticated;
select public.owner_set_bot_roles('cccccccc-0000-4000-8000-000000000181', array[(select quiet from made), (select writer from made)]);
reset role;
select ok(public.can('cccccccc-0000-4000-8000-000000000181', 'add_note') and public.can('cccccccc-0000-4000-8000-000000000181', 'list_tasks'), 'two roles add up');
select ok(not public.can('cccccccc-0000-4000-8000-000000000181', 'brief_facts'), 'never more than the kind');
set local request.jwt.claims to '{"sub":"aaaaaaaa-0000-4000-8000-000000000999","role":"authenticated"}';
set local role authenticated;
select throws_ok($$select public.owner_save_role('X', array['add_note'])$$, 'P0001', 'not_owner', 'a stranger cannot make roles');
select throws_ok($$select public.owner_set_bot_roles('cccccccc-0000-4000-8000-000000000181', '{}')$$, 'P0001', 'not_owner', 'or give them');
select throws_ok($$select public.can('cccccccc-0000-4000-8000-000000000181', 'add_note')$$, '42501', null, 'can() is the server''s alone');
reset role;
select * from finish();
rollback;
