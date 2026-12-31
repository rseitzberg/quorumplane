-- The daily brief can be marked as read: by the owner on Today, or by the chief of staff when the owner asks for it.

alter table public.daily_briefs add column read_at timestamptz, add column read_by text;

-- A new text for the day has not been read yet, however it was written.
create function public._brief_unread() returns trigger language plpgsql set search_path = '' as $$
begin
  new.read_at := null; new.read_by := null;
  return new;
end $$;
revoke all on function public._brief_unread() from public, anon, authenticated;
create trigger daily_briefs_unread before update on public.daily_briefs
  for each row when (new.body is distinct from old.body) execute function public._brief_unread();

create function public.owner_mark_brief_read(p_day date, p_read boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.daily_briefs;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  update public.daily_briefs
     set read_at = case when coalesce(p_read, true) then coalesce(read_at, now()) end,
         read_by = case when coalesce(p_read, true) then coalesce(read_by, 'owner') end
   where day = p_day returning * into b;
  if not found then raise exception 'brief_not_found'; end if;
  return jsonb_build_object('day', b.day, 'read', b.read_at is not null);
end $$;
revoke all on function public.owner_mark_brief_read(date, boolean) from public, anon;
grant execute on function public.owner_mark_brief_read(date, boolean) to authenticated;

-- The chief of staff, when the owner tells it to or says yes after hearing the brief. No day means the latest brief.
create function public.mark_brief_read(p_bot uuid, p_day date default null, p_read boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots; b public.daily_briefs;
begin
  me := public._cos(p_bot);
  update public.daily_briefs
     set read_at = case when coalesce(p_read, true) then coalesce(read_at, now()) end,
         read_by = case when coalesce(p_read, true) then coalesce(read_by, me.name) end
   where day = coalesce(p_day, (select max(day) from public.daily_briefs)) returning * into b;
  if not found then raise exception 'brief_not_found'; end if;
  perform public._log(me, 'daily_brief_read', null, jsonb_build_object('day', b.day, 'read', b.read_at is not null));
  return jsonb_build_object('day', b.day, 'read', b.read_at is not null, 'read_by', b.read_by);
end $$;
revoke all on function public.mark_brief_read(uuid, date, boolean) from public, anon, authenticated;
grant execute on function public.mark_brief_read(uuid, date, boolean) to service_role;

-- brief_facts also carries the latest brief and whether it has been read, so the chief can tell it to the owner in any
-- chat and knows whether to ask about marking it. The rest is unchanged from 20261221170000.
create or replace function public.brief_facts(p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots;
begin
  me := public._cos(p_bot);
  return jsonb_build_object(
    'done_last_24h', (select count(*) from public.events e join public.tasks t on t.id = e.task_id
                       where e.kind = 'status' and e.payload->>'result' = 'done' and e.at > now() - interval '24 hours'
                         and public._visible(me, t)),
    'in_review', coalesce((select jsonb_agg(t.title) from public.tasks t where t.status = 'review' and public._visible(me, t)), '[]'::jsonb),
    'blocked', coalesce((select jsonb_agg(t.title) from public.tasks t where t.status = 'blocked' and public._visible(me, t)), '[]'::jsonb),
    'needs_owner', coalesce((select jsonb_agg(t.title) from public.tasks t where t.needs_human and t.status not in ('done', 'dropped') and public._visible(me, t)), '[]'::jsonb),
    'pending_proposals', coalesce((select jsonb_agg(title) from public.proposals where status = 'pending'), '[]'::jsonb),
    'active_sprints', coalesce((select jsonb_agg(s.goal) from public.sprints s join public.projects p on p.id = s.project_id
                                 where s.state = 'active' and not p.private), '[]'::jsonb),
    'paused_bots', coalesce((select jsonb_agg(name) from public.bots where paused), '[]'::jsonb),
    'silent_bots_over_24h', coalesce((select jsonb_agg(name) from public.bots where not paused and (last_seen is null or last_seen < now() - interval '24 hours')), '[]'::jsonb),
    'latest_brief', (select jsonb_build_object('day', d.day, 'text', d.body, 'read', d.read_at is not null, 'read_by', d.read_by)
                       from public.daily_briefs d order by d.day desc limit 1));
end $$;
