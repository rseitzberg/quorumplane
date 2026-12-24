-- Usage counting, loop and rate detection, the brake, the chief's part, and the owner's reads and limits.
begin;
-- the usage brake is switched off after a release (migration 20261225000000); these tests check it
update public.deployment_settings set value = '1' where key = 'usage_brake_on';
select plan(31);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own9@example.test'),
  ('eeeeeeee-0000-4000-8000-0000000000d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'not9@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000d1');
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.bots (id, name, platform, role, oauth_client_id) values ('cccccccc-0000-4000-8000-0000000000d0', 'u-conn', 'claude', 'worker', 'u-conn');
insert into public.bots (id, name, platform, role, parent_bot) values
  ('cccccccc-0000-4000-8000-0000000000d1', 'u-sub-a', 'claude', 'worker', 'cccccccc-0000-4000-8000-0000000000d0'),
  ('cccccccc-0000-4000-8000-0000000000d2', 'u-sub-b', 'claude', 'worker', 'cccccccc-0000-4000-8000-0000000000d0');
insert into public.bots (id, name, platform, role, oauth_client_id) values ('cccccccc-0000-4000-8000-0000000000d3', 'u-chief', 'grok', 'chief_of_staff', 'u-chief');
-- 1. counting
select public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000d1', p_tool => 'list_tasks', p_mode => 'read', p_refused => false, p_in => 100, p_out => 2000, p_sig => 'aaa');
select public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000d1', p_tool => 'add_note', p_mode => 'change', p_refused => true, p_in => 50, p_out => 40, p_notes => 0, p_sig => 'bbb');
select is((select calls from public.bot_usage_hourly where bot_id = 'cccccccc-0000-4000-8000-0000000000d1'), 2, 'every call is counted');
select is((select reads || '/' || changes || '/' || refused || '/' || bytes_in || '/' || bytes_out from public.bot_usage_hourly where bot_id = 'cccccccc-0000-4000-8000-0000000000d1'), '1/1/1/150/2040', 'reads, changes, refusals and bytes');
select is((select refused_streak from public.bot_usage_live where bot_id = 'cccccccc-0000-4000-8000-0000000000d1'), 1, 'a refusal streak is tracked');
select is((select count(*) from public.bot_usage_sigs where bot_id = 'cccccccc-0000-4000-8000-0000000000d1')::int, 2, 'only a short hash of each call is kept');
-- 2. a loop: the same call over and over
create temp table r1 (n int, ping text);
do $$ begin for i in 1..29 loop perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000d2', p_tool => 'get_task', p_mode => 'read', p_refused => false, p_in => 10, p_out => 10, p_sig => 'loop1'); end loop; end $$;
select is((select count(*) from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000d2')::int, 0, '29 identical calls are still normal');
insert into r1 select 30, public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000d2', p_tool => 'get_task', p_mode => 'read', p_refused => false, p_in => 10, p_out => 10, p_sig => 'loop1')->>'ping';
insert into r1 select 31, public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000d2', p_tool => 'get_task', p_mode => 'read', p_refused => false, p_in => 10, p_out => 10, p_sig => 'loop1')->>'ping';
select is((select level || '/' || code from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000d2' and ended_at is null), 'warning/repeat', 'the 30th identical call opens a warning');
select is((select ping from r1 where n = 30), 'early', 'and asks for one early ping');
select is((select ping from r1 where n = 31), null, 'and only one');
select is(public.usage_gate('cccccccc-0000-4000-8000-0000000000d0', 'cccccccc-0000-4000-8000-0000000000d2'), null, 'a warning blocks nothing');
-- the heartbeat is exempt from the loop check
do $$ begin for i in 1..40 loop perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000d1', p_tool => 'heartbeat', p_mode => 'change', p_refused => false, p_in => 1, p_out => 1, p_sig => 'hb'); end loop; end $$;
select is((select count(*) from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000d1')::int, 0, 'heartbeats are not a loop');
-- 3. the high limit stops the loop, for that bot only
do $$ begin for i in 1..70 loop perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000d2', p_tool => 'get_task', p_mode => 'read', p_refused => false, p_in => 10, p_out => 10, p_sig => 'loop1'); end loop; end $$;
select is((select level from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000d2' and ended_at is null), 'block', '100 identical calls in 10 minutes block the bot');
select is((public.usage_gate('cccccccc-0000-4000-8000-0000000000d0', 'cccccccc-0000-4000-8000-0000000000d2'))->>'scope', 'bot', 'the gate refuses it');
select is(public.usage_gate('cccccccc-0000-4000-8000-0000000000d0', 'cccccccc-0000-4000-8000-0000000000d1'), null, 'but not its sibling');
select is(public.usage_gate('cccccccc-0000-4000-8000-0000000000d0', 'cccccccc-0000-4000-8000-0000000000d0'), null, 'nor the connection itself');
select is((select ping_block_at is not null from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000d2' and ended_at is null), true, 'the block was announced once');
-- 4. the rate limit, and the brake switch
update public.deployment_settings set value = '12' where key = 'usage_block_bot';
update public.deployment_settings set value = '0' where key = 'usage_brake_on';
do $$ begin for i in 1..14 loop perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000d1', p_tool => 'list_tasks', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'r' || i); end loop; end $$;
select is((select level from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000d1' and ended_at is null), 'warning', 'with the brake off it only warns');
update public.deployment_settings set value = '1' where key = 'usage_brake_on';
select public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000d1', p_tool => 'list_tasks', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'r99');
select is((select level || '/' || code from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000d1' and ended_at is null), 'block/rate', 'over the hourly limit the bot is blocked');
-- the whole connection has its own limit
update public.bot_usage_episodes set ended_at = now() where bot_id = 'cccccccc-0000-4000-8000-0000000000d2' and ended_at is null;   -- so only the connection's own stop is in play
update public.deployment_settings set value = '400' where key = 'usage_block_bot';
update public.deployment_settings set value = '60' where key = 'usage_block_family';
do $$ begin for i in 1..50 loop perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000d0', p_tool => 'list_projects', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'f' || i); end loop; end $$;
select is((select level || '/' || code from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000d0' and ended_at is null), 'block/rate_family', 'the shared connection is blocked on its own, higher limit');
select is((public.usage_gate('cccccccc-0000-4000-8000-0000000000d0', 'cccccccc-0000-4000-8000-0000000000d2'))->>'scope', 'connection', 'and then its project bots are stopped with it');
-- 5. ticking: the second ask, only if still needed
update public.bot_usage_episodes set ended_at = now() where bot_id in ('cccccccc-0000-4000-8000-0000000000d0', 'cccccccc-0000-4000-8000-0000000000d1', 'cccccccc-0000-4000-8000-0000000000d2');
update public.deployment_settings set value = '1500' where key = 'usage_block_family';
do $$ begin for i in 1..30 loop perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000d2', p_tool => 'get_task', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'again'); end loop; end $$;
select is((select level from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000d2' and ended_at is null), 'warning', 'a new episode starts after the old one ended');
select is(jsonb_array_length(public.usage_tick()), 0, 'before the wait is over there is no second ask');
update public.bot_usage_episodes set ask_deadline = now() - interval '1 minute' where bot_id = 'cccccccc-0000-4000-8000-0000000000d2' and ended_at is null;
select is(jsonb_array_length(public.usage_tick()), 1, 'after the wait with no answer there is one');
select is(jsonb_array_length(public.usage_tick()), 0, 'and only one');
-- chief
select is(jsonb_array_length((public.my_brief('cccccccc-0000-4000-8000-0000000000d3')->'usage_alerts')), 1, 'the chief''s brief lists the open alert');
select is((public.my_brief('cccccccc-0000-4000-8000-0000000000d3')->'usage_alerts'->0->>'may_pause')::boolean, true, 'and says it may pause after the wait');
select throws_ok($$select public.set_paused('cccccccc-0000-4000-8000-0000000000d3', 'cccccccc-0000-4000-8000-0000000000d3', true)$$, 'P0001', 'cannot_pause_self', 'the chief cannot pause itself');
select is((public.usage_owner_answer('cccccccc-0000-4000-8000-0000000000d3', (select id from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000d2' and ended_at is null), 'leave'))->>'answer', 'leave', 'the chief can record the owner''s answer for another bot');
-- owner
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000d2","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select public.owner_bots_usage('24h')$$, 'P0001', 'not_owner', 'only the owner reads usage');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000d1","role":"authenticated"}', true);
select is((select (x->'totals'->>'calls')::int > 0 from jsonb_array_elements(public.owner_bots_usage('24h')) x where x->>'name' = 'u-sub-b'), true, 'the owner sees totals per bot');
select throws_ok($$select public.owner_set_usage_limits('{"usage_block_bot": 0}')$$, 'P0001', 'limit_out_of_range', 'limits have sane bounds');
select is((public.owner_usage_limits()->>'usage_block_bot')::int, 400, 'and are readable');
select * from finish();
rollback;
