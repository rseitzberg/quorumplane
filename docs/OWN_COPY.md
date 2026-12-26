# Your own copy

The shortest path to your own working Quorumplane: one Supabase project, one login that is the owner,
and the rules server your bots connect to. No demo data and no backups to start with; one GitHub environment is needed only for the sign-in workflow in step 6.

**Status.** Steps 4 and 5 and the safety checks were run word for word on a local Supabase stack on 2026-12-23 (the login
made through the local auth API instead of the dashboard): the owner script refuses the placeholder address and a
second run, and a logged-out request returns `[]`. Re-run on 2026-12-24 against the current migrations (a fresh local stack; the local stack also loads `supabase/seed.sql`, which a hosted `db push` does not, so a real new owner sees empty screens while the local one sees two demo projects): placeholder email refused, owner made, second run refused, logged-out request `[]`, the new owner can read the board, the rules server answers 401 without a token. Local Supabase allows sign-ups by default, so the "turn sign-ups off" step 4 matters on the hosted project: a test sign-up succeeded locally. Re-run on 2026-12-26 at v0.19.0 on a fresh local stack: migrations, owner script (refuses a placeholder and a second run), logged-out read `[]`, the rules server answering 401 without a token, and step 3b (three timer jobs, timer calls without the secret refused). Not yet run on a fresh hosted project by anyone but the maintainer's own
(no stranger has followed it end to end; if you do, please say what broke). The steps that can only be checked on a real hosted
project are: creating the project and login in the dashboard (1, 4), `link`, `db push --remote` and `functions deploy` (2, 3),
and everything in steps 6 and 7 (your own site, the `personal` environment, the sign-in workflow).

