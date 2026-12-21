-- Scheduled check for work that has sat in review over a day: one ping per item, ever per stay in
-- review. A task that leaves review and comes back has a new updated_at, so it can ping again.

create table public.ping_sent (
  task_id uuid not null references public.tasks (id) on delete cascade,
  since   timestamptz not null,
  at      timestamptz not null default now(),
  primary key (task_id, since)
);
alter table public.ping_sent enable row level security;
revoke all on public.ping_sent from anon, authenticated;

-- Up to p_limit overdue review items not yet pinged (oldest first).
create function public.overdue_unpinged(p_limit integer default 5) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select t.id, t.updated_at as since, t.title, pr.name as project
      from public.tasks t left join public.projects pr on pr.id = t.project_id
     where t.status = 'review' and t.updated_at < now() - interval '24 hours'
       and not exists (select 1 from public.ping_sent s where s.task_id = t.id and s.since = t.updated_at)
     order by t.updated_at limit least(greatest(p_limit, 1), 10)) x
$$;

create function public.mark_pinged(p_task uuid, p_since timestamptz) returns void
language sql security definer set search_path = '' as $$
  insert into public.ping_sent (task_id, since) values (p_task, p_since) on conflict do nothing
$$;

revoke all on function public.overdue_unpinged(integer), public.mark_pinged(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.overdue_unpinged(integer), public.mark_pinged(uuid, timestamptz) to service_role;
