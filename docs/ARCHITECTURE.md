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
| Usage and alerts | `bot_usage_hourly`, `bot_usage_daily`, `bot_usage_live`, `bot_usage_sigs`, `bot_usage_sorts`, `bot_usage_episodes` | What each bot did, its normal level, repeated-call detection, real task sorting counted as progress, and alert episodes with the owner's answer |
| Waking | `bot_wake`, `wake_log` | The wake setting per project bot (the address and token themselves live only in Supabase Vault) and one row per wake sent |
| Knowledge and memory | `entries`, `memory_notes`, `memory_proposals` | Structured records with a trust level, notes in three scopes (bot, project, system), and project-note changes waiting for the chief of staff |
| Rules | `rule_history`, `rule_proposals` | Versions of the owner-approved rulebook bots fetch each session, and changes bots proposed |
| Briefs | `daily_briefs`, `standup_windows` | The chief of staff's daily brief and the span each standup covers |
| Capabilities | `capability_reports`, `capability_proofs` | What each bot or chat says it can do, and tests that proved a claim |
| Owner and server | `owners`, `owner_prefs`, `deployment_settings`, `push_endpoints`, `notify_state`, `ping_sent` | Who the owner is (set on purpose, never by signing up), their look settings, a few server settings, and phone-alert plumbing |
| Second step | `owner_recovery`, `second_step_tests`, `security_events`, `bot_enroll_ok`, `owner_keys`, `key_challenges`, `verified_sessions` | The owner's emergency key (hash only, single use), which security keys were tested, an append-only log of sign-in security events (announced on the phone), and the 15-minute permission the consent page gives a new bot (see SECOND_STEP.md) |

Designed but not built: messages between bots, dates and inbox items (life admin), the model scout's tables, and shared
documents. They are in the design, not in the database.

## Bot tools, by role

Every bot gets one tool list through the rules server; some tools are kept for one role. Task statuses run `inbox`,
`next`, `doing`, `review`, `done`, plus `blocked`, `waiting`, `someday`, `dropped`; a task's `level` is `personal` or `project`.

- **Every bot:** `my_brief` (start here), `list_tasks`, `list_projects`, `get_task`, `claim_task`, `release_task`, `heartbeat`,
  `add_note`, `set_status`, `create_task`, `flag_needs_human`, `ask_owner`, `reply_comment`, `hand_off_comment`, `reopen_task`, `submit_proposal`, `submit_sprint_report`, `set_plan`,
  `log_entry`, `check_entry`, `list_entries`, `read_entry`, `search_knowledge`, `read_memory`, `list_memory`, `write_memory`,
  `propose_system_memory`, `get_rules`, `propose_rule`, `request_to_join`, `get_capability_prompt`, `file_capability_report`.
  Three more are always available, even when a platform's tool list is out of date: `list_actions`, `read_action`, `change_action`.
- **Chief of staff only:** `list_bots`, `update_bot`, `create_sub_bot`, `pause_bot`, `update_task`, `review_task`, `brief_facts`,
  `standup_facts`, `project_status`, `waiting_on`, `submit_daily_brief`, `propose_sprint`, `list_memory_proposals`, `review_memory_proposal`, `usage_overview`,
  `usage_owner_answer`, `capability_status`, `list_capabilities`, `capability_changes`, `request_capability_reports`,
  `dispute_capability`, `prove_capability`, `file_pasted_capability_report`. It also creates and assigns a task in one step.
  It still cannot approve its own proposals, spend money or send as the owner.
- **Observer only:** `observer_overview`, one read-only view of the whole system. An observer cannot use `change_action`.

