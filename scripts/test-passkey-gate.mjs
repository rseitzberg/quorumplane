// PROTOTYPE test: password AND passkey for the owner (migration 20261224250000_passkey_gate.sql), on a local stack with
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
const sql = (q) => execSync(`docker exec -i supabase_db_quorumplane psql -U postgres -tAc ${JSON.stringify(q)}`, { encoding: "utf8" }).trim();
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

const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
await page.goto("http://localhost:8099/app/manifest.webmanifest");   // any page on the origin
await page.addScriptTag({ url: "/vendor/supabase-js-2.121.0.js" });
const cdp = await ctx.newCDPSession(page); await cdp.send("WebAuthn.enable");
await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
await page.evaluate(([url, key]) => { window.sb = window.supabase.createClient(url, key, { auth: { experimental: { passkey: true }, persistSession: false } }); }, [API, PK]);

const pwSignIn = () => page.evaluate(async ([e, p]) => { const r = await sb.auth.signInWithPassword({ email: e, password: p }); return r.data.session?.access_token ?? r.error?.message; }, [email, password]);
const decode = (t) => JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString());

// 1. before the gate is on, everything works as now
let t = await pwSignIn();
check("password sign-in sees the data while the gate is off", (await seeTasks(t)) >= 1);

// 2. register a passkey (needs a signed-in session)
const reg = await page.evaluate(async () => {
  const s = await sb.auth.passkey.startRegistration(); if (s.error) return { err: s.error.message };
  const opts = s.data.options ?? s.data.publicKey ?? s.data;
  const cred = await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(opts.publicKey ?? opts) });
  const v = await sb.auth.passkey.verifyRegistration({ challengeId: s.data.challenge_id, credential: cred.toJSON() });
  return { err: v.error?.message ?? null };
});
check("a passkey can be registered", !reg.err, reg.err);

// 3. turn the gate on (database setting, as the owner functions would)
sql("update public.deployment_settings set value='passkey_and_password' where key='second_step_mode'; update public.deployment_settings set value='true' where key='second_step_required'");
check("password alone now gets nothing", (await seeTasks(t)) === 0);

const passkeySignIn = () => page.evaluate(async () => {
  const s = await sb.auth.passkey.startAuthentication(); if (s.error) return { err: s.error.message };
  const cred = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(s.data.options?.publicKey ?? s.data.options ?? s.data) });
  const v = await sb.auth.passkey.verifyAuthentication({ challengeId: s.data.challenge_id, credential: cred.toJSON() });
  return { err: v.error?.message ?? null, token: v.data?.session?.access_token };
});

// 4. a recent password sign-in, then the passkey: opens
t = await pwSignIn();
const pk = await passkeySignIn();
check("passkey sign-in works", !pk.err && pk.token, pk.err);
const claims = pk.token ? decode(pk.token) : {};
check("its token carries the passkey method and a session id", JSON.stringify(claims.amr).includes("passkey") && !!claims.session_id, JSON.stringify(claims.amr));
check("passkey after a recent password sign-in opens the data", pk.token && (await seeTasks(pk.token)) >= 1);
check("the password session on its own still gets nothing", (await seeTasks(t)) === 0);

// 5. the password half expires: backdate every password session by an hour
sql(`update auth.sessions set created_at = now() - interval '1 hour' where user_id='${u.id}'`);
check("passkey without a recent password sign-in gets nothing", (await seeTasks(pk.token)) === 0);

// 6. password sign-in again makes it work again; the window is the only link, so say so
t = await pwSignIn();
check("a new password sign-in re-opens the passkey session", (await seeTasks(pk.token)) >= 1);

// 7. a bot token style session (service) and a stranger are unaffected / refused
const stranger = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email: `s${Date.now()}@example.test`, password, email_confirm: true }) })).json();
const st = await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ email: stranger.email, password }) })).json();
check("a non-owner sees nothing either way", (await seeTasks(st.access_token)) === 0);

await browser.close(); server.close();
console.log(fails.length ? `\n${fails.length} failed` : "\nall passed");
process.exit(fails.length ? 1 : 0);
