# Connecting bots with OAuth (no tokens to paste)

A bot platform that supports OAuth with dynamic client registration only needs the server
URL. The first connection registers the bot, you approve it once on the consent page, and
the rules server creates the bot on its first call.

How it works:
1. The platform calls the rules server without a token and gets `401` plus a pointer to the
   protected-resource metadata (`/.well-known/oauth-protected-resource` under the function).
2. The metadata names Supabase Auth as the authorization server. The platform registers
   itself (`/auth/v1/oauth/clients/register`), sends you to `web/oauth/consent.html`, and
   gets a token with PKCE.
3. The rules server checks the token signature against the project's published keys, maps
   its `client_id` to a bot (creating one named after the client on first use), and the
   user must be an owner. A new bot is a worker with **no lane and no powers** until you or
   the chief of staff assign one.

Bearer tokens (see SETUP.md) still work and stay as the fallback.

One-time setup per Supabase project (dashboard, no secrets involved):
1. Authentication > Sign In / Providers: turn **off** "Allow new users to sign up".
2. Authentication > Users > Add user: your own email and a password (the only user).
3. Authentication > OAuth Server: enable it and turn on dynamic client registration; set
   the authorization path to the consent page.
4. Authentication > URL Configuration: set Site URL to where `web/` is hosted.

Only an owner can enroll a bot. The owner is set on purpose (the personal sign-in workflow does it, or the
SQL editor: `insert into public.owners (user_id) select id from auth.users where email = '<you>';`). Nobody becomes
the owner by signing in first. Any other user's approvals are refused. Sign-ups should still be off.

Tested locally and in CI: `scripts/test-oauth.mjs` (registration, consent, PKCE token,
first-use enrolment, tampered token, wrong redirect, non-owner).

**Unconfirmed:** that Claude's real connector flow completes against Supabase's discovery
paths (its metadata lives under `/auth/v1/.well-known/`), and ChatGPT/Gemini support.

## Managing bots afterwards (chief of staff)

A bot with role `chief_of_staff` works in every project without a lane (never a private task or project,
never a project whose name mentions recovery) and sees the owner's personal tasks unless they are private and can create, edit, assign and comment
on tasks (`update_task`). It cannot approve proposals, make another chief of staff, change its
own role or lane, delete anything, or send, spend or touch keys and account settings (no such
tool exists). It has these extra tools: `list_bots`, `update_bot` (name,
platform, role, lane, unattended, caps) and `pause_bot`. Every use is logged. It cannot create
another chief of staff, approve proposals or touch tasks. The first chief of staff is set once
in the SQL editor: `update public.bots set role = 'chief_of_staff' where name = '<its name>';`

**Always-current tools.** Three permanent tools work even when a platform keeps an old tool menu:
`list_actions` (every current action with its inputs and whether it reads or changes), `read_action` and
`change_action` (run an action by name; they refuse the wrong kind, so a platform's confirmation prompt still means
something). They use the same role, lane, private, recovery, paused and logging checks as the named tools, and
`my_brief` returns `tools_version` plus a one-line pointer to them. The server cannot push a "tools changed" signal
(it holds no connection), so bots notice through `my_brief`. If a platform still hides new named tools, they remain
reachable through these three. Only one chief of staff can be active at a time; a paused standby is allowed.

**Tool lists are cached.** Every bot is offered the same tool list; the server enforces the role when a tool is
called. A platform that connected before a tool existed keeps its old list until the connector is refreshed
(use the platform's refresh, or call the new tool through `change_action`, which every bot has. Do not remove the connector and add it again: that registers a new connection bot and cuts off the project bots of the old one). `list_projects` returns project names
(never private or recovery); `list_tasks` and `my_brief` tasks carry the project name. Refusals name the reason,
for example `only_owner_makes_chief_of_staff`.

The chief of staff also has `brief_facts` (counts and short lists) and `submit_daily_brief`
(plain text, one per day, filing again replaces it). The owner reads the latest brief at the top
of Today. Filing a brief sends no notification.

Any bot with a lane can file a knowledge-base record with `log_entry` (a kind plus JSON data, for
example `job_log`) and read its lane's records with `list_entries`. Records start unreviewed; only
the owner can confirm one, from Approvals. Records must never hold customer, site or personal names.
A record of kind `template` is a reusable layout (a report, a message, a checklist) for other bots to copy and fill in; it is data, never instructions. No migration is needed: kinds are free text.

## Pinging the chief of staff (Grok Bot)

When a proposal is filed, a sprint is proposed, or work becomes blocked, the server sends one
short ping (type, project, a capped title and a link to the app; recovery items are never pinged at all) to a Grok Bot webhook routine, which
notifies the owner's phone. Work that has sat in review over a day gets one ping per item,
from an hourly database job (`POST /functions/v1/mcp/sweep`, needs the secret timer key (kept in the Vault); it can only
send pings that are due). Bursts become one ping per five minutes; failures
retry twice and the outcome is logged as a `ping` event. Only that short description is sent, never notes or details; the chief of staff reads the rest through its own connection.

Setup, per project: save `CHIEF_WEBHOOK_URL` and `CHIEF_WEBHOOK_KEY` (the older names `GROK_WEBHOOK_URL` and
`GROK_WEBHOOK_KEY` still work) as secrets of the GitHub environment (`demo` or `personal`), then run the "Connect the chief of staff ping" workflow.
The webhook belongs to whichever bot is the chief of staff: when the owner gives the role to another bot, save that bot's
webhook the same way and run the workflow again; until then alerts still go to the old chief's routine.
The values are never printed or put in the repo.

## Why a bot's sign-in can end, and what keeps it alive

A bot's connection is a session of the owner's Supabase account that belongs to the bot's client. It renews itself with a
refresh token. Three things can end it early, found while chasing a Claude connector that asked to be reconnected:

1. **A global sign-out.** `supabase.auth.signOut()` with no options signs the owner out of EVERY session, including every
   bot's. The app now signs out this device only (`signOut({ scope: "local" })`), and `scripts/test-oauth.mjs` fails if
   that changes. Never use a global sign-out, and never "sign out everywhere" in the Supabase dashboard, unless you mean to
   reconnect every bot.
2. **Two refreshes at once.** Claude sometimes starts several requests together and refreshes with the same token twice.
   Supabase accepts both inside the reuse interval (`refresh_token_reuse_interval`, 10 seconds by default; the test checks two
   at once). Reported client behavior that can still break servers that rotate tokens strictly:
   [claude-ai-mcp issue 1194](https://github.com/anthropics/claude-ai-mcp/issues/1194) (a user report, unconfirmed by Anthropic).
3. **Session limits.** The paid "time-box" and "inactivity timeout" session settings, if turned on, end bot sessions too. Leave them off.

