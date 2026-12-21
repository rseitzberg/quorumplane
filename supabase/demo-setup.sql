-- Run only against the public demo project. Turns on logged-out read access.
-- Never run this against a private project.
insert into public.deployment_settings (key, value) values ('public_read', 'true')
on conflict (key) do update set value = excluded.value;
