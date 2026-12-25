-- project_status: the project setting is called Pause now, so the chief reads "paused" instead of "parked".
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.project_status(uuid)'::regprocedure) into src;
  if position($q$then 'parked'$q$ in src) = 0 or position($q$'The project is ' || x.state || '.'$q$ in src) = 0
     or position($q$'the project is parked.'$q$ in src) = 0 or position($q$'empty','parked']$q$ in src) = 0 or position($q$empty, parked.$q$ in src) = 0 then
    raise exception 'project_status patch did not apply';
  end if;
  src := replace(src, $q$then 'parked'$q$, $q$then 'paused'$q$);
  src := replace(src, $q$'The project is ' || x.state || '.'$q$, $q$'The project is paused.'$q$);
  src := replace(src, $q$'the project is parked.'$q$, $q$'the project is paused.'$q$);
  src := replace(src, $q$'empty','parked']$q$, $q$'empty','paused']$q$);
  src := replace(src, $q$empty, parked.$q$, $q$empty, paused.$q$);
  execute src;
end $mig$;
