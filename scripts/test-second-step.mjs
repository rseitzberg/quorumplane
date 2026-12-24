// Second sign-in step, end to end on a local stack with virtual security keys (Chrome's WebAuthn test devices):
// add and test two keys, make and test the emergency key, turn the requirement on, then check that a password-only
// session is refused by the database, that a key opens it again, that the emergency key only clears the keys (and
// is single use and rate limited), and that new bots need the second step. Needs the stack started with this repo's
// supabase/config.jsonc (WebAuthn on, relying party localhost, origin http://localhost:8099). Run after `supabase db reset`:
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... node scripts/test-second-step.mjs
import { serveProjects } from "./test-projects.mjs";
import { chromium, devices } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const API = process.env.API_URL ?? "http://127.0.0.1:54321", PK = process.env.PUBLISHABLE_KEY, SK = process.env.SECRET_KEY;
if (!PK || !SK) throw new Error("set PUBLISHABLE_KEY and SECRET_KEY (supabase status -o env)");
const HOST = "https://grwryedteipeouqeiqho.supabase.co";
const fails = [];
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + extra}`); if (!ok) fails.push(name); };
const sk = { apikey: SK, Authorization: `Bearer ${SK}`, "Content-Type": "application/json" };
const rest = async (p, method = "GET", body) => { const r = await fetch(`${API}/rest/v1/${p}`, { method, headers: { ...sk, Prefer: "return=representation" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${t}`); return t ? JSON.parse(t) : null; };
const rpcAs = async (token, fn, args = {}) => { const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: "POST", headers: token === SK ? sk : { apikey: PK, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(args) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { ok: r.ok, data: j }; };

const root = path.resolve("web");
const server = http.createServer((q, s) => {
  if (serveProjects(q, s)) return;
  let f = path.join(root, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { "Content-Type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".txt": "text/plain", ".webmanifest": "application/json", ".png": "image/png" }[path.extname(f)] ?? "application/octet-stream" }); s.end(d); });
}).listen(8099);
const BASE = "http://localhost:8099/app/index.html";

const email = `owner${Date.now()}@example.test`, password = "test-pass-12345";
const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
await rest("owners", "POST", { user_id: u.id });
const pwToken = async () => (await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })).json()).access_token;

const browser = await chromium.launch();
const ctx = await browser.newContext(devices["iPhone 13"]);
await ctx.route(`${HOST}/**`, async (route) => {
  const r = route.request(), url = new URL(r.url());
  try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); await route.fulfill({ response: resp }); } catch { await route.abort(); }
});
const page = await ctx.newPage(); page.errors = [];
page.on("pageerror", (e) => page.errors.push(e.message));
page.on("console", (m) => { if (/Content.Security.Policy/i.test(m.text())) page.errors.push("CSP: " + m.text().slice(0, 150)); });
const cdp = await ctx.newCDPSession(page); await cdp.send("WebAuthn.enable");
const device = async () => (await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "usb", hasResidentKey: false, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })).authenticatorId;
const devA = await device(), devB = await device();
const settle = (ms = 900) => page.waitForTimeout(ms);
const signIn = async () => { await page.goto(BASE + "#settings"); await page.waitForSelector("#e, #main", { timeout: 15000 }); await settle(); if (await page.locator("#e").count()) { await page.fill("#e", email); await page.fill("#p", password); await page.click("#go"); await settle(1800); } };
const signOut = async () => { await page.goto(BASE); await page.evaluate(() => localStorage.clear()); await page.goto("about:blank"); };
const state = async () => (await rest("deployment_settings?key=eq.second_step_required"))[0]?.value;

// 1. Not required yet: password alone works, Settings shows the section
await signIn();
check("before anything is set up, the password opens the app and Settings has a Second step section", (await page.locator("#ss_box").count()) === 1 && /Not required yet/.test(await page.locator("#ss_box").innerText()), page.errors.join());

