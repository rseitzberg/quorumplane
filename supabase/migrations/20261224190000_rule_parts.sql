-- A bot can propose a change to ONE numbered rule of the general rules (rule_number and the new text of that rule), so it no longer has to send the whole
-- text (which is longer than a proposal may be). The change is applied to the current text when the owner approves, so it cannot bring back an older version.
-- A whole-text proposal written against an older version is refused at approval unless the owner has edited it.
alter table public.rule_proposals add column if not exists part integer check (part is null or (part between 1 and 99));

-- the line "N. text" of a general rule text, or null
create or replace function public._rule_part(p_body text, p_n integer) returns text language sql immutable set search_path = '' as $$
  select (regexp_match(p_body, '(?m)^' || p_n::text || E'\\. (.*)$'))[1]
$$;
-- the text with rule N replaced (or added as the next number)
create or replace function public._rule_apply_part(p_body text, p_n integer, p_text text) returns text language plpgsql immutable set search_path = '' as $$
declare lines text[] := string_to_array(p_body, E'\n'); i integer; hit boolean := false; top integer := 0; m text[];
begin
  for i in 1 .. coalesce(array_length(lines, 1), 0) loop
    m := regexp_match(lines[i], '^([0-9]+)\. ');
    if m is not null then
      top := greatest(top, m[1]::int);
      if m[1]::int = p_n then lines[i] := p_n::text || '. ' || btrim(p_text); hit := true; end if;
    end if;
  end loop;
  if not hit then
    if p_n <> top + 1 then raise exception 'rule_part_not_found'; end if;
    lines := lines || (p_n::text || '. ' || btrim(p_text));
  end if;
  return array_to_string(lines, E'\n');
end $$;
revoke all on function public._rule_part(text, integer), public._rule_apply_part(text, integer, text) from public, anon, authenticated;

drop function if exists public.propose_rule(uuid, text, text, text);
create function public.propose_rule(p_bot uuid, p_key text, p_body text, p_reason text, p_rule_number integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; body text; why text; cur public.rule_history; pid uuid; lim integer := case when p_rule_number is null then 6000 else 1500 end;
begin
  b := public._bot(p_bot);
  if p_key is null or p_key !~ '^(general|role:(worker|reviewer|scout|chief_of_staff)|project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$' then raise exception 'invalid_rule_key'; end if;
  if p_key like 'project:%' and not public._in_lane(b, substr(p_key, 9)::uuid) then raise exception 'out_of_lane'; end if;
  if p_rule_number is not null and (p_key <> 'general' or p_rule_number < 1 or p_rule_number > 99) then raise exception 'invalid_rule_key'; end if;
  body := public._clean_block(p_body, lim);
  why := public._clean_text(p_reason, 300);
  if length(body) < 1 or length(body) > lim then raise exception 'note_size'; end if;
  if p_rule_number is not null and body ~ E'\n' then raise exception 'note_size'; end if;     -- one numbered rule is one paragraph
  if length(why) < 5 or length(why) > 300 then raise exception 'note_required'; end if;
  if (select count(*) from public.rule_proposals where status = 'pending') >= 30
     or (select count(*) from public.rule_proposals where status = 'pending' and bot = b.name) >= 5 then raise exception 'too_many_proposals'; end if;
  cur := public._rule_current(p_key);
  if p_rule_number is not null and public._rule_part(cur.body, p_rule_number) is null and p_rule_number <> coalesce((select max((m)[1]::int) from regexp_matches(cur.body, '(?m)^([0-9]+)\. ', 'g') m), 0) + 1 then raise exception 'rule_part_not_found'; end if;
  insert into public.rule_proposals (key, body, reason, bot, base_version, part) values (p_key, body, why, b.name, coalesce(cur.version, 0), p_rule_number) returning id into pid;
  perform public._log(b, 'rule_proposed', null, jsonb_build_object('proposal', pid, 'key', p_key, 'rule_number', p_rule_number));
  return jsonb_build_object('id', pid, 'status', 'pending', 'message', 'Proposed. Only the owner can approve a rule change; keep following the current rules.');
end $$;
revoke all on function public.propose_rule(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.propose_rule(uuid, text, text, text, integer) to service_role;

create or replace function public.owner_decide_rule(p_id uuid, p_decision text, p_body text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.rule_proposals; v integer; cur public.rule_history; txt text;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into q from public.rule_proposals where id = p_id for update;
  if not found then raise exception 'proposal_not_found'; end if;
  if q.status <> 'pending' then raise exception 'already_decided'; end if;
  if p_decision = 'approve' then
    if q.key like 'project:%' and not exists (select 1 from public.projects where id = substr(q.key, 9)::uuid) then raise exception 'project_not_found'; end if;
    cur := public._rule_current(q.key);
    txt := coalesce(nullif(btrim(p_body), ''), q.body);
    if q.part is not null then
      txt := public._rule_apply_part(cur.body, q.part, txt);                 -- the one rule is put into the CURRENT text
    elsif coalesce(cur.version, 0) > q.base_version and txt = btrim(q.body) then
      raise exception 'proposal_out_of_date';                                   -- an older whole text would replace newer rules
    end if;
    v := public._rule_put(q.key, txt, 'owner (proposed by ' || q.bot || ')', q.reason);
    update public.rule_proposals set status = 'approved', decided_at = now() where id = p_id;
    perform public._owner_log('rule_approved', null, jsonb_build_object('proposal', p_id, 'key', q.key, 'version', v));
    return jsonb_build_object('id', p_id, 'status', 'approved', 'version', v);
  elsif p_decision = 'reject' then
    update public.rule_proposals set status = 'rejected', decided_at = now() where id = p_id;
    perform public._owner_log('rule_rejected', null, jsonb_build_object('proposal', p_id, 'key', q.key));
    return jsonb_build_object('id', p_id, 'status', 'rejected');
  end if;
  raise exception 'status_path_refused';
end $$;
revoke all on function public.owner_decide_rule(uuid, text, text) from public, anon;
grant execute on function public.owner_decide_rule(uuid, text, text) to authenticated;

-- the owner's rules screen also gets which numbered rule a proposal is for, and that rule's current text
do $mig$
declare src text;
begin
  select pg_get_functiondef(p.oid) into src from pg_proc p where p.proname = 'owner_rules' and p.pronamespace = 'public'::regnamespace;
  if position($q$'base_version', q.base_version,$q$ in src) = 0 then raise exception 'owner_rules patch did not apply'; end if;
  src := replace(src, $q$'base_version', q.base_version,$q$, $q$'base_version', q.base_version, 'part', q.part, 'current_part', case when q.part is null then null else public._rule_part((public._rule_current(q.key)).body, q.part) end,$q$);
  execute src;
end $mig$;
