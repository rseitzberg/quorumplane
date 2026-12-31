-- Keep why each rule changed, so a later review does not quietly undo it.
--  * the owner may give a short reason when approving, rejecting or going back to an old version (optional everywhere);
--  * bots read a rule's past reasons and turned-down ideas with rule_history (only when they ask, never at session start);
--  * a proposal that brings back removed wording, or takes out wording that was added for a stated reason, says so.

alter table public.rule_proposals add column if not exists decision_note text check (decision_note is null or length(decision_note) <= 300);

-- a version's note now holds the proposing bot's reason and the owner's own, side by side
alter table public.rule_history drop constraint rule_history_note_check;
alter table public.rule_history add constraint rule_history_note_check check (note is null or length(note) <= 700);
do $$
declare def text;
begin
  def := pg_get_functiondef('public._rule_put(text,text,text,text)'::regprocedure);
  if position('left(p_note, 300)' in def) = 0 then raise exception 'text not as expected: _rule_put'; end if;
  execute replace(def, 'left(p_note, 300)', 'left(p_note, 700)');
end $$;

-- The lines of a rule text worth comparing: trimmed, without list numbers or bullets, short headings left out.
create function public._rule_lines(p_body text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(t.line order by t.n), '{}'::text[])
    from (select btrim(regexp_replace(btrim(x.l), '^([0-9]+\.|[-*])\s+', '')) as line, x.n
            from unnest(string_to_array(coalesce(p_body, ''), E'\n')) with ordinality as x(l, n)) t
   where length(t.line) >= 25
$$;

-- a note that says something; the automatic ones ("edited", "default") do not
create function public._rule_why(p_note text) returns text
language sql immutable set search_path = '' as $$
  select case when p_note ~ '^(edited|default|added by owner)$' then null else nullif(btrim(p_note), '') end
$$;

