# Security

## Keys

- The Supabase **service role key** never goes into the app, a bot, or this repository.
- Only the public (anon) key may appear in client code, and only because Row Level
  Security limits what it can do.
- Secrets live in GitHub secrets and in your Supabase project settings.

## Data

- This repository is public. Seed data is fictional. Real data lives in a private project.
- Row Level Security is on for every table. A new table must enable it in the same migration.

## Projects that share one connection

Claude projects that use the same connector sign-in are separate bots only by name. Each project passes its own bot name (`as`), and every action is logged under the bot that acted. This separates them by instruction and logging, not by a lock: any project on that connection can pass another project bot's name and act as it, within that connection's own project bots and their lanes. It can never act as the chief of staff.

Anything that must be kept from the other projects needs its own connection (its own connector sign-in, which becomes its own bot with its own lane). Keep sensitive projects out of a shared connection until you have done that.

## Before letting other people in

- [ ] Row Level Security on every table, checked by a test
- [ ] Logged-out requests return nothing from your private project
- [ ] Service role key kept out of clients and logs
- [ ] Strong multi-factor sign-in for the owner: security keys and an emergency key, see [SECOND_STEP.md](SECOND_STEP.md)
- [ ] Review who can approve changes in GitHub environments

Report a vulnerability by opening a private security advisory on the repository.
