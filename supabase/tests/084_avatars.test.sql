-- Pictures: the owner chooses one or clears it; nobody else can; a malformed name is refused. A bot can only ask (propose_picture):
-- the picture changes when the owner approves, not before, and never when the owner declines. (made-up data)
begin;
select plan(17);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.bots (id, name, platform, role, token_hash) values ('cccccccc-0000-4000-8000-0000000000f1', 'av-quill', 'claude', 'worker', 'av1');
insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-0000000000f1', 'Av - Project');
-- a bot asks: nothing changes yet
select is((public.propose_picture('cccccccc-0000-4000-8000-0000000000f1', 'fox', 'I like foxes')->>'status'), 'pending', 'a bot can ask for a picture');
select is((select avatar from public.bots where id = 'cccccccc-0000-4000-8000-0000000000f1'), null, 'its picture has not changed');
select throws_ok($$select public.propose_picture('cccccccc-0000-4000-8000-0000000000f1', 'Bad Key!')$$, 'P0001', 'unknown_avatar', 'a malformed key is refused');
select is((select kind from public.proposals where bot = 'av-quill'), 'picture', 'the request is an ordinary proposal for the owner');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.owner_decide_proposal((select id from public.proposals where bot = 'av-quill'), true);
select is((select avatar from public.bots where id = 'cccccccc-0000-4000-8000-0000000000f1'), 'fox', 'approving it sets the picture');
select is((select count(*)::int from public.events where kind = 'picture_changed'), 1, 'and logs it');
select is((public.owner_set_avatar('bot', 'cccccccc-0000-4000-8000-0000000000f1', 'cat')->>'avatar'), 'cat', 'the owner can also choose directly');
select is((public.owner_set_avatar('project', 'dddddddd-0000-4000-8000-0000000000f1', 'moon')->>'avatar'), 'moon', 'and for a project');
select is((public.owner_set_avatar('bot', 'cccccccc-0000-4000-8000-0000000000f1', '')->>'avatar'), null, 'an empty choice goes back to automatic');
select throws_ok($$select public.owner_set_avatar('bot', 'cccccccc-0000-4000-8000-0000000000f1', 'Bad Key!')$$, 'P0001', 'unknown_avatar', 'a malformed picture name is refused');
select is((public.owner_set_project_color('dddddddd-0000-4000-8000-0000000000f1', '#0F766E')->>'color'), '#0f766e', 'the owner picks a colour for a project');
reset role;
update public.projects set name = 'Av - Renamed' where id = 'dddddddd-0000-4000-8000-0000000000f1';
set local role authenticated;
select is((select color from public.projects where id = 'dddddddd-0000-4000-8000-0000000000f1'), '#0f766e', 'a rename keeps the colour');
select is((select avatar from public.projects where id = 'dddddddd-0000-4000-8000-0000000000f1'), 'moon', 'and the icon');
select throws_ok($$select public.owner_set_project_color('dddddddd-0000-4000-8000-0000000000f1', 'teal')$$, 'P0001', 'unknown_color', 'a colour that is not a hex value is refused');
select is((public.owner_set_project_color('dddddddd-0000-4000-8000-0000000000f1', '')->>'color'), null, 'an empty choice goes back to automatic');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_set_avatar('bot', 'cccccccc-0000-4000-8000-0000000000f1', 'sun')$$, 'P0001', 'not_owner', 'someone who is not the owner cannot');
select throws_ok($$select public.owner_decide_proposal(gen_random_uuid(), true)$$, 'P0001', 'not_owner', 'nor decide a request');
select * from finish();
rollback;
