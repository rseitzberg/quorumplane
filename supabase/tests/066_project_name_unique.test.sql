-- A project name can be used once (any case, extra spaces ignored) so a join request cannot be ambiguous (made-up data).
begin;
select plan(4);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.owner_add_project('pn One - Garden')$$, 'a new name is added');
select throws_ok($$select public.owner_add_project('pn One - Garden')$$, 'project_exists', 'the same name again is refused');
select throws_ok($$select public.owner_add_project('  PN one  -  GARDEN ')$$, 'project_exists', 'another case and spacing too');
select lives_ok($$select public.owner_add_project('pn One - Garden 2', true, 'a goal')$$, 'a different name is fine');
select * from finish();
rollback;
