-- Private projects with an access list: members see and work inside; nobody else does; the exceptions stay hidden; requests, tickets, limits.
begin;
select plan(44);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-0000000000f1');
insert into public.bots (id, name, platform, role, lane_projects, token_hash) values
  ('cccccccc-0000-4000-8000-0000000000f1', 'lb-conn', 'claude', 'worker', '{}', 'h-lb-conn'),
  ('cccccccc-0000-4000-8000-0000000000f2', 'lb-chief', 'grok', 'chief_of_staff', '{}', 'h-lb-chief'),
  ('cccccccc-0000-4000-8000-0000000000f3', 'lb-grok', 'grok', 'worker', '{}', 'h-lb-grok');
update public.bots set paused = true where role = 'chief_of_staff' and name <> 'lb-chief';
insert into public.projects (id, name, state, private) values
  ('dddddddd-0000-4000-8000-0000000000f1', 'lb-Health private', 'open', true),
  ('dddddddd-0000-4000-8000-0000000000f3', 'lb-Open project', 'open', false),
  ('dddddddd-0000-4000-8000-0000000000f4', 'lb-Estate private', 'open', true);
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000f2', 'lb-recover vault', 'open');
select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000f1', 'lb-locked', 'worker', '{}');
select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000f1', 'lb-plain', 'worker', '{}');
select public._add_sub_bot('test', 'cccccccc-0000-4000-8000-0000000000f1', 'lb-other', 'worker', array['dddddddd-0000-4000-8000-0000000000f3']::uuid[]);
insert into public.tasks (id, project_id, title, status) values
  ('eeeeeeee-0000-4000-8000-0000000000f1', 'dddddddd-0000-4000-8000-0000000000f1', 'lb ordinary task', 'next'),
  ('eeeeeeee-0000-4000-8000-0000000000f5', 'dddddddd-0000-4000-8000-0000000000f1', 'lb recovery codes', 'next'),
  ('eeeeeeee-0000-4000-8000-0000000000f6', 'dddddddd-0000-4000-8000-0000000000f2', 'lb task in a recovery project', 'next');
insert into public.tasks (id, project_id, title, status, private) values
  ('eeeeeeee-0000-4000-8000-0000000000f2', 'dddddddd-0000-4000-8000-0000000000f1', 'lb hand-marked private', 'next', true);
insert into public.tasks (id, project_id, parent_id, title, status) values
  ('eeeeeeee-0000-4000-8000-0000000000f3', 'dddddddd-0000-4000-8000-0000000000f1', 'eeeeeeee-0000-4000-8000-0000000000f2', 'lb child of the private one', 'next'),
  ('eeeeeeee-0000-4000-8000-0000000000f4', 'dddddddd-0000-4000-8000-0000000000f1', 'eeeeeeee-0000-4000-8000-0000000000f1', 'lb child of the ordinary one', 'next');
create temp table b as select name, id from public.bots where name like 'lb-%';
grant all on b to public;
select ok((select never_share and private from public.projects where name = 'lb-recover vault'), 'a project named recover is marked never-share and private at once (a second safeguard besides the name)');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
create temp table g as select public.owner_grant_project_access('dddddddd-0000-4000-8000-0000000000f1', (select id from b where name = 'lb-locked')) as r;
grant all on g to public;
select ok((select r->>'key' from g) ~ '^qpk-[0-9a-f]{32}$', 'granting a keyless project bot makes its key (shown once)');
select throws_ok($$select public.owner_grant_project_access('dddddddd-0000-4000-8000-0000000000f2', (select id from b where name = 'lb-locked'))$$, 'P0001', 'project_not_shareable', 'a recovery project cannot be granted');
select throws_ok($$select public.owner_grant_project_access('dddddddd-0000-4000-8000-0000000000f3', (select id from b where name = 'lb-locked'))$$, 'P0001', 'project_not_shareable', 'a project that is not private has nothing to grant');
select throws_ok($$select public.owner_grant_project_access('dddddddd-0000-4000-8000-0000000000f1', (select id from b where name = 'lb-conn'))$$, 'P0001', 'connection_has_project_bots', 'a connection with project bots cannot be granted (it would open the project to every chat on it)');
reset role;

