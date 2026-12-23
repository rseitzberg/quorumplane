-- Demo only (run by .github/workflows/test-wake-demo.yml): a stand-in bot with a made-up wake address, and one waiting task.
do $s$
declare uid uuid; bid uuid; pid uuid;
begin
  select user_id into uid from public.owners limit 1;
  if uid is null then raise exception 'no owner on this project'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true);
  insert into public.bots (name, platform, role) values ('wake-standin', 'test', 'worker') on conflict (name) do update set paused = false;
  select id into bid from public.bots where name = 'wake-standin';
  perform public.owner_set_wake(bid, 'https://api.anthropic.com/v1/claude_code/routines/standin0test/fire', 'standin-not-a-real-token-0000', 3);
  -- no waiting period for this test; the cleanup puts the usual 600 seconds back
  perform public.owner_set_wake_limits(10, 0);
  select id into pid from public.projects where state in ('open', 'focus') and not private order by created_at limit 1;
  insert into public.tasks (title, project_id, status, level, assigned_to, done_test)
    values ('Wake test (safe to ignore)', pid, 'next', 'project', 'wake-standin', 'nothing to do');
end $s$;