// 2. Add and test two keys
const only = async (dev) => { for (const d of [devA, devB]) await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId: d, enabled: d === dev }); };   // the key you touch is the one that answers
for (const [name, dev] of [["Key A", devA], ["Key B", devB]]) {
  await only(dev); await page.fill("#ss_kname", name); await page.click("[data-addkey]"); await settle(2500);
}
let fs_ = await rest("rpc/noop", "POST", {}).catch(() => null);
const dbFactors = async () => (await fetch(`${API}/auth/v1/admin/users/${u.id}/factors`, { headers: sk }).then((r) => r.json()).catch(() => []));
const factorsSql = async () => { const t = await pwToken(); return t; };
check("two security keys are listed in Settings", (await page.locator("#ss_box").innerText()).includes("Key A") && (await page.locator("#ss_box").innerText()).includes("Key B"), await page.locator("#ss_box").innerText());
check("the Require button is disabled until the keys and the emergency key are tested", await page.locator("[data-on]").isDisabled());
for (const [i, dev] of [devA, devB].entries()) { await only(dev); await page.locator("[data-test]").nth(i).click(); await settle(2500); }
check("both keys show as tested", (await page.locator("#ss_box").innerText()).match(/tested/g)?.length >= 2 && !/not tested/.test((await page.locator("#ss_box").innerText()).split("Authenticator")[0]), await page.locator("#ss_box").innerText());

// 3. Emergency key: made once, tested, then required
await page.click("[data-mkrk]"); await settle(800);
const rk = (await page.locator("#ss_rkv").innerText()).trim();
check("the emergency key is 40 characters in groups, shown once", /^([0-9a-f]{5}-){7}[0-9a-f]{5}$/.test(rk), rk);
await page.fill("#ss_rktest", "0000-wrong"); await page.click("[data-rktest]"); await settle(600);
check("a wrong emergency key is refused when testing", /not the emergency key/.test(await page.locator("#ss_msg").innerText()));
await page.fill("#ss_rktest", rk); await page.click("[data-rktest]"); await settle(1200);
check("the right emergency key tests fine and is not used up", /tested/.test(await page.locator("#ss_box").innerText()) && !(await page.locator("[data-on]").isDisabled()), await page.locator("#ss_box").innerText());
check("the key itself is not stored: only a hash", !JSON.stringify(await rest("owner_recovery?select=*")).includes(rk.replace(/-/g, "")));
await page.click("[data-on]"); await settle(1500);
check("requirement is on in the database", (await state()) === "true");
check("Settings says Required", /Required/.test(await page.locator("#ss_box").innerText()));

// 4. The database refuses a password-only session, and accepts the one with a key
const aal1 = await pwToken();
check("a password-only token is aal1", JSON.parse(Buffer.from(aal1.split(".")[1], "base64url")).aal === "aal1");
const o1 = await rpcAs(aal1, "owner_get_limits");
check("owner functions refuse a password-only session", !o1.ok || o1.data === null || /owner_only/.test(JSON.stringify(o1.data)), JSON.stringify(o1.data));
const rows1 = await fetch(`${API}/rest/v1/projects?select=id`, { headers: { apikey: PK, Authorization: `Bearer ${aal1}` } }).then((r) => r.json());
check("and the tables return nothing to it", Array.isArray(rows1) && rows1.length === 0, JSON.stringify(rows1).slice(0, 80));
const st1 = await rpcAs(aal1, "owner_second_step_state");
check("the state is readable at the password step (to draw the sign-in screen)", st1.ok && st1.data.required === true);
const enroll1 = await fetch(`${API}/auth/v1/factors`, { method: "POST", headers: { apikey: PK, Authorization: `Bearer ${aal1}`, "Content-Type": "application/json" }, body: JSON.stringify({ factor_type: "totp", friendly_name: "x" }) });
check("a password-only session cannot add a factor (Supabase Auth refuses)", enroll1.status >= 400, String(enroll1.status));
const bot1 = await rpcAs(SK, "bot_for_oauth", { p_client: "client-new-1", p_user: u.id, p_name: "X" });
check("a new bot cannot be enrolled when its approval did not finish the second step", !bot1.ok && /second_step_required/.test(JSON.stringify(bot1.data)), JSON.stringify(bot1.data));
const allow1 = await rpcAs(aal1, "owner_allow_bot", { p_client: "client-new-1" });
check("a password-only session cannot give that permission either", !allow1.ok && /owner_only/.test(JSON.stringify(allow1.data)), JSON.stringify(allow1.data));
const aal2tok = await page.evaluate(async () => Object.entries(localStorage).filter(([k]) => k.includes("auth-token")).map(([, v]) => JSON.parse(v).access_token)[0]);
const allow2 = await rpcAs(aal2tok, "owner_allow_bot", { p_client: "client-new-2" });
const bot2 = await rpcAs(SK, "bot_for_oauth", { p_client: "client-new-2", p_user: u.id, p_name: "X" });
check("after an approval that finished the second step the bot can enroll", allow2.ok && bot2.ok, JSON.stringify([allow2.data, bot2.data]));

