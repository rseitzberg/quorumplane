#!/usr/bin/env bash
# Backup and restore check on a LOCAL Supabase, with made-up data only. Makes an encrypted backup with
# backup.sh, wipes the app's data (the public schema and the sign-in tables, so the database is back to a
# fresh project), restores with restore.sh, then checks that rows, rules and access match.
# Needs: supabase CLI, psql, gpg, node, and a running local stack with all migrations applied.
set -euo pipefail
eval "$(supabase status -o env | sed 's/^/export /')"
export SUPABASE_URL="$API_URL" SERVICE_KEY="$SERVICE_ROLE_KEY" DUMP_FLAG=--local
export BACKUP_PASSPHRASE="restore-check-passphrase-0001" DB_URL="$DB_URL"
Q() { psql "$DB_URL" -tA -v ON_ERROR_STOP=1 -c "$1"; }
fail=0; ok() { if [[ "$2" == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1 (before: $2, after: $3)"; fail=1; fi; }

# made-up data: a project, a bot, tasks (one held), a note, a proposal, one login
Q "insert into public.projects (id, name) values ('99999999-0000-4000-8000-000000000001', 'Restore - Sample project') on conflict do nothing;
   insert into public.bots (name, platform, role, lane_projects) values ('restore-bot', 'test', 'worker', array['99999999-0000-4000-8000-000000000001'::uuid]) on conflict do nothing;
   insert into public.tasks (project_id, title, status, claimed_by, claim_expires) values
     ('99999999-0000-4000-8000-000000000001', 'sample task one', 'next', null, null),
     ('99999999-0000-4000-8000-000000000001', 'sample task two', 'doing', 'restore-bot', now() + interval '1 hour');
   insert into public.memory_notes (key, content, updated_by) values ('restore-note', 'made-up note', 'restore-bot') on conflict do nothing;" >/dev/null
Q "insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values ('99999999-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'restore@example.test', now(), now()) on conflict do nothing" >/dev/null

# rows added by later releases: the key check (keys, challenges, verified sign-ins), limit alerts
Q "insert into public.owner_keys (id, user_id, credential_id, public_key, name) values ('99999999-0000-4000-8000-0000000000b1', '99999999-0000-4000-8000-0000000000a1', 'restore-credential', 'restore-public-key', 'Restore key') on conflict do nothing;
   insert into public.verified_sessions (session_id, user_id, key_id) values ('99999999-0000-4000-8000-0000000000c1', '99999999-0000-4000-8000-0000000000a1', '99999999-0000-4000-8000-0000000000b1') on conflict do nothing;
   insert into public.key_challenges (user_id, session_id, kind, challenge) values ('99999999-0000-4000-8000-0000000000a1', '99999999-0000-4000-8000-0000000000c1', 'verify', 'restore-challenge');
   insert into public.limit_alerts (bot_id, limit_key, level, used, cap, text) select id, 'tasks', 'near', 8, 10, 'made-up alert' from public.bots where name = 'restore-bot' on conflict do nothing;" >/dev/null
# the row count of EVERY table in the app's schema, so a table added later is covered without editing this script
alltables() { Q "select string_agg(t.tablename || '=' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', t.tablename), false, true, '')))[1]::text, ',' order by t.tablename) from pg_tables t where t.schemaname = 'public'"; }
snap() { Q "select (select count(*) from public.projects)||','||(select count(*) from public.tasks)||','||(select count(*) from public.events)||','||(select count(*) from public.bots)||','||(select count(*) from public.memory_notes)||','||(select count(*) from auth.users)"; }
rules() { Q "select (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity)||','||(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')||','||(select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal)||','||(select count(*) from pg_policy)"; }
# logged out: reads return no rows (this is not a public-demo database) and writes are refused
anon_sees() { psql "$DB_URL" -tA -c "set role anon; select count(*) from public.tasks" 2>&1 | tail -1; }
anon_writes() { psql "$DB_URL" -tA -c "set role anon; insert into public.tasks (title) values ('x')" 2>&1 | grep -c "permission denied" || true; }
before=$(snap); rbefore=$(rules); tbefore=$(alltables)
held() { Q "select count(*) from public.tasks where claimed_by='restore-bot' and status='doing'"; }; hbefore=$(held)

out=$(bash scripts/backup.sh 2>&1 | grep -o 'backup-[^ ]*\.gpg' | head -1); [[ -n "$out" ]] || { echo "FAIL backup made"; exit 1; }
echo "ok   backup made and encrypted ($out)"

# back to a fresh project: the app's schema and the sign-in data are gone
Q "drop schema public cascade; create schema public; grant usage on schema public to postgres, anon, authenticated, service_role;
   alter default privileges in schema public grant all on tables to postgres, service_role; alter default privileges in schema public grant all on sequences to postgres, service_role;
   alter default privileges in schema public grant all on functions to postgres, service_role;
   truncate auth.users cascade;" >/dev/null
# a fresh project has none of the sign-in data (the audit log has no link to users, so clear it too)
Q "do \$\$ declare r record; begin for r in select tablename from pg_tables where schemaname = 'auth' and tablename not in ('schema_migrations', 'instances') loop execute format('truncate auth.%I cascade', r.tablename); end loop; end \$\$" >/dev/null 2>&1
[[ "$(Q "select count(*) from pg_tables where schemaname='public'")" == 0 ]] && echo "ok   database wiped"

bash scripts/restore.sh "$out" > /dev/null 2>/tmp/restore.err || { echo "FAIL restore"; head -c 400 /tmp/restore.err; exit 1; }
echo "ok   restore finished"
ok "rows match (projects,tasks,events,bots,notes,logins)" "$before" "$(snap)"
ok "every table has the same number of rows (all tables in the public schema)" "$tbefore" "$(alltables)"
ok "rules match (tables with row security, functions, triggers, policies)" "$rbefore" "$(rules)"
ok "held tasks are still held" "$hbefore" "$(held)"
ok "logged-out request sees no rows" "0" "$(anon_sees)"
ok "logged-out write is refused" "1" "$(anon_writes)"
ok "a bot's rules function still runs" "t" "$(Q "select public.expire_stale_claims() >= 0")"
exit $fail
