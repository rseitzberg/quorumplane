-- Work waiting for each project bot, for the chief of staff's brief (and so Grok's morning brief).
-- Read-only. Only bots with something to do are listed, so a daily check can wake or flag just those.
-- A task is "ready" when it is next, unclaimed, not blocked, in an open or focus project, and either
-- assigned to that bot (tasks.owner) or unassigned, always in the bot's lane. Private tasks and projects never show.

create function public.waiting_work(p_limit integer default 20) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by (x->>'ready')::int desc, x->>'bot'), '[]'::jsonb) from (
    select jsonb_build_object('bot', bt.name, 'display_name', bt.display_name, 'parent_bot', bt.parent_bot,
             'role', bt.role, 'project', pr.name, 'project_id', pr.id, 'project_state', pr.state,
             'ready', count(*) filter (where t.status = 'next'),
             'in_review', count(*) filter (where t.status = 'review'),
             'oldest_ready_days', coalesce(floor(extract(epoch from now() - min(t.created_at) filter (where t.status = 'next')) / 86400)::int, 0)) as x
      from public.bots bt
      join public.tasks t on t.level = 'project' and (t.owner is null or t.owner = bt.name)
      join public.projects pr on pr.id = t.project_id
     where bt.role in ('worker', 'reviewer', 'scout') and not bt.paused
       and pr.state in ('open', 'focus') and not pr.private and pr.id = any (bt.lane_projects)
       and not public._task_hidden(t) and t.claimed_by is null
       and ((t.status = 'next' and not exists (select 1 from public.tasks d where d.id = any (t.depends_on) and d.status <> 'done'))
            or (t.status = 'review' and bt.role = 'reviewer'))
     group by bt.name, bt.display_name, bt.parent_bot, bt.role, pr.name, pr.id, pr.state
     limit least(greatest(coalesce(p_limit, 20), 1), 50)) w
$$;
revoke all on function public.waiting_work(integer) from public, anon, authenticated;
grant execute on function public.waiting_work(integer) to service_role;

-- The chief of staff's brief carries it next to quiet_projects.
do $$
declare def text;
begin
  select pg_get_functiondef('public.my_brief(uuid)'::regprocedure) into def;
  def := replace(def, $q$jsonb_build_object('quiet_projects', public.quiet_projects(5))$q$,
                      $q$jsonb_build_object('quiet_projects', public.quiet_projects(5), 'waiting_work', public.waiting_work(20))$q$);
  execute def;
end $$;
