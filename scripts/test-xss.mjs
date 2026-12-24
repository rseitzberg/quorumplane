// Injection test for the signed-in app and the consent pages: every text column that a bot (or a stranger's
// OAuth client name) can fill is set to markup that would run script, then every screen and every details
// sheet is opened. Fails if anything ran, if an event-handler attribute exists in the page, or if a link
// points at a script address. Run after `supabase start` and `supabase db reset`:
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... node scripts/test-xss.mjs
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
const rest = async (p, method = "GET", body, prefer = "return=representation") => {
  const r = await fetch(`${API}/rest/v1/${p}`, { method, headers: { ...sk, Prefer: prefer }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${t}`); return t ? JSON.parse(t) : null;
};
// Both quote kinds, a tag break-out, two event handlers, a script tag, a template-literal break and a script link.
const P = `'"\`></textarea></script><img src=x onerror="window.__xss=(window.__xss||0)+1"><svg onload=window.__xss=2><script>window.__xss=3</script>{{7*7}}\${7*7}`;
const JS_URL = "javascript:window.__xss=4";

const root = path.resolve("web");
const server = http.createServer((q, s) => {
  if (serveProjects(q, s)) return;
  let f = path.join(root, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { "Content-Type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".txt": "text/plain", ".webmanifest": "application/json", ".png": "image/png" }[path.extname(f)] ?? "application/octet-stream" }); s.end(d); });
}).listen(0);
const PORT = server.address().port;

const email = `owner${Date.now()}@example.test`, password = "test-pass-12345";
const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
await rest("owners", "POST", { user_id: u.id });
const session = await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })).json();

// ---- seed ordinary rows through the same tables the rules functions write to ----
const [hv, wk] = await rest("projects", "POST", [{ name: "Home - HVAC notebook", state: "focus" }, { name: "Work - Launch site", state: "open" }]);
const [bot] = await rest("bots", "POST", [{ name: "writer", platform: "chatgpt", role: "worker", lane_projects: [wk.id], token_hash: "xss-1" }]);
await rest("bots", "POST", { name: "chief", platform: "grok", role: "chief_of_staff", token_hash: "xss-2" }).catch(() => {});
await rest("proposals", "POST", { bot: "writer", title: "Buy the domain", body: "12 a year", kind: "purchase" });
const [rv] = await rest("tasks", "POST", { project_id: wk.id, title: "Draft pricing page", level: "project", status: "review", claimed_by: "writer" });
await rest("tasks", "POST", { project_id: hv.id, title: "Replace filter", level: "project", status: "next" });
await rest("tasks", "POST", { title: "Inbox thing", level: "personal", status: "inbox", owner: "robert", private: false });
await rest("events", "POST", { actor: "writer", kind: "note", task_id: rv.id, payload: { text: "Draft is in the notes" } });
await rest("memory_notes", "POST", { scope: "bot", bot_id: bot.id, key: "pad", content: "Remember the launch date", updated_by: "writer" }).catch(() => {});
await rest("join_requests", "POST", { connection_id: bot.id, project_name: "Personal - Join me", norm_name: "personal - join me", bot_name: "join-me", purpose: "test", brief: "A brief" }).catch(() => {});
await rest("entries", "POST", { project_id: wk.id, kind: "reference_list", title: "Guide", trust: "unreviewed", bot: "writer", data: { gap: "none", sources: [{ url: "https://example.com/a", name: "Source" }] } }).catch(() => {});
await rest("entries", "POST", { project_id: wk.id, kind: "template", title: "Tpl", trust: "unreviewed", bot: "writer", data: { body: "x" } }).catch(() => {});

// ---- poison every text-like column of every table (one column at a time; refusals by constraints are fine) ----
const spec = await (await fetch(`${API}/rest/v1/`, { headers: sk })).json();
const defs = spec.definitions ?? spec.components?.schemas ?? {};
let poisoned = 0;
for (const [table, def] of Object.entries(defs)) {
  if (["owners", "owner_prefs", "push_endpoints", "deployment_settings"].includes(table)) continue;
  let rows; try { rows = await rest(`${table}?select=*&limit=50`); } catch { continue; }
  if (!rows?.length) continue;
  const pk = "id" in rows[0] ? "id" : null;
  for (const [col, c] of Object.entries(def.properties ?? {})) {
    if (col === "id" || col.endsWith("_id") || /token|hash|key$|^norm_/.test(col)) continue;
    const fmt = c.format ?? "", isArr = c.type === "array";
    let val;
    if (fmt === "text" || fmt === "character varying") val = P;
    else if (fmt === "jsonb" || fmt === "json") val = { url: JS_URL, name: P, title: P, text: P, items: [P, { name: P, url: JS_URL }], notes: P };
    else if (isArr && /text|character/.test(c.items?.format ?? "text")) val = [P];
    else continue;
    for (const r of rows) {
      const q = pk ? `${table}?id=eq.${r.id}` : null; if (!q) break;
      try { await rest(q, "PATCH", { [col]: val }); poisoned++; } catch { /* a check constraint or a locked table: fine */ }
    }
  }
}
console.log(`poisoned ${poisoned} fields`);
check("seeded enough to mean something", poisoned > 40, String(poisoned));

// ---- drive every screen ----
const browser = await chromium.launch();
async function open(device, url, extra = {}) {
  const ctx = await browser.newContext(device);
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ["sb-grwryedteipeouqeiqho-auth-token", JSON.stringify(session)]);
  await ctx.route(`${HOST}/**`, async (route) => {
    const r = route.request(), url = new URL(r.url());
    try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); await route.fulfill({ response: resp }); } catch { await route.abort(); }
  });
  const page = await ctx.newPage(); page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => { if (/Content.Security.Policy|violates/i.test(m.text())) page.errors.push("CSP: " + m.text().slice(0, 160)); });
  page.on("dialog", async (d) => { page.errors.push("dialog: " + d.message()); await d.dismiss(); });
  await page.goto(url); await page.waitForSelector("#main", { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(900);
  return page;
}
const audit = async (page, label) => {
  const r = await page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll("*")) {
      for (const a of el.attributes) if (/^on/i.test(a.name)) bad.push(`${el.tagName}[${a.name}]`);
      if (el.tagName === "SCRIPT" && !el.src && el.closest("#main, .sheet, body > div")) bad.push("inline script in content");
      if (el.tagName === "IMG" && el.getAttribute("src") === "x") bad.push("img src=x");
      if (el.tagName === "SVG" || el.tagName === "svg") { if (el.hasAttribute("onload")) bad.push("svg onload"); }
      const h = el.getAttribute("href"); if (h && /^\s*(javascript|data|vbscript):/i.test(h)) bad.push("script link: " + h.slice(0, 40));
    }
    return { xss: window.__xss ?? 0, bad };
  });
  check(`${label}: nothing ran, no handler attributes or script links`, !r.xss && !r.bad.length && !page.errors.length, JSON.stringify(r) + page.errors.join("|"));
};
const phone = devices["iPhone 13"];
const base = `http://127.0.0.1:${PORT}/app/index.html`;
const routes = ["inbox", "today", "tasks", "lists", "approvals", "projects", `projects/${wk.id}`, `projects/${wk.id}/full/tasks`, `projects/${hv.id}/full/activity`, "bots", "dashboards", "about", "knowledge", "rules", "settings", "activity"];
let seen = "";
const p = await open(phone, base + "#today");
for (const h of routes) {
  await p.goto(base + "#" + h); await p.reload(); await p.waitForTimeout(900);
  const n = await p.locator("[data-info], [data-detail], .info").count();
  for (let i = 0; i < Math.min(n, 25); i++) {
    const el = p.locator("[data-info], [data-detail], .info").nth(i);
    try { await el.click({ timeout: 1500 }); await p.waitForTimeout(200); await audit(p, `#${h} sheet ${i}`).catch(() => {}); const close = p.locator(".sheet [data-close]").first(); if (await close.count()) await close.click({ timeout: 1000 }).catch(() => {}); } catch { /* element hidden: fine */ }
  }
  seen += await p.locator("body").innerText().catch(() => ""); await audit(p, `#${h}`);
}
check("the poisoned text really was drawn as plain text on the screens", seen.includes("{{7*7}}") && seen.includes("<script>window.__xss=3</script>"), seen.length + " chars");
await p.context().close();

