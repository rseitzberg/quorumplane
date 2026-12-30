# Bot usage and the automatic stop

Quorumplane counts what each bot does **inside Quorumplane** so the owner can compare bots and catch one that is stuck in a loop.
It cannot see how much of a bot's own plan (tokens, cost) a platform charges, and shows no estimates of that.

## What is kept
Small hourly totals per bot (project bots separately from their connection): calls, reads, changes, refused calls, calls stopped by
the limit, bytes in and out, tasks/notes/entries added, tasks finished (moved to review or done), claims and releases. Hours older
than 8 days roll into daily totals (kept 120 days). For loop detection a short hash of each call (tool plus inputs) is counted per 10
minutes and kept 3 hours; the inputs themselves are never stored. No request or answer content is stored.

## What is flagged (one open episode per bot, with a plain reason)
| Sign | Warning | Stopped |
| --- | --- | --- |
| The same call with the same inputs (heartbeat excluded) | 30 in 10 minutes | 100 in 10 minutes |
| Calls refused in a row | 15 | 100 |
| Tasks picked up and given back | 8 claims and 8 releases in an hour | |
| Calls in the last hour (sliding) | 150 (chief 300; a connection with project bots 500) | 400 (chief 800; connection 1200) |
| Over 5 times its own normal hour with nothing finished in 2 hours | yes (needs a week of history and 100+ calls) | Sorting counts as finishing: 3 or more different tasks really changed by the chief of staff (a new project, owner, status or detail) in 2 hours. The same change repeated, one task changed over and over, or refused calls do not count (setting `usage_sort_progress`). |

The numbers come from what normal work looks like: one task is about 20 to 30 calls, a heartbeat adds up to 12 an hour, an hourly
check-in 2 or 3, a very busy worker hour about 100 and a chief's review sweep over 17 projects 100 to 150. Warning is 1.5 times a very
busy hour and the stop is 4 times. They are starting figures; the owner changes them (`owner_set_usage_limits`) and can switch the
automatic stop off (`usage_brake_on`).

## What happens
1. **Early warning:** one ping to the chief of staff (fixed text, no names). Its brief lists the alert (`usage_alerts`). The chief
   tells the owner and asks: leave it running or pause it.
2. **Answer:** the owner answers in the app, or tells the chief, who records it with `usage_owner_answer`.
3. **No answer:** after 15 minutes (setting) the alert says `may_pause`, a second ping goes out once, and the chief may pause the bot.
   If the owner said leave, or paused it, or the problem stopped, there is no second ping.
4. **The high limit:** applies to every bot including the chief and needs no chief connected. The server refuses that bot's tool calls
   for 30 minutes (setting) with a clear message, logs it and pings once. A project bot's stop does not stop its siblings; a stop on the
   shared connection stops its project bots too. The owner can lift a block in the app. The app itself is never affected.

The chief cannot pause itself, change limits, or lift a block; only the owner can.
Checked every 5 minutes by `usage_tick` (a database job calls `/usage-tick`).

## Usage report for choosing limits

`scripts/usage-report.sql` is read only. It lists, per bot and per day since a date you give, the calls, tasks added, entries added
and starts (wakes sent), then each bot's busiest day and a suggested daily limit (busiest day x 1.5, rounded up) and the busiest day for all
bots together. Run it against your own project with `psql "$DATABASE_URL" -v since=2026-12-25 -f scripts/usage-report.sql`, or paste it into the
Supabase SQL editor after replacing `:'since'` with a quoted date. It prints counts and bot names only. Days are UTC days.

Per-tool counts: the observer overview (read_action observer_overview) has tool_counts, the tools each bot called per day for the last three days (top 12, names and counts only, kept 30 days). Use it to see what a busy bot is doing before choosing a limit.
