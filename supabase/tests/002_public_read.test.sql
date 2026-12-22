-- Demo vs private behaviour. Run with: supabase test db
begin;
select plan(7);

-- Default (private) deployment: no setting, anon sees nothing.
set local role anon;
select is((select count(*) from public.tasks), 0::bigint, 'private: anon sees no tasks');
reset role;

-- Turn on the demo setting.
insert into public.deployment_settings (key, value) values ('environment', 'demo') on conflict (key) do nothing;
insert into public.deployment_settings (key, value) values ('public_read', 'true');

set local role anon;
select cmp_ok((select count(*) from public.tasks), '>', 0::bigint, 'demo: anon can read tasks');
select cmp_ok((select count(*) from public.projects), '>', 0::bigint, 'demo: anon can read projects');
select throws_ok($$insert into public.tasks (title) values ('x')$$, '42501', null, 'demo: anon cannot insert');
select throws_ok($$update public.tasks set title = 'x'$$, '42501', null, 'demo: anon cannot update');
select throws_ok($$delete from public.tasks$$, '42501', null, 'demo: anon cannot delete');
select throws_ok($$select * from public.deployment_settings$$, '42501', null, 'demo: anon cannot read settings');

select * from finish();
rollback;
