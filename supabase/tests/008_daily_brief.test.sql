-- Daily brief: only a chief of staff files it, one per day, and only the owner reads it.
begin;
select plan(7);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.bots (id, name, platform, role) values
  ('00000000-0000-4000-8000-0000000000c1', 'cos-test', 'test', 'chief_of_staff'),
  ('00000000-0000-4000-8000-0000000000c2', 'worker-test', 'test', 'worker');

select throws_ok($$select public.submit_daily_brief('00000000-0000-4000-8000-0000000000c2', 'hi')$$, 'P0001', 'not_chief_of_staff', 'a worker cannot file a brief');
select throws_ok($$select public.brief_facts('00000000-0000-4000-8000-0000000000c2')$$, 'P0001', 'not_chief_of_staff', 'a worker cannot read the facts');
select ok((public.brief_facts('00000000-0000-4000-8000-0000000000c1')) ? 'pending_proposals', 'the chief of staff gets the facts');
select lives_ok($$select public.submit_daily_brief('00000000-0000-4000-8000-0000000000c1', 'First')$$, 'the chief of staff files a brief');
select lives_ok($$select public.submit_daily_brief('00000000-0000-4000-8000-0000000000c1', 'Second')$$, 'filing again the same day is allowed');
select is((select count(*)::int from public.daily_briefs), 1, 'still one brief for the day');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from public.daily_briefs), 0, 'a non-owner reads nothing');
reset role;

select * from finish();
rollback;
