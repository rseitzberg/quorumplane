-- Database test (pgTAP): only an owner who is signed in can read the board, bots and events.
begin;
select plan(7);

insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');

-- a signed-in user who is not an owner sees nothing
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is((select count(*) from public.tasks), 0::bigint, 'a non-owner sees no tasks');
select is((select count(*) from public.events), 0::bigint, 'a non-owner sees no events');
select is((select count(*) from public.bots), 0::bigint, 'a non-owner sees no bots');

-- the owner sees them
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select cmp_ok((select count(*) from public.tasks), '>', 0::bigint, 'the owner sees tasks');
select cmp_ok((select count(*) from public.projects), '>', 0::bigint, 'the owner sees projects');

-- token hashes are never readable, and nothing can be written
select throws_ok('select token_hash from public.bots', '42501', null, 'token hashes are not readable');
select throws_ok($$update public.tasks set title = 'x'$$, '42501', null, 'the owner cannot write through the screen');

select * from finish();
rollback;
