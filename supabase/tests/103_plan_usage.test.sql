-- Plan usage: a bot reports its own platform's percent, the owner can type one in, and the change since the last reading
-- (or a new week) reaches the Dashboards card and the standup lines (made-up data).
begin;
select plan(27);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000103') on conflict do nothing;
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.deployment_settings (key, value) values ('owner_timezone', 'America/Chicago') on conflict (key) do update set value = excluded.value;
delete from public.plan_usage;
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-000000001031', 'pu-claude', 'claude', 'worker', '{}'),
  ('cccccccc-0000-4000-8000-000000001032', 'pu-chief', 'grok', 'chief_of_staff', '{}'),
  ('cccccccc-0000-4000-8000-000000001033', 'pu-other', 'other', 'worker', '{}');

-- days before today, in the owner's time zone
create function pg_temp.day(n integer) returns date language sql as $$ select public._usage_today() - n $$;
create function pg_temp.meter(p text, m text default 'week') returns jsonb language sql as $$
  select e from jsonb_array_elements(public._plan_usage()) e where e->>'platform' = p and e->>'meter' = m $$;
create function pg_temp.line(p text) returns text language sql as $$
  select l from jsonb_array_elements_text(public._plan_usage_lines()) l where l like p || '%' $$;

-- yesterday's reading, in a week that resets in three days
insert into public.plan_usage (platform, meter, day, used, resets_at, read_at, source)
  values ('claude', 'week', pg_temp.day(1), 26, now() + interval '3 days', now() - interval '1 day', 'pu-claude');

set local role service_role;
select is((public.report_usage('cccccccc-0000-4000-8000-000000001031', null,
  jsonb_build_array(jsonb_build_object('used', 38, 'resets_at', extract(epoch from now() + interval '3 days')::bigint::text))))->>'platform',
  'claude', 'a bot reports its own platform, reset time in epoch seconds');
select throws_ok($$select public.report_usage('cccccccc-0000-4000-8000-000000001031', 'grok', '[{"used": 5}]')$$, 'P0001', 'usage_platform', 'not another platform''s');
select throws_ok($$select public.report_usage('cccccccc-0000-4000-8000-000000001033', 'claude', '[{"used": 5}]')$$, 'P0001', 'usage_platform', 'nor Claude''s from a bot of another kind');
select lives_ok($$select public.report_usage('cccccccc-0000-4000-8000-000000001033', 'antigravity', '[{"used": 18, "meter": "Gemini models"}, {"used": 0, "meter": "Claude and GPT models"}]')$$, 'an unnamed kind of bot may name Antigravity, with two allowances');
select lives_ok($$select public.report_usage('cccccccc-0000-4000-8000-000000001032', 'gemini', '[{"used": 35}]')$$, 'the chief may pass on another platform''s figure');
select throws_ok($$select public.report_usage('cccccccc-0000-4000-8000-000000001031', null, '[{"used": 101}]')$$, 'P0001', 'usage_percent', 'over 100 is refused');
select throws_ok($$select public.report_usage('cccccccc-0000-4000-8000-000000001031', null, '[{"used": "lots"}]')$$, 'P0001', 'usage_percent', 'so is a word');
select throws_ok($$select public.report_usage('cccccccc-0000-4000-8000-000000001031', null, '[]')$$, 'P0001', 'usage_percent', 'and an empty report');
select throws_ok($$select public.report_usage('cccccccc-0000-4000-8000-000000001031', null, '[{"used": 5, "resets_at": "next week"}]')$$, 'P0001', 'usage_reset_time', 'a reset time has to be a time');
select throws_ok($$select public.report_usage('cccccccc-0000-4000-8000-000000001031', null, '[{"used": 5, "meter": "<b>"}]')$$, 'P0001', 'usage_meter', 'a meter name is plain words');
reset role;

select is(pg_temp.meter('claude')->>'change', '12', 'the change since yesterday');
select is(pg_temp.meter('claude')->'days'->>6, '12', 'today''s bar is what was used since yesterday');
select is(pg_temp.line('Claude') like 'Claude: 38%, +12 since yesterday. Resets %', true, 'the brief line says total, change and reset');
select is(pg_temp.line('Antigravity') like 'Antigravity: Claude and GPT models 0%, first reading; Gemini models 18%, first reading.%', true, 'one line for a platform with two allowances');

-- the week started again since yesterday
update public.plan_usage set used = 71, resets_at = now() - interval '2 hours' where platform = 'claude' and day = pg_temp.day(1);
update public.plan_usage set used = 4, resets_at = now() + interval '7 days' - interval '2 hours' where platform = 'claude' and day = pg_temp.day(0);
select is(pg_temp.meter('claude')->>'new_week', 'true', 'a later reset time means a new week');
select is(pg_temp.meter('claude')->>'change', null, 'and never a negative change');
select is(pg_temp.line('Claude') like 'Claude: 4%, new week (last week ended at 71%).%', true, 'the line says how last week ended');

-- no reading today: it says so instead of showing an old number as today's
delete from public.plan_usage where platform = 'claude' and day = pg_temp.day(0);
select is(pg_temp.line('Claude') like 'Claude: no reading today (last 71\% on %).', true, 'an old reading is named as old');

-- the owner types one in
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000103","role":"authenticated"}', true);
select lives_ok($$select public.owner_report_usage('gemini', 40)$$, 'the owner types a number in');
select is((select e->>'source' from jsonb_array_elements(public.owner_plan_usage()) e where e->>'platform' = 'gemini'), 'owner', 'and it shows as typed by the owner');
select throws_ok($$select public.owner_report_usage('nope', 40)$$, 'P0001', 'usage_platform', 'only known platforms');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000999","role":"authenticated"}', true);
select throws_ok($$select public.owner_plan_usage()$$, 'P0001', 'not_owner', 'nobody else reads it');
select throws_ok($$select public.owner_report_usage('gemini', 1)$$, 'P0001', 'not_owner', 'or writes it');
select throws_ok($$select * from public.plan_usage$$, '42501', null, 'the table is closed');
reset role;

select ok((select public._standup_page(now() - interval '1 day')->'ai_usage') @> to_jsonb(array[pg_temp.line('Gemini app')]), 'the standup page carries the lines');
select ok(public.can('cccccccc-0000-4000-8000-000000001031', 'report_usage') and public.can('cccccccc-0000-4000-8000-000000001032', 'report_usage'), 'workers and the chief are offered the action');
select is((select count(*)::int from public.plan_usage where day < pg_temp.day(120)), 0, 'nothing old is kept');
select * from finish();
rollback;
