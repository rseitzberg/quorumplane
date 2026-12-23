-- Demo only: remove the stand-in wake address (also from Vault), restore the waiting period, close the test task, pause the stand-in bot.
do $c$
declare uid uuid; bid uuid;
begin
  select user_id into uid from public.owners limit 1;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true);
  select id into bid from public.bots where name = 'wake-standin';
  if bid is not null then
    perform public.owner_clear_wake(bid);
    update public.bots set paused = true where id = bid;
  end if;
  perform public.owner_set_wake_limits(public._setting_int('wake_global_daily_cap', 10), 600);
  update public.tasks set status = 'done', claimed_by = null where assigned_to = 'wake-standin' and status <> 'done';
end $c$;
