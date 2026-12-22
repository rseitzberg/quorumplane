-- Memory notes: three scopes, version check kept, nothing crosses projects, system notes only by Robert's approval.
begin;
select plan(32);
insert into public.projects (id, name) values
  ('dddddddd-0000-4000-8000-0000000000a1', 'mem-A'), ('dddddddd-0000-4000-8000-0000000000a2', 'mem-B'),
  ('dddddddd-0000-4000-8000-0000000000a3', 'mem-private');
update public.projects set private = true where id = 'dddddddd-0000-4000-8000-0000000000a3';
insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-0000000000a4', 'Personal - Recovery stuff');
insert into public.bots (id, name, platform, role, lane_projects, paused) values
  ('cccccccc-0000-4000-8000-0000000000a1', 'mem-a1', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000a1'::uuid, 'dddddddd-0000-4000-8000-0000000000a3'::uuid, 'dddddddd-0000-4000-8000-0000000000a4'::uuid], false),
  ('cccccccc-0000-4000-8000-0000000000a2', 'mem-a2', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000a1'::uuid], false),
  ('cccccccc-0000-4000-8000-0000000000a3', 'mem-b1', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000a2'::uuid], false),
  ('cccccccc-0000-4000-8000-0000000000a4', 'mem-chief', 'test', 'chief_of_staff', '{}', false);
update public.bots set paused = true where role = 'chief_of_staff' and name <> 'mem-chief';

-- bot scope: private to the bot
select is(public.write_memory('cccccccc-0000-4000-8000-0000000000a1', 'scratch', 'a1 thought', 0)->>'scope', 'bot', 'the default scope is the narrowest: the bot''s own');
select is(public.read_memory('cccccccc-0000-4000-8000-0000000000a1', 'scratch')->>'content', 'a1 thought', 'the author reads it back');
select is(public.read_memory('cccccccc-0000-4000-8000-0000000000a2', 'scratch')->>'content', '', 'another bot in the same project does not see it');
select is(public.read_memory('cccccccc-0000-4000-8000-0000000000a4', 'scratch')->>'version', '0', 'the chief of staff does not see another bot''s scratchpad either');
select throws_ok($$select public.write_memory('cccccccc-0000-4000-8000-0000000000a1', 'scratch', 'x', 0)$$, 'P0001', 'stale_version', 'the version check still applies to bot notes');
select is(public.write_memory('cccccccc-0000-4000-8000-0000000000a2', 'scratch', 'a2 own', 0)->>'version', '1', 'two bots can use the same key without touching each other');

-- project scope
select is(public.write_memory('cccccccc-0000-4000-8000-0000000000a1', 'pitfalls', 'use the side door', 0, 'project', 'dddddddd-0000-4000-8000-0000000000a1')->>'status', 'proposed', 'a project bot''s write is a proposal');
select is(public.read_memory('cccccccc-0000-4000-8000-0000000000a2', 'pitfalls', 'project', 'dddddddd-0000-4000-8000-0000000000a1')->>'version', '0', 'and nothing is readable until the chief accepts');
select is(jsonb_array_length(public.list_memory_proposals('cccccccc-0000-4000-8000-0000000000a4')), 1, 'the chief sees the pending proposal');
select is(public.decide_memory_proposal('cccccccc-0000-4000-8000-0000000000a4', (select id from public.memory_proposals limit 1), true)->>'status', 'accepted', 'the chief accepts it');
select is(public.read_memory('cccccccc-0000-4000-8000-0000000000a2', 'pitfalls', 'project', 'dddddddd-0000-4000-8000-0000000000a1')->>'content', 'use the side door', 'now the project''s bots read it');
select is(public.read_memory('cccccccc-0000-4000-8000-0000000000a2', 'pitfalls', 'project', 'dddddddd-0000-4000-8000-0000000000a1')->>'trust', 'accepted_by_chief_of_staff', 'and it says who vouched for it');
select throws_ok($$select public.read_memory('cccccccc-0000-4000-8000-0000000000a3', 'pitfalls', 'project', 'dddddddd-0000-4000-8000-0000000000a1')$$, 'P0001', 'out_of_lane', 'a bot in another project cannot read it');
select throws_ok($$select public.write_memory('cccccccc-0000-4000-8000-0000000000a3', 'pitfalls', 'overwrite', 1, 'project', 'dddddddd-0000-4000-8000-0000000000a1')$$, 'P0001', 'out_of_lane', 'or propose a change to it');
select throws_ok($$select public.list_memory('cccccccc-0000-4000-8000-0000000000a3', 'project', 'dddddddd-0000-4000-8000-0000000000a1')$$, 'P0001', 'out_of_lane', 'or list it');
select is(public.write_memory('cccccccc-0000-4000-8000-0000000000a4', 'pitfalls', 'chief edit', 1, 'project', 'dddddddd-0000-4000-8000-0000000000a1')->>'version', '2', 'the chief writes project notes directly, with the version check');
-- stale proposal
select public.write_memory('cccccccc-0000-4000-8000-0000000000a2', 'pitfalls', 'late edit', 1, 'project', 'dddddddd-0000-4000-8000-0000000000a1');
select is(public.decide_memory_proposal('cccccccc-0000-4000-8000-0000000000a4', (select id from public.memory_proposals where status = 'pending'), true)->>'status', 'stale', 'a proposal based on an old version is marked stale, not applied');
select is(public.read_memory('cccccccc-0000-4000-8000-0000000000a2', 'pitfalls', 'project', 'dddddddd-0000-4000-8000-0000000000a1')->>'content', 'chief edit', 'and the note is unchanged');
select throws_ok($$select public.decide_memory_proposal('cccccccc-0000-4000-8000-0000000000a2', gen_random_uuid(), true)$$, 'P0001', 'not_chief_of_staff', 'a worker cannot accept proposals');

-- private projects and recovery stay closed
update public.projects set private = true where id = 'dddddddd-0000-4000-8000-0000000000a1';
select throws_ok($$select public.read_memory('cccccccc-0000-4000-8000-0000000000a2', 'pitfalls', 'project', 'dddddddd-0000-4000-8000-0000000000a1')$$, 'P0001', 'out_of_lane', 'marking the project private closes its notes to every bot');
select throws_ok($$select public.read_memory('cccccccc-0000-4000-8000-0000000000a4', 'pitfalls', 'project', 'dddddddd-0000-4000-8000-0000000000a1')$$, 'P0001', 'out_of_lane', 'the chief of staff too');
update public.projects set private = false where id = 'dddddddd-0000-4000-8000-0000000000a1';
select throws_ok($$select public.write_memory('cccccccc-0000-4000-8000-0000000000a4', 'k', 'x', 0, 'project', 'dddddddd-0000-4000-8000-0000000000a4')$$, 'P0001', 'out_of_lane', 'a recovery project has no notes for bots');
select throws_ok($$select public.write_memory('cccccccc-0000-4000-8000-0000000000a1', 'my recovery codes', 'x', 0)$$, 'P0001', 'memory_key_refused', 'no note may be about recovery');

-- system scope: only through Robert
select throws_ok($$select public.write_memory('cccccccc-0000-4000-8000-0000000000a1', 'naming', 'x', 0, 'system')$$, 'P0001', 'system_memory_needs_proposal', 'no bot writes system notes directly');
select throws_ok($$select public.write_memory('cccccccc-0000-4000-8000-0000000000a4', 'naming', 'x', 0, 'system')$$, 'P0001', 'system_memory_needs_proposal', 'not even the chief of staff');
select is(public.propose_system_memory('cccccccc-0000-4000-8000-0000000000a1', 'naming', 'Name projects Area - Project', 0)->>'status', 'pending', 'a bot proposes a system note');
select is(public.read_memory('cccccccc-0000-4000-8000-0000000000a3', 'naming', 'system')->>'version', '0', 'it does not exist until Robert approves');
select is((select count(*)::int from public.memory_notes where scope = 'system'), 0, 'and nothing was written');
select throws_ok($$select public.write_memory('cccccccc-0000-4000-8000-0000000000a1', 'k', 'x', 0, 'planet')$$, 'P0001', 'memory_scope_invalid', 'an unknown scope is refused');

-- Robert approves the system note
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-0000000000a1');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
select is(public.owner_decide_proposal((select id from public.proposals where kind = 'memory'), true)->>'status', 'approved', 'Robert approves the system note');
reset role;
select is(public.read_memory('cccccccc-0000-4000-8000-0000000000a3', 'naming', 'system')->>'content', 'Name projects Area - Project', 'now every bot reads it');
select is(public.read_memory('cccccccc-0000-4000-8000-0000000000a3', 'naming', 'system')->>'trust', 'approved_by_owner', 'marked as approved by the owner');
select * from finish();
rollback;
