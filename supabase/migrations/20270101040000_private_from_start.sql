-- Private from the first moment: a project the owner adds as private can take one join. Approving that join lets the new
-- project bot in, requires its key and hands the key to the owner once. Also: what a bot with private access proposes
-- is no longer listed to the chief of staff.
alter table public.projects add column if not exists awaits_first_bot boolean not null default false;

create or replace function public._first_bot_in() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.projects set awaits_first_bot = false where id = new.project_id and awaits_first_bot;
  return new;
end $$;
drop trigger if exists first_bot_in on public.project_access;
create trigger first_bot_in after insert on public.project_access for each row execute function public._first_bot_in();

create or replace function public._proposal_private(p_bot text, p_task uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_task is not null then coalesce((select public._task_hidden(t) from public.tasks t where t.id = p_task), false)
    else exists (select 1 from public.bots b join public.project_access a on a.bot_id = b.id join public.projects x on x.id = a.project_id
                  where b.name = p_bot and x.private and b.role <> 'chief_of_staff') end
$$;
revoke all on function public._first_bot_in(), public._proposal_private(text, uuid) from public, anon, authenticated;

do $do$
declare f record; def text; new text;
  procedure_missing constant text := 'private_start_patch_failed';
begin
  for f in select * from (values
    ('public.owner_add_project(text, boolean, text)',
     'insert into public.projects (name, private, goal) values (btrim(p_name), coalesce(p_private, false), g) returning id into pid;',
     'insert into public.projects (name, private, goal, awaits_first_bot) values (btrim(p_name), coalesce(p_private, false), g, coalesce(p_private, false)) returning id into pid;'),
    ('public.owner_add_project(text, boolean, text)',
     'return jsonb_build_object(''id'', pid);',
     'return jsonb_build_object(''id'', pid, ''connect_private'', coalesce(p_private, false) and public._shareable(pid));'),
    ('public.owner_decide_join(uuid, text, text, uuid, uuid, text)',
     'declare r public.join_requests;',
     'declare first boolean := false; k text; r public.join_requests;'),
    ('public.owner_decide_join(uuid, text, text, uuid, uuid, text)',
     'if not found then
      if exists',
     'if not found then
      select * into pr from public.projects where lower(name) = r.norm_name and private and awaits_first_bot limit 1;
    end if;
    if pr.id is null then
      if exists'),
    ('public.owner_decide_join(uuid, text, text, uuid, uuid, text)',
     'if pr.private or pr.name ~* ''recover'' then raise exception ''name_refused''; end if;',
     'first := pr.private and pr.awaits_first_bot and public._shareable(pr.id) and lower(pr.name) = r.norm_name and p_link_bot is null;
  if (pr.private and not first) or pr.name ~* ''recover'' then raise exception ''name_refused''; end if;'),
    ('public.owner_decide_join(uuid, text, text, uuid, uuid, text)',
     'if not found then
      made :=',
     'if found and first then raise exception ''name_taken''; end if;
    if not found then
      made :='),
    ('public.owner_decide_join(uuid, text, text, uuid, uuid, text)',
     '-- the project''s brief:',
     'if first then
    perform public._grant_access(pr.id, sb.id);
    update public.bots set key_required = true where id = sb.id;
    k := public._mint_bot_key(sb.id);
    insert into public.security_events (kind) values (''access_granted'');
  end if;
  -- the project''s brief:'),
    ('public.owner_decide_join(uuid, text, text, uuid, uuid, text)',
     '''project'', pr.name, ''bot'', sb.name);',
     '''project'', pr.name, ''bot'', sb.name, ''key'', k);'),
    ('public.owner_join_requests()',
     '''private_match'', exists',
     '''private_first'', exists (select 1 from public.projects p where lower(p.name) = r.norm_name and p.private and p.awaits_first_bot),
      ''private_match'', exists'),
    ('public.brief_facts(uuid)',
     'from public.proposals where status = ''pending''',
     'from public.proposals where status = ''pending'' and not public._proposal_private(bot, task_id)'),
    ('public.project_status(uuid)',
     'from public.proposals pp where pp.status = ''pending''',
     'from public.proposals pp where pp.status = ''pending'' and not public._proposal_private(pp.bot, pp.task_id)')
  ) v(fn, old, new) loop
    def := pg_get_functiondef(f.fn::regprocedure);
    new := replace(def, f.old, f.new);
    if new = def then raise exception '% in %: %', procedure_missing, f.fn, f.old; end if;
    execute new;
  end loop;
end $do$;
