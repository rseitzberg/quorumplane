-- The chief of staff answers first: plain questions can be answered or passed on by the chief, approvals only by the owner, the answer
-- is marked as the chief's and can be corrected, unanswered questions go to the owner after 15 minutes (made-up data).
begin;
select plan(24);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name, state) values ('dddddddd-0000-4000-8000-0000000000c9', 'cf-proj', 'focus');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000c1', 'cf-chief', 'grok', 'chief_of_staff', '{}'),
  ('cccccccc-0000-4000-8000-0000000000c2', 'cf-worker', 'claude', 'worker', array['dddddddd-0000-4000-8000-0000000000c9'::uuid]);
insert into public.tasks (id, title, project_id, status, level, assigned_to, claimed_by, owner, done_test) values
  ('eeeeeeee-0000-4000-8000-0000000000c1', 'cf work', 'dddddddd-0000-4000-8000-0000000000c9', 'doing', 'project', 'cf-worker', 'cf-worker', 'cf-worker', 'x'),
  ('eeeeeeee-0000-4000-8000-0000000000c2', 'cf work 2', 'dddddddd-0000-4000-8000-0000000000c9', 'doing', 'project', 'cf-worker', 'cf-worker', 'cf-worker', 'x'),
  ('eeeeeeee-0000-4000-8000-0000000000c3', 'cf work 3', 'dddddddd-0000-4000-8000-0000000000c9', 'doing', 'project', 'cf-worker', 'cf-worker', 'cf-worker', 'x');
set local role service_role;
create temp table q as select
  (public.flag_needs_human('cccccccc-0000-4000-8000-0000000000c2', 'eeeeeeee-0000-4000-8000-0000000000c1', 'Which colour should the heading be?')->>'task')::uuid as plain,
  (public.flag_needs_human('cccccccc-0000-4000-8000-0000000000c2', 'eeeeeeee-0000-4000-8000-0000000000c2', 'May I buy the paid plan for 20 dollars?')->>'task')::uuid as money,
  (public.flag_needs_human('cccccccc-0000-4000-8000-0000000000c2', 'eeeeeeee-0000-4000-8000-0000000000c3', 'APPROVAL: is the draft ready?')->>'task')::uuid as marked;
select is((select owner_only from public.tasks where id = (select plain from q)), true, 'a question with no kind is the owner''s alone');
select public.declare_ask_kind('cccccccc-0000-4000-8000-0000000000c2', (select plain from q), 'information');
select public.declare_ask_kind('cccccccc-0000-4000-8000-0000000000c2', (select money from q), 'information');
select is((select owner_only from public.tasks where id = (select plain from q)), false, 'declared information, a plain question is open to the chief');
select is((select owner_only from public.tasks where id = (select money from q)), true, 'a question about buying is the owner''s alone even when declared information');
select is((select owner_only from public.tasks where id = (select marked from q)), true, 'so is one the bot marked APPROVAL:');
select is(jsonb_array_length(public.my_brief('cccccccc-0000-4000-8000-0000000000c1')->'questions_for_you'), 1, 'the chief''s brief lists only the plain question');
select throws_ok($$select public.chief_answer('cccccccc-0000-4000-8000-0000000000c2', (select plain from q), 'Blue', 'the brand notes say blue')$$, 'P0001', 'not_chief_of_staff', 'a worker cannot answer');
select throws_ok($$select public.chief_answer('cccccccc-0000-4000-8000-0000000000c1', (select money from q), 'Yes', 'it seems fine to me')$$, 'P0001', 'owner_only_item', 'the chief cannot answer a money question');
select throws_ok($$select public.chief_answer('cccccccc-0000-4000-8000-0000000000c1', (select marked from q), 'Yes', 'it seems fine to me')$$, 'P0001', 'owner_only_item', 'nor one marked APPROVAL:');
select throws_ok($$select public.chief_answer('cccccccc-0000-4000-8000-0000000000c1', (select plain from q), 'Blue', 'short')$$, 'P0001', 'note_size', 'an answer needs its basis');
select lives_ok($$select public.chief_answer('cccccccc-0000-4000-8000-0000000000c1', (select plain from q), 'Blue', 'the brand notes in Knowledge say blue')$$, 'the chief answers the plain question');
select is((select status from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000c1'), 'next', 'the project''s task goes back to next');
select is((select chief_state from public.tasks where id = (select plain from q)), 'answered', 'the item is marked as answered by the chief');
select is((public.get_task('cccccccc-0000-4000-8000-0000000000c2', 'eeeeeeee-0000-4000-8000-0000000000c1')::text like '%not from the owner%'), true, 'the note says it is the chief''s answer, not the owner''s');
select throws_ok($$select public.chief_answer('cccccccc-0000-4000-8000-0000000000c1', (select plain from q), 'Red', 'the brand notes say red really')$$, 'P0001', 'already_answered', 'it cannot be answered twice');
select is((select count(*)::int from public.events where kind = 'chief_answered'), 1, 'it is logged');
reset role;
-- owner sees and corrects
grant select on q to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(jsonb_array_length(public.owner_chief_answers()), 1, 'the owner sees what the chief answered');
select is(public.owner_chief_answers()->0->>'state', 'answered', 'marked as answered by the chief');
select lives_ok($$select public.owner_correct_chief_answer((select plain from q), 'Actually green')$$, 'the owner corrects it');
select is((select chief_state from public.tasks where id = (select plain from q)), 'corrected', 'and it shows as corrected');
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_chief_answers()$$, 'P0001', 'not_owner', 'a stranger sees nothing');
reset role;
-- passing on and the 15-minute rule
insert into public.tasks (id, title, details, project_id, status, level, needs_human, ask_kind, owner, kind, asked_by, created_at) values
  ('eeeeeeee-0000-4000-8000-0000000000c4', 'Needs you: slow', 'A plain question nobody picked up', 'dddddddd-0000-4000-8000-0000000000c9', 'inbox', 'personal', true, 'information', 'robert', 'needs_human', 'cf-worker', now() - interval '20 minutes');
set local role service_role;
select is(public.escalate_unanswered(15), 1, 'a question nobody touched for 15 minutes goes to the owner anyway');
select is(public.escalate_unanswered(15), 0, 'once');
select lives_ok($$select public.relay_to_owner('cccccccc-0000-4000-8000-0000000000c1', 'eeeeeeee-0000-4000-8000-0000000000c4', 'Needs your decision on the layout.')$$, 'the chief passes one on');
select is((select chief_state from public.tasks where id = 'eeeeeeee-0000-4000-8000-0000000000c4'), 'passed', 'marked as passed on');
select * from finish();
rollback;
