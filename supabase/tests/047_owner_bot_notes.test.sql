-- The owner reads a bot's scratch pad; nobody else does; recovery notes stay out (made-up data).
begin;
select plan(7);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.bots (id, name, platform, role) values
  ('cccccccc-0000-4000-8000-0000000000d1', 'pad-bot', 'test', 'worker'),
  ('cccccccc-0000-4000-8000-0000000000d2', 'other-bot', 'test', 'worker');
insert into public.memory_notes (scope, bot_id, key, content, updated_by) values
  ('bot', 'cccccccc-0000-4000-8000-0000000000d1', 'plan', 'first idea', 'pad-bot'),
  ('bot', 'cccccccc-0000-4000-8000-0000000000d1', 'recover-codes', 'never shown', 'pad-bot'),
  ('bot', 'cccccccc-0000-4000-8000-0000000000d2', 'theirs', 'other pad', 'other-bot');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_bot_notes('cccccccc-0000-4000-8000-0000000000d1')$$, 'P0001', 'not_owner', 'a non-owner is refused');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(jsonb_array_length(public.owner_bot_notes('cccccccc-0000-4000-8000-0000000000d1')), 1, 'the owner gets the bot''s notes, not the recovery one');
select is(public.owner_bot_notes('cccccccc-0000-4000-8000-0000000000d1')->0->>'content', 'first idea', 'with their content');
select is(public.owner_bot_notes('cccccccc-0000-4000-8000-0000000000d1')::text like '%other pad%', false, 'and not another bot''s pad');
select is(public.owner_bot_notes('cccccccc-0000-4000-8000-0000000000d1')::text like '%never shown%', false, 'recovery is never returned');
select throws_ok($$select public.owner_bot_notes(gen_random_uuid())$$, 'P0001', 'unknown_bot', 'an unknown bot is refused');
reset role;
select throws_ok($$set local role anon; select public.owner_bot_notes('cccccccc-0000-4000-8000-0000000000d1')$$, '42501', null, 'logged-out calls are refused');
select * from finish();
rollback;
