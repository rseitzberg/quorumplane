# Setup

This gets you a local database with the schema and fictional demo data, and a green
test run. Hosted setup is described at the end.

## You need

- Git
- [Docker](https://docs.docker.com/get-docker/) (running)
- Node.js 20 or newer (only to run the Supabase CLI through `npx`; or install the
  [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) directly)

## Steps

```sh
git clone https://github.com/rseitzberg/quorumplane.git
cd quorumplane

# 1. Start a local database (the first run downloads container images)
npx supabase start

# 2. Apply every migration from scratch and load the demo data
npx supabase db reset

# 3. Run the database tests
npx supabase test db
```

You should see `All tests successful.` and `Result: PASS`.

To look at the data, open Studio at <http://127.0.0.1:54323> and browse the
`projects` and `tasks` tables, or connect any Postgres client to
`postgresql://postgres:postgres@127.0.0.1:54322/postgres`.

Stop it with `npx supabase stop`.

## If something fails

- `Cannot connect to the Docker daemon`: start Docker and try again.
- A port is already in use: stop other local Supabase projects, or change the ports
  in `supabase/config.jsonc`.
- The first `start` is slow: it is pulling images.

## The owner's login (your own copy)

The sign-in page is only a logo and a sign-in form. It shows no setup notes and asks the database for nothing. If you run your own copy, make the owner login once:

1. In your Supabase project open Authentication, then Users, and add a user with your email and a strong password.
2. Mark that user as the owner. In the SQL editor run: `insert into public.owners (user_id) select id from auth.users where email = '<you>';`
3. Open your copy of the app and sign in. Nobody becomes the owner by signing up; sign-ups stay switched off.

The hosted steps and the sign-in workflow are in [PERSONAL.md](PERSONAL.md) and [OAUTH.md](OAUTH.md).

## Hosted projects (maintainers and anyone running their own copy)

The same migrations run everywhere. What differs is one row in
`deployment_settings`. Logged-out read access (`public_read`) exists as a switch but is off everywhere,
including the demo (`supabase/demo-setup.sql` marks the demo project and sets it to `false`), so
logged-out requests return nothing. The public demo page is static and uses no database.

GitHub Actions deploys through two environments (Settings > Environments):

| Environment | Used by | Approval | Secrets |
| --- | --- | --- | --- |
| `demo` | `deploy-demo.yml` on every merge to `main` | none | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF` |
| `personal` | `release.yml` on a `v*` tag | required reviewer | the same three, plus `BACKUP_PASSPHRASE` |

Create them in separate Supabase organizations so demo traffic cannot use up the
private project's free-plan quota. Add each secret to its own environment only,
never as a repository secret and never in a file or chat.

## Connect a bot

The usual way is from the app: sign in as the owner, open Team or Projects, tap **+ Connect**, copy the text it shows into
the bot's instructions, and approve the bot's join request under Approvals. See [CLAUDE_PROJECTS.md](CLAUDE_PROJECTS.md)
and [PLATFORMS.md](PLATFORMS.md). The method below is the older, manual one with a secret token, kept for scripts and tests.

Each bot has its own secret token. Only the token's SHA-256 hash is stored.
In the Supabase SQL editor of the project you are setting up, run this once per bot
(change the name, platform and role). It prints the token **once**: save it in a
password manager, never in chat, a file in git or a task.

```sql
with t as (select encode(extensions.gen_random_bytes(24), 'hex') as token),
b as (insert into public.bots (name, platform, role, token_hash)
      select 'my-bot', 'claude', 'worker', encode(extensions.digest(token, 'sha256'), 'hex')
      from t returning name)
select token from t;
```

Roles: `worker`, `reviewer`, `chief_of_staff`, `scout`. A bot sees and acts only in the
projects listed in its `lane_projects` (add project ids with a normal update in the table
view). Set `paused` to true to stop a bot everywhere at once.

The rules server is at `https://<project-ref>.supabase.co/functions/v1/mcp` and expects
`Authorization: Bearer <token>`. See docs/PLATFORMS.md for each platform.

## Check the rules server locally

```sh
npx supabase start
npx supabase functions serve --no-verify-jwt   # leave running in another terminal
node scripts/test-mcp.mjs
```

## The screen

To run the owner's app against your own project, follow [OWN_COPY.md](OWN_COPY.md): it covers building and hosting your own site,
creating your login and marking it as the owner.

`web/app/` is the signed-in app (a PWA). Each owner serves it from their own site, built by `scripts/build-personal-site.mjs`; the public GitHub Pages site only has the demo and a "moved" page at `/app/`. To
anyone who is not signed in it shows only a sign-in form and requests no data. The app opens the project named `personal` (the build script writes it); the demo page is separate. `web/demo/` is the separate public view-only demo
(see [DEMO.md](DEMO.md)): fictional data bundled in the page, no sign-in, no database.
