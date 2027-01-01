-- A question with no project goes to the Inbox, which the chief of staff reads. For a bot that has been let into a private project
-- that is a leak: when the private project is the only one it works on, the question goes there; when it works on several, it must say which.
do $do$
declare def text; new text;
begin
  def := pg_get_functiondef('public.ask_owner(uuid, text, text, uuid, text, integer, text, text[])'::regprocedure);
  new := replace(def, 'if p_project is not null and not public._in_lane(b, p_project)', 'if p_project is null and exists (select 1 from public.project_access a join public.projects x on x.id = a.project_id where a.bot_id = b.id and x.private) then
    if cardinality(b.lane_projects) <> 1 then raise exception ''project_required''; end if;
    p_project := b.lane_projects[1];
  end if;
  if p_project is not null and not public._in_lane(b, p_project)');
  if new = def then raise exception 'ask_owner_patch_failed'; end if;
  execute new;
end $do$;
