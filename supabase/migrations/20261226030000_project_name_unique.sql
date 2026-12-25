-- Two projects with the same name made a join request ambiguous (the name match took whichever came first). Adding a project whose
-- name already exists (any case, extra spaces ignored) is now refused with a clear code; the app says so in words.
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.owner_add_project(text,boolean,text)'::regprocedure) into src;
  if position($q$  insert into public.projects (name, private, goal) values$q$ in src) = 0 then raise exception 'owner_add_project patch did not apply'; end if;
  src := replace(src, $q$  insert into public.projects (name, private, goal) values$q$,
    $q$  if exists (select 1 from public.projects x where lower(regexp_replace(btrim(x.name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g'))) then raise exception 'project_exists'; end if;
  insert into public.projects (name, private, goal) values$q$);
  execute src;
end $mig$;
