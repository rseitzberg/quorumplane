# Your own copy

The shortest path to your own working Quorumplane: one Supabase project, one login that is the owner,
and the rules server your bots connect to. No demo data and no backups to start with; one GitHub environment is needed only for the sign-in workflow in step 6.

**Status.** Steps 4 and 5 and the safety checks were run word for word on a local Supabase stack on 2026-12-23 (the login
made through the local auth API instead of the dashboard): the owner script refuses the placeholder address and a
second run, and a logged-out request returns `[]`. Re-run on 2026-12-24 against the current migrations (a fresh local stack; the local stack also loads `supabase/seed.sql`, which a hosted `db push` does not, so a real new owner sees empty screens while the local one sees two demo projects): placeholder email refused, owner made, second run refused, logged-out request `[]`, the new owner can read the board, the rules server answers 401 without a token. Local Supabase allows sign-ups by default, so the "turn sign-ups off" step 4 matters on the hosted project: a test sign-up succeeded locally. Not yet run on a fresh hosted project by anyone but the maintainer's own
(no stranger has followed it end to end; if you do, please say what broke). The steps that can only be checked on a real hosted
project are: creating the project and login in the dashboard (1, 4), `link`, `db push --remote` and `functions deploy` (2, 3),
and everything in step 6 (fork, Pages, the `personal` environment, the sign-in workflow).

You need: Git, Node.js 20 or newer, a free [Supabase](https://supabase.com) account, a [GitHub](https://github.com) account (the app is published with GitHub Pages from your own copy of this repository), and about an hour. Docker is not needed for this guide. The commands were checked with Supabase CLI 3.7.0; `npx` will offer to download the CLI the first time (answer `y`), and newer versions may differ.

## 1. Create the project

In Supabase, create a new project. Note its **project ref** (the 20 letters in its address) and the
**database password** you chose. Keep the password in a password manager, never in a file or chat.

## 2. Get the code and send the database to your project

First make your own copy on GitHub: open [the repository](https://github.com/rseitzberg/quorumplane), press **Fork**, and then
clone **your fork** (you will push to it in step 6, which you cannot do to the original). Replace `<you>` with your GitHub name:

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

## 6. Open the app

The app is the static files in `web/` (the app in `web/app/`, the bot sign-in pages in `web/oauth/`).

1. Open `web/projects.js` in your clone and put your own project address and publishable key in `QP_PROJECTS.personal`
   (Supabase dashboard > Project Settings > API). Set `QP_SITE` to where you publish the folder. Both are
   public by design; never put a secret key here. Leave `demo` alone, or point it at a second project of yours.
2. Check `defaultProject` in `web/app/config.js` says `personal`.
3. Commit and push that change to your fork's `main` branch. On your fork, open the **Actions** tab and press the green
   button to enable workflows (forks start with them off). Then Settings > Pages > Source: **GitHub Actions**. The
   `pages.yml` workflow publishes `web/` on every change to it (run it by hand from the Actions tab the first time if
   nothing happened). Your app is then at `https://<you>.github.io/quorumplane/app/`.
4. Tell your project where its sign-in pages are: run the "Set up the personal project's sign-in" workflow
   (Actions tab, pick it from the list, Run workflow). It needs a GitHub environment named `personal`
   (your fork's Settings > Environments > New environment) holding two secrets: `SUPABASE_PROJECT_REF` (the project
   ref from step 1) and `SUPABASE_ACCESS_TOKEN` (Supabase dashboard > your account > Access Tokens > Generate; treat it
   like a password). It also makes your one login the owner, so if you ran step 5 already it just says so. It sets the site address
   from your fork's own Pages address, so nothing needs editing; to use another host, add a repository variable
   `SITE_URL`. The rules server's links back to the app default to the original Pages address; to change
   that, save a function secret named `APP_URL` (`npx supabase secrets set APP_URL=https://<you>.github.io/<repo>/app/`).

Sign in with the login from step 4. A new owner sees empty screens; add a project in the app.

## 7. Connect a bot

Use the in-app Connect card and [CLAUDE_PROJECTS.md](CLAUDE_PROJECTS.md) or [PLATFORMS.md](PLATFORMS.md).
Per-bot tokens are the advanced fallback ([SETUP.md](SETUP.md), "Connect a bot").

## Checks that you are safe

- Signed out, the app shows only the sign-in form.
- `https://<your project ref>.supabase.co/rest/v1/tasks?select=id` with only the publishable key returns `[]`.
- Running `become-owner.sql` a second time says an owner already exists.
