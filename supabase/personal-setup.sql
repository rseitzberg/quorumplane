-- Run by the release workflow against the PERSONAL project only (never the demo, which has its own
-- demo-setup.sql). Contains no data and no public-read switch. Hourly check for work in review, and a check every 5 minutes for bots that may be stuck
-- over a day: it pings once per item and only if a chief-of-staff ping is set up. The address is
-- filled in from the project ref by the workflow. Skipped quietly without pg_cron and pg_net.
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
