-- Ping timing: bursts become one ping, and overdue review work is found.
begin;
select plan(6);
select ok(public.notify_claim('t', 300), 'the first claim wins');
select ok(not public.notify_claim('t', 300), 'a second claim inside the window is refused');
update public.notify_state set at = now() - interval '10 minutes' where key = 't';
select ok(public.notify_claim('t', 300), 'a claim after the window wins again');
insert into public.tasks (title, status, updated_at) values ('old review', 'review', now() - interval '2 days'), ('new review', 'review', now());
select is(public.review_overdue(), 1, 'only review work older than a day counts');
select lives_ok($$select public.notify_log('grok', true, 200, 1)$$, 'the outcome is logged');
select is(public.ping_context(null, (select id from public.projects limit 1)) ->> 'title', null, 'a project alone gives no task title');
select * from finish();
rollback;
