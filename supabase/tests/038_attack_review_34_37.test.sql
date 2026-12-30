-- Attack review of migrations 34 to 37: hidden tasks stay hidden through subtasks, moves and usage numbers;
-- the limits cannot be dodged by splitting calls over sub-bots; a bot cannot get the chief or a sibling stopped;
-- the chief cannot lift or avoid its own stop; the 5-minute job is safe to repeat.
begin;
-- the usage brake is switched off after a release (migration 20261225000000); these tests check it
update public.deployment_settings set value = '1' where key = 'usage_brake_on';
select plan(24);
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.projects (id, name) values ('99999999-0000-4000-8000-0000000000f1', 'Attack P');
insert into public.bots (id, name, platform, role, lane_projects, oauth_client_id) values
  ('cccccccc-0000-4000-8000-0000000000f1', 'at-worker', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000f1'::uuid], 'at-w'),
  ('cccccccc-0000-4000-8000-0000000000f2', 'at-conn', 'claude', 'worker', array['99999999-0000-4000-8000-0000000000f1'::uuid], 'at-c'),
  ('cccccccc-0000-4000-8000-0000000000f6', 'at-chief', 'grok', 'chief_of_staff', '{}', 'at-chief');
insert into public.bots (id, name, platform, role, parent_bot) values
  ('cccccccc-0000-4000-8000-0000000000f3', 'at-sub-a', 'claude', 'worker', 'cccccccc-0000-4000-8000-0000000000f2'),
  ('cccccccc-0000-4000-8000-0000000000f4', 'at-sub-b', 'claude', 'worker', 'cccccccc-0000-4000-8000-0000000000f2'),
  ('cccccccc-0000-4000-8000-0000000000f5', 'at-sub-c', 'claude', 'worker', 'cccccccc-0000-4000-8000-0000000000f2'),
  ('cccccccc-0000-4000-8000-0000000000f8', 'at-sub-d', 'claude', 'worker', 'cccccccc-0000-4000-8000-0000000000f2');
-- a private parent with a public-looking child and grandchild, in review so the chief's queue would list them
insert into public.tasks (id, project_id, title, level, status, private) values ('dddddddd-0000-4000-8000-0000000000f1', '99999999-0000-4000-8000-0000000000f1', 'SECRETPARENT', 'project', 'next', true);
insert into public.tasks (id, project_id, title, level, status, parent_id) values ('dddddddd-0000-4000-8000-0000000000f2', '99999999-0000-4000-8000-0000000000f1', 'SECRETCHILD', 'project', 'review', 'dddddddd-0000-4000-8000-0000000000f1');
insert into public.tasks (id, project_id, title, level, status, parent_id) values ('dddddddd-0000-4000-8000-0000000000f3', '99999999-0000-4000-8000-0000000000f1', 'SECRETGRAND', 'project', 'next', 'dddddddd-0000-4000-8000-0000000000f2');
insert into public.tasks (id, project_id, title, level, status) values ('dddddddd-0000-4000-8000-0000000000f4', '99999999-0000-4000-8000-0000000000f1', 'Open public task', 'project', 'next');
-- 1. hidden tasks through every bot read and write
select is((select count(*) from jsonb_array_elements(public.list_tasks('cccccccc-0000-4000-8000-0000000000f1', null, null, 50)->'tasks') x where x->>'title' like 'SECRET%')::int, 0, 'list_tasks shows no subtask of a private task');
select ok(public.my_brief('cccccccc-0000-4000-8000-0000000000f1')::text not like '%SECRET%', 'my_brief shows none');
select throws_ok($$select public.get_task('cccccccc-0000-4000-8000-0000000000f1', 'dddddddd-0000-4000-8000-0000000000f3')$$, 'P0001', 'task_not_found', 'a grandchild of a private task cannot be read');
select throws_ok($$select public.claim_task('cccccccc-0000-4000-8000-0000000000f1', 'dddddddd-0000-4000-8000-0000000000f3')$$, 'P0001', 'task_not_found', 'nor claimed');
select throws_ok($$select public.release_task('cccccccc-0000-4000-8000-0000000000f1', 'dddddddd-0000-4000-8000-0000000000f2')$$, 'P0001', 'not_claim_holder', 'nor released or changed (the same answer as for a task that does not exist)');
select ok(public.my_brief('cccccccc-0000-4000-8000-0000000000f6')::text not like '%SECRET%', 'the chief of staff brief shows none either');
select ok(public.chief_review_queue(50)::text not like '%SECRET%', 'the review queue shows none');
select ok(public.waiting_work(50)::text not like '%SECRET%', 'waiting work shows none');
select ok(public.quiet_projects(50)::text not like '%SECRET%', 'quiet projects show none');
select ok(public.list_projects('cccccccc-0000-4000-8000-0000000000f1')::text not like '%SECRET%', 'the project list shows none');
select ok(public.usage_overview('cccccccc-0000-4000-8000-0000000000f6', '24h')::text not like '%SECRET%' and public.usage_overview('cccccccc-0000-4000-8000-0000000000f6', '24h')::text not like '%Open public%', 'usage totals hold numbers and bot names, never task titles');
-- 2. who may call what
create function pg_temp.refused_not_owner(q text) returns boolean language plpgsql as $f$ begin execute q; return false; exception when others then return sqlerrm = 'not_owner'; end $f$;
select ok(pg_temp.refused_not_owner($q$select public.owner_lift_block('00000000-0000-0000-0000-000000000000')$q$) and pg_temp.refused_not_owner($q$select public.owner_set_usage_limits('{"usage_brake_on":0}')$q$)
  and pg_temp.refused_not_owner($q$select public.owner_usage_answer('00000000-0000-0000-0000-000000000000', 'leave')$q$), 'without the owner signed in, lifting a block, changing limits or answering as the owner is refused (not_owner)');
select ok(not has_function_privilege('authenticated', 'public.usage_record(uuid, text, text, boolean, integer, integer, integer, integer, integer, integer, integer, integer, text, uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.usage_gate(uuid, uuid)', 'execute') and not has_function_privilege('authenticated', 'public.usage_tick()', 'execute'), 'a signed-in person cannot write usage numbers');
-- 3. splitting calls over sub-bots does not dodge the limit: four sub-bots, each below its own warning, together over the connection's
do $$ begin for i in 1..135 loop
  perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000f3', p_tool => 'list_tasks', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'a' || i);
  perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000f4', p_tool => 'list_tasks', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'b' || i);
  perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000f5', p_tool => 'list_tasks', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'c' || i);
  perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000f8', p_tool => 'list_tasks', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'd' || i);
end loop; end $$;
select is((select code from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000f2' and ended_at is null), 'busy_family', '540 calls spread over four sub-bots still warn about the connection');
do $$ begin for i in 136..305 loop
  perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000f3', p_tool => 'list_tasks', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'a' || i);
  perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000f4', p_tool => 'list_tasks', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'b' || i);
  perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000f5', p_tool => 'list_tasks', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'c' || i);
  perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000f8', p_tool => 'list_tasks', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'd' || i);
end loop; end $$;
select is((select level from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000f2' and ended_at is null), 'block', 'and the connection is stopped once the whole is over its limit');
select is((public.usage_gate('cccccccc-0000-4000-8000-0000000000f2', 'cccccccc-0000-4000-8000-0000000000f5'))->>'scope', 'connection', 'each of its sub-bots is stopped');
-- 4. a runaway cannot get the chief, an unrelated bot or another connection's bot stopped
select is(public.usage_gate('cccccccc-0000-4000-8000-0000000000f6', 'cccccccc-0000-4000-8000-0000000000f6'), null, 'the chief of staff is not stopped by another connection');
select is(public.usage_gate('cccccccc-0000-4000-8000-0000000000f1', 'cccccccc-0000-4000-8000-0000000000f1'), null, 'neither is an unrelated worker');
-- 5. the chief cannot lift, answer for itself or its own sub-bots, or pause itself
select public.usage_owner_answer('cccccccc-0000-4000-8000-0000000000f6', (select id from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000f2' and ended_at is null), 'leave');
select ok(public.usage_gate('cccccccc-0000-4000-8000-0000000000f2', 'cccccccc-0000-4000-8000-0000000000f3') is not null, 'telling the chief to leave a stopped bot does not lift the stop');

do $$ begin for i in 1..800 loop perform public.usage_record(p_bot => 'cccccccc-0000-4000-8000-0000000000f6', p_tool => 'list_tasks', p_mode => 'read', p_refused => false, p_in => 1, p_out => 1, p_sig => 'ch' || i); end loop; end $$;
select is((public.usage_gate('cccccccc-0000-4000-8000-0000000000f6', 'cccccccc-0000-4000-8000-0000000000f6'))->>'scope', 'bot', 'a chief over its high limit is stopped, with no other bot needed');
select throws_ok($$insert into public.bots (name, platform, role, parent_bot) values ('at-chief-kid', 'grok', 'worker', 'cccccccc-0000-4000-8000-0000000000f6')$$, 'P0001', 'invalid_connection', 'the chief cannot gain sub-bots to spread its calls');
select throws_ok($$select public.usage_owner_answer('cccccccc-0000-4000-8000-0000000000f6', (select id from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000f6' and ended_at is null), 'leave')$$, 'P0001', 'cannot_answer_for_itself', 'the chief cannot answer for itself');
-- 6. the 5-minute job is safe to repeat, and to run twice
update public.bot_usage_hourly set hour = hour - interval '10 days' where bot_id = 'cccccccc-0000-4000-8000-0000000000f3';
select public.usage_tick();
select public.usage_tick();
select is((select calls from public.bot_usage_daily where bot_id = 'cccccccc-0000-4000-8000-0000000000f3'), 305, 'running the job twice does not count old hours twice');
select is((select count(*) from public.bot_usage_episodes where bot_id = 'cccccccc-0000-4000-8000-0000000000f2' and ended_at is null)::int, 1, 'and does not end or double an episode that is still active');
select * from finish();
rollback;
