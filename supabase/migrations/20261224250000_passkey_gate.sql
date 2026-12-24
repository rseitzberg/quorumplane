-- PROTOTYPE (not for release until Robert chooses): password AND passkey for the owner.
-- Hosted Supabase refuses security-key MFA but accepts passkey sign-in. A passkey sign-in makes a session whose
-- methods are only "passkey", so the password half is checked here: a password sign-in by the same owner must have
-- happened in the last 10 minutes. Used only when deployment_settings.second_step_mode = 'passkey_and_password'.
insert into public.deployment_settings (key, value) values ('second_step_mode', 'aal2') on conflict (key) do nothing;

create or replace function public._passkey_gate() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.mfa_amr_claims c
                  where c.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid and c.authentication_method = 'passkey')
     and exists (select 1 from auth.sessions s join auth.mfa_amr_claims c on c.session_id = s.id
                  where s.user_id = auth.uid() and c.authentication_method = 'password'
                    and s.created_at > now() - interval '10 minutes');
$$;
revoke all on function public._passkey_gate() from public, anon, authenticated;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select public._owner_any()
     and (not public._second_step_required()
          or case coalesce((select value from public.deployment_settings where key = 'second_step_mode'), 'aal2')
               when 'passkey_and_password' then public._passkey_gate()
               else coalesce(auth.jwt() ->> 'aal', '') = 'aal2' end);
$$;
