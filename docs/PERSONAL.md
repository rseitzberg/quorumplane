# Personal project: go-live checklist

Order matters. Nothing here puts demo data or public read access on the personal project.
Steps marked **You** need the owner; everything else is done by workflows or by Claude.

## Before you start
- **You**: the `personal` environment (GitHub, Settings, Environments, personal) has the secrets
  `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF` and `BACKUP_PASSPHRASE` (a long random
  phrase of at least 16 characters kept in your password manager; without it a backup cannot be opened). Also `GROK_WEBHOOK_URL` and
  `GROK_WEBHOOK_KEY` (the same values as the demo's).
- **You**: the `personal` environment allows deployments from tags `v*` and from the branch `main` (Settings,
  Environments, personal, Deployment branches and tags). The setup workflows run from `main`.
- **You**: two-step sign-in is on for your GitHub and Supabase accounts, and `main` is protected
  (Settings, Rules, Rulesets: require a pull request and the "Database tests" check).

## Go-live
1. **You**: release, from Safari on the phone (the GitHub app is not reliable for this; unconfirmed):
   1. Open `https://github.com/rseitzberg/quorumplane/releases/new`.
   2. Tap "Choose a tag", type `v0.2.0`, tap "Create new tag: v0.2.0 on publish". Target stays `main`.
   3. Title `v0.2.0`, tap "Publish release".
   4. Open the Actions tab, then the "Release to personal project" run. It shows "Waiting". Tap "Review deployments",
      tick `personal`, tap "Approve and deploy".
   5. Wait a few minutes for a green check. Steps you will see: Link project, Back up, Apply new migrations, Deploy the
      rules server, Schedule the hourly review check. The backup goes to the private `backups` bucket.
2. **You**: in the personal Supabase project, Authentication, Users, Add user, Create new user: your email and a long
   unique password, "Auto confirm" on. This is your login. (Passwords never go in chat.)
3. **You**: GitHub, Actions, "Set up the personal project's sign-in", Run workflow, approve. It turns sign-ups off,
   sets the site URL, redirect list and OAuth server with dynamic registration and the consent page, makes your one
   login the owner, and checks that a logged-out visitor sees nothing.
3b. **You**: in Grok Bot's settings, under Custom rules, add this "Ask first" rule: "Ask me first before spending or moving
   money, sending any message or email as me or calling anyone, permanently deleting anything, sharing files, or changing
   passwords, permissions or account settings." Keep Auto Review on and do not save a payment card in Vault. Do this before
   Grok is connected to the personal project.
4. **You**: GitHub, Actions, "Connect the chief of staff ping", target `personal`, `send_test` true, approve. Grok
   should send a notification to your phone.
5. **Claude**: switches the app's default to the personal project (one small pull request, merged by Claude) and
   tells you when it is live.
6. **You**: open your app address (the site address you built, ending in `/app/`) on your phone, sign in, Share, Add to Home Screen.
7. **You**: Tasks, "New project": paste your list of projects, one per line (add `(private)` after any you want
   hidden from bots). Recovery is never shown to bots whatever you do.
8. **You**: connect Grok to `https://grwryedteipeouqeiqho.supabase.co/functions/v1/mcp` (a custom connector, no client
   id or token), and approve its sign-in page. Do the same for Claude. Then ask Grok to run `my_brief`.
9. **You**: in a private browser tab open the app: you should see only the sign-in form.

10. **You**: join your first project (about five minutes, from nothing):
    1. In the app open Projects, then the "Connect a project" card, tap Copy.
    2. In the Claude project (or any bot), paste it at the top of its instructions. Keep the old instructions for now.
    3. Start a chat in that project. It asks to join, with a short brief written from its old instructions.
    4. In the app open Approvals, check the brief (edit it if you want), tap Approve. Then delete the old instructions
       from the project: the pasted text is permanent and never needs updating.
    5. Rules for every bot live in the app under Rules. A bot can propose a change, only you approve it.

Phone push (VAPID) is skipped: your iPhone is in Lockdown Mode and notifications come through Grok.

## Parts of the go-live path that have not been run for real, and what to do if each fails
Each of these is built and tested locally or on the demo, but has never run against the personal project. All of them
fail safely (they stop and say why; none half-applies anything private).

| Step | If it fails | What to do |
| --- | --- | --- |
| Release workflow stops with "Branch ... is not allowed to deploy to personal" or the run never asks for approval | The `personal` environment only allows tags, or the tag was made on a commit that is not on `main` | GitHub, Settings, Environments, personal, Deployment branches and tags: allow tags `v*` (for the release) and the branch `main` (for the setup workflows below). Re-run |
| Release stops at the backup step | `BACKUP_PASSPHRASE` is missing or shorter than 16 characters, or the service key lookup was refused | Save a longer passphrase in the personal environment and re-run. Nothing has been changed yet at that point; the backup runs before any migration |
| Release stops during the migration step | A migration failed on the real data | Supabase applies each migration file as one transaction, so a failed one should leave nothing half-done (not yet seen on the personal project). Do not re-tag; tell Claude, who fixes it in a new migration and a new tag. The backup from this run is in the private `backups` bucket |
| "Set up the personal project's sign-in": settings update answers HTTP 401 or 403 | The Supabase token saved in the environment cannot change auth settings | Make a new access token in the Supabase account (it only needs to reach the personal project), replace `SUPABASE_ACCESS_TOKEN` in the personal environment, re-run. Or set the same six values by hand in the dashboard (Authentication: sign-ups off; URL Configuration: site URL and redirect; OAuth Server: on, dynamic registration, consent path), then re-run for the owner step |
| Same workflow: "expected exactly one login ... found 0 (or 2)" | The login was not created yet, or another login exists | Create your login (step 2) or delete the extra one in Authentication, Users, then re-run. If it says "owner already set" you are done |
| Same workflow: the logged-out check says something unexpected | Public read or a missing row security rule on the personal project | Stop. Do not connect bots. Tell Claude; the database already refuses public read outside the demo, so this would mean a changed table |
| "Connect the chief of staff ping" test answers HTTP 4xx | The webhook address or key saved in the environment is wrong | Copy them again from Grok's routine, replace both secrets, re-run |
| Bot connector cannot finish signing in | The OAuth server is off or the consent path is wrong | Run the sign-in workflow again and read its settings output: `oauth_server` and `dynamic_registration` must be true and `consent_page` must be `/quorumplane/oauth/consent-personal.html`. The page itself must open at `https://rseitzberg.github.io/quorumplane/oauth/consent-personal.html` |
| The hourly review check never fires | `pg_cron` or `pg_net` is not enabled on the project (the release step skips quietly) | Dashboard, Database, Extensions: enable both, then re-run the release step by re-running the workflow, or ignore it: nothing else depends on it |
| Signed in but the app shows nothing | The app is pointing at the demo project | The default is the personal project; if you see demo data, open the app with `?project=personal` on your own address (the public GitHub Pages address no longer serves the signed-in app, only a "moved" page and the demo) |

The login may not come across a restore into a new project (whether the dump includes Supabase's own user table is not
confirmed for the hosted project): if it is missing, create your login again and re-run the sign-in workflow (it makes that login the owner).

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

## Restoring from a backup (short steps)
Do this into a **new, empty Supabase project** (a plain database will not work: the backup expects Supabase's own
`auth`, `vault` and realtime parts to exist). Never restore over the live project.
1. Create a new free project in the dashboard. Note its project reference and database password.
2. Get the newest backup file, named `backup-<date>.tgz.gpg`. It is the same file in both places:
   - the private off-site backup repository (the weekly "Off-site backup" workflow puts the newest 12 in its top folder): clone it or
     download the file in the GitHub page, or
   - the original project's dashboard: Storage, bucket `backups` (or the file name printed by the last release run).
3. On a computer with `psql` and `gpg`, in a clone of this repository, set `BACKUP_PASSPHRASE` (the passphrase saved in the `personal`
   environment; if you replaced it, the passphrase that was current **when that file was made**) and `DB_URL` (the new project's database
   connection string). Never paste these into a chat.
4. Run `scripts/restore.sh <path of the file>`, for example `scripts/restore.sh ~/Downloads/backup-2026-12-26T090000Z.tgz.gpg`. It prints
   only counts. (If the file is only in a project's `backups` bucket, pass its name instead and also set `SUPABASE_URL` and `SERVICE_KEY`.)
5. A backup holds your data, not the project's settings. After the restore: run the release workflow against the new project (it deploys the
   rules server and, through `supabase/personal-setup.sql`, schedules the three timers and makes the timer secret, which is kept in the Vault and
   is not part of a backup), then run "Set up the personal project's sign-in" and "Set the app address used in alerts and links". Until the
   timers are scheduled no bot is started, and without the new timer secret every timer call is refused.
6. Check: open the app against the new project, sign in, and compare the project and task counts with the old one. Owner logins, keys,
   snoozes and tasks on your own list come across with the data. Security keys are tied to your site's domain, so they keep working only
   if the new project uses the same address.

`scripts/test-restore.sh` makes this check on every pull request using made-up data: it takes a backup, wipes the
database back to a fresh project, restores, and compares rows, row-security rules, functions, triggers and policies,
a held task, and that a logged-out visitor sees nothing and cannot write. The real restore into a scratch project
has not been run yet: that is a task for Robert's go-ahead (it needs a spare project).


## Your own address (Cloudflare Workers, Pages, or any host that sends headers)
`scripts/build-personal-site.mjs` builds a site with only the app and the personal consent page, pointed at one project, plus real
security headers (`_headers`, including `frame-ancestors`) and a front-door redirect. The project address and publishable key come from
variables, so the public repository does not have to name your project. Build command `node scripts/build-personal-site.mjs`, output
folder `dist-personal`, variables `PERSONAL_SUPABASE_URL`, `PERSONAL_PUBLISHABLE_KEY` (both public values), `SITE_ORIGIN` (for example
`https://app.example.com`) and `RP_ID` (the domain security keys are tied to, for example `example.com`). `scripts/test-personal-site.mjs`
checks the build.

On **Cloudflare Workers** (connected to GitHub), `wrangler.jsonc` makes it an assets-only Worker named `app` (no code, no secrets, no
`workers.dev` address, no preview addresses, a missing page is a plain 404). Build command `node scripts/build-personal-site.mjs`, deploy command
`npx wrangler deploy`. The form takes one variable, so `PERSONAL_CONFIG` holds the four values separated by spaces:
`<project address> <publishable key> <site origin> <RP id>`. Add the custom domain in the Worker's Settings > Domains & Routes.

Move steps and order: see the address plan kept with the project notes; the Supabase site address and consent path are
set by the "Set up the personal project's sign-in" workflow (variables `SITE_URL` and `CONSENT_PATH`).

## After the move to your own address

The public GitHub Pages site no longer lists your project in `web/projects.js` and shows only a short "moved" page at `/app/`
(`pages/app-moved.html`, put in place by the Pages workflow); the demo and the key test page still work there. Browser tests add a
stand-in `personal` entry themselves (`scripts/test-projects.mjs`). Your own site gets its project from `PERSONAL_CONFIG`.
Alert links use the function secret `APP_URL` on your Supabase project: run the workflow "Set the app address used in alerts and links" (target `personal`, approve it). It uses the `SITE_URL` variable of the environment; no release is needed.
