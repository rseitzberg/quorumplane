# Platforms

How to connect each bot platform to the rules server. Each entry will record the
date it was last checked.

The rules server speaks MCP over HTTP (stateless JSON) and takes `Authorization: Bearer <token>`.
Per-platform connection steps are untested until each is tried on the demo (runbook 2.x); do not
treat the table as confirmed.

| Platform | How it connects | Last checked |
| --- | --- | --- |
| Claude | Custom connector with the server URL, OAuth with dynamic client registration. **Tested: works end to end on the demo (2026-12-21).** Static header auth is beta for a limited set of organizations only | 2026-12-21 |
| ChatGPT | chatgpt.com/plugins, plus, **Add custom MCP server**, enter the URL, choose OAuth. Supports DCR and Client ID Metadata Documents, streaming HTTP and SSE. Write tools ask for confirmation unless marked read-only. Plans and regions are not stated in the docs. **Untested** | 2026-12-21 |
| Gemini | gemini.google.com on a computer, Settings, Connected Apps, Add a custom app, enter the URL (DCR needed, else enter credentials). US only, 18+, personal Google account, English only, web app to set up and then also works on mobile. Forum reports of OAuth stopping after the callback exist. **Untested** | 2026-12-21 |
| Grok | grok.com/connectors, New Connector, Custom, enter the URL. The page does not say which auth methods are supported. Server must be public. **Untested** | 2026-12-21 |

Sources: OpenAI developer mode guide, Google Gemini help (custom apps), Grok connectors docs.
Our OAuth metadata lives under the Supabase auth address, so each platform's discovery needs a
real test before this table is trusted.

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
