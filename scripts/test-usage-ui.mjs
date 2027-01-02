// "AI plan usage" on Dashboards, driven on a phone screen against a local Supabase stack: the figures and their change,
// an old reading named as old, and numbers typed in by the owner, checked in the database (made-up data). Run after
// `supabase start` and `supabase db reset`:
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... node scripts/test-usage-ui.mjs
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
const rest = async (p, method = "GET", body, prefer = "return=representation") => {
  const r = await fetch(`${API}/rest/v1/${p}`, { method, headers: { ...sk, Prefer: prefer }, body: body ? JSON.stringify(body) : undefined });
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

// ---- an owner and some readings ----
const email = `owner${Date.now()}@example.test`, password = "test-pass-12345";
const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
await rest("owners", "POST", { user_id: u.id });
const session = await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })).json();

const browser = await chromium.launch();
async function open(hash = "#dashboards", scheme = "light") {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], colorScheme: scheme, timezoneId: "UTC" });
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ["sb-grwryedteipeouqeiqho-auth-token", JSON.stringify(session)]);
  await ctx.route(`${HOST}/**`, async (route) => {
    const r = route.request(), url = new URL(r.url());
    try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); await route.fulfill({ response: resp }); } catch { await route.abort(); }
  });
  const page = await ctx.newPage(); page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("dialog", async (d) => { page.errors.push("dialog: " + d.message()); await d.dismiss(); });
  await page.goto(BASE + hash); await page.waitForSelector("#planusage h2", { timeout: 20000 }); await page.waitForTimeout(600);
  return page;
}
const settle = (p) => p.waitForTimeout(900);
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, n + ".png"), fullPage: false }); };
const card = (p, name) => p.locator(`#planusage .pu[data-platform="${name}"]`);

// the days below are UTC days: an earlier screen test leaves the owner's time zone set to Chicago, which is still
// yesterday for the first hours of a UTC day
await rest("deployment_settings?key=eq.owner_timezone", "DELETE");
await rest("plan_usage?platform=neq.none", "DELETE");
let p = await open();
check("with no readings it says so", (await p.locator("#planusage").innerText()).includes("No readings yet"));
await p.context().close();

const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const at = (d) => new Date(Date.now() + d * 864e5).toISOString();
const row = (platform, n, used, extra = {}) => ({ platform, meter: "week", day: day(n), used, resets_at: at(3), read_at: at(-n), source: "bot", ...extra });
await rest("plan_usage", "POST", [
  ...[12, 20, 31, 37, 46, 50, 62].map((v, i) => row("claude", 6 - i, v)),
  row("grok", 1, 71, { resets_at: at(-0.5) }), row("grok", 0, 4, { resets_at: at(6.5) }),
  row("antigravity", 1, 12, { meter: "Gemini models" }), row("antigravity", 0, 18, { meter: "Gemini models" }), row("antigravity", 0, 0, { meter: "Claude and GPT models" }),
  row("gemini", 3, 35, { source: "owner", resets_at: null }),
]);
p = await open();
let t = await card(p, "claude").innerText();
check("total and change since yesterday", t.includes("62%") && t.includes("+12 since yesterday") && t.includes("Resets"), t);
check("a bar for each day", (await card(p, "claude").locator(".pu-spark i").count()) === 7);
check("today's card has no entry button", (await card(p, "claude").locator("button").count()) === 0);
t = await card(p, "grok").innerText();
check("a reset reads as a new week with last week's end", t.includes("4%") && t.includes("new week") && t.includes("Last week ended at 71%"), t);
t = await card(p, "antigravity").innerText();
check("two allowances on one card", t.includes("Gemini models") && t.includes("18% used · +6 since yesterday") && t.includes("Claude and GPT models"), t);
t = await card(p, "gemini").innerText();
check("an old reading is named as old", t.includes("No reading since") && t.includes("35% then"), t);
check("the page is not wider than the phone", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await shot(p, "1-dashboards");
await card(p, "gemini").getByRole("button", { name: "Enter today's number" }).click();
await card(p, "gemini").locator("input").fill("40"); await card(p, "gemini").locator("form button").click(); await settle(p);
let rows = await rest(`plan_usage?platform=eq.gemini&day=eq.${day(0)}`);
check("the typed number is saved as the owner's", rows.length === 1 && Number(rows[0].used) === 40 && rows[0].source === "owner", JSON.stringify(rows));
t = await card(p, "gemini").innerText();
check("and the card shows it", t.includes("40%") && t.includes("typed by you") && t.includes("+5 since"), t);
await p.locator("#planusage .pu-add summary").click();
await p.locator("#planusage [data-pu-new] select").selectOption("chatgpt");
await p.locator("#planusage [data-pu-new] input").fill("7"); await p.locator("#planusage [data-pu-new] button").click(); await settle(p);
check("a platform with no reading can be added", (await card(p, "chatgpt").innerText()).includes("first reading"));
check("no errors on the page", p.errors.length === 0, p.errors.join("; "));
await p.context().close();
p = await open("#dashboards", "dark"); await shot(p, "2-dashboards-dark"); await p.context().close();

await browser.close(); server.close();
console.log(fails.length ? `FAIL: ${fails.length}` : "PASS");
process.exit(fails.length ? 1 : 0);