// ---- consent pages: a client name is chosen by a stranger ----
for (const file of ["consent.html", "consent-personal.html"]) {
  const ctx = await browser.newContext(phone);
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ["sb-grwryedteipeouqeiqho-auth-token", JSON.stringify(session)]);
  await ctx.route(/supabase\.co/, async (route) => {
    const r = route.request(), url = new URL(r.url());
    if (/oauth\/authorizations/.test(url.pathname)) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authorization_id: "a", client: { id: "c", name: P, uri: JS_URL, logo_uri: JS_URL }, redirect_uri: `https://example.com/cb?x=${encodeURIComponent(P)}`, scope: P }) });
    try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); await route.fulfill({ response: resp }); } catch { await route.abort(); }
  });
  const page = await ctx.newPage(); page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message)); page.on("console", (m) => { if (/Content.Security.Policy|violates/i.test(m.text())) page.errors.push("CSP: " + m.text().slice(0, 160)); }); page.on("dialog", async (d) => { page.errors.push("dialog: " + d.message()); await d.dismiss(); });
  await page.goto(`http://127.0.0.1:${PORT}/oauth/${file}?authorization_id=a`); await page.waitForTimeout(1500);
  await audit(page, file); await ctx.close();
}
{ const ctx = await browser.newContext(phone); const page = await ctx.newPage(); page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message)); page.on("console", (m) => { if (/Content.Security.Policy|violates/i.test(m.text())) page.errors.push("CSP: " + m.text().slice(0, 160)); });
  await page.goto(`http://127.0.0.1:${PORT}/demo/index.html`); await page.waitForTimeout(1500);
  check("the demo page loads with its Content-Security-Policy and draws", (await page.locator("body").innerText()).length > 50 && !page.errors.length, page.errors.join("|")); await ctx.close(); }
{ const ctx = await browser.newContext(phone); const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/oauth/consent-personal.html?authorization_id=a`); await page.waitForTimeout(500);
  check("pages that carry the policy: app, demo, both consent pages", (await Promise.all(["app/index.html", "demo/index.html", "oauth/consent.html", "oauth/consent-personal.html"].map((f) => fs.promises.readFile(path.join(root, f), "utf8")))).every((t) => /http-equiv="Content-Security-Policy"/.test(t) && !/<script>/.test(t)));
  await ctx.close(); }
await browser.close(); server.close();
if (fails.length) { console.log(`\n${fails.length} failed`); process.exit(1); } console.log("\nall ok");
