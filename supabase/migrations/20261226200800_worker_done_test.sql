-- A project bot filing its first tasks passed done_test and was refused ("only the chief of staff can set owner, done test or status").
-- A done test is now allowed from any bot as a SUGGESTION: the task still lands unassigned in the Inbox (kind proposed), and the chief of
-- staff sees the suggested done test when it sorts and confirms or changes it with update_task. Owner (owner_bot), status next and the asking
-- bot stay chief-only, and each refusal now names its field, so the bot can retry by itself.
do $mig$
declare src text; old text;
begin
  select pg_get_functiondef('public.create_task(uuid, uuid, text, text, text, text, text, text, boolean)'::regprocedure) into src;
  old := $q$  if (p_owner is not null or p_done_test is not null or p_status is not null or p_asked_by is not null) and b.role <> 'chief_of_staff' then raise exception 'chief_only_fields'; end if;$q$;
  if position(old in src) = 0 then raise exception 'create_task text not as expected'; end if;
  src := replace(src, old, $q$  if b.role <> 'chief_of_staff' then
    -- a done test is only a suggestion from a bot; the rest of the sorting stays with the chief of staff
    if p_owner is not null then raise exception 'chief_only_owner_bot'; end if;
    if p_status is not null and p_status <> 'inbox' then raise exception 'chief_only_status'; end if;
    if p_asked_by is not null then raise exception 'chief_only_asked_by_bot'; end if;
  end if;$q$);
  execute src;

  select pg_get_functiondef('public._chief_proposed(integer)'::regprocedure) into src;
  old := $q$'details', left(x.details, 300), 'project',$q$;
  if position(old in src) = 0 then raise exception '_chief_proposed text not as expected'; end if;
  src := replace(src, old, $q$'details', left(x.details, 300), 'suggested_done_test', left(x.done_test, 300), 'project',$q$);
  old := $q$Sort each with update_task: owner_bot, done_test, status next$q$;
  if position(old in src) = 0 then raise exception '_chief_proposed note not as expected'; end if;
  src := replace(src, old, $q$Sort each with update_task: owner_bot, done_test (suggested_done_test is only the bot''s suggestion: confirm or change it), status next$q$);
  execute src;
end $mig$;
