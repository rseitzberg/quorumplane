# Architecture

How Quorumplane fits together, as built (v0.9.0). The migrations in `supabase/migrations/` and the tool list in
`supabase/functions/mcp/index.ts` are the exact source; this page explains them, and a CI check
(`scripts/check-architecture.mjs`) fails if a table or bot tool exists that this page does not mention.

## The idea

One shared Supabase (Postgres) database holds all state. Every bot, on any platform, reaches it through one small
rules server (a Supabase Edge Function that speaks MCP over HTTP) which enforces the rules in code. The owner uses a web
app (a PWA in `web/app/`) signed in with their own login. Bots propose and the owner approves: no bot tool can approve,
reject, delete, reprioritise or spend.

```
bots (Claude, Grok, ChatGPT, Gemini...) --MCP, OAuth sign-in--> rules server (supabase/functions/mcp)
                                                                     |  service role, one call per action
owner (phone or browser) --Supabase sign-in--> web app --owner_* functions--> Postgres (RLS on, no public access)
```

Every table has Row Level Security on. Bots never touch tables directly: each action is a Postgres function the rules
server calls with the service role. The owner's app calls `owner_*` functions that check the caller is in `owners`.
Every write appends to `events`, which cannot be edited. Tasks with history cannot be deleted (close or drop them).

## Tables (32)

| Group | Tables | What they hold |
| --- | --- | --- |
| Work | `projects`, `project_sections`, `sprints`, `sprint_reports`, `tasks`, `events`, `proposals` | Projects and their sections, sprints and bots' end-of-sprint reports, every task (personal and project, repeating tasks, subtasks), the append-only log, and changes waiting for the owner |
| Bots | `bots`, `join_requests`, `bot_plans` | One row per bot or connection (project bots sit under their connection), projects asking to join, and each bot's one-line plan for today |
| Usage and alerts | `bot_usage_hourly`, `bot_usage_daily`, `bot_usage_live`, `bot_usage_sigs`, `bot_usage_episodes` | What each bot did, its normal level, repeated-call detection, and alert episodes with the owner's answer |
| Waking | `bot_wake`, `wake_log` | The wake setting per project bot (the address and token themselves live only in Supabase Vault) and one row per wake sent |
| Knowledge and memory | `entries`, `memory_notes`, `memory_proposals` | Structured records with a trust level, notes in three scopes (bot, project, system), and project-note changes waiting for the chief of staff |
| Rules | `rule_history`, `rule_proposals` | Versions of the owner-approved rulebook bots fetch each session, and changes bots proposed |
| Briefs | `daily_briefs`, `standup_windows` | The chief of staff's daily brief and the span each standup covers |
| Capabilities | `capability_reports`, `capability_proofs` | What each bot or chat says it can do, and tests that proved a claim |
| Owner and server | `owners`, `owner_prefs`, `deployment_settings`, `push_endpoints`, `notify_state`, `ping_sent` | Who the owner is (set on purpose, never by signing up), their look settings, a few server settings, and phone-alert plumbing |

Designed but not built: messages between bots, dates and inbox items (life admin), the model scout's tables, and shared
documents. They are in the design, not in the database.

## Bot tools, by role

Every bot gets one tool list through the rules server; some tools are kept for one role. Task statuses run `inbox`,
`next`, `doing`, `review`, `done`, plus `blocked`, `waiting`, `someday`, `dropped`; a task's `level` is `personal` or `project`.

- **Every bot:** `my_brief` (start here), `list_tasks`, `list_projects`, `get_task`, `claim_task`, `release_task`, `heartbeat`,
  `add_note`, `set_status`, `create_task`, `flag_needs_human`, `ask_owner`, `submit_proposal`, `submit_sprint_report`, `set_plan`,
  `log_entry`, `check_entry`, `list_entries`, `read_entry`, `search_knowledge`, `read_memory`, `list_memory`, `write_memory`,
  `propose_system_memory`, `get_rules`, `propose_rule`, `request_to_join`, `get_capability_prompt`, `file_capability_report`.
  Three more are always available, even when a platform's tool list is out of date: `list_actions`, `read_action`, `change_action`.
- **Chief of staff only:** `list_bots`, `update_bot`, `create_sub_bot`, `pause_bot`, `update_task`, `review_task`, `brief_facts`,
  `standup_facts`, `submit_daily_brief`, `propose_sprint`, `list_memory_proposals`, `review_memory_proposal`, `usage_overview`,
  `usage_owner_answer`, `capability_status`, `list_capabilities`, `capability_changes`, `request_capability_reports`,
  `dispute_capability`, `prove_capability`, `file_pasted_capability_report`. It also creates and assigns a task in one step.
  It still cannot approve its own proposals, spend money or send as the owner.
- **Observer only:** `observer_overview`, one read-only view of the whole system. An observer cannot use `change_action`.

