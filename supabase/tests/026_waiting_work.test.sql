-- The chief of staff's brief lists project bots with work waiting, and nothing hidden.
begin;
select plan(9);
insert into public.projects (id, name, state) values
  ('dddddddd-0000-4000-8000-0000000000c1', 'ww-open', 'open'), ('dddddddd-0000-4000-8000-0000000000c2', 'ww-parked', 'parked'),
  ('dddddddd-0000-4000-8000-0000000000c3', 'ww-private', 'open');
update public.projects set private = true where id = 'dddddddd-0000-4000-8000-0000000000c3';
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.bots (id, name, platform, role, lane_projects, paused) values
  ('cccccccc-0000-4000-8000-0000000000c1', 'ww-worker', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000c1'::uuid, 'dddddddd-0000-4000-8000-0000000000c2'::uuid, 'dddddddd-0000-4000-8000-0000000000c3'::uuid], false),
  ('cccccccc-0000-4000-8000-0000000000c2', 'ww-idle', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000c1'::uuid], true),
  ('cccccccc-0000-4000-8000-0000000000c3', 'ww-chief', 'test', 'chief_of_staff', '{}', false);
insert into public.tasks (project_id, title, level, status, owner) values
  ('dddddddd-0000-4000-8000-0000000000c1', 'ww ready one', 'project', 'next', null),
  ('dddddddd-0000-4000-8000-0000000000c1', 'ww ready two', 'project', 'next', 'ww-worker'),
  ('dddddddd-0000-4000-8000-0000000000c1', 'ww someone else', 'project', 'next', 'other-bot'),
  ('dddddddd-0000-4000-8000-0000000000c2', 'ww parked task', 'project', 'next', null),
  ('dddddddd-0000-4000-8000-0000000000c3', 'ww private task', 'project', 'next', null);
select is((select jsonb_array_length(public.waiting_work())), 1, 'only the bot with work in an open project is listed');
select is((public.waiting_work()->0->>'bot'), 'ww-worker', 'it is the right bot');
select is((public.waiting_work()->0->>'ready')::int, 2, 'unassigned and assigned-to-it tasks count; another bot''s do not');
select is((public.waiting_work()->0->>'project'), 'ww-open', 'parked and private projects never show');
select ok(not (public.waiting_work()::text like '%ww private task%' or public.waiting_work()::text like '%ww parked%'), 'no hidden titles or names');
select ok((public.my_brief('cccccccc-0000-4000-8000-0000000000c3') ? 'waiting_work'), 'the chief of staff''s brief carries it');
select ok(not (public.my_brief('cccccccc-0000-4000-8000-0000000000c1') ? 'waiting_work'), 'a worker''s brief does not');
update public.bots set paused = true where id = 'cccccccc-0000-4000-8000-0000000000c1';
select is(public.waiting_work(), '[]'::jsonb, 'a paused bot is not listed');
select is((select count(*) from public.tasks where claimed_by is not null and title like 'ww %'), 0::bigint, 'listing claims nothing');
select * from finish();
rollback;
