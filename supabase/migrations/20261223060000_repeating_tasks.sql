-- Repeating tasks (the owner's personal tasks): a rule and a mode instead of five fixed choices.
--  * tasks.repeat_rule: {unit: day|week|month|year, interval, weekdays (for week, 1 = Monday), anchor (the fixed first date)}
--    tasks.repeat_mode: 'schedule' (fixed dates counted from the anchor) or 'after_done' (a set time after finishing).
--    The old text column `repeat` stays as a short label (daily, weekdays, weekly, monthly, yearly, custom) and is kept in
--    step by a trigger, so older screens keep working and either column can be written.
--  * owner_complete_task(p_id, p_answer, p_today): the owner's local day comes from the app. There is always one open copy;
--    its next date is the first date after BOTH today and the current due date; returns next_due, skipped and a version.
--  * owner_skip_task, owner_stop_repeat, owner_next_due (for the "Next: ..." preview), owner_undo_complete refuses when the
--    task changed after it was finished.

alter table public.tasks
  add column repeat_rule jsonb, add column repeat_mode text check (repeat_mode is null or repeat_mode in ('schedule', 'after_done')),
  add column finish_version timestamptz, add column prev_completed timestamptz;
alter table public.tasks drop constraint if exists tasks_repeat_check;
alter table public.tasks add constraint tasks_repeat_check check (repeat is null or repeat in ('daily', 'weekdays', 'weekly', 'monthly', 'yearly', 'custom'));

create function public._rule_valid(p_rule jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p_rule is not null and jsonb_typeof(p_rule) = 'object'
     and p_rule->>'unit' in ('day', 'week', 'month', 'year')
     and (p_rule->>'interval') ~ '^[0-9]{1,3}$' and (p_rule->>'interval')::int between 1 and 365
     and (p_rule->>'anchor') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     and (p_rule->'weekdays' is null or (jsonb_typeof(p_rule->'weekdays') = 'array' and jsonb_array_length(p_rule->'weekdays') between 1 and 7
          and not exists (select 1 from jsonb_array_elements_text(p_rule->'weekdays') w where w !~ '^[1-7]$')))
$$;
revoke all on function public._rule_valid(jsonb) from public, anon, authenticated;

-- the first date on the rule strictly after p_x (dates are counted from the anchor)
create function public._rule_after(p_rule jsonb, p_x date) returns date
language plpgsql immutable set search_path = '' as $$
declare u text := p_rule->>'unit'; n integer := (p_rule->>'interval')::int; a date := (p_rule->>'anchor')::date;
        wk integer[]; m0 date; d date; i integer; k integer; step integer; base date; ad integer; cm date; dim integer; cand date; mdiff integer;
begin
  if u = 'day' then
    if p_x < a then return a; end if;
    return a + ((p_x - a) / n + 1) * n;
  elsif u = 'week' then
    select coalesce(array_agg(w::int), array[extract(isodow from a)::int]) into wk from jsonb_array_elements_text(coalesce(p_rule->'weekdays', '[]'::jsonb)) w;
    m0 := a - (extract(isodow from a)::int - 1);
    d := greatest(p_x + 1, a);
    for i in 0 .. 7 * n * 2 + 14 loop
      if ((d - m0) / 7) % n = 0 and extract(isodow from d)::int = any (wk) then return d; end if;
      d := d + 1;
    end loop;
    raise exception 'repeat_rule_invalid';
  else
    step := n * case u when 'year' then 12 else 1 end;
    ad := extract(day from a)::int;
    base := date_trunc('month', a)::date;
    mdiff := (extract(year from p_x)::int * 12 + extract(month from p_x)::int) - (extract(year from base)::int * 12 + extract(month from base)::int);
    k := greatest(0, mdiff / step - 1);
    for i in 0 .. 5000 loop
      cm := (base + make_interval(months => k * step))::date;
      dim := extract(day from (cm + interval '1 month' - interval '1 day'))::int;
      cand := cm + (least(ad, dim) - 1);
      if cand > p_x then return cand; end if;
      k := k + 1;
    end loop;
    raise exception 'repeat_rule_invalid';
  end if;
end $$;
revoke all on function public._rule_after(jsonb, date) from public, anon, authenticated;

-- next due date and how many dates were missed, for finishing or skipping on p_today
create function public._next_due(p_rule jsonb, p_mode text, p_due date, p_today date, out next_due date, out skipped integer)
language plpgsql immutable set search_path = '' as $$
declare x date := greatest(p_today, coalesce(p_due, p_today)); n integer := (p_rule->>'interval')::int; c date; nx date; i integer := 0;
begin
  if not public._rule_valid(p_rule) then raise exception 'repeat_rule_invalid'; end if;
  skipped := 0;
  if p_mode = 'after_done' then
    next_due := case p_rule->>'unit' when 'day' then x + n when 'week' then x + 7 * n
                 when 'month' then (x + make_interval(months => n))::date else (x + make_interval(months => 12 * n))::date end;
    return;
  end if;
  next_due := public._rule_after(p_rule, x);
  if p_due is not null and p_due < p_today then
    c := p_due;
    loop
      nx := public._rule_after(p_rule, c);
      exit when nx >= p_today or i > 3660;
      skipped := skipped + 1; i := i + 1; c := nx;
    end loop;
  end if;
end $$;
revoke all on function public._next_due(jsonb, text, date, date) from public, anon, authenticated;

create function public._rule_preset(p_rule jsonb) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_rule is null then null
    when p_rule->>'interval' <> '1' then 'custom'
    when p_rule->>'unit' = 'day' then 'daily'
    when p_rule->>'unit' = 'month' then 'monthly'
    when p_rule->>'unit' = 'year' then 'yearly'
    when p_rule->'weekdays' is null then 'weekly'
    when p_rule->'weekdays' = '[1,2,3,4,5]'::jsonb then 'weekdays'
    when jsonb_array_length(p_rule->'weekdays') = 1 then 'weekly'
    else 'custom' end
$$;
revoke all on function public._rule_preset(jsonb) from public, anon, authenticated;

create function public._preset_rule(p_repeat text, p_anchor date) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_repeat
    when 'daily' then jsonb_build_object('unit', 'day', 'interval', 1, 'anchor', p_anchor)
    when 'weekdays' then jsonb_build_object('unit', 'week', 'interval', 1, 'weekdays', '[1,2,3,4,5]'::jsonb, 'anchor', p_anchor)
    when 'weekly' then jsonb_build_object('unit', 'week', 'interval', 1, 'weekdays', jsonb_build_array(extract(isodow from p_anchor)::int), 'anchor', p_anchor)
    when 'monthly' then jsonb_build_object('unit', 'month', 'interval', 1, 'anchor', p_anchor)
    when 'yearly' then jsonb_build_object('unit', 'year', 'interval', 1, 'anchor', p_anchor) end
$$;
revoke all on function public._preset_rule(text, date) from public, anon, authenticated;

-- keep the label and the rule in step whichever one was written
create function public._tasks_repeat_sync() returns trigger
language plpgsql set search_path = '' as $$
declare anchor date := coalesce(new.due, current_date);
begin
  if tg_op = 'INSERT' or new.repeat_rule is distinct from old.repeat_rule then
    if new.repeat_rule is null then
      if tg_op = 'INSERT' and new.repeat is not null and new.repeat <> 'custom' then
        new.repeat_rule := public._preset_rule(new.repeat, anchor); new.repeat_mode := coalesce(new.repeat_mode, 'schedule');
      else new.repeat := null; new.repeat_mode := null; end if;
    else
      if new.repeat_rule ? 'anchor' = false then new.repeat_rule := new.repeat_rule || jsonb_build_object('anchor', anchor); end if;
      if not public._rule_valid(new.repeat_rule) then raise exception 'repeat_rule_invalid'; end if;
      new.repeat := public._rule_preset(new.repeat_rule); new.repeat_mode := coalesce(new.repeat_mode, 'schedule');
    end if;
  elsif new.repeat is distinct from old.repeat then
    if new.repeat is null then new.repeat_rule := null; new.repeat_mode := null;
    elsif new.repeat <> 'custom' then new.repeat_rule := public._preset_rule(new.repeat, anchor); new.repeat_mode := coalesce(new.repeat_mode, 'schedule'); end if;
  end if;
  if new.repeat_rule is not null and (new.level <> 'personal' or new.owner <> 'robert') then raise exception 'repeat_personal_only'; end if;
  return new;
end $$;
create trigger tasks_repeat_sync before insert or update of repeat, repeat_rule, repeat_mode on public.tasks
  for each row execute function public._tasks_repeat_sync();

-- existing repeating tasks get their rule
update public.tasks set repeat_rule = public._preset_rule(repeat, coalesce(due, current_date)), repeat_mode = 'schedule' where repeat is not null and repeat_rule is null;

do $mig$
declare src text; b1 integer; b2 integer;
begin
  -- the owner can set the rule and mode with the other fields
  select pg_get_functiondef('public.owner_update_task(uuid, jsonb)'::regprocedure) into src;
  src := replace(src, $q$    repeat = case when p_changes ? 'repeat' then nullif(p_changes->>'repeat', '') else repeat end,$q$,
    $q$    repeat = case when p_changes ? 'repeat' then nullif(p_changes->>'repeat', '') else repeat end,
    repeat_rule = case when p_changes ? 'repeat_rule' then nullif(p_changes->'repeat_rule', 'null'::jsonb) else repeat_rule end,
    repeat_mode = case when p_changes ? 'repeat_mode' then nullif(p_changes->>'repeat_mode', '') else repeat_mode end,$q$);
  if src not like '%repeat_rule = case%' then raise exception 'owner_update_task text not as expected'; end if;
  execute src;

  -- finishing
  select pg_get_functiondef('public.owner_complete_task(uuid, text)'::regprocedure) into src;
  src := replace(src, 'public.owner_complete_task(p_id uuid, p_answer text DEFAULT NULL::text)', 'public.owner_complete_task(p_id uuid, p_answer text DEFAULT NULL::text, p_today date DEFAULT NULL::date)');
  src := replace(src, 'declare t public.tasks; nd date;', 'declare t public.tasks; nd date; sk integer; v timestamptz := clock_timestamp(); today date := coalesce(p_today, (now() at time zone ''utc'')::date);');
  b1 := position('  if t.repeat is not null then' in src);
  b2 := position('  update public.tasks set prev_status = t.status, status = ''done''' in src);
  if b1 = 0 or b2 = 0 or b2 < b1 then raise exception 'owner_complete_task text not as expected'; end if;
  src := left(src, b1 - 1) || $q$  if t.repeat_rule is not null then
    select n.next_due, n.skipped into nd, sk from public._next_due(t.repeat_rule, coalesce(t.repeat_mode, 'schedule'), t.due, today) n;
    update public.tasks set prev_due = t.due, prev_status = t.status, prev_completed = t.completed_at, due = nd, completed_at = v,
           status = case when t.status in ('review', 'waiting', 'blocked', 'inbox') then 'next' else t.status end, needs_human = false,
           updated_at = v, finish_version = v where id = p_id;
    perform public._owner_log('owner_task_done', p_id, jsonb_build_object('repeats', true, 'prev_due', t.due, 'prev_status', t.status, 'next_due', nd, 'skipped', sk));
    return jsonb_build_object('id', p_id, 'status', t.status, 'next_due', nd, 'skipped', sk, 'version', (select finish_version from public.tasks where id = p_id));
  end if;
$q$ || substr(src, b2);
  execute src;
end $mig$;
drop function public.owner_complete_task(uuid, text);
revoke all on function public.owner_complete_task(uuid, text, date) from public, anon;
grant execute on function public.owner_complete_task(uuid, text, date) to authenticated;

-- Skip this one: the same two rules as finishing, without recording a completion
create function public.owner_skip_task(p_id uuid, p_today date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; nd date; sk integer; v timestamptz := clock_timestamp(); today date := coalesce(p_today, (now() at time zone 'utc')::date);
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into t from public.tasks where id = p_id for update;
  if not found then raise exception 'task_not_found'; end if;
  if t.repeat_rule is null then raise exception 'not_repeating'; end if;
  select n.next_due, n.skipped into nd, sk from public._next_due(t.repeat_rule, coalesce(t.repeat_mode, 'schedule'), t.due, today) n;
  update public.tasks set prev_due = t.due, prev_status = t.status, prev_completed = t.completed_at, due = nd, updated_at = v, finish_version = v where id = p_id;
  perform public._owner_log('owner_task_skipped', p_id, jsonb_build_object('prev_due', t.due, 'next_due', nd, 'skipped', sk));
  return jsonb_build_object('id', p_id, 'status', t.status, 'next_due', nd, 'skipped', sk, 'version', (select finish_version from public.tasks where id = p_id));
end $$;
revoke all on function public.owner_skip_task(uuid, date) from public, anon;
grant execute on function public.owner_skip_task(uuid, date) to authenticated;

-- Stop repeating: the task keeps its date
create function public.owner_stop_repeat(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  update public.tasks set repeat_rule = null, updated_at = now() where id = p_id and repeat_rule is not null;
  if not found then raise exception 'not_repeating'; end if;
  perform public._owner_log('owner_task_edited', p_id, jsonb_build_object('fields', jsonb_build_array('repeat_stopped')));
  return jsonb_build_object('id', p_id);
end $$;
revoke all on function public.owner_stop_repeat(uuid) from public, anon;
grant execute on function public.owner_stop_repeat(uuid) to authenticated;

-- The "Next: ..." line while choosing a rule
create function public.owner_next_due(p_rule jsonb, p_mode text default 'schedule', p_due date default null, p_today date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nd date; sk integer; today date := coalesce(p_today, (now() at time zone 'utc')::date); r jsonb := p_rule;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if r is not null and not (r ? 'anchor') then r := r || jsonb_build_object('anchor', coalesce(p_due, today)); end if;
  select n.next_due, n.skipped into nd, sk from public._next_due(r, coalesce(p_mode, 'schedule'), p_due, today) n;
  return jsonb_build_object('next_due', nd, 'skipped', sk);
end $$;
revoke all on function public.owner_next_due(jsonb, text, date, date) from public, anon;
grant execute on function public.owner_next_due(jsonb, text, date, date) to authenticated;

-- Undo: only while the task has not changed since it was finished or skipped
do $mig$
declare src text;
begin
  select pg_get_functiondef('public.owner_undo_complete(uuid)'::regprocedure) into src;
  src := replace(src, 'public.owner_undo_complete(p_id uuid)', 'public.owner_undo_complete(p_id uuid, p_version timestamptz DEFAULT NULL::timestamptz)');
  src := replace(src, $q$  if t.repeat is not null and t.prev_due is not null then
    update public.tasks set due = prev_due, prev_due = null, completed_at = null, updated_at = now() where id = p_id;$q$,
    $q$  if t.repeat_rule is not null and t.finish_version is not null then
    if t.updated_at is distinct from t.finish_version or (p_version is not null and p_version is distinct from t.finish_version) then raise exception 'changed_since_finish'; end if;
    update public.tasks set due = prev_due, status = coalesce(prev_status, status), completed_at = prev_completed, prev_due = null, prev_completed = null,
           finish_version = null, updated_at = now() where id = p_id;$q$);
  if src not like '%changed_since_finish%' then raise exception 'owner_undo_complete text not as expected'; end if;
  execute src;
end $mig$;
drop function public.owner_undo_complete(uuid);
revoke all on function public.owner_undo_complete(uuid, timestamptz) from public, anon;
grant execute on function public.owner_undo_complete(uuid, timestamptz) to authenticated;
