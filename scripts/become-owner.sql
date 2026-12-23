-- Become the owner of a fresh Quorumplane project.
--
-- Run this once, in the Supabase dashboard's SQL editor, after you have created your own login
-- (Authentication > Users > Add user, with "Auto confirm user" ticked).
-- Change the one email address on the line marked CHANGE ME, then press Run.
--
-- It is built to be hard to misuse:
--  * It refuses if an owner already exists. It can never replace or add a second owner.
--  * It refuses unless exactly one confirmed login has that email address.
--  * It changes nothing else. Nobody becomes the owner by signing up (sign-ups must stay off).
do $$
declare
  who constant text := 'you@example.com';   -- CHANGE ME: the email address of the login you created
  uid uuid; n integer;
begin
  if exists (select 1 from public.owners) then
    raise exception 'An owner already exists. Nothing was changed.';
  end if;
  if who = 'you@example.com' then
    raise exception 'Change the email address on the line marked CHANGE ME first.';
  end if;
  select count(*), min(id::text)::uuid into n, uid
    from auth.users where lower(email) = lower(who) and email_confirmed_at is not null;
  if n <> 1 then
    raise exception 'Expected exactly one confirmed login with that email address, found %.', n;
  end if;
  insert into public.owners (user_id) values (uid);
  raise notice 'Done. That login is now the owner.';
end $$;
