-- A project that finishes a task while more assigned work waits for it was never woken again: a wake was queued only when a task was
-- assigned (or an answer arrived), and a Claude run ends after its hand-in. Two fixes:
--  * when a task is finished (done) and more assigned work still waits for the bot that held it, that bot is queued for a wake
--    (every limit still applies);
--  * wake_leftovers: any enabled bot that has assigned work waiting, no wake queued and no wake for 2 hours is queued again by the
--    5-minute tick. Two empty wakes in a row still slow it to one a day, so a bot that cannot act on the work does not loop.
create or replace function public._tasks_wake() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.private or (new.project_id is not null and exists (select 1 from public.projects p where p.id = new.project_id and p.private)) then return new; end if;
  if new.status = 'next' and new.assigned_to is not null and new.level = 'project'
     and (tg_op = 'INSERT' or old.status is distinct from 'next' or old.assigned_to is distinct from new.assigned_to) then
    perform public._wake_mark(new.assigned_to);
  end if;
  if new.status = 'done' and tg_op = 'UPDATE' and old.status is distinct from 'done' then
    if new.asked_by is not null then perform public._wake_mark(new.asked_by); end if;
    if new.level = 'project' then   -- the bot that held it, if more of its assigned work is still waiting
      perform public._wake_mark(b.name) from public.bots b join public.bot_wake bw on bw.bot_id = b.id
       where b.name in (coalesce(new.assigned_to, ''), coalesce(new.claimed_by, '')) and public._wake_waiting(b, bw.last_wake_at) > 0;
    end if;
  end if;
  return new;
end $$;

create function public.wake_leftovers(p_hours integer default 2) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.bot_wake bw set pending_since = now() - make_interval(secs => public._setting_int('wake_group_seconds', 600))
    from public.bots b
   where b.id = bw.bot_id and bw.enabled and bw.pending_since is null and bw.stopped_reason is null
     and (bw.last_wake_at is null or bw.last_wake_at < now() - make_interval(hours => greatest(coalesce(p_hours, 2), 1)))
     and public._wake_waiting(b, bw.last_wake_at) > 0;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.wake_leftovers(integer) from public, anon, authenticated;
grant execute on function public.wake_leftovers(integer) to service_role;
