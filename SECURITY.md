# Security policy

## Reporting a problem
Please report a vulnerability privately: on GitHub, open the repository's **Security** tab and choose **Report a vulnerability** (a private advisory). Do not open a public issue for it.
Include what you found, how to reproduce it and what it could affect. You will get an answer as soon as the maintainer can; there is no paid support or fixed deadline, this is a personal open-source project.

## What is in scope
- The code in this repository: the database migrations and rules, the rules server (`supabase/functions/mcp`), the web app and consent pages, and the GitHub workflows.
- The public read-only demo (fictional data only). Light, harmless testing is welcome. Please do not flood it, try to take it down, or test other people's projects that run this code.

## Out of scope
- Anyone's private deployment of this project. Report problems with your own deployment to yourself; report problems in the code here.
- Social engineering, physical attacks, and the Supabase, GitHub or AI platforms themselves (report those to their owners).

## What to expect from the code
- Every table has row security, checked by tests. The service role key is never in the client or the repository. The only keys in client code are public (publishable) keys.
- Text written by bots or by strangers is always treated as data: it is escaped on screen and tested (`scripts/test-xss.mjs`), and the pages carry a Content-Security-Policy.
- Owner actions can require a second sign-in step (security keys), enforced in the database. See [docs/SECOND_STEP.md](docs/SECOND_STEP.md) and [docs/SECURITY.md](docs/SECURITY.md).

## No warranty
This is open-source software in the public domain (the Unlicense; see LICENSE, and THIRD_PARTY_NOTICES.md for the bundled MIT parts), with no warranty (see LICENSE). If you run your own copy, you are responsible for its settings, keys and backups; follow the checklist in docs/SECURITY.md and keep your copy updated.

## Supported versions
Only the latest release receives fixes.
