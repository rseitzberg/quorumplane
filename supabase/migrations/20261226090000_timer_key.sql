-- Timer key: the three timer addresses on the rules server (sweep, usage-tick, wake-tick) used to need no login, so a stranger
-- could call them in a loop. Now the database timer sends a secret header and the rules server checks it.
--
-- * The secret is random, made here, kept only in the Vault (no bot, app login or anonymous caller can read the Vault), and never
--   written into the timer jobs: the jobs call public.timer_call('sweep'), which reads the secret and sends it.
-- * Rollout without a gap: until the setup script has moved the timer jobs over and switched `timer_key_required` on, the rules
--   server still accepts a call with no header (the old behaviour). A call WITH a header must always be right.
-- * Rotate: select vault.update_secret(id, new value) where name = 'timer_key'; the next timer call uses it.
insert into public.deployment_settings (key, value) values ('timer_key_required', 'false') on conflict (key) do nothing;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'timer_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'timer_key', 'sent by the database timer to the rules server');
  end if;
end $$;

-- Rules server (service role only): is this timer call allowed?
create function public.timer_key_ok(p_key text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare k text; need boolean;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'timer_key' limit 1;
  need := coalesce((select value = 'true' from public.deployment_settings where key = 'timer_key_required'), false);
  if p_key is null or p_key = '' then return not need; end if;   -- no header: only during the rollout
  return k is not null and encode(sha256(convert_to(p_key, 'utf8')), 'hex') = encode(sha256(convert_to(k, 'utf8')), 'hex');
end $$;

-- Database timer (cron runs as the database owner): call one timer address with the secret.
create function public.timer_call(p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  if p_url !~ '^https://[a-z0-9]{20}\.supabase\.co/functions/v1/mcp/(sweep|usage-tick|wake-tick)$' then raise exception 'bad_timer_url'; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'timer_key' limit 1;
  perform net.http_post(url := p_url, headers := jsonb_build_object('x-timer-key', coalesce(k, '')));
end $$;

revoke all on function public.timer_key_ok(text), public.timer_call(text) from public, anon, authenticated;
grant execute on function public.timer_key_ok(text) to service_role;
