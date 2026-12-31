-- Marking the daily brief as read: the owner or the chief of staff, nobody else; a new text is unread again.
begin;
select plan(13);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.bots (id, name, platform, role) values
  ('00000000-0000-4000-8000-0000000000c1', 'cos-test', 'test', 'chief_of_staff'),
  ('00000000-0000-4000-8000-0000000000c2', 'worker-test', 'test', 'worker');

select throws_ok($$select public.mark_brief_read('00000000-0000-4000-8000-0000000000c1')$$, 'P0001', 'brief_not_found', 'there is nothing to mark before a brief exists');
select public.submit_daily_brief('00000000-0000-4000-8000-0000000000c1', 'First');
select is((public.brief_facts('00000000-0000-4000-8000-0000000000c1'))->'latest_brief'->>'read', 'false', 'a new brief is unread');
select throws_ok($$select public.mark_brief_read('00000000-0000-4000-8000-0000000000c2')$$, 'P0001', 'not_chief_of_staff', 'a worker cannot mark it');
select is((public.mark_brief_read('00000000-0000-4000-8000-0000000000c1'))->>'read', 'true', 'the chief of staff marks the latest brief read');
select is((select read_by from public.daily_briefs), 'cos-test', 'and it says who did');
select public.submit_daily_brief('00000000-0000-4000-8000-0000000000c1', 'First');
select ok((select read_at is not null from public.daily_briefs), 'filing the same text again keeps it read');
select public.submit_daily_brief('00000000-0000-4000-8000-0000000000c1', 'Second');
select ok((select read_at is null and read_by is null from public.daily_briefs), 'a changed text is unread again');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_mark_brief_read((now() at time zone 'utc')::date)$$, 'P0001', 'not_owner', 'a signed-in stranger cannot mark it');
select throws_ok($$select public.mark_brief_read('00000000-0000-4000-8000-0000000000c1')$$, '42501', null, 'the bot function is closed to a signed-in user');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((public.owner_mark_brief_read((now() at time zone 'utc')::date))->>'read', 'true', 'the owner marks it read');
select is((select read_by from public.daily_briefs), 'owner', 'as the owner');
select is((public.owner_mark_brief_read((now() at time zone 'utc')::date, false))->>'read', 'false', 'and can make it unread again');
select throws_ok($$select public.owner_mark_brief_read('2000-01-01')$$, 'P0001', 'brief_not_found', 'a day without a brief is refused');
reset role;

select * from finish();
rollback;
