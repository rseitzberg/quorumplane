# Setup

This gets you a local database with the schema and fictional demo data, and a green
test run. Hosted setup (your own Supabase project) arrives in a later phase.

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
