-- Only one chief of staff can be active at a time (the design's rule). A second one may exist
-- paused, as a standby; unpausing it, or promoting another bot, is refused while one is active.
-- A trigger gives a clear reason; the unique index makes it hold even under two simultaneous changes.

create function public._one_active_chief() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'chief_of_staff' and not new.paused
     and exists (select 1 from public.bots b where b.role = 'chief_of_staff' and not b.paused and b.id <> new.id) then
    raise exception 'only_one_active_chief_of_staff';
  end if;
  return new;
end $$;
revoke all on function public._one_active_chief() from public, anon, authenticated;
create trigger bots_one_active_chief before insert or update of role, paused on public.bots
  for each row execute function public._one_active_chief();

create unique index bots_one_active_chief on public.bots ((role)) where role = 'chief_of_staff' and not paused;
