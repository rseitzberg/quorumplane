# Platforms

How to connect each bot platform to the rules server. Each entry will record the
date it was last checked.

The rules server speaks MCP over HTTP (stateless JSON) and takes `Authorization: Bearer <token>`.
Status, as of 2026-12-23: **Claude** and **Grok** are tested and in daily use (Claude connects through a custom connector, Grok
is the chief of staff and sends the phone alerts). **ChatGPT** and **Gemini** are still untested here; their steps below come from
the platforms' own documentation, not from a run. Do not treat an untested row as confirmed.

| Platform | How it connects | Last checked |
| --- | --- | --- |
| Claude | Custom connector with the server URL, OAuth with dynamic client registration. **Tested: works end to end on the demo (2026-12-21).** Static header auth is beta for a limited set of organizations only | 2026-12-21 |
| ChatGPT | chatgpt.com/plugins, plus, **Add custom MCP server**, enter the URL, choose OAuth. Supports DCR and Client ID Metadata Documents, streaming HTTP and SSE. Write tools ask for confirmation unless marked read-only. Plans: OpenAI's help page says custom MCP with write tools is for Business and Enterprise/Edu, and Pro gets read/fetch only; a third-party guide says developer mode is on Plus too (**disputed**). Free has no custom MCP. **Untested** | 2026-12-21 |
| Gemini | gemini.google.com on a computer, Settings, Connected Apps, Add a custom app, enter the URL (DCR needed, else enter credentials). US only, 18+, personal Google account, English only, web app to set up and then also works on mobile. Forum reports of OAuth stopping after the callback exist. **Untested** | 2026-12-21 |
| Grok | grok.com/connectors, New Connector, Custom, enter the URL. The page does not say which auth methods are supported. Server must be public. **Tested: connected as the chief of staff (demo 2026-12-21, personal 2026-12-22), alerts to the phone work** | 2026-12-22 |
| Antigravity (app, CLI) | Custom MCP server with the server URL, OAuth with dynamic client registration, redirect `https://antigravity.google/oauth-callback`. A scripted sign-in with that redirect works against a local stack (registration, approval, refresh, join code). **Untested with Antigravity itself** | 2027-01-01 |
| Antigravity on the web (Remote Agents) | No way to add a custom MCP server there: Google documents marketplace plugins only, and the web version's Plugins page showed no such option (checked on a phone, 2027-01-01). Possible route: a bot token (SETUP.md) stored as a **network secret** for the server's host, and plain HTTPS calls. The token route works locally; **untested with Antigravity** | 2027-01-01 |

Sources: OpenAI developer mode guide, Google Gemini help (custom apps), Grok connectors docs, antigravity.google/docs/mcp and /docs/remote-agents.
Our OAuth metadata lives under the Supabase auth address, so each platform's discovery needs a
real test before this table is trusted.

## Waking a bot, per platform

Quorumplane can start a bot when it has work, where the platform has an inbound trigger. The owner saves an address and a
key for the bot; both are write-only (`supabase/functions/mcp/wake.ts` shows what each platform is sent).

| Platform | Inbound trigger | Notes |
| --- | --- | --- |
| Claude project | API trigger of a scheduled task (Fire URL and token) | In daily use |
| Grok bot | Webhook trigger of one of the bot's routines ([docs](https://docs.grok.com/grok-bot/routine-triggers), read 2026-12-30) | **Untested.** The address must be on the same host as the chief of staff's webhook, or one listed in the `WAKE_HOSTS` secret |
| Gemini app | None found (2026-12-27) | It checks in on its own schedule |
| Antigravity on the web | None found (2027-01-01) | Scheduled cloud automations need Google AI Pro or Ultra |

## Grok Bot (notifications and connector)

- Tested 2026-12-21: a Grok Bot webhook routine that is posted to with `Authorization: Bearer <key>`
  (JSON body) does trigger a phone notification. The test ping reached both an iPhone and an iPad.
  This is how the server alerts the owner when push is unavailable (see docs/OAUTH.md).
- Grok Bot's custom connector form (per its docs, desktop app: Connect apps, Add a custom connector,
  Remote HTTPS) takes a server URL, optional HTTP headers and an optional OAuth Client ID. Whether
  it registers itself with our server without a Client ID was **tested 2026-12-21 on the demo: it
  does**. Grok Bot added the custom connector from the URL alone, Robert signed in once, and a
  `my_brief` call returned the new bot's real brief ("OAuth bot ...", role worker, no lane). No
  Client ID or token was entered.

## Capability table

What each bot or chat says it can do is kept in the app (Bots, Capabilities) from reports made with the prompt in
`docs/CAPABILITY_PROMPT.md`. Reports are claims, not facts: each item is marked claimed, documented (has a vendor
link), unsure, disputed (a vendor page or test says otherwise) or proven (a done test task). Higher plans are stored apart
and never count for routing. Real reports stay in Robert's own setup, never in this repository.

## Grok Bot: approval rule (add before the personal go-live)

Grok Bot decides which actions need Robert's approval through Auto Review and "Ask first" custom rules (Grok's
documentation: docs.grok.com/grok-bot/approvals-security-and-privacy, not re-checked by this repository). The Quorumplane
rules server limits only what Grok does inside Quorumplane. Gmail, Calendar, Drive and phone actions are outside it, so
add this under Custom rules as an "Ask first" rule:

> Ask me first before spending or moving money, sending any message or email as me or calling anyone, permanently deleting anything, sharing files, or changing passwords, permissions or account settings.

Also keep Auto Review on, and do not save a payment card in Grok's Vault. A bot can still do everything the rules server allows, including the
chief of staff's full access with its holdbacks (approving its own proposals, money, passwords, recovery).

