-- A bot's mood: only the fixed list is kept, anything else is ignored, it is a plain log entry, and it comes at most once every ten seconds. (made-up data)
begin;
select plan(6);
insert into public.bots (id, name, platform, role, token_hash) values ('cccccccc-0000-4000-8000-0000000000f2', 'mood-quill', 'claude', 'worker', 'mo1'), ('cccccccc-0000-4000-8000-0000000000f3', 'mood-tern', 'claude', 'worker', 'mo2');
select is((public.note_mood('cccccccc-0000-4000-8000-0000000000f2', 'happy')->>'mood'), 'happy', 'a mood from the list is kept');
select is((select payload->>'mood' from public.events where actor = 'mood-quill' and kind = 'mood'), 'happy', 'as a log entry');
select is((public.note_mood('cccccccc-0000-4000-8000-0000000000f2', 'worried')->>'ignored'), 'true', 'a second one within ten seconds is ignored');
select is((public.note_mood('cccccccc-0000-4000-8000-0000000000f3', 'ecstatic')->>'ignored'), 'true', 'an unknown value is ignored, not an error');
select is((select count(*)::int from public.events where actor = 'mood-tern' and kind = 'mood'), 0, 'and writes nothing');
select is((public.note_mood('cccccccc-0000-4000-8000-0000000000f3', null)->>'ignored'), 'true', 'so is an empty one');
select * from finish();
rollback;
