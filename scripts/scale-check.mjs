// Signed-in screen test: drives the real app (web/app) in a browser with touch events against a local Supabase stack
// and checks in the database that each change was saved. Run after `supabase start` and `supabase db reset`:
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... node scripts/test-ui.mjs
// The app is pointed at the local stack by rewriting its requests, so no config changes are needed.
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
const server = http.createServer((q, s) => {
  let f = path.join(root, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { "Content-Type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".txt": "text/plain" }[path.extname(f)] ?? "application/octet-stream" }); s.end(d); });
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
    try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); await route.fulfill({ response: resp }); } catch { await route.abort(); }
  });
  const page = await ctx.newPage(); page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("dialog", async (d) => { page.errors.push("dialog: " + d.message()); await d.dismiss(); });
  await page.goto(BASE + hash); await page.waitForSelector("#main", { timeout: 15000 }); await page.waitForTimeout(800);
  return page;
}
const settle = (p) => p.waitForTimeout(700);

// ---- scale seed ----
const long = (i) => ["Personal - Home renovation and long term maintenance planning notebook", "Work - Quarterly launch checklist for the northern region sales team", "Life - Taxes, insurance, filings and every annual renewal in one place", "Personal - HVAC field notebook with refrigerant charging reference tables"][i % 4] + ` ${i + 1}`;
const projs = await rest("projects", "POST", Array.from({ length: 15 }, (_, i) => ({ name: long(i), state: i % 5 === 0 ? "focus" : "open", private: i % 7 === 3 })));
const conns = await rest("bots", "POST", Array.from({ length: 4 }, (_, i) => ({ name: `connection-${i}-with-a-long-name`, platform: ["claude", "chatgpt", "gemini", "grok"][i], role: i === 3 ? "chief_of_staff" : "worker", token_hash: `h${i}` })));
await rest("bots", "POST", projs.map((p, i) => ({ name: `project-bot-${i}-for-the-long-named-project`, platform: "claude", role: "worker", parent_bot: conns[0].id, lane_projects: [p.id], paused: i % 6 === 5 })));
for (const [i, p] of projs.entries()) for (const [j, st] of ["next", "doing", "review", "done", "blocked"].slice(0, 3 + (i % 3)).entries())
  await rest("tasks", "POST", { project_id: p.id, title: `A reasonably long task title number ${j + 1} about the ${i + 1}th project that wraps`, level: "project", status: st, claimed_by: st === "doing" || st === "review" ? `project-bot-${i}-for-the-long-named-project` : null });
await rest("tasks", "POST", Array.from({ length: 25 }, (_, i) => ({ title: `Inbox task ${i + 1}: remember to look into something long enough to wrap on a phone screen`, level: "personal", status: "inbox", private: false, owner: "robert" })));
await rest("tasks", "POST", Array.from({ length: 4 }, (_, i) => ({ title: `Private errand ${i + 1}`, level: "personal", status: "inbox", private: true, owner: "robert" })));
for (let i = 0; i < 8; i++) await rest("join_requests", "POST", { connection_id: conns[0].id, project_name: `Personal - Request number ${i + 1} with a rather long descriptive name`, norm_name: `req ${i}`, bot_name: `req-bot-${i}`, purpose: "Keep the thing on track and land the next milestone.".repeat(2), brief: "PURPOSE\n" + "A long line of brief text. ".repeat(30) });
for (let i = 0; i < 5; i++) await rest("proposals", "POST", { bot: conns[0].name, title: `Buy reference book number ${i + 1} with a long title, $${40 + i}.99`, body: "Why: step by step charging. ".repeat(12), kind: "purchase" });
await rest("entries", "POST", Array.from({ length: 30 }, (_, i) => ({ project_id: projs[i % 15].id, kind: ["reference_list", "decision", "fact"][i % 3], title: `Knowledge entry ${i + 1} with a long title that has to wrap`, trust: ["unreviewed", "bot_checked", "approved"][i % 3], bot: conns[0].name, data: { note: "Some text. ".repeat(10), sources: [{ url: "https://example.org/a/very/long/path/that/keeps/going/and/going/" + i, name: "Source" }] } })));

const OUT = "/tmp/scale"; fs.mkdirSync(OUT, { recursive: true });
for (const [dname, device] of [["phone", devices["iPhone 13"]], ["ipad", { ...devices["iPad (gen 7)"], viewport: { width: 1180, height: 820 } }]]) {
  for (const h of ["today", "approvals", "projects", "bots", "tasks", "knowledge"]) {
    const p = await open(device, "#" + h); const t0 = Date.now(); await p.reload(); await p.waitForSelector("#main"); await p.waitForFunction(() => !document.querySelector("#main")?.innerText.includes("Loading"), null, { timeout: 15000 }); const ms = Date.now() - t0;
    const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth, document.documentElement.scrollHeight]);
    console.log(`${dname} ${h}: ${ms} ms, width ${w[0]}/${w[1]}, height ${w[2]}, errors ${p.errors.join() || "none"}`);
    await p.screenshot({ path: `${OUT}/${dname}-${h}.png`, fullPage: true });
    await p.context().close();
  }
}
await browser.close(); server.close();
