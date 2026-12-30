-- A decided rule proposal wakes the bot that made it and shows in its brief (made-up data).
begin;
select plan(12);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000093');
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-000000000093', 'rd-proj', 'open');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-000000000931', 'rd-bot', 'test', 'worker', array['dddddddd-0000-4000-8000-000000000093'::uuid]),
  ('cccccccc-0000-4000-8000-000000000932', 'rd-other', 'test', 'worker', array['dddddddd-0000-4000-8000-000000000093'::uuid]);
insert into public.bot_wake (bot_id, secret_id) values ('cccccccc-0000-4000-8000-000000000931', gen_random_uuid()), ('cccccccc-0000-4000-8000-000000000932', gen_random_uuid());
insert into public.rule_proposals (id, key, body, reason, bot) values
  ('eeeeeeee-0000-4000-8000-000000000931', 'guide:rd-one', 'Text one', 'why one', 'rd-bot'),
  ('eeeeeeee-0000-4000-8000-000000000932', 'guide:rd-two', 'Text two', 'why two', 'rd-bot');

select is((select count(*)::int from public.bot_wake where pending_since is not null), 0, 'a waiting proposal queues nothing');
select is(public._wake_waiting(b, null), 0, 'and is not waiting work') from public.bots b where b.name = 'rd-bot';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000093","role":"authenticated"}', true);
select lives_ok($$select public.owner_decide_rule('eeeeeeee-0000-4000-8000-000000000931', 'approve')$$, 'the owner approves one');
reset role;
select ok((select pending_since is not null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-000000000931'), 'the proposer is queued for a wake');
select ok((select pending_since is null from public.bot_wake where bot_id = 'cccccccc-0000-4000-8000-000000000932'), 'nobody else is');
select is(public._wake_waiting(b, null), 1, 'the decision counts as waiting work') from public.bots b where b.name = 'rd-bot';
select is(public._wake_waiting(b, now() + interval '1 second'), 0, 'but not after the next wake') from public.bots b where b.name = 'rd-bot';

set local role authenticated;
select lives_ok($$select public.owner_decide_rule('eeeeeeee-0000-4000-8000-000000000932', 'reject')$$, 'the owner rejects the other');
reset role;
select is(public._wake_waiting(b, null), 2, 'a rejection counts too') from public.bots b where b.name = 'rd-bot';

set local role service_role;
select set_config('rd.brief', public.my_brief('cccccccc-0000-4000-8000-000000000931')::text, true);
select set_config('rd.other', public.my_brief('cccccccc-0000-4000-8000-000000000932')::text, true);
reset role;
select ok(current_setting('rd.brief')::jsonb->'decisions' @> '[{"title": "Rule change: guide:rd-one", "decision": "approved"}]'::jsonb, 'the brief names the approved rule');
select ok(current_setting('rd.brief')::jsonb->'decisions' @> '[{"title": "Rule change: guide:rd-two", "decision": "rejected"}]'::jsonb, 'and the rejected one');
select is(jsonb_array_length(current_setting('rd.other')::jsonb->'decisions'), 0, 'another bot sees neither');
select * from finish();
rollback;
