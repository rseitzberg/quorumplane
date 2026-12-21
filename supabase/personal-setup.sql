-- Run by the release workflow against the PERSONAL project only (never the demo, which has its own
-- demo-setup.sql). Contains no data and no public-read switch. Hourly check for work in review
-- over a day: it pings once per item and only if a chief-of-staff ping is set up. The address is
-- filled in from the project ref by the workflow. Skipped quietly without pg_cron and pg_net.
do $$
begin
  create extension if not exists pg_cron;
  create extension if not exists pg_net;
  perform cron.schedule('review-sweep', '23 * * * *',
    $job$select net.http_post(url := 'https://__REF__.supabase.co/functions/v1/mcp/sweep')$job$);
exception when others then
  raise notice 'review sweep not scheduled: %', sqlerrm;
end $$;