// 5. Sign in again: the second step is asked, a key opens it
await signOut(); await signIn();
check("after the password the second step screen appears", (await page.locator("[data-key]").count()) === 2, await page.locator("main").innerText().catch(() => ""));
check("and no data screen is drawn", (await page.locator(".tk").count()) === 0);
await only(devA); await page.locator("[data-key]").first().click(); await settle(2500);
check("touching a key opens the app", (await page.locator("#ss_box").count()) === 1 || (await page.locator("#main h1").count()) > 0, page.errors.join());

// 6. The emergency key: lockout, then use
await signOut(); await signIn();
const aal1b = await pwToken();
for (let i = 0; i < 5; i++) await rpcAs(aal1b, "owner_recovery_use", { p_key: "ffff" + i });
const locked = await rpcAs(aal1b, "owner_recovery_use", { p_key: rk });
check("five wrong tries lock the emergency key, even for the right key", !locked.ok && /recovery_locked/.test(JSON.stringify(locked.data)), JSON.stringify(locked.data));
await rest("owner_recovery?user_id=eq." + u.id, "PATCH", { locked_until: null, fails: 0 });   // the hour is not waited out in a test
await page.reload(); await settle(1500);
await page.locator("summary").click(); await page.fill("#ss_rk", "not-the-key"); await page.click("[data-rk]"); await settle(800);
check("a wrong emergency key on the sign-in screen is refused", /not right/.test(await page.locator("#ss_msg").innerText()));
await page.fill("#ss_rk", rk); await page.click("[data-rk]"); await settle(1500);
check("the right one removes the keys and asks for a new key", (await page.locator("[data-add]").count()) === 1, await page.locator("body").innerText());
const left = await rpcAs(aal1b, "owner_second_step_state");
check("the old keys are gone from Auth", left.ok && left.data.factors.length === 0, JSON.stringify(left.data));
const aal1c = await pwToken();
const o2 = await rpcAs(aal1c, "owner_get_limits");
check("the emergency key did NOT make the session an owner session", !o2.ok || o2.data === null || /owner_only/.test(JSON.stringify(o2.data)), JSON.stringify(o2.data));
const again = await rpcAs(aal1c, "owner_recovery_use", { p_key: rk });
check("the emergency key is single use", !again.ok && /unavailable/.test(JSON.stringify(again.data)), JSON.stringify(again.data));
await cdp.send("WebAuthn.clearCredentials", { authenticatorId: devA }); await cdp.send("WebAuthn.clearCredentials", { authenticatorId: devB }); await only(devA);
await page.fill("#ss_name", "New key"); await page.click("[data-add]"); await settle(2500);
check("adding a new key finishes the sign-in, and the app opens", (await page.locator("#main").count()) === 1 && (await page.locator("[data-add]").count()) === 0, page.errors.join());
check("the requirement is still on", (await state()) === "true");
const taken = await rpcAs(SK, "security_events_take");   // what the rules server does when it announces them to the phone
const kinds = (Array.isArray(taken.data) ? taken.data : []).map((e) => e.kind);
check("the log has the regenerate, wrong tries, lock and use events", ["recovery_key_regenerated", "recovery_key_wrong", "recovery_key_locked", "recovery_key_used", "second_step_required_on"].every((k) => kinds.includes(k)), kinds.join());
check("events are handed out once (none left to take)", ((await rpcAs(SK, "security_events_take")).data ?? []).length === 0);
check("no script errors or policy violations", page.errors.length === 0, page.errors.join(" | "));

await browser.close(); server.close();
if (fails.length) { console.log(`\n${fails.length} failed`); process.exit(1); } console.log("\nall ok");
