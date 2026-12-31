// The schedule on a bot's profile, driven on a phone screen against a local Supabase stack, checked in the database
// (made-up data). Run after `supabase start` and `supabase db reset`:
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... node scripts/test-schedules-ui.mjs
// SHOTS_DIR=... also saves pictures.
import { serveProjects } from "./test-projects.mjs";
import { chromium, devices } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const API = process.env.API_URL ?? "http://127.0.0.1:54321", PK = process.env.PUBLISHABLE_KEY, SK = process.env.SECRET_KEY;
if (!PK || !SK) throw new Error("set PUBLISHABLE_KEY and SECRET_KEY (supabase status -o env)");
const HOST = "https://grwryedteipeouqeiqho.supabase.co", SHOTS = process.env.SHOTS_DIR;
const fails = [];
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + extra}`); if (!ok) fails.push(name); };
const sk = { apikey: SK, Authorization: `Bearer ${SK}`, "Content-Type": "application/json" };
const rest = async (p, method = "GET", body) => {
  const r = await fetch(`${API}/rest/v1/${p}`, { method, headers: { ...sk, Prefer: "return=representation" }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${t}`); return t ? JSON.parse(t) : null;
};
const root = path.resolve("web"), FILES = new Map();
(function walk(dir, rel) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const r = rel + "/" + e.name; if (e.isDirectory()) walk(path.join(dir, e.name), r); else FILES.set(r, path.join(dir, e.name)); } })(root, "");
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
const server = http.createServer((q, s) => {
  if (serveProjects(q, s)) return;
  let u = q.url.split("?")[0]; if (u.endsWith("/")) u += "index.html";
  const f = FILES.get(u);
  if (!f) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { "Content-Type": TYPES[path.extname(f)] ?? "application/octet-stream" }); s.end(fs.readFileSync(f));
}).listen(0);
const BASE = `http://127.0.0.1:${server.address().port}/app/index.html`;

// ---- an owner, a project and two bots ----
const email = `owner${Date.now()}@example.test`, password = "test-pass-12345";
const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
await rest("owners", "POST", { user_id: u.id });
const session = await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })).json();
const [proj] = await rest("projects", "POST", { name: "Garden Center", state: "focus" });
const stamp = String(Date.now()).slice(-6);
const [bot] = await rest("bots", "POST", { name: `sched-marlow-${stamp}`, display_name: "Marlow", platform: "claude", role: "worker", lane_projects: [proj.id] });
const [other] = await rest("bots", "POST", { name: `sched-quill-${stamp}`, display_name: "Quill", platform: "gemini", role: "worker", lane_projects: [proj.id] });
const saved = () => rest(`bot_schedules?bot_id=eq.${bot.id}&order=kind`);

const browser = await chromium.launch();
async function open(hash, scheme = "light") {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], colorScheme: scheme, timezoneId: "America/Chicago" });
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ["sb-grwryedteipeouqeiqho-auth-token", JSON.stringify(session)]);
  await ctx.route(`${HOST}/**`, async (route) => {
    const r = route.request(), url = new URL(r.url());
    try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); await route.fulfill({ response: resp }); } catch { await route.abort(); }
  });
  const page = await ctx.newPage(); page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("dialog", async (d) => { page.errors.push("dialog: " + d.message()); await d.dismiss(); });
  await page.goto(BASE + hash); await page.waitForSelector(".sched h2", { timeout: 20000 }); await page.waitForTimeout(600);
  return page;
}
const settle = (p) => p.waitForTimeout(700);
const shot = async (p, n, sel = ".sched") => { if (!SHOTS) return; await p.locator(sel).first().evaluate((e) => e.scrollIntoView({ block: "start" })); await p.evaluate(() => { const s = document.querySelector(".sheet .in") ?? document.scrollingElement; s.scrollBy?.(0, -70); }); await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, n + ".png") }); };

const p = await open(`#bots/${bot.id}`);
const S = p.locator(".sched");
check("a Claude bot with no wake is told to set it up", (await S.innerText()).includes("until its wake is set up"));
check("a bot starts with no set times", (await S.locator('[data-mode="any"]').getAttribute("aria-pressed")) === "true");
await shot(p, "1-nothing-set");
await S.locator('[data-mode="set"]').click(); await settle(p);
await S.locator('[data-dmode="week"]').click(); await settle(p);
await shot(p, "2-check-times");
await S.locator("[data-save]").click(); await settle(p);
let rows = await saved();
check("check times are saved with the phone's time zone", rows.length === 1 && rows[0].tz === "America/Chicago" && rows[0].times.join() === "08:00:00,13:00:00,18:00:00" && rows[0].days.join() === "1,2,3,4,5", JSON.stringify(rows));
await S.locator("[data-editcheck]").click(); await settle(p);
await S.locator(".sfill summary").click();
await S.locator("[data-fill]").click(); await settle(p);
await S.locator("[data-save]").click(); await settle(p);
rows = await saved();
check("every 2 hours from 8 to 8 fills seven times", rows[0].times.length === 7, JSON.stringify(rows[0].times));

await S.locator("[data-addjob]").click(); await settle(p);
await S.locator("[data-jtitle]").fill("Draft the weekly newsletter");
await S.locator("[data-jdetails]").fill("Read what shipped last week and write a first draft for review.");
await S.locator('[data-dmode="pick"]').click(); await settle(p);
for (const d of [2, 3, 4, 5, 6, 7]) { await S.locator(`[data-day="${d}"]`).click(); await p.waitForTimeout(150); }
check("what was typed survives choosing days", (await S.locator("[data-jtitle]").inputValue()) === "Draft the weekly newsletter");
await shot(p, "3-new-job", "[data-jobform]");
await S.locator("[data-save]").click(); await settle(p);
rows = await saved();
const job = rows.find((r) => r.kind === "job");
check("the job is saved for Mondays in the bot's project", !!job && job.days.join() === "1" && job.times.join() === "08:00:00" && job.project_id === proj.id && job.set_by === "owner", JSON.stringify(rows));
await S.locator(`[data-info="${job.id}"]`).click(); await settle(p);
await shot(p, "4-saved");
await S.locator(`[data-onoff="${job.id}"]`).click(); await settle(p);
check("a job can be paused", (await saved()).find((r) => r.kind === "job").enabled === false);
await S.locator(`[data-edit="${job.id}"]`).click(); await settle(p);
await S.locator("[data-jtitle]").fill("Draft the newsletter");
await S.locator("[data-save]").click(); await settle(p);
check("and edited", (await saved()).find((r) => r.kind === "job").title === "Draft the newsletter");
await S.locator(`[data-del="${job.id}"]`).click(); await settle(p);
check("delete asks twice", (await saved()).length === 2);
await S.locator(`[data-del="${job.id}"]`).click(); await settle(p);
check("and then deletes", (await saved()).length === 1);
await S.locator('[data-mode="any"]').click(); await settle(p);
check("back to when work waits keeps the times but switches them off", (await saved())[0].enabled === false);
check("no page errors", !p.errors.length, p.errors.join(" | "));
check("nothing is wider than the phone", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

const q = await open(`#bots/${other.id}`, "dark");
check("a bot Quorumplane cannot start says so", (await q.locator(".sched").innerText()).includes("cannot start this bot"));
await q.locator('.sched [data-mode="set"]').click(); await settle(q);
await shot(q, "5-other-platform-dark");
check("no page errors on the second bot", !q.errors.length, q.errors.join(" | "));

await rest(`bots?id=in.(${bot.id},${other.id})`, "DELETE").catch(() => {});
await browser.close(); server.close();
console.log(fails.length ? `FAIL: ${fails.join(", ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
