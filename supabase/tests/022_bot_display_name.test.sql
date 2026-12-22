-- Display names: renaming a bot never changes the fixed name that tasks, notes and history record.
begin;
select plan(8);
insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-0000000000c1', 'dn-proj');
insert into public.bots (id, name, platform, role, lane_projects, paused) values
  ('cccccccc-0000-4000-8000-0000000000c1', 'OAuth bot 0069', 'grok', 'worker', array['dddddddd-0000-4000-8000-0000000000c1'::uuid], false),
  ('cccccccc-0000-4000-8000-0000000000c2', 'dn-chief', 'test', 'chief_of_staff', '{}', false);
update public.bots set paused = true where role = 'chief_of_staff' and name <> 'dn-chief';
insert into public.tasks (id, project_id, title, status, claimed_by, claim_expires)
values ('eeeeeeee-0000-4000-8000-0000000000c1', 'dddddddd-0000-4000-8000-0000000000c1', 'held', 'doing', 'OAuth bot 0069', now() + interval '1 hour');

select ok((select display_name is null from public.bots where id = 'cccccccc-0000-4000-8000-0000000000c1'), 'a new bot has no display name');
-- the chief of staff sets it (a "name" change is treated as a display name)
select public.update_bot('cccccccc-0000-4000-8000-0000000000c2', 'cccccccc-0000-4000-8000-0000000000c1', '{"name":"Grok Bot"}');
select is((select display_name from public.bots where id = 'cccccccc-0000-4000-8000-0000000000c1'), 'Grok Bot', 'the chief of staff sets a readable name');
select is((select name from public.bots where id = 'cccccccc-0000-4000-8000-0000000000c1'), 'OAuth bot 0069', 'the fixed name is unchanged');
select is((select claimed_by from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000c1'), 'OAuth bot 0069', 'a held task is still held by that bot');
select is((public.list_bots('cccccccc-0000-4000-8000-0000000000c2')->>0) is not null, true, 'list_bots still works');
select ok((select bool_or(b->>'display_name' = 'Grok Bot') from jsonb_array_elements(public.list_bots('cccccccc-0000-4000-8000-0000000000c2')) b), 'list_bots shows the display name');
select throws_ok($$update public.bots set display_name = repeat('x', 41) where id = 'cccccccc-0000-4000-8000-0000000000c1'$$, '23514', null, 'a name over 40 characters is refused');
select throws_ok($$update public.bots set display_name = '   ' where id = 'cccccccc-0000-4000-8000-0000000000c1'$$, '23514', null, 'a blank name is refused');
select * from finish();
rollback;
