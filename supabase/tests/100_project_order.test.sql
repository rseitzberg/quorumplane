-- The owner's own order of projects (made-up data).
begin;
select plan(7);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000094');
insert into public.projects (id, name, last_touched) values
  ('99999999-0000-4000-8000-000000000931', 'Po One', now() - interval '3 days'),
  ('99999999-0000-4000-8000-000000000932', 'Po Two', now() - interval '3 days');

select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000094","role":"authenticated"}', true);
set local role authenticated;
select is((public.owner_set_project_order(array['99999999-0000-4000-8000-000000000932', '99999999-0000-4000-8000-000000000931', '99999999-0000-4000-8000-00000000dead']::uuid[]))->>'ordered', '2', 'the owner orders projects; an unknown one is passed over');
select is((select string_agg(name, ', ' order by owner_order) from public.projects where name like 'Po %'), 'Po Two, Po One', 'the order is read back');
select ok((select bool_and(last_touched < now() - interval '2 days') from public.projects where name like 'Po %'), 'ordering is not activity on a project');
select throws_ok($$select public.owner_set_project_order(null)$$, 'P0001', 'order_size', 'a list is needed');
select throws_ok($$select public.owner_set_project_order(array(select gen_random_uuid() from generate_series(1, 501)))$$, 'P0001', 'order_size', 'of at most 500');
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000094","role":"authenticated"}', true);
select throws_ok($$select public.owner_set_project_order(array['99999999-0000-4000-8000-000000000931']::uuid[])$$, 'P0001', 'not_owner', 'someone else cannot');
reset role;
select ok(not has_function_privilege('anon', 'public.owner_set_project_order(uuid[])', 'execute'), 'and neither can the public');
select * from finish();
rollback;
