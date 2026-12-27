-- list_tasks pages: 25 tasks come as 20 + 5 with offset, no repeats, same order, an old call still works.
begin;
select plan(7);
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name) values ('99999999-0000-4000-8000-0000000000e1', 'Pg Board');
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'pg-worker', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000e1'::uuid], 'pg-w');
insert into public.tasks (project_id, title, status, kind)
  select '99999999-0000-4000-8000-0000000000e1', 'Pg task ' || lpad(i::text, 2, '0'), 'next', 'task'
    from generate_series(1, 25) i;
select is(jsonb_array_length(public.list_tasks('cccccccc-0000-4000-8000-0000000000e1')), 20, 'a call with no offset still returns the first 20');
select is(jsonb_array_length(public.list_tasks('cccccccc-0000-4000-8000-0000000000e1', null, null, 20, 20)), 5, 'offset 20 returns the last 5');
select is(jsonb_array_length(public.list_tasks('cccccccc-0000-4000-8000-0000000000e1', null, null, 20, 40)), 0, 'past the end is an empty page');
select is((select count(distinct x->>'id')::int from jsonb_array_elements(public.list_tasks('cccccccc-0000-4000-8000-0000000000e1') || public.list_tasks('cccccccc-0000-4000-8000-0000000000e1', null, null, 20, 20)) x), 25, 'the two pages together hold 25 different tasks');
select is((public.list_tasks('cccccccc-0000-4000-8000-0000000000e1', null, null, 5, 3)->0)->>'title', (public.list_tasks('cccccccc-0000-4000-8000-0000000000e1')->3)->>'title', 'a small page starts where the offset says');
select ok(not (public.list_tasks('cccccccc-0000-4000-8000-0000000000e1')->0) ? 'o', 'the paging helper column is not in the answer');
select is(jsonb_array_length(public.list_tasks('cccccccc-0000-4000-8000-0000000000e1', null, null, 20, -5)), 20, 'a negative offset counts as zero');
select * from finish();
rollback;
