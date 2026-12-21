-- 2.7 repeated writes are ignored (client key on notes), 2.10 versioned memory notes,
-- 2.9 a self-test run that proves the loop works and logs a run row.

-- ---- 2.7: add_note with an optional client key; the same key stores one note
drop function public.add_note(uuid, uuid, text);
create function public.add_note(p_bot uuid, p_task uuid, p_text text, p_key text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; t public.tasks; ev bigint;
begin
  b := public._bot(p_bot);
  if p_text is null or length(btrim(p_text)) = 0 or length(p_text) > 2000 then
    raise exception 'note_size';
  end if;
  select * into t from public.tasks where id = p_task;
  if not found then raise exception 'task_not_found'; end if;
  if not public._in_lane(b, t.project_id) then raise exception 'out_of_lane'; end if;
  if p_key is not null then
    select id into ev from public.events
     where kind = 'note' and task_id = p_task and actor = b.name and payload->>'key' = p_key;
    if found then return jsonb_build_object('event', ev, 'duplicate', true); end if;
  end if;
  ev := public._log(b, 'note', p_task, jsonb_build_object('text', p_text, 'trust', 'bot_text')
        || case when p_key is null then '{}'::jsonb else jsonb_build_object('key', p_key) end);
  return jsonb_build_object('event', ev);
end $$;

-- ---- 2.10: shared memory notes with a version check
create table public.memory_notes (
  key        text primary key check (length(key) between 1 and 120),
  content    text not null check (length(content) <= 8000),
  version    integer not null default 1,
  updated_by text not null,
  updated_at timestamptz not null default now()
);
alter table public.memory_notes enable row level security;
revoke all on public.memory_notes from anon, authenticated;

create function public.read_memory(p_bot uuid, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; m public.memory_notes;
begin
  b := public._bot(p_bot);
  select * into m from public.memory_notes where key = p_key;
  if not found then return jsonb_build_object('key', p_key, 'version', 0, 'content', ''); end if;
  return jsonb_build_object('key', m.key, 'version', m.version, 'content', m.content, 'trust', 'bot_text');
end $$;

-- Write succeeds only if if_version is the current version (0 for a new note).
create function public.write_memory(p_bot uuid, p_key text, p_content text, p_if_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; m public.memory_notes;
begin
  b := public._bot(p_bot);
  select * into m from public.memory_notes where key = p_key for update;
  if not found then
    if p_if_version <> 0 then raise exception 'stale_version'; end if;
    insert into public.memory_notes (key, content, updated_by) values (p_key, p_content, b.name)
    returning * into m;
  else
    if m.version <> p_if_version then raise exception 'stale_version'; end if;
    update public.memory_notes set content = p_content, version = version + 1,
      updated_by = b.name, updated_at = now() where key = p_key returning * into m;
  end if;
  perform public._log(b, 'memory_write', null, jsonb_build_object('key', p_key, 'version', m.version));
  return jsonb_build_object('key', m.key, 'version', m.version);
end $$;

-- ---- 2.9: self-test run: claim, note, release, log. Reuses one fixed task (history keeps it).
create function public.run_selftest() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pid uuid; tid uuid; bid uuid; b public.bots; ok boolean := true; msg text := 'ok';
begin
  select id into pid from public.projects where name = 'Selftest';
  if pid is null then insert into public.projects (name) values ('Selftest') returning id into pid; end if;
  select id into tid from public.tasks where project_id = pid and title = 'Selftest task';
  if tid is null then
    insert into public.tasks (project_id, title, status) values (pid, 'Selftest task', 'next') returning id into tid;
  end if;
  update public.tasks set status = 'next', claimed_by = null, claim_expires = null
    where id = tid and status <> 'next' and claimed_by = 'selftest';
  insert into public.bots (name, platform, role, lane_projects)
  values ('selftest', 'system', 'worker', array[pid])
  on conflict (name) do update set paused = false, lane_projects = array[pid]
  returning id into bid;
  select * into b from public.bots where id = bid;
  begin
    perform public.claim_task(bid, tid);
    perform public.add_note(bid, tid, 'selftest ' || now()::text);
    perform public.release_task(bid, tid);
  exception when others then
    ok := false; msg := sqlerrm;
    update public.tasks set status = 'next', claimed_by = null, claim_expires = null where id = tid;
  end;
  perform public._log(b, 'selftest_run', tid, jsonb_build_object('ok', ok, 'message', msg));
  return jsonb_build_object('ok', ok, 'message', msg);
end $$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('add_note', 'read_memory', 'write_memory', 'run_selftest')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;