Rules in code: a claim is one conditional update (one winner); a lease is 24 hours for chat bots and 4 hours for unattended
ones, renewed by `heartbeat`; an expired claim returns the task to `next` and counts a retry, and after 2 retries the task is
`blocked`; 2 tasks in `doing` per bot; a task with open dependencies cannot be claimed; a bot acts only in its lane projects;
`doing` goes to `review` or `blocked`; `review` goes to `done` only by a reviewer who is not the author; a paused bot is refused
everywhere. Daily limits: new tasks 10 per bot (chief 40) and 40 per connection, entries 20 (40) and 60, requests to the owner
10 and 30; the owner changes them in Settings. Notes and records are stored as data with a trust label, and tool results wrap
database text in `{data, notice}` so bots treat it as untrusted.

## How a bot joins

The owner copies one short start text from the app into the bot's instructions. The bot asks to join (`request_to_join`),
the owner approves under Decide on Today, and from then on its rules come from the app (`get_rules`, versioned, only the owner
approves changes). The rules server signs bots in with OAuth and dynamic client registration, so no token is pasted. Several
named project bots can share one connection (for example one claude.ai account with a bot per Claude project) through the
`as` parameter; separation there is by instruction and logging, not a lock.

## Waking a Claude project

A Claude scheduled task can have an API trigger, so a project can be started from outside. The owner pastes the task's Fire URL
and token once on the bot's Connections tab (`owner_set_wake`); they go to Supabase Vault and are never shown again. A task
assigned to the bot, or an answer to something it asked, starts a 10-minute grouping window; a database job runs every 2 minutes,
and when the window ends the rules server (`/wake-tick`) sends the fixed text "There is waiting work in Quorumplane." to the stored
address and records only the HTTP status and counts in `wake_log`. Limits, all adjustable: 3 wakes per bot and 10 in all per
day, and one a day after two wakes in which the bot wrote nothing. A paused bot, a bot with no waiting work, or a parked or closed
project is never woken. Details and the passed test: [WAKE_TEST.md](WAKE_TEST.md).

## Owner screens

- **Daily standup** (migration 050000): `standup_windows`, `bot_plans`, `daily_briefs.created_at/since`. The chief of staff reads `standup_facts` (what changed since the last brief, capped at 7 days); the owner reads `owner_standup`; a bot records what it plans next with `set_plan`. The daily message that pings the phone stays off until Robert switches it on.
- **Repeating tasks** (060000): `tasks.repeat_rule` (day, week, month or year, with an interval and weekdays), `repeat_mode` (`schedule` or `after_done`). `owner_complete_task` creates the next one and reports `next_due`, `skipped`, `version`; `owner_skip_task`, `owner_stop_repeat`, `owner_undo_complete` (refused once the next one was edited). Personal tasks only.
- **Scratch pad** (070000): `owner_bot_notes(bot)` lets the owner read a bot's own notes (never anything with "recover" in its key).
- **Waking Claude projects** (080000): see `docs/WAKE_TEST.md`. The fire address and token live only in Supabase Vault; `bot_wake` and `wake_log` hold counts and status, never the address. Limits: 3 wakes per bot and 10 in all per day, adjustable.
- **Project notes for the chief** (090000): `my_brief` for the chief of staff lists project notes waiting for review (`notes_to_review`: id, project, key, who, since; no content).
- **Daily limits in the app** (100000): `owner_get_daily_limits` and `owner_set_daily_limits`. Per-bot numbers (tasks 10, entries 20, requests 10) and per-connection numbers (40, 60, 30); changing the per-bot task number moves only bots still on the old default.

## Lists and list templates
Owner-only lists made from reusable templates (stores, packing, any checklist), with bot-made templates and a chief-of-staff tool to add items. Tables, functions, bot rules and the no-signal design are in docs/LISTS.md.
Today (what needs you, the daily standup, bots needing attention), Projects, Bots (profile tabs including the bot's scratch pad
and wake setup), Tasks (inbox, sections, subtasks, repeating tasks), Approvals, Knowledge, Rules, Activity, Dashboards and
Settings (look, daily limits, notifications). `web/demo/` is a view-only copy with fictional data bundled in the page.

## What each release added

- **v0.9.0:** daily standup (`standup_windows`, `bot_plans`, `standup_facts`, `owner_standup`; the daily message that pings the
  phone stays off until the owner switches it on), repeating tasks (`tasks.repeat_rule`, `repeat_mode`; `owner_complete_task`,
  `owner_skip_task`, `owner_stop_repeat`, `owner_undo_complete`), the owner's read of a bot's scratch pad (`owner_bot_notes`,
  never anything with "recover" in its key), waking Claude projects, project notes for the chief (`notes_to_review` in its
  brief), and daily limits in the app (`owner_get_daily_limits`, `owner_set_daily_limits`).
- Earlier releases: the rules layer and rules server and the owner app (v0.1 to v0.2), the capability table and scoped memory
  (v0.3), project bots under one connection (v0.4), then knowledge search, the redesigned screens and daily limits (v0.5 to v0.8).
  The decision log in the design doc has the dates.

## Decisions made without the owner

Change any of these from the project chat. Bot identity is OAuth sign-in (a per-bot token's SHA-256 hash is the advanced fallback).
A task is claimable only from `next`. A bot sees only tasks in its lane projects; personal tasks are invisible to bots.
`flag_needs_human` creates a personal task linked by `source_task`; the server sets `asked_by`; a second flag on the same task
joins the open item. Finishing the owner's item leaves an "Answer:" note on the source task.
