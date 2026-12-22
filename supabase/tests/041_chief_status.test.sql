-- The owner's warning that the chief of staff has gone quiet while things wait.
begin;
select plan(8);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own12@example.test'),
  ('eeeeeeee-0000-4000-8000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'not12@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000f1');
update public.bots set role = 'worker' where role = 'chief_of_staff';
delete from public.proposals; delete from public.join_requests; update public.tasks set status = 'done' where status = 'review';
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000f2","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select public.owner_chief_status()$$, 'P0001', 'not_owner', 'only the owner can read it');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
select is((public.owner_chief_status())->>'exists', 'false', 'no chief of staff: nothing to warn about');
reset role;
insert into public.bots (id, name, platform, role, oauth_client_id, last_seen) values ('cccccccc-0000-4000-8000-0000000000f9', 'cs-chief', 'grok', 'chief_of_staff', 'cs-c', now() - interval '9 hours');
set local role authenticated;
select is((public.owner_chief_status())->>'silent', 'false', 'silent for hours but nothing waiting: no warning');
reset role;
insert into public.proposals (bot, title, body) values ('someone', 'Needs a decision', 'x');
set local role authenticated;
select is((public.owner_chief_status())->>'silent', 'true', 'silent with something waiting: warning');
select is((public.owner_chief_status()->'waiting'->>'proposals')::int, 1, 'with the count, no titles');
select ok((public.owner_chief_status())::text not like '%Needs a decision%', 'and the title never appears');
reset role;
update public.bots set last_seen = now() where name = 'cs-chief';
set local role authenticated;
select is((public.owner_chief_status())->>'silent', 'false', 'a chief seen just now: no warning');
reset role;
update public.bots set paused = true where name = 'cs-chief';
set local role authenticated;
select is((public.owner_chief_status())->>'stopped', 'true', 'a paused chief is reported as stopped');
select * from finish();
rollback;
