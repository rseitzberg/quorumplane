-- Setting up many projects in a row: nothing blocks 16 project bots in a row from the chief of staff.
begin;
select plan(3);
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.bots (id, name, platform, role, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000f1', 'many-conn', 'claude', 'worker', 'many-client'),
  ('cccccccc-0000-4000-8000-0000000000f2', 'many-chief', 'grok', 'chief_of_staff', 'many-chief-client');
select lives_ok($$select public.create_sub_bot('cccccccc-0000-4000-8000-0000000000f2', 'cccccccc-0000-4000-8000-0000000000f1', 'proj-bot-' || g) from generate_series(1, 16) g$$, 'the chief of staff creates 16 project bots in a row');
select is((select count(*) from public.bots where parent_bot = 'cccccccc-0000-4000-8000-0000000000f1'), 16::bigint, 'all 16 exist');
select lives_ok($$select public.create_sub_bot('cccccccc-0000-4000-8000-0000000000f2', 'cccccccc-0000-4000-8000-0000000000f1', 'proj-bot-' || g) from generate_series(17, 40) g$$, 'up to 40 under one connection');
select * from finish();
rollback;
