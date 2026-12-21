# Security

## Keys

- The Supabase **service role key** never goes into the app, a bot, or this repository.
- Only the public (anon) key may appear in client code, and only because Row Level
  Security limits what it can do.
- Secrets live in GitHub secrets and in your Supabase project settings.

## Data

- This repository is public. Seed data is fictional. Real data lives in a private project.
- Row Level Security is on for every table. A new table must enable it in the same migration.

## Before letting other people in

- [ ] Row Level Security on every table, checked by a test
- [ ] Logged-out requests return nothing from your private project
- [ ] Service role key kept out of clients and logs
- [ ] Strong multi-factor sign-in for the owner
- [ ] Review who can approve changes in GitHub environments

Report a vulnerability by opening a private security advisory on the repository.
