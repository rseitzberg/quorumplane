-- Run only against the demo (staging) project. Marks it as the demo and keeps logged-out read access OFF:
-- the public demo page is static (web/demo, web/app/demo-data.js) and needs no database access.
-- The public_read switch and its policies still exist; set the value to 'true' here only if a
-- project ever needs a live read-only view again. Never run this against a private project.
-- the database refuses public read unless the project is marked as the demo
insert into public.deployment_settings (key, value) values ('environment', 'demo') on conflict (key) do nothing;
insert into public.deployment_settings (key, value) values ('public_read', 'false')
on conflict (key) do update set value = excluded.value;

-- Daily self-test on the demo only (2.9): claim, note, release, log a run row. Needs pg_cron;
-- skipped quietly where it is not available.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('daily-selftest', '17 11 * * *', 'select public.run_selftest()');
exception when others then
  raise notice 'pg_cron not available, daily self-test not scheduled: %', sqlerrm;
end $$;

-- Hourly check for work that sat in review over a day (the function pings once per item and only
-- when a chief-of-staff ping is set up). Needs pg_cron and pg_net; skipped quietly without them.
do $$
begin
  create extension if not exists pg_cron;
  create extension if not exists pg_net;
  perform cron.schedule('review-sweep', '23 * * * *',
    $job$select public.timer_call('https://__REF__.supabase.co/functions/v1/mcp/sweep')$job$);
  perform cron.schedule('usage-tick', '*/5 * * * *',
    $job$select public.timer_call('https://__REF__.supabase.co/functions/v1/mcp/usage-tick')$job$);
  perform cron.schedule('wake-tick', '* * * * *',
    $job$select public.timer_call('https://__REF__.supabase.co/functions/v1/mcp/wake-tick')$job$);
  -- all three jobs now send the timer key: from here on the rules server refuses timer calls without it
  update public.deployment_settings set value = 'true' where key = 'timer_key_required';
exception when others then
  raise notice 'review sweep not scheduled: %', sqlerrm;
end $$;
