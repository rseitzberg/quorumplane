-- The 5-minute usage job: make it safe to run twice at once. A second run that starts while the first is
-- still working does nothing (it would otherwise add the old hours to the daily totals a second time).
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.usage_tick()'::regprocedure) into src;
  src := replace(src, E'declare pings jsonb := ''[]''::jsonb; r record;\nbegin\n',
                      E'declare pings jsonb := ''[]''::jsonb; r record;\nbegin\n  if not pg_try_advisory_xact_lock(hashtext(''usage_tick'')) then return ''[]''::jsonb; end if;\n');
  if src not like '%pg_try_advisory_xact_lock%' then raise exception 'usage_tick text not as expected'; end if;
  execute src;
end $mig$;
