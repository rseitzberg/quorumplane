-- A bot proposes one numbered rule; the owner's approval puts it into the current text; stale whole-text proposals are refused (made-up data).
begin;
select plan(10);
insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-0000000000f9', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rp@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000f9');
insert into public.bots (id, name, platform, role, lane_projects) values ('cccccccc-0000-4000-8000-0000000000f9', 'rp-worker', 'claude', 'worker', '{}');
select is(public._rule_part(E'intro\n\n1. First rule.\n2. Second rule.', 2), 'Second rule.', 'a numbered rule is found');
select is(public._rule_apply_part(E'intro\n\n1. First rule.\n2. Second rule.', 2, 'Changed.'), E'intro\n\n1. First rule.\n2. Changed.', 'and replaced');
select is(public._rule_apply_part(E'1. A\n2. B', 3, 'C'), E'1. A\n2. B\n3. C', 'the next number is added');
select throws_ok($$select public._rule_apply_part(E'1. A\n2. B', 7, 'C')$$, 'P0001', 'rule_part_not_found', 'a number that is not next is refused');
set local role service_role;
create temp table pr as select
  (public.propose_rule('cccccccc-0000-4000-8000-0000000000f9', 'general', 'Keep nothing secret anywhere, at all.', 'Make rule 4 stricter', 4)->>'id')::uuid as part_id,
  (public.propose_rule('cccccccc-0000-4000-8000-0000000000f9', 'role:worker', 'A whole new worker text from an old version.', 'Old whole text')->>'id')::uuid as whole_id;
grant select on pr to authenticated;
select throws_ok($$select public.propose_rule('cccccccc-0000-4000-8000-0000000000f9', 'role:worker', 'x', 'Not allowed here', 3)$$, 'P0001', 'invalid_rule_key', 'a rule number is only for the general rules');
reset role;
-- the worker rule moves on after the proposal was written
select public._rule_put('role:worker', 'A newer worker text.', 'seed', 'default');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000f9","role":"authenticated"}', true);
select throws_ok($$select public.owner_decide_rule((select whole_id from pr), 'approve')$$, 'P0001', 'proposal_out_of_date', 'an older whole text cannot replace newer rules');
select lives_ok($$select public.owner_decide_rule((select part_id from pr), 'approve')$$, 'the one rule is approved');
select matches((select body from public.rule_history where key = 'general' order by version desc limit 1), '(?m)^4\. Keep nothing secret anywhere, at all\.$', 'rule 4 now has the new text');
select matches((select body from public.rule_history where key = 'general' order by version desc limit 1), '(?m)^14\. ', 'and the other rules are still there');
select is((select body from public.rule_history where key = 'role:worker' order by version desc limit 1), 'A newer worker text.', 'the newer worker text is untouched');
select * from finish();
rollback;
