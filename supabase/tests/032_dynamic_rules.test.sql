-- Rules live in the database, versioned; bots fetch what applies to them; only the owner changes them.
begin;
select plan(28);
insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-0000000000a4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own4@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000a4');
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.projects (id, name, private) values
  ('dddddddd-0000-4000-8000-0000000000b1', 'rl-mine', false), ('dddddddd-0000-4000-8000-0000000000b2', 'rl-other', false),
  ('dddddddd-0000-4000-8000-0000000000b3', 'rl-private', true);
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000b1', 'rl-worker', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000b1'::uuid, 'dddddddd-0000-4000-8000-0000000000b3'::uuid], 'rl-c1'),
  ('cccccccc-0000-4000-8000-0000000000b2', 'rl-chief', 'grok', 'chief_of_staff', '{}', 'rl-c2');
select public._rule_put('project:dddddddd-0000-4000-8000-0000000000b1', 'Mine: keep notes short.', 'owner', 'x');
select public._rule_put('project:dddddddd-0000-4000-8000-0000000000b2', 'Other: secret brief.', 'owner', 'x');
select public._rule_put('project:dddddddd-0000-4000-8000-0000000000b3', 'Private: hidden brief.', 'owner', 'x');
select is((select count(distinct key) from public.rule_history where key in ('general', 'role:worker', 'role:reviewer', 'role:scout', 'role:chief_of_staff') and changed_by = 'seed'), 5::bigint, 'the five default rules are seeded');
select is((public.get_rules('cccccccc-0000-4000-8000-0000000000b1')->'role'->>'role'), 'worker', 'a worker gets the worker rules');
select ok((public.get_rules('cccccccc-0000-4000-8000-0000000000b1')->'general'->>'text') like '%Bots propose; the owner approves%', 'and the general rules');
select ok(not (public.get_rules('cccccccc-0000-4000-8000-0000000000b1')::text like '%You are the chief of staff%'), 'not another role''s rules');
select is((select jsonb_array_length(public.get_rules('cccccccc-0000-4000-8000-0000000000b1')->'projects')), 1, 'one project brief: its own');
select ok(public.get_rules('cccccccc-0000-4000-8000-0000000000b1')::text like '%Mine: keep notes short%', 'its own brief is included');
select ok(not (public.get_rules('cccccccc-0000-4000-8000-0000000000b1')::text ~ 'Other: secret|Private: hidden'), 'never another project''s or a private project''s brief');
select ok(not (public.get_rules('cccccccc-0000-4000-8000-0000000000b1', 'dddddddd-0000-4000-8000-0000000000b2')::text like '%Other: secret%'), 'asking for another project''s brief gets nothing');
select is((public.get_rules('cccccccc-0000-4000-8000-0000000000b2')->'role'->>'role'), 'chief_of_staff', 'the chief of staff gets its own role rules');
select ok((public.my_brief('cccccccc-0000-4000-8000-0000000000b1')->>'rules_version')::bigint > 0, 'my_brief carries the rules version');
select is(public._rules_version((select b from public.bots b where id = 'cccccccc-0000-4000-8000-0000000000b1')), (public.get_rules('cccccccc-0000-4000-8000-0000000000b1')->>'rules_version')::bigint, 'the same number in get_rules');
create temp table v0 as select public._rules_version((select b from public.bots b where id = 'cccccccc-0000-4000-8000-0000000000b1')) as v;
select public._rule_put('project:dddddddd-0000-4000-8000-0000000000b2', 'Other: changed.', 'owner', 'x');
select is(public._rules_version((select b from public.bots b where id = 'cccccccc-0000-4000-8000-0000000000b1')), (select v from v0), 'a change to a project it cannot see does not change its rules version');
select public._rule_put('role:worker', 'Worker rules changed.', 'owner', 'x');
select ok(public._rules_version((select b from public.bots b where id = 'cccccccc-0000-4000-8000-0000000000b1')) > (select v from v0), 'a change to its role rules does');
select public._seed_rule('role:worker', 'A newer default');
select is((select body from public.rule_history where key = 'role:worker' order by version desc limit 1), 'Worker rules changed.', 'a later default never overwrites the owner''s edit');
select public._seed_rule('role:scout', 'A newer default for scouts');
select is((select body from public.rule_history where key = 'role:scout' order by version desc limit 1), 'A newer default for scouts', 'but replaces a default nobody edited');
select throws_ok($$update public.rule_history set body = 'x' where key = 'general'$$, 'P0001', 'append_only', 'history is append-only');
select is((public.propose_rule('cccccccc-0000-4000-8000-0000000000b1', 'role:worker', 'Add: always cite sources.', 'Sources help review')->>'status'), 'pending', 'a bot can only propose');
select ok((select body from public.rule_history where key = 'role:worker' order by version desc limit 1) = 'Worker rules changed.', 'and the rule is unchanged');
select throws_ok($$select public.propose_rule('cccccccc-0000-4000-8000-0000000000b1', 'project:dddddddd-0000-4000-8000-0000000000b2', 'x', 'because of things')$$, 'P0001', 'out_of_lane', 'not for a project outside its lane');
select throws_ok($$select public.propose_rule('cccccccc-0000-4000-8000-0000000000b1', 'role:everyone', 'x', 'because of things')$$, 'P0001', 'invalid_rule_key', 'not for an invented key');
select throws_ok($$select public.propose_rule('cccccccc-0000-4000-8000-0000000000b1', 'general', 'x', 'no')$$, 'P0001', 'note_required', 'a reason is required');
select throws_ok($$select public.owner_decide_rule((select id from public.rule_proposals where bot <> 'quorumplane update' limit 1), 'approve')$$, 'P0001', 'not_owner', 'only the owner decides');
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000a4","role":"authenticated"}', true);
set local role authenticated;
select is((public.owner_decide_rule((select id from public.rule_proposals where bot <> 'quorumplane update' limit 1), 'approve', 'Add: always cite sources (edited).')->>'status'), 'approved', 'the owner approves, with edits');
select is((select changed_by from public.rule_history where key = 'role:worker' order by version desc limit 1), 'owner (proposed by rl-worker)', 'history says who proposed it');
select is((public.owner_restore_rule('role:worker', 4)->>'version')::int, 6, 'rolling back makes a new version');
select is((select body from public.rule_history where key = 'role:worker' order by version desc limit 1), 'Worker rules changed.', 'with the old text');
select is((public.owner_set_rule('general', 'New general rules.', 'test')->>'version')::int, 11, 'the owner edits directly');
select throws_ok($$select public.owner_set_rule('general', '', 'x')$$, 'P0001', 'note_size', 'an empty rule is refused');
select * from finish();
rollback;
