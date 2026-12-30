-- Calls per tool, per bot and day, shown in the observer overview (names and counts only).
begin;
select plan(6);
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000d1', 'tc-worker', 'claude', 'worker', '{}', 'tc-w'),
  ('cccccccc-0000-4000-8000-0000000000d2', 'tc-observer', 'claude', 'observer', '{}', 'tc-o');
select public.usage_record('cccccccc-0000-4000-8000-0000000000d1', 'my_brief', 'read', false, 10, 100);
select public.usage_record('cccccccc-0000-4000-8000-0000000000d1', 'my_brief', 'read', false, 10, 100);
select public.usage_record('cccccccc-0000-4000-8000-0000000000d1', 'add_note', 'change', false, 10, 100);
select is((select calls from public.bot_tool_daily where bot_id = 'cccccccc-0000-4000-8000-0000000000d1' and tool = 'my_brief' and day = current_date), 2, 'each call is counted under its tool');
select is((select calls from public.bot_tool_daily where bot_id = 'cccccccc-0000-4000-8000-0000000000d1' and tool = 'add_note'), 1, 'another tool has its own count');
select is((select t->'tools'->>'my_brief' from jsonb_array_elements(public.observer_overview('cccccccc-0000-4000-8000-0000000000d2')->'tool_counts') t where t->>'bot' = 'tc-worker'), '2', 'the observer overview shows the counts per bot');
-- an invented name is counted, but a bot cannot make endless rows: after 60 different names the rest count as other
select public.usage_record('cccccccc-0000-4000-8000-0000000000d1', 'invented_' || g, 'read', true, 1, 1) from generate_series(1, 70) g;
select ok((select count(*) from public.bot_tool_daily where bot_id = 'cccccccc-0000-4000-8000-0000000000d1' and day = current_date) <= 61, 'at most 60 names per bot and day, plus other');
select ok((select calls from public.bot_tool_daily where bot_id = 'cccccccc-0000-4000-8000-0000000000d1' and tool = 'other') >= 1, 'the rest are counted as other');
select ok(not has_table_privilege('authenticated', 'public.bot_tool_daily', 'select'), 'nobody but the server can read the table');
select * from finish();
rollback;
