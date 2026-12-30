-- Rule guides: a guide is a rule text under guide:<name>, approved like any rule, read with get_rules (guide), chief guides only for the chief.
begin;
select plan(12);
insert into auth.users (id, instance_id, aud, role, email) values
  ('eeeeeeee-0000-4000-8000-0000000000e7', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own87@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000e7');
update public.bots set paused = true, role = 'worker' where role = 'chief_of_staff';
insert into public.projects (id, name) values ('99999999-0000-4000-8000-0000000000e7', 'Gd P');
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000e7', 'gd-worker', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000e7'::uuid], 'gd-w'),
  ('cccccccc-0000-4000-8000-0000000000e8', 'gd-chief', 'grok', 'chief_of_staff', '{}', 'gd-c');

select ok(not (public.get_rules('cccccccc-0000-4000-8000-0000000000e7') ? 'guides'), 'with no guides, get_rules answers as before (no guides key)');
select throws_ok($$select public.get_rules('cccccccc-0000-4000-8000-0000000000e7', null, 'asking')$$, 'guide_not_found', 'a guide that does not exist is refused');
select throws_ok($$insert into public.rule_history (key, version, body, changed_by) values ('guide:Bad_Name', 1, 'x', 'owner')$$, '23514', null, 'a guide name outside a-z, 0-9 and dashes is refused by the table');

-- the owner files two guides
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000e7","role":"authenticated"}', true);
set local role authenticated;
select public.owner_set_rule('guide:asking', E'Guide "asking" (version 1). Read before you ask the owner anything.\n\nLook first, then ask.', 'first version');
select public.owner_set_rule('guide:chief-inbox', E'Guide "chief-inbox" (version 1). Read before you sort the inbox.\n\nSort a few at a time.', 'first version');
reset role;

select is((select jsonb_array_length(public.get_rules('cccccccc-0000-4000-8000-0000000000e7')->'guides')), 1, 'a worker lists only the guides meant for everyone');
select is((select jsonb_array_length(public.get_rules('cccccccc-0000-4000-8000-0000000000e8')->'guides')), 2, 'the chief also lists chief guides');
select is((public.get_rules('cccccccc-0000-4000-8000-0000000000e7')->'guides'->0->>'read_before'), 'Read before you ask the owner anything.', 'the list says in a line when to read each guide');
select is((public.get_rules('cccccccc-0000-4000-8000-0000000000e7', null, 'asking')->'guide'->>'text') like '%Look first, then ask.%', true, 'a bot reads a guide by name');
select ok((public.get_rules('cccccccc-0000-4000-8000-0000000000e7', null, 'asking')->>'rules_version') is not null, 'and still sees the rules version');
select throws_ok($$select public.get_rules('cccccccc-0000-4000-8000-0000000000e7', null, 'chief-inbox')$$, 'guide_not_found', 'a worker cannot read a chief guide');
select ok((public.get_rules('cccccccc-0000-4000-8000-0000000000e8', null, 'chief-inbox')->'guide'->>'name') = 'chief-inbox', 'the chief can');

-- editing a guide changes rules_version, so bots see it changed
create temp table v0 as select (public.get_rules('cccccccc-0000-4000-8000-0000000000e7')->>'rules_version')::bigint as v;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000e7","role":"authenticated"}', true);
set local role authenticated;
select public.owner_set_rule('guide:asking', E'Guide "asking" (version 2). Read before you ask the owner anything.\n\nLook first, then ask twice.', 'second version');
reset role;
select ok((public.get_rules('cccccccc-0000-4000-8000-0000000000e7')->>'rules_version')::bigint > (select v from v0), 'editing a guide raises rules_version');

-- a bot proposes a guide change; nothing changes until the owner approves
select public.propose_rule('cccccccc-0000-4000-8000-0000000000e7', 'guide:asking', 'Proposed text', 'because it should say more');
select is((public.get_rules('cccccccc-0000-4000-8000-0000000000e7', null, 'asking')->'guide'->>'version')::int, 2, 'a proposed guide change waits for the owner');
select * from finish();
rollback;
