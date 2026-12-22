# The public demo

`web/demo/` is a public, view-only showcase. It needs no sign-in and has no database connection:
`web/app/demo-data.js` holds an invented head of marketing at a small software startup and their team (six bots on five platforms, one chief of staff, eight
projects: a product launch, pricing page, newsletter, sales deck, engineering handoff and personal ones, a sprint with reports, proposals, knowledge records, a personal task list, a daily brief and
two weeks of activity), and the same screens as the real app draw from it. Dates are offsets from today,
so it never looks stale.

- Nothing private can leak, because the page never asks any database for anything. The "private items"
  feature is explained on the About page instead of being shown.
- Every button is switched off. Light/dark mode and color schemes work (stored on the visitor's device).
- The seed cannot touch the personal project: there is no seed to run, only static files.

## The staging database

The demo Supabase project is still where bots and the owner test the real thing (sign in, connect a bot).
It is not shown to visitors, and its logged-out read access (`public_read`) is switched off
(`supabase/demo-setup.sql`). The switch and its policies stay in the schema, covered by the database
tests, in case a live view is ever wanted again.

Keeping staging tidy (proposal, not yet built): a weekly scheduled job that removes tasks, proposals,
entries and sprints created by test bots, keeps the owner login, the bot rows and their connections, and
leaves the append-only event log alone (events attached to a deleted task are kept with the task link
cleared). Run it only when `deployment_settings.environment = 'demo'`.
