# Architecture

Status: Phase 0. This page grows as each phase lands.

## Idea

One shared Supabase (Postgres) database holds all state: projects, tasks and,
later, an append-only event log. Every bot reaches it through one small rules
server (a Supabase Edge Function exposing MCP tools) that enforces the rules in
code. A web screen shows the board and the approval queue.

## Tables so far

- `projects`: one row per project or life area (name, goal, lane bots, state).
- `tasks`: everything to do. Status path: `inbox`, `next`, `doing`, `review`,
  `done`, plus `blocked`, `waiting`, `someday`, `dropped`. A task's `level` is
  `personal` or `project`.

Both tables have Row Level Security on and no policies yet, so the public and
signed-in roles see nothing. Policies are added by later migrations.

## Planned

`sprints`, `events`, `proposals`, the rules server, the app, and optional modules.
