-- Run only against the public demo project. Turns on logged-out read access.
-- Never run this against a private project.
insert into public.deployment_settings (key, value) values ('public_read', 'true')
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
