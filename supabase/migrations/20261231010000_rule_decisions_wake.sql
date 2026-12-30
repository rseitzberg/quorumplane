-- A decided rule proposal reaches the bot that made it. Until now only the rules version changed: nothing woke the bot and
-- my_brief listed decisions on other proposals only, so work that waited on a rule approval stood still.
--  * my_brief `decisions` includes the bot's approved and rejected rule proposals (same 3 days).
--  * a decision queues a wake for that bot (grouped and limited like every wake), and counts as waiting work until the next one.
create function public._rule_decided_wake() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public._wake_mark(new.bot);
  return new;
end $$;
revoke all on function public._rule_decided_wake() from public, anon, authenticated;

create trigger rule_proposals_decided_wake after update of status on public.rule_proposals
  for each row when (old.status = 'pending' and new.status in ('approved', 'rejected'))
  execute function public._rule_decided_wake();

do $mig$
declare src text; before_src text;
begin
  select pg_get_functiondef('public._wake_waiting(public.bots, timestamptz)'::regprocedure) into src;
  before_src := src;
  src := regexp_replace(src, '\s*\$function\$\s*$', E'\n       + (select count(*) from public.rule_proposals r where r.bot = p_bot.name and r.status in (''approved'', ''rejected'')\n            and r.decided_at > greatest(coalesce(p_since, ''-infinity''), now() - interval ''3 days''))::int\n$function$');
  if src = before_src then raise exception '_wake_waiting patch did not apply'; end if;
  execute src;

  select pg_get_functiondef('public.my_brief(uuid)'::regprocedure) into src;
  before_src := src;
  src := regexp_replace(src,
    $r$from \(select \* from public\.proposals x where x\.bot = b\.name and x\.status in \('approved', 'rejected'\)\s+and x\.decided_at > now\(\) - interval '3 days' order by x\.decided_at desc limit 5\) q$r$,
    $n$from (select * from (
                  select x.id, x.title, x.status, x.decision_note, x.task_id, x.decided_at from public.proposals x
                   where x.bot = b.name and x.status in ('approved', 'rejected') and x.decided_at > now() - interval '3 days'
                  union all
                  select r.id, 'Rule change: ' || r.key, r.status, null::text, null::uuid, r.decided_at from public.rule_proposals r
                   where r.bot = b.name and r.status in ('approved', 'rejected') and r.decided_at > now() - interval '3 days'
                ) u order by u.decided_at desc limit 8) q$n$);
  if src = before_src then raise exception 'my_brief decisions patch did not apply'; end if;
  execute src;
end $mig$;