select is((public.get_task((select proof_id from public.bots where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f1')->'task'->>'title'), 'lb ordinary task', 'a member reads a task of the private project');
select lives_ok($$select public.claim_task((select proof_id from public.bots where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f1')$$, 'and works on it');
select ok(exists (select 1 from jsonb_array_elements(public.list_tasks((select proof_id from public.bots where name = 'lb-locked'))) x where x->>'title' = 'lb child of the ordinary one'), 'its task list shows them');
select throws_ok($$select public.get_task((select proof_id from public.bots where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f2')$$, 'P0001', 'task_not_found', 'a task marked private by hand stays hidden from a member');
select throws_ok($$select public.get_task((select proof_id from public.bots where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f3')$$, 'P0001', null, 'and so does a task under it');
select throws_ok($$select public.get_task((select proof_id from public.bots where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f5')$$, 'P0001', null, 'a recovery-named task stays hidden');
select throws_ok($$select public.get_task((select proof_id from public.bots where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f6')$$, 'P0001', null, 'a task in a recovery project stays hidden');
select throws_ok($$select public.get_task((select id from b where name = 'lb-plain'), 'eeeeeeee-0000-4000-8000-0000000000f1')$$, 'P0001', null, 'a bot not on the list sees nothing');
select throws_ok($$select public.get_task((select id from b where name = 'lb-chief'), 'eeeeeeee-0000-4000-8000-0000000000f1')$$, 'P0001', 'task_not_found', 'the chief of staff sees nothing unless it is listed');
select ok(not exists (select 1 from jsonb_array_elements(public.list_tasks((select id from b where name = 'lb-chief'), null, null, 200)) x where x->>'title' like 'lb %'), 'the chief''s task list holds none of them');

-- the list: a lock for those without access, never the recovery project, and the name can be hidden
select ok(exists (select 1 from jsonb_array_elements(public.list_projects((select id from b where name = 'lb-plain'))) x where x->>'name' = 'lb-Health private' and (x->>'locked')::boolean and x->'tasks' is null), 'a bot without access sees the project only as a lock');
select ok(not exists (select 1 from jsonb_array_elements(public.list_projects((select id from b where name = 'lb-plain'))) x where x->>'name' like '%recover%'), 'a recovery project is never listed');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
select public.owner_project_flags('dddddddd-0000-4000-8000-0000000000f1', true, null);
reset role;
select ok(not exists (select 1 from jsonb_array_elements(public.list_projects((select id from b where name = 'lb-plain'))) x where x->>'name' = 'lb-Health private'), 'with the name hidden it is not listed at all');
select throws_ok($$select public.request_project_access((select id from b where name = 'lb-conn'), 'lb-Health private', 'lb-plain')$$, 'P0001', 'project_not_found', 'and it cannot be asked for');

-- an owner can add the chief; a bot with its own connection needs only the grant
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
select public.owner_project_flags('dddddddd-0000-4000-8000-0000000000f1', false, null);
select public.owner_grant_project_access('dddddddd-0000-4000-8000-0000000000f1', (select id from b where name = 'lb-chief'));
create temp table g2 as select public.owner_grant_project_access('dddddddd-0000-4000-8000-0000000000f1', (select id from b where name = 'lb-grok')) as r;
grant all on g2 to public;
reset role;
select ok(public.get_task((select id from b where name = 'lb-chief'), 'eeeeeeee-0000-4000-8000-0000000000f1') is not null, 'the chief sees it once the owner lists it');
select ok((select r->>'key' from g2) is null and public.get_task((select id from b where name = 'lb-grok'), 'eeeeeeee-0000-4000-8000-0000000000f1') is not null, 'a bot with its own connection needs no key, only the grant');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
select public.owner_revoke_project_access('dddddddd-0000-4000-8000-0000000000f1', (select id from b where name = 'lb-grok'));
reset role;
select throws_ok($$select public.get_task((select id from b where name = 'lb-grok'), 'eeeeeeee-0000-4000-8000-0000000000f1')$$, 'P0001', null, 'removing access works at once');

-- asking: a keyless project bot gets a one-time ticket and a short code; the owner types the code; the key is made at collection
create temp table rq as select public.request_project_access((select id from b where name = 'lb-conn'), 'lb-Estate private', 'lb-plain') as r;
grant all on rq to public;
create temp table rid as select id from public.access_requests where status = 'pending' limit 1;
grant all on rid to public;
select ok((select r->>'ticket' from rq) ~ '^qpt-[0-9a-f]{32}$' and (select r->>'code' from rq) ~ '^[A-Z2-9]{4}$', 'a keyless project bot gets a one-time ticket and a 4-character code');
select is((select count(*)::int from public.access_requests where code_hash = (select r->>'ticket' from rq)), 0, 'the ticket itself is not stored');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
select is((public.owner_decide_access_request((select id from rid), true, 'ZZZZ')->>'status'), 'wrong_code', 'approving needs the typed code: a wrong code is refused');
select is((public.owner_decide_access_request((select id from rid), true, (select r->>'code' from rq))->>'status'), 'approved', 'the right code approves');
reset role;
select is((public.collect_project_key((select id from b where name = 'lb-conn'), 'qpt-wrong')->>'ok'), 'false', 'a wrong ticket gets nothing');
create temp table col as select public.collect_project_key((select id from b where name = 'lb-conn'), (select r->>'ticket' from rq)) as r;
grant all on col to public;
select ok((select r->>'key' from col) ~ '^qpk-[0-9a-f]{32}$', 'the right ticket collects the key, once');
select is((public.collect_project_key((select id from b where name = 'lb-conn'), (select r->>'ticket' from rq))->>'ok'), 'false', 'a second collection gets nothing');
-- proof: without a key (the real id) the same bot sees nothing private, but is not locked out of anything else
select throws_ok($$select public.get_task((select id from b where name = 'lb-locked'), 'eeeeeeee-0000-4000-8000-0000000000f1')$$, 'P0001', 'task_not_found', 'the same bot without proof sees nothing private');
select ok(not (select key_required from public.bots where name = 'lb-locked'), 'a grant does not lock the bot''s ordinary work');
select is(public.sub_bot_for_key((select id from b where name = 'lb-conn'), 'lb-locked', null), (select id from b where name = 'lb-locked'), 'no key: the bot is reached as itself, as before');
select is(public.sub_bot_for_key((select id from b where name = 'lb-conn'), 'lb-locked', 'qpk-wrongwrongwrongwrongwrongwrong'), null, 'a wrong key is refused');
select is(public.sub_bot_for_key((select id from b where name = 'lb-conn'), 'lb-locked', (select r->>'key' from g)), (select proof_id from public.bots where name = 'lb-locked'), 'the right key gives the proof');
create temp table ps as select public.wake_pass((select id from b where name = 'lb-locked')) as p;
select ok((select p from ps) ~ '^qps-[0-9a-f]{32}$', 'a bot with a grant gets a run pass');
select is(public.sub_bot_for_key((select id from b where name = 'lb-conn'), 'lb-locked', (select p from ps)), (select proof_id from public.bots where name = 'lb-locked'), 'the pass proves the bot');
update public.bot_passes set expires_at = now() - interval '1 minute';
select is(public.sub_bot_for_key((select id from b where name = 'lb-conn'), 'lb-locked', (select p from ps)), null, 'an expired pass is refused');
select is(public.wake_pass((select id from b where name = 'lb-other')), null, 'a bot with no grant gets no pass');
-- a bot that proves itself with its working key when it asks: only the access is added, no new key
insert into public.projects (id, name, state, private) values ('dddddddd-0000-4000-8000-0000000000f7', 'lb-Third private', 'open', true);
create temp table keyb as select key_hash h from public.bots where name = 'lb-locked';
grant all on keyb to public;
select is((public.request_project_access((select proof_id from public.bots where name = 'lb-locked'), 'lb-Third private', null)->>'status'), 'waiting_for_owner', 'a keyed bot can ask as itself');
select is((select mode from public.access_requests where project_id = 'dddddddd-0000-4000-8000-0000000000f7'), 'plain', 'asking with a working key is a plain request');
create temp table rid2 as select id from public.access_requests where project_id = 'dddddddd-0000-4000-8000-0000000000f7';
grant all on rid2 to public;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
select is((public.owner_decide_access_request((select id from rid2), true, null)->>'status'), 'approved', 'the owner approves with one tap, no code');
reset role;
select is((select key_hash from public.bots where name = 'lb-locked'), (select h from keyb), 'and its key is not replaced');
-- granting from Settings to a project bot that has a start address sends the key there; none is shown
insert into public.bot_wake (bot_id, secret_id, daily_cap, enabled) select (select id from b where name = 'lb-other'), vault.create_secret('{"url":"x","token":"y"}', 'lb-wake-x'), 3, true;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
create temp table g3 as select public.owner_grant_project_access('dddddddd-0000-4000-8000-0000000000f4', (select id from b where name = 'lb-other')) as r;
grant all on g3 to public;
reset role;
select ok((select r->>'key' from g3) is null and (select (r->>'via_start_address')::boolean from g3), 'a bot with a start address gets no key on screen; it is sent to the start address');
select is((select mode || '/' || status from public.access_requests where bot_id = (select id from b where name = 'lb-other')), 'wake/approved', 'a start-address request is queued');
select * from finish();
rollback;
