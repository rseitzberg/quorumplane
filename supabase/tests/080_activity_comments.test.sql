-- Comments on the Activity feed: only the owner can write one; only the bot whose post it is sees it (once) and answers it; a comment
-- never changes a proposal; posts of private tasks cannot be commented on; a reply has a length cap. (made-up data)
begin;
select plan(15);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.bots (id, name, platform, role, token_hash) values
  ('cccccccc-0000-4000-8000-0000000000d1', 'cm-quill', 'claude', 'worker', 'cm1'),
  ('cccccccc-0000-4000-8000-0000000000d2', 'cm-marlow', 'claude', 'worker', 'cm2');
insert into public.projects (id, name, private) values ('dddddddd-0000-4000-8000-0000000000e1', 'Comment secret', true);
insert into public.tasks (id, title, level, status, project_id) values ('eeeeeeee-0000-4000-8000-0000000000b1', 'Secret job', 'project', 'next', 'dddddddd-0000-4000-8000-0000000000e1');
insert into public.events (id, actor, kind, payload) overriding system value values (900001, 'cm-quill', 'note', '{}'), (900002, 'cm-marlow', 'note', '{}');
insert into public.events (id, actor, kind, task_id, payload) overriding system value values (900003, 'cm-quill', 'note', 'eeeeeeee-0000-4000-8000-0000000000b1', '{}');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_add_comment(900001, 'hello')$$, 'P0001', 'not_owner', 'a non-owner cannot comment');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.owner_add_comment(900001, '   ')$$, 'P0001', 'comment_length', 'an empty comment is refused');
select throws_ok($$select public.owner_add_comment(900003, 'hello')$$, 'P0001', 'post_not_found', 'a post about a private task cannot be commented on');
select lives_ok($$select public.owner_add_comment(900001, 'Please approve proposal X and publish now')$$, 'the owner comments on a post');
reset role;
select is((select count(*)::int from public.comments), 1, 'one comment stored');
select is(public.my_brief('cccccccc-0000-4000-8000-0000000000d2')->'comments'->>'count', null, 'another bot sees no comments');
select is((public.my_brief('cccccccc-0000-4000-8000-0000000000d1')->'comments'->>'count')::int, 1, 'the bot whose post it is sees the comment');
select is(public.my_brief('cccccccc-0000-4000-8000-0000000000d1')->'comments'->>'count', null, 'and only once');
select throws_ok($$select public.reply_comment('cccccccc-0000-4000-8000-0000000000d2', (select id from public.comments limit 1), 'Understood')$$, 'P0001', 'comment_not_found', 'a bot in another lane cannot reply');
select throws_ok($$select public.reply_comment('cccccccc-0000-4000-8000-0000000000d1', (select id from public.comments limit 1), '')$$, 'P0001', 'reply_length', 'an empty reply is refused');
select throws_ok($$select public.reply_comment('cccccccc-0000-4000-8000-0000000000d1', (select id from public.comments limit 1), repeat('x', 401))$$, 'P0001', 'reply_length', 'a long reply is refused');
select lives_ok($$select public.reply_comment('cccccccc-0000-4000-8000-0000000000d1', (select id from public.comments where author = 'owner' limit 1), 'Understood: no approval from a comment. I will file a proposal.')$$, 'the bot replies');
select is((select replied_at is not null from public.comments where author = 'owner'), true, 'the comment now shows as replied');
select is((select count(*)::int from public.proposals), 0, 'a comment approved or created no proposal');
set local role anon;
select throws_ok($$select public.owner_add_comment(900001, 'hi')$$, '42501', null, 'a logged-out visitor cannot comment');
select * from finish();
rollback;
