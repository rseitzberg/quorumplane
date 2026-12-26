-- waiting_on: a refused call or a read-only look does not count as the bot having worked on the board.
-- Found in the first live test: a woken project tried a note, the board refused it, and that refusal event made the bot look active,
-- so its untouched ready task was never reminded.
do $mig$
declare src text;
begin
  select pg_get_functiondef('public._waiting_rows()'::regprocedure) into src;
  if position($q$where e.actor = t.assigned_to and e.at > wk.first_wake)$q$ in src) = 0 then raise exception '_waiting_rows patch did not apply'; end if;
  src := replace(src, $q$where e.actor = t.assigned_to and e.at > wk.first_wake)$q$, $q$where e.actor = t.assigned_to and e.at > wk.first_wake and e.kind not in ('refused', 'observer_read'))$q$);
  execute src;
end $mig$;
