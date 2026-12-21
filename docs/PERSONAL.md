# Personal project: go-live checklist

Order matters. Nothing here puts demo data or public read access on the personal project.
Steps marked **You** need the owner; everything else is done by workflows or by Claude.

## Before you start
- **You**: the `personal` environment (GitHub, Settings, Environments, personal) has the secrets
  `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF` and `BACKUP_PASSPHRASE` (a long random
  phrase kept in your password manager; without it a backup cannot be opened). Also `GROK_WEBHOOK_URL` and
  `GROK_WEBHOOK_KEY` (the same values as the demo's).
- **You**: two-step sign-in is on for your GitHub and Supabase accounts, and `main` is protected
  (Settings, Rules, Rulesets: require a pull request and the "Database tests" check).

## Go-live
1. **You**: release. GitHub, Releases, Draft a new release, new tag `v0.2.0`, target `main`, Publish. Then open the
   "Release to personal project" run and approve the `personal` environment. It backs up, applies every migration,
   deploys the rules server and schedules the hourly review check.
2. **You**: in the personal Supabase project, Authentication, Users, Add user, Create new user: your email and a long
   unique password, "Auto confirm" on. This is your login. (Passwords never go in chat.)
3. **You**: GitHub, Actions, "Set up the personal project's sign-in", Run workflow, approve. It turns sign-ups off,
   sets the site URL, redirect list and OAuth server with dynamic registration and the consent page, makes your one
   login the owner, and checks that a logged-out visitor sees nothing.
4. **You**: GitHub, Actions, "Connect the chief of staff ping", target `personal`, `send_test` true, approve. Grok
   should send a notification to your phone.
5. **Claude**: switches the app's default to the personal project (one small pull request, merged by Claude) and
   tells you when it is live.
6. **You**: open `https://rseitzberg.github.io/quorumplane/app/` on your phone, sign in, Share, Add to Home Screen.
7. **You**: Tasks, "New project": paste your list of projects, one per line (add `(private)` after any you want
   hidden from bots). Recovery is never shown to bots whatever you do.
8. **You**: connect Grok to `https://grwryedteipeouqeiqho.supabase.co/functions/v1/mcp` (a custom connector, no client
   id or token), and approve its sign-in page. Do the same for Claude. Then ask Grok to run `my_brief`.
9. **You**: in a private browser tab open the app: you should see only the sign-in form.

Phone push (VAPID) is skipped: your iPhone is in Lockdown Mode and notifications come through Grok.

## Hardening: before daily use, and what can wait
Before daily use (all cheap): step "Before you start" above (account two-step sign-in, protected `main`, a long unique
owner password), and a **manual backup habit** for the first weeks: the release backup sits beside the data, and free
Supabase projects have no automatic restore. Download one from the dashboard (Storage, backups) after you have
entered real data. Free projects also pause after a week with no activity; daily use and the hourly check prevent that.

Can wait: an **off-site backup** to a private GitHub repository (needs a private repository and a token from you; do it
within the first month, before the system holds things you cannot retype), **two-step sign-in inside the app** (a screen
for the code is not built; the password plus a private account is acceptable meanwhile), a **custom domain** (only
changes the address; the OAuth settings would need updating once) and **Cloudflare Access** (an extra gate in front of
a page that already shows only a sign-in form and holds no data without a login; revisit if you ever put anything
sensitive in a project that bots can see).

Backups: before each release the workflow dumps the database, encrypts it with the
`BACKUP_PASSPHRASE` secret (AES-256) and stores it in a private bucket called `backups` in the
same project. Copies older than 30 days are deleted, always keeping the newest three. It is
never a workflow artifact, because this repository is public.

Trade-off: the backup sits beside the data it protects, so it helps against a bad migration or a
mistake, not against losing the project or the Supabase account. For that, download a copy now
and then from the dashboard (Storage, backups) to somewhere private, or add a private GitHub
repository as an off-site target later.

To restore, run `scripts/restore.sh <file name>` with `SUPABASE_URL`, `SERVICE_KEY`,
`BACKUP_PASSPHRASE` and `DB_URL` set, into an empty project first. It was tested on 2026-12-21
against a local copy: 49 sample tasks went in and the same 49 came back.