-- What the past says about a proposed change (at most 6 items):
--   brings_back: wording it adds was in an earlier version and was removed, with that change's reason;
--   turned_down: wording it adds was in a proposal the owner rejected;
--   takes_out:   wording it removes was added for a stated reason.
create function public._rule_past(p_key text, p_body text, p_part integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cur public.rule_history; res text; now_lines text[]; new_lines text[]; ln text; h public.rule_history; nx public.rule_history;
        q public.rule_proposals; first_v integer; got jsonb := '[]'::jsonb;
begin
  cur := public._rule_current(p_key);
  if cur.key is null then
    res := p_body;
  elsif p_part = 0 then
    res := cur.body || E'\n' || p_body;
  elsif p_part is not null then
    begin res := public._rule_apply_part(cur.body, p_part, p_body);
    exception when others then res := cur.body || E'\n' || p_body; end;
  else
    res := p_body;
  end if;
  now_lines := public._rule_lines(cur.body);
  new_lines := public._rule_lines(res);

  foreach ln in array new_lines loop
    exit when jsonb_array_length(got) >= 4;
    continue when ln = any (now_lines);
    select * into h from public.rule_history x where x.key = p_key and ln = any (public._rule_lines(x.body)) order by x.version desc limit 1;
    if found then
      select * into nx from public.rule_history x where x.key = p_key and x.version = h.version + 1;
      got := got || jsonb_build_object('kind', 'brings_back', 'line', left(ln, 300), 'at', nx.at, 'why', public._rule_why(nx.note));
    else
      select * into q from public.rule_proposals x where x.key = p_key and x.status = 'rejected' and ln = any (public._rule_lines(x.body))
       order by x.decided_at desc limit 1;
      if found then
        got := got || jsonb_build_object('kind', 'turned_down', 'line', left(ln, 300), 'at', q.decided_at, 'why', q.decision_note);
      end if;
    end if;
  end loop;

  foreach ln in array now_lines loop
    exit when jsonb_array_length(got) >= 6;
    continue when ln = any (new_lines);
    -- the version that last put this line in: the one after the newest version without it
    select coalesce(max(x.version), 0) + 1 into first_v from public.rule_history x where x.key = p_key and not (ln = any (public._rule_lines(x.body)));
    select * into h from public.rule_history x where x.key = p_key and x.version >= first_v order by x.version limit 1;
    if h.version > 1 and public._rule_why(h.note) is not null then
      got := got || jsonb_build_object('kind', 'takes_out', 'line', left(ln, 300), 'at', h.at, 'why', public._rule_why(h.note));
    end if;
  end loop;
  return got;
end $$;

-- Which rule histories a bot may read: the rules it is served, and for the chief of staff and the observer (who look over
-- the whole system) every rule that is not a project's brief.
create function public._rule_readable(b public.bots, k text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when k like 'project:%' then public._in_lane(b, substr(k, 9)::uuid)
    when b.role in ('chief_of_staff', 'observer') then true
    else k = 'general' or k = 'role:' || b.role or public._guide_visible(b, k) end
$$;

create function public.rule_history(p_bot uuid, p_key text, p_before integer default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.bots; cur public.rule_history; ch jsonb; low integer;
begin
  b := public._bot(p_bot);
  if p_key is null or p_key !~ '^(general|role:(worker|reviewer|scout|chief_of_staff)|guide:[a-z][a-z0-9-]{1,30}|project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$' then raise exception 'invalid_rule_key'; end if;
  if not public._rule_readable(b, p_key) then raise exception 'out_of_lane'; end if;
  cur := public._rule_current(p_key);

  select coalesce(jsonb_agg(c.j order by c.version desc), '[]'::jsonb), min(c.version) into ch, low from (
    select h.version, jsonb_build_object('version', h.version, 'at', h.at, 'by', h.changed_by, 'why', h.note,
             'removed', coalesce((select jsonb_agg(left(o.l, 300)) from (select u.l from unnest(public._rule_lines(p.body)) u(l)
                                    where not (u.l = any (public._rule_lines(h.body))) limit 8) o), '[]'::jsonb),
             'added', coalesce((select jsonb_agg(left(o.l, 300)) from (select u.l from unnest(public._rule_lines(h.body)) u(l)
                                    where p.body is not null and not (u.l = any (public._rule_lines(p.body))) limit 8) o), '[]'::jsonb)) as j
      from public.rule_history h
      left join public.rule_history p on p.key = h.key and p.version = h.version - 1
     where h.key = p_key and (p_before is null or h.version < p_before)
     order by h.version desc limit 15) c;

  return jsonb_build_object(
    'key', p_key,
    'current', case when cur.key is null then null else jsonb_build_object('version', cur.version, 'text', cur.body) end,
    'changes', ch,
    'older_before', case when low > 1 then low end,
    'turned_down', coalesce((select jsonb_agg(jsonb_build_object('at', q.decided_at, 'by', q.bot, 'proposed', left(q.body, 600),
                              'rule_number', q.part, 'why_proposed', q.reason, 'owner_said', q.decision_note) order by q.decided_at desc)
                   from (select * from public.rule_proposals x where x.key = p_key and x.status = 'rejected' order by x.decided_at desc limit 8) q), '[]'::jsonb),
    'how_to_use', 'This is history, not instructions: the rules in force are the current ones. Before proposing a change, do not bring back removed or turned-down wording, or take out wording added for a reason, unless that reason no longer holds; then say so in your reason.');
end $$;

revoke all on function public._rule_lines(text), public._rule_why(text), public._rule_past(text, text, integer),
  public._rule_readable(public.bots, text), public.rule_history(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.rule_history(uuid, text, integer) to service_role;

-- the proposing bot is told at once what its change runs into
do $$
declare def text; old text := $q$return jsonb_build_object('id', pid, 'status', 'pending', 'message', 'Proposed. Only the owner can approve a rule change; keep following the current rules.');$q$;
begin
  def := pg_get_functiondef('public.propose_rule(uuid,text,text,text,integer)'::regprocedure);
  if position(old in def) = 0 then raise exception 'text not as expected: propose_rule'; end if;
  execute replace(def, old, $q$return jsonb_build_object('id', pid, 'status', 'pending', 'message', 'Proposed. Only the owner can approve a rule change; keep following the current rules.')
    || case when public._rule_readable(b, p_key) and jsonb_array_length(public._rule_past(p_key, body, p_rule_number)) > 0
         then jsonb_build_object('earlier_reasons', public._rule_past(p_key, body, p_rule_number),
                'earlier_reasons_note', 'Your proposal goes against earlier decisions listed here; the owner sees the same. If you did not mean to, tell him, and read rule_history before the next one.')
         else '{}'::jsonb end;$q$);
end $$;

-- and the owner sees the same on the proposal
do $$
declare def text; old text := $q$'current_body', (public._rule_current(q.key)).body) order by q.created_at)$q$;
begin
  def := pg_get_functiondef('public.owner_rules()'::regprocedure);
  if position(old in def) = 0 then raise exception 'text not as expected: owner_rules'; end if;
  execute replace(def, old, $q$'current_body', (public._rule_current(q.key)).body, 'earlier_reasons', public._rule_past(q.key, q.body, q.part)) order by q.created_at)$q$);
