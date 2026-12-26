-- A chief of staff sorting a pile of new tasks (moving, assigning, deciding) made a hundred calls in an hour and nothing "finished",
-- so the over-normal warning fired. Sorting now counts as progress: at least 3 different tasks really changed (a new project, owner,
-- status or detail that task did not have before) in the last two hours. The same call repeated, or the same task changed back and
-- forth, adds nothing, and the repeat, refused, churn and rate checks are untouched, so a loop still alerts.
create table public.bot_usage_sorts (
  bot_id uuid not null references public.bots (id) on delete cascade,
  task_id uuid not null,
  key text not null,
  at timestamptz not null default now(),
  primary key (bot_id, task_id, key)
);
alter table public.bot_usage_sorts enable row level security;   -- no policies: only the usage functions read it
insert into public.deployment_settings (key, value) values ('usage_sort_progress', '3') on conflict (key) do nothing;

drop function public.usage_record(uuid, text, text, boolean, integer, integer, integer, integer, integer, integer, integer, integer, text);
create function public.usage_record(p_bot uuid, p_tool text, p_mode text, p_refused boolean, p_in integer, p_out integer,
  p_tasks integer default 0, p_notes integer default 0, p_entries integer default 0, p_finished integer default 0,
  p_claim integer default 0, p_release integer default 0, p_sig text default null,
  p_sort_task uuid default null, p_sort_key text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; h public.bot_usage_hourly; hr timestamptz := date_trunc('hour', now()); bkt timestamptz;
  streak integer; sign integer := 0; slide numeric; fam uuid[]; conn uuid; famslide numeric; has_kids boolean;
  v_lvl text := null; v_code text; v_msg text; ep public.bot_usage_episodes; epbot uuid; ping text := null; eid uuid;
  warn_lim integer; block_lim integer; norm numeric; fin2 integer; brake boolean; sorted2 integer;
begin
  select * into b from public.bots where id = p_bot;
  if not found then return null; end if;
  insert into public.bot_usage_hourly as u (bot_id, hour, calls, reads, changes, refused, bytes_in, bytes_out, tasks_added, notes_added, entries_added, finished, claims, releases)
  values (p_bot, hr, 1, case when p_mode = 'read' then 1 else 0 end, case when p_mode = 'read' then 0 else 1 end, case when p_refused then 1 else 0 end,
          greatest(coalesce(p_in, 0), 0), greatest(coalesce(p_out, 0), 0), p_tasks, p_notes, p_entries, p_finished, p_claim, p_release)
  on conflict (bot_id, hour) do update set calls = u.calls + 1, reads = u.reads + excluded.reads, changes = u.changes + excluded.changes,
    refused = u.refused + excluded.refused, bytes_in = u.bytes_in + excluded.bytes_in, bytes_out = u.bytes_out + excluded.bytes_out,
    tasks_added = u.tasks_added + excluded.tasks_added, notes_added = u.notes_added + excluded.notes_added, entries_added = u.entries_added + excluded.entries_added,
    finished = u.finished + excluded.finished, claims = u.claims + excluded.claims, releases = u.releases + excluded.releases
  returning * into h;
  insert into public.bot_usage_live as l (bot_id, refused_streak, last_call_at) values (p_bot, case when p_refused then 1 else 0 end, now())
  on conflict (bot_id) do update set refused_streak = case when p_refused then l.refused_streak + 1 else 0 end, last_call_at = now()
  returning refused_streak into streak;
  if p_sig is not null and p_tool <> 'heartbeat' then
    bkt := hr + (floor(extract(minute from now()) / 10) * interval '10 minutes');
    insert into public.bot_usage_sigs as s (bot_id, bucket, sig, action, n) values (p_bot, bkt, p_sig, left(p_tool, 60), 1)
    on conflict (bot_id, bucket, sig) do update set n = s.n + 1 returning n into sign;
  end if;
  -- Real sorting is progress: a task given a new project, owner, status or detail it did not have before counts once
  -- (the same change repeated, or flipped back and forth, never adds a second one).
  if p_sort_task is not null and p_sort_key is not null and not p_refused then
    insert into public.bot_usage_sorts (bot_id, task_id, key) values (p_bot, p_sort_task, left(p_sort_key, 64)) on conflict do nothing;
    delete from public.bot_usage_sorts where bot_id = p_bot and at < now() - interval '1 day';
  end if;
  brake := public._setting_int('usage_brake_on', 1) = 1;
  -- how busy: this bot alone, and its whole connection when it has project bots
  slide := public._calls_sliding(array[p_bot]);
  if b.role = 'chief_of_staff' then warn_lim := public._setting_int('usage_warn_chief', 300); block_lim := public._setting_int('usage_block_chief', 800);
  else warn_lim := public._setting_int('usage_warn_bot', 150); block_lim := public._setting_int('usage_block_bot', 400); end if;
  epbot := p_bot;
  if sign >= public._setting_int('usage_loop_block', 100) then v_lvl := 'block'; v_code := 'repeat';
    v_msg := 'It made the same request ' || sign || ' times in 10 minutes (' || left(p_tool, 40) || ').';
  elsif streak >= public._setting_int('usage_refused_block', 100) then v_lvl := 'block'; v_code := 'refused';
    v_msg := 'Its last ' || streak || ' calls in a row were refused.';
  elsif slide >= block_lim then v_lvl := 'block'; v_code := 'rate';
    v_msg := 'About ' || round(slide) || ' calls in the last hour, over the limit of ' || block_lim || '.';
  elsif sign >= public._setting_int('usage_loop_warn', 30) then v_lvl := 'warning'; v_code := 'repeat';
    v_msg := 'It made the same request ' || sign || ' times in 10 minutes (' || left(p_tool, 40) || ').';
  elsif streak >= public._setting_int('usage_refused_warn', 15) then v_lvl := 'warning'; v_code := 'refused';
    v_msg := 'Its last ' || streak || ' calls in a row were refused.';
  elsif h.claims >= 8 and h.releases >= 8 then v_lvl := 'warning'; v_code := 'churn';
    v_msg := 'It picked up and gave back tasks ' || h.claims || ' and ' || h.releases || ' times this hour.';
  elsif slide >= warn_lim then v_lvl := 'warning'; v_code := 'busy';
    v_msg := 'About ' || round(slide) || ' calls in the last hour, well above its warning level of ' || warn_lim || '.';
  elsif h.calls >= 100 then
    norm := public._normal_per_hour(p_bot);
    select coalesce(sum(finished), 0) into fin2 from public.bot_usage_hourly where bot_id = p_bot and hour >= hr - interval '1 hour';
    select count(distinct task_id) into sorted2 from public.bot_usage_sorts where bot_id = p_bot and at >= now() - interval '2 hours';
    if norm is not null and h.calls >= 5 * norm and fin2 = 0 and sorted2 < public._setting_int('usage_sort_progress', 3) then v_lvl := 'warning'; v_code := 'over_normal';
      v_msg := h.calls || ' calls this hour, over 5 times its normal ' || round(norm) || ', and nothing finished in the last two hours.'; end if;
  end if;
  -- the connection as a whole (a connection with project bots under it has its own, higher limit)
  conn := coalesce(b.parent_bot, b.id);
  select exists (select 1 from public.bots k where k.parent_bot = conn) into has_kids;
  if has_kids and (v_lvl is distinct from 'block') then
    select array_agg(id) into fam from public.bots where id = conn or parent_bot = conn;
    famslide := public._calls_sliding(fam);
    if famslide >= public._setting_int('usage_block_family', 1200) then v_lvl := 'block'; v_code := 'rate_family'; epbot := conn;
      v_msg := 'About ' || round(famslide) || ' calls in the last hour across the whole connection, over its limit of ' || public._setting_int('usage_block_family', 1200) || '.';
    elsif famslide >= public._setting_int('usage_warn_family', 500) and v_lvl is null then v_lvl := 'warning'; v_code := 'busy_family'; epbot := conn;
      v_msg := 'About ' || round(famslide) || ' calls in the last hour across the whole connection.';
    end if;
  end if;
  if v_lvl is null then return jsonb_build_object('ping', null); end if;
  if v_lvl = 'block' and not brake then v_lvl := 'warning'; end if;
  select * into ep from public.bot_usage_episodes where bot_id = epbot and ended_at is null for update;
  if not found then
    insert into public.bot_usage_episodes (bot_id, level, code, text, ask_deadline, blocked_until, ping_early_at, ping_block_at)
    values (epbot, v_lvl, v_code, v_msg, now() + make_interval(mins => public._setting_int('usage_ask_minutes', 15)),
            case when v_lvl = 'block' then now() + make_interval(mins => public._setting_int('usage_block_minutes', 30)) end,
            case when v_lvl = 'warning' then now() end, case when v_lvl = 'block' then now() end)
    returning id into eid;
    ping := case when v_lvl = 'block' then 'block' else 'early' end;
    perform public._log(b, case when v_lvl = 'block' then 'usage_blocked' else 'usage_warning' end, null, jsonb_build_object('episode', eid, 'code', v_code));
  else
    eid := ep.id;
    if v_lvl = 'block' and ep.level = 'warning' then
      update public.bot_usage_episodes set level = 'block', code = v_code, text = v_msg, last_seen_at = now(), blocked_until = now() + make_interval(mins => public._setting_int('usage_block_minutes', 30)),
             ping_block_at = coalesce(ping_block_at, now()) where id = ep.id;
      if ep.ping_block_at is null then ping := 'block'; end if;
      perform public._log(b, 'usage_blocked', null, jsonb_build_object('episode', eid, 'code', v_code));
    elsif v_lvl = 'block' and ep.level = 'block' then
      update public.bot_usage_episodes set last_seen_at = now(), text = v_msg,
             blocked_until = case when ep.blocked_until is null or ep.blocked_until < now() then now() + make_interval(mins => public._setting_int('usage_block_minutes', 30)) else ep.blocked_until end where id = ep.id;
    else
      update public.bot_usage_episodes set last_seen_at = now(), text = case when ep.level = 'warning' then v_msg else ep.text end where id = ep.id;
    end if;
  end if;
  return jsonb_build_object('ping', ping, 'episode', eid);
exception when others then
  return null;
end $$;

revoke all on function public.usage_record(uuid, text, text, boolean, integer, integer, integer, integer, integer, integer, integer, integer, text, uuid, text) from public, anon, authenticated;
grant execute on function public.usage_record(uuid, text, text, boolean, integer, integer, integer, integer, integer, integer, integer, integer, text, uuid, text) to service_role;
