-- Sprints: the chief of staff proposes a sprint, the owner approves its scope, bots work it,
-- each files one report, and the owner closes it. Leftovers return to next.

create table public.sprints (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id),
  goal        text not null check (length(btrim(goal)) between 1 and 300),
  state       text not null default 'proposed'
              check (state in ('proposed', 'active', 'closed', 'rejected')),
  days        integer not null default 7 check (days between 1 and 14),
  starts_at   timestamptz,
  ends_at     timestamptz,
  retro       text,
  proposed_by text not null,
  created_at  timestamptz not null default now()
);
alter table public.sprints enable row level security;
revoke all on public.sprints from anon, authenticated;
grant select on public.sprints to authenticated;
create policy owner_read_sprints on public.sprints for select to authenticated using (public.is_owner());

create table public.sprint_reports (
  id         uuid primary key default gen_random_uuid(),
  sprint_id  uuid not null references public.sprints (id),
  bot        text not null,
  done       uuid[] not null default '{}',
  not_done   text,
  blocked    text,
  learned    text,
  proposed_next text,
  created_at timestamptz not null default now(),
  unique (sprint_id, bot)
);
alter table public.sprint_reports enable row level security;
revoke all on public.sprint_reports from anon, authenticated;
grant select on public.sprint_reports to authenticated;
create policy owner_read_reports on public.sprint_reports for select to authenticated using (public.is_owner());

alter table public.tasks add column sprint_id uuid references public.sprints (id);
alter table public.proposals add column sprint_id uuid references public.sprints (id);
alter table public.proposals drop constraint proposals_kind_check;
alter table public.proposals add constraint proposals_kind_check
  check (kind in ('purchase', 'publish', 'send', 'scope', 'release', 'sprint', 'other'));

-- Chief of staff: draft a sprint. 3 to 7 tasks, each with a done test. Nothing is claimable until approved.
create function public.propose_sprint(p_bot uuid, p_project uuid, p_goal text, p_days integer, p_tasks jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.bots; sid uuid; pid uuid; t jsonb; n integer; state text;
begin
  me := public._cos(p_bot);
  select projects.state into state from public.projects where id = p_project;
  if not found then raise exception 'task_not_found'; end if;
  if state <> 'focus' then raise exception 'not_focus_project'; end if;
  n := coalesce(jsonb_array_length(p_tasks), 0);
  if n < 3 or n > 7 then raise exception 'task_count'; end if;
  for t in select * from jsonb_array_elements(p_tasks) loop
    if coalesce(btrim(t->>'title'), '') = '' or coalesce(btrim(t->>'done_test'), '') = '' then
      raise exception 'done_test_required';
    end if;
  end loop;
  insert into public.sprints (project_id, goal, days, proposed_by)
  values (p_project, p_goal, coalesce(p_days, 7), me.name) returning id into sid;
  for t in select * from jsonb_array_elements(p_tasks) loop
    insert into public.tasks (project_id, title, details, kind, status, owner, done_test, sprint_id)
    values (p_project, left(t->>'title', 200), t->>'details', t->>'kind', 'someday', t->>'owner_bot', t->>'done_test', sid);
  end loop;
  insert into public.proposals (bot, title, body, kind, sprint_id)
  values (me.name, 'Sprint: ' || left(p_goal, 100),
          n || ' tasks over ' || coalesce(p_days, 7) || ' days. ' || left(p_goal, 300), 'sprint', sid)
  returning id into pid;
  perform public._log(me, 'sprint_proposed', null, jsonb_build_object('sprint', sid, 'proposal', pid));
  return jsonb_build_object('sprint', sid, 'proposal', pid, 'status', 'pending');
end $$;

-- Any bot: one report per bot per sprint.
create function public.submit_sprint_report(p_bot uuid, p_sprint uuid, p_done uuid[], p_not_done text,
  p_blocked text, p_learned text, p_next text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; s public.sprints;
begin
  b := public._bot(p_bot);
  select * into s from public.sprints where id = p_sprint and state in ('active', 'closed');
  if not found then raise exception 'task_not_found'; end if;
  begin
    insert into public.sprint_reports (sprint_id, bot, done, not_done, blocked, learned, proposed_next)
    values (p_sprint, b.name, coalesce(p_done, '{}'), left(p_not_done, 2000), left(p_blocked, 2000),
            left(p_learned, 2000), left(p_next, 2000));
  exception when unique_violation then raise exception 'report_already_filed';
  end;
  perform public._log(b, 'sprint_report', null, jsonb_build_object('sprint', p_sprint));
  return jsonb_build_object('sprint', p_sprint, 'status', 'filed');
end $$;

-- Owner decides a proposal; approving a sprint proposal activates its sprint.
create or replace function public.owner_decide_proposal(p_id uuid, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.proposals; active integer;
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
  update public.proposals set status = case when p_approve then 'approved' else 'rejected' end,
    decision_note = p_note, decided_at = now() where id = p_id returning * into p;
  insert into public.events (actor, kind, payload)
  values ('owner', case when p_approve then 'proposal_approved' else 'proposal_rejected' end,
          jsonb_build_object('proposal', p_id, 'by', p.bot));
  return jsonb_build_object('id', p.id, 'status', p.status);
end $$;

-- Owner closes a sprint with one retro line; unfinished tasks return to next.
create function public.owner_close_sprint(p_sprint uuid, p_retro text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare left_over integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  update public.sprints set state = 'closed', retro = left(p_retro, 500)
   where id = p_sprint and state = 'active';
  if not found then raise exception 'not_pending'; end if;
  update public.tasks set status = 'next', claimed_by = null, claim_expires = null, sprint_id = null, updated_at = now()
   where sprint_id = p_sprint and status not in ('done', 'dropped');
  get diagnostics left_over = row_count;
  insert into public.events (actor, kind, payload)
  values ('owner', 'sprint_closed', jsonb_build_object('sprint', p_sprint, 'retro', left(p_retro, 500), 'leftovers', left_over));
  return jsonb_build_object('sprint', p_sprint, 'leftovers', left_over);
end $$;

revoke all on function public.owner_decide_proposal(uuid, boolean, text), public.owner_close_sprint(uuid, text) from public, anon;
grant execute on function public.owner_decide_proposal(uuid, boolean, text), public.owner_close_sprint(uuid, text) to authenticated;
revoke all on function public.propose_sprint(uuid, uuid, text, integer, jsonb),
  public.submit_sprint_report(uuid, uuid, uuid[], text, text, text, text) from public, anon, authenticated;
grant execute on function public.propose_sprint(uuid, uuid, text, integer, jsonb),
  public.submit_sprint_report(uuid, uuid, uuid[], text, text, text, text) to service_role;
