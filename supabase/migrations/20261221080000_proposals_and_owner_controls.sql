-- Approvals: bots propose, only the signed-in owner decides, and only from the screen.
-- No tool exists for a bot to approve, reject or edit a decision.

create table public.proposals (
  id          uuid primary key default gen_random_uuid(),
  bot         text not null,
  title       text not null check (length(btrim(title)) between 1 and 120),
  body        text not null check (length(body) <= 4000),
  preview_url text check (preview_url is null or preview_url ~ '^https://'),
  kind        text not null default 'other'
              check (kind in ('purchase', 'publish', 'send', 'scope', 'release', 'other')),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decision_note text,
  created_at  timestamptz not null default now(),
  decided_at  timestamptz
);
alter table public.proposals enable row level security;
revoke all on public.proposals from anon, authenticated;
grant select on public.proposals to authenticated;
create policy owner_read_proposals on public.proposals for select to authenticated using (public.is_owner());

-- Bot tool: 3 proposals per bot per 24 hours.
create function public.submit_proposal(p_bot uuid, p_title text, p_body text, p_kind text default 'other',
                                       p_preview text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; made integer; pid uuid;
begin
  b := public._bot(p_bot);
  select count(*) into made from public.events
   where actor = b.name and kind = 'proposal' and at > now() - interval '24 hours';
  if made >= 3 then raise exception 'daily_cap_reached'; end if;
  insert into public.proposals (bot, title, body, kind, preview_url)
  values (b.name, p_title, coalesce(p_body, ''), coalesce(p_kind, 'other'), p_preview) returning id into pid;
  perform public._log(b, 'proposal', null, jsonb_build_object('proposal', pid, 'kind', p_kind));
  return jsonb_build_object('proposal', pid, 'status', 'pending');
end $$;

-- Owner-only controls, called from the screen with the owner's own login.
create function public.owner_decide_proposal(p_id uuid, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.proposals;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  update public.proposals set status = case when p_approve then 'approved' else 'rejected' end,
    decision_note = p_note, decided_at = now()
   where id = p_id and status = 'pending' returning * into p;
  if not found then raise exception 'not_pending'; end if;
  insert into public.events (actor, kind, payload)
  values ('owner', case when p_approve then 'proposal_approved' else 'proposal_rejected' end,
          jsonb_build_object('proposal', p_id, 'by', p.bot));
  return jsonb_build_object('id', p.id, 'status', p.status);
end $$;

create function public.owner_update_bot(p_target uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.bots; nrole text;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into t from public.bots where id = p_target;
  if not found then raise exception 'unknown_bot'; end if;
  nrole := coalesce(p_changes->>'role', t.role);
  if nrole not in ('worker', 'reviewer', 'chief_of_staff', 'scout') then raise exception 'status_path_refused'; end if;
  update public.bots set
    name = coalesce(nullif(btrim(p_changes->>'name'), ''), name),
    platform = coalesce(nullif(btrim(p_changes->>'platform'), ''), platform),
    role = nrole,
    lane_projects = case when p_changes ? 'lane_projects'
      then array(select v::uuid from jsonb_array_elements_text(p_changes->'lane_projects') v) else lane_projects end,
    unattended = coalesce((p_changes->>'unattended')::boolean, unattended),
    paused = coalesce((p_changes->>'paused')::boolean, paused)
  where id = t.id returning * into t;
  insert into public.events (actor, kind, payload)
  values ('owner', 'bot_updated', jsonb_build_object('bot', t.id, 'changes', p_changes));
  return jsonb_build_object('id', t.id, 'name', t.name, 'role', t.role, 'paused', t.paused);
end $$;

revoke all on function public.owner_decide_proposal(uuid, boolean, text), public.owner_update_bot(uuid, jsonb) from public, anon;
grant execute on function public.owner_decide_proposal(uuid, boolean, text), public.owner_update_bot(uuid, jsonb) to authenticated;
revoke all on function public.submit_proposal(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_proposal(uuid, text, text, text, text) to service_role;

-- Fix for the chief of staff tool: an empty lane list now clears the lane (it used to be ignored).
create or replace function public.update_bot(p_bot uuid, p_target uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.bots; t public.bots; nrole text;
begin
  me := public._cos(p_bot);
  select * into t from public.bots where id = p_target;
  if not found then raise exception 'unknown_bot'; end if;
  if t.role = 'chief_of_staff' and t.id <> me.id then raise exception 'status_path_refused'; end if;
  nrole := coalesce(p_changes->>'role', t.role);
  if nrole = 'chief_of_staff' and t.role <> 'chief_of_staff' then raise exception 'status_path_refused'; end if;
  if nrole not in ('worker', 'reviewer', 'chief_of_staff', 'scout') then raise exception 'status_path_refused'; end if;
  update public.bots set
    name = coalesce(nullif(btrim(p_changes->>'name'), ''), name),
    platform = coalesce(nullif(btrim(p_changes->>'platform'), ''), platform),
    model = coalesce(p_changes->>'model', model),
    role = nrole,
    lane_projects = case when p_changes ? 'lane_projects'
      then array(select v::uuid from jsonb_array_elements_text(p_changes->'lane_projects') v) else lane_projects end,
    unattended = coalesce((p_changes->>'unattended')::boolean, unattended),
    doing_cap = coalesce((p_changes->>'doing_cap')::int, doing_cap),
    daily_create_cap = coalesce((p_changes->>'daily_create_cap')::int, daily_create_cap)
  where id = t.id returning * into t;
  perform public._log(me, 'bot_updated', null, jsonb_build_object('bot', t.id, 'changes', p_changes));
  return jsonb_build_object('id', t.id, 'name', t.name, 'role', t.role, 'lane_projects', t.lane_projects,
    'unattended', t.unattended, 'paused', t.paused);
end $$;
