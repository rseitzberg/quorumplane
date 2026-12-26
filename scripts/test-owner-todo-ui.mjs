// Tasks for the owner, on screen: a project shows "N tasks are for you" and one button moves them to the owner's own list; a task a bot
// filed with for_owner shows who asked and sends a line back when finished. Run against a local stack:
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... [SHOTS_DIR=dir] node scripts/test-owner-todo-ui.mjs
// The app is pointed at the local stack by rewriting its requests, so no config changes are needed.
import { serveProjects } from "./test-projects.mjs";
import { chromium, devices } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const API = process.env.API_URL ?? "http://127.0.0.1:54321", PK = process.env.PUBLISHABLE_KEY, SK = process.env.SECRET_KEY;
if (!PK || !SK) throw new Error("set PUBLISHABLE_KEY and SECRET_KEY (supabase status -o env)");
const HOST = "https://grwryedteipeouqeiqho.supabase.co";   // the personal project the app talks to by default
const OLD_DB = process.env.OLD_DB === "1";                  // run against a database without the redesign functions: only the classic screens are expected
const SHOTS = process.env.SHOTS_DIR;

const fails = [];
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + extra}`); if (!ok) fails.push(name); };
const sk = { apikey: SK, Authorization: `Bearer ${SK}`, "Content-Type": "application/json" };
const rest = async (p, method = "GET", body, prefer = "return=representation") => {
  const r = await fetch(`${API}/rest/v1/${p}`, { method, headers: { ...sk, Prefer: prefer }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${t}`); return t ? JSON.parse(t) : null;
};
const rpcAs = (fn, args) => fetch(`${API}/rest/v1/rpc/${fn}`, { method: "POST", headers: sk, body: JSON.stringify(args) }).then((r) => r.json());

// ---- static server for web/ ----
const root = path.resolve("web");
// Only files that exist under web/ at start are served, looked up by name, so a request can never name a path of its own.
const files = new Map();
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else files.set("/" + path.relative(root, f).split(path.sep).join("/"), f); } };
walk(root);
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".txt": "text/plain", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((q, s) => {
  if (serveProjects(q, s)) return;
  let u = decodeURIComponent(q.url.split("?")[0]); if (u.endsWith("/")) u += "index.html";
  const f = files.get(u);
  if (!f) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { "Content-Type": TYPES[path.extname(f)] ?? "application/octet-stream" }); s.end(fs.readFileSync(f));
}).listen(0);
const BASE = `http://127.0.0.1:${server.address().port}/app/index.html`;

// ---- an owner, and some data ----
const email = `owner${Date.now()}@example.test`, password = "test-pass-12345";
const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
await rest("owners", "POST", { user_id: u.id });
const session = await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })).json();
const db = async (table, q) => rest(`${table}?${q}`);

// ---- browser ----
const browser = await chromium.launch();
async function open(device, hash = "") {
  const ctx = await browser.newContext(device);
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ["sb-grwryedteipeouqeiqho-auth-token", JSON.stringify(session)]);
  await ctx.route(`${HOST}/**`, async (route) => {
    const r = route.request(), url = new URL(r.url());
    if (globalThis.__block) return void route.abort();   // simulated loss of signal (the requests go through this handler, so the browser's own offline switch cannot stop them)
    try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); await route.fulfill({ response: resp }); } catch { await route.abort(); }
  });
  const page = await ctx.newPage(); page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("dialog", async (d) => { page.errors.push("dialog: " + d.message()); await d.dismiss(); });
  await page.goto(BASE + hash); await page.waitForSelector("#main", { timeout: 15000 }); await page.waitForTimeout(800);
  return page;
}

const shot = (p, n) => SHOTS && p.screenshot({ path: path.join(SHOTS, n + ".png") });
const [pj] = await rest("projects", "POST", [{ name: "Tidepool - Cafe website", state: "focus" }]);
const [bot] = await rest("bots", "POST", [{ name: "quill-" + Date.now(), display_name: "Quill", platform: "claude", role: "worker", lane_projects: [pj.id], token_hash: "o" + Date.now() }]);
const titles = ["Robert: call the bank about the card", "Robert: sign the supplier form", "Robert: pick the menu paper"];
for (const t of titles) await rest("tasks", "POST", { project_id: pj.id, title: t, kind: "proposed", level: "project", status: "inbox", owner: bot.name });
await rest("tasks", "POST", { project_id: pj.id, title: "Draft the opening-hours page", kind: "proposed", level: "project", status: "inbox", owner: bot.name });
const made = await rpcAs("create_task", { p_bot: bot.id, p_project: pj.id, p_title: "Phone the espresso supplier", p_details: "Ask about the delivery date.", p_for_owner: true });
check("a bot files a task for the owner", made.task && made.for_owner === true, JSON.stringify(made));
const tid = made.task;

for (const [name, dev] of [["ipad", { ...devices["iPad (gen 7)"], viewport: { width: 1180, height: 820 } }], ["phone", devices["iPhone 13"]]]) {
  const p = await open(dev, "#projects/" + pj.id + "/full");
  await p.waitForSelector("[data-take]", { timeout: 8000 }).catch(() => {});
  check(`${name}: the project shows the move button`, (await p.locator("[data-take]").count()) === 1);
  check(`${name}: it says how many (3, not the 4th task)`, /3 tasks here are for you/.test(await p.locator("#takebox").innerText().catch(() => "")));
  await shot(p, `${name}-project-banner`);
  if (name === "phone") {
    await p.locator("[data-take]").click(); await p.waitForTimeout(1800);
    const rows = await rest(`tasks?project_id=eq.${pj.id}&select=title,level,owner,asked_by,kind&order=title`);
    const mine = rows.filter((r) => r.level === "personal" && r.kind === "owner_todo");
    check("phone: all three moved to the owner's list, prefix cut, asker kept", mine.length === 4 && mine.filter((r) => r.asked_by === bot.name).length === 4 && mine.some((r) => r.title === "Sign the supplier form"), JSON.stringify(rows));
    check("phone: the bot's own task stayed", rows.some((r) => r.title === "Draft the opening-hours page" && r.level === "project" && r.owner === bot.name));
  }
  await p.context().close();
}
// the Tasks list and the task sheet
const p = await open(devices["iPhone 13"], "#tasks"); await p.waitForTimeout(800);
check("the Tasks list shows who asked", (await p.locator("body").innerText()).includes("from Quill"));
await shot(p, "phone-tasks-from-bot");
await p.locator(`[data-detail="${tid}"]`).click(); await p.waitForTimeout(800);
check("the task sheet says who asked and offers a line back", (await p.locator(".sheet").last().innerText()).includes("Asked by Quill") && (await p.locator("[data-ans]").count()) === 1);
await shot(p, "phone-task-sheet-from-bot");
await p.locator("[data-ans]").fill("Delivery is Friday."); await p.locator("[data-complete]").click(); await p.waitForTimeout(1200);
const done = (await rest(`tasks?id=eq.${tid}&select=status`))[0];
check("finishing it closes the task", done.status === "done");
const brief = await rpcAs("my_brief", { p_bot: bot.id });
const req = (brief.my_requests ?? []).find((r) => r.id === tid);
check("the asking bot reads the answer in my_brief", req && req.answered && req.answer === "Answer: Delivery is Friday.", JSON.stringify(req));
check("no page errors", p.errors.length === 0, p.errors.join("; "));
await browser.close(); server.close();
if (fails.length) { console.log(fails.length + " failed"); process.exit(1); }
console.log("all ok");
