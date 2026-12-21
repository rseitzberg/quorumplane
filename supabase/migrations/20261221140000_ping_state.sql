-- Support for the "something needs you" ping sent to the owner's chief of staff bot (Grok Bot).
-- The ping carries no task text; these functions only track timing so bursts become one ping,
-- find work that has sat in review over a day, and log what happened.

create table public.notify_state (
  key text primary key,
  at  timestamptz not null
);
alter table public.notify_state enable row level security;
revoke all on public.notify_state from anon, authenticated;

-- True when at least p_seconds have passed since the last claim of this key; then records now.
-- Atomic, so two simultaneous events produce one ping.
create function public.notify_claim(p_key text, p_seconds integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare got boolean := false;
begin
  insert into public.notify_state (key, at) values (p_key, now())
  on conflict (key) do update set at = now()
    where public.notify_state.at <= now() - make_interval(secs => p_seconds)
  returning true into got;
  return coalesce(got, false);
end $$;

-- Tasks that have sat in review for more than 24 hours.
create function public.review_overdue() returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.tasks where status = 'review' and updated_at < now() - interval '24 hours'
$$;

create function public.notify_log(p_channel text, p_ok boolean, p_status integer, p_attempts integer) returns void
language sql security definer set search_path = '' as $$
  insert into public.events (actor, kind, payload)
  values ('system', 'ping', jsonb_build_object('channel', p_channel, 'ok', p_ok, 'status', p_status, 'attempts', p_attempts))
$$;

-- Project name and task title for a ping (either id may be null).
create function public.ping_context(p_task uuid, p_project uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'project', (select pr.name from public.projects pr where pr.id = coalesce(p_project, (select t.project_id from public.tasks t where t.id = p_task))),
    'title', (select t.title from public.tasks t where t.id = p_task))
$$;

revoke all on function public.notify_claim(text, integer), public.review_overdue(), public.notify_log(text, boolean, integer, integer), public.ping_context(uuid, uuid) from public, anon, authenticated;
grant execute on function public.notify_claim(text, integer), public.review_overdue(), public.notify_log(text, boolean, integer, integer), public.ping_context(uuid, uuid) to service_role;
