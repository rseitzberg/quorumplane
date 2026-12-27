-- The chief key: a locked chief connection works only with its key; the hash is never readable; only the owner makes keys.
begin;
select plan(13);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-0000000000f1');
update public.bots set paused = true where role = 'chief_of_staff';
insert into public.bots (id, name, platform, role, lane_projects, token_hash) values
  ('cccccccc-0000-4000-8000-0000000000f1', 'ck-chief', 'grok', 'chief_of_staff', '{}', 'h-ck-chief'),
  ('cccccccc-0000-4000-8000-0000000000f2', 'ck-worker', 'grok', 'worker', '{}', 'h-ck-worker');
select is(public.chief_key_ok('cccccccc-0000-4000-8000-0000000000f1', null), true, 'no key needed while the lock is off');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
create temp table k as select public.owner_chief_key_make('cccccccc-0000-4000-8000-0000000000f1') as key;
grant all on k to public;
select matches((select key from k), '^qpc-[0-9a-f]{32}$', 'the owner gets a key of the expected shape');
select throws_ok($$select public.owner_chief_key_make('cccccccc-0000-4000-8000-0000000000f2')$$, 'P0001', 'not_the_chief', 'only the chief can be locked');
select throws_ok($$select chief_key_hash from public.bots$$, '42501', null, 'the hash is not readable by a signed-in user');
select throws_ok($$select chief_key_salt from public.bots$$, '42501', null, 'the salt is not readable by a signed-in user');
select ok((select chief_key_required from public.bots where id = 'cccccccc-0000-4000-8000-0000000000f1'), 'the lock shows as on');
reset role;
select is(public.chief_key_ok('cccccccc-0000-4000-8000-0000000000f1', (select key from k)), true, 'the right key passes');
select is(public.chief_key_ok('cccccccc-0000-4000-8000-0000000000f1', upper((select key from k))), true, 'upper case and typed dashes do not matter');
select is(public.chief_key_ok('cccccccc-0000-4000-8000-0000000000f1', 'qpc-wrongwrongwrongwrongwrong'), false, 'a wrong key fails');
select is(public.chief_key_ok('cccccccc-0000-4000-8000-0000000000f1', null), false, 'no key fails');
select is(public.chief_key_ok('cccccccc-0000-4000-8000-0000000000f2', null), true, 'another bot is not affected');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-0000000000f2","role":"authenticated"}', true);
select throws_ok($$select public.owner_chief_key_make('cccccccc-0000-4000-8000-0000000000f1')$$, 'P0001', 'owner_only', 'only the owner makes a key');
reset role;
select is((select count(*)::int from public.security_events where kind = 'chief_key_made'), 1, 'making a key leaves one security event');
select * from finish();
rollback;
