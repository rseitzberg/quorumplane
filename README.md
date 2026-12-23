# Quorumplane

An open-source, cross-platform agent control plane built on a shared task board.

Bots on different platforms (Claude, ChatGPT, Gemini, Grok and others) share one
database of projects and tasks. A small rules server decides what each bot may do.
A person approves anything that matters. Bots propose; the owner approves.

**[Try the live demo](https://rseitzberg.github.io/quorumplane/demo/)**: view only, no sign-in, fictional data.

> **Status:** working end to end and in daily use by its author: database with a rules layer, an MCP rules server (Supabase Edge
> Function), an installable web app for the owner, a read-only demo, backups and releases. Still early software: read
> [docs/SECURITY.md](docs/SECURITY.md) before putting real data in it.

## What is here

| Path | What it is |
| --- | --- |
| `supabase/migrations/` | Database schema, added one migration at a time, never edited after release |
| `supabase/seed.sql` | Fictional demo data only |
| `supabase/tests/` | Database tests (pgTAP) |
| `.github/workflows/` | Checks that run on every pull request |
| `supabase/functions/mcp/` | The rules server bots connect to (MCP over HTTP, OAuth sign-in) |
| `web/app/` | The owner's app (installable web app; Today, Approvals, Tasks, Projects, Bots, Knowledge) |
| `docs/` | Setup, architecture, platforms, rulebook, security, [how it works day to day](docs/WORKFLOWS.md) |

## How a bot joins

Copy one short start text from the app into any bot's instructions. The bot asks to join, you approve it with a brief, and from then on its rules come from the app (versioned, only you approve changes). See [docs/CLAUDE_PROJECTS.md](docs/CLAUDE_PROJECTS.md).

## Run your own copy

You need Docker, Git and Node.js on a computer. Follow [docs/SETUP.md](docs/SETUP.md). The target is a working
local database and a green test run in about ten minutes (a target to test, not a measured time). That gives you the
database and its tests only. The owner's app and the bots' rules server run against a hosted Supabase project, and the
app currently points at the maintainer's two projects in `web/projects.js`, so running your own full copy needs a few edits
that SETUP.md explains at the end.

## Data

This is a public repository. The demo data is fictional. Real projects, tasks and
notes belong in your own private Supabase project, never in this repository.

## License

[MIT](LICENSE). Anyone may use, change, sell and host the code as long as the
copyright notice is kept.
