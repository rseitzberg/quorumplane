-- Long rules were cut to their first 300 characters, so a change further in showed the same text as removed and added.
-- Show the part around the first difference from the closest line on the other side.
create function public._rule_excerpt(ln text, others text[]) returns text
language plpgsql immutable set search_path = '' as $$
declare o text; same integer := 0; lo integer; hi integer; mid integer;
begin
  if length(ln) <= 300 then return ln; end if;
  foreach o in array coalesce(others, '{}'::text[]) loop
    lo := 0; hi := least(length(ln), length(o));
    while lo < hi loop
      mid := (lo + hi + 1) / 2;
      if left(ln, mid) = left(o, mid) then lo := mid; else hi := mid - 1; end if;
    end loop;
    same := greatest(same, lo);
  end loop;
  if same < 200 then return left(ln, 300) || '…'; end if;
  return '…' || substr(ln, same - 79, 300) || case when length(ln) > same + 220 then '…' else '' end;
end $$;
revoke all on function public._rule_excerpt(text, text[]) from public, anon, authenticated;

create or replace function public._rule_past(p_key text, p_body text, p_part integer) returns jsonb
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
      got := got || jsonb_build_object('kind', 'brings_back', 'line', public._rule_excerpt(ln, now_lines), 'at', nx.at, 'why', public._rule_why(nx.note));
    else
      select * into q from public.rule_proposals x where x.key = p_key and x.status = 'rejected' and ln = any (public._rule_lines(x.body))
       order by x.decided_at desc limit 1;
      if found then
        got := got || jsonb_build_object('kind', 'turned_down', 'line', public._rule_excerpt(ln, now_lines), 'at', q.decided_at, 'why', q.decision_note);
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
      got := got || jsonb_build_object('kind', 'takes_out', 'line', public._rule_excerpt(ln, new_lines), 'at', h.at, 'why', public._rule_why(h.note));
    end if;
  end loop;
  return got;
end $$;

create or replace function public.rule_history(p_bot uuid, p_key text, p_before integer default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.bots; cur public.rule_history; ch jsonb; low integer;
begin
  b := public._bot(p_bot);
  if p_key is null or p_key !~ '^(general|role:(worker|reviewer|scout|chief_of_staff)|guide:[a-z][a-z0-9-]{1,30}|project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$' then raise exception 'invalid_rule_key'; end if;
  if not public._rule_readable(b, p_key) then raise exception 'out_of_lane'; end if;
  cur := public._rule_current(p_key);

  select coalesce(jsonb_agg(c.j order by c.version desc), '[]'::jsonb), min(c.version) into ch, low from (
    select h.version, jsonb_build_object('version', h.version, 'at', h.at, 'by', h.changed_by, 'why', h.note,
             'removed', coalesce((select jsonb_agg(public._rule_excerpt(o.l, public._rule_lines(h.body))) from (select u.l from unnest(public._rule_lines(p.body)) u(l)
                                    where not (u.l = any (public._rule_lines(h.body))) limit 8) o), '[]'::jsonb),
             'added', coalesce((select jsonb_agg(public._rule_excerpt(o.l, public._rule_lines(p.body))) from (select u.l from unnest(public._rule_lines(h.body)) u(l)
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
