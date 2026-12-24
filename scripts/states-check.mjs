// (states audit) Signed-in screen test: drives the real app (web/app) in a browser with touch events against a local Supabase stack
// and checks in the database that each change was saved. Run after `supabase start` and `supabase db reset`:
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... node scripts/test-ui.mjs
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
const server = http.createServer((q, s) => {
  if (serveProjects(q, s)) return;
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


const MODE = process.env.MODE ?? "blank";   // blank (no data at all) | error | slow
if (MODE === "blank") { const { execSync } = await import("node:child_process"); const c = execSync("docker ps --format '{{.Names}}' | grep supabase_db").toString().trim();
  execSync(`docker exec ${c} psql -U postgres -c "truncate projects, bots, tasks, proposals, events, entries cascade"`); }
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["iPhone 13"] });
await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ["sb-grwryedteipeouqeiqho-auth-token", JSON.stringify(session)]);
await ctx.route(`${HOST}/**`, async (route) => {
  const r = route.request(), url = new URL(r.url());
  if (url.pathname.startsWith("/auth/")) { try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); return await route.fulfill({ response: resp }); } catch { return route.abort(); } }
  if (MODE === "error") return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom", code: "XX000" }) });
  if (MODE === "slow") await new Promise((r) => setTimeout(r, 6000));
  try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); await route.fulfill({ response: resp }); } catch { await route.abort(); }
});
const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
const out = process.env.OUT ?? "/tmp/states"; fs.mkdirSync(out, { recursive: true });
for (const route of ["today", "dashboards", "activity", "tasks", "projects", "approvals", "bots", "knowledge", "settings", "rules", "about"]) {
  await page.goto(BASE + "#" + route); await page.reload(); await page.waitForSelector("#main"); await page.waitForTimeout(MODE === "slow" ? 1500 : 1800);
  const tx = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 260);
  console.log(`[${MODE}] ${route}: ${tx}`);
  await page.screenshot({ path: `${out}/${MODE}-${route}.png` });
}
console.log("script errors:", errs.join(" | ") || "none"); await browser.close(); server.close();
