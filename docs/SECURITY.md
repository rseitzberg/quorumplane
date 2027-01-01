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

## Supabase's sign-in protections: what is on, and what is left off

Checked against Supabase's recommendations of 2027-01-01.

| Protection | Here |
|---|---|
| Sign-ups | Off. The personal setup workflow stops if they are not. |
| Email confirmation | On (set by the setup workflow). |
| Second step for the owner | Security keys, enforced in the database once turned on ([SECOND_STEP.md](SECOND_STEP.md)). |
| Email alerts for a changed password, email or sign-in method | Turned on by the setup workflow. Supabase's built-in mail only reaches addresses on your Supabase team, so sign in with one of those or set up your own mail server. |
| Row security | On for every table, checked by a test. Run Supabase's Security Advisor after each upgrade too. |
| Database connections | Require SSL (workflow "Database SSL enforcement"). |
| Server keys | The rules server and backups use the new secret keys. After an upgrade has run with them, you can switch the old `anon` and `service_role` keys off under Project Settings, API Keys. Then try one bot call; if it fails, switch them back on. |
| Supabase passkeys | Left off. They do not close password sign-in, and the security-key step already covers the owner. |
| CAPTCHA | Not built. With sign-ups off, one owner and a long random password, it adds little. Reconsider if other people get sign-ins. |
| Leaked-password check | Paid Supabase plans only. Use a long random password from a password manager instead. |
| Auth rate limits | Supabase's defaults. |
| Network restrictions | Not used: releases and backups connect from GitHub's changing addresses. |

## Before letting other people in

- [ ] Row Level Security on every table, checked by a test
- [ ] Logged-out requests return nothing from your private project
- [ ] Service role key kept out of clients and logs
- [ ] Strong multi-factor sign-in for the owner: security keys and an emergency key, see [SECOND_STEP.md](SECOND_STEP.md)
- [ ] Review who can approve changes in GitHub environments

Report a vulnerability by opening a private security advisory on the repository.
