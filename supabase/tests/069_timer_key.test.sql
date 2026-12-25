-- The timer key: made once, only in the Vault, checked for the three timer addresses; nobody but the service role can ask.
begin;
select plan(11);
select is((select count(*)::int from vault.secrets where name = 'timer_key'), 1, 'exactly one timer key exists');
select is((select length(decrypted_secret) from vault.decrypted_secrets where name = 'timer_key'), 64, 'it is 64 hex characters (256 bits)');
update public.deployment_settings set value = 'false' where key = 'timer_key_required';
select ok(public.timer_key_ok(null), 'rollout: no header is accepted');
select ok(not public.timer_key_ok('wrong'), 'rollout: a wrong key is refused');
select ok(public.timer_key_ok((select decrypted_secret from vault.decrypted_secrets where name = 'timer_key')), 'the right key is accepted');
update public.deployment_settings set value = 'true' where key = 'timer_key_required';
select ok(not public.timer_key_ok(null), 'required: no header is refused');
select ok(not public.timer_key_ok(''), 'required: an empty header is refused');
select ok(public.timer_key_ok((select decrypted_secret from vault.decrypted_secrets where name = 'timer_key')), 'required: the right key is accepted');
select throws_ok($$select public.timer_call('https://evil.example.com/functions/v1/mcp/sweep')$$, 'P0001', 'bad_timer_url', 'the timer sends the key only to our own project, to the three timer addresses');
select ok(not has_function_privilege('authenticated', 'public.timer_key_ok(text)', 'execute') and not has_function_privilege('anon', 'public.timer_call(text)', 'execute')
          and not has_function_privilege('authenticated', 'public.timer_call(text)', 'execute'), 'no app login or visitor can run the timer functions');
select ok(not has_table_privilege('authenticated', 'vault.decrypted_secrets', 'select') and not has_table_privilege('anon', 'vault.secrets', 'select'), 'no app login or visitor can read the Vault');
select * from finish();
rollback;
