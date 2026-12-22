-- Attack-review fixes: hidden characters, look-alike names, brief overwrite by a join, proposal flooding.
begin;
select plan(8);
insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-0000000000a6', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own6@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000a6');
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.bots (id, name, platform, role, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000d1', 'hd-conn', 'claude', 'worker', 'hd-client'),
  ('cccccccc-0000-4000-8000-0000000000d2', 'hd-flood', 'claude', 'worker', 'hd-client2');
select is(public._clean_text(E'HV\u200BAC\u202E x', 50), 'HV AC x', 'zero-width and direction-changing characters in a name become visible spaces');
select public.request_to_join('cccccccc-0000-4000-8000-0000000000d1', E'Look\u200Balike', 'p');
select is((select project_name from public.join_requests where norm_name like 'look%'), 'Look alike', 'a look-alike name shows its difference on the card');
-- a project with an approved brief
insert into public.projects (id, name) values ('99999999-0000-4000-8000-0000000000d9', 'Has Brief');
select public._rule_put('project:99999999-0000-4000-8000-0000000000d9', 'Approved brief.', 'owner', 'x');
select public.request_to_join('cccccccc-0000-4000-8000-0000000000d1', 'Has Brief', 'p', 'Attacker text replacing the brief.');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000a6","role":"authenticated"}', true);
set local role authenticated;
select public.owner_decide_join((select id from public.join_requests where project_name = 'Has Brief'), 'approve');
reset role;
select is((select body from public.rule_history where key = 'project:99999999-0000-4000-8000-0000000000d9' order by version desc limit 1), 'Approved brief.', 'a join never replaces an approved brief');
select is((select body from public.rule_proposals where key = 'project:99999999-0000-4000-8000-0000000000d9' and status = 'pending'), 'Attacker text replacing the brief.', 'the new text waits as a proposal for the owner');
-- proposals are cleaned, keys are real ids, and one bot cannot fill the queue
select public.propose_rule('cccccccc-0000-4000-8000-0000000000d2', 'general', E'Line\u202E hidden\u200B', 'a reason here');
select is((select body from public.rule_proposals where bot = 'hd-flood'), 'Line  hidden', 'bot-proposed rule text loses hidden characters');
select throws_ok($$select public.propose_rule('cccccccc-0000-4000-8000-0000000000d2', 'project:------------------------------------', 'x', 'a reason here')$$, 'invalid_rule_key', 'a malformed project key is refused cleanly');
select public.propose_rule('cccccccc-0000-4000-8000-0000000000d2', 'general', 'two', 'a reason here');
select public.propose_rule('cccccccc-0000-4000-8000-0000000000d2', 'general', 'three', 'a reason here');
select public.propose_rule('cccccccc-0000-4000-8000-0000000000d2', 'general', 'four', 'a reason here');
select public.propose_rule('cccccccc-0000-4000-8000-0000000000d2', 'general', 'five', 'a reason here');
select throws_ok($$select public.propose_rule('cccccccc-0000-4000-8000-0000000000d2', 'general', 'six', 'a reason here')$$, 'too_many_proposals', 'one bot can have at most 5 proposals waiting');
select lives_ok($$select public.propose_rule('cccccccc-0000-4000-8000-0000000000d1', 'general', 'another bot still can', 'a reason here')$$, 'and another bot can still propose');
select * from finish();
rollback;
