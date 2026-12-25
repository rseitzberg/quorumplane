-- Two waits before a bot is started, set by the owner in Settings (one pair for all projects):
--   wait before starting: after work is assigned, how long to wait so that tasks arriving together start the bot once (0 = right away)
--   wait between starts:  the shortest time from one start of a bot to the next (0 = no wait). Work that arrives during this wait stays
--                         queued and starts the bot when it ends; nothing is dropped.
-- A bot is due when both waits have passed: queued_since + wait before, and last start + wait between. Before this, one 10 minute
-- "grouping" window (wake_group_seconds) was the only wait; it now becomes the wait before starting (new default 1 minute) and the
-- wait between starts takes the 10 minutes.
insert into public.deployment_settings (key, value) values ('wake_delay_seconds', '60'), ('wake_gap_seconds', '600'), ('wake_floor_seconds', '120') on conflict (key) do nothing;

create function public._wake_delay() returns integer language sql stable security definer set search_path = '' as $$
  select least(greatest(public._setting_int('wake_delay_seconds', 60), 0), 3600)
$$;
create function public._wake_gap() returns integer language sql stable security definer set search_path = '' as $$
  -- never less than the floor (2 minutes): "No wait" still keeps starts of one bot apart
  select greatest(least(greatest(public._setting_int('wake_gap_seconds', 600), 0), 14400), public._setting_int('wake_floor_seconds', 120))
$$;
revoke all on function public._wake_delay(), public._wake_gap() from public, anon, authenticated;

-- every function that read the old window now reads the wait before starting; wake_claim and the state shown to the owner also
-- hold a start until the wait between starts has passed
do $mig$
declare r record; src text;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prosrc like '%wake_group_seconds%' loop
    select pg_get_functiondef(r.sig) into src;
    src := replace(src, $q$public._setting_int('wake_group_seconds', 600)$q$, 'public._wake_delay()');
    src := replace(src, $q$'wake_group_seconds'$q$, $q$'wake_delay_seconds'$q$);
    if r.sig::text = 'wake_claim(integer)' then
      if position('bw.pending_since <= now() - make_interval(secs => win)' in src) = 0 then raise exception 'wake_claim patch did not apply'; end if;
      -- all projects together near Anthropic's limit of 100 API starts an hour for an account: hold (stays queued, starts later)
      if position('>= public._wake_global_cap() then continue; end if;' in src) = 0 then raise exception 'wake_claim hourly patch did not apply'; end if;
      src := replace(src, '>= public._wake_global_cap() then continue; end if;',
        $q$>= public._wake_global_cap() then continue; end if;
    if (select count(*) from public.wake_log l where l.at > now() - interval '1 hour' and l.ok is distinct from false) >= 90 then continue; end if;$q$);
      -- a bot started three times in a row without writing anything is stuck: say so once on the owner's list (the sweep keeps trying, one start a day)
      if position('empty_streak = streak where bot_id = r.bot_id;' in src) = 0 then raise exception 'wake_claim notice patch did not apply'; end if;
      src := replace(src, 'empty_streak = streak where bot_id = r.bot_id;',
        $q$empty_streak = streak where bot_id = r.bot_id;
    if streak >= 3 then
      perform public._wake_notice(b.id, 'Stuck: ' || coalesce(nullif(b.display_name, ''), b.name) || ' starts but does not pick up its work',
        coalesce(nullif(b.display_name, ''), b.name) || ' was started ' || streak || ' times in a row without doing anything, and its assigned task still waits. It is now started at most once a day. Check that its Claude project has the setup text with its name, or that the task is meant for it.');
    end if;$q$);
      src := replace(src, 'bw.pending_since <= now() - make_interval(secs => win)',
        $q$bw.pending_since <= now() - make_interval(secs => win) and (public._wake_gap() = 0 or bw.last_wake_at is null or bw.last_wake_at <= now() - make_interval(secs => public._wake_gap()))$q$);
    elsif r.sig::text = '_wake_state(uuid)' then
      if position('due_at := w.pending_since + make_interval(secs => win);' in src) = 0 then raise exception '_wake_state patch did not apply'; end if;
      if position('when glob >= gcap then ''global_cap''' in src) = 0 then raise exception '_wake_state hourly patch did not apply'; end if;
      src := replace(src, 'when glob >= gcap then ''global_cap''', 'when glob >= gcap then ''global_cap''
    when (select count(*) from public.wake_log l where l.at > now() - interval ''1 hour'' and l.ok is distinct from false) >= 90 then ''hourly_cap''');
      src := replace(src, 'due_at := w.pending_since + make_interval(secs => win);',
        $q$due_at := greatest(w.pending_since + make_interval(secs => win), case when public._wake_gap() = 0 then '-infinity'::timestamptz else coalesce(w.last_wake_at, '-infinity'::timestamptz) + make_interval(secs => public._wake_gap()) end);$q$);
    end if;
    execute src;
  end loop;
  -- the Settings read shows both waits
  select pg_get_functiondef('public.owner_wake_overview()'::regprocedure) into src;
  if position($q$jsonb_build_object('starts_limited', public._starts_limited(), 'total_cap'$q$ in src) = 0 then raise exception 'owner_wake_overview patch did not apply'; end if;
  src := replace(src, $q$jsonb_build_object('starts_limited', public._starts_limited(), 'total_cap'$q$,
                      $q$jsonb_build_object('wait_before', public._wake_delay(), 'wait_between', public._wake_gap(), 'starts_limited', public._starts_limited(), 'total_cap'$q$);
  execute src;
end $mig$;

create function public.owner_set_start_waits(p_before integer, p_between integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_before is null or p_before < 0 or p_before > 3600 or p_between is null or p_between < 0 or p_between > 14400 then raise exception 'wait_out_of_range'; end if;
  update public.deployment_settings set value = p_before::text where key = 'wake_delay_seconds';
  update public.deployment_settings set value = p_between::text where key = 'wake_gap_seconds';
  perform public._owner_log('owner_start_waits', null, jsonb_build_object('before', p_before, 'between', p_between));
  return jsonb_build_object('wait_before', p_before, 'wait_between', p_between);
end $$;
revoke all on function public.owner_set_start_waits(integer, integer) from public, anon;
grant execute on function public.owner_set_start_waits(integer, integer) to authenticated;
