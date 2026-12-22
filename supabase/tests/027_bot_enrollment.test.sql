-- Removing a bot is only possible when it has no history; platform guesses are marked.
begin;
select plan(9);
insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000a1');
insert into public.bots (id, name, platform, role) values
  ('cccccccc-0000-4000-8000-0000000000d1', 'unused-bot', 'unknown', 'worker'),
  ('cccccccc-0000-4000-8000-0000000000d2', 'used-bot', 'unknown', 'worker'),
  ('cccccccc-0000-4000-8000-0000000000d3', 'parent-bot', 'unknown', 'worker');
insert into public.events (actor, kind, payload) values ('used-bot', 'claim', '{}'), ('unused-bot', 'bot_enrolled', '{}');
select is(public._guess_platform('Claude'), 'claude', 'a registered name of Claude gives claude');
select is(public._guess_platform('ChatGPT connector'), 'chatgpt', 'ChatGPT');
select is(public._guess_platform('Scripted thing'), null, 'an unknown name gives nothing');
select throws_ok($$select public.owner_remove_bot('cccccccc-0000-4000-8000-0000000000d1')$$, 'P0001', 'not_owner', 'only the owner can remove a bot');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select public.owner_remove_bot('cccccccc-0000-4000-8000-0000000000d2')$$, 'P0001', 'bot_has_history', 'a bot with history cannot be removed');
select is((public.owner_remove_bot('cccccccc-0000-4000-8000-0000000000d1')->>'removed'), 'unused-bot', 'a bot with no history can');
reset role;
select is((select count(*) from public.bots where name = 'unused-bot'), 0::bigint, 'and it is gone');
select is((select count(*) from public.events where kind = 'bot_removed'), 1::bigint, 'the removal is logged');
update public.bots set platform = 'gemini' where id = 'cccccccc-0000-4000-8000-0000000000d3';
select is((select platform_source from public.bots where id = 'cccccccc-0000-4000-8000-0000000000d3'), 'owner', 'a platform change by hand is marked as the owner''s');
select * from finish();
rollback;
