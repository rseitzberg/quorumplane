-- Hardening after the attack review of v0.6.0.
-- 1. Names and reasons shown to the owner lose invisible and direction-changing characters (look-alike names, hidden text).
create or replace function public._clean_text(p_text text, p_max integer) returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(p_text, ''), '[[:cntrl:]<>`]', ' ', 'g'),
    E'[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B-\u200F\u2028-\u202F\u205F-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF9-\uFFFB]', ' ', 'g'),
    '\s+', ' ', 'g')), p_max)
$$;
-- 2. Bot-proposed rule text is cleaned like a brief, a bot has at most 5 proposals waiting (30 in all), and the key is a real id.
create or replace function public.propose_rule(p_bot uuid, p_key text, p_body text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; body text; why text; cur public.rule_history; pid uuid;
begin
  b := public._bot(p_bot);
  if p_key is null or p_key !~ '^(general|role:(worker|reviewer|scout|chief_of_staff)|project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$' then raise exception 'invalid_rule_key'; end if;
  if p_key like 'project:%' and not public._in_lane(b, substr(p_key, 9)::uuid) then raise exception 'out_of_lane'; end if;
  body := public._clean_block(p_body, 4000);
  why := public._clean_text(p_reason, 300);
  if length(body) < 1 or length(body) > 4000 then raise exception 'note_size'; end if;
  if length(why) < 5 or length(why) > 300 then raise exception 'note_required'; end if;
  if (select count(*) from public.rule_proposals where status = 'pending') >= 30
     or (select count(*) from public.rule_proposals where status = 'pending' and bot = b.name) >= 5 then raise exception 'too_many_proposals'; end if;
  cur := public._rule_current(p_key);
  insert into public.rule_proposals (key, body, reason, bot, base_version) values (p_key, body, why, b.name, coalesce(cur.version, 0)) returning id into pid;
  perform public._log(b, 'rule_proposed', null, jsonb_build_object('proposal', pid, 'key', p_key));
  return jsonb_build_object('id', pid, 'status', 'pending', 'message', 'Proposed. Only the owner can approve a rule change; keep following the current rules.');
end $$;

-- 3. A join never replaces a project's approved brief; new text for an existing brief waits as a proposal.
create or replace function public.owner_decide_join(p_id uuid, p_decision text, p_bot_name text default null,
                                         p_project uuid default null, p_link_bot uuid default null, p_brief text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.join_requests; pr public.projects; sb public.bots; nm text; made jsonb; br text; cur public.rule_history;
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
  -- the project's brief: what the owner approved on the card (edited or not); only when it adds or changes something
  br := nullif(public._clean_block(coalesce(p_brief, r.brief), 4000), '');
  cur := public._rule_current('project:' || pr.id);
  if br is not null and cur.key is null then
    perform public._rule_put('project:' || pr.id, br, 'owner (join)', 'brief approved with the join');
  elsif br is not null and cur.body is distinct from br then
    -- the project already has an approved brief: a join never replaces it; the new text waits as a proposal on the Rules screen
    insert into public.rule_proposals (key, body, reason, bot, base_version)
    select 'project:' || pr.id, br, 'Brief sent with a join request; project already has a brief', (select c.name from public.bots c where c.id = r.connection_id), cur.version
     where (select count(*) from public.rule_proposals where status = 'pending') < 30;
  end if;
  update public.join_requests set status = 'approved', project_id = pr.id, sub_bot_id = sb.id, decided_at = now() where id = p_id;
  perform public._owner_log('join_approved', null, jsonb_build_object('request', p_id, 'project', pr.id, 'bot', sb.id));
  return jsonb_build_object('id', p_id, 'status', 'approved', 'project', pr.name, 'bot', sb.name);
end $$;
