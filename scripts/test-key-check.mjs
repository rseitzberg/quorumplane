// Our own security-key check (supabase/functions/key + migration 20261224260000_key_check.sql), attacked as well as used, on a
// local stack WITH the key function served, using Chrome's virtual security keys (CDP WebAuthn). Run after `supabase db reset`:
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... node scripts/test-key-check.mjs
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
const sql = (q) => execSync(`docker exec -i supabase_db_quorumplane psql -U postgres -d postgres -tAc ${JSON.stringify(q)}`, { encoding: "utf8" }).trim();
const rest = async (p, method = "GET", body) => (await fetch(`${API}/rest/v1/${p}`, { method, headers: { ...sk, Prefer: "return=representation" }, body: body ? JSON.stringify(body) : undefined })).json();
const seeTasks = async (token) => { const r = await fetch(`${API}/rest/v1/tasks?select=id`, { headers: { apikey: PK, Authorization: `Bearer ${token}` } }); const j = await r.json(); return Array.isArray(j) ? j.length : -1; };
const rpc = async (token, fn, args = {}) => { const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: PK, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(args) }); const t = await r.text(); try { return JSON.parse(t); } catch { return t; } };
const call = async (token, route, body = {}) => { const r = await fetch(`${API}/functions/v1/key/${route}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const isVoid = (x) => x === null || x === "";

const root = path.resolve("web");
const server = http.createServer((q, s) => { let f = path.join(root, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { "Content-Type": f.endsWith(".js") ? "text/javascript" : "text/html" }); s.end(d); }); }).listen(8099);

const email = `owner${Date.now()}@example.test`, password = "test-pass-12345";
const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
await rest("owners", "POST", { user_id: u.id });
sql("insert into public.tasks (title, status) values ('secret task','next')");
const adminLink = async (type) => (await (await fetch(`${API}/auth/v1/admin/generate_link`, { method: "POST", headers: sk, body: JSON.stringify({ type, email }) })).json());
const pw = async () => (await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })).json()).access_token;
const sessionOf = (t) => JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString()).session_id;

const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
await page.goto("http://localhost:8099/app/manifest.webmanifest");
const cdp = await ctx.newCDPSession(page); await cdp.send("WebAuthn.enable");
const mk = async () => (await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "usb", hasResidentKey: false, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: false } })).authenticatorId;
const devA = await mk(), devB = await mk(), devX = await mk();
const only = async (dev) => { for (const d of [devA, devB, devX]) await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId: d, enabled: d === dev }); await page.waitForTimeout(250); };
const create = (opts) => page.evaluate(async (o) => (await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(o) })).toJSON(), opts).catch((e) => ({ clientError: String(e) }));
const get = (opts) => page.evaluate(async (o) => (await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(o) })).toJSON(), opts).catch((e) => ({ clientError: String(e) }));
const register = async (token, name) => { const o = await call(token, "register-options"); if (o.status !== 200) return { err: o.body?.error ?? "http_" + o.status, status: o.status };
  const cred = await create(o.body.options); if (cred.clientError) return { err: "client" };
  const v = await call(token, "register-verify", { challenge_id: o.body.challenge_id, response: cred, name }); return v.status === 200 ? { id: v.body.id } : { err: v.body?.error, status: v.status }; };
const begin = async (token, only_) => { const o = await call(token, "verify-options", only_ ? { only: only_ } : {}); if (o.status !== 200) return { err: o.body?.error ?? "http_" + o.status, status: o.status }; const cred = await get(o.body.options); return cred.clientError ? { err: "client: " + cred.clientError } : { o: o.body, cred }; };
const finish = (token, b) => call(token, "verify-finish", { challenge_id: b.o.challenge_id, response: b.cred });
const verify = async (token, only_) => { const b = await begin(token, only_); if (!b.o) return { err: b.err ?? "begin_failed", status: b.status }; const f = await finish(token, b); return f.status === 200 ? { ok: true } : { err: f.body?.error, status: f.status }; };

// ---- set up, requirement still off ----
let t = await pw();
check("requirement off: the password opens the data", (await seeTasks(t)) >= 1);
await only(devA); let r = await register(t, "Key A"); check("owner registers key A through the function", !!r.id, JSON.stringify(r)); const kA = r.id; const credOf = (id) => sql(`select credential_id from public.owner_keys where id='${id}'`);
await only(devB); r = await register(t, "Key B"); check("owner registers key B", !!r.id, JSON.stringify(r)); const kB = r.id;
const rk = await rpc(t, "owner_recovery_regenerate"); check("an emergency key is made", typeof rk === "string" && rk.length >= 30);
check("the emergency key tests ok", (await rpc(t, "owner_recovery_test", { p_key: rk })) === true);
let e1 = await rpc(t, "owner_keycheck_set_required", { p_on: true }); check("cannot turn on before both keys were used", /two_tested_keys_needed/.test(JSON.stringify(e1)), JSON.stringify(e1));
await only(devA); r = await verify(t, credOf(kA)); check("key A verifies this session", r.ok, JSON.stringify(r));
await only(devB); r = await verify(t, credOf(kB)); check("key B verifies it too", r.ok, JSON.stringify(r));
// someone with the password slips a key in while the requirement is off and uses it once
await only(devX); const sneak = await register(t, "sneaky"); await verify(await pw(), credOf(sneak.id));
e1 = await rpc(t, "owner_keycheck_set_required", { p_on: true, p_keys: [kA, kB] }); check("a key the owner did not name blocks turning it on", /confirm_keys/.test(JSON.stringify(e1)), JSON.stringify(e1));
check("the owner removes it (password session, requirement still off)", isVoid(await rpc(t, "owner_key_remove", { p_id: sneak.id })));
e1 = await rpc(t, "owner_keycheck_set_required", { p_on: true, p_keys: [kA, kB] }); check("the requirement turns on", isVoid(e1), JSON.stringify(e1));

// ---- the gate ----
const t2 = await pw();
check("a fresh password-only session gets nothing", (await seeTasks(t2)) === 0);
check("the verified session still sees the data", (await seeTasks(t)) >= 1);
const st2 = await rpc(t2, "owner_keycheck_state");
check("password-only: the state shows no key list, no recovery info", st2.required === true && st2.verified === false && st2.keys === null && st2.recovery === null);

// ---- attacks by someone with only the password ----
const reg = await register(t2, "attacker"); check("password only: cannot register a key", reg.err === "not_allowed" || reg.status === 403, JSON.stringify(reg));
check("password only: cannot remove a key", /owner_only/.test(JSON.stringify(await rpc(t2, "owner_key_remove", { p_id: kA }))));
check("password only: cannot switch the requirement off", /owner_only/.test(JSON.stringify(await rpc(t2, "owner_keycheck_set_required", { p_on: false }))));
check("password only: cannot change the site", /owner_only/.test(JSON.stringify(await rpc(t2, "owner_keycheck_set_site", { p_rp: "evil.com", p_origins: "https://evil.com" }))));
check("password only: cannot call the function-only database calls", /permission|denied|42501/i.test(JSON.stringify(await rpc(t2, "key_mark_verified", { p_user: u.id, p_session: sessionOf(t2), p_key: kA, p_counter: 99 }))));
check("password only: cannot make or see the emergency key", /owner_only/.test(JSON.stringify(await rpc(t2, "owner_recovery_regenerate"))) && /owner_only|null/.test(JSON.stringify(st2.recovery)));
check("password only: owner_allow_bot refused", /owner_only/.test(JSON.stringify(await rpc(t2, "owner_allow_bot", { p_client: "x" }))));
const noToken = await call("bad.token.here", "verify-options"); check("the function refuses an invalid token", noToken.status === 401);
const ml = await adminLink("magiclink");
const mlTok = ml.hashed_token ? await (await fetch(`${API}/auth/v1/verify`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ type: "magiclink", token_hash: ml.hashed_token }) })).json() : {};
check("a magic-link session gets nothing", mlTok.access_token ? (await seeTasks(mlTok.access_token)) === 0 : true);

// ---- attacks on the key check itself ----
await only(devA);
const b1 = await begin(t2, credOf(kA)); if (!b1.o) console.log("begin failed", JSON.stringify(b1)); const f1 = b1.o ? await finish(t2, b1) : { status: 0 };
check("a real key opens a second session", f1.status === 200 && (await seeTasks(t2)) >= 1);
const t3 = await pw(); await only(devA);
const b2 = await begin(t3, credOf(kA)); const f2a = await finish(t3, b2); const f2b = await finish(t3, b2);
check("the same answer cannot be used twice (challenge is single use)", f2a.status === 200 && f2b.status === 403);
const t4 = await pw(), t5 = await pw(); const b3 = await begin(t4, credOf(kA));
const stolen = await call(t5, "verify-finish", { challenge_id: b3.o.challenge_id, response: b3.cred });
check("an answer made for one session cannot verify another", stolen.status === 403 && (await seeTasks(t5)) === 0);
const t6 = await pw(); const b4 = await begin(t6, credOf(kA)); sql(`update public.key_challenges set expires_at = now() - interval '1 second' where session_id='${sessionOf(t6)}'`);
check("an expired challenge is refused", (await finish(t6, b4)).status === 403);
const t7 = await pw(); const b5 = await begin(t7, credOf(kA)); sql("update public.deployment_settings set value='https://evil.example' where key='key_origins'");
check("the wrong site address is refused", (await finish(t7, b5)).status === 403 && (await seeTasks(t7)) === 0); sql("update public.deployment_settings set value='http://localhost:8099' where key='key_origins'");
const t8 = await pw(); await cdp.send("WebAuthn.setUserVerified", { authenticatorId: devA, isUserVerified: false });
const b6 = await begin(t8, credOf(kA)); const f6 = !b6.o ? { status: 403 } : await finish(t8, b6);
check("a key used without its PIN is refused", f6.status === 403 && (await seeTasks(t8)) === 0, JSON.stringify(b6.err ?? f6.body)); await cdp.send("WebAuthn.setUserVerified", { authenticatorId: devA, isUserVerified: true });
const t9 = await pw(); const b7 = await begin(t9, credOf(kA)); sql(`update public.owner_keys set counter = 100000 where id='${kA}'`);
check("a counter that did not go up is refused", (await finish(t9, b7)).status === 403 && (await seeTasks(t9)) === 0); sql(`update public.owner_keys set counter = 0 where id='${kA}'`);
await only(devX); const tx = await pw(); const bx = await begin(tx, credOf(kA));
check("a key that was never registered cannot answer", !!bx.err && (await seeTasks(tx)) === 0);

// ---- a verified session manages keys; removing a key ends the sessions it verified ----
await only(devB); const tb = await pw(); r = await verify(tb, credOf(kB)); check("key B verifies a new session", r.ok, JSON.stringify(r));
await only(devA); const ta = await pw(); r = await verify(ta, credOf(kA)); check("key A verifies another", r.ok && (await seeTasks(ta)) >= 1);
const rm = await rpc(tb, "owner_key_remove", { p_id: kA }); check("a verified session removes key A", isVoid(rm), JSON.stringify(rm));
check("the sessions key A verified are ended", (await seeTasks(ta)) !== 1 && sql(`select count(*) from auth.sessions where id='${sessionOf(ta)}'`) === "0");
check("the session B verified keeps working", (await seeTasks(tb)) >= 1);
check("the last key cannot be removed while required", /last_key/.test(JSON.stringify(await rpc(tb, "owner_key_remove", { p_id: kB }))));
await only(devX); const addX = await register(tb, "new key"); check("a verified session may add a key (device X)", !!addX.id, JSON.stringify(addX));

// ---- the emergency key works with no function and no key ----
const te = await pw();
check("emergency: a wrong key is refused", (await rpc(te, "owner_recovery_use", { p_key: "0000" })) === false);
check("emergency: the right key signs this session in", (await rpc(te, "owner_recovery_use", { p_key: rk })) === true && (await seeTasks(te)) >= 1);
check("emergency: it is spent", (await rpc(await pw(), "owner_recovery_use", { p_key: rk })) !== true);
const nrk = await rpc(te, "owner_recovery_regenerate"); check("emergency: a new one can be made from that session", typeof nrk === "string" && nrk.length >= 30);

// ---- a non-owner ----
const stranger = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email: `s${Date.now()}@example.test`, password, email_confirm: true }) })).json();
const stt = (await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ email: stranger.email, password }) })).json()).access_token;
check("a non-owner cannot use the function", (await call(stt, "register-options")).status === 403 && (await call(stt, "verify-options")).status === 403);

await browser.close(); server.close();
console.log(fails.length ? `\n${fails.length} failed` : "\nall passed");
process.exit(fails.length ? 1 : 0);
