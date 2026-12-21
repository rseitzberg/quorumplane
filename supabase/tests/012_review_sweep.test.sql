-- Review sweep: overdue items ping once each; a task that returns to review can ping again.
begin;
select plan(5);
insert into public.tasks (id, title, status, updated_at) values
  ('eeeeeeee-0000-4000-8000-000000000001', 'old one', 'review', now() - interval '2 days'),
  ('eeeeeeee-0000-4000-8000-000000000002', 'fresh one', 'review', now());
select is(jsonb_array_length(public.overdue_unpinged()), 1, 'only the overdue item is due');
select public.mark_pinged('eeeeeeee-0000-4000-8000-000000000001', (select updated_at from public.tasks where id = 'eeeeeeee-0000-4000-8000-000000000001'));
select is(jsonb_array_length(public.overdue_unpinged()), 0, 'after its ping it is not due again');
update public.tasks set status = 'doing' where id = 'eeeeeeee-0000-4000-8000-000000000001';
update public.tasks set status = 'review', updated_at = now() - interval '30 hours' where id = 'eeeeeeee-0000-4000-8000-000000000001';
select is(jsonb_array_length(public.overdue_unpinged()), 1, 'a new stay in review can ping again');
set local role anon;
select throws_ok('select public.overdue_unpinged()', '42501', null, 'the sweep helpers are not open to visitors');
reset role;
select is((select count(*)::int from public.ping_sent), 1, 'one record of the first ping');
select * from finish();
rollback;
