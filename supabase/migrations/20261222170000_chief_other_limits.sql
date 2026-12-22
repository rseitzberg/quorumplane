-- The chief of staff covers many projects: 10 proposals a day (workers 3) and 40 knowledge entries a day (workers 10).
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.submit_proposal(uuid, text, text, text, text)'::regprocedure) into src;
  src := replace(src, 'if made >= 3 then', $q$if made >= 3 + (b.role = 'chief_of_staff')::int * 7 then$q$);
  if src not like '%::int * 7 then%' then raise exception 'submit_proposal text not as expected'; end if;
  execute src;
  select pg_get_functiondef(p.oid) into src from pg_proc p where p.proname = 'log_entry' and p.pronamespace = 'public'::regnamespace;
  src := replace(src, 'if made >= 10 then', $q$if made >= 10 + (b.role = 'chief_of_staff')::int * 30 then$q$);
  if src not like '%::int * 30 then%' then raise exception 'log_entry text not as expected'; end if;
  execute src;
end $mig$;