You need: Git, Node.js 20 or newer, a free [Supabase](https://supabase.com) account, a [GitHub](https://github.com) account, a free static host for the app (Cloudflare, Netlify or similar, ideally with a domain name you own), and about an hour. Docker is not needed for this guide. The commands were checked with Supabase CLI 3.7.0; `npx` will offer to download the CLI the first time (answer `y`), and newer versions may differ.

## 1. Create the project

In Supabase, create a new project. Note its **project ref** (the 20 letters in its address) and the
**database password** you chose. Keep the password in a password manager, never in a file or chat.

## 2. Get the code and send the database to your project

First make your own copy on GitHub: open [the repository](https://github.com/rseitzberg/quorumplane), press **Fork**, and then
clone **your fork** (the sign-in workflow in step 7 runs from your own copy of the repository, not the original). Replace `<you>` with your GitHub name:

```sh
git clone https://github.com/<you>/quorumplane.git
cd quorumplane
npx supabase login          # opens a browser to sign in to Supabase
npx supabase link --project-ref <your project ref>      # asks for the database password from step 1
npx supabase db push --remote     # applies every migration to your project
```

`--remote` matters: without it, `db push` sends the migrations to a *local* test database, not your project.
Say `y` when it lists the migrations. It takes a minute or two.

## 3. Deploy the rules server

```sh
npx supabase functions deploy mcp --no-verify-jwt --use-api --yes
```

(`--use-api` builds the function on Supabase's side, so you do not need Docker.)

Bots authenticate with their own token or sign-in, not a Supabase login, which is why the check is off here.
The server address is `https://<your project ref>.supabase.co/functions/v1/mcp`.

## 3b. Start the timers

The database runs three timers that nothing else starts: an hourly check for work waiting in review, a five-minute check of bot usage and limits,
and a one-minute check that starts bots when they have waiting work. Without them bots are never started by the app and no usage warning
or reminder is sent. They are made by `supabase/personal-setup.sql`, which also switches on the timer secret (a random secret the
migrations stored in your project's Vault; the rules server refuses timer calls without it, and nothing is left for you to copy or set).

1. Open `supabase/personal-setup.sql` and replace `__REF__` (three times) with your project ref from step 1.
2. Paste the whole file into the dashboard's SQL editor and press Run. It prints only `DO` when it worked.
3. If it prints `review sweep not scheduled`, the `pg_cron` or `pg_net` extension is off: Database > Extensions, switch both on, run the file again.
   Running it twice is harmless.

Check: Database > Extensions > pg_cron shows `review-sweep`, `usage-tick` and `wake-tick` under its jobs, or run `select jobname from cron.job;`.
Skipping this step leaves the timer addresses open to any caller until you run it (the rules server accepts a call with no secret
until the setup has switched the requirement on).

The security key check (the "Require password and key" sign-in) is a second function, `key`, deployed with
`npx supabase functions deploy key --no-verify-jwt --use-api --yes`. It is optional; start with [SECOND_STEP.md](SECOND_STEP.md) when you want it.

## 4. Lock the front door, then create your login

In the Supabase dashboard:

1. Authentication > Sign In / Providers: turn **off** "Allow new users to sign up".
2. Authentication > Users > Add user > Create new user: your email and a password of 12 or more characters,
   with **Auto Confirm User** ticked.

## 5. Become the owner

Open `scripts/become-owner.sql`, change the one email address on the line marked `CHANGE ME`, paste the
whole file into the dashboard's SQL editor and press Run. It refuses if an owner already exists, if the
email is not exactly one confirmed login, or if you forgot to change the address. Nobody becomes the owner
by signing up: that rule was removed on purpose and must not come back.

## 6. Put the app on the web

The app is the static files in `web/app/`. Your own site is built from them by `scripts/build-personal-site.mjs`, which points it at your
project only (no demo, no one else's project address) and adds the security headers. Any static host that runs a build command and takes
a variable works; Cloudflare Workers (free, connected to your fork) is the one tested:

- Build command: `node scripts/build-personal-site.mjs`  Output folder: `dist-personal`  (Workers: deploy command `npx wrangler deploy`;
  `wrangler.jsonc` turns off the `workers.dev` address, so also add a custom domain in the Worker's Settings, or delete those two lines to get a
  `workers.dev` address while you try it).
- One variable, `PERSONAL_CONFIG`, with three values separated by spaces: `<project address> <publishable key> <site address>`, for example
  `https://abcdefghijklmnopqrst.supabase.co sb_publishable_... https://app.example.com`. The first two are in the Supabase dashboard under
  Project Settings > API (the **publishable** key, never the secret one); the third is where the app will live, with no path at the end.
  A fourth value (the domain security keys are tied to) is only needed if you later turn on the second step ([SECOND_STEP.md](SECOND_STEP.md)).
- The GitHub Pages site of your fork is only the public demo; leave it alone.

Details and the checks the build makes: [PERSONAL.md](PERSONAL.md), "Your own address".

## 7. Tell your project where the app is, then sign in

1. On your fork, open the **Actions** tab and press the green button to enable workflows (forks start with them off).
2. Settings > Environments > New environment, named `personal`. Add two secrets: `SUPABASE_PROJECT_REF` (the project ref from step 1) and
   `SUPABASE_ACCESS_TOKEN` (Supabase dashboard > your account > Access Tokens > Generate; treat it like a password). Add two variables:
   `SITE_URL` (the site address from step 6) and `CONSENT_PATH` (`/oauth/consent-personal.html`).
3. Actions > "Set up the personal project's sign-in" > Run workflow. It turns sign-ups off, sets the site address and redirect list, turns on the
   sign-in the bots use, and makes your one login the owner if step 5 has not already. It prints only on/off values.
4. Actions > "Set the app address used in alerts and links" > Run workflow (target `personal`). The rules server uses it for links back to the app.

Open your site address, sign in with the login from step 4. A new owner sees empty screens; open **Projects** and add a project.

## 8. Connect a bot

Use the in-app Connect card and [CLAUDE_PROJECTS.md](CLAUDE_PROJECTS.md) or [PLATFORMS.md](PLATFORMS.md).
Per-bot tokens are the advanced fallback ([SETUP.md](SETUP.md), "Connect a bot").

## Checks that you are safe

- Signed out, the app shows only the sign-in form.
- `https://<your project ref>.supabase.co/rest/v1/tasks?select=id` with only the publishable key returns `[]`.
- Running `become-owner.sql` a second time says an owner already exists.
