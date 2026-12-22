-- attention_counts: numbers only, and only where the deployment publishes its data.
begin;
select plan(3);
set local role anon;
select is(public.attention_counts(), null, 'a private deployment returns nothing');
reset role;
insert into public.deployment_settings (key, value) values ('environment', 'demo') on conflict (key) do nothing;
insert into public.deployment_settings (key, value) values ('public_read', 'true') on conflict (key) do update set value = 'true';
set local role anon;
select ok(public.attention_counts() ? 'pending_proposals', 'a public deployment returns counts');
select is((select count(*)::int from jsonb_object_keys(public.attention_counts())), 5, 'five counts, no text');
reset role;
select * from finish();
rollback;
