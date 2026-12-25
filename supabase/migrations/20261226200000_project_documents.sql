-- Project documents: a project note can hold a whole Markdown document (a plan, a brief, a report).
-- 1) The first version of the notes table allowed 8000 characters, while write_memory and memory proposals allow 20000, so a
--    long note passed every check and then failed when it was saved or accepted. The table now allows 20000 as well.
-- 2) The owner can read one project note in full, to show it as a formatted page in the app. Read-only, owner only;
--    keys that mention "recover" are never returned.
alter table public.memory_notes drop constraint if exists memory_notes_content_check;
alter table public.memory_notes add constraint memory_notes_content_check check (length(content) <= 20000);

create function public.owner_read_note(p_project uuid, p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.memory_notes;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_key is null or p_key ~* 'recover' then raise exception 'note_not_found'; end if;
  select * into m from public.memory_notes where scope = 'project' and project_id = p_project and key = p_key;
  if not found then raise exception 'note_not_found'; end if;
  return jsonb_build_object('key', m.key, 'content', m.content, 'version', m.version, 'updated_by', m.updated_by, 'updated_at', m.updated_at);
end $$;
revoke all on function public.owner_read_note(uuid, text) from public, anon;
grant execute on function public.owner_read_note(uuid, text) to authenticated;