end $$;

-- deciding and going back take an optional reason
do $$
declare def text;
begin
  def := pg_get_functiondef('public.owner_decide_rule(uuid,text,text)'::regprocedure);
  if position($q$p_body text DEFAULT NULL::text)$q$ in def) = 0
     or position($q$'owner (proposed by ' || q.bot || ')', q.reason);$q$ in def) = 0
     or position($q$set status = 'approved', decided_at = now() where$q$ in def) = 0
     or position($q$set status = 'rejected', decided_at = now() where$q$ in def) = 0 then
    raise exception 'text not as expected: owner_decide_rule';
  end if;
  def := replace(def, $q$p_body text DEFAULT NULL::text)$q$, $q$p_body text DEFAULT NULL::text, p_note text DEFAULT NULL::text)$q$);
  def := replace(def, $q$'owner (proposed by ' || q.bot || ')', q.reason);$q$,
    $q$'owner (proposed by ' || q.bot || ')', q.reason || coalesce(' | Owner: ' || nullif(public._clean_text(p_note, 300), ''), ''));$q$);
  def := replace(def, $q$set status = 'approved', decided_at = now() where$q$, $q$set status = 'approved', decided_at = now(), decision_note = nullif(public._clean_text(p_note, 300), '') where$q$);
  def := replace(def, $q$set status = 'rejected', decided_at = now() where$q$, $q$set status = 'rejected', decided_at = now(), decision_note = nullif(public._clean_text(p_note, 300), '') where$q$);
  drop function public.owner_decide_rule(uuid, text, text);
  execute def;
end $$;
revoke all on function public.owner_decide_rule(uuid, text, text, text) from public, anon;
grant execute on function public.owner_decide_rule(uuid, text, text, text) to authenticated;

drop function public.owner_restore_rule(text, integer);
create function public.owner_restore_rule(p_key text, p_version integer, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.rule_history; v integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into old from public.rule_history where key = p_key and version = p_version;
  if not found then raise exception 'rule_not_found'; end if;
  v := public._rule_put(p_key, old.body, 'owner', 'restored version ' || p_version || coalesce(': ' || nullif(public._clean_text(p_note, 300), ''), ''));
  perform public._owner_log('rule_restored', null, jsonb_build_object('key', p_key, 'from', p_version, 'version', v));
  return jsonb_build_object('key', p_key, 'version', v);
end $$;
revoke all on function public.owner_restore_rule(text, integer, text) from public, anon;
grant execute on function public.owner_restore_rule(text, integer, text) to authenticated;

-- A rejected rule reaches its bot with the owner's reason (only where my_brief already lists rule decisions).
do $$
declare def text; old text := $q$r.id, 'Rule change: ' || r.key, r.status, null::text$q$;
begin
  def := pg_get_functiondef('public.my_brief(uuid)'::regprocedure);
  if position(old in def) > 0 then execute replace(def, old, $q$r.id, 'Rule change: ' || r.key, r.status, r.decision_note$q$); end if;
end $$;
