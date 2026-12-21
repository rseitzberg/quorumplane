# Personal project: release and first-time setup

Order matters. Nothing here puts demo data or public read access on the personal project.

1. Tag a release on `main` (for example `v0.2.0`) in GitHub: Releases, Draft a new release, choose
   a new tag, publish. The "Release to personal project" workflow waits for the owner's approval,
   then: encrypted backup, apply new migrations, deploy the rules server, schedule the hourly
   review check (`supabase/personal-setup.sql`).
2. In the personal Supabase project: sign-ups off, add the owner's login, OAuth server on with
   dynamic client registration, authorization path `/quorumplane/oauth/consent-personal.html`,
   Site URL `https://rseitzberg.github.io` (no trailing slash), redirect URL
   `https://rseitzberg.github.io/**`.
3. Run "Set up phone notifications" with target `personal` (approve when asked), then put the
   printed public key into `web/app/config.js` under `vapid.personal`.
4. Save `GROK_WEBHOOK_URL` and `GROK_WEBHOOK_KEY` as secrets of the `personal` environment and run
   "Connect the chief of staff ping" with target `personal`.
5. Set `defaultProject` to `personal` in `web/app/config.js` and connect each bot to
   `https://<personal ref>.supabase.co/functions/v1/mcp`.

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
