-- A reply that needs the owner's answer goes on "Bots need you" as an ordinary question and counts against the same daily limit; a plain
-- reply does not; a refused question writes no reply. (made-up data)
begin;
select plan(8);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.bots (id, name, platform, role, token_hash) values ('cccccccc-0000-4000-8000-0000000000e5', 'na-quill', 'claude', 'worker', 'na1');
insert into public.events (id, actor, kind, payload) overriding system value values (920001, 'na-quill', 'note', '{}');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.owner_add_comment(920001, 'Which image?');
select public.owner_add_comment(920001, 'And the colour?');
reset role;
select is((select count(*)::int from public.tasks where needs_human), 0, 'no question on the list yet');
select is((public.reply_comment('cccccccc-0000-4000-8000-0000000000e5', (select id from public.comments where text = 'Which image?'), 'Understood: I will use the harbor photo.')->>'needs_answer'), 'false', 'a plain reply');
select is((select count(*)::int from public.tasks where needs_human), 0, 'a plain reply adds nothing to Bots need you');
select is((public.reply_comment('cccccccc-0000-4000-8000-0000000000e5', (select id from public.comments where text = 'And the colour?'), 'Blue or green?', true)->>'needs_answer'), 'true', 'a reply that needs an answer');
select is((select count(*)::int from public.tasks where needs_human and asked_by = 'na-quill' and owner_only), 1, 'it is a question on the owner''s list, for the owner alone');
select is((select count(*)::int from public.comments c where c.needs_task is not null), 1, 'the reply remembers its question');
-- the daily request limit (with the writes limit switched on): ten questions in 24 hours, then refused and nothing written
insert into public.deployment_settings (key, value) values ('writes_limit_on', '1') on conflict (key) do update set value = '1';
insert into public.events (actor, kind, payload) select 'na-quill', 'needs_human', '{}' from generate_series(1, 9);
select throws_ok($$select public.reply_comment('cccccccc-0000-4000-8000-0000000000e5', (select id from public.comments where text = 'Which image?'), 'Another question?', true)$$, 'P0001', 'needs_you_cap_reached', 'the same daily limit applies');
select is((select count(*)::int from public.comments where author = 'na-quill'), 2, 'a refused question writes no reply');
select * from finish();
rollback;
