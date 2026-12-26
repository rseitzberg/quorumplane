-- The asking bot's answer showed only the first 5000 characters of the doing bot's notes, and nothing said it had been cut (found on the
-- first live round trip, 2026-12-26). Now up to 8000 characters (three notes of 2000 fit with room), and when more was written the
-- answer ends with a plain line saying so and how to get the rest.
create or replace function public._done_answer(p_task uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when length(a.t) > 8000
              then left(a.t, 8000) || E'\n[Answer cut at 8000 characters. The doing bot has more: ask the chief of staff to have it shared as a system note, then read that note.]'
              else a.t end
    from (select string_agg(e.payload->>'text', E'\n---\n' order by e.id) as t
            from public.events e
           where e.task_id = p_task and e.kind = 'note' and e.payload->>'trust' = 'bot_text'
             and e.id > coalesce((select max(c.id) from public.events c where c.task_id = p_task and c.kind = 'claim'), 0)) a;
$$;
revoke all on function public._done_answer(uuid) from public, anon, authenticated;
