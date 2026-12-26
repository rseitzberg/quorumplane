-- Pictures: the owner chooses one from the built-in set or clears it; nobody else can; an unknown name is refused. (made-up data)
begin;
select plan(6);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.bots (id, name, platform, role, token_hash) values ('cccccccc-0000-4000-8000-0000000000f1', 'av-quill', 'claude', 'worker', 'av1');
insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-0000000000f1', 'Av - Project');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((public.owner_set_avatar('bot', 'cccccccc-0000-4000-8000-0000000000f1', 'leaf')->>'avatar'), 'leaf', 'the owner picks a picture for a bot');
select is((select avatar from public.bots where id = 'cccccccc-0000-4000-8000-0000000000f1'), 'leaf', 'it is stored');
select is((public.owner_set_avatar('project', 'dddddddd-0000-4000-8000-0000000000f1', 'moon')->>'avatar'), 'moon', 'and for a project');
select is((public.owner_set_avatar('bot', 'cccccccc-0000-4000-8000-0000000000f1', '')->>'avatar'), null, 'an empty choice goes back to automatic');
select throws_ok($$select public.owner_set_avatar('bot', 'cccccccc-0000-4000-8000-0000000000f1', 'skull')$$, 'P0001', 'unknown_avatar', 'a picture outside the set is refused');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_set_avatar('bot', 'cccccccc-0000-4000-8000-0000000000f1', 'sun')$$, 'P0001', 'not_owner', 'someone who is not the owner cannot');
select * from finish();
rollback;
