-- Pings to the chief of staff (Grok) were only sent for rule changes, join requests, proposals, sprints, blocked work and usage
-- warnings. Not for a question to the owner (flag_needs_human, ask_owner), a proposed shared note, or work handed in for review
-- (which waited for the daily check). The rules server now pings for those too. This function finds what arrived inside the
-- quiet window of an earlier ping (bursts become one ping), so nothing is lost: the five-minute tick sends one catch-up ping
-- for anything newer than the last ping of that kind. Counts only; nothing private or recovery-related is counted.
create or replace function public.ping_catchup(p_older_secs integer default 60) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'needs', (select count(*)::int from public.tasks t
               where t.needs_human and t.status <> 'done' and t.completed_at is null and not public._task_hidden(t)
                 and t.created_at > greatest(coalesce((select at from public.notify_state where key = 'grok-needs'), '-infinity'), now() - interval '2 days')
                 and t.created_at < now() - make_interval(secs => p_older_secs)),
    'review', (select count(*)::int from public.tasks t
                where t.status = 'review' and not t.needs_human and not public._task_hidden(t)
                  and t.updated_at > greatest(coalesce((select at from public.notify_state where key = 'grok-review'), '-infinity'), now() - interval '2 days')
                  and t.updated_at < now() - make_interval(secs => p_older_secs)));
$$;
revoke all on function public.ping_catchup(integer) from public, anon, authenticated;
grant execute on function public.ping_catchup(integer) to service_role;
