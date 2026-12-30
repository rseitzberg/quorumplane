-- Waking a Grok bot: which addresses the owner can save for which platform, and the words used when Grok refuses.
begin;
select plan(11);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-0000000000e1');
insert into public.bots (id, name, platform, role, lane_projects, token_hash) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'gw-grok', 'grok', 'scout', '{}', 'h-gw-grok'),
  ('cccccccc-0000-4000-8000-0000000000e2', 'gw-claude', 'claude', 'worker', '{}', 'h-gw-claude'),
  ('cccccccc-0000-4000-8000-0000000000e3', 'gw-gemini', 'gemini', 'worker', '{}', 'h-gw-gemini');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
select lives_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000e1', 'https://hooks.example.com/routines/abc123', 'not-a-real-key-000000', 3)$$, 'a Grok bot takes a webhook address');
select lives_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000e2', 'https://api.anthropic.com/v1/claude_code/routines/standin0test/fire', 'not-a-real-token-0000', 3)$$, 'a Claude bot takes its fire address as before');
select throws_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000e2', 'https://hooks.example.com/routines/abc123', 'not-a-real-token-0000', 3)$$, 'P0001', 'wake_url_invalid', 'a Claude bot takes no other address');
select throws_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000e3', 'https://hooks.example.com/routines/abc123', 'not-a-real-token-0000', 3)$$, 'P0001', 'wake_url_invalid', 'a platform that cannot be woken takes no address');
select throws_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000e1', 'http://hooks.example.com/r/abc', 'not-a-real-key-000000', 3)$$, 'P0001', 'wake_url_invalid', 'plain http is refused');
select throws_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000e1', 'https://10.0.0.1/r/abc', 'not-a-real-key-000000', 3)$$, 'P0001', 'wake_url_invalid', 'a number address is refused');
select throws_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000e1', 'https://user@hooks.example.com/r/abc', 'not-a-real-key-000000', 3)$$, 'P0001', 'wake_url_invalid', 'a name in the address is refused');
select throws_ok($$select public.owner_set_wake('cccccccc-0000-4000-8000-0000000000e1', 'https://hooks.example.com:8443/r/abc', 'not-a-real-key-000000', 3)$$, 'P0001', 'wake_url_invalid', 'an unusual port is refused');
reset role;
insert into public.wake_log (id, bot_id, waiting) values ('dddddddd-0000-4000-8000-0000000000e1', 'cccccccc-0000-4000-8000-0000000000e1', 1);
select lives_ok($$select public.wake_result('dddddddd-0000-4000-8000-0000000000e1', 401, false)$$, 'a refused Grok wake is recorded');
select is((select stopped_reason from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-0000000000e1'), 'refused', 'waking stops');
select ok(exists (select 1 from public.events where payload::text like '%Grok refused the key for gw-grok%')
       or exists (select 1 from public.tasks where details like '%Grok refused the key for gw-grok%'), 'the owner is told in Grok''s words');
select * from finish();
rollback;
