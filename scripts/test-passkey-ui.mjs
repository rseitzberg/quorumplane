// The passkey second step through the real screens (Settings, sign-in, emergency key), with virtual security keys.
// Local stack with passkeys on (see test-passkey-gate.mjs), run after `supabase db reset`:
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... node scripts/test-passkey-ui.mjs
import { chromium, devices } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const API = process.env.API_URL ?? "http://127.0.0.1:54321", PK = process.env.PUBLISHABLE_KEY, SK = process.env.SECRET_KEY;
if (!PK || !SK) throw new Error("set PUBLISHABLE_KEY and SECRET_KEY (supabase status -o env)");
const HOST = "https://grwryedteipeouqeiqho.supabase.co";
const fails = [];
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + extra}`); if (!ok) fails.push(name); };
const sk = { apikey: SK, Authorization: `Bearer ${SK}`, "Content-Type": "application/json" };
const sql = (q) => execSync(`docker exec -i supabase_db_quorumplane psql -U postgres -d postgres -tAc ${JSON.stringify(q)}`, { encoding: "utf8" }).trim();
const root = path.resolve("web");
const server = http.createServer((q, s) => { let f = path.join(root, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { "Content-Type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".png": "image/png" }[path.extname(f)] ?? "application/octet-stream" }); s.end(d); }); }).listen(8099);
const BASE = "http://localhost:8099/app/index.html";
const email = `owner${Date.now()}@example.test`, password = "test-pass-12345";
const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
await fetch(`${API}/rest/v1/owners`, { method: "POST", headers: sk, body: JSON.stringify({ user_id: u.id }) });
sql("insert into public.tasks (title, status) values ('secret task','next')");

const browser = await chromium.launch();
const ctx = await browser.newContext(devices["iPhone 13"]);
await ctx.route(`${HOST}/**`, async (route) => { const r = route.request(), url = new URL(r.url());
  try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); await route.fulfill({ response: resp }); } catch { await route.abort(); } });
const page = await ctx.newPage(); page.errors = [];
page.on("pageerror", (e) => page.errors.push(e.message));
page.on("console", (m) => { if (/Content.Security.Policy/i.test(m.text())) page.errors.push("CSP: " + m.text().slice(0, 150)); });
const cdp = await ctx.newCDPSession(page); await cdp.send("WebAuthn.enable");
const mk = async () => (await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: false } })).authenticatorId;
const devA = await mk(), devB = await mk();
const only = async (dev) => { for (const d of [devA, devB]) await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId: d, enabled: d === dev }); };
const settle = (ms = 900) => page.waitForTimeout(ms);
const signIn = async (hash = "#settings") => { await page.goto(BASE + hash); await page.waitForSelector("#e, #main", { timeout: 15000 }); await settle(); if (await page.locator("#e").count()) { await page.fill("#e", email); await page.fill("#p", password); await page.click("#go"); await settle(2000); } };
const signOut = async () => { await page.goto(BASE); await page.evaluate(() => { localStorage.removeItem("qp_passkeys"); for (const k of Object.keys(localStorage)) if (k.startsWith("sb-")) localStorage.removeItem(k); }); await page.goto("about:blank"); };
const box = async () => (await page.locator("#ss_box").innerText().catch(() => ""));

await signIn();
// pick passkeys (as the "keys refused" message offers) and set up
await page.evaluate(() => localStorage.setItem("qp_passkeys", "1")); await signIn();
check("Settings shows the passkey section", /Second step \(security keys\)/i.test(await box()), await box());
for (const [name, dev] of [["Key A", devA], ["Key B", devB]]) { await only(dev); await page.fill("#ss_kname", name); await page.click("[data-addkey]"); await settle(2500); }
check("two approved keys listed", (await box()).match(/· approved ·/g)?.length === 2 && !/· unapproved ·/.test(await box()), await box());
check("Require is disabled until the emergency key and a key sign-in are done", await page.locator("[data-on]").isDisabled());
await page.click("[data-mkrk]"); await settle(1200);
const rk = (await page.locator("#ss_rkshow code").innerText()).trim(); check("an emergency key is shown", rk.length >= 30);
await page.reload(); await settle(1800); await page.fill("#ss_rktest", rk); await page.click("[data-rktest]"); await settle(1500);
check("the emergency key tests ok", /Tested/.test(await box()), await box());
await only(devA); await page.click("[data-signin]"); await settle(3000);
await page.waitForSelector("#ss_box", { timeout: 10000 }); await settle();
check("after signing in with a key, Require can be pressed", await page.locator("[data-on]").isEnabled(), await box());
await page.click("[data-on]"); await settle(1500);
check("password and key is now required", /Required/.test(await box()) && sql("select value from public.deployment_settings where key='second_step_required'") === "true");

// fresh sign-in: password, then the key screen, then the app
await signOut(); await signIn("#today");
check("after the password the app asks for a security key and shows no data", (await page.locator("[data-pk]").count()) === 1 && !/secret task/.test(await page.content()));
await only(devB); await page.click("[data-pk]"); await settle(3500);
check("the key opens the app", (await page.locator("[data-pk]").count()) === 0 && (await page.locator("#main").innerText()).length > 20);

// lost keys: emergency key, then a new key, then sign in
await signOut(); await signIn("#today");
await page.click("details summary"); await page.fill("#ss_rk", rk); await page.click("[data-rk]"); await settle(1500);
check("the emergency key leads to adding a new key", (await page.locator("[data-adopt]").count()) === 1);
await only(devA); await page.click("[data-adopt]"); await settle(5000);
check("the new key signs in and opens the app", (await page.locator("[data-adopt], [data-pk]").count()) === 0, await page.locator("#signin").innerText().catch(() => ""));
check("no script errors or policy violations", page.errors.length === 0, page.errors.join(" | "));
await browser.close(); server.close();
console.log(fails.length ? `\n${fails.length} failed` : "\nall passed");
process.exit(fails.length ? 1 : 0);
