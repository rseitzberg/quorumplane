-- Memory notes in three scopes (design doc: "Shared memory and weekly review of patterns").
--   system   rules and facts for every bot. Changes only through a proposal that Robert approves.
--   project  context for one project. That project's bots propose, the chief of staff accepts (or writes directly).
--   bot      a bot's own scratchpad. Only that bot reads and writes it.
-- Until now every connected bot could read and overwrite every note. Private projects and recovery stay closed
-- to every bot: project notes follow the same lane/private/recovery rule as tasks, and no key may mention recovery.
-- The version check is kept in every scope. Notes that already exist move to the NARROWEST scope: the bot that
-- last wrote them. (A note whose author is no longer a bot has no owner and is readable by nobody; the owner can
-- still see it in the database.)

alter table public.memory_notes drop constraint memory_notes_pkey;
alter table public.memory_notes
  add column id         uuid not null default gen_random_uuid(),
  add column scope      text not null default 'bot' check (scope in ('system', 'project', 'bot')),
  add column project_id uuid references public.projects (id) on delete cascade,
  add column bot_id     uuid references public.bots (id) on delete set null;
alter table public.memory_notes add primary key (id);

update public.memory_notes m set scope = 'bot', bot_id = (select b.id from public.bots b where b.name = m.updated_by);

alter table public.memory_notes add constraint memory_notes_scope_shape check (
  (scope = 'system' and project_id is null and bot_id is null)
  or (scope = 'project' and project_id is not null and bot_id is null)
  or (scope = 'bot' and project_id is null));
create unique index memory_notes_unique_key on public.memory_notes
  (scope, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid),
   coalesce(bot_id, '00000000-0000-0000-0000-000000000000'::uuid), key);

-- A project bot's suggested change to a project note, waiting for the chief of staff.
create table public.memory_proposals (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  key          text not null check (length(key) between 1 and 100),
  content      text not null check (length(content) <= 20000),
  base_version integer not null,
  proposed_by  text not null,
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'stale')),
  decided_by   text,
  decided_at   timestamptz,
  created_at   timestamptz not null default now()
);
alter table public.memory_proposals enable row level security;
revoke all on public.memory_proposals from anon, authenticated;

-- A system note change is a proposal for Robert: the exact text is the proposal body, the note key and the version it
-- was based on ride in payload. Approving it in the app writes the note.
alter table public.proposals add column payload jsonb;
alter table public.proposals drop constraint proposals_kind_check;
alter table public.proposals add constraint proposals_kind_check
  check (kind in ('purchase', 'publish', 'send', 'scope', 'release', 'sprint', 'memory', 'other'));

create function public._mem_args(p_key text, p_scope text, p_project uuid) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_key is null or btrim(p_key) = '' or length(p_key) > 100 or p_key ~* 'recover' then raise exception 'memory_key_refused'; end if;
  if p_scope is null or p_scope not in ('system', 'project', 'bot') then raise exception 'memory_scope_invalid'; end if;
  if p_scope = 'project' and p_project is null then raise exception 'project_required'; end if;
  if p_scope <> 'project' and p_project is not null then raise exception 'memory_scope_invalid'; end if;
end $$;

drop function public.read_memory(uuid, text);
drop function public.write_memory(uuid, text, text, integer);

create function public.read_memory(p_bot uuid, p_key text, p_scope text default 'bot', p_project uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; m public.memory_notes;
begin
  b := public._bot(p_bot);
  perform public._mem_args(p_key, p_scope, p_project);
  if p_scope = 'project' and not public._in_lane(b, p_project) then raise exception 'out_of_lane'; end if;
  select * into m from public.memory_notes n where n.key = p_key and n.scope = p_scope
     and ((p_scope = 'system') or (p_scope = 'project' and n.project_id = p_project) or (p_scope = 'bot' and n.bot_id = b.id));
  if not found then return jsonb_build_object('key', p_key, 'scope', p_scope, 'project_id', p_project, 'version', 0, 'content', ''); end if;
  return jsonb_build_object('key', m.key, 'scope', m.scope, 'project_id', m.project_id, 'version', m.version, 'content', m.content,
    'trust', case m.scope when 'system' then 'approved_by_owner' when 'project' then 'accepted_by_chief_of_staff' else 'own_note' end);
end $$;

create function public.list_memory(p_bot uuid, p_scope text default 'bot', p_project uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._bot(p_bot);
  perform public._mem_args('x', p_scope, p_project);
  if p_scope = 'project' and not public._in_lane(b, p_project) then raise exception 'out_of_lane'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('key', n.key, 'version', n.version, 'updated_by', n.updated_by, 'updated_at', n.updated_at) order by n.key)
    from (select * from public.memory_notes n where n.scope = p_scope and n.key !~* 'recover'
            and ((p_scope = 'system') or (p_scope = 'project' and n.project_id = p_project) or (p_scope = 'bot' and n.bot_id = b.id))
          order by n.key limit 100) n), '[]'::jsonb);
