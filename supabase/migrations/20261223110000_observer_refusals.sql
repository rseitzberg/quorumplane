-- The observer sees why calls were refused: the last 40 refusals (bot, tool, code, time) and 24-hour counts by code.
-- Only the tool name and the refusal code are kept, never arguments. The rules server now records every refusal, whichever check made it.
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.observer_overview(uuid)'::regprocedure) into src;
  src := replace(src, $q$    'note', 'Read only. You change nothing.$q$,
    $q$    'recent_refusals', coalesce((select jsonb_agg(jsonb_build_object('at', r.at, 'bot', r.actor, 'tool', r.payload->>'tool', 'code', r.payload->>'code') order by r.id desc)
               from (select * from public.events x where x.kind = 'refused' order by x.id desc limit 40) r), '[]'::jsonb),
    'refusals_24h_by_code', coalesce((select jsonb_object_agg(c.code, c.n) from (
               select coalesce(x.payload->>'code', 'unknown') as code, count(*) n from public.events x
                where x.kind = 'refused' and x.at > now() - interval '24 hours' group by 1 order by 2 desc limit 20) c), '{}'::jsonb),
    'note', 'Read only. You change nothing.$q$);
  if src not like '%recent_refusals%' then raise exception 'observer_overview text not as expected'; end if;
  execute src;
end $mig$;
