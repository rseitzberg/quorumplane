-- Database test (pgTAP): only the owner can register a phone, and endpoints stay private.
begin;
select plan(4);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_save_push('https://push.example.test/abc')$$, 'P0001', 'not_owner', 'a non-owner cannot register a phone');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.owner_save_push('https://push.example.test/abc')$$, 'the owner registers a phone');
select throws_ok('select * from public.push_endpoints', '42501', null, 'endpoints cannot be read through the API');
reset role;
select is(public.push_list(), array['https://push.example.test/abc'], 'the rules server can list endpoints');

select * from finish();
rollback;