end $$;

-- Apply a write with the version check. Returns the new note.
create function public._mem_apply(p_scope text, p_project uuid, p_bot uuid, p_key text, p_content text, p_if_version integer, p_by text)
returns public.memory_notes
language plpgsql security definer set search_path = '' as $$
declare m public.memory_notes;
begin
  select * into m from public.memory_notes n where n.key = p_key and n.scope = p_scope
     and ((p_scope = 'system') or (p_scope = 'project' and n.project_id = p_project) or (p_scope = 'bot' and n.bot_id = p_bot)) for update;
  if not found then
    if p_if_version <> 0 then raise exception 'stale_version'; end if;
    insert into public.memory_notes (scope, project_id, bot_id, key, content, updated_by)
    values (p_scope, case when p_scope = 'project' then p_project end, case when p_scope = 'bot' then p_bot end, p_key, p_content, p_by) returning * into m;
  else
    if m.version <> p_if_version then raise exception 'stale_version'; end if;
    update public.memory_notes set content = p_content, version = version + 1, updated_by = p_by, updated_at = now()
     where id = m.id returning * into m;
  end if;
  return m;
end $$;

-- bot scope: write your own note. project scope: the chief of staff writes directly; any other bot in the lane
-- files a proposal. system scope: refused here, use propose_system_memory.
create function public.write_memory(p_bot uuid, p_key text, p_content text, p_if_version integer,
                                    p_scope text default 'bot', p_project uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; m public.memory_notes; pid uuid;
begin
  b := public._bot(p_bot);
  perform public._mem_args(p_key, p_scope, p_project);
  if p_content is null or length(p_content) > 20000 then raise exception 'note_size'; end if;
  if p_if_version is null or p_if_version < 0 then raise exception 'stale_version'; end if;
  if p_scope = 'system' then raise exception 'system_memory_needs_proposal'; end if;
  if p_scope = 'project' then
    if not public._in_lane(b, p_project) then raise exception 'out_of_lane'; end if;
    if b.role <> 'chief_of_staff' then
      if (select count(*) from public.memory_proposals where proposed_by = b.name and status = 'pending') >= 10 then
        raise exception 'too_many_pending';
      end if;
      insert into public.memory_proposals (project_id, key, content, base_version, proposed_by)
      values (p_project, p_key, p_content, p_if_version, b.name) returning id into pid;
      perform public._log(b, 'memory_proposed', null, jsonb_build_object('key', p_key, 'project', p_project));
      return jsonb_build_object('status', 'proposed', 'proposal', pid, 'note', 'The chief of staff accepts or rejects project notes.');
    end if;
  end if;
  m := public._mem_apply(p_scope, p_project, b.id, p_key, p_content, p_if_version, b.name);
  perform public._log(b, 'memory_write', null, jsonb_build_object('key', p_key, 'scope', p_scope, 'project', p_project, 'version', m.version));
  return jsonb_build_object('key', m.key, 'scope', m.scope, 'version', m.version);
end $$;

-- A change to a system note: a proposal for Robert (max 3 proposals a day per bot, the same limit as any proposal).
create function public.propose_system_memory(p_bot uuid, p_key text, p_content text, p_if_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; pid uuid;
begin
  b := public._bot(p_bot);
  perform public._mem_args(p_key, 'system', null);
  if p_content is null or btrim(p_content) = '' or length(p_content) > 4000 then raise exception 'note_size'; end if;
  if p_if_version is null or p_if_version < 0 then raise exception 'stale_version'; end if;
  if (select count(*) from public.events where actor = b.name and kind = 'proposal' and at > now() - interval '24 hours') >= 3 then
    raise exception 'daily_cap_reached';
  end if;
  insert into public.proposals (bot, title, body, kind, payload)
  values (b.name, 'System note: ' || p_key, p_content, 'memory', jsonb_build_object('key', p_key, 'base_version', p_if_version))
  returning id into pid;
  perform public._log(b, 'proposal', null, jsonb_build_object('proposal', pid, 'kind', 'memory'));
  return jsonb_build_object('proposal', pid, 'status', 'pending', 'note', 'Robert approves system notes in the app.');
end $$;

-- Robert's decision also writes an approved system note (this keeps the sprint handling from migration 9).
create or replace function public.owner_decide_proposal(p_id uuid, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.proposals; active integer; m public.memory_notes;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into p from public.proposals where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  if p.sprint_id is not null and p_approve then
    select count(*) into active from public.sprints where state = 'active';
    if active >= 3 then raise exception 'too_many_sprints'; end if;
    update public.sprints set state = 'active', starts_at = now(), ends_at = now() + make_interval(days => days)
     where id = p.sprint_id;
    update public.tasks set status = 'next', updated_at = now() where sprint_id = p.sprint_id and status = 'someday';
  elsif p.sprint_id is not null then
    update public.sprints set state = 'rejected' where id = p.sprint_id;
    update public.tasks set status = 'dropped', updated_at = now() where sprint_id = p.sprint_id and status = 'someday';
  end if;
  if p_approve and p.kind = 'memory' then
    m := public._mem_apply('system', null, null, p.payload->>'key', p.body, (p.payload->>'base_version')::int, 'approved: ' || p.bot);
    insert into public.events (actor, kind, payload)
    values ('owner', 'memory_system_written', jsonb_build_object('key', m.key, 'version', m.version, 'proposed_by', p.bot));
  end if;
  update public.proposals set status = case when p_approve then 'approved' else 'rejected' end,
    decision_note = p_note, decided_at = now() where id = p_id returning * into p;
  insert into public.events (actor, kind, payload)
  values ('owner', case when p_approve then 'proposal_approved' else 'proposal_rejected' end,
          jsonb_build_object('proposal', p_id, 'by', p.bot));
  return jsonb_build_object('id', p.id, 'status', p.status);
end $$;

-- Chief of staff: pending project-note proposals in projects it may see.
create function public.list_memory_proposals(p_bot uuid, p_project uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots;
begin
  me := public._cos(p_bot);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'project_id', x.project_id, 'key', x.key, 'content', x.content,
      'base_version', x.base_version, 'current_version', coalesce((select n.version from public.memory_notes n
        where n.scope = 'project' and n.project_id = x.project_id and n.key = x.key), 0),
      'proposed_by', x.proposed_by, 'created_at', x.created_at) order by x.created_at)
    from (select * from public.memory_proposals q where q.status = 'pending' and public._in_lane(me, q.project_id)
            and (p_project is null or q.project_id = p_project) order by q.created_at limit 50) x), '[]'::jsonb);
