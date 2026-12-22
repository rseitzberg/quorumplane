-- Simple project setup: a Claude project asks to join, Robert taps Approve once.
-- The project calls request_to_join(project_name, purpose) as its connection. The project bot's name is derived from
-- the project name the same way every time, so any later chat finds the same answer with nothing stored on the
-- bot's side. Until Robert approves, the only thing a project can do is ask again and be told it is waiting.
-- Names and purposes are untrusted text: cleaned, length-limited, shown escaped, and never sent to the ping.

create table public.join_requests (
  id            uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.bots (id) on delete cascade,
  project_name  text not null check (length(project_name) between 2 and 80),
  norm_name     text not null,
  bot_name      text not null check (bot_name ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  purpose       text check (purpose is null or length(purpose) <= 200),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  project_id    uuid references public.projects (id) on delete set null,
  sub_bot_id    uuid references public.bots (id) on delete set null,
  created_at    timestamptz not null default now(),
  decided_at    timestamptz,
  unique (connection_id, norm_name),
  unique (connection_id, bot_name)
);
alter table public.join_requests enable row level security;
create policy owner_read_join on public.join_requests for select to authenticated using (public.is_owner());
grant select on public.join_requests to authenticated;

create function public._clean_text(p_text text, p_max integer) returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(regexp_replace(coalesce(p_text, ''), '[[:cntrl:]<>`]', ' ', 'g'), '\s+', ' ', 'g')), p_max)
$$;

create function public._join_slug(p_text text) returns text
language sql immutable set search_path = '' as $$
  select nullif(btrim(left(btrim(regexp_replace(lower(p_text), '[^a-z0-9]+', '-', 'g'), '-'), 40), '-'), '')
$$;

create function public.request_to_join(p_bot uuid, p_project_name text, p_purpose text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; nm text; norm text; slug text; pur text; r public.join_requests; sb text; i integer := 1; cand text;
begin
  b := public._bot(p_bot);
  if b.parent_bot is not null or b.role = 'chief_of_staff' or (b.oauth_client_id is null and b.token_hash is null) then
    raise exception 'invalid_connection';
  end if;
  nm := public._clean_text(p_project_name, 80);
  slug := public._join_slug(nm);
  if length(nm) < 2 or slug is null or length(slug) < 2 then raise exception 'invalid_project_name'; end if;
  if nm ~* 'recover' then raise exception 'name_refused'; end if;
  pur := nullif(public._clean_text(p_purpose, 200), '');
  norm := lower(nm);
  select * into r from public.join_requests where connection_id = b.id and norm_name = norm;
  if found then
    if r.status = 'approved' then
      select name into sb from public.bots where id = r.sub_bot_id and not paused;
      if sb is not null then
        return jsonb_build_object('status', 'approved', 'new', false, 'as', sb,
          'message', 'Approved. Add as: "' || sb || '" to every Quorumplane tool call in this project, and start with my_brief.');
      end if;
    elsif r.status = 'declined' then
      return jsonb_build_object('status', 'declined', 'new', false, 'message', 'The owner declined this project. Tell them and stop.');
    end if;
    return jsonb_build_object('status', 'pending', 'new', false,
      'message', 'Waiting for the owner to approve this project in the Quorumplane app. Do nothing else in Quorumplane yet; ask again in a later chat.');
  end if;
  if (select count(*) from public.join_requests where status = 'pending') >= 40
     or (select count(*) from public.join_requests where status = 'pending' and connection_id = b.id) >= 30 then
    raise exception 'too_many_requests';
  end if;
  cand := slug;
  while exists (select 1 from public.join_requests where connection_id = b.id and bot_name = cand) loop
    i := i + 1; cand := left(slug, 37) || '-' || i;
    if i > 9 then raise exception 'invalid_project_name'; end if;
  end loop;
  insert into public.join_requests (connection_id, project_name, norm_name, bot_name, purpose)
  values (b.id, nm, norm, cand, pur) returning * into r;
  perform public._log(b, 'join_requested', null, jsonb_build_object('request', r.id));
  return jsonb_build_object('status', 'pending', 'new', true,
    'message', 'Waiting for the owner to approve this project in the Quorumplane app. Do nothing else in Quorumplane yet; ask again in a later chat.');
end $$;

-- Pending requests for the app, with hints: an existing project of the same name (never a private one: that is reported
-- to the owner only, as a flag), the connection's own name, and its existing project bots.
create function public.owner_join_requests() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'project_name', r.project_name, 'purpose', r.purpose,
      'bot_name', r.bot_name, 'created_at', r.created_at, 'connection_id', r.connection_id,
      'connection', coalesce(c.display_name, c.name),
      'match_project_id', (select p.id from public.projects p where lower(p.name) = r.norm_name and not p.private limit 1),
      'private_match', exists (select 1 from public.projects p where lower(p.name) = r.norm_name and p.private))
      order by r.created_at)
    from public.join_requests r join public.bots c on c.id = r.connection_id where r.status = 'pending'), '[]'::jsonb);
