-- Waiting on, ready work a woken bot ignored: the clock starts at the first wake after assignment; a busy bot is left alone; one reminder per bot.
begin;
select plan(11);
update public.tasks set status = 'done' where status in ('blocked', 'waiting', 'next', 'doing') or needs_human;
insert into public.projects (id, name) values ('11111111-0000-4000-8000-000000000177', 'Test - Next rule');
insert into public.bots (id, name, platform, role, oauth_client_id, lane_projects)
  select ('cccccccc-0000-4000-8000-0000000001' || n)::uuid, 'nr-' || w, 'claude', 'worker', 'nr-' || w, '{11111111-0000-4000-8000-000000000177}'
    from (values ('70', 'early'), ('71', 'busy'), ('72', 'recent'), ('73', 'old')) v(n, w);
insert into public.bot_wake (bot_id, secret_id) select id, gen_random_uuid() from public.bots where name like 'nr-%';
insert into public.tasks (id, project_id, title, status, level, assigned_to, priority, claimed_by, created_at) values
  ('aaaaaaaa-0000-4000-8000-000000000170', '11111111-0000-4000-8000-000000000177', 'Early wake task', 'next', 'project', 'nr-early', 0, null, now() - interval '3 hours'),
  ('aaaaaaaa-0000-4000-8000-000000000171', '11111111-0000-4000-8000-000000000177', 'Busy ready', 'next', 'project', 'nr-busy', 0, null, now() - interval '3 hours'),
  ('aaaaaaaa-0000-4000-8000-000000000173', '11111111-0000-4000-8000-000000000177', 'Busy holds this', 'doing', 'project', null, 0, 'nr-busy', now() - interval '3 hours'),
  ('aaaaaaaa-0000-4000-8000-000000000172', '11111111-0000-4000-8000-000000000177', 'Recent ready', 'next', 'project', 'nr-recent', 0, null, now() - interval '3 hours'),
  ('aaaaaaaa-0000-4000-8000-000000000174', '11111111-0000-4000-8000-000000000177', 'Old low ready', 'next', 'project', 'nr-old', 0, null, now() - interval '3 hours'),
  ('aaaaaaaa-0000-4000-8000-000000000175', '11111111-0000-4000-8000-000000000177', 'Old high ready', 'next', 'project', 'nr-old', 2, null, now() - interval '3 hours');
-- every task was assigned 60 minutes ago
insert into public.events (actor, kind, task_id, payload, at) select 'grok', 'task_updated', id, '{}', now() - interval '60 minutes' from public.tasks where title ~ 'ready|Early';
-- wakes: nr-early only before its assignment; the others 45 minutes ago
insert into public.wake_log (bot_id, at, waiting, http_status, ok) select id, now() - interval '70 minutes', 1, 200, true from public.bots where name = 'nr-early';
insert into public.wake_log (bot_id, at, waiting, http_status, ok) select id, now() - interval '45 minutes', 1, 200, true from public.bots where name in ('nr-busy', 'nr-recent', 'nr-old');
-- nr-recent logged work 5 minutes ago on another task; nr-old only 25 minutes ago
insert into public.events (actor, kind, payload, at) values ('nr-recent', 'note', '{"text":"busy"}', now() - interval '5 minutes'), ('nr-old', 'note', '{"text":"earlier"}', now() - interval '25 minutes');

select is((select count(*)::int from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000170'), 0, 'a wake before the assignment does not start the clock');
select is((select count(*)::int from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000171'), 0, 'a bot still holding a task in progress is not reminded');
select is((select count(*)::int from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000172'), 0, 'a bot that logged work in the last 20 minutes is still working');
select is((select count(*)::int from public._waiting_rows() where kind = 'none' and actor = 'nr-old'), 2, 'a bot idle for 20 minutes with two untouched ready tasks: both have no reason');
select is((public.waiting_check())->>'asked', '1', 'one reminder for that bot, not two');
select is((select task_id from public.events where actor = 'quorumplane' and kind = 'note' and task_id in ('aaaaaaaa-0000-4000-8000-000000000174', 'aaaaaaaa-0000-4000-8000-000000000175') limit 1), 'aaaaaaaa-0000-4000-8000-000000000175'::uuid, 'it goes on the higher-priority task');
select ok((select payload->>'text' from public.events where actor = 'quorumplane' and kind = 'note' and task_id = 'aaaaaaaa-0000-4000-8000-000000000175') like '%Old low ready%', 'and names the other one');
select is((public.waiting_check())->>'asked', '0', 'a second check asks nobody');
update public.tasks set waiting_asked_at = now() - interval '31 minutes' where id in ('aaaaaaaa-0000-4000-8000-000000000174', 'aaaaaaaa-0000-4000-8000-000000000175');
select is((public.waiting_check())->>'to_chief', '2', 'still silent 31 minutes after the reminder: both go to the chief, once');
select is((public.waiting_check())->>'to_chief', '0', 'only once');
insert into public.events (actor, kind, task_id, payload) values ('nr-old', 'note', 'aaaaaaaa-0000-4000-8000-000000000174', '{"text":"Waiting on: a person. Next: ask them"}');
select is((select kind from public._waiting_rows() where task_id = 'aaaaaaaa-0000-4000-8000-000000000174'), null::text, 'once the bot writes on that task it is no longer silent');
select * from finish();
rollback;
