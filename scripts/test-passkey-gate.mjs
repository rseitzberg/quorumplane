// Password AND passkey for the owner (migration 20261224250000_passkey_gate.sql), attacked as well as used, on a local stack with
// passkeys on (supabase/config.jsonc: "passkey": enabled, webauthn rp localhost / http://localhost:8099) and a virtual
// security key (Chrome's WebAuthn test device, with PIN-style user verification).  Run after `supabase db reset`:
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... node scripts/test-passkey-gate.mjs
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const API = process.env.API_URL ?? "http://127.0.0.1:54321", PK = process.env.PUBLISHABLE_KEY, SK = process.env.SECRET_KEY;
if (!PK || !SK) throw new Error("set PUBLISHABLE_KEY and SECRET_KEY (supabase status -o env)");
const fails = [];
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + extra}`); if (!ok) fails.push(name); };
const sk = { apikey: SK, Authorization: `Bearer ${SK}`, "Content-Type": "application/json" };
const sql = (q, user = "postgres") => execSync(`docker exec -i supabase_db_quorumplane psql -U ${user} -d postgres -tAc ${JSON.stringify(q)}`, { encoding: "utf8" }).trim();
const rest = async (p, method = "GET", body) => (await fetch(`${API}/rest/v1/${p}`, { method, headers: { ...sk, Prefer: "return=representation" }, body: body ? JSON.stringify(body) : undefined })).json();
const seeTasks = async (token) => { const r = await fetch(`${API}/rest/v1/tasks?select=id`, { headers: { apikey: PK, Authorization: `Bearer ${token}` } }); const j = await r.json(); return Array.isArray(j) ? j.length : -1; };

const root = path.resolve("web");
const server = http.createServer((q, s) => { let f = path.join(root, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { "Content-Type": f.endsWith(".js") ? "text/javascript" : "text/html" }); s.end(d); }); }).listen(8099);

const email = `owner${Date.now()}@example.test`, password = "test-pass-12345";
const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
await rest("owners", "POST", { user_id: u.id });
await rest("projects", "POST", { name: "p1", slug: "p1" }).catch(() => {});
sql("insert into public.tasks (title, status) values ('secret task','next')");
const adminLink = async (type) => (await (await fetch(`${API}/auth/v1/admin/generate_link`, { method: "POST", headers: sk, body: JSON.stringify({ type, email }) })).json());

const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
await page.goto("http://localhost:8099/app/manifest.webmanifest");
await page.addScriptTag({ url: "/vendor/supabase-js-2.121.0.js" });
const cdp = await ctx.newCDPSession(page); await cdp.send("WebAuthn.enable");
const mk = async () => (await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: false } })).authenticatorId;
const devA = await mk(), devB = await mk(), devX = await mk();   // two of the owner's keys and an attacker's key
const only = async (dev) => { for (const d of [devA, devB, devX]) await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId: d, enabled: d === dev }); };
await page.evaluate(([url, key]) => { window.sb = window.supabase.createClient(url, key, { auth: { experimental: { passkey: true }, persistSession: false } }); }, [API, PK]);

const decode = (t) => JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString());
const pwSignIn = () => page.evaluate(async ([e, p]) => { const r = await sb.auth.signInWithPassword({ email: e, password: p }); return r.data.session?.access_token ?? r.error?.message; }, [email, password]);
const register = (name) => page.evaluate(async (n) => {
  const s = await sb.auth.passkey.startRegistration(); if (s.error) return { err: s.error.message };
  const opts = s.data.options ?? s.data;
  const cred = await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(opts.publicKey ?? opts) });
  const v = await sb.auth.passkey.verifyRegistration({ challengeId: s.data.challenge_id, credential: cred.toJSON() });
  return { err: v.error?.message ?? null, id: v.data?.id };
}, name);
const passkeySignIn = () => page.evaluate(async () => {
  const s = await sb.auth.passkey.startAuthentication(); if (s.error) return { err: s.error.message };
  const cred = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(s.data.options?.publicKey ?? s.data.options ?? s.data) });
  const v = await sb.auth.passkey.verifyAuthentication({ challengeId: s.data.challenge_id, credential: cred.toJSON() });
  return { err: v.error?.message ?? null, token: v.data?.session?.access_token, refresh: v.data?.session?.refresh_token };
});
const rpc = async (token, fn, args = {}) => { const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: PK, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(args) }); const t = await r.text(); try { return JSON.parse(t); } catch { return t; } };
const keyIds = () => sql(`select id from auth.webauthn_credentials where user_id='${u.id}' order by created_at`).split("\n").filter(Boolean);

// ---- set up with the requirement still off ----
let t = await pwSignIn();
check("requirement off: the password opens the data", (await seeTasks(t)) >= 1);
await only(devA); let r = await register("A"); check("owner registers key A", !r.err, r.err);
await only(devB); r = await register("B"); check("owner registers key B", !r.err, r.err);
let ids = keyIds(); check("two keys exist", ids.length === 2);
for (const id of ids) await rpc(t, "owner_passkey_approve", { p_id: id });
const rk = await rpc(t, "owner_recovery_regenerate"); check("an emergency key is made", typeof rk === "string" && rk.length >= 30);
check("emergency key tests ok", (await rpc(t, "owner_recovery_test", { p_key: rk })) === true);
let st = await rpc(t, "owner_passkey_state"); check("state lists two approved keys", st.keys.length === 2 && st.keys.every((k) => k.approved));

// turning it on needs a checked-in session first
let e1 = await rpc(t, "owner_passkey_set_required", { p_on: true });
check("cannot turn on without signing in with a key first", /sign_in_with_a_key_first/.test(JSON.stringify(e1)), JSON.stringify(e1));
await only(devA); let pk = await passkeySignIn(); check("passkey sign-in works", !pk.err && pk.token, pk.err);
check("checkin passes after a recent password sign-in", (await rpc(pk.token, "owner_passkey_checkin")) === true);
const claims = decode(pk.token); check("token carries the passkey method and a session id", JSON.stringify(claims.amr).includes("passkey") && !!claims.session_id);
const on = await rpc(pk.token, "owner_passkey_set_required", { p_on: true }); check("requirement turns on", on === null || on === "", JSON.stringify(on));
check("setting is on", sql("select value from public.deployment_settings where key='second_step_required'") === "true");

// ---- the gate ----
check("password alone gets nothing", (await seeTasks(t)) === 0);
check("the checked-in key session sees the data", (await seeTasks(pk.token)) >= 1);
const pk2 = await passkeySignIn(); check("a key session that was not checked in gets nothing", (await seeTasks(pk2.token)) === 0);
check("checkin refused for a session with no password sign-in near it", (await (async () => { sql(`update auth.sessions set created_at = now() - interval '1 hour' where user_id='${u.id}' and id <> '${decode(pk2.token).session_id}'`); return rpc(pk2.token, "owner_passkey_checkin"); })()) === false);
check("a key session older than 30 seconds cannot check in", await (async () => { const f = await passkeySignIn(); sql(`update auth.sessions set created_at = created_at - interval '40 seconds' where id='${decode(f.token).session_id}'`); return (await rpc(f.token, "owner_passkey_checkin")) === false; })());
check("it stays closed afterwards", (await seeTasks(pk2.token)) === 0);

// refresh and age: the check is made once, at the start
const refreshed = await page.evaluate(async (rt) => { const r = await sb.auth.refreshSession({ refresh_token: rt }); return r.data.session?.access_token; }, pk.refresh);
check("refreshing keeps the same session open", refreshed && decode(refreshed).session_id === claims.session_id && (await seeTasks(refreshed)) >= 1);
// a second device: password sign-in, then the key, then its own check-in
t = await pwSignIn(); await only(devB); const pk3 = await passkeySignIn();
if (process.env.DEBUG) console.log(sql(`select c.friendly_name, c.last_used_at, (select created_at from auth.sessions where id='${decode(pk3.token).session_id}') from auth.webauthn_credentials c`));
check("second device: password then key then check-in opens it", (await rpc(pk3.token, "owner_passkey_checkin")) === true && (await seeTasks(pk3.token)) >= 1);

// ---- attacks ----
// 1. password only: register an attacker's own key, try to use it
t = await pwSignIn(); await only(devX); const xr = await register("attacker");
console.log("     (Supabase let the password-only session register a key: " + (xr.err ? "no: " + xr.err : "yes") + ")");
if (!xr.err) {
  const xk = await passkeySignIn();
  check("attacker: own key with the password is refused at check-in", (await rpc(xk.token, "owner_passkey_checkin")) === false);
  check("attacker: and sees nothing", (await seeTasks(xk.token)) === 0);
  check("attacker: cannot approve its own key", /owner_only|no_such_key/.test(JSON.stringify(await rpc(xk.token, "owner_passkey_approve", { p_id: keyIds().at(-1) }))));
  check("attacker: password session cannot approve it either", /owner_only/.test(JSON.stringify(await rpc(t, "owner_passkey_approve", { p_id: keyIds().at(-1) }))));
  check("the unapproved key makes the gate fail closed, even for the owner's checked-in session", (await seeTasks(pk.token)) === 0);
  // owner recovers with the emergency key
  check("emergency key with a wrong value is refused", (await rpc(t, "owner_recovery_use", { p_key: "0000" })) === false);
  check("emergency key works", (await rpc(t, "owner_recovery_use", { p_key: rk })) === true);
  check("it removed every key and approval", keyIds().length === 0 && sql("select count(*) from public.passkey_ok") === "0");
  check("the emergency key alone does not open the data", (await seeTasks(t)) === 0);
  check("a spent emergency key cannot be used again", (await rpc(t, "owner_recovery_use", { p_key: rk })) !== true);
  // adopt a new key from the recovery session only
  await only(devA); const nr = await register("A2"); check("owner registers a new key after recovery", !nr.err, nr.err);
  const nid = keyIds()[0];
  const other = await pwSignIn();   // a different password session (attacker-like) cannot adopt it
  check("another password session cannot adopt the new key", /owner_only/.test(JSON.stringify(await rpc(other, "owner_passkey_approve", { p_id: nid }))));
  check("the recovery session can adopt it", [null, ""].includes(await rpc(t, "owner_passkey_approve", { p_id: nid })));
}

// 2. other ways to get a session
const ml = await adminLink("magiclink");
const mlTok = ml.hashed_token ? await (await fetch(`${API}/auth/v1/verify`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ type: "magiclink", token_hash: ml.hashed_token }) })).json() : {};
check("a magic-link session gets nothing", mlTok.access_token ? (await seeTasks(mlTok.access_token)) === 0 && (await rpc(mlTok.access_token, "owner_passkey_checkin")) === false : true);
const rc = await adminLink("recovery");
const rcTok = rc.hashed_token ? await (await fetch(`${API}/auth/v1/verify`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ type: "recovery", token_hash: rc.hashed_token }) })).json() : {};
check("a password-reset session gets nothing", rcTok.access_token ? (await seeTasks(rcTok.access_token)) === 0 : true);

// 3. bots and direct calls with a password-only token
const pwOnly = await pwSignIn();
check("owner_allow_bot is refused for a password-only token", /owner_only/.test(JSON.stringify(await rpc(pwOnly, "owner_allow_bot", { p_client: "x" }))));
check("owner_recovery_regenerate is refused for a password-only token", /owner_only/.test(JSON.stringify(await rpc(pwOnly, "owner_recovery_regenerate"))));
check("owner_passkey_set_required(false) is refused for a password-only token", /owner_only/.test(JSON.stringify(await rpc(pwOnly, "owner_passkey_set_required", { p_on: false }))));

// 4. a non-owner
const stranger = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email: `s${Date.now()}@example.test`, password, email_confirm: true }) })).json();
const stt = await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ email: stranger.email, password }) })).json();
check("a non-owner sees nothing and cannot check in", (await seeTasks(stt.access_token)) === 0 && /owner_only/.test(JSON.stringify(await rpc(stt.access_token, "owner_passkey_checkin"))));

// 5. fail closed if the passkey tables are gone (Supabase drops or renames the beta feature)
sql("alter table auth.webauthn_credentials rename to webauthn_credentials_x", "supabase_admin");
check("with the passkey table gone the gate errors, never opens", (await seeTasks(pk3.token)) !== 1 && (await seeTasks(pk3.token)) <= 0);
sql("alter table auth.webauthn_credentials_x rename to webauthn_credentials", "supabase_admin");

await browser.close(); server.close();
console.log(fails.length ? `\n${fails.length} failed` : "\nall passed");
process.exit(fails.length ? 1 : 0);
