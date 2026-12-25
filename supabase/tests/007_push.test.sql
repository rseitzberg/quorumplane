-- Database test (pgTAP): only the owner can register a phone, and endpoints stay private.
begin;
select plan(8);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_save_push('https://web.push.apple.com/abc')$$, 'P0001', 'not_owner', 'a non-owner cannot register a phone');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.owner_save_push('https://web.push.apple.com/abc')$$, 'the owner registers a phone');
select throws_ok($$select public.owner_save_push('http://web.push.apple.com/abc')$$, 'P0001', 'push_address_not_allowed', 'plain http is refused');
select throws_ok($$select public.owner_save_push('https://169.254.169.254/latest')$$, 'P0001', 'push_address_not_allowed', 'an internal address is refused');
select throws_ok($$select public.owner_save_push('https://web.push.apple.com.evil.example/abc')$$, 'P0001', 'push_address_not_allowed', 'a look-alike host is refused');
select throws_ok($$select public.owner_save_push('https://user@web.push.apple.com/abc')$$, 'P0001', 'push_address_not_allowed', 'an address with a login part is refused');
select throws_ok('select * from public.push_endpoints', '42501', null, 'endpoints cannot be read through the API');
reset role;
select is(public.push_list(), array['https://web.push.apple.com/abc'], 'the rules server can list endpoints');

select * from finish();
rollback;
