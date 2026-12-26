-- Sorting tasks counts as progress for the "far busier than normal, nothing finished" warning; loops still alert (made-up data).
begin;
select plan(8);
insert into public.bots (id, name, platform, role, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'sp-burst', 'claude', 'worker', 'sp-burst'),
  ('cccccccc-0000-4000-8000-0000000000e2', 'sp-same', 'claude', 'worker', 'sp-same'),
  ('cccccccc-0000-4000-8000-0000000000e3', 'sp-flip', 'claude', 'worker', 'sp-flip'),
  ('cccccccc-0000-4000-8000-0000000000e4', 'sp-refused', 'claude', 'worker', 'sp-refused'),
  ('cccccccc-0000-4000-8000-0000000000e5', 'sp-two', 'claude', 'worker', 'sp-two');
-- each bot normally makes 10 calls an hour (six earlier hours) and is at 95 this hour
insert into public.bot_usage_hourly (bot_id, hour, calls)
  select b.id, date_trunc('hour', now()) - make_interval(hours => h), 10 from public.bots b, generate_series(1, 6) h where b.name like 'sp-%';
insert into public.bot_usage_hourly (bot_id, hour, calls)
  select b.id, date_trunc('hour', now()), 95 from public.bots b where b.name like 'sp-%';

-- 1. a burst of sorting: 12 different tasks, each really changed once
do $$ begin for i in 1..12 loop perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000e1', p_tool => 'update_task', p_mode => 'change', p_refused => false,
  p_in => 100, p_out => 100, p_sig => 'burst' || i, p_sort_task => gen_random_uuid(), p_sort_key => 'k' || i); end loop; end $$;
select is((select calls from public.bot_usage_hourly where bot_id = 'cccccccc-0000-4000-8000-0000000000e1' and hour = date_trunc('hour', now())), 107, 'the burst went past 100 calls this hour');
select is((select count(*) from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000e1')::int, 0, 'sorting 12 tasks in a burst raises no alert');

-- 2. the same sort again and again on one task: no progress, so it still alerts
do $$ declare t uuid := gen_random_uuid(); begin for i in 1..12 loop perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000e2', p_tool => 'update_task', p_mode => 'change', p_refused => false,
  p_in => 100, p_out => 100, p_sig => 'same', p_sort_task => t, p_sort_key => 'k'); end loop; end $$;
select is((select count(*) from public.bot_usage_sorts where bot_id = 'cccccccc-0000-4000-8000-0000000000e2')::int, 1, 'the same change repeated counts once');
select is((select code from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000e2' and ended_at is null), 'over_normal', 'repeating one sort still alerts');

-- 3. one task flipped back and forth with new details each time: still one task, still alerts
do $$ declare t uuid := gen_random_uuid(); begin for i in 1..12 loop perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000e3', p_tool => 'update_task', p_mode => 'change', p_refused => false,
  p_in => 100, p_out => 100, p_sig => 'flip' || i, p_sort_task => t, p_sort_key => 'k' || i); end loop; end $$;
select is((select code from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000e3' and ended_at is null), 'over_normal', 'changing one task over and over still alerts');

-- 4. refused sorts are not progress
do $$ begin for i in 1..12 loop perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000e4', p_tool => 'update_task', p_mode => 'change', p_refused => true,
  p_in => 100, p_out => 100, p_sig => 'ref' || i, p_sort_task => gen_random_uuid(), p_sort_key => 'k' || i); end loop; end $$;
select is((select count(*) from public.bot_usage_sorts where bot_id = 'cccccccc-0000-4000-8000-0000000000e4')::int, 0, 'refused sorts are not counted');
select is((select code from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000e4' and ended_at is null), 'over_normal', 'and still alert');

-- 5. only two tasks sorted is below the bar (3 different tasks)
do $$ declare t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); begin for i in 1..12 loop perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000e5', p_tool => 'update_task', p_mode => 'change', p_refused => false,
  p_in => 100, p_out => 100, p_sig => 'two' || i, p_sort_task => case when i % 2 = 0 then t1 else t2 end, p_sort_key => 'k' || (i % 2)); end loop; end $$;
select is((select code from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000e5' and ended_at is null), 'over_normal', 'two tasks alone are not enough to count as sorting');
select * from finish();
rollback;
