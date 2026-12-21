# Platforms

How to connect each bot platform to the rules server. Each entry will record the
date it was last checked.

The rules server speaks MCP over HTTP (stateless JSON) and takes `Authorization: Bearer <token>`.
Per-platform connection steps are untested until each is tried on the demo (runbook 2.x); do not
treat the table as confirmed.

| Platform | How it connects | Last checked |
| --- | --- | --- |
| Claude | Custom connector with the server URL. Whether a custom connector can send a static bearer header is **unconfirmed**; the design lists this as an open item | not yet |
| ChatGPT | not yet | not yet |
| Gemini | not yet | not yet |
| Grok | not yet | not yet |
