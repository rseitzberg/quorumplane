-- Knowledge search: finds only what the bot may already read, says nothing about the rest, ranks approved first.
begin;
select plan(26);
insert into public.projects (id, name) values
  ('dddddddd-0000-4000-8000-0000000000b1', 'srch-A'), ('dddddddd-0000-4000-8000-0000000000b2', 'srch-B'),
  ('dddddddd-0000-4000-8000-0000000000b3', 'srch-private'), ('dddddddd-0000-4000-8000-0000000000b4', 'Personal - Recovery stuff');
update public.projects set private = true where id = 'dddddddd-0000-4000-8000-0000000000b3';
insert into public.bots (id, name, platform, role, lane_projects, paused) values
  ('cccccccc-0000-4000-8000-0000000000b1', 'srch-a1', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000b1'::uuid, 'dddddddd-0000-4000-8000-0000000000b3'::uuid], false),
  ('cccccccc-0000-4000-8000-0000000000b2', 'srch-b1', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000b2'::uuid], false),
  ('cccccccc-0000-4000-8000-0000000000b3', 'srch-chief', 'test', 'chief_of_staff', '{}', false),
  ('cccccccc-0000-4000-8000-0000000000b4', 'srch-paused', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000b1'::uuid], true);
update public.bots set paused = true where role = 'chief_of_staff' and name <> 'srch-chief';
insert into public.entries (project_id, kind, title, data, trust, bot) values
  ('dddddddd-0000-4000-8000-0000000000b1', 'job', 'Compressor short cycling', '{"symptom":"zebrafish compressor short cycling","fix":"cleaned condenser"}', 'unreviewed', 'x'),
  ('dddddddd-0000-4000-8000-0000000000b1', 'sop', 'Condenser cleaning steps', '{"steps":"zebrafish condenser rinse and check airflow"}', 'approved', 'x'),
  ('dddddddd-0000-4000-8000-0000000000b2', 'job', 'Other project secret', '{"note":"quokka thermostat wiring"}', 'approved', 'x'),
  ('dddddddd-0000-4000-8000-0000000000b3', 'job', 'Private job', '{"note":"axolotl pressure reading"}', 'approved', 'x'),
  ('dddddddd-0000-4000-8000-0000000000b4', 'job', 'Recovery entry', '{"note":"narwhal recovery phrase"}', 'approved', 'x');
update public.entries set tags = array['refrigeration'] where title = 'Condenser cleaning steps';
update public.entries set created_at = now() - interval '40 days', bot = 'old-bot' where title = 'Compressor short cycling';
insert into public.memory_notes (scope, project_id, key, content, updated_by) values
  ('project', 'dddddddd-0000-4000-8000-0000000000b1', 'a-note', 'zebrafish habits of the project', 'x'),
  ('project', 'dddddddd-0000-4000-8000-0000000000b2', 'b-note', 'quokka project note', 'x'),
  ('system', null, 'sys-note', 'zebrafish naming rule for everyone', 'x');
insert into public.memory_notes (scope, bot_id, key, content, updated_by) values
  ('bot', 'cccccccc-0000-4000-8000-0000000000b1', 'mine', 'zebrafish private scratch', 'srch-a1'),
  ('bot', 'cccccccc-0000-4000-8000-0000000000b2', 'theirs', 'zebrafish other scratch', 'srch-b1');

select is((select jsonb_array_length(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'zebrafish'))), 5, 'a bot finds two entries, the project note, the system note and its own scratch note');
select is((public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'zebrafish')->0->>'title'), 'Condenser cleaning steps', 'the approved entry ranks first');
select ok((public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'zebrafish')->0 ? 'snippet'), 'results carry a snippet');
select ok(not (public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'zebrafish')->0 ? 'data'), 'and not the full data');
select is(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'quokka'), '[]'::jsonb, 'another project''s entry and note are not found');
select is(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'quokka'), public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'platypusnotathing'), 'and look exactly like a search with no match');
select is(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'axolotl'), '[]'::jsonb, 'a private project''s entry is not found, even from a bot with it in its lane');
select is(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b3', 'narwhal'), '[]'::jsonb, 'nor a recovery entry, even for the chief of staff');
select is((select jsonb_array_length(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b2', 'zebrafish'))), 2, 'the other bot sees only the system note and nothing of project A');
select is(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'zebrafish', 'dddddddd-0000-4000-8000-0000000000b2'), '[]'::jsonb, 'asking for another project''s results gives nothing');
select is((select jsonb_array_length(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'zebrafish', null, 'sop'))), 1, 'the kind filter narrows to entries of that kind');
select is((select jsonb_array_length(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b3', 'quokka'))), 2, 'the chief of staff finds project B''s entry and note (it can read all but private and recovery)');
select throws_ok($$select public.search_knowledge('cccccccc-0000-4000-8000-0000000000b4', 'zebrafish')$$, 'P0001', 'bot_paused', 'a paused bot is refused');
select throws_ok($$select public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'a')$$, 'P0001', 'query_required', 'a too-short query is refused');
select ok((public.read_entry('cccccccc-0000-4000-8000-0000000000b1', (select id from public.entries where title = 'Condenser cleaning steps'))->'data') is not null, 'the full entry can be read when allowed');
select throws_ok(format($$select public.read_entry('cccccccc-0000-4000-8000-0000000000b1', %L)$$, (select id from public.entries where title = 'Other project secret')), 'P0001', 'entry_not_found', 'a hidden entry reads as not found');
select throws_ok($$select public.read_entry('cccccccc-0000-4000-8000-0000000000b1', 'eeeeeeee-0000-4000-8000-0000000000ff')$$, 'P0001', 'entry_not_found', 'exactly like one that does not exist');
select is(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'recovery phrase narwhal'), '[]'::jsonb, 'recovery content never appears');
select is((select jsonb_array_length(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'zebrafish', null, null, 10, null, 'approved'))), 1, 'filter by trust level');
select is((public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'zebrafish', null, null, 10, null, null, null, null, 'refrigeration')->0->>'title'), 'Condenser cleaning steps', 'filter by tag');
select is((select jsonb_array_length(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'zebrafish', null, null, 10, 'old-bot'))), 1, 'filter by the bot that filed it');
select is((select jsonb_array_length(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'zebrafish', null, null, 10, null, null, now() - interval '7 days'))), 4, 'since a date drops older entries and keeps notes');
select is((select jsonb_array_length(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'zebrafish', null, null, 10, null, null, null, now() - interval '7 days'))), 1, 'until a date keeps only the older entry');
select is(public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'quokka', null, null, 10, 'x', 'approved'), public.search_knowledge('cccccccc-0000-4000-8000-0000000000b1', 'platypusnotathing', null, null, 10, 'x', 'approved'), 'filters never open up another project''s entries');
select throws_ok($$select public.log_entry('cccccccc-0000-4000-8000-0000000000b1', 'dddddddd-0000-4000-8000-0000000000b1', 'job', 't', '{}', '{}', array['Bad Tag!'])$$, 'P0001', 'bad_tags', 'tags must be short lowercase labels');
select is((public.log_entry('cccccccc-0000-4000-8000-0000000000b1', 'dddddddd-0000-4000-8000-0000000000b1', 'job', 'tagged one', '{"a":"b"}', '{}', array['hvac','boiler'])->>'trust'), 'unreviewed', 'a bot can file an entry with tags');
select * from finish();
rollback;