Rules in code: a claim is one conditional update (one winner); a lease is 24 hours for chat bots and 4 hours for unattended
ones, renewed by `heartbeat`; an expired claim returns the task to `next` and counts a retry, and after 2 retries the task is
`blocked`; 2 tasks in `doing` per bot; a task with open dependencies cannot be claimed; a bot acts only in its lane projects;
`doing` goes to `review` or `blocked`; `review` goes to `done` only by a reviewer who is not the author; a paused bot is refused
everywhere. Limits are two plain switches, both off after a release (`starts_limit_on`, `writes_limit_on` in `deployment_settings`):
with the writes switch on, new tasks are held to 10 per bot (chief 40) and 40 per connection, entries to 20 (40) and 60, requests to the owner
10 and 30 (the owner changes the numbers in Settings under Advanced; the owner and the chief can set them per bot with `owner_set_bot_limits`
and `set_bot_limits`, never a bot's own). Fixed ceilings apply whatever the switches say and live in one function (`_ceiling`): 500 of each
kind of write a day per bot, 5000 per connection, 75 starts a day per project, 200 in all, 1000 background claims a week, and one alert (no block)
past 2700 requests a day from all bots together. The usage brake (`usage_brake_on`) is off too; its warnings stay. Notes and records are stored as data with a trust label, and tool results wrap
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
address and records only the HTTP status and counts in `wake_log`. How often is one setting per project, its
state: Pause (`parked`, never started, bots cannot add or take tasks), Light (`open`, a number a day, `light_starts_per_day`, 2 to begin with) or
Focus (`focus`, no number of its own); new projects start on Focus and there is no limit on Focus projects. Closing is a separate, reversible
action (`owner_close_project`, `owner_reopen_project`; the level is remembered in `closed_from`). `projects.wake_pace` is no longer used.
Set by the owner (`owner_set_project_level`) or the chief (`set_project_pace`, whose old words off, light, focus still work),
without the address or token. With the starts switch on, light is held to its number, all projects together to `wake_global_daily_cap`, and a
light bot slows to one a day after two wakes in which it wrote nothing; with it off only the ceiling applies. A paused bot, a bot with no
waiting work, or a parked or closed project is never woken, and a project set to Off is never started whatever the switch says. The day is a rolling 24 hours, not midnight to midnight. Why a project has or has not woken is one plain
state (`_wake_state`): on the bot's Wake box in the app and in `observer_overview` (`wakes`, with the last 30 wakes and how each went). Details and the passed test: [WAKE_TEST.md](WAKE_TEST.md).

## Owner screens

Today (what needs you, the daily standup, bots needing attention), Projects, Bots (profile tabs including the bot's scratch pad
and wake setup), Tasks (inbox, sections, subtasks, repeating tasks), Approvals, Knowledge, Rules, Activity, Dashboards and
Settings (look, daily limits, notifications). `web/demo/` is a view-only copy with fictional data bundled in the page.

## Lists and list templates
Owner-only lists made from reusable templates (stores, packing, any checklist). Tables: `list_templates`, `list_template_items`, `lists`, `list_items`; none is readable by the app directly, only through owner functions. Bot tools: `add_list_template` and `update_list_template` (a bot edits only its own templates), `my_list_templates`, and, for the chief of staff only, `open_lists` and `add_list_item`. Project bots never see the owner's lists. Details and the no-signal design are in docs/LISTS.md.

## What each release added

- **Next release (snooze, migration 20261226200410):** the owner can snooze one of their own tasks until a date and time (quick choices: Later today, This evening, Tomorrow morning, Sunday night, Monday morning, or any date and time). `tasks.snoozed_until` and `snooze_alerted_at`; `owner_snooze_task`, `owner_unsnooze_task`; the due date, status and project never change. A snoozed task is off Today and out of the overdue counts and menu dots, stays in Tasks with "Snoozed until ..." and an End snooze button on its sheet, and Today says how many are snoozed. When the time comes `snooze_due` hands each one out once (every minute, from the wake timer; the five-minute tick repeats it) and the rules server sends a ping of kind `reminder` (notify yes, so the chief of staff tells the phone; a private task is announced without its title). Finishing or dropping a task clears its snooze. The owner's standup (`owner_standup`) and the chief's `project_status` leave a snoozed task out of what is due. The screens check the column first, so the web code works on the last released database with the snooze buttons hidden. Not snoozable: urgent and security alerts. Tests: pgTAP 073, `scripts/test-snooze-ui.mjs`, `scripts/test-ping.mjs`.
- **Next release after v0.20.0 (comments on the Activity feed, migration 20261226230000, first step):** table `comments` holds the owner's plain-text comments under a post (an event in the log) and the bot's one-line replies. Only a signed-in owner can write one (`owner_add_comment`, refused for posts of private tasks or projects, 1000 characters, 200 a day); the owner reads them with `owner_comments` and `owner_comment_counts`. The bot whose post it is gets its unread comments once in `my_brief` (`comments`, up to 10, marked seen on read) and answers with the tool `reply_comment` (400 characters, own posts only, 60 a day). A comment is an instruction but never an approval: no tool or function here touches a proposal. The Activity screen (`web/app/feed.js`) is a feed of posts like a social post (picture, line, tag, comment box, thread of comments and replies; routine updates folded; a Newest first / Most important first switch kept on the device). Importance: needs the owner, then problems, then finished work, then the rest; only the last 7 days float by rank. The screen works on the last released database: without `owner_comments` it draws the posts and says comments open after the next release, and the demo never offers a comment box. Hand-off to the chief, reopen, needs-answer replies and the 2-hour pickup come in later steps. Tests: pgTAP 080, the Activity checks in `scripts/test-ui.mjs`.
- **Comments, how a bot handles one (migration 20261226230250):** a new comment queues a wake for its bot (`_wake_mark`), and an unread comment counts as waiting work in `_wake_waiting`, so the 5-minute leftovers sweep queues the bot again. `my_brief` `comments` tells the bot what to do (feedback, question, request, not about its work, unclear) and always to answer with `reply_comment`; a comment is never an approval. `hand_off_comment` passes a comment that is not about the bot's work to the chief of staff with a one-line reply under it (state `handed`). The minute tick calls `comments_sweep` (2 hours): a comment still unseen goes to the chief of staff once, who sees it in `my_brief` (`comments.handed_to_you`) and can answer with `reply_comment`; the owning bot still gets it too. `reopen_task` sends the bot's own finished, non-repeating task in its lane back to next (logged as `reopen_task`). Test: pgTAP 081.
- **Comments, a reply that needs an answer (migration 20261226230300):** `reply_comment` takes `needs_answer` (default false). A plain reply only shows under the comment. With `needs_answer` true the reply is also put on the owner's "Bots need you" list as an ordinary question (through `ask_owner`: it counts in that number, the menu dot and the phone alert, uses the same daily limits, and is the owner's alone because it has no declared kind), and the comment's reply remembers it (`comments.needs_task`); the feed shows "Needs your answer" on it until the question is answered. The server decides from the argument, never from the words. Test: pgTAP 082.
- **Next release (snooze for questions, approvals and Someday ideas, migration 20261226200420):** the same snooze also works on a bot's question or approval request (`needs_human` task) and on a Someday idea. A snoozed question is hidden from Today, Approvals and the dots until its time but is otherwise untouched, so the bot keeps waiting; an urgent one (priority 3 or more, or due today) is refused (`urgent_not_snoozable`). A Someday idea moves to the Inbox when its snooze ends. `snooze_due` returns the kind (task, question, idea); the `reminder` ping says "A bot's question is waiting again" (no bot words) or "Back in your Inbox: ...". Not covered: proposals, join requests and rule changes. Tests: pgTAP 074, `scripts/test-snooze-ui.mjs`.
- **Next release (start waits, migration 20261226080000):** two waits for all projects, set in Settings: wait before starting (`wake_delay_seconds`, default 60, 0 to 3600) and wait between starts (`wake_gap_seconds`, default 600, 0 to 14400). A bot is due when both have passed; work arriving during the second wait stays queued. Replaces the single 10 minute grouping window. A third start in a row that does nothing puts one "Stuck" item on the owner's list. Settings no longer shows the last-24-hours box (a bot's Usage tab has the counts). The wake setup copies one chat message that makes Claude create the scheduled task, with the bot's name first.
- **Next release (one project setting, migration 20261226060000):** the project's state and wake pace become one setting, Pause, Light or Focus (design doc decision-log row: "One setting per project, Pause / Light / Focus; Close is separate; no Focus limit; new projects start on Focus").
- **Next release (simpler waking and limits):** one setting per project (Pause, Light, Focus) on the project page, replacing the separate state and pace; two switches (starts, writes), both off after the release, with the numbers under Advanced; fixed ceilings in `_ceiling`; counts per bot over 24 hours (`owner_limits_overview`, `limits_overview` for the chief, `observer_overview` `limits`); alerts at about 80% and at 100% (table `limit_alerts`, shown on Today and sent as a ping of kind `limit` through the chief); the chief's tools `set_bot_limits`, `set_project_pace`, `set_limit_switch` and `limits_overview`. Migration 20261225000000.
- **v0.9.1:** lists made from reusable templates (`list_templates`, `list_template_items`, `lists`, `list_items`; docs/LISTS.md), Knowledge templates (kind `template`, system notes `template-<type>`) and rule 17 telling bots to use them, drag and drop in the template editor, refusal tool and code for the observer, and several app fixes.
- **Next release:** `owner_wake_status` also says why a queued wake is held (`held`: the bot's own limit, the all-projects limit, or empty wakes) and the bot page shows it in plain words; new tests cover several project bots waking at once (pgTAP 053) and lists as bots use them (`scripts/test-lists-bots.mjs`, in CI).
- **Next release (the chief of staff answers first):** a bot's question to the owner reaches the chief first (`questions_for_you` in its `my_brief`). It answers what the board, notes, Knowledge or an earlier owner answer settle with `chief_answer` (the answer plus its basis; the project wakes on it; marked as the chief's, never the owner's) or passes it on with `relay_to_owner` (the owner is notified). Approvals (money, sending, publishing, access, private items, recovery, or a question starting APPROVAL:) are flagged `tasks.owner_only` by a trigger and only the owner answers them; they ping the owner at once, as does any question when no chief is active. A question the chief neither answers nor passes on within 15 minutes goes to the owner anyway (`escalate_unanswered`, run by the five-minute tick). The owner sees what the chief answered or passed on (`owner_chief_answers`) and can correct it (`owner_correct_chief_answer`, which wakes the asking bot). Decision-log row added to the design doc.
- **Question kinds (security pass, v0.11.0):** `flag_needs_human` and `ask_owner` take `kind` (`information` or `permission`); only a question declared information, with no flagged words (a second net, normalised against look-alike letters and spaced letters), is open to the chief of staff; anything else goes to the owner alone (server function `declare_ask_kind`, column `ask_kind`). A joined question that asks permission hands the whole item to the owner. `chief_answer` notes always start with a fixed server line (information only, never approval). A bot's own words are never put into a ping. Test: `scripts/test-attacker-chief.mjs`.
- **Next release (after v0.15.0):** one setting per project, Pause, Light or Focus (`projects.state`; `wake_pace` is always null now): Pause never starts a bot and refuses bots adding or taking tasks, Light starts a few times a day with a weekly allowance, Focus has no limit of its own (only the ceilings); new projects start on Focus; closing is separate (`owner_close_project`, `owner_reopen_project`, remembered in `closed_from`). Work in a paused or closed project never counts as waiting or queues a start. Today and Approvals share one board. See the decision log for 2026-12-25.
- **v0.15.0:** a project name can be used only once (`owner_add_project` refuses it with `project_exists`, any case and spacing), so a join request matches exactly one project; a bot that finishes a task while more assigned work waits is queued for another wake (the finished task queues the bot that held it), and a 5-minute sweep (`wake_leftovers`) queues any bot with assigned work waiting, nothing queued and no wake for 2 hours; two empty wakes in a row still slow it to one a day, and every limit applies. The owner's "Tasks waiting to be sorted" item closes by itself when its project has nothing left to sort (`_close_sort_items`). The chief of staff has a read-only `project_status` (where every project stands: stalled, waiting_on_owner, working, ready, idle, empty or paused, each with a plain reason, plus the owner's next actions and a short line to read aloud; private projects and recovery never appear). What the chief reads shows a bot by its display name first: the rules server adds `<key>_display` beside a bot name and one `bot_names` map to the chief's results (the real name stays, tool calls need it), and `my_brief` carries a hint on open questions to record an answer the owner gave in chat with `chief_answer`.
- **Next release (after v0.11.0):** (1) a project can have a short goal (`owner_add_project(p_name, p_private, p_goal)`, up to 300 characters, shown in `my_brief`); (2) a rule change can be one numbered paragraph of the general rules, or one paragraph added to the end of any rule text (`propose_rule` with `rule_number`, column `rule_proposals.part`), applied to the current text when the owner approves, so an owner-edited rule keeps their edits, and an unedited whole-text proposal that is out of date is refused (`proposal_out_of_date`); the one pending "new default" for the Workers rule is replaced by an add-only Sprints paragraph; (3) a bot with exactly one project in its lane gets that project when `create_task` has no `project_id`, and `out_of_lane` says what to do; (4) tasks that stay unsorted ping the chief of staff again every 6 hours (`tasks_repeat`); (5) general rule 4 keeps client records, recordings and transcripts out of tasks and notes, rule 14 says to start a question with INFORMATION: or PERMISSION: if the tool has no kind field; (6) why a project has or has not woken is one plain state (`_wake_state`) in the app and in `observer_overview`; (7) the second sign-in step (`docs/SECOND_STEP.md`). Tests: pgTAP 058 to 061, `scripts/test-attacker-chief.mjs`.
- **Sprint loop (after v0.10.1):** `propose_sprint` now assigns each task to its bot, so approving the sprint (tasks go from someday to next) wakes them; `my_brief` shows `sprints` (goal, days left, report due or filed; the chief also sees reports filed and just-closed sprints); `sprint_tick` (five-minute tick) asks for reports one day before the end (the bots are woken, the report counts as waiting work) and pings the chief once when a sprint closes (ping kind `sprint`). Rules: worker role (file the report when due) and chief role (make sure reports are in, summarise, propose the next sprint only if the owner wants more). Test: `scripts/test-loop.mjs` section 5.
- **Proposed tasks (after v0.10.0):** tasks a project bot proposes (`create_task`, inbox, with a project) are listed in the chief of staff's brief as `proposed_tasks`, announced by one grouped ping (kind `tasks`, five-minute window, catch-up by the tick), reminded once after an hour (`sort_reminders`), and after a day one quiet owner-only item per project appears on Today (no phone alert). `update_task` with `owner_bot` now also assigns the task, so moving it to next wakes that bot (before, the wake looked at assigned_to only, so a sorted task never started). Test: `scripts/test-loop.mjs` section 4, pgTAP 057.
- **Ping volume (next release):** approvals, join requests, proposals and blocked work ping at once and are never grouped; plain questions are grouped in a three-minute window, review in ten minutes, a question the chief passed on in one minute, and anything arriving inside a window is caught by the five-minute tick (one catch-up ping per kind). The chief of staff's routine text is in `drafts/grok-ping-routine.md` (kept outside the repo with Robert's other drafts). Going live seeds the ping state so nothing already waiting is pinged again.
- **Next release (pings to the chief of staff):** the ping to Grok now also goes out for a question to the owner (`flag_needs_human`, `ask_owner`), a proposed shared note (`propose_system_memory`) and work handed in for review (before, review waited for the daily check or Robert talking to Grok). Anything arriving inside the quiet window of an earlier ping is caught by the five-minute tick (`ping_catchup`, one catch-up ping per kind). A `ping` event is logged only when the webhook was actually called; it is not logged when no webhook is set, when the ping is inside its quiet window, or for private and recovery items.
- **Next release (failed wakes):** a refused token (401/403), wrong Fire URL (404/410) or other 4xx pauses waking for that bot and puts one "Waking stopped working" item on Robert's list; 429, 5xx or no answer is retried (20 minutes later when rate limited) and after three in a row stops until new work arrives, with one item; failed wakes no longer use up the daily limits (`bot_wake.fail_streak`, `stopped_reason`; `owner_wake_status` returns `stopped`). Replacing the address or Resume clears it. The waiting work stays on the board. Work between projects: the chief's `create_task` takes `asked_by_bot`; when that task is done the asking bot is woken and its `my_brief` `my_requests` shows the request with the latest note as the answer (so the chief's sign-off note should carry the result). Tests: pgTAP 054, `scripts/test-loop.mjs` (in CI).
- **Next release (waiting on):** a blocked or waiting task says what it waits on in a note that starts "Waiting on:" (or through `flag_needs_human`). `waiting_check` (every minute, from the wake tick) asks a bot once, 10 minutes after it leaves a waiting task without a reason, and tells the chief once 30 minutes later. `waiting_on` (chief), `owner_waiting_on` (app), `project_status` and the standup read one list grouped by who it waits on. Private items and recovery never appear.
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

## Tasks for the owner

A bot passes `for_owner: true` to `create_task` to put a to-do on the owner's own list (level personal, owner "robert"), with its project and `asked_by` set to the bot that asked. Finishing it wakes that bot, and the line the owner types comes back in `my_brief` (`my_requests`). The chief of staff can move an existing task there with `update_task` `for_owner: true` (the owner can undo it), and the owner can move many at once with `owner_take_tasks` (the "tasks here are for you" button on a project). A task with the owner's name on it moves to the owner's list by itself (trigger `tasks_owner_named`), unless a bot is assigned to it or is working on it. None of this is an approval, and no bot can claim such a task or see it as available work. Migration `20261226200500_tasks_for_owner.sql`.
