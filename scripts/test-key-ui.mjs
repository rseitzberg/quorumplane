// The security-key second step (our own key check) through the real screens (Settings, sign-in, emergency key), with virtual security keys.
// Local stack with passkeys on (see test-passkey-gate.mjs), run after `supabase db reset`:
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... node scripts/test-passkey-ui.mjs
import { serveProjects } from "./test-projects.mjs";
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
const server = http.createServer((q, s) => { if (serveProjects(q, s)) return; let f = path.join(root, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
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
// Record, for every key request, whether it started inside the tap itself with the tap still counting (iPhone Safari needs that) and what it asked for.
await ctx.addInitScript(() => { let inTap = false; addEventListener("click", () => { inTap = true; setTimeout(() => { inTap = false; }, 0); }, true);
  if (navigator.credentials) for (const m of ["create", "get"]) { const f = navigator.credentials[m].bind(navigator.credentials); navigator.credentials[m] = (o) => { const pk = o.publicKey;
    window.__rec({ m, inTap, active: navigator.userActivation.isActive, algs: (pk.pubKeyCredParams ?? []).map((x) => x.alg), ext: !!pk.extensions, hints: !!pk.hints, disp: pk.user?.displayName ?? null, transports: (pk.allowCredentials ?? pk.excludeCredentials ?? []).some((c) => c.transports) }); return f(o); }; } });
const KREQ = []; await page.exposeFunction("__rec", (r) => { KREQ.push(r); });
const cdp = await ctx.newCDPSession(page); await cdp.send("WebAuthn.enable");
const mk = async () => (await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "usb", hasResidentKey: false, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: false } })).authenticatorId;
const devA = await mk(), devB = await mk();
const only = async (dev) => { for (const d of [devA, devB]) await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId: d, enabled: d === dev }); };
const settle = (ms = 900) => page.waitForTimeout(ms);
const signIn = async (hash = "#settings") => { await page.goto(BASE + hash); await page.waitForSelector("#e, #main", { timeout: 15000 }); await settle(); if (await page.locator("#e").count()) { await page.fill("#e", email); await page.fill("#p", password); await page.click("#go"); await settle(2000); } };
const signOut = async () => { await page.goto(BASE); await page.evaluate(() => { localStorage.removeItem("qp_passkeys"); for (const k of Object.keys(localStorage)) if (k.startsWith("sb-")) localStorage.removeItem(k); }); await page.goto("about:blank"); };
const box = async () => (await page.locator("#ss_box").innerText().catch(() => ""));

await signIn();
await page.evaluate(() => localStorage.setItem("qp_keycheck", "1")); await signIn();
check("Settings shows the security-key section", /Second step \(security keys\)/i.test(await box()), await box());
for (const [name, dev] of [["Key A", devA], ["Key B", devB]]) { await only(dev); await settle(300); await page.fill("#ss_kname", name); await page.waitForFunction(() => /^Ready/.test(document.getElementById("ss_kstat")?.textContent ?? ""), null, { timeout: 20000 }); await page.click("[data-addkey]"); await settle(3500); }
const kreq = [...KREQ];
check("every key request starts inside the tap, with the tap still counting", kreq.length >= 2 && kreq.every((r) => r.inTap && r.active), JSON.stringify(kreq));
check("registering asks for ES256 and RS256 only, no extensions or hints, a display name, as the test page does", kreq.filter((r) => r.m === "create").every((r) => r.algs.join() === "-7,-257" && !r.ext && !r.hints && r.disp && !r.transports), JSON.stringify(kreq.filter((r) => r.m === "create")));
const shot = async (n) => { if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await settle(300); await page.screenshot({ path: path.join(process.env.SHOTS, n + ".png") }); } };
await shot("1-keys-just-added");
check("two keys listed, not used yet", (await box()).match(/Not tested yet/g)?.length === 2 && /Key added/.test(await box()), await box());
check("Require is disabled until the keys are used and the emergency key is tested", await page.locator("[data-on]").isDisabled());
await page.click("[data-mkrk]"); await settle(1200);
const rk = (await page.locator("#ss_rkshow code").innerText()).trim(); check("an emergency key is shown", rk.length >= 30);
await page.reload(); await settle(1800); await page.fill("#ss_rktest", rk); await page.click("[data-rktest]"); await settle(1500);
check("the emergency key tests ok, with a clear success note and a green Tested", /Emergency key tested: it is correct/.test(await box()) && /✓ Tested/.test(await box()), await box());
await shot("2-emergency-tested");
await only(devB); await settle(300); await page.locator("[data-test]").nth(1).click(); await settle(1500); await page.locator("[data-test]").nth(1).click(); await settle(3500);
await only(devA); await settle(300); await page.locator("[data-test]").nth(0).click(); await settle(1500); await page.locator("[data-test]").nth(0).click(); await settle(3500);
check("Require stays off until both keys are ticked as the owner's", await page.locator("[data-on]").isDisabled());
for (const c of await page.locator("[data-own]").all()) await c.check();
await shot("3-keys-tested");
check("both keys show as used and Require can be pressed", !(await box()).includes("Not tested yet") && await page.locator("[data-on]").isEnabled(), await page.locator("#ss_msg").innerText());
await page.click("[data-on]"); await settle(1500);
check("password and key is now required", /Required/.test(await box()) && sql("select value from public.deployment_settings where key='second_step_required'") === "true");

// fresh sign-in: password, then the key screen, then the app (only key A is plugged in)
await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: devB });
await signOut(); await signIn("#today");
check("after the password the app asks for a security key and shows no data", (await page.locator("[data-kc]").count()) === 1 && !/secret task/.test(await page.content()));
await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId: devA, enabled: true }); await settle(300);
await page.waitForFunction(() => /^Ready/.test(document.getElementById("ss_msg")?.textContent ?? ""), null, { timeout: 20000 }); await page.click("[data-kc]"); await settle(4000);
{ const all = [...KREQ]; check("sign-in and test key requests also start inside the tap", all.filter((r) => r.m === "get").length >= 1 && all.filter((r) => r.m === "get").every((r) => r.inTap && r.active && !r.ext && !r.transports), JSON.stringify(all.filter((r) => r.m === "get"))); }
check("the key opens the app", (await page.locator("[data-kc]").count()) === 0 && (await page.locator("#main").innerText()).length > 20);

// no key at hand: the emergency key signs in once, with no call to the key function
await signOut(); await signIn("#today");
await page.route("**/functions/v1/key/**", (r) => r.abort());
await page.click("details summary"); await page.fill("#ss_rk", rk); await page.click("[data-rk]"); await settle(3500);
check("the emergency key opens the app even with the key function unreachable", (await page.locator("[data-kc]").count()) === 0 && (await page.locator("#main").innerText()).length > 20);
await page.goto(BASE + "#settings"); await settle(2000);
check("Settings tells you the emergency key is spent", /spent|used up|Make an emergency key/i.test(await box()), await box());
check("no script errors or policy violations", page.errors.length === 0, page.errors.join(" | "));
await browser.close(); server.close();
console.log(fails.length ? `\n${fails.length} failed` : "\nall passed");
process.exit(fails.length ? 1 : 0);
