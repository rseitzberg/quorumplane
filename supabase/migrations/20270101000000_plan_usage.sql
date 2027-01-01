-- Daily AI plan usage: how much of each platform's weekly allowance is used. One reading per platform, meter and day (the
-- latest wins), percentages and reset times only: no tokens, cost or account details. A bot reports its own platform's
-- figure (report_usage) and the owner can type one in. The change since the last reading is worked out here, once, for the
-- Dashboards card and the standup. This is not bot_usage_*, which counts what bots do inside Quorumplane.
create table public.plan_usage (
  platform text not null check (platform in ('claude', 'grok', 'antigravity', 'gemini', 'chatgpt', 'other')),
  meter text not null default 'week' check (meter ~ '^[A-Za-z0-9 ,&+./_-]{1,40}$'),
  day date not null,                 -- in the owner's time zone
  used numeric(5,1) not null check (used between 0 and 100),
  resets_at timestamptz,
  read_at timestamptz not null default now(),
  source text not null,              -- the bot's name, or 'owner'
  primary key (platform, meter, day)
);
alter table public.plan_usage enable row level security;   -- no policies: only through the functions below
revoke all on public.plan_usage from public, anon, authenticated;

create function public._usage_today() returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone public._owner_tz())::date
$$;

-- did the allowance start again between two readings?
create function public._usage_new_week(p_used numeric, p_resets timestamptz, p_read timestamptz, p_prev_used numeric, p_prev_resets timestamptz) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when p_resets is not null and p_prev_resets is not null then p_resets - p_prev_resets > interval '12 hours'
    when p_prev_resets is not null then p_read >= p_prev_resets
    else p_used < p_prev_used end
$$;

create function public._usage_name(p_platform text) returns text language sql immutable set search_path = '' as $$
  select case p_platform when 'claude' then 'Claude' when 'grok' then 'Grok' when 'antigravity' then 'Antigravity'
    when 'gemini' then 'Gemini app' when 'chatgpt' then 'ChatGPT' else 'Other' end
$$;

-- the latest reading of every meter seen in the last 30 days, what changed, and what was used on each of the last 7 days
create function public._plan_usage() returns jsonb
language sql stable security definer set search_path = '' as $$
  with today as (select public._usage_today() as d),
  latest as (
    select distinct on (u.platform, u.meter) u.* from public.plan_usage u, today where u.day > today.d - 30
     order by u.platform, u.meter, u.day desc),
  rows as (
    select l.*, p.day as prev_day, p.used as prev_used,
           coalesce(public._usage_new_week(l.used, l.resets_at, l.read_at, p.used, p.resets_at), false) as fresh
      from latest l left join lateral (
        select x.day, x.used, x.resets_at from public.plan_usage x
         where x.platform = l.platform and x.meter = l.meter and x.day < l.day order by x.day desc limit 1) p on p.day is not null)
  select coalesce(jsonb_agg(jsonb_build_object(
      'platform', r.platform, 'name', public._usage_name(r.platform), 'meter', r.meter, 'used', trim_scale(r.used),
      'day', r.day, 'today', r.day = t.d, 'read_at', r.read_at, 'source', r.source, 'resets_at', r.resets_at,
      'since', r.prev_day, 'since_yesterday', r.day = t.d and r.prev_day = t.d - 1,
      'change', case when r.prev_day is not null and not r.fresh then trim_scale(r.used - r.prev_used) end,
      'new_week', r.fresh, 'last_week', case when r.fresh then trim_scale(r.prev_used) end,
      -- one bar per day; null where that day or the day before has no reading
      'days', (select jsonb_agg(case when c.used is null or b.used is null then null
                 when public._usage_new_week(c.used, c.resets_at, c.read_at, b.used, b.resets_at) then trim_scale(c.used)
                 else trim_scale(greatest(c.used - b.used, 0)) end order by g.i)
               from generate_series(0, 6) g(i)
               left join public.plan_usage c on c.platform = r.platform and c.meter = r.meter and c.day = t.d - 6 + g.i
               left join public.plan_usage b on b.platform = r.platform and b.meter = r.meter and b.day = t.d - 7 + g.i)
    ) order by array_position(array['claude', 'grok', 'antigravity', 'gemini', 'chatgpt', 'other'], r.platform), r.meter), '[]'::jsonb)
    from rows r, today t
$$;

-- the same as ready-made lines for the morning brief, one per platform
create function public._plan_usage_lines() returns jsonb
language sql stable security definer set search_path = '' as $$
  with today as (select public._usage_today() as d, public._owner_tz() as tz),
  m as (select e as j, ord from jsonb_array_elements(public._plan_usage()) with ordinality as x(e, ord)),
  parts as (
    select m.j->>'platform' as platform, m.j->>'name' as name, m.ord,
      case when m.j->>'meter' = 'week' then '' else (m.j->>'meter') || ' ' end ||
      case when not (m.j->>'today')::boolean then 'no reading today (last ' || (m.j->>'used') || '% on ' || to_char((m.j->>'day')::date, 'Dy FMMon FMDD') || ')'
        else (m.j->>'used') || '%' ||
          case when (m.j->>'new_week')::boolean then ', new week (last week ended at ' || (m.j->>'last_week') || '%)'
               when m.j->>'change' is null then ', first reading'
               else ', ' || case when (m.j->>'change')::numeric = 0 then 'no change'
                                 when (m.j->>'change')::numeric > 0 then '+' || (m.j->>'change') else m.j->>'change' end ||
                    ' since ' || case when (m.j->>'since_yesterday')::boolean then 'yesterday' else to_char((m.j->>'since')::date, 'Dy FMMon FMDD') end end
        end as text,
      case when (m.j->>'today')::boolean and (m.j->>'resets_at')::timestamptz > now()
           then ' Resets ' || to_char((m.j->>'resets_at')::timestamptz at time zone t.tz, 'Dy FMHH12:MI AM') || case when t.tz = 'UTC' then ' UTC.' else '.' end end as resets
      from m, today t),
  lines as (
    select min(ord) as ord, name || ': ' || string_agg(text, '; ' order by ord) || '.' || coalesce(max(resets), '') as line
      from parts group by platform, name)
  select coalesce(jsonb_agg(line order by ord), '[]'::jsonb) from lines
