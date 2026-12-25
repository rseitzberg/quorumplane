-- A long project note can be saved; the owner reads a project note in full; others and recovery notes are refused (made-up data).
begin;
select plan(7);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-0000000000e1', 'Doc test');
select lives_ok($$insert into public.memory_notes (scope, project_id, key, content, updated_by) values ('project', 'dddddddd-0000-4000-8000-0000000000e1', 'project-plan', repeat('x', 20000), 'doc-bot')$$, 'a 20000-character note is saved');
select throws_ok($$insert into public.memory_notes (scope, project_id, key, content, updated_by) values ('project', 'dddddddd-0000-4000-8000-0000000000e1', 'too-long', repeat('x', 20001), 'doc-bot')$$, '23514', null, 'one character more is refused');
insert into public.memory_notes (scope, project_id, key, content, updated_by) values ('project', 'dddddddd-0000-4000-8000-0000000000e1', 'recover-codes', 'never shown', 'doc-bot');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select public.owner_read_note('dddddddd-0000-4000-8000-0000000000e1', 'project-plan')$$, 'P0001', 'not_owner', 'a non-owner is refused');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(length(public.owner_read_note('dddddddd-0000-4000-8000-0000000000e1', 'project-plan')->>'content'), 20000, 'the owner reads the whole note');
select throws_ok($$select public.owner_read_note('dddddddd-0000-4000-8000-0000000000e1', 'recover-codes')$$, 'P0001', 'note_not_found', 'a recovery note is never returned');
select throws_ok($$select public.owner_read_note('dddddddd-0000-4000-8000-0000000000e1', 'nope')$$, 'P0001', 'note_not_found', 'an unknown note is refused');
reset role;
select throws_ok($$set local role anon; select public.owner_read_note('dddddddd-0000-4000-8000-0000000000e1', 'project-plan')$$, '42501', null, 'logged-out calls are refused');
select * from finish();
rollback;
