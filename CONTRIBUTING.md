# Contributing

Thanks for helping. The short version:

1. Fork, then create a branch.
2. Change the schema only by adding a new file in `supabase/migrations/`. Never edit a
   migration that has been merged.
3. Enable Row Level Security on any new table in the same migration.
4. Add or update a test in `supabase/tests/`.
5. Check it locally, as described in [docs/SETUP.md](docs/SETUP.md):
   `npx supabase db reset && npx supabase test db`
6. Open a pull request. GitHub Actions starts a local Supabase, applies all
   migrations from scratch, loads the seed data and runs the tests.

Seed and example data must be fictional. Do not commit personal data, keys or secrets.
