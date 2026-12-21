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

## Hosted projects (maintainers and anyone running their own copy)

The same migrations run everywhere. What differs is one row in
`deployment_settings`: only the public demo sets `public_read` to `true`
(`supabase/demo-setup.sql`), which lets logged-out visitors read, and only read.
A private project never runs that file, so logged-out requests return nothing.

GitHub Actions deploys through two environments (Settings > Environments):

| Environment | Used by | Approval | Secrets |
| --- | --- | --- | --- |
| `demo` | `deploy-demo.yml` on every merge to `main` | none | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF` |
| `personal` | `release.yml` on a `v*` tag | required reviewer | the same three, plus `BACKUP_PASSPHRASE` |

Create them in separate Supabase organizations so demo traffic cannot use up the
private project's free-plan quota. Add each secret to its own environment only,
never as a repository secret and never in a file or chat.
