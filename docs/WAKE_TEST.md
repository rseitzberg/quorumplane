# Waking a Claude project from outside (test)

Grok can be pinged by a webhook. A Claude project cannot receive one directly, but a Claude scheduled task can have an
**API trigger**: a POST to the task's own fire URL starts a new run of that task. This repository has one manual
workflow, **Wake a Claude project (test)**, that fires one such task once, so the idea can be tested before anything is built.

Status: research preview on Anthropic's side. Source: [Automate work with scheduled tasks](https://code.claude.com/docs/en/routines)
(API trigger, `/fire` endpoint, limits) and [Projects](https://code.claude.com/docs/en/claude-projects) (a task made from a
project runs as threads in that project). Not confirmed: whether an API trigger works on a task made from inside a
project, and whether a chat-type task (no repository) can have one. That is what the test finds out.

## What the workflow does

- Reads `CLAUDE_WAKE_URL` and `CLAUDE_WAKE_TOKEN` from the chosen environment's secrets. They are masked and never printed.
- Refuses any URL that is not a Claude task fire URL, so the token cannot be sent anywhere else.
- Sends one message, "There is waiting work in Quorumplane.", with the beta header `experimental-cc-routine-2026-04-01`.
- Prints only the HTTP status and the answer's type, never the answer (it contains a session link).

The message is wrapped by Anthropic as untrusted text. The task's own saved prompt must hold the real instruction
(check `my_brief`, do what the rules say); the message only means "there is work". A fire is not an approval: the saved
prompt cannot approve spending, sending or publishing.

Limits (from the docs): 30 fires an hour per task, 100 an hour per account; fires draw on the subscription's usage like any run.

## Design for the real thing (not built)

1. **When to wake.** The server wakes a project bot only when it has waiting work: a task it can claim, an answer to
   something it asked (`my_requests`), or a send-back. Never for read-only changes or its own actions.
2. **Group changes.** Wakes are rate-shaped: after the first change, wait 10 minutes and send one wake for everything that
   arrived. A change while a wake is already running adds nothing.
3. **Limits.** At most 6 wakes per project per day (owner can change it), and never more than the platform's 30 an hour.
   Paused bots, parked or closed projects and bots over their usage block are never woken.
4. **Runaway stop.** If two wakes in a row end without the bot claiming or answering anything, wake that project at most
   once a day until it does, and tell the owner. A wake counts as handled when the bot calls `my_brief`.
5. **Where the URL and token live.** Not in the database and never in the repository. Per project, as secrets of the
   rules server (set from a workflow like the chief's ping, approved by the owner); the database keeps only counters
   (last wake, wakes today, empty wakes in a row).
6. **Cost of a wake that finds nothing.** One cold Claude session: project instructions, the tool list and one
   `my_brief` call, then it stops. The token cost is not documented and not measured yet; the test should read the
   usage page before and after one wake to get a number. The limits above exist so empty wakes stay rare.

## As built (v0.9.0)

The wake test passed on 2026-12-23: an API trigger on a scheduled task owned by a project opened a new thread in that
project, and its bot claimed the waiting task. The design above is now built, with these differences:

- **Where the URL and token live.** In Supabase Vault (encrypted), not in a function secret. The owner pastes them once on the
  bot's page; `owner_set_wake` is write-only and nothing ever returns them. Only `wake_claim`, callable by the rules server alone,
  decrypts them, for one call. No bot tool, screen or log shows them. Removing the setup deletes the secret.
- **What wakes a bot.** A task assigned to it (status next) or an answer to something it asked. Never a paused bot, a bot under a
  usage block, a bot whose project is parked or closed, or a bot with no waiting work.
- **Grouping.** After the first change, wait 10 minutes (setting `wake_group_seconds`), then send one wake for everything waiting.
- **How often, and the limits.** One choice per project (Off, Light or Focus, `owner_set_project_wake_pace`); the starts limit switch
  (off after the release) decides whether Light's number (2 a day to begin with) and the total across projects (`owner_set_wake_limits`) are
  enforced. Focus never has a number; a fixed ceiling (75 a day per project, 200 in all) always applies. After two wakes in a row in which a
  Light bot wrote nothing, at most one wake a day until it does, while the starts limit is on.
- **Sending.** A database job calls the rules server every 2 minutes (`/wake-tick`); it sends the fixed text "There is waiting work in
  Quorumplane." to the stored fire address (checked to be Anthropic's), and records only the HTTP status and counts (`wake_log`).
- **Setup screen.** On a bot's Connections tab: paste the address and token once (no number to type), pause or resume, replace, remove. The pace is chosen on the project and in Settings, which also shows the totals and, under Advanced, the numbers.
- **Tested on the demo (2026-12-23).** A manual workflow (`test-wake-demo.yml`) saved a made-up address in Vault, saw the two-minute job try it (the real Claude address answered 401 for the fake token, as expected), and removed it with Vault left empty. A real wake of a real project was tested earlier (the passed test above).
- **Not built yet.** An owner alert when a project wakes twice with nothing
  to do, and app-managed schedules (these should reuse the same caps).
