-- The permissions table: the five built-in roles, closed to everyone but the server, and can() reads it.
begin;
select plan(9);
select set_eq($$select name from public.roles where builtin$$, array['worker', 'reviewer', 'scout', 'chief_of_staff', 'observer'], 'the five roles are there');
select is((select count(*) from unnest(array['worker', 'reviewer', 'scout', 'chief_of_staff', 'observer']) r
  where not exists (select 1 from public.role_permissions p where p.role = r)), 0::bigint, 'each has permissions');
select ok((select relrowsecurity from pg_class where oid = 'public.role_permissions'::regclass), 'row security is on');
select ok(not has_table_privilege('authenticated', 'public.role_permissions', 'insert') and not has_table_privilege('anon', 'public.roles', 'select'), 'no one signed in or out can write or read it directly');
select ok(not has_function_privilege('anon', 'public.can(uuid, text)', 'execute') and not has_function_privilege('authenticated', 'public.can(uuid, text)', 'execute'), 'only the server may ask can()');
insert into public.bots (id, name, platform, role, lane_projects, token_hash) values
  ('cccccccc-0000-4000-8000-0000000001a1', 'perm-w', 'claude', 'worker', '{}', 'h-perm-w'),
  ('cccccccc-0000-4000-8000-0000000001a2', 'perm-o', 'claude', 'observer', '{}', 'h-perm-o');
select ok(public.can('cccccccc-0000-4000-8000-0000000001a1', 'claim_task'), 'a worker may claim');
select ok(not public.can('cccccccc-0000-4000-8000-0000000001a1', 'update_bot'), 'a worker may not change bots');
select ok(not public.can('cccccccc-0000-4000-8000-0000000001a2', 'claim_task'), 'an observer may not claim');
select ok(not public.can(gen_random_uuid(), 'claim_task'), 'an unknown bot may do nothing');
select * from finish();
rollback;
