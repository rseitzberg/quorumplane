-- Database test (pgTAP). Run with: supabase test db
begin;
select plan(7);

select has_table('public', 'projects', 'projects table exists');
select has_table('public', 'tasks', 'tasks table exists');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.projects'::regclass),
  'row level security is on for projects');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.tasks'::regclass),
  'row level security is on for tasks');

-- The seed data is present when read as the table owner...
select cmp_ok((select count(*) from public.tasks), '>', 0::bigint, 'seed tasks exist');

-- ...but a logged-out (anon) request sees nothing.
set local role anon;
select is((select count(*) from public.tasks), 0::bigint, 'anon sees no tasks');
select is((select count(*) from public.projects), 0::bigint, 'anon sees no projects');

select * from finish();
rollback;
