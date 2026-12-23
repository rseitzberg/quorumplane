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

## Rules layer (Phase 2, part 1)

All bot actions are Postgres functions, callable only by the service role (the rules
server, added next). The public and signed-in roles cannot call them.

Tools so far: `claim_task`, `release_task`, `heartbeat`, `add_note`, `set_status`,
`create_task`, `flag_needs_human`, `list_tasks`, `get_task`, plus `expire_stale_claims`.
There is no function to approve, reject, delete or reprioritise: bots cannot do those things.

Rules in code: a claim is a conditional update (one winner); lease 24 hours for chat
bots and 4 hours unattended, renewed by `heartbeat`; expiry returns the task to `next`
and counts one retry; after 2 retries the task is `blocked`; 2 tasks in `doing` per bot;
a task with open dependencies cannot be claimed; bots act only in their lane projects;
`doing` goes to `review` or `blocked`; `review` goes to `done` or back to `next` only by
a reviewer who did not do the work; new tasks per bot per day (10, chief of staff 40, and 40 together for all project bots on one connection); a paused bot is
refused everywhere; every write appends to `events`, which cannot be edited.
Notes are stored as data with a `bot_text` trust label.

### Decisions made without Robert (change any of them from the project chat)
- Bot identity: one bearer token per bot, only its SHA-256 hash stored in `bots.token_hash`
  (the design's open item on per-bot identity; the fallback is declared names plus audit).
- A task is claimable only from `next`, not from `inbox`.
- A bot sees and acts only on tasks in its lane projects; personal tasks are invisible to bots.
- `flag_needs_human` creates a personal task owned by `robert`, linked by `source_task`; the server sets `asked_by`. A second flag on the same task joins the open item (`merged`). `ask_owner` does the same for a question that is not about a task. `my_brief` returns `my_requests` (open, and answered in the last 3 days, with the answer). Finishing the owner's item leaves an "Answer:" note on the source task.

## Rules server (Phase 2, part 2)

`supabase/functions/mcp/index.ts` is a small MCP server (Streamable HTTP, stateless JSON). It
hashes the bearer token, looks up the bot with `bot_for_token`, and calls the database
functions with the service role key. It holds no rules of its own. Tool results wrap
database text in `{data, notice}` so bots treat it as untrusted content. Deploy with
`--no-verify-jwt` because bots authenticate with their own token, not a Supabase user JWT.

Tasks with history cannot be deleted (the event log is append-only and references them);
close or drop them instead.

## Added in v0.9.0

- **Daily standup** (migration 050000): `standup_windows`, `bot_plans`, `daily_briefs.created_at/since`. The chief of staff reads `standup_facts` (what changed since the last brief, capped at 7 days); the owner reads `owner_standup`; a bot records what it plans next with `set_plan`. The daily message that pings the phone stays off until Robert switches it on.
- **Repeating tasks** (060000): `tasks.repeat_rule` (day, week, month or year, with an interval and weekdays), `repeat_mode` (`schedule` or `after_done`). `owner_complete_task` creates the next one and reports `next_due`, `skipped`, `version`; `owner_skip_task`, `owner_stop_repeat`, `owner_undo_complete` (refused once the next one was edited). Personal tasks only.
- **Scratch pad** (070000): `owner_bot_notes(bot)` lets the owner read a bot's own notes (never anything with "recover" in its key).
- **Waking Claude projects** (080000): see `docs/WAKE_TEST.md`. The fire address and token live only in Supabase Vault; `bot_wake` and `wake_log` hold counts and status, never the address. Limits: 3 wakes per bot and 10 in all per day, adjustable.
- **Project notes for the chief** (090000): `my_brief` for the chief of staff lists project notes waiting for review (`notes_to_review`: id, project, key, who, since; no content).
- **Daily limits in the app** (100000): `owner_get_daily_limits` and `owner_set_daily_limits`. Per-bot numbers (tasks 10, entries 20, requests 10) and per-connection numbers (40, 60, 30); changing the per-bot task number moves only bots still on the old default.

## Lists and list templates
Owner-only lists made from reusable templates (stores, packing, any checklist), with bot-made templates and a chief-of-staff tool to add items. Tables, functions, bot rules and the no-signal design are in docs/LISTS.md.
