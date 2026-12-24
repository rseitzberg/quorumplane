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


## Passkey mode: password, then a security key (for a project whose Supabase refuses security-key MFA)
Hosted Supabase refused security-key MFA on the demo (HTTP 422) but accepts **passkey sign-in** (beta). `deployment_settings.second_step_mode = 'passkey_and_password'` (set when you press "Require password and key") makes `is_owner()` true only for a session that
1. was started by an **approved** passkey,
2. was **checked in** (`owner_passkey_checkin`) within 10 minutes of a password sign-in by the same account (the time check is made once, so the session then lasts as long as it does and survives refresh), and
3. while **no unapproved passkey** exists on the account.

Why the approval step: with only the password, anyone can register a passkey through Supabase's API. A new key is worthless until an already checked-in session approves it, and an unapproved key makes the gate fail closed (you are locked out until the emergency key clears it). The emergency key also deletes every key and lets that one session adopt a new key for 15 minutes.
Known limits: the PIN is only "preferred" by the server, so set a PIN on each key; a stolen key plus its PIN works if you sign in with your password within 10 minutes of the thief; removing a key does not end sessions already checked in; this rests on a beta Supabase feature and on the `auth.webauthn_credentials` and `auth.mfa_amr_claims` tables (if they change, the gate errors and nothing opens). Tests: `scripts/test-passkey-gate.mjs` (attacks) and `scripts/test-passkey-ui.mjs`. Way back: the same dashboard SQL as above, plus `delete from auth.webauthn_credentials where user_id = '<id>'`.
