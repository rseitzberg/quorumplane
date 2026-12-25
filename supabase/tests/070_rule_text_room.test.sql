-- The general rules have room to grow; a one-rule proposal that would not fit is refused when proposed and at approval (made-up data).
begin;
select plan(8);
insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-0000000000fa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rt@example.test');
insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000fa');
insert into public.bots (id, name, platform, role, lane_projects) values ('cccccccc-0000-4000-8000-0000000000fa', 'rt-worker', 'claude', 'worker', '{}');
-- the general rules at 5990 characters: the old limit was 6000
select public._rule_put('general', E'1. First rule.\n2. ' || repeat('a', 5970), 'owner', 'fill');
set local role service_role;
create temp table pr as select
  (public.propose_rule('cccccccc-0000-4000-8000-0000000000fa', 'general', repeat('b', 1000), 'Longer rule 1', 1)->>'id')::uuid as part_id;
grant select on pr to authenticated;
select lives_ok($$select 1$$, 'a proposal that makes the text pass 6000 is accepted while it fits the new limit');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000fa","role":"authenticated"}', true);
select lives_ok($$select public.owner_decide_rule((select part_id from pr), 'approve')$$, 'and it can be approved (no check constraint error)');
select cmp_ok((select length(body) from public.rule_history where key = 'general' order by version desc limit 1), '>', 6000, 'the general rules are now longer than 6000');
reset role;
-- fill to the new limit, then a proposal that cannot fit is refused at proposal time
select public._rule_put('general', E'1. First rule.\n2. ' || repeat('a', 11970), 'owner', 'fill');
set local role service_role;
select throws_ok($$select public.propose_rule('cccccccc-0000-4000-8000-0000000000fa', 'general', repeat('c', 100), 'Does not fit', 1)$$, 'P0001', 'rules_too_long', 'a proposal that would not fit is refused when proposed');
select throws_ok($$select public.propose_rule('cccccccc-0000-4000-8000-0000000000fa', 'general', repeat('c', 100), 'Does not fit at the end', 0)$$, 'P0001', 'rules_too_long', 'also when added at the end');
select lives_ok($$select public.propose_rule('cccccccc-0000-4000-8000-0000000000fa', 'general', 'Short.', 'Still fits', 1)$$, 'a proposal that fits is accepted');
reset role;
-- a proposal written when it fitted, whose room was used up since, is refused at approval with the plain reason
insert into public.rule_proposals (id, key, body, reason, bot, base_version, part) values ('dddddddd-0000-4000-8000-0000000000fa', 'general', repeat('d', 500), 'Too big now', 'rt-worker', 1, 1);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-0000000000fa","role":"authenticated"}', true);
select throws_ok($$select public.owner_decide_rule('dddddddd-0000-4000-8000-0000000000fa', 'approve')$$, 'P0001', 'rules_too_long', 'approval is refused with rules_too_long');
select throws_ok($$select public.owner_set_rule('general', repeat('e', 12001))$$, 'P0001', 'note_size', 'the owner cannot save more than 12000');
select * from finish();
rollback;
