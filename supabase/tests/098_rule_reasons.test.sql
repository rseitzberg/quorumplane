-- Why a rule changed is kept, bots can read it, and going against it is pointed out (made-up data).
begin;
select plan(24);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000098');
insert into public.bots (id, name, platform, role) values
  ('cccccccc-0000-4000-8000-000000000981', 'rr-worker', 'test', 'worker'),
  ('cccccccc-0000-4000-8000-000000000982', 'rr-watch', 'test', 'observer');

select set_config('rr.one', E'Keep every note short and say what was done.\nAsk the owner before anything that costs money.', true);
select set_config('rr.two', E'Ask the owner before anything that costs money.', true);
select public._rule_put('guide:rr-guide', current_setting('rr.one'), 'seed', 'default');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000098","role":"authenticated"}', true);
select lives_ok($$select public.owner_set_rule('guide:rr-guide', current_setting('rr.two'), 'Short notes hid what was checked.')$$, 'the owner edits with a reason');
reset role;

-- a bot proposes the old line again
set local role service_role;
select set_config('rr.p1', public.propose_rule('cccccccc-0000-4000-8000-000000000981', 'guide:rr-guide', current_setting('rr.one'), 'shorter notes read faster')::text, true);
reset role;
select is(current_setting('rr.p1')::jsonb->'earlier_reasons'->0->>'kind', 'brings_back', 'the bot is told it brings back removed wording');
select is(current_setting('rr.p1')::jsonb->'earlier_reasons'->0->>'why', 'Short notes hid what was checked.', 'with the reason it was removed');

set local role authenticated;
select set_config('rr.owner', public.owner_rules()::text, true);
reset role;
select is((select p->'earlier_reasons'->0->>'why' from jsonb_array_elements(current_setting('rr.owner')::jsonb->'proposals') p where p->>'key' = 'guide:rr-guide'),
  'Short notes hid what was checked.', 'the owner sees it on the proposal');

set local role authenticated;
select lives_ok($$select public.owner_decide_rule((current_setting('rr.p1')::jsonb->>'id')::uuid, 'reject', null, 'We removed that on purpose.')$$, 'the owner rejects with a reason');
reset role;
select is((select decision_note from public.rule_proposals where id = (current_setting('rr.p1')::jsonb->>'id')::uuid), 'We removed that on purpose.', 'the reason is kept');

set local role service_role;
select set_config('rr.brief', public.my_brief('cccccccc-0000-4000-8000-000000000981')::text, true);
reset role;
select ok(current_setting('rr.brief')::jsonb->'decisions' @> '[{"decision": "rejected", "note": "We removed that on purpose."}]'::jsonb
  or current_setting('rr.brief')::jsonb->'decisions' @> '[{"decision": "rejected", "owner_note": "We removed that on purpose."}]'::jsonb, 'the bot gets the reason with the rejection');

set local role service_role;
select set_config('rr.h', public.rule_history('cccccccc-0000-4000-8000-000000000981', 'guide:rr-guide')::text, true);
reset role;
select is(current_setting('rr.h')::jsonb->'changes'->0->>'why', 'Short notes hid what was checked.', 'a bot reads why it changed');
select is(current_setting('rr.h')::jsonb->'changes'->0->'removed'->>0, 'Keep every note short and say what was done.', 'and which line went');
select is(current_setting('rr.h')::jsonb->'turned_down'->0->>'owner_said', 'We removed that on purpose.', 'and what was turned down, and why');
select is(current_setting('rr.h')::jsonb->>'older_before', null, 'nothing older to page to');

-- approval keeps both reasons; a later removal of that line is pointed out
set local role service_role;
select set_config('rr.p2', public.propose_rule('cccccccc-0000-4000-8000-000000000981', 'guide:rr-guide',
  current_setting('rr.two') || E'\nWrite down which source you checked before closing.', 'reviews could not tell what was checked')::text, true);
reset role;
select ok(not current_setting('rr.p2')::jsonb ? 'earlier_reasons', 'a new idea raises no warning');
set local role authenticated;
select lives_ok($$select public.owner_decide_rule((current_setting('rr.p2')::jsonb->>'id')::uuid, 'approve', null, 'Agreed, keep it.')$$, 'the owner approves with a reason');
reset role;
select is((public._rule_current('guide:rr-guide')).note, 'reviews could not tell what was checked | Owner: Agreed, keep it.', 'the version keeps both reasons');
select is(public._rule_past('guide:rr-guide', current_setting('rr.two'), null)->0->>'kind', 'takes_out', 'taking that line out shows why it was added');

-- going back keeps a reason too
set local role authenticated;
select lives_ok($$select public.owner_restore_rule('guide:rr-guide', 1, 'Trying the short form again.')$$, 'the owner goes back with a reason');
reset role;
select is((public._rule_current('guide:rr-guide')).note, 'restored version 1: Trying the short form again.', 'the reason is kept');

-- who may read what
set local role service_role;
select throws_ok($$select public.rule_history('cccccccc-0000-4000-8000-000000000981', 'role:chief_of_staff')$$, 'out_of_lane', 'a worker cannot read the chief''s rule history');
select lives_ok($$select public.rule_history('cccccccc-0000-4000-8000-000000000982', 'role:chief_of_staff')$$, 'the observer can, to review the rules');
select throws_ok($$select public.rule_history('cccccccc-0000-4000-8000-000000000981', 'nonsense')$$, 'invalid_rule_key', 'a bad key is refused');
reset role;
select ok(not has_function_privilege('anon', 'public.rule_history(uuid,text,integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.rule_history(uuid,text,integer)', 'execute'), 'only the rules server can call it');

-- a change far into a long rule is still visible
select public._rule_put('guide:rr-long', repeat('same words ', 60) || 'then ask the owner first.', 'seed', 'default');
select public._rule_put('guide:rr-long', repeat('same words ', 60) || 'then just go ahead.', 'owner', 'faster');
select set_config('rr.long', public.rule_history('cccccccc-0000-4000-8000-000000000982', 'guide:rr-long')::text, true);
select ok(current_setting('rr.long')::jsonb->'changes'->0->'removed'->>0 like '…%ask the owner first.', 'the removed words show');
select ok(current_setting('rr.long')::jsonb->'changes'->0->'added'->>0 like '…%just go ahead.', 'and the added ones');
select ok(public._rule_past('guide:rr-long', repeat('same words ', 60) || 'then ask the owner first.', null)->0->>'line' like '…%ask the owner first.', 'the warning shows them too');
select * from finish();
rollback;
