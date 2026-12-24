# Second sign-in step

For the owner login of a private project. Security keys (for example YubiKeys) are the main second step; an authenticator app is optional; one emergency key is the way back if every key is lost.
Everything here is tested against a local Supabase with virtual keys (`scripts/test-second-step.mjs`, run in CI). It has **not** been run against a hosted project yet.

## What it does
- Add keys in the app: Settings, Second step. Supabase Auth keeps them. Once a key is registered, Supabase Auth itself refuses to add or remove any factor from a password-only session (checked locally: "AAL2 required").
- **Required** is a switch (`deployment_settings.second_step_required`). When on, `is_owner()` is true only for a session whose token says `aal2`. Every owner-only function and table policy goes through `is_owner()`, so a password alone reads and changes nothing, in the app or straight against the database.
- The switch can be turned on only with two tested keys, a tested emergency key and a session that has finished the second step. A key counts as tested when it has just signed that session in.
- New bots: a bot's token always says `aal1` (Supabase Auth gives OAuth tokens the password level), so the database cannot read the approval level from it. Instead the consent page calls `owner_allow_bot` just before approving; that call needs an owner session, so when the second step is required only a session that finished it can give it (good for 15 minutes). A bot whose client has no such permission is refused on its first call. Bots already enrolled are not affected.

## The emergency key
- 40 random hex characters (160 bits), shown once in groups of five. Only a salted SHA-256 hash is stored. Making a new one replaces the old one.
- Usable only after the password (it needs a signed-in owner session). Five wrong tries lock it for an hour. A wrong try, a lock, a use and a replacement are all written to `security_events`, and the rules server tells the owner on the phone with a fixed sentence (it avoids the word "recovery", which the ping filter treats as private).
- **What it unlocks, exactly:** it deletes the owner's registered keys and authenticator app from Supabase Auth, once, and is then spent. It does not make the session an owner session; the next step is adding a new security key, which does. So someone holding the password and the emergency key could enroll their own key: keep the emergency key apart from the password manager entry for the password if you can (printed, in a safe place).
- A stolen password alone gets: the sign-in screen and the emergency key box. Nothing else.

## Way back in if everything is lost (needs the Supabase dashboard login, which has its own two-step sign-in)
Dashboard, SQL editor, run:
```sql
update public.deployment_settings set value = 'false' where key = 'second_step_required';
delete from auth.mfa_factors where user_id = '<your user id: Authentication, Users>';
```
Then sign in with the password and add keys again.

## Turning it on for a hosted project (decision for the owner; nothing is applied by this repository)
1. Run the workflow "Turn on the second sign-in step (security keys)" for the project. It sets `mfa_web_authn_enroll_enabled`, `mfa_web_authn_verify_enabled`, the authenticator app switches, and the relying party (`webauthn_rp_id`, `webauthn_rp_origins`). The field names are from Supabase's official management API reference; whether a free hosted project accepts WebAuthn is not stated there (a community post says the server has no plan check; unconfirmed). The workflow fails with a clear message if the project does not keep the setting.
2. **The relying party id is the domain the keys are tied to.** Keys registered for `rseitzberg.github.io` do not work on another domain. Choose the final address first: a parent domain such as `example.com` as the id lets the app live on `app.example.com` and later move to another subdomain without re-registering keys.
3. In the app: Settings, Second step: add key A, add key B (touch each when asked), tap Test on each, make the emergency key and test it, then "Require the second step".
- The app reads the relying party from `window.QP.rpId` (default: the page's host name). Set it in `web/app/config.js` when the id is a parent domain.
- Security keys use no attestation and do not force a PIN (Supabase Auth setting); any registered key passes. Whether the iPhone Home Screen app can use NFC keys is not confirmed: test in Safari first.


## Our own key check (for a project whose Supabase refuses security-key MFA)
Hosted Supabase refused security-key MFA on the demo (HTTP 422). `supabase/functions/key` checks the keys itself with SimpleWebAuthn 14.2.1 (a maintained library, bundled and pinned in `supabase/functions/key/vendor`), and the database decides what a session may do. Switch: `deployment_settings.second_step_mode = 'key_check'` (set by "Require password and key" in Settings).
**How it works.** Password sign-in as usual. Then the app asks the function for a one-time challenge tied to that exact session. The key signs it (with its PIN: the server requires user verification), the function checks the signature, the site address, the challenge (single use, two minutes) and the counter, and the database marks that one session as verified. `is_owner()` needs the mark, so a password alone reads, changes, registers and locks nothing.
**Keys.** Adding a key needs a verified session once the requirement is on; removing one needs a verified session and signs out the sessions that key verified; the last key cannot be removed while required. While the requirement is OFF the password can add keys (that is the setup window): you will get a phone alert for each, and turning the requirement on needs you to tick every key as yours, so a key slipped in by someone with the password blocks it until removed.
**Emergency key.** In this mode it signs the current session in once (no key needed), then it is spent. It works when the key function is down, every key is lost, or Supabase's WebAuthn changes. Someone with the password AND the emergency key is in, so keep it offline. Five wrong tries lock it for an hour (a password-only attacker can trigger that lock, which only matters if you also need it).
**If the key function is down:** signing in with a key fails; use the emergency key, or the dashboard SQL below. **Way back:** `update public.deployment_settings set value = 'false' where key = 'second_step_required';`
**Not covered:** sessions are as strong as their refresh token (a stolen verified session stays verified until it ends); attestation is not checked, so any authenticator type can be registered while the requirement is off (check the list before ticking).
**Tests:** `scripts/test-key-check.mjs` (attacks and use, with virtual keys and the real function), `scripts/test-key-ui.mjs` (the screens), `scripts/test-keytest-page.mjs` (the stand-alone page `web/keytest/` that checks a key on a phone with no login).
