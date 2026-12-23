-- The chief's brief lists project notes waiting for it; other bots' briefs do not (made-up data).
begin;
select plan(5);
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000a1', 'cn-proj', 'focus');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000a1', 'cn-chief', 'test', 'chief_of_staff', '{}'),
  ('cccccccc-0000-4000-8000-0000000000a2', 'cn-worker', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000a1'::uuid]);
select is((public.my_brief('cccccccc-0000-4000-8000-0000000000a1')->'notes_to_review'->>'count')::int, 0, 'no notes waiting: count 0');
insert into public.memory_proposals (project_id, key, content, base_version, proposed_by) values ('dddddddd-0000-4000-8000-0000000000a1', 'site-layout', 'x', 0, 'cn-worker');
select is((public.my_brief('cccccccc-0000-4000-8000-0000000000a1')->'notes_to_review'->>'count')::int, 1, 'a proposed project note shows in the chief''s brief');
select is(public.my_brief('cccccccc-0000-4000-8000-0000000000a1')->'notes_to_review'->'items'->0->>'key', 'site-layout', 'with its key');
select is((public.my_brief('cccccccc-0000-4000-8000-0000000000a1')->'notes_to_review'->'items'->0)::text like '%"x"%', false, 'but not its content');
select is(public.my_brief('cccccccc-0000-4000-8000-0000000000a2') ? 'notes_to_review', false, 'a worker''s brief has no such list');
select * from finish();
rollback;