end $$;

-- Chief of staff: accept or reject. Accepting writes the note, but only if the note has not changed since the bot read
-- it; otherwise the proposal is marked stale and the bot proposes again from the new text.
create function public.decide_memory_proposal(p_bot uuid, p_id uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots; q public.memory_proposals; cur integer; m public.memory_notes;
begin
  me := public._cos(p_bot);
  select * into q from public.memory_proposals where id = p_id and status = 'pending' for update;
  if not found or not public._in_lane(me, q.project_id) then raise exception 'proposal_not_found'; end if;
  if not p_accept then
    update public.memory_proposals set status = 'rejected', decided_by = me.name, decided_at = now() where id = q.id;
    perform public._log(me, 'memory_rejected', null, jsonb_build_object('key', q.key, 'project', q.project_id, 'by', q.proposed_by));
    return jsonb_build_object('id', q.id, 'status', 'rejected');
  end if;
  select coalesce((select n.version from public.memory_notes n where n.scope = 'project' and n.project_id = q.project_id and n.key = q.key), 0) into cur;
  if cur <> q.base_version then
    update public.memory_proposals set status = 'stale', decided_by = me.name, decided_at = now() where id = q.id;
    return jsonb_build_object('id', q.id, 'status', 'stale', 'note', 'The note changed after the bot read it. Ask it to propose again.');
  end if;
  m := public._mem_apply('project', q.project_id, null, q.key, q.content, q.base_version, q.proposed_by || ' (accepted by ' || me.name || ')');
  update public.memory_proposals set status = 'accepted', decided_by = me.name, decided_at = now() where id = q.id;
  perform public._log(me, 'memory_accepted', null, jsonb_build_object('key', q.key, 'project', q.project_id, 'version', m.version, 'by', q.proposed_by));
  return jsonb_build_object('id', q.id, 'status', 'accepted', 'version', m.version);
end $$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('_mem_args', 'read_memory', 'list_memory', '_mem_apply', 'write_memory',
      'propose_system_memory', 'list_memory_proposals', 'decide_memory_proposal')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;
