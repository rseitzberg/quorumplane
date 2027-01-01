-- A project added as private takes one join: its new bot gets access, a required key and nobody else can repeat it.
begin;
select plan(9);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000107');
insert into public.bots (id, name, platform, role, lane_projects, token_hash) values
  ('cccccccc-0000-4000-8000-000000000171', 'pfs-conn', 'claude', 'worker', '{}', 'h-pfs-1'),
  ('cccccccc-0000-4000-8000-000000000172', 'pfs-conn2', 'claude', 'worker', '{}', 'h-pfs-2');
set local role authenticated;
set local request.jwt.claims to '{"sub":"aaaaaaaa-0000-4000-8000-000000000107","role":"authenticated"}';
create temp table made as select public.owner_add_project('PFS Secret', true) as p;
reset role;
select ok((select (p->>'connect_private')::boolean from made), 'a new private project can be connected');
select public.request_to_join('cccccccc-0000-4000-8000-000000000171', 'PFS Secret', 'why', 'the brief');
select public.request_to_join('cccccccc-0000-4000-8000-000000000172', 'PFS Secret', 'me too', null);
create temp table ids as select connection_id as c, id from public.join_requests where norm_name = 'pfs secret';
grant select on ids to authenticated;
set local role authenticated;
create temp table ok1 as select public.owner_decide_join((select id from ids where c = 'cccccccc-0000-4000-8000-000000000171'), 'approve') as r;
select throws_ok($$select public.owner_decide_join((select id from ids where c = 'cccccccc-0000-4000-8000-000000000172'), 'approve')$$, 'P0001', 'matches_private_project', 'only one join gets in');
reset role;
select ok((select r->>'key' like 'qpk-%' from ok1), 'approving hands the owner the key');
select ok((select b.key_required and b.key_hash is not null from public.bots b where b.parent_bot = 'cccccccc-0000-4000-8000-000000000171'), 'the bot must use its key');
select is((select count(*)::int from public.project_access a join public.projects p on p.id = a.project_id where p.name = 'PFS Secret'), 1, 'one bot is on the list');
select is((select awaits_first_bot from public.projects where name = 'PFS Secret'), false, 'the door closes');
insert into public.proposals (bot, title, body) values ((select b.name from public.bots b where b.parent_bot = 'cccccccc-0000-4000-8000-000000000171'), 'PFS proposal', 'x');
select ok(public._proposal_private((select bot from public.proposals where title = 'PFS proposal'), null), 'its proposals are private');
select ok(not public._proposal_private('pfs-conn2', null), 'others are not');
-- an older private project is never opened by a join
insert into public.projects (name, private) values ('PFS Old', true);
select public.request_to_join('cccccccc-0000-4000-8000-000000000171', 'PFS Old', 'x', null);
insert into ids select connection_id, id from public.join_requests where norm_name = 'pfs old';
set local role authenticated;
select throws_ok($$select public.owner_decide_join((select id from public.join_requests where norm_name = 'pfs old'), 'approve')$$, 'P0001', 'matches_private_project', 'an older private project stays closed');
reset role;
select * from finish();
rollback;
