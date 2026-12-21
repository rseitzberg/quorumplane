-- Look settings follow the owner across devices; only the owner can read or write them.
begin;
select plan(8);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_get_prefs()$$, 'P0001', 'not_owner', 'a non-owner cannot read prefs');
select throws_ok($$select public.owner_set_prefs('{"mode":"dark"}')$$, 'P0001', 'not_owner', 'nor write them');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(public.owner_get_prefs(), '{}'::jsonb, 'nothing saved yet');
select lives_ok($$select public.owner_set_prefs('{"mode":"auto","scheme":"custom","custom":{"light":{"go":"#2456D6","no":"#A8442A"},"dark":{"go":"#8CAAF5","no":"#E5A58F"}}}')$$, 'the owner saves a custom scheme');
select is(public.owner_get_prefs()->>'scheme', 'custom', 'and reads it back');
select throws_ok($$select public.owner_set_prefs('{"scheme":"neon"}')$$, 'P0001', 'prefs_scheme', 'an unknown scheme is refused');
select throws_ok($$select public.owner_set_prefs('{"custom":{"light":{"go":"url(x)"}}}')$$, 'P0001', 'prefs_color', 'only plain hex colors are accepted');
select throws_ok($$select public.owner_set_prefs('{"note":"hello"}')$$, 'P0001', 'prefs_keys', 'no other keys are stored');
select * from finish();
rollback;
