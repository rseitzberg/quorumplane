-- Daily brief: the chief of staff reads the facts, writes a short brief, and files it. The owner
-- reads it at the top of Today. One brief per day (filing again replaces that day's text).
-- It is plain text, never instructions, and filing it sends no notification.

create table public.daily_briefs (
  day        date primary key,
  bot        text not null,
  body       text not null check (length(btrim(body)) between 1 and 3000),
  updated_at timestamptz not null default now()
);
alter table public.daily_briefs enable row level security;
revoke all on public.daily_briefs from anon, authenticated;
grant select on public.daily_briefs to authenticated;
create policy owner_read_briefs on public.daily_briefs for select to authenticated using (public.is_owner());

-- Counts and short lists the chief of staff writes the brief from.
create function public.brief_facts(p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots;
begin
  me := public._cos(p_bot);
  return jsonb_build_object(
    'done_last_24h', (select count(*) from public.events where kind = 'status' and payload->>'result' = 'done' and at > now() - interval '24 hours'),
    'in_review', coalesce((select jsonb_agg(title) from public.tasks where status = 'review'), '[]'::jsonb),
    'blocked', coalesce((select jsonb_agg(title) from public.tasks where status = 'blocked'), '[]'::jsonb),
    'needs_owner', coalesce((select jsonb_agg(title) from public.tasks where needs_human and status not in ('done', 'dropped')), '[]'::jsonb),
    'pending_proposals', coalesce((select jsonb_agg(title) from public.proposals where status = 'pending'), '[]'::jsonb),
    'active_sprints', coalesce((select jsonb_agg(goal) from public.sprints where state = 'active'), '[]'::jsonb),
    'paused_bots', coalesce((select jsonb_agg(name) from public.bots where paused), '[]'::jsonb),
    'silent_bots_over_24h', coalesce((select jsonb_agg(name) from public.bots where not paused and (last_seen is null or last_seen < now() - interval '24 hours')), '[]'::jsonb));
end $$;

create function public.submit_daily_brief(p_bot uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots; d date := (now() at time zone 'utc')::date;
begin
  me := public._cos(p_bot);
  insert into public.daily_briefs (day, bot, body) values (d, me.name, p_body)
  on conflict (day) do update set bot = excluded.bot, body = excluded.body, updated_at = now();
  perform public._log(me, 'daily_brief', null, jsonb_build_object('day', d));
  return jsonb_build_object('day', d, 'filed', true);
end $$;

revoke all on function public.brief_facts(uuid), public.submit_daily_brief(uuid, text) from public, anon, authenticated;
grant execute on function public.brief_facts(uuid), public.submit_daily_brief(uuid, text) to service_role;