end $$;

create function public.owner_decide_join(p_id uuid, p_decision text, p_bot_name text default null,
                                         p_project uuid default null, p_link_bot uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.join_requests; pid uuid; pr public.projects; sb public.bots; nm text; made jsonb;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into r from public.join_requests where id = p_id for update;
  if not found then raise exception 'request_not_found'; end if;
  if r.status <> 'pending' then raise exception 'already_decided'; end if;
  if p_decision = 'decline' then
    update public.join_requests set status = 'declined', decided_at = now() where id = p_id;
    perform public._owner_log('join_declined', null, jsonb_build_object('request', p_id));
    return jsonb_build_object('id', p_id, 'status', 'declined');
  elsif p_decision <> 'approve' then
    raise exception 'status_path_refused';
  end if;
  -- the project: the chosen one, an existing one with the same name, or a new one
  if p_project is not null then
    select * into pr from public.projects where id = p_project;
    if not found then raise exception 'project_not_found'; end if;
  else
    select * into pr from public.projects where lower(name) = r.norm_name and not private limit 1;
    if not found then
      if exists (select 1 from public.projects where lower(name) = r.norm_name) then raise exception 'matches_private_project'; end if;
      insert into public.projects (name) values (r.project_name) returning * into pr;
    end if;
  end if;
  if pr.private or pr.name ~* 'recover' then raise exception 'name_refused'; end if;
  -- the project bot: an existing one of this connection, or a new one
  if p_link_bot is not null then
    select * into sb from public.bots where id = p_link_bot and parent_bot = r.connection_id;
    if not found then raise exception 'invalid_connection'; end if;
  else
    nm := coalesce(nullif(btrim(p_bot_name), ''), r.bot_name);
    select * into sb from public.bots where name = nm and parent_bot = r.connection_id;
    if not found then
      made := public._add_sub_bot('owner', r.connection_id, nm, 'worker', array[pr.id]);
      select * into sb from public.bots where id = (made->>'id')::uuid;
    end if;
  end if;
  if not (pr.id = any (sb.lane_projects)) then
    update public.bots set lane_projects = lane_projects || pr.id where id = sb.id;
  end if;
  update public.join_requests set status = 'approved', project_id = pr.id, sub_bot_id = sb.id, decided_at = now() where id = p_id;
  perform public._owner_log('join_approved', null, jsonb_build_object('request', p_id, 'project', pr.id, 'bot', sb.id));
  return jsonb_build_object('id', p_id, 'status', 'approved', 'project', pr.name, 'bot', sb.name);
end $$;

revoke all on function public.request_to_join(uuid, text, text), public._clean_text(text, integer), public._join_slug(text),
  public.owner_join_requests(), public.owner_decide_join(uuid, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.request_to_join(uuid, text, text) to service_role;
grant execute on function public.owner_join_requests(), public.owner_decide_join(uuid, text, text, uuid, uuid) to authenticated;
