// The saved key address must fit the page: on another host 'Add a security key' is off and the boxes are filled from the page.
// Run after `supabase db reset` with API_URL, PUBLISHABLE_KEY, SECRET_KEY set.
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
const BASE = "http://app.fit.test:8099/app/index.html";
const email = `owner${Date.now()}@example.test`, password = "test-pass-12345";
const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
await fetch(`${API}/rest/v1/owners`, { method: "POST", headers: sk, body: JSON.stringify({ user_id: u.id }) });
sql("insert into public.tasks (title, status) values ('secret task','next')");
const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP app.fit.test 127.0.0.1"] });
const ctx = await browser.newContext(devices["iPhone 13"]);
await ctx.route(`${HOST}/**`, async (route) => { const r = route.request(), url = new URL(r.url());
  try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); await route.fulfill({ response: resp }); } catch { await route.abort(); } });
const page = await ctx.newPage(); const errs = [];
page.on("pageerror", (e) => errs.push(e.message));
page.on("console", (m) => { if (/not ready/.test(m.text())) console.log("PAGE", m.text()); });
const settle = (ms = 900) => page.waitForTimeout(ms);
await page.goto(BASE + "#settings"); await page.waitForSelector("#e, #main", { timeout: 15000 }); await settle();
if (await page.locator("#e").count()) { await page.fill("#e", email); await page.fill("#p", password); await page.click("#go"); await settle(2500); }
await page.evaluate(() => localStorage.setItem("qp_keycheck", "1")); await page.goto(BASE + "#settings"); await settle(2500);
const box = () => page.locator("#ss_box");
check("the address card comes before the keys card", (await box().innerText()).indexOf("Step 1") >= 0 && (await box().innerText()).indexOf("Step 1") < (await box().innerText()).indexOf("Step 2"));
check("the saved address (localhost) does not fit this page, so Add a security key is off", await page.locator("[data-addkey]").isDisabled());
check("the boxes are filled from this page, not localhost", (await page.inputValue("#ss_rp")) === "app.fit.test" && (await page.inputValue("#ss_or")) === "http://app.fit.test:8099");
check("the card says in words why", /does not match this page/.test(await box().innerText()));
await page.click("[data-site]"); await settle(2500);
check("after saving, Add a security key turns on once the key request is ready and the card says it matches", await page.waitForFunction(() => /^Ready/.test(document.getElementById("ss_kstat")?.textContent ?? ""), null, { timeout: 20000 }).then(() => true, () => false) && /matches this page/.test(await box().innerText()));
// an address saved with a trailing slash or capitals is the same address: it fits, and saving writes the plain form
check("the key log is there and holds no secrets", /key-ui/.test(await page.inputValue("#ss_klog")) && !/eyJ|challenge|@example/i.test(await page.inputValue("#ss_klog")), await page.inputValue("#ss_klog"));
// the button is never silent: when the key request cannot be prepared, the line under it says so and a tap says so again
await ctx.route("**/functions/v1/key/register-options", (r) => r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "not_allowed" }) }));
await page.reload(); await settle(3500);
check("a failed key request is explained right under the button", /Could not get the key request ready/.test(await page.locator("#ss_kstat").innerText()) && !(await page.locator("[data-addkey]").isDisabled()), await page.locator("#ss_kstat").innerText());
await page.click("[data-addkey]"); await settle(1500);
check("tapping it says why again, in plain words", /Could not get the key request ready: Adding a key needs a key sign-in first/.test(await page.locator("#ss_kstat").innerText()), await page.locator("#ss_kstat").innerText());
check("no script errors " + errs.join("|"), errs.length === 0);
await browser.close(); server.close();
console.log(fails.length ? `\n${fails.length} failed` : "\nall passed"); process.exit(fails.length ? 1 : 0);