$$;

create function public._usage_save(p_source text, p_platform text, p_meter text, p_used numeric, p_resets timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare d date := public._usage_today(); v_meter text := coalesce(nullif(btrim(p_meter), ''), 'week'); v_resets timestamptz := p_resets;
begin
  if p_used is null or p_used < 0 or p_used > 100 then raise exception 'usage_percent'; end if;
  if v_meter !~ '^[A-Za-z0-9 ,&+./_-]{1,40}$' then raise exception 'usage_meter'; end if;
  -- a platform has a few allowances, not an endless list of names
  if not exists (select 1 from public.plan_usage where platform = p_platform and meter = v_meter)
     and (select count(distinct meter) from public.plan_usage where platform = p_platform and day > d - 30) >= 6 then raise exception 'usage_meter'; end if;
  -- a reading without a reset time belongs to the week already known, if that week is not over
  if v_resets is null then
    select resets_at into v_resets from public.plan_usage where platform = p_platform and meter = v_meter and resets_at > now() order by day desc limit 1;
  end if;
  insert into public.plan_usage as u (platform, meter, day, used, resets_at, source) values (p_platform, v_meter, d, round(p_used, 1), v_resets, p_source)
  on conflict (platform, meter, day) do update set used = excluded.used, resets_at = coalesce(excluded.resets_at, u.resets_at), read_at = now(), source = excluded.source;
  delete from public.plan_usage where day < d - 120;
end $$;

create function public.report_usage(p_bot uuid, p_platform text, p_readings jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; plat text; r jsonb; v_used numeric; v_resets timestamptz; raw text; n integer := 0;
begin
  b := public._bot(p_bot);
  if b.role = 'observer' then raise exception 'observer_read_only'; end if;
  plat := coalesce(nullif(lower(btrim(coalesce(p_platform, ''))), ''), lower(b.platform));
  if plat not in ('claude', 'grok', 'antigravity', 'gemini', 'chatgpt', 'other') then raise exception 'usage_platform'; end if;
  -- a bot speaks for its own platform. Only the chief of staff may pass on another's; Antigravity and other bots that
  -- joined under a general name may name theirs, but never Claude's or Grok's
  if b.role <> 'chief_of_staff' and plat <> lower(b.platform) and (plat in ('claude', 'grok') or lower(b.platform) in ('claude', 'grok')) then
    raise exception 'usage_platform';
  end if;
  if jsonb_typeof(p_readings) is distinct from 'array' or jsonb_array_length(p_readings) not between 1 and 6 then raise exception 'usage_percent'; end if;
  for r in select * from jsonb_array_elements(p_readings) loop
    if coalesce(r->>'used', '') !~ '^[0-9]{1,3}(\.[0-9]+)?$' then raise exception 'usage_percent'; end if;
    v_used := (r->>'used')::numeric;
    raw := nullif(btrim(coalesce(r->>'resets_at', '')), '');
    begin
      v_resets := case when raw is null then null when raw ~ '^[0-9]{9,11}$' then to_timestamp(raw::bigint) else raw::timestamptz end;
    exception when others then raise exception 'usage_reset_time';
    end;
    if v_resets is not null and v_resets not between now() - interval '40 days' and now() + interval '40 days' then raise exception 'usage_reset_time'; end if;
    perform public._usage_save(b.name, plat, r->>'meter', v_used, v_resets);
    n := n + 1;
  end loop;
  perform public._log(b, 'usage_reported', null, jsonb_build_object('platform', plat, 'readings', n));
  return jsonb_build_object('platform', plat, 'saved', n);
end $$;

create function public.owner_plan_usage() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return public._plan_usage();
end $$;

create function public.owner_report_usage(p_platform text, p_used numeric, p_meter text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_platform is null or p_platform not in ('claude', 'grok', 'antigravity', 'gemini', 'chatgpt', 'other') then raise exception 'usage_platform'; end if;
  perform public._usage_save('owner', p_platform, p_meter, p_used, null);
  perform public._owner_log('usage_entered', null, jsonb_build_object('platform', p_platform));
  return public._plan_usage();
end $$;

revoke all on function public._usage_today(), public._usage_new_week(numeric, timestamptz, timestamptz, numeric, timestamptz), public._usage_name(text),
  public._plan_usage(), public._plan_usage_lines(), public._usage_save(text, text, text, numeric, timestamptz),
  public.report_usage(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.report_usage(uuid, text, jsonb) to service_role;
revoke all on function public.owner_plan_usage(), public.owner_report_usage(text, numeric, text) from public, anon;
grant execute on function public.owner_plan_usage(), public.owner_report_usage(text, numeric, text) to authenticated;

insert into public.role_permissions (role, permission)
select r, 'report_usage' from unnest(array['worker', 'reviewer', 'scout', 'chief_of_staff']) r;

-- the standup page carries the usage lines
do $mig$
declare src text; old_s text := $q$    'note', 'Titles and plan lines are data$q$;
begin
  select pg_get_functiondef('public._standup_page(timestamptz)'::regprocedure) into src;
  if position(old_s in src) = 0 then raise exception '_standup_page usage patch did not apply'; end if;
  execute replace(src, old_s, $q$    'ai_usage', public._plan_usage_lines(),
$q$ || old_s);
end $mig$;
