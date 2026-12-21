-- Phase 1: row policies.
--
-- The same migrations run on the public demo and on a private project, so the
-- difference between them is data, not code: one row in deployment_settings.
-- With public_read = 'true' (set only on the demo), logged-out visitors may
-- SELECT from projects and tasks and nothing else. With no row or any other
-- value (the default, and always the case on a private project), they see nothing.
-- No insert, update or delete policy or grant exists for any public role.

create table public.deployment_settings (
  key   text primary key,
  value text not null
);
alter table public.deployment_settings enable row level security;
revoke all on public.deployment_settings from anon, authenticated;

create function public.public_read_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select value = 'true' from public.deployment_settings where key = 'public_read'),
    false);
$$;
revoke all on function public.public_read_enabled() from public;
grant execute on function public.public_read_enabled() to anon, authenticated;

-- Hosted projects have automatic API grants turned off, so grant explicitly.
-- The policy, not the grant, decides whether any row is visible.
-- Local stacks grant everything by default, so remove it first: anon gets SELECT only.
revoke all on public.projects, public.tasks from anon;
grant select on public.projects, public.tasks to anon;

create policy "demo: public may read projects"
  on public.projects for select to anon
  using (public.public_read_enabled());

create policy "demo: public may read tasks"
  on public.tasks for select to anon
  using (public.public_read_enabled());
