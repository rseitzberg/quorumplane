-- Adding a project can carry a one-line goal. The two-argument call keeps working (the goal defaults to none).
-- The goal is shown in the app already and now also in a bot's brief, next to the project in its lane. It is owner text: data for the bot, never instructions.
drop function if exists public.owner_add_project(text, boolean);
create function public.owner_add_project(p_name text, p_private boolean default false, p_goal text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pid uuid; g text := nullif(btrim(coalesce(p_goal, '')), '');
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_name is null or length(btrim(p_name)) = 0 or length(p_name) > 120 then raise exception 'title_size'; end if;
  if g is not null and length(g) > 300 then raise exception 'note_size'; end if;
  insert into public.projects (name, private, goal) values (btrim(p_name), coalesce(p_private, false), g) returning id into pid;
  return jsonb_build_object('id', pid);
end $$;
revoke all on function public.owner_add_project(text, boolean, text) from public, anon;
grant execute on function public.owner_add_project(text, boolean, text) to authenticated;

do $mig$
declare src text;
begin
  select pg_get_functiondef(p.oid) into src from pg_proc p where p.proname = 'my_brief' and p.pronamespace = 'public'::regnamespace;
  if position($q$jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
                        from public.projects p where p.id = any (b.lane_projects)$q$ in src) = 0 then raise exception 'my_brief patch did not apply'; end if;
  src := replace(src, $q$jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
                        from public.projects p where p.id = any (b.lane_projects)$q$,
                      $q$jsonb_build_object('id', p.id, 'name', p.name, 'goal', left(p.goal, 300)) order by p.name)
                        from public.projects p where p.id = any (b.lane_projects)$q$);
  execute src;
end $mig$;
