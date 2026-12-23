# Your own copy

The shortest path to your own working Quorumplane: one Supabase project, one login that is the owner,
and the rules server your bots connect to. No demo data and no backups to start with; one GitHub environment is needed only for the sign-in workflow in step 6.

**Status.** Steps 1 to 5 use only standard Supabase commands and the scripts in this repository. They are
checked against a local database, **not yet against a fresh hosted project** (no stranger has run them end
to end; if you do, please say what broke). Step 6 (the app) depends on the one-setting change for project addresses (`web/projects.js`, draft PR 106); this guide assumes it has merged.

You need: Git, Node.js 20 or newer, a free [Supabase](https://supabase.com) account, and about an hour.

## 1. Create the project

In Supabase, create a new project. Note its **project ref** (the 20 letters in its address) and the
**database password** you chose. Keep the password in a password manager, never in a file or chat.

## 2. Get the code and send the database to your project

```sh
git clone https://github.com/rseitzberg/quorumplane.git
cd quorumplane
npx supabase login
npx supabase link --project-ref <your project ref>
npx supabase db push        # applies every migration to your project
```

## 3. Deploy the rules server

```sh
npx supabase functions deploy mcp --no-verify-jwt
```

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

1. Open `web/projects.js` and put your own project address and publishable key in `QP_PROJECTS.personal`
   (Supabase dashboard > Project Settings > API). Set `QP_SITE` to where you publish the folder. Both are
   public by design; never put a secret key here. Leave `demo` alone, or point it at a second project of yours.
2. Check `defaultProject` in `web/app/config.js` says `personal`.
3. Publish `web/` with GitHub Pages on your fork (Settings > Pages, source: GitHub Actions; the `pages.yml`
   workflow publishes it on every change to `web/`).
4. Tell your project where its sign-in pages are: run the "Set up the personal project's sign-in" workflow
   (it needs a GitHub environment named `personal` with your three Supabase secrets). It sets the site address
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
