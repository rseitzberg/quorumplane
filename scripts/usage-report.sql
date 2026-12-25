-- Read-only usage report per bot per day, with the busiest day and a suggested limit with headroom.
-- Run against YOUR project (it only reads; it prints counts and bot names, nothing else):
--   psql "$DATABASE_URL" -v since=2026-12-25 -f scripts/usage-report.sql
-- or paste it into the Supabase SQL editor after replacing :'since' with a date in quotes, for example '2026-12-25'.
-- starts = wakes the app sent to the bot (successful); calls = requests the bot made; tasks, entries = what it added.
-- Suggested limit = busiest day x 1.5, rounded up to a multiple of 5 (at least 5): room for a busier day than any seen so far.
-- Needs the migration that adds bot_usage_daily (v0.9 or later); counts are per UTC day.
begin read only;

with days as (
  select b.name, coalesce(b.display_name, b.name) as bot, d.day, d.calls, d.tasks_added as tasks, d.entries_added as entries,
         (select count(*) from public.wake_log w where w.bot_id = b.id and w.ok is distinct from false and (w.at at time zone 'utc')::date = d.day)::int as starts
    from public.bot_usage_daily d join public.bots b on b.id = d.bot_id
   where d.day >= :'since'::date),
busiest as (
  select bot, max(calls) as max_calls, max(tasks) as max_tasks, max(entries) as max_entries, max(starts) as max_starts,
         (array_agg(day order by calls desc))[1] as busiest_day
    from days group by bot),
rows as (
  select 1 as o, 'per day' as part, bot, day::text as day, calls, tasks, entries, starts from days
  union all
  select 2, 'busiest day (highest calls)', bot, busiest_day::text, max_calls, max_tasks, max_entries, max_starts from busiest
  union all
  select 3, 'suggested limit per day', bot, 'x1.5, rounded up',
         greatest(5, (ceil(max_calls * 1.5 / 5) * 5)::int), greatest(5, (ceil(max_tasks * 1.5 / 5) * 5)::int),
         greatest(5, (ceil(max_entries * 1.5 / 5) * 5)::int), greatest(2, ceil(max_starts * 1.5)::int) from busiest
  union all
  select 4, 'all bots together, busiest day', 'all', t.day, t.calls, t.tasks, t.entries, t.starts
    from (select day::text as day, sum(calls)::int as calls, sum(tasks)::int as tasks, sum(entries)::int as entries, sum(starts)::int as starts
            from days group by day order by sum(calls) desc limit 1) t)
select part, bot, day, calls, tasks, entries, starts from rows order by o, bot, day;
rollback;
