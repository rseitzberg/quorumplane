-- An open project's weekly allowance counts different tasks started, not claims: picking the same task up again after a
-- send-back or a release no longer uses a second slot.
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.claim_task(uuid, uuid)'::regprocedure) into src;
  src := replace(src, 'if (select count(*) from public.events e join public.tasks x on x.id = e.task_id', 'if (select count(distinct e.task_id) from public.events e join public.tasks x on x.id = e.task_id');
  if src not like '%count(distinct e.task_id)%' then raise exception 'claim_task text not as expected'; end if;
  execute src;
end $mig$;
