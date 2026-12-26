-- A Claude project the owner renames by adding a nickname in brackets, such as "System - Bot coordination (Mason)", filed a NEW join request,
-- because request_to_join matched on the exact project name. A trailing "(nickname)" is now ignored when matching, so the renamed project finds
-- its approved request and gets its own bot name back. Older requests filed with a bracket name are tidied the same way where that makes no clash.
create function public._join_base_name(p_name text) returns text
language sql immutable set search_path = '' as $$
  select case when length(btrim(regexp_replace(p_name, '\s*\([^()]{1,40}\)\s*$', ''))) >= 2
              then btrim(regexp_replace(p_name, '\s*\([^()]{1,40}\)\s*$', '')) else p_name end
$$;
revoke all on function public._join_base_name(text) from public, anon, authenticated;

do $mig$
declare src text;
begin
  select pg_get_functiondef('public.request_to_join(uuid, text, text, text)'::regprocedure) into src;
  if position($q$  nm := public._clean_text(p_project_name, 80);$q$ in src) = 0 then raise exception 'request_to_join text not as expected'; end if;
  src := replace(src, $q$  nm := public._clean_text(p_project_name, 80);$q$,
    $q$  nm := public._join_base_name(public._clean_text(p_project_name, 80));   -- a trailing (nickname) is not part of the name$q$);
  if src not like '%_join_base_name%' then raise exception 'request_to_join patch did not apply'; end if;
  execute src;
end $mig$;

update public.join_requests r set norm_name = lower(public._join_base_name(r.project_name)), project_name = public._join_base_name(r.project_name)
 where public._join_base_name(r.project_name) <> r.project_name
   and not exists (select 1 from public.join_requests o where o.connection_id = r.connection_id and o.id <> r.id and o.norm_name = lower(public._join_base_name(r.project_name)));
