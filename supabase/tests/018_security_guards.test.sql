-- Security guards: no first-user owner, and public read only on a project marked as the demo.
begin;
select plan(10);
-- no owner yet: a signed-in user's OAuth client does not become an owner or get a bot
select throws_ok($$select public.bot_for_oauth('client-x', 'bbbbbbbb-0000-4000-8000-000000000002', 'Stranger')$$, 'P0001', 'unknown_bot', 'with no owner set, nobody becomes the owner by signing in');
select is((select count(*)::int from public.owners), 0, 'the owners table is still empty');
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
select throws_ok($$select public.bot_for_oauth('client-y', 'bbbbbbbb-0000-4000-8000-000000000002', 'Stranger')$$, 'P0001', 'unknown_bot', 'a non-owner still gets no bot');
select lives_ok($$select public.bot_for_oauth('client-z', 'aaaaaaaa-0000-4000-8000-000000000001', 'Claude')$$, 'the owner can enroll a bot');
-- public read
delete from public.deployment_settings where key in ('public_read', 'environment');
select throws_ok($$insert into public.deployment_settings (key, value) values ('public_read', 'true')$$, 'P0001', 'public_read_only_on_demo', 'public read cannot be turned on in a project not marked as the demo');
insert into public.deployment_settings (key, value) values ('environment', 'demo');
select lives_ok($$insert into public.deployment_settings (key, value) values ('public_read', 'true')$$, 'it can in the demo');
-- shared memory: size limits and nothing about recovery
insert into public.bots (id, name, platform, role) values ('cccccccc-0000-4000-8000-0000000000d1', 'sg-bot', 'test', 'worker');
select throws_ok($$select public.write_memory('cccccccc-0000-4000-8000-0000000000d1', 'k', repeat('x', 20001), 0)$$, 'P0001', 'note_size', 'a huge memory note is refused');
select throws_ok($$select public.write_memory('cccccccc-0000-4000-8000-0000000000d1', 'Personal - Recovery notes', 'x', 0)$$, 'P0001', 'memory_key_refused', 'no memory about recovery');
select throws_ok($$select public.read_memory('cccccccc-0000-4000-8000-0000000000d1', 'recovery')$$, 'P0001', 'memory_key_refused', 'nor reading it');
select lives_ok($$select public.write_memory('cccccccc-0000-4000-8000-0000000000d1', 'normal-key', 'ok', 0)$$, 'a normal note still works');
select * from finish();
rollback;
