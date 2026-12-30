-- The chief of staff can add a project, so the owner can ask for one by telling the chief. The same checks as the owner's own
-- "Add project" (a name no other project has, a goal of up to 300 characters), and tighter where a bot is the one typing:
--  * never private (only the owner can hide or lock a project), never a name about recovery;
--  * the name and goal are cleaned like other bot-written text, the name is at most 80 characters (the length a join request can match);
--  * at most 10 new projects in 24 hours, and each one is logged.
-- It adds the project only: no bot is assigned and none joins. A Claude project still asks to join and the owner approves it.
create function public.chief_create_project(p_bot uuid, p_name text, p_goal text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots; nm text; g text; pid uuid;
begin
  me := public._cos(p_bot);
  if length(coalesce(p_name, '')) > 80 then raise exception 'title_size'; end if;
  if length(btrim(coalesce(p_goal, ''))) > 300 then raise exception 'goal_size'; end if;
  nm := public._clean_text(p_name, 80);
  g := nullif(public._clean_text(p_goal, 300), '');
  if nm = '' then raise exception 'title_size'; end if;
  if nm ~* 'recover' then raise exception 'name_refused'; end if;
  perform pg_advisory_xact_lock(hashtext('chief_create_project'));   -- two calls at once must not add the same name, or pass the daily number
  if exists (select 1 from public.projects x
              where lower(regexp_replace(btrim(x.name), '\s+', ' ', 'g')) = lower(nm)) then raise exception 'project_exists'; end if;
  if (select count(*) from public.events e where e.actor = me.name and e.kind = 'project_created' and e.at > now() - interval '24 hours') >= 10 then
    raise exception 'daily_cap_reached';
  end if;
  insert into public.projects (name, goal) values (nm, g) returning id into pid;
  perform public._log(me, 'project_created', null, jsonb_build_object('project', pid, 'title', nm));
  return jsonb_build_object('id', pid, 'name', nm, 'goal', g);
end $$;
revoke all on function public.chief_create_project(uuid, text, text) from public, anon, authenticated;
grant execute on function public.chief_create_project(uuid, text, text) to service_role;
