// Signed-in screen test: drives the real app (web/app) in a browser with touch events against a local Supabase stack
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
const settle = (p) => p.waitForTimeout(700);
let lastDrag = "";   // what the last touch drag saw just before letting go, printed when a drag check fails
async function touchSwipe(page, row, dx, hold) {
  const cdp = await page.context().newCDPSession(page);
  await row.evaluate((e) => e.scrollIntoView({ block: "center" })); await page.waitForTimeout(200);
  const b = await row.locator(".rt").boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2, touch = (type, px) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: px, y }] });
  await touch("touchStart", x); for (let i = 1; i <= 10; i++) await touch("touchMove", x + dx * i / 10);
  if (hold) await hold();
  await touch("touchEnd"); await settle(page);
}
async function touchDrag(page, handle, targetSel, where = 0.5) {
  const cdp = await page.context().newCDPSession(page);
  await handle.evaluate((e) => { e.scrollIntoView({ block: "start" }); scrollBy(0, -140); });
  const above = await page.locator(targetSel).first().boundingBox();
  if (above && above.y < 110) await page.evaluate((dy) => scrollBy(0, dy), above.y - 130);   // a target above the finger: bring it into view first
  await page.waitForTimeout(200);
  const a = await handle.boundingBox(), vp = page.viewportSize(), t = page.locator(targetSel).first();
  const x = a.x + a.width / 2, y = a.y + a.height / 2, touch = (type, px, py) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: px, y: py }] });
  const grabbed = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.outerHTML.slice(0, 120) ?? null, [x, y]);
  await touch("touchStart", x, y);
  let cy = y;
  const safe = async () => { const r = await t.boundingBox(); return r && r.y > 100 && r.y + r.height < vp.height - 160; };
  if (!(await safe())) {   // hold the finger near the bottom edge: the page scrolls until the target is in reach
    for (let i = 1; i <= 6; i++) { cy = y + (vp.height - 60 - y) * i / 6; await touch("touchMove", x, cy); }
    for (let i = 0; i < 80 && !(await safe()); i++) await page.waitForTimeout(100);
  }
  cy = vp.height / 2; await touch("touchMove", x, cy); await page.waitForTimeout(250);   // leave the edge zone so the page stops scrolling before the target is measured
  const b = await t.boundingBox(), tx = b.x + 40, ty = b.y + b.height * where;
  for (let i = 1; i <= 8; i++) await touch("touchMove", x + (tx - x) * i / 8, cy + (ty - cy) * i / 8);
  lastDrag = JSON.stringify(await page.evaluate(([x, y]) => ({ scrollY, vh: innerHeight, dragging: !!document.querySelector(".drag"),
    ghostIn: document.querySelector(".tk-ghost")?.parentElement?.dataset.gkey ?? null, under: document.elementFromPoint(x, y)?.outerHTML.slice(0, 120) ?? null,
    over: [...document.querySelectorAll(".sheet, .dim, #newver")].map((e) => e.className || e.id) }), [tx, ty]));
  lastDrag = `from ${x.toFixed()},${y.toFixed()} grabbed ${grabbed} to ${tx.toFixed()},${ty.toFixed()} ${lastDrag}`;
  await touch("touchEnd");
  await settle(page);
}
const shot = (p, n) => SHOTS && p.screenshot({ path: path.join(SHOTS, n + ".png") });

// ---- GALLERY=1: pictures of Today and Approvals with made-up names (light and dark, nearly empty and full), then stop ----
if (process.env.GALLERY && SHOTS) {
  const shots = async (device, dname, tag) => {
    const p = await open(device, "#today");
    for (const mode of ["light", "dark"]) for (const pg of ["today", "approvals"]) {
      await p.goto(BASE + "#" + pg); await p.reload(); await p.waitForTimeout(1200);
      await p.evaluate((m) => document.documentElement.setAttribute("data-theme", m), mode); await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(SHOTS, `board-${tag}-${dname}-${pg}-${mode}.png`), fullPage: dname === "phone" });
    }
    await p.context().close();
  };
  const devs = [["phone", devices["iPhone 13"]], ["ipad", { ...devices["iPad (gen 7)"], viewport: { width: 1180, height: 820 } }]];
  for (const [n, d] of devs) await shots(d, n, "empty");
  const [tp, jg] = await rest("projects", "POST", [{ name: "Tidepool - Cafe website", state: "focus" }, { name: "Juniper - Garden planner", state: "focus" }]);
  const [quill, marlow] = await rest("bots", "POST", [
    { name: "quill-tidepool", display_name: "Quill", platform: "chatgpt", role: "worker", lane_projects: [tp.id], token_hash: "g1" },
    { name: "marlow-juniper", display_name: "Marlow", platform: "claude", role: "worker", lane_projects: [jg.id], token_hash: "g2" }]);
  const today = new Date().toLocaleDateString("en-CA");
  const nh = { kind: "needs_human", level: "personal", status: "inbox", owner: "robert", needs_human: true };
  await rest("tasks", "POST", { ...nh, title: "Needs you: Which supplier should we pay first?", details: "Two quotes came in for the espresso machine.", asked_by: "quill-tidepool", project_id: tp.id, priority: 3 });
  await rest("tasks", "POST", { ...nh, title: "Needs you: Is the opening hours text right?", details: "The page says 7 to 3.", asked_by: "marlow-juniper", project_id: jg.id, priority: 0 });
  await rest("tasks", "POST", { title: "Call the plumber about the garden tap", kind: "task", level: "personal", status: "next", owner: "robert", due: today, priority: 1, needs_human: false });
  await rest("tasks", "POST", { title: "Draft the menu page", level: "project", status: "review", claimed_by: "quill-tidepool", project_id: tp.id });
  await rest("tasks", "POST", { title: "Add the seed calendar", level: "project", status: "done", claimed_by: "marlow-juniper", project_id: jg.id });
  await rest("proposals", "POST", { bot: "quill-tidepool", title: "Buy the cafe domain", body: "12 a year, renews yearly.", kind: "purchase" });
  await rest("join_requests", "POST", { connection_id: quill.id, project_name: "Wick - Newsletter", norm_name: "wick - newsletter", bot_name: "wick-newsletter", purpose: "Draft and schedule a weekly newsletter.", brief: "PURPOSE\nA weekly newsletter." });
  const wk0 = (await rest("rule_history?key=eq.role:worker&order=version.desc&limit=1"))[0];
  await rest("rule_proposals", "POST", { key: "role:worker", body: (wk0?.body ?? "") + "\nWhen a task is urgent, say so in its notes.", reason: "Urgent work sat unclaimed over a weekend", bot: "quill-tidepool", base_version: wk0?.version ?? 0 });
  for (const [n, d] of devs) await shots(d, n, "items");
  // ---- nothing blanks: opening, closing and acting keep a filled screen in view ----
if (!OLD_DB) for (const [dname, device] of [["phone", devices["iPhone 13"]], ["ipad", { ...devices["iPad (gen 7)"], viewport: { width: 1180, height: 820 } }]]) {
  const p = await open(device, "#today");
  const arm = () => p.evaluate(() => {
    window.__blank = []; window.__seen?.disconnect();
    const look = () => { const m = [...document.querySelectorAll("main")].find((x) => x.style.visibility !== "hidden");
      if (!m || !m.textContent.trim() || m.querySelector(":scope > [data-loading]") || (m.textContent.trim().startsWith("Loading") && m.textContent.length < 40)) window.__blank.push("page: " + (m?.textContent ?? "no page").slice(0, 40)); };
    (window.__seen = new MutationObserver(look)).observe(document.body, { childList: true, subtree: true });
  });
  const step = async (name, act) => { await arm(); await act(); await p.waitForTimeout(1500); const b = await p.evaluate(() => window.__blank); check(`${dname}: no blank screen: ${name}`, b.length === 0, b.slice(0, 2).join(" | ")); };
  const closeSheets = () => p.locator(".sheet").last().locator("[data-close]").last().tap();
  for (const pg of ["today", "approvals", "inbox", "tasks", "lists", "projects", "bots", "rules", "knowledge", "settings", "activity", "dashboards"]) {
    await p.goto(BASE + "#" + pg); await p.waitForTimeout(1500);
    const info = p.locator("main :is([data-info], [data-detail])").first();
    if (await info.count() && await info.isVisible()) { await step(`${pg}, open details`, () => info.tap()); if (await p.locator(".sheet").count()) await step(`${pg}, close details`, closeSheets); }
    if (pg === "today") { for (const tab of ["all", "action", "waiting", "tasks"]) await step(`today, the ${tab} tab`, () => p.locator(`main [data-ttab="${tab}"]`).tap());
      await step("today, a tab stays through a refresh", () => p.evaluate(() => dispatchEvent(new PopStateEvent("popstate"))));
      check(`${dname}: the chosen Today tab is kept`, (await p.locator('main [data-ttab="tasks"]').getAttribute("aria-selected")) === "true"); }
    await step(`${pg}, the screen refreshes itself`, () => p.evaluate(() => dispatchEvent(new PopStateEvent("popstate"))));
  }
  for (const [list, toggle] of [["projects", "[data-pv]"], ["bots", "[data-urange]"]]) {
    await p.goto(BASE + "#" + list); await p.waitForTimeout(1500);
    const card = () => p.locator("main [data-open]").first();
    await step(`${list}, open a sheet`, () => card().tap());
    check(`${dname}: the ${list} sheet opens`, (await p.locator(".sheet[data-route] h3").count()) === 1);
    await step(`${list}, close the sheet`, closeSheets);
    await step(`${list}, first action after closing`, async () => { const t = p.locator(`main ${toggle}[aria-pressed=false]`).first(); if (await t.count()) await t.tap(); });
    await step(`${list}, open another sheet`, () => p.locator("main [data-open]").last().tap());
    await step(`${list}, go back with a sheet open`, () => p.goBack());
    check(`${dname}: going back closes the ${list} sheet`, (await p.locator(".sheet[data-route]").count()) === 0);
    await card().tap(); await p.waitForSelector(".sheet [data-expand]"); await p.locator(".sheet [data-expand]").last().tap(); await p.waitForSelector("main [data-tab]");
    await p.waitForTimeout(1200);
    for (const tab of list === "projects" ? ["board", "settings", "overview"] : ["tasks", "settings", "overview"]) { await p.locator(`main [data-tab="${tab}"][role=tab]`).tap(); await p.waitForTimeout(900); }
    await step(`${list}, a page refreshes itself`, () => p.evaluate(() => dispatchEvent(new PopStateEvent("popstate"))));
    await step(`${list}, back from the full page`, () => p.locator("main [data-back]").tap());
  }
  await p.goto(BASE + "#tasks"); await p.waitForTimeout(1500);
  await step("tasks, add one", async () => { await p.fill("#qadd", `Blank check ${dname}`); await p.tap("[data-add]"); });
  await step("tasks, fold a list", () => p.locator("main .gh").first().tap());
  await step("tasks, mark done from its details", async () => { await p.locator("main .tk", { hasText: `Blank check ${dname}` }).locator("[data-detail]").tap(); await p.waitForSelector(".sheet [data-complete]"); await p.locator(".sheet [data-complete]").tap(); });
  check(`${dname}: no script errors while checking for blanks`, p.errors.length === 0, p.errors.join(" | "));
  await p.context().close();
}
await browser.close(); server.close(); process.exit(0);
}
for (const [dname, device] of [["phone", devices["iPhone 13"]], ["ipad", { ...devices["iPad (gen 7)"], viewport: { width: 1180, height: 820 } }]]) {
  console.log(`\n== ${dname} ==`);
  const pre = `${dname}: `;
  if (OLD_DB) {
    await rest("projects", "POST", [{ name: `Work - Launch site ${dname}`, state: "open" }]);
    await rest("bots", "POST", [{ name: `writer-${dname}`, platform: "chatgpt", role: "worker" }]);
    await rest("proposals", "POST", { bot: "writer", title: `Buy the domain ${dname}`, body: "12 a year", kind: "purchase" });
    const p = await open(device, "#projects");
    { const tx = await p.locator("main").innerText(); check(pre + "classic Projects screen draws on an old database", tx.toLowerCase().includes(`work - launch site ${dname}`), tx.slice(-400) + p.errors.join()); }
    await p.goto(BASE + "#bots"); await p.waitForTimeout(800); await p.reload(); await p.waitForTimeout(900);
    { const tx = await p.locator("main").innerText(); check(pre + "Bots screen draws on an old database", tx.length > 20 && !tx.includes("Could not") && p.errors.length === 0, tx.slice(0, 200) + p.errors.join()); }   // the redesigned Bots screen (or the classic table on a really old one)
    await p.goto(BASE + "#tasks"); await p.reload(); await p.waitForTimeout(900);
    check(pre + "classic Tasks screen draws on an old database", (await p.locator("main").innerText()).length > 20 && !(await p.locator("main").innerText()).includes("Could not"), p.errors.join());
    await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(900);
    check(pre + "Today draws on an old database and the proposal opens", (await p.locator("main").innerText()).includes("Action needed") && (await p.locator("main .row2", { hasText: "Buy the domain" }).count()) > 0, p.errors.join());
    check(pre + "no script errors", p.errors.length === 0, p.errors.join(" | "));
    await p.context().close(); continue;
  }
  const [hv, wk, hl] = await rest("projects", "POST", [{ name: `Home - HVAC notebook ${dname}`, state: "focus" }, { name: `Work - Launch site ${dname}`, state: "open" }, { name: `Health - Sleep plan ${dname}`, state: "open" }]);
  const bn = `writer-${dname}`, [bot] = await rest("bots", "POST", [{ name: bn, platform: "chatgpt", role: "worker", lane_projects: [wk.id], token_hash: `test-${dname}` }]);
  await rest("proposals", "POST", { bot: bn, title: `Buy the domain ${dname}`, body: "12 a year", kind: "purchase" });
  const [rv] = await rest("tasks", "POST", { project_id: wk.id, title: `Draft pricing page ${dname}`, level: "project", status: "review", claimed_by: bn });
  await rest("events", "POST", { actor: bn, kind: "note", task_id: rv.id, payload: { text: `Pricing draft is in the notes ${dname}` } });
  let p = await open(device, "#tasks");
  check(pre + "Tasks lists every project, including HVAC notebook", (await p.locator(".gh").allInnerTexts()).some((t) => t.includes(`Home - HVAC notebook ${dname}`)));
  // add three tasks to HVAC
  for (const title of [`Replace filter ${dname}`, `Call installer ${dname}`, `Order parts ${dname}`]) {
    await p.fill("#qadd", title); await p.tap("[data-add]"); await settle(p);
  }
  let rows = await db("tasks", `title=like.*${dname}&level=eq.personal&project_id=is.null&status=eq.inbox&private=eq.false`);
  check(pre + "a new task needs only its text and lands in the Inbox", rows.length === 3, JSON.stringify(rows.map((r) => [r.title, r.status])));
  await shot(p, `${dname}-tasks`);
  check(pre + "the Inbox group is shown first", (await p.locator(".gh").first().innerText()).includes("Inbox"));
  // private from the add bar
  await p.tap("[data-lockq]"); await p.fill("#qadd", `Secret errand ${dname}`); await p.tap("[data-add]"); await settle(p);
  await p.tap("[data-lockq]");
  rows = await db("tasks", `title=eq.Secret errand ${dname}`); check(pre + "the lock button adds a private task with no project", rows[0]?.private === true && rows[0]?.project_id === null, JSON.stringify(rows[0]));
  // pick the project in the task sheet (info button)
  await p.locator(".tk", { hasText: `Order parts ${dname}` }).locator("[data-detail]").tap(); await p.waitForSelector(".sheet [data-f=project_id]");
  await p.selectOption(".sheet [data-f=project_id]", hv.id); await settle(p);
  rows = await db("tasks", `title=eq.Order parts ${dname}`); check(pre + "the info sheet puts a task in a project", rows[0].project_id === hv.id, JSON.stringify(rows[0]));
  await p.tap(".sheet [data-close]");
  for (const t of [`Replace filter ${dname}`, `Call installer ${dname}`]) await rest("tasks?title=eq." + encodeURIComponent(t), "PATCH", { project_id: hv.id });
  await p.reload(); await p.waitForTimeout(900);
  rows = await db("tasks", `project_id=eq.${hv.id}&order=sort_order`);
  check(pre + "add saves three tasks in order", rows.map((r) => r.title).join() === `Replace filter ${dname},Call installer ${dname},Order parts ${dname}`, JSON.stringify(rows.map((r) => r.title)));
  await p.reload(); await p.waitForTimeout(900);
  check(pre + "added tasks are still there after reload", (await p.locator(".tk").allInnerTexts()).join().includes(`Order parts ${dname}`));
  // complete
  await p.locator(".tk", { hasText: `Replace filter ${dname}` }).locator("[data-check]").tap(); await settle(p);
  rows = await db("tasks", `title=eq.Replace filter ${dname}`);
  check(pre + "complete saves", rows[0].status === "done", rows[0].status);
  await p.reload(); await p.waitForTimeout(900);
  check(pre + "done task is hidden after reload", !(await p.locator("main").innerText()).includes(`Replace filter ${dname}`));
  check(pre + "finished tasks wait behind a quiet Completed line", (await p.locator("[data-donefold]").count()) >= 1);
  await p.locator("[data-donefold]").first().tap(); await settle(p);
  check(pre + "opening Completed shows the finished task", (await p.locator("main").innerText()).includes(`Replace filter ${dname}`));
  await p.locator("[data-donefold]").first().tap(); await settle(p);
  // edit in the sheet
  await p.locator(".tk", { hasText: `Call installer ${dname}` }).locator("[data-detail]").tap(); await p.waitForSelector(".sheet [data-f=title]");
  await p.fill(".sheet [data-f=title]", `Call two installers ${dname}`); await p.locator(".sheet [data-f=title]").blur();
  await p.fill(".sheet [data-f=details]", "Ask about 2-stage units"); await p.locator(".sheet [data-f=details]").blur(); await settle(p);
  await p.fill(".sheet [data-f=due]", "2027-01-05"); await p.locator(".sheet [data-f=due]").blur(); await settle(p);
  rows = await db("tasks", `title=eq.Call two installers ${dname}`);
  check(pre + "edit title, notes and due date save", rows.length === 1 && rows[0].details === "Ask about 2-stage units" && rows[0].due === "2027-01-05", JSON.stringify(rows));
  { const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    await p.locator(".sheet [data-qd='0']").tap(); await settle(p);
    rows = await db("tasks", `title=eq.Call two installers ${dname}`);
    check(pre + "quick Today button sets the due date to the local day", rows[0].due === today, rows[0].due + " vs " + today);
    await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(1200);
    await p.locator("main [data-ttab=tasks]").tap();
    let tt = await p.locator("main").innerText();
    check(pre + "Today lists a task due today with its project, not its status", tt.includes(`Call two installers ${dname}`) && tt.includes(`Home - HVAC notebook ${dname}`) && !/\bnext\b/i.test(tt.split("Today's tasks")[1] ?? ""), tt.slice(0, 400));
    check(pre + "Today leaves out tasks with no date", !tt.includes(`Order parts ${dname}`));
    { const title = `Call two installers ${dname}`, row = p.locator("main [data-sec=tasks] [data-trow]", { hasText: title });
      check(pre + "each task on Today has a tick circle and the heading has no box", (await row.locator("[data-check]").count()) === 1 && !(await p.locator("main [data-sec=tasks] .hd").innerText()).includes("☐"));
      await p.evaluate(() => { window.__same = 1; });
      await row.locator("[data-check]").tap(); await settle(p); await p.waitForTimeout(500);
      let r = await db("tasks", `title=eq.${title}`);
      check(pre + "ticking on Today completes the task and takes its row away, without a reload", r[0].status === "done" && (await row.count()) === 0 && (await p.evaluate(() => window.__same === 1)), r[0].status);
      await p.locator("#tkundo [data-untick]").tap(); await settle(p); await settle(p);
      r = await db("tasks", `title=eq.${title}`);
      check(pre + "Undo brings the ticked task back", r[0].status !== "done" && (await row.count()) === 1, r[0].status); }
    await p.goto(BASE + "#tasks"); await p.reload(); await p.waitForTimeout(900);
    await p.locator(".tk", { hasText: `Call two installers ${dname}` }).locator("[data-detail]").tap(); await p.waitForSelector(".sheet [data-f=due]");
    await p.fill(".sheet [data-f=due]", "2027-01-05"); await p.locator(".sheet [data-f=due]").blur(); await settle(p); }
  await shot(p, `${dname}-task-sheet`);
  // private on and off
  await p.tap(".sheet [data-f=private]"); await settle(p);
  rows = await db("tasks", `title=eq.Call two installers ${dname}`); check(pre + "make private saves", rows[0].private === true);
  await p.tap(".sheet [data-f=private]"); await settle(p);
  rows = await db("tasks", `title=eq.Call two installers ${dname}`); check(pre + "undo private saves", rows[0].private === false);
  // subtask from the sheet
  await p.fill(".sheet [data-newsub]", `Get a second quote ${dname}`); await p.tap(".sheet [data-addsub]"); await settle(p);
  rows = await db("tasks", `title=eq.Get a second quote ${dname}`);
  const par = await db("tasks", `title=eq.Call two installers ${dname}`);
  check(pre + "add subtask saves under its parent", rows.length === 1 && rows[0].parent_id === par[0].id, JSON.stringify(rows));
  await p.keyboard.press("Escape"); await p.evaluate(() => document.querySelectorAll(".sheet,.dim").forEach((n) => n.remove()));
  // a link in the notes can be tapped when the sheet is opened again; javascript: text is never linked
  await p.locator(".tk", { hasText: `Call two installers ${dname}` }).locator("[data-detail]").tap(); await p.waitForSelector(".sheet [data-f=details]");
  await p.fill(".sheet [data-f=details]", "Open https://crm.example.org/contacts/3 then javascript:alert(1)"); await p.locator(".sheet [data-f=details]").blur(); await settle(p);
  await p.keyboard.press("Escape"); await p.evaluate(() => document.querySelectorAll(".sheet,.dim").forEach((n) => n.remove()));
  await p.locator(".tk", { hasText: `Call two installers ${dname}` }).locator("[data-detail]").tap(); await p.waitForSelector(".sheet [data-f=details]");
  { const hrefs = await p.locator(".sheet [data-links] a").evaluateAll((a) => a.map((x) => x.getAttribute("href")));
    check(pre + "a web link in a task's notes shows as one tappable link, javascript: text is not linked", hrefs.length === 1 && hrefs[0] === "https://crm.example.org/contacts/3", JSON.stringify(hrefs)); }
  await p.keyboard.press("Escape"); await p.evaluate(() => document.querySelectorAll(".sheet,.dim").forEach((n) => n.remove()));
  await p.reload(); await p.waitForTimeout(900);
  // indent and outdent
  await p.locator(".tk", { hasText: `Order parts ${dname}` }).locator("[data-select]").tap(); await settle(p);
  await p.tap("[data-ind=in]"); await settle(p);
  rows = await db("tasks", `title=eq.Order parts ${dname}`); check(pre + "indent makes it a subtask of the task above", rows[0].parent_id === par[0].id, JSON.stringify(rows[0]));
  await p.reload(); await p.waitForTimeout(900);
  await p.locator(".tk", { hasText: `Order parts ${dname}` }).locator("[data-select]").tap(); await settle(p);
  await p.tap("[data-ind=out]"); await settle(p);
  rows = await db("tasks", `title=eq.Order parts ${dname}`); check(pre + "outdent saves", rows[0].parent_id === null, JSON.stringify(rows[0]));
  // reorder: move up
  await p.reload(); await p.waitForTimeout(900);
  await p.locator(".tk", { hasText: `Order parts ${dname}` }).locator("[data-select]").tap(); await settle(p);
  await p.tap("[data-up]"); await settle(p);
  rows = await db("tasks", `project_id=eq.${hv.id}&parent_id=is.null&status=neq.done&order=sort_order`);
  check(pre + "move up saves the new order", rows.map((r) => r.title).join() === `Order parts ${dname},Call two installers ${dname}`, rows.map((r) => r.title).join());
  // touch drag onto another project's heading
  await p.reload(); await p.waitForTimeout(900); await shot(p, `${dname}-tasks`);
  const h = p.locator(".tk", { hasText: `Order parts ${dname}` }).locator("[data-drag]");
  await touchDrag(p, h, `.gh[data-fold="${wk.id}"]`);
  rows = await db("tasks", `title=eq.Order parts ${dname}`); check(pre + "touch drag onto a project heading moves it there", rows[0].project_id === wk.id, `${lastDrag} ${JSON.stringify(rows[0])}`);
  // drag to reorder within a group
  await p.reload(); await p.waitForTimeout(900);
  await p.fill("#qadd", `Write launch email ${dname}`); await p.tap("[data-add]"); await settle(p);
  await p.locator(".tk", { hasText: `Write launch email ${dname}` }).locator("[data-detail]").tap(); await p.waitForSelector(".sheet [data-f=project_id]");
  await p.selectOption(".sheet [data-f=project_id]", wk.id); await settle(p); await p.tap(".sheet [data-close]"); await p.waitForTimeout(500);
  const h2 = p.locator(".tk", { hasText: `Write launch email ${dname}` }).locator("[data-drag]");
  await touchDrag(p, h2, `.tk:has-text("Order parts ${dname}")`, 0.2);
  rows = await db("tasks", `project_id=eq.${wk.id}&level=eq.personal&order=sort_order`);
  check(pre + "touch drag above another row reorders", rows.map((r) => r.title).join() === `Write launch email ${dname},Order parts ${dname}`, `${rows.map((r) => r.title).join()} ${lastDrag}`);
  // swipes: right indents, left outdents a sub-task, left on a top-level task archives it, and Undo brings it back
  await p.reload(); await p.waitForTimeout(900);
  const sw = () => p.locator(".tk", { hasText: `Order parts ${dname}` });
  await touchSwipe(p, sw(), 120, () => shot(p, `${dname}-swipe-indent`));
  rows = await db("tasks", `title=eq.Order parts ${dname}`); check(pre + "swipe right indents", rows[0].parent_id !== null, JSON.stringify(rows[0]));
  await touchSwipe(p, sw(), -120);
  rows = await db("tasks", `title=eq.Order parts ${dname}`); check(pre + "swipe left on a sub-task outdents it", rows[0].parent_id === null && rows[0].status !== "dropped", JSON.stringify(rows[0]));
  await touchSwipe(p, sw(), -40);
  rows = await db("tasks", `title=eq.Order parts ${dname}`); check(pre + "a short swipe does nothing", rows[0].status !== "dropped" && rows[0].parent_id === null, JSON.stringify(rows[0]));
  const was = rows[0].status;
  await touchSwipe(p, sw(), -150, () => shot(p, `${dname}-swipe-archive`));
  await shot(p, `${dname}-swipe-undo`);
  rows = await db("tasks", `title=eq.Order parts ${dname}`); check(pre + "swipe left on a top-level task archives it", rows[0].status === "dropped", JSON.stringify(rows[0]));
  await p.tap("#tkundo [data-untick]"); await settle(p);
  rows = await db("tasks", `title=eq.Order parts ${dname}`); check(pre + "Undo brings an archived task back", rows[0].status === was && (await sw().count()) === 1, JSON.stringify(rows[0]));
  // a picture of a row being dragged
  if (SHOTS) { const cdp = await p.context().newCDPSession(p), g = sw().locator("[data-drag]"); await g.evaluate((e) => e.scrollIntoView({ block: "center" })); await p.waitForTimeout(300);
    const b = await g.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2, t = (type, py) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: py }] });
    await t("touchStart", y); for (let i = 1; i <= 8; i++) await t("touchMove", y - 70 * i / 8); await p.waitForTimeout(400); await shot(p, `${dname}-drag`);
    for (let i = 1; i <= 8; i++) await t("touchMove", y - 70 + 70 * i / 8); await t("touchEnd"); await settle(p); }
  // the bots' tasks are listed with their project: no tick circle, only the details button
  await rest("tasks", "POST", { title: `Draft the welcome page ${dname}`, level: "project", status: "doing", project_id: wk.id, owner: "writer" });
  await p.reload(); await p.waitForTimeout(900);
  { const row = p.locator(".bt", { hasText: `Draft the welcome page ${dname}` });
    check(pre + "a bot's task is listed on Tasks without a tick circle", (await row.count()) === 1 && (await row.locator(".ck").count()) === 0 && (await row.locator(".info").count()) === 1);
    await row.evaluate((e) => e.scrollIntoView({ block: "center" })); await shot(p, `${dname}-tasks-all`);
    await row.locator(".info").tap(); await p.waitForSelector(".sheet [data-f=title]");
    check(pre + "its details open, with no Mark done", (await p.locator(".sheet [data-complete]").count()) === 0);
    await p.locator(".sheet [data-close]").last().tap(); await p.waitForTimeout(400); }
  await p.locator('[data-tkview="mine"]').tap(); await p.waitForTimeout(1200); await shot(p, `${dname}-tasks-mine`);
  check(pre + "My tasks shows only what is yours to tick", (await p.locator(".bt").count()) === 0 && (await p.locator("main .tk .ck").count()) > 0);
  await p.reload(); await p.waitForTimeout(900);
  check(pre + "the chosen tab is remembered", (await p.locator('[data-tkview="mine"]').getAttribute("aria-selected")) === "true");
  await p.locator('[data-tkview="all"]').tap(); await p.waitForTimeout(1200);
  // move to… without dragging
  await p.reload(); await p.waitForTimeout(900);
  await p.locator(".tk", { hasText: `Write launch email ${dname}` }).locator("[data-select]").tap(); await settle(p);
  await p.tap("[data-moveto]"); await p.waitForSelector(".sheet [data-to]");
  await p.locator(`.sheet [data-to="${hl.id}"]`).tap(); await settle(p);
  rows = await db("tasks", `title=eq.Write launch email ${dname}`); check(pre + "Move to… saves", rows[0].project_id === hl.id, JSON.stringify(rows[0]));
  // assign to a bot (task in Work project, bot has Work in its lane)
  await p.reload(); await p.waitForTimeout(900);
  await p.locator(".tk", { hasText: `Order parts ${dname}` }).locator("[data-detail]").tap(); await p.waitForSelector(".sheet [data-who]");
  await p.tap('.sheet [data-who="bot"]'); await p.selectOption(".sheet [data-assign]", bot.id); await settle(p);
  rows = await db("tasks", `title=eq.Order parts ${dname}`); check(pre + "assign to a bot saves", rows[0].assigned_to === bn, JSON.stringify(rows[0]));
  await p.evaluate(() => document.querySelectorAll(".sheet,.dim").forEach((n) => n.remove()));

  // ---- projects: sheet, full page, direct links ----
  await p.goto(BASE + "#projects"); await p.reload(); await p.waitForTimeout(900);
  await p.locator(".pcard, .prow", { hasText: `Work - Launch site ${dname}` }).tap(); await p.waitForSelector(".sheet[data-route] .phead");
  check(pre + "project opens as a sheet", (await p.locator(".sheet[data-route] .phead").innerText()).includes(`Work - Launch site ${dname}`) && p.url().includes("#projects/" + wk.id));
  check(pre + "the project sheet is a short preview: no tab strip, one button to the full profile", (await p.locator(".sheet .ptabs").count()) === 0 && (await p.locator(".sheet [data-expand]").count()) > 0);
  await shot(p, `${dname}-project-sheet`);
  await p.tap(".sheet button.yes[data-expand]"); await p.waitForSelector("#pp .phead"); await settle(p);
  check(pre + "the full profile has every tab and opens on the overview", p.url().endsWith(`#projects/${wk.id}/full/overview`) && (await p.locator(".sheet").count()) === 0 && (await p.locator("#pp [data-tab]").count()) >= 7);
  await p.tap('#pp [data-tab="breakdown"]'); await settle(p);
  check(pre + "breakdown tab lists the project's tasks", (await p.locator("#pp .pbody").innerText()).includes(`Draft pricing page ${dname}`));
  await shot(p, `${dname}-project-page`);
  await p.tap('#pp [data-tab="board"]'); await settle(p);
  check(pre + "board shows a review column with the task", (await p.locator("#pp .kcol", { hasText: "Review" }).innerText()).includes(`Draft pricing page ${dname}`));
  // the board keeps itself current (live.js): a task a bot adds shows when the page comes back to the front, never while a sheet is open, and a failed read leaves the board alone
  const lateTitle = `Late arrival ${dname}`, lateTitle2 = `Second arrival ${dname}`;
  await rest("tasks", "POST", { project_id: wk.id, title: lateTitle, level: "project", status: "next" });
  await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await p.waitForTimeout(1200);
  check(pre + "the board shows a task added since it was drawn, without a reload", (await p.locator("#pp .kcard", { hasText: lateTitle }).count()) === 1);
  await p.locator("#pp .kcard").first().click(); await p.waitForSelector(".sheet");
  await rest("tasks", "POST", { project_id: wk.id, title: lateTitle2, level: "project", status: "next" });
  await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await p.waitForTimeout(1200);
  check(pre + "an open sheet is left alone while the board would refresh", (await p.locator(".sheet").count()) > 0 && (await p.locator("#pp .kcard", { hasText: lateTitle2 }).count()) === 0);
  await p.tap(".sheet [data-close]"); await settle(p);
  await p.context().setOffline(true);
  await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await p.waitForTimeout(800);
  check(pre + "offline, the board stays as it was (no error text replaces it)", (await p.locator("#pp .kcard").count()) > 0);
  await p.context().setOffline(false);
  await p.goBack(); await settle(p);
  check(pre + "back button leaves the page", !p.url().includes("/full/"), p.url());
  await p.goto(BASE + `#projects/${wk.id}/full/activity`); await p.reload(); await p.waitForSelector("#pp .phead");
  check(pre + "direct link to a full page tab works", (await p.locator("#pp .phead").innerText()).includes(`Work - Launch site ${dname}`));
  await p.waitForSelector("#pp .fp, #pp .rt, #pp .fseg", { timeout: 8000 }).catch(() => {});
  check(pre + "project Activity tab uses the feed posts", (await p.locator("#pp .fseg").count()) > 0 || (await p.locator("#pp").innerText()).includes("Nothing yet"));
  await p.goto(BASE + `#projects/${wk.id}`); await p.reload(); await p.waitForSelector(".sheet[data-route] .phead");
  check(pre + "direct link to the sheet works", (await p.locator(".pcard, .prow").count()) > 0);
  await p.tap(".sheet [data-close]"); await settle(p);
  check(pre + "closing the sheet returns to the list", (await p.locator(".sheet").count()) === 0 && p.url().endsWith("#projects"));
  // the three sort orders: recent activity (the default), A to Z, and the owner's own order by dragging
  const shown = () => p.locator("#main .pgrid .pcard .nm b, #main .plist .prow > b").allInnerTexts();
  const names = async (order) => (await db("projects", `select=name&order=${order}`)).map((x) => x.name);
  check(pre + "Projects start sorted by recent activity, with an icon on each", (await p.locator("#main [data-psort]").inputValue()) === "recent" && (await p.locator("#main .av.pi").count()) === (await shown()).length);
  await p.selectOption("#main [data-psort]", "az"); await settle(p);
  const az = await shown(); check(pre + "A to Z sorts by name", az.join("|") === az.slice().sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })).join("|"), az.join("|"));
  await p.selectOption("#main [data-psort]", "mine"); await settle(p);
  const orderWas = await shown(); check(pre + "My order shows a handle beside each project", (await p.locator("#main [data-grip]").count()) === orderWas.length && orderWas.length > 1);
  await touchDrag(p, p.locator("#main .pjw [data-grip]").first(), "#main .pjw:nth-child(2)", 0.8);
  const orderNow = await shown(), saved = await names("owner_order.asc.nullslast");
  check(pre + "touch drag reorders projects and saves the order", orderNow[0] === orderWas[1] && orderNow[1] === orderWas[0] && saved.slice(0, orderNow.length).join("|") === orderNow.join("|"), JSON.stringify({ orderWas, orderNow, saved }));
  await p.locator("#main .pjw [data-grip]").nth(1).press("ArrowUp"); await settle(p);
  check(pre + "the arrow keys move a project too", (await shown())[0] === orderWas[0] && (await names("owner_order.asc.nullslast"))[0] === orderWas[0]);
  await p.reload(); await p.waitForSelector("#main .pcard, #main .prow"); await settle(p);
  check(pre + "my order is still there after a reload", (await shown()).join("|") === orderWas.join("|"), (await shown()).join("|"));
  if (await p.locator("#psearch").count()) { await p.fill("#psearch", "a"); check(pre + "no handles while searching", (await p.locator("#main [data-grip]").count()) === 0); await p.fill("#psearch", ""); }
  await shot(p, `${dname}-projects-my-order`);
  await p.selectOption("#main [data-psort]", "recent"); await settle(p);
  // private project from settings and back
  await p.goto(BASE + `#projects/${hl.id}/settings`); await p.reload(); await p.waitForSelector("#pp [data-set=private]");
  await p.tap("#pp [data-set=private]"); await settle(p);
  rows = await db("projects", `id=eq.${hl.id}`); check(pre + "project private on saves", rows[0].private === true);
  await p.goto(BASE + `#projects/${hl.id}/settings`); await p.reload(); await p.waitForSelector("#pp [data-set=private]");
  await p.tap("#pp [data-set=private]"); await settle(p);
  rows = await db("projects", `id=eq.${hl.id}`); check(pre + "project private off saves", rows[0].private === false);

  // ---- bots: profile, pause, resume ----
  await p.goto(BASE + "#bots"); await p.reload(); await p.waitForTimeout(900);
  await p.locator(".pcard, .prow", { hasText: bn }).tap(); await p.waitForSelector(".sheet[data-route] .phead");
  await shot(p, `${dname}-bot-sheet`);
  await p.tap(".sheet button.yes[data-expand]"); await p.waitForSelector("#pp .phead"); await settle(p);
  check(pre + "the bot's full profile has every tab", (await p.locator("#pp [data-tab]").count()) >= 7);
  await shot(p, `${dname}-bot-page`);
  await p.tap('#pp [data-tab="settings"]'); await settle(p);
  await p.tap("#pp [data-pause]"); await settle(p);
  rows = await db("bots", `name=eq.${bn}`); check(pre + "pause saves", rows[0].paused === true);
  await p.goto(BASE + `#bots/${bot.id}/settings`); await p.reload(); await p.waitForSelector("#pp [data-pause]");
  await p.tap("#pp [data-pause]"); await settle(p);
  rows = await db("bots", `name=eq.${bn}`); check(pre + "resume saves", rows[0].paused === false);
  await p.goto(BASE + `#bots/${bot.id}/usage`); await p.reload(); await p.waitForSelector("#pp .pbody");
  check(pre + "usage tab draws", !(await p.locator("#pp .pbody").innerText()).includes("not available"), await p.locator("#pp .pbody").innerText());
  // every way into the full view shows the whole tab strip (a bot and a project)
  for (const [kind, id] of [["bots", bot.id], ["projects", wk.id]]) for (const tail of ["", "/full", "/full/overview", "/logs", "/full/knowledge", "/overview"]) {
    await p.goto(BASE + `#${kind}/${id}${tail}`); await p.reload(); await p.waitForTimeout(1200);
    const inPage = (await p.locator("#pp .ptabs button").count()) >= 7, sheet = (await p.locator(".sheet .ptabs").count()) > 0;
    check(pre + `${kind} link …${tail || "(none)"}: preview has no tab strip, full page has every tab`, tail === "" || tail === "/overview" ? !sheet : (inPage && !sheet), `${await p.locator("#pp .ptabs button").count()} tabs in page, sheet strip ${sheet}`); }
  await p.goto(BASE + `#bots/${bot.id}/full/overview`); await p.reload(); await p.waitForSelector("#pp .phead");
  check(pre + "the tab strip fades at the edge, not a dark smudge", await p.evaluate(() => { const c = getComputedStyle(document.querySelector("#pp .ptabs")); return /gradient/.test(c.maskImage || c.webkitMaskImage || "") && !/radial/.test(c.backgroundImage); }));
  await shot(p, `${dname}-bot-usage`);

  // ---- today and approvals ----
  // ---- Today's tabs, and marking the daily brief as read ----
  { const day = new Date().toISOString().slice(0, 10);
    await rest("daily_briefs?on_conflict=day", "POST", { day, bot: "chief", body: `Morning brief ${dname}` }, "resolution=merge-duplicates,return=minimal");
    await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(1200);
    const order = await p.locator("main [data-ttab]").evaluateAll((e) => e.map((x) => x.dataset.ttab).join());
    check(pre + "Today has four tabs: All, Tasks, Action needed, Waiting on others", order === "all,tasks,action,waiting", order);
    check(pre + "tab names show on a wide screen and only icons on a phone", (await p.locator("main [data-ttab=all] .lbl").isVisible()) === (dname !== "phone"));
    const secs = () => p.locator("main [data-sec]").evaluateAll((e) => e.filter((x) => !x.hidden).map((x) => x.dataset.sec).join());
    check(pre + "Today opens on All, with everything from the brief down to what waits", (await p.locator("main [data-ttab=all]").getAttribute("aria-selected")) === "true" && (await secs()) === "brief,action,tasks,waiting", await secs());
    for (const [k, want] of [["tasks", "tasks"], ["action", "action"], ["waiting", "waiting"]]) {
      await p.locator(`main [data-ttab=${k}]`).tap(); await p.waitForTimeout(150);
      check(pre + `the ${k} tab shows only its part`, (await secs()) === want, await secs()); }
    check(pre + "an unread brief puts a dot on its tab", (await p.locator("main [data-ttab=all] .n.dot").count()) === 1);
    await p.locator("main [data-ttab=all]").tap(); await p.waitForTimeout(200);
    check(pre + "All shows the whole brief", (await p.locator("main").innerText()).includes(`Morning brief ${dname}`));
    await shot(p, `${dname}-today-brief`);
    await p.locator("main [data-bread='1']").tap(); await settle(p); await settle(p);
    let b = (await db("daily_briefs", `day=eq.${day}`))[0];
    check(pre + "Mark as read saves who and when", !!b.read_at && b.read_by === "owner", JSON.stringify(b));
    const line = p.locator("main details.briefd > summary"), isOpen = () => p.locator("main details.briefd").evaluate((d) => d.open);
    const seen = () => p.locator("main").innerText();
    check(pre + "once read, the brief is one line and the dot is gone", !(await isOpen()) && /Daily brief read/.test(await seen()) && !(await seen()).includes(`Morning brief ${dname}`) && (await line.boundingBox()).height <= 48 && (await p.locator("main [data-ttab=all] .n.dot").count()) === 0);
    await line.tap(); await p.waitForTimeout(150);
    check(pre + "tapping the line opens the whole brief and who read it", (await isOpen()) && (await seen()).includes(`Morning brief ${dname}`) && /Read .* marked by you/.test(await seen()));
    await p.locator("main [data-bclose]").tap(); await p.waitForTimeout(150);
    check(pre + "Close puts it back to one line", !(await isOpen()));
    await line.tap(); await p.waitForTimeout(150); await line.tap(); await p.waitForTimeout(150);
    check(pre + "tapping the line again closes it too", !(await isOpen()));
    await line.tap(); await p.waitForTimeout(150);
    await p.locator("main [data-bread='0']").tap(); await settle(p); await settle(p);
    b = (await db("daily_briefs", `day=eq.${day}`))[0];
    check(pre + "Mark as unread puts it back", b.read_at === null && (await p.locator("main [data-bread='1']").count()) === 1, JSON.stringify(b));
    await rest(`daily_briefs?day=eq.${day}`, "PATCH", { read_at: new Date().toISOString(), read_by: "Testchief" });
    await p.reload(); await p.waitForTimeout(1200);
    check(pre + "a brief your chief of staff marked read is one line too", (await p.locator("main details.briefd:not([open])").count()) === 1 && (await p.locator("main [data-bread='1']").count()) === 0);
    await rest(`daily_briefs?day=eq.${day}`, "PATCH", { read_at: null, read_by: null }); }
  await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(1000);
  await p.locator("main [data-ttab=action]").tap();
  const today = await p.locator("main").innerText();
  check(pre + "Today shows Action needed and never a Completed group", today.includes("Action needed") && !today.includes("Completed"));
  await shot(p, `${dname}-today`);
  // ---- the way into Connections and settings, by tapping (the form to add a project bot by hand lives there) ----
  for (const v of ["bots", "tasks"]) {   // Projects no longer has this page: its connect sheet and boards moved
    await p.goto(BASE + "#" + v); await p.reload(); await p.waitForTimeout(1200);
    await p.locator(".mlink [data-sub=manage]").tap(); await p.waitForTimeout(900);
    check(pre + `${v}: Connections and settings opens from the screen and offers the way back`, (await p.locator(".subsw [data-sub=browse]").count()) === 1);
    if (v === "bots") {
      check(pre + "Advanced: add a project bot by hand is reachable by tapping", (await p.locator("summary", { hasText: "Advanced: add a project bot by hand" }).count()) === 1);
      await p.locator("summary", { hasText: "Advanced: add a project bot by hand" }).tap(); await p.waitForTimeout(300);
      check(pre + "the form opens with its connection and name fields", (await p.locator("#sb_parent").isVisible()));
    }
    await p.locator(".subsw [data-sub=browse]").tap(); await p.waitForTimeout(900);
    check(pre + `${v}: Browse brings the new screen back`, (await p.locator(".mlink [data-sub=manage]").count()) === 1);
  }
  await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(1000);
  // ---- scratch pad: a bot's own notes on its page (or a plain "not available yet" on an older database) ----
  { await rest("memory_notes", "POST", { scope: "bot", bot_id: bot.id, key: `pad-${dname}`, content: `Remember the launch date ${dname}`, updated_by: bn });
    await p.goto(BASE + `#bots/${bot.id}/full/pad`); await p.reload(); await p.waitForTimeout(1500);
    const pt = await p.locator("body").innerText();
    check(pre + "the scratch pad shows the bot's note, or says it is not available yet", pt.includes(`Pad ${dname}`) || pt.includes("not available on this database yet"), pt.slice(0, 200));
    if (pt.includes(`pad-${dname}`)) { check(pre + "a note's text stays folded until tapped", !pt.includes(`Remember the launch date ${dname}`)); await p.locator(".pad summary").first().tap(); check(pre + "tapping a note opens it", (await p.locator("body").innerText()).includes(`Remember the launch date ${dname}`)); }
    await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(800); }
  // ---- wake setup on a bot's page: the address and token go in once and never come back ----
  { const url = "https://api.anthropic.com/v1/claude_code/routines/abc123def456/fire", tok = `tok_${dname}_abcdefghij`;
    await rest(`bots?id=eq.${bot.id}`, "PATCH", { platform: "claude" });   // wake is offered for Claude projects only
    await p.goto(BASE + `#bots/${bot.id}/full/connections`); await p.reload(); await p.waitForTimeout(1500);
    const hasWake = (await p.locator("[data-wurl]").count()) > 0;
    if (hasWake) {
      check(pre + "the wake steps offer one chat message to paste, with the routines address", (await p.locator("[data-wcopy]").first().innerText()).includes("chat message") && (await p.locator("body").innerText()).includes("claude.ai/code/routines"));
      check(pre + "Save stays off until the address and token are typed", await p.locator("[data-wsave]").first().isDisabled());
      await p.fill("[data-wurl]", "https://example.com/nope"); await p.fill("[data-wtok]", "short"); await p.tap("[data-wsave]"); await p.waitForTimeout(700);
      check(pre + "a wrong address is refused in plain words", (await p.locator("[data-wmsg]").innerText()).includes("Fire URL"), await p.locator("[data-wmsg]").innerText());
      await p.fill("[data-wurl]", url); await p.fill("[data-wtok]", tok); await p.tap("[data-wsave]"); await p.waitForTimeout(1200);
      const wt = await p.locator("body").innerText();
      check(pre + "after saving, starting shows as set up with the starts in the last 24 hours and no number to type", wt.includes("Wake is set up") && /\d+ starts? in the last 24 hours/.test(wt) && (await p.locator("[data-wcap]").count()) === 0, wt.slice(-300));
      check(pre + "the address and token are never shown again", !wt.includes("abc123def456") && !wt.includes(tok) && (await p.locator("input[data-wurl], input[data-wtok]").evaluateAll((e) => e.filter((x) => x.value).length)) === 0);
      await p.tap("[data-wremove]"); await p.tap("[data-wremove]"); await p.waitForTimeout(1000);
      check(pre + "Remove (two taps) takes it back to the form", (await p.locator("[data-wurl]").count()) > 0);
    } else check(pre + "Wake setup is hidden on a database without it", true);
    // the same setup on the project's own Overview, one row per bot
    await p.goto(BASE + `#projects/${wk.id}/full/overview`); await p.reload(); await p.waitForTimeout(1800);
    if ((await p.locator("[data-wake]").count()) > 0) {
      check(pre + "the project's Overview has a Wake row for its Claude bot with a Set up wake button", (await p.locator(".wrow", { hasText: bn }).count()) === 1 && (await p.locator(".wrow", { hasText: bn }).locator("button").innerText()) === "Set up wake");
      await p.locator(".wrow", { hasText: bn }).locator("button").tap(); await p.waitForTimeout(900);
      check(pre + "tapping it opens the form (with the chat message) inside the project", (await p.locator("[data-wbox] [data-wurl]").count()) === 1 && (await p.locator("[data-wbox] [data-wcopy]").count()) === 1);
      await p.fill("[data-wbox] [data-wurl]", url); await p.fill("[data-wbox] [data-wtok]", tok); await p.tap("[data-wbox] [data-wsave]"); await p.waitForTimeout(1300);
      const pt = await p.locator("body").innerText();
      check(pre + "saved from the project page: Wake is set up, the old pace line is not repeated, nothing secret shown", pt.includes("Wake is set up") && !pt.includes("How often is set on its project") && !pt.includes(tok) && !pt.includes("abc123def456"), pt.slice(0, 300));
      check(pre + "the row button now says Wake settings", (await p.locator(".wrow", { hasText: bn }).locator("button").innerText()) === "Wake settings");
      await p.locator("[data-wtoggle]").first().tap(); await p.waitForTimeout(900);
      check(pre + "Pause from the project page pauses it", (await db("bot_wake", `bot_id=eq.${bot.id}&select=enabled`))[0]?.enabled === false);
      await p.locator("[data-wremove]").first().tap(); await p.locator("[data-wremove]").first().tap(); await p.waitForTimeout(1000);
      check(pre + "Remove (two taps) from the project page clears it", (await db("bot_wake", `bot_id=eq.${bot.id}&select=bot_id`)).length === 0);
      await rest(`bots?id=eq.${bot.id}`, "PATCH", { platform: "chatgpt" });
      await p.reload(); await p.waitForTimeout(1500);
      check(pre + "a bot that is not a Claude project gets no wake button", (await p.locator(".wrow", { hasText: bn }).locator("button").count()) === 0 && (await p.locator(".wrow", { hasText: bn }).innerText()).includes("Not woken"));
    } else check(pre + "Wake on the project page is hidden on a database without it", true);
    // Close sprint now lives on the project's Overview
    { const [sp] = await rest("sprints", "POST", { project_id: wk.id, goal: `Ship pricing ${dname}`, state: "active", proposed_by: bn, starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 6048e5).toISOString() }).catch(() => []);
      if (sp) { await p.reload(); await p.waitForTimeout(1500);
        check(pre + "the project's Overview shows the sprint goal and Close sprint", (await p.locator("body").innerText()).includes(`Ship pricing ${dname}`) && (await p.locator("[data-closesprint]").count()) === 1);
        p.removeAllListeners("dialog"); p.once("dialog", (d) => d.accept("Good week")); await p.locator("[data-closesprint]").tap(); await p.waitForTimeout(1200);
        p.on("dialog", async (d) => { p.errors.push("dialog: " + d.message()); await d.dismiss(); });   // the screen-wide guard again
        check(pre + "Close sprint closes it and saves the retro", (await db("sprints", `id=eq.${sp.id}&select=state,retro`))[0]?.state === "closed"); } }
    await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(1000); }
  // ---- requests from bots ("Bots need you") ----
  { const ob = `other-${dname}`;
    const [r1, r2] = await rest("tasks", "POST", [
      { title: `Needs you: Plan names ${dname}`, details: `Which plan names should the page use? ${dname}`, kind: "needs_human", level: "personal", status: "inbox", owner: "robert", needs_human: true, asked_by: bn, source_task: rv.id, project_id: wk.id },
      { title: `Needs you: Footer ${dname}`, details: `Is the footer address right? ${dname}`, kind: "needs_human", level: "personal", status: "inbox", owner: "robert", needs_human: true, asked_by: bn, source_task: null, project_id: wk.id },
      { title: `Needs you: Colors ${dname}`, details: `May the page use the new colors? ${dname}`, kind: "needs_human", level: "personal", status: "inbox", owner: "robert", needs_human: true, asked_by: ob, source_task: null, project_id: null }]);
    await p.reload(); await p.waitForTimeout(1200);
    const nums = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll("main .hd")].map((h) => [h.children[1].textContent.trim(), Number(h.querySelector(".n")?.textContent) || 0])));
    check(pre + "Action needed counts every request, and no header says bots", (nums["Action needed"] ?? 0) >= 3 && !("Bots need you" in nums), JSON.stringify(nums));
    const nf = await p.locator("[data-qfold]").count(), nv = await p.locator("main .rt[data-info^=q]").evaluateAll((e) => e.filter((x) => !x.closest("[hidden]")).length);
    check(pre + "a bot with two requests folds, a single request is a plain row", nf === 1 && nv === 1, `folds ${nf}, plain rows ${nv}: ` + (await p.locator("main [data-info^=q]").evaluateAll((e) => e.map((x) => x.outerHTML.slice(0, 120) + " hidden=" + !!x.closest("[hidden]"))).then((a) => a.join(" || "))));
    if (await p.locator("#menuB").isVisible()) { await p.tap("#menuB"); await p.waitForTimeout(300); }   // on a wide screen the menu is always open
    check(pre + "the menu has a dot (no number) on Approvals while something waits for Robert", (await p.locator('#nav .nav[data-v="approvals"] .adot').count()) === 1 && !/\d/.test(await p.locator("#nav").innerText()), (await p.locator("#nav").innerText()).replace(/\n/g, "|"));
    await p.tap("#nav [data-v=approvals]"); await p.waitForTimeout(1000);
    { const at = await p.locator("main").innerText();
      check(pre + "Approvals shows the same Action needed group as Today, with the bots' questions in it, so the dot is never lit for nothing", /action needed/i.test(at) && /question/i.test(at) && at.includes(`Colors ${dname}`) && /in review/i.test(at) && !/bots need you|decide\b/i.test(at.split("Decided")[0]), at.slice(0, 200)); }
    if (await p.locator("#menuB").isVisible()) { await p.tap("#menuB"); await p.waitForTimeout(300); }
    await p.tap("#nav [data-v=today]"); await p.waitForTimeout(500);
    check(pre + "bot requests do not also appear in today's tasks", !(await p.locator("main [data-sec=tasks]").textContent()).includes(`Colors ${dname}`));
    await p.locator("[data-qfold]").tap(); await p.waitForTimeout(300);
    await p.locator("main .row2", { hasText: `Plan names ${dname}` }).locator(".rt").tap(); await p.waitForSelector(".sheet #sh_a");
    { const sh = await p.locator(".sheet").innerText(), q = `Which plan names should the page use? ${dname}`;
      check(pre + "a request's title is the stored title without the prefix, and the question is not repeated", sh.includes(`Plan names ${dname}`) && !sh.includes("Needs you:") && sh.split(q).length === 2, sh.slice(0, 300)); }
    check(pre + "a request shows what it holds up", (await p.locator(".sheet").innerText()).includes(`Draft pricing page ${dname}`));
    check(pre + "Send answer stays off while the box is empty", await p.locator(".sheet [data-needs]").isDisabled());
    await p.fill(".sheet #sh_a", "Use Basic and Pro"); await p.waitForTimeout(200);
    check(pre + "Send answer turns on once something is typed", !(await p.locator(".sheet [data-needs]").isDisabled()));
    await p.tap(".sheet [data-needs]"); await settle(p);
    rows = await db("tasks", `id=eq.${r1.id}`); check(pre + "sending an answer completes the request", rows[0].status === "done", rows[0].status);
    const an = await db("events", `task_id=eq.${rv.id}&kind=eq.note`); check(pre + "the answer is left as a note where the bot sees it", JSON.stringify(an).includes("Use Basic and Pro"), JSON.stringify(an).slice(0, 200));
    await p.locator("main .row2", { hasText: `Colors ${dname}` }).locator(".rt").tap(); await p.waitForSelector(".sheet [data-act=t-done0]");
    await p.tap(".sheet [data-act=t-done0]"); await settle(p);
    rows = await db("tasks", `title=eq.Needs%20you:%20Colors%20${dname}`); check(pre + "Done, nothing to add completes a request without an answer", rows[0].status === "done", rows[0].status);
    await rest(`tasks?needs_human=eq.true&kind=eq.needs_human&title=like.*${dname}`, "PATCH", { status: "dropped" }, "return=minimal"); }   // leave nothing of these behind for the next screen size
  // ---- what the chief passed on and the owner has answered: history on Approvals ("You answered"), never on Today ----
  { const now = new Date().toISOString(), base = { kind: "needs_human", level: "personal", owner: "robert", needs_human: true, asked_by: bn, chief_state: "passed", chief_note: "Passed on: a plain check from the chief.", chief_at: now };
    await rest("tasks", "POST", { ...base, title: `Needs you: Security check ${dname}`, details: `Security check question ${dname}`, status: "done", completed_at: now });
    await rest("tasks", "POST", { ...base, title: `Needs you: Still open ${dname}`, details: `Still open question ${dname}`, status: "inbox" });
    await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(1200);
    const tx = await p.locator("main").textContent();
    check(pre + "Today has no chief-answered history box", !/answered this week|your chief of staff answered/i.test(tx) && !tx.includes(`Security check question ${dname}`), tx.slice(0, 200));
    await p.goto(BASE + "#approvals"); await p.reload(); await p.waitForTimeout(1200);
    const ax = await p.locator("main").innerText();
    check(pre + "Approvals lists a question the owner answered as You answered, and not one still waiting", /you answered/i.test(ax) && ax.includes(`Security check question ${dname}`) && !/passed on to you/i.test(ax), ax.slice(-300));
    await rest(`tasks?title=like.*${dname}&chief_state=eq.passed`, "PATCH", { status: "dropped" }, "return=minimal"); }
  await p.locator("main .row2", { hasText: `Buy the domain ${dname}` }).locator(".rt").tap(); await p.waitForSelector(".sheet [data-act=p-yes]");
  await p.fill(".sheet #sh_n", "Fine, buy it once");
  // deciding must not blank or reload the screen: the row leaves, the rest stays where it was
  await p.evaluate(() => { window.__sameDoc = true; window.__blanked = 0; new MutationObserver(() => { const m = document.querySelector("main"); if (m && m.style.visibility !== "hidden" && m.querySelector("[data-loading]")) window.__blanked++; }).observe(document.body, { childList: true, subtree: true }); scrollTo(0, 120); });
  const before = await p.evaluate(() => scrollY);
  await p.tap(".sheet [data-act=p-yes]"); await settle(p); await settle(p);
  // (the page gets shorter as the row leaves, so the place is the old one or, if that no longer exists, the new end of the page)
  const after = await p.evaluate(() => ({ same: window.__sameDoc === true, blanked: window.__blanked, y: scrollY, max: Math.max(0, document.documentElement.scrollHeight - innerHeight), mains: document.querySelectorAll("main").length, text: document.querySelector("main").innerText }));
  const waiting = after.text.split(/\bdecided\b/i)[0];
  check(pre + "approving keeps the screen: no reload, no Loading, one page, same place", after.same && after.blanked === 0 && after.mains === 1 && Math.abs(after.y - Math.min(before, after.max)) < 2 && !waiting.includes(`Buy the domain ${dname}`), JSON.stringify({ ...after, text: undefined, before }));
  rows = await db("proposals", `title=eq.Buy%20the%20domain%20${dname}`); check(pre + "approve a proposal from Today saves", rows[0].status === "approved", rows[0].status);
  check(pre + "the note on a proposal is kept", rows[0].decision_note === "Fine, buy it once", String(rows[0].decision_note));
  await p.locator("main .row2", { hasText: `Draft pricing page ${dname}` }).locator(".rt").tap(); await p.waitForSelector(".sheet [data-act=r-no]");
  check(pre + "the review sheet on Today shows the bot's note", (await p.locator(".sheet").innerText()).includes(`Pricing draft is in the notes ${dname}`));
  await p.fill(".sheet #sh_c", "Add the annual plan"); await p.tap(".sheet [data-act=r-no]"); await settle(p);
  rows = await db("tasks", `id=eq.${rv.id}`); check(pre + "send back from Today saves", rows[0].status !== "review", rows[0].status);
  const notes = await db("events", `task_id=eq.${rv.id}&kind=eq.note`);
  check(pre + "send back keeps the comment as a note", JSON.stringify(notes).includes("annual plan"), JSON.stringify(notes).slice(0, 200));
  await rest("tasks?id=eq." + rv.id, "PATCH", { status: "review" });
  await p.goto(BASE + "#approvals"); await p.reload(); await p.waitForTimeout(1000);
  await p.locator(".row2", { hasText: `Draft pricing page ${dname}` }).locator(".rt").tap(); await p.waitForSelector(".sheet [data-act=r-yes]");
  await p.tap(".sheet [data-act=r-yes]"); await settle(p);
  rows = await db("tasks", `id=eq.${rv.id}`); check(pre + "approve finished work on Approvals saves", rows[0].status === "done", rows[0].status);
  // ---- rule changes: a bot's proposed change to a rule shows in Today, Approvals and Rules, labeled, with what changes ----
  if (!OLD_DB) {
    const wk0 = (await db("rule_history", "key=eq.role:worker&order=version.desc&limit=1"))[0];
    const base = wk0?.body ?? "", ver = wk0?.version ?? 0;
    const prop = { key: "role:worker", body: base + `\nWhen a task is urgent, say so in its notes (${dname}).`, reason: "Urgent work sat unclaimed over a weekend", bot: `writer-${dname}`, base_version: ver };
    const [rp0] = await rest("rule_proposals", "POST", prop);
    const sel = `.row2.rc`;
    await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(1200);
    check(pre + "a pending rule change shows on Today under Action needed, labeled Rule change", (await p.locator(sel, { hasText: "Rule change: Workers" }).count()) === 1);
    check(pre + "the menu has a dot on Rules, Today and Approvals for it", (await p.locator('#nav .nav[data-v="rules"] .adot, #nav .nav[data-v="today"] .adot, #nav .nav[data-v="approvals"] .adot').count()) >= 3);
    await shot(p, `${dname}-rulechange-today`);
    await p.goto(BASE + "#approvals"); await p.reload(); await p.waitForTimeout(1200);
    check(pre + "Approvals lists the rule change too", (await p.locator(sel, { hasText: "Rule change: Workers" }).count()) === 1);
    await p.locator(sel).locator(".rt").first().tap(); await p.waitForSelector(".sheet [data-act=rc-yes]");
    const sheetTxt = await p.locator(".sheet").innerText();
    check(pre + "opening it shows the reason and what is added", sheetTxt.includes("Urgent work sat unclaimed") && (await p.locator(".sheet .df.add").count()) === 1 && (await p.locator(".sheet .df.del").count()) === 0);
    await shot(p, `${dname}-rulechange-sheet`);
    await p.fill("#sh_rb", prop.body + "\nEdited by the owner."); await p.tap(".sheet [data-act=rc-yes]"); await settle(p);
    const nv = (await db("rule_history", "key=eq.role:worker&order=version.desc&limit=1"))[0];
    check(pre + "approving from Approvals saves the edited text as a new version", nv.version === ver + 1 && nv.body.endsWith("Edited by the owner."), JSON.stringify(nv).slice(0, 200));
    check(pre + "one decision clears it from Approvals", (await p.locator(sel).count()) === 0);
    await p.goto(BASE + "#rules"); await p.reload(); await p.waitForTimeout(1200);
    check(pre + "and from the Rules page", !(await p.locator("main").innerText()).toLowerCase().includes("waiting for your approval"));
    check(pre + "and the menu dot on Rules is gone", (await p.locator('#nav .nav[data-v="rules"] .adot').count()) === 0);
    // a second one: rejected from Today, with the rule changed underneath it (warning shown), and shown on Rules as waiting
    await rest("rule_proposals", "POST", { ...prop, body: "Only claim urgent work.", base_version: ver });
    await p.reload(); await p.waitForTimeout(1200);
    const rt = (await p.locator("main").innerText()).toLowerCase();
    check(pre + "on Rules a pending change says it is waiting for your approval and is marked Rule change", rt.includes("waiting for your approval") && rt.includes("rule change: workers") && rt.includes("the rule has changed since"));
    await shot(p, `${dname}-rulechange-rules`);
    await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(1200);
    await p.locator(sel).locator(".rt").first().tap(); await p.waitForSelector(".sheet [data-act=rc-no]");
    check(pre + "an out-of-date proposal carries a warning in the sheet", (await p.locator(".sheet .warnbox").count()) === 1);
    await p.fill("#sh_why", "Workers must also take routine work."); await p.tap(".sheet [data-act=rc-no]"); await settle(p);
    const left = await rest("rule_proposals?status=eq.pending&key=eq.role:worker", "GET");
    check(pre + "rejecting from Today clears it everywhere", left.length === 0 && (await p.locator(sel).count()) === 0, JSON.stringify(left).slice(0, 120));
    // why it changed is kept: a turned-down idea proposed again says so, and History shows why a version was replaced
    const idea = `Workers only ever claim the urgent work (${dname}).`, cur = (await db("rule_history", "key=eq.role:worker&order=version.desc&limit=1"))[0];
    await rest("rule_proposals", "POST", { ...prop, body: idea, base_version: cur.version, status: "rejected", decided_at: new Date().toISOString(), decision_note: "Routine work would pile up." });
    await rest("rule_proposals", "POST", { ...prop, body: cur.body + "\n" + idea, base_version: cur.version });
    await p.goto(BASE + "#rules"); await p.reload(); await p.waitForTimeout(1200);
    const card = p.locator("[data-rp]").first();
    check(pre + "a turned-down idea proposed again shows the owner's reason", (await card.locator(".rpast").innerText()).includes("Routine work would pile up."));
    await shot(p, `${dname}-rulewhy-card`);
    await card.locator("[data-rpn]").fill("Still no, for the same reason."); await card.locator("[data-rd=reject]").tap(); await settle(p);
    const said = await rest("rule_proposals?status=eq.rejected&decision_note=eq.Still no, for the same reason.&select=id", "GET");
    check(pre + "rejecting on Rules keeps the reason", said.length >= 1);
    const workers = p.locator("details.t", { has: p.locator('[data-rhist="role:worker"]') });
    await workers.locator("summary").first().tap(); await workers.locator('[data-rhist="role:worker"]').tap(); await p.waitForTimeout(900);
    const older = workers.locator("[data-hist] details").nth(1);
    await older.locator("summary").tap();
    const ht = await workers.locator("[data-hist]").innerText();
    check(pre + "History says why a version was replaced and lists what was turned down", ht.includes("Replaced because:") && /turned down/i.test(ht) && ht.includes("Still no, for the same reason."), ht.slice(0, 300));
    await older.locator("[data-rrn]").fill("Back to the simpler wording for now.");
    await shot(p, `${dname}-rulewhy-history`);
    await older.locator("[data-rrest]").tap(); await settle(p);
    const back = (await db("rule_history", "key=eq.role:worker&order=version.desc&limit=1"))[0];
    check(pre + "going back keeps the reason", back.note.includes("Back to the simpler wording for now."), back.note);
  }
  await rest("tasks?id=eq." + rv.id, "PATCH", { status: "review" }).catch(() => {});
  await p.goto(BASE + "#tasks"); await p.reload(); await p.waitForTimeout(900);
  await rest("tasks", "POST", Array.from({ length: 12 }, (_, i) => ({ title: `Inbox filler ${i} ${dname}`, level: "personal", status: "inbox", private: false, owner: "robert" })));
  await p.reload(); await p.waitForTimeout(900);
  const n0 = await p.locator(".grp[data-gkey=inbox] .tk").count();
  check(pre + "the Inbox shows 10 and offers the rest", n0 === 10 && (await p.locator("[data-inboxmore]").count()) === 1, String(n0));
  await p.tap("[data-inboxmore]"); await settle(p);
  check(pre + "Show more reveals the whole Inbox", (await p.locator(".grp[data-gkey=inbox] .tk").count()) > 10);
  // a project asking to join: one tap creates the project and its bot
  const jn = `Join me ${dname}`;
  const [jr] = await rest("join_requests", "POST", { connection_id: bot.id, project_name: jn, norm_name: jn.toLowerCase(), bot_name: `join-me-${dname}`, purpose: "test", brief: "A brief" });
  const rtitle = `Free HVAC sources ${dname}`, longUrl = "https://www.epa.gov/section608/managing-refrigerant-stationary-refrigeration-and-air-conditioning-equipment/and-a-very-long-tail-" + dname;
  const [rec] = await rest("entries", "POST", { project_id: wk.id, kind: "reference_list", title: rtitle, trust: "unreviewed", bot: bn, data: { gap: "No free airflow guide yet", sources: [{ url: longUrl, name: "EPA Section 608", use: "Refrigerant rules" }, { url: "https://example.org/tips/", name: "Tips", note: "Terms unclear" }] } });
  for (const k of [1, 2]) await rest("join_requests", "POST", { connection_id: bot.id, project_name: `Personal - Extra request ${k} ${dname}`, norm_name: `extra ${k} ${dname}`.toLowerCase(), bot_name: `extra-${k}-${dname}`, purpose: "Keep certifications and experience hours on track and land the next job. ".repeat(2), brief: "PURPOSE\n" + "A long line of brief text that goes on. ".repeat(20) });
  await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(1200);
  await shot(p, `${dname}-today-decide`);
  const tt = await p.locator("main").innerText();
  await rest("bots", "POST", { name: `chief-${dname}`, platform: "grok", role: "chief_of_staff", token_hash: `c-${dname}`, paused: dname === "ipad" }).catch(() => {});
  await p.reload(); await p.waitForTimeout(1200);
  { const tx = await p.locator("main").innerText(), b = tx.match(/(\d+) things? waits? for you/), heads = await p.locator("main [data-sec=action]").innerText(), sec = (k) => Number((heads.match(new RegExp(k + "\\s+(\\d+)")) ?? [])[1] ?? 0);   // the headings, not the tab counts
    check(pre + "the banner and the sections show the same numbers", !!b && Number(b[1]) === sec("Action needed") + sec("Urgent"), `${b?.[1]} vs ${sec("Action needed")}+${sec("Urgent")}`); }
  {   // finished work: the owner's own goes under Action needed; what the chief will check is "In review", on Approvals only
    const mine = `Owner checks this ${dname}`, theirs = `Chief checks this ${dname}`, chiefName = "chief-phone";   // only one chief is ever active
    await rest(`bots?name=eq.${chiefName}`, "PATCH", { last_seen: new Date().toISOString() });
    const made = await rest("tasks", "POST", [{ project_id: wk.id, title: mine, level: "project", status: "review", claimed_by: chiefName }, { project_id: wk.id, title: theirs, level: "project", status: "review", claimed_by: bn }]);
    await p.reload(); await p.waitForTimeout(1200);
    const today = await p.locator("main").textContent(), action = await p.locator("main [data-sec=action]").textContent();
    check(pre + "a review that is yours sits under Action needed with why, and Today has no In review", action.includes(mine) && action.includes("only you can approve it") && !today.includes(theirs) && !/in review/i.test(today));
    await p.goto(BASE + "#approvals"); await p.reload(); await p.waitForTimeout(1200);
    const box = await p.locator("main .checking").textContent().catch(() => ""), all = await p.locator("main").textContent();
    check(pre + "In review on Approvals holds only what the chief has not checked, and nothing is listed twice", box.includes(theirs) && !box.includes(mine) && all.split(theirs).length === 2 && all.split(mine).length === 2, box.slice(0, 200));
    for (const t of made) await rest(`tasks?id=eq.${t.id}`, "PATCH", { status: "done" });
    await rest(`bots?name=eq.${chiefName}`, "PATCH", { last_seen: null });
    await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(1200);
  }
  check(pre + "Today's Action needed lists a project asking to join but not records", tt.includes(jn) && !tt.includes(rtitle), tt.slice(0, 300));
  check(pre + "the menu marks what waits on you with a dot", (await p.locator(".nav[data-v=approvals] .adot").count()) > 0);
  await p.goto(BASE + "#approvals"); await p.reload(); await p.waitForTimeout(1200); await shot(p, `${dname}-approvals`);
  await p.goto(BASE + "#knowledge"); await p.reload(); await p.waitForTimeout(1200); await shot(p, `${dname}-knowledge`);
  await p.locator("#kf summary").tap(); await shot(p, `${dname}-knowledge-filters`); await p.locator("#kf summary").tap();
  await p.locator("main .row2", { hasText: rtitle }).locator(".rt").tap(); await p.waitForSelector(".sheet [data-act=e-yes]");
  const stxt = await p.locator(".sheet").innerText();
  check(pre + "a record reads as plain lists, not raw JSON", stxt.includes("Sources") && stxt.includes("EPA Section 608") && !stxt.includes('{"url"') && !stxt.includes("reference_list") && stxt.includes("Not yet checked"), stxt.slice(0, 200));
  check(pre + "no sideways overflow with a long link", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await shot(p, `${dname}-record-sheet`);
  await p.tap(".sheet [data-act=e-yes]"); await settle(p);
  rows = await db("entries", `id=eq.${rec.id}`); check(pre + "vouching for a record from its sheet saves", rows[0].trust === "approved", rows[0].trust);
  await p.goto(BASE + "#approvals"); await p.reload(); await p.waitForTimeout(1200);
  check(pre + "Approvals no longer lists records to confirm", !(await p.locator("main").innerText()).includes("Records to confirm"));
  check(pre + "join requests start as short rows", (await p.locator("main .row2", { hasText: jn }).count()) === 1 && !(await p.locator("main").innerText()).includes("Project brief"));
  await p.locator("main .row2", { hasText: jn }).locator(".rt").tap(); await p.waitForSelector(".sheet [data-act=j-yes]");
  check(pre + "the brief opens in the sheet and stays editable", (await p.locator(".sheet [data-jbr]").inputValue()) === "A brief");
  await shot(p, `${dname}-join-sheet`);
  await p.tap(".sheet [data-act=j-yes]"); await settle(p);
  rows = await db("join_requests", `id=eq.${jr.id}`); const made = await db("projects", `name=eq.${jn}`);
  check(pre + "approving a join request saves, creates the project and its bot", rows[0].status === "approved" && made.length === 1 && (await db("bots", `name=eq.join-me-${dname}`)).length === 1, JSON.stringify(rows[0]));
  check(pre + "no script errors or alerts", p.errors.length === 0, p.errors.join(" | "));
  await p.context().close();
}

{ const ctx = await browser.newContext(), page = await ctx.newPage(), errs = []; page.on("pageerror", (e) => errs.push(e.message));   // the public demo draws from sample data, not the database: a broken demo must not merge
  await page.goto(BASE.replace("/app/index.html", "/demo/index.html#today")); await page.waitForTimeout(1500);
  const dt = await page.locator("main").innerText();
  check("the public demo draws Today from its sample data", dt.includes("Action needed") && !dt.startsWith("Loading") && errs.length === 0, errs.join() + dt.slice(0, 80));
  await page.goto(BASE.replace("/app/index.html", "/demo/index.html#tasks")); await page.waitForTimeout(1200);
  check("the public demo draws Tasks", (await page.locator(".tk").count()) > 0 && errs.length === 0, errs.join()); await ctx.close(); }
{ const ctx = await browser.newContext(), page = await ctx.newPage(), errs = []; page.on("pageerror", (e) => errs.push(e.message));   // the public demo draws from sample data, not the database
  await page.goto(BASE.replace("/app/index.html", "/demo/index.html#today")); await page.waitForTimeout(1500);
  const dt = await page.locator("main").innerText();
  check("the public demo draws Today from its sample data", dt.includes("Action needed") && !dt.startsWith("Loading") && errs.length === 0, errs.join() + dt.slice(0, 80));
  await page.goto(BASE.replace("/app/index.html", "/demo/index.html#bots/b-quill/pad")); await page.waitForTimeout(1500);
  const pt = await page.locator("body").innerText();
  check("a bot's scratch pad lists its notes folded, title first", pt.includes("Style notes") && !pt.includes("short sentences") && errs.length === 0, errs.join() + pt.slice(0, 120));
  await page.locator(".pad summary").first().click(); await page.waitForTimeout(200);
  check("tapping a note opens it", (await page.locator("body").innerText()).includes("short sentences"));
  await ctx.close(); }
// ---- signed out: only the logo, then the sign-in form; no menu or header at any moment; nothing asked of the database ----
{ const ctx = await browser.newContext(), page = await ctx.newPage(), hosts = new Set(), seen = []; let sideShown = false;
  await ctx.route((u) => u.hostname.endsWith("supabase.co"), (r) => { hosts.add(new URL(r.request().url()).hostname); r.abort(); });
  await page.exposeFunction("__frame", (v) => { if (v) sideShown = true; });
  await page.addInitScript(() => { const t = setInterval(() => { const s = document.querySelector(".side"), h = document.querySelector(".top"); const vis = (e) => e && e.offsetParent !== null && getComputedStyle(e).display !== "none"; if (vis(s) || vis(h)) window.__frame(true); }, 5); setTimeout(() => clearInterval(t), 4000); });
  await page.goto(BASE); await page.waitForSelector("#signin"); await page.waitForTimeout(1200);
  const body = await page.locator("body").innerText();
  check("signed out: no menu or header is ever shown, only the logo and then the sign-in form", !sideShown, "side or header was visible");
  check("signed out: the sign-in page has no Supabase or setup note", !/supabase|SETUP\.md|No account yet/i.test(body), body.slice(0, 200));
  check("signed out: nothing is asked of the database before sign-in", hosts.size === 0, [...hosts].join());
  await ctx.close(); }
// ---- the one address file: both consent pages must reach the project they are named for ----
for (const [file, host, name] of [["consent.html", "tjyhrwoqlwvnmgggckqd.supabase.co", "demo"], ["consent-personal.html", "grwryedteipeouqeiqho.supabase.co", "personal"]]) {
  const ctx = await browser.newContext(), page = await ctx.newPage(), hosts = new Set(), errs = [];
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${host.split(".")[0]}-auth-token`, JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 1, expires_at: 1, user: { id: "u" } })]);   // an expired sign-in only the right project's client will find, so it asks that project to refresh it
  await ctx.route((u) => u.hostname.endsWith("supabase.co"), (r) => { hosts.add(new URL(r.request().url()).hostname); r.abort(); });
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(BASE.replace("/app/index.html", `/oauth/${file}?authorization_id=test`)); await page.waitForTimeout(1500);
  check(`${name} consent page reads web/projects.js and reaches its own project`, hosts.has(host) && hosts.size === 1 && errs.length === 0, [...hosts].join() + errs.join());
  await ctx.close();
}
{ const ctx = await browser.newContext(), page = await ctx.newPage(), hosts = new Set();
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ["sb-tjyhrwoqlwvnmgggckqd-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 1, expires_at: 1, user: { id: "u" } })]);
  await ctx.route((u) => u.hostname.endsWith("supabase.co"), (r) => { hosts.add(new URL(r.request().url()).hostname); r.abort(); });
  await page.goto(BASE + "?project=demo"); await page.waitForTimeout(1500);
  check("the app with ?project=demo still reaches the demo project", hosts.has("tjyhrwoqlwvnmgggckqd.supabase.co") && !hosts.has("grwryedteipeouqeiqho.supabase.co"), [...hosts].join()); await ctx.close(); }
{ const ctx = await browser.newContext(), page = await ctx.newPage(); await ctx.route("**/projects.js", (r) => r.abort());
  await page.goto(BASE.replace("/app/index.html", "/oauth/consent.html?authorization_id=test")); await page.waitForTimeout(800);
  check("a consent page without projects.js says it is not set up", (await page.locator("#app").innerText()).includes("not set up"), await page.locator("#app").innerText());
  await page.goto(BASE); await page.waitForTimeout(800);
  check("the app without projects.js says it is not set up", (await page.locator("main").innerText()).includes("not set up"), await page.locator("main").innerText()); await ctx.close(); }
{ const ctx = await browser.newContext(), page = await ctx.newPage(), errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(BASE.replace("/app/index.html", "/oauth/consent.html?authorization_id=test&project=constructor")); await page.waitForTimeout(800);
  check("a made-up ?project= falls back to the default instead of failing", errs.length === 0, errs.join()); await ctx.close(); }
{ const ctx = await browser.newContext(devices["iPhone 13"]), page = await ctx.newPage(), errs = []; page.on("pageerror", (e) => errs.push(e.message));   // Settings: starting, usage and Advanced (sample numbers in the demo)
  await page.goto(BASE.replace("/app/index.html", "/demo/index.html#settings")); await page.waitForTimeout(1500);
  let st = (await page.locator("main").innerText()).toLowerCase();
  check("Settings says how often is one setting on each project, with the totals, and no per-project list", st.includes("starting your bots") && st.includes("one setting on each project") && (await page.locator("[data-proj]").count()) === 0 && /\d+ in focus, \d+ in light, \d+ paused/.test(st), st.slice(0, 300));
  check("Settings no longer carries the last-24-hours box (the Bots page has it) and shows the two waits", !st.includes("what your bots did in the last 24 hours") && st.includes("wait before starting") && st.includes("wait between starts") && (await page.locator("[data-wsel=before]").count()) === 1, st.slice(0, 300));
  check("the limits are tucked under Advanced, folded", !st.includes("31 of 40") && (await page.locator("details#adv").count()) === 1 && !(await page.locator("details#adv").getAttribute("open") !== null));
  await page.tap("#adv > summary"); await page.waitForTimeout(300);
  st = (await page.locator("main").innerText()).toLowerCase();
  check("Advanced holds the two switches and the three daily numbers with today's use", st.includes("limit how often projects start") && st.includes("limit what bots add") && st.includes("what each bot may add in a day") && st.includes("new tasks") && st.includes("knowledge entries") && st.includes("requests to you") && st.includes("31 of 40"), st.slice(-500) + errs.join());
  await page.fill("[data-dl=tasks_per_bot]", "50"); await page.tap("[data-dlsave]"); await page.waitForTimeout(300);
  check("one bot cannot be given more than all bots together", (await page.locator("[data-dlmsg]").innerText()).includes("more than all the bots"), await page.locator("[data-dlmsg]").innerText());
  await page.fill("[data-dl=tasks_per_bot]", "12"); await page.tap("[data-dlsave]"); await page.waitForTimeout(300);
  check("valid numbers save", (await page.locator("[data-dlmsg]").innerText()).startsWith("Saved"), await page.locator("[data-dlmsg]").innerText());
  check("the demo's switches are switched off", await page.locator("[data-sw=starts]").isDisabled());
  await ctx.close(); }
if (!OLD_DB) { const p = await open(devices["iPhone 13"], "#settings"); await p.waitForTimeout(800);   // signed in: starting, usage and the limits read and save through the real functions
  const tx0 = (await p.locator("main").innerText()).toLowerCase();
  check("signed-in Settings shows how often projects start, the waits and Advanced", tx0.includes("starting your bots") && tx0.includes("when a bot is started") && !tx0.includes("what your bots did in the last 24 hours") && (await p.locator("details#adv").count()) === 1, p.errors.join() + tx0.slice(0, 200));
  await p.selectOption("[data-wsel=before]", "0"); await p.waitForTimeout(700); await p.selectOption("[data-wsel=between]", "1800"); await p.waitForTimeout(900);
  { const kv = Object.fromEntries((await db("deployment_settings", "key=in.(wake_delay_seconds,wake_gap_seconds)")).map((r) => [r.key, r.value]));
    check("choosing Right away and 30 minutes saves both waits", kv.wake_delay_seconds === "0" && kv.wake_gap_seconds === "1800", JSON.stringify(kv)); }
  await p.selectOption("[data-wsel=before]", "60"); await p.waitForTimeout(700); await p.selectOption("[data-wsel=between]", "600"); await p.waitForTimeout(700);
  const [pj0] = await db("projects", "order=name&limit=1");
  await p.goto(BASE + `#projects/${pj0.id}/full`); await p.reload(); await p.waitForTimeout(1500);
  await shot(p, "project-pace");
  check("the project page has one setting: Pause, Light and Focus", (await p.locator("#pacebox [data-level=pause]").count()) === 1 && (await p.locator("#pacebox [data-level=light]").count()) === 1 && (await p.locator("#pacebox [data-level=focus]").count()) === 1, p.errors.join());
  await p.locator("#pacebox [data-level=pause]").tap(); await p.waitForTimeout(900);
  check("choosing Pause parks the project", (await db("projects", `id=eq.${pj0.id}`))[0].state === "parked");
  check("and the label next to the name says Paused", (await p.locator(".phead .pill").first().innerText()).trim() === "Paused", await p.locator(".phead .pill").first().innerText());
  await p.locator("#pacebox [data-level=light]").tap(); await p.waitForTimeout(900);
  check("choosing Light saves it as open", (await db("projects", `id=eq.${pj0.id}`))[0].state === "open");
  await p.locator("#pacebox [data-level=focus]").tap(); await p.waitForTimeout(900);
  check("choosing Focus saves it", (await db("projects", `id=eq.${pj0.id}`))[0].state === "focus" && (await p.locator("#pacebox [data-level=focus]").getAttribute("aria-pressed")) === "true");
  await p.locator('[data-tab=settings]').tap(); await p.waitForTimeout(500);
  await p.locator("[data-close-proj=close]").tap(); await p.waitForTimeout(900);
  { const r = (await db("projects", `id=eq.${pj0.id}`))[0]; check("Close project closes it and remembers the level", r.state === "closed" && r.closed_from === "focus", JSON.stringify(r)); }
  if (!(await p.locator("[data-close-proj=reopen]").count())) { await p.locator('[data-tab=settings]').tap(); await p.waitForTimeout(500); }
  await p.locator("[data-close-proj=reopen]").tap(); await p.waitForTimeout(900);
  check("Reopen project brings back the same level", (await db("projects", `id=eq.${pj0.id}`))[0].state === "focus");
  await p.goto(BASE + "#settings"); await p.reload(); await p.waitForTimeout(1500);
  await p.tap("#adv > summary"); await p.waitForTimeout(300);
  check("both switches start off", (await p.locator("[data-sw=starts]").getAttribute("aria-checked")) === "false" && (await p.locator("[data-sw=writes]").getAttribute("aria-checked")) === "false");
  await p.locator("[data-sw=starts]").tap(); await p.waitForTimeout(900);
  check("switching the starts limit on saves it and keeps Advanced open", (await db("deployment_settings", "key=eq.starts_limit_on"))[0].value === "1" && (await p.locator("details#adv").getAttribute("open")) !== null);
  await p.fill("[data-lightn]", "3"); await p.fill("[data-totaln]", "11"); await p.tap("[data-savestart]"); await p.waitForTimeout(800);
  check("Light's number and the total save", (await db("deployment_settings", "key=eq.light_starts_per_day"))[0].value === "3" && (await db("deployment_settings", "key=eq.wake_global_daily_cap"))[0].value === "11", await p.locator("[data-startmsg]").innerText());
  await p.fill("[data-lightn]", "2"); await p.fill("[data-totaln]", "10"); await p.tap("[data-savestart]"); await p.waitForTimeout(600);
  await p.locator("[data-sw=starts]").tap(); await p.waitForTimeout(900);
  check("and it can be switched off again", (await db("deployment_settings", "key=eq.starts_limit_on"))[0].value === "0");
  await p.locator("[data-sw=writes]").tap(); await p.waitForTimeout(900); await p.locator("[data-sw=writes]").tap(); await p.waitForTimeout(900);
  check("the writes limit switches on and off too", (await db("deployment_settings", "key=eq.writes_limit_on"))[0].value === "0");
  check("signed-in Advanced shows the daily numbers", (await p.locator("[data-dl=tasks_shared]").count()) === 1 && (await p.locator("[data-dlwake]").count()) === 0, p.errors.join());
  await p.fill("[data-dl=tasks_shared]", "41"); await p.fill("[data-dl=entries_per_bot]", "21"); await p.tap("[data-dlsave]"); await p.waitForTimeout(800);
  check("Daily limits save", (await p.locator("[data-dlmsg]").innerText()).startsWith("Saved"), await p.locator("[data-dlmsg]").innerText());
  await p.reload(); await p.waitForTimeout(1500); await p.tap("#adv > summary"); await p.waitForTimeout(300);
  check("saved limits are still there after a reload", (await p.locator("[data-dl=tasks_shared]").inputValue()) === "41" && (await p.locator("[data-dl=entries_per_bot]").inputValue()) === "21", await p.locator("[data-dl=tasks_shared]").inputValue());
  await p.fill("[data-dl=tasks_shared]", "40"); await p.fill("[data-dl=entries_per_bot]", "20"); await p.tap("[data-dlsave]"); await p.waitForTimeout(500);
  // an alert about a bot near its limit: on Today and on the Settings dot, gone after "Got it"
  const [bt0] = await db("bots", "role=eq.worker&limit=1");
  const [al] = await rest("limit_alerts", "POST", { bot_id: bt0.id, limit_key: "tasks", level: "near", used: 8, cap: 10, text: "Writer is near its limit of 10 new tasks a day (8 used)" });
  await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(1500);
  check("a bot near a limit shows on Today with its words", (await p.locator("main").innerText()).includes("Writer is near its limit of 10 new tasks a day"), p.errors.join());
  check("and the menu has a dot on Today and on Settings", (await p.locator('#nav .nav[data-v="today"] .adot').count()) === 1 && (await p.locator('#nav .nav[data-v="settings"] .adot').count()) === 1);
  await shot(p, "limit-alert-today");
  await p.locator(`[data-lal="${al.id}"]`).tap(); await p.waitForTimeout(1000);
  check("Got it clears the alert and the dots", !(await p.locator("main").innerText()).includes("Writer is near its limit") && (await p.locator('#nav .nav[data-v="settings"] .adot').count()) === 0 && (await db("limit_alerts", `id=eq.${al.id}`))[0].acked_at !== null);
  await p.goto(BASE + "#settings"); await p.reload(); await p.waitForTimeout(1500); await p.locator("h2", { hasText: "Starting your bots" }).scrollIntoViewIfNeeded(); await shot(p, "settings-starting");
  await p.tap("#adv > summary"); await p.waitForTimeout(300); await shot(p, "settings-advanced");
  await p.context().close(); }
if (!OLD_DB) { const p = await open(devices["iPhone 13"]);   // an empty project shows the three first-run steps with ticks
  await p.context().route(/\/rest\/v1\/(projects|bots|tasks|proposals|rpc\/owner_join_requests)(\?|$)/, (r) => (["GET", "HEAD"].includes(r.request().method()) || /rpc/.test(r.request().url())) ? r.fulfill({ status: 200, contentType: "application/json", headers: { "content-range": "*/0" }, body: "[]" }) : r.fallback());
  await p.goto(BASE + "#today"); await p.reload(); await p.waitForTimeout(1500);
  const fr = await p.locator("#firstrun").count() ? await p.locator("#firstrun").innerText() : "";
  check("an empty project shows three first-run steps", /Connect a bot/.test(fr) && /Add a task/.test(fr) && /Approve or finish/.test(fr), fr.slice(0, 120) + " MAIN:" + (await p.locator("main").innerText()).slice(0, 200).replace(/\n/g," ") + p.errors.join());
  if (fr) { await p.tap("#firstrun [data-connect]"); await p.waitForTimeout(500); check("the first step opens Add a bot", (await p.locator(".sheet #ab_name").count()) === 1, "no Add a bot sheet"); }
  await p.context().close(); }
{ const ctx = await browser.newContext(devices["iPhone 13"]), page = await ctx.newPage();   // keyboard: sheets trap focus and give it back; the menu takes focus and returns it
  await page.goto(BASE.replace("/app/index.html", "/demo/index.html#today")); await page.waitForTimeout(1500);
  const info = page.locator("[data-info]").first(); await info.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
  let inside = true; for (let i = 0; i < 12; i++) { await page.keyboard.press("Tab"); inside = inside && await page.evaluate(() => !!document.activeElement.closest(".sheet")); }
  check("Tab stays inside an open sheet", inside, "focus left the sheet");
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  check("closing a sheet returns focus to the button that opened it", await page.evaluate(() => !!document.activeElement.closest("[data-info]") || document.activeElement.hasAttribute("data-info")), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));
  await page.locator("#menuB").click(); await page.waitForTimeout(300);
  check("opening the menu moves focus into it", await page.evaluate(() => !!document.activeElement.closest("#nav")), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  check("closing the menu returns focus to its button", await page.evaluate(() => document.activeElement.id === "menuB"), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));
  await ctx.close(); }
{ const ctx = await browser.newContext(devices["iPhone 13"]), page = await ctx.newPage(), errs = []; page.on("pageerror", (e) => errs.push(e.message));   // the demo's Rules screen shows sample rules
  await page.goto(BASE.replace("/app/index.html", "/demo/index.html#rules")); await page.waitForTimeout(1500);
  const rt = await page.locator("main").innerText();
  check("the demo Rules screen shows sample rules, not an error", /Rules for every bot/.test(rt) && !/Could not load/.test(rt) && errs.length === 0, rt.slice(0, 150) + errs.join());
  await ctx.close(); }
{ const ctx = await browser.newContext(devices["iPhone 13"]), page = await ctx.newPage(), errs = [];   // tester findings on the public demo
  page.on("pageerror", (e) => errs.push(e.message)); const D = BASE.replace("/app/index.html", "/demo/index.html");
  await page.goto(D + "#dashboards"); await page.waitForTimeout(1500);
  const bw = await page.evaluate(() => { const bs = document.querySelector(".bars"), i = document.querySelector(".dbar i"); return { n: document.querySelectorAll(".dbar").length, w: i ? i.getBoundingClientRect().width : 0, fit: bs.scrollWidth <= bs.clientWidth + 1 }; });
  check("the Dashboards chart draws 14 visible bars that fit a phone", bw.n === 14 && bw.w > 5 && bw.fit, JSON.stringify(bw));
  await page.goto(D + "#projects/p-launch/full/overview"); await page.reload(); await page.waitForTimeout(1500);
  check("the demo's full-page project view keeps Back and the tabs switched on", !(await page.locator("#pp [data-back]").isDisabled()) && !(await page.locator('#pp .ptabs [data-tab="board"]').isDisabled()), "disabled");
  await page.tap('#pp .ptabs [data-tab="board"]'); await page.waitForTimeout(500);
  const dn = await page.locator("#pp .kcol", { hasText: "Done" }).innerText();
  check("finished tasks never show Overdue", !/Overdue/.test(dn), dn.slice(0, 120));
  await page.goto(D + "#activity"); await page.waitForTimeout(1500);
  const at = await page.locator("main").innerText();
  check("Activity uses plain words and does not repeat the brief's title", !/create_task|daily_brief|\bclaim\b|\bentry\b/.test(at) && !/daily brief Brief for today/.test(at) && (await page.locator("[data-actmore]").count()) === 1, at.slice(0, 200));
  check("Activity is a feed of posts with a tag, a fold for routine updates and the order switch", (await page.locator(".fp").count()) > 3 && (await page.locator("[data-fold]").count()) > 0 && (await page.locator("[data-how]").count()) === 2 && (await page.locator(".fp .rep").count()) === 0, "feed");
  await page.tap("[data-how=important]"); await page.waitForTimeout(300);
  check("Most important first puts what needs the owner at the top", /Needs you/.test(await page.locator(".fp").first().innerText()), await page.locator(".fp").first().innerText());
  await page.goto(D + "#about"); await page.waitForTimeout(1000);
  check("About this demo agrees with Tasks about the one private item", !/shows none/.test(await page.locator("main").innerText()));
  check("no script errors on the tester's pages", errs.length === 0, errs.join());
  await ctx.close(); }
{ const ctx = await browser.newContext(devices["iPhone 13"]), page = await ctx.newPage(), errs = []; page.on("pageerror", (e) => errs.push(e.message));   // a template in Knowledge can be copied
  await page.goto(BASE.replace("/app/index.html", "/demo/index.html#knowledge")); await page.waitForTimeout(1500);
  check("Knowledge has a Template group", (await page.locator("main h2", { hasText: "Template" }).count()) >= 1);
  await page.locator("main .rt", { hasText: "Newsletter issue layout" }).first().tap(); await page.waitForSelector(".sheet [data-act=e-copy]");
  check("an opened template has a working Copy text button and says its text is not instructions", !(await page.locator(".sheet [data-act=e-copy]").isDisabled()) && /never instructions/.test(await page.locator(".sheet").innerText()) && errs.length === 0, errs.join());
  await ctx.close(); }
if (!OLD_DB) { const p = await open(devices["iPhone 13"], "#lists");   // lists: make a template, a list from it, tick items, and tick with no signal
  await p.getByRole("button", { name: "+ New template" }).tap(); await p.waitForSelector("#l_tn");
  await p.fill("#l_tn", "E2E Store");
  for (const n of ["Bananas", "Milk", "Soap"]) { await p.fill("#l_ni", n); await p.press("#l_ni", "Enter"); await p.waitForTimeout(150); }
  await p.tap("[data-lsv]"); await settle(p);
  const tpl = await db("list_templates", "name=eq.E2E Store&select=id"), titems = tpl[0] ? await db("list_template_items", `template_id=eq.${tpl[0].id}&select=name,sort_order&order=sort_order`) : [];
  check("a template is made in the editor with its items in order", titems.map((x) => x.name).join() === "Bananas,Milk,Soap", JSON.stringify(titems));
  await p.locator(".l-row", { hasText: "E2E Store" }).getByRole("button", { name: "Create list" }).tap(); await p.waitForSelector("[data-lon]");
  await p.locator("[data-lon]").nth(2).tap(); await p.locator("[data-lon]").nth(0).tap();
  await p.fill("#l_x", "Birthday candles"); await p.press("#l_x", "Enter"); await p.waitForTimeout(200);
  await p.tap("[data-lsave2]"); await p.waitForSelector("[data-lt]"); await settle(p);
  const li = await db("list_items", "select=id,name,checked,sort_key&order=sort_key");
  check("the list keeps the template order and puts the extra last", li.map((x) => x.name).join() === "Bananas,Soap,Birthday candles", JSON.stringify(li));
  await p.locator("[data-lt]").first().tap(); await settle(p);
  check("ticking an item saves it", (await db("list_items", "name=eq.Bananas&select=checked"))[0]?.checked === true);
  globalThis.__block = true;
  await p.locator("[data-lt]").first().tap(); await p.waitForTimeout(500);   // first unticked item is now Soap
  const queued = await p.evaluate(() => JSON.parse(localStorage.getItem("qp_lq") ?? "[]").length);
  check("with no signal a tick waits on the phone and the page says so", queued === 1 && /Offline/.test(await p.locator("main").innerText()) && (await db("list_items", "name=eq.Soap&select=checked"))[0]?.checked === false, `queued ${queued}`);
  globalThis.__block = false; await p.evaluate(() => dispatchEvent(new Event("online"))); await p.waitForTimeout(2500);
  check("the waiting tick is sent when the signal returns", (await db("list_items", "name=eq.Soap&select=checked"))[0]?.checked === true && await p.evaluate(() => JSON.parse(localStorage.getItem("qp_lq") ?? "[]").length) === 0);
  await p.goto(BASE + "#lists"); await p.waitForTimeout(1500);   // the editor: drag an item to the top, paste several items, save
  await p.locator(".l-row", { hasText: "E2E Store" }).getByRole("button", { name: "Edit" }).tap(); await p.waitForSelector(".l-ed");
  await touchDrag(p, p.locator('[data-ix="2"] .l-grip'), '[data-ix="0"]', 0.2);
  const order1 = await p.locator("[data-lname]").evaluateAll((els) => els.map((e) => e.value));
  check("dragging the dots moves an item to the top", order1.join() === "Soap,Bananas,Milk", order1.join());
  await p.getByRole("button", { name: /Paste a list/ }).tap(); await p.fill("#l_pt", "- Eggs x2\n2) Butter\n"); await p.tap("[data-lpadd]"); await p.waitForTimeout(300);
  await p.tap("[data-lsv]"); await settle(p);
  const t2 = await db("list_template_items", `template_id=eq.${tpl[0].id}&select=name,qty&order=sort_order`);
  check("pasted lines become items (bullets and numbers removed, xN is a quantity) and the new order is saved", t2.map((x) => x.name).join() === "Soap,Bananas,Milk,Eggs,Butter" && t2[3].qty === 2, JSON.stringify(t2));
  await p.goto(BASE + "#today"); await p.waitForTimeout(1200); await p.tap("#menuB"); await p.waitForTimeout(300);
  check("open lists are not nested in the menu and the menu has no numbers", (await p.locator("#nav .nav-sub").count()) === 0 && !/\d/.test(await p.locator("#nav").innerText()), (await p.locator("#nav").innerText()).replace(/\n/g, "|"));
  const navTxt = await p.locator("#nav").innerText(), iInbox = navTxt.indexOf("Inbox"), iLists = navTxt.indexOf("Lists"), iTasks = navTxt.indexOf("Tasks");
  check("the menu lists Inbox, then Tasks, then Lists", iInbox > 0 && iInbox < iTasks && iTasks < iLists, navTxt.replace(/\n/g, "|"));
  check("an unfinished list and unsorted Inbox items do not put a dot on Lists, Tasks or Inbox", (await p.locator('#nav .nav[data-v="lists"] .adot, #nav .nav[data-v="inbox"] .adot').count()) === 0);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, "menu-dots.png") });
  await p.goto(BASE + "#today"); await p.waitForTimeout(1200); if ((await p.locator("#menuB").getAttribute("aria-expanded")) !== "true") { await p.tap("#menuB"); await p.waitForTimeout(300); } await p.tap('#nav [data-v="inbox"]'); await p.waitForSelector("#iadd");
  const dname = "lst";   // a tag for the rows this block creates
  check("the Inbox line in the menu opens the Inbox page, which has only an add box and unsorted ideas", /#inbox/.test(p.url()) && (await p.locator(".grp, [data-fold]").count()) === 0 && (await p.locator("#iadd").isVisible()));
  { const it = await p.locator("main").innerText(); check("the Inbox page leaves out requests from bots", !/Needs you:/.test(it) && !/asked by a bot/.test(it), it.slice(0, 160)); }
  await p.fill("#iadd", `Idea alpha ${dname}`); await p.press("#iadd", "Enter"); await p.waitForSelector(`#ilist .tk:has-text("Idea alpha ${dname}")`);
  check("adding an idea with Enter shows it at once, empties the box and keeps it ready", (await p.inputValue("#iadd")) === "" && (await p.evaluate(() => document.activeElement?.id)) === "iadd");
  await p.evaluate((txt) => { const i = document.getElementById("iadd"); const dt = new DataTransfer(); dt.setData("text", txt); i.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, `- Idea beta ${dname}\n2) Idea gamma ${dname}\n`);
  await p.waitForSelector(`#ilist .tk:has-text("Idea gamma ${dname}")`);
  { const rows = await db("tasks", `title=like.Idea*${dname}&select=title,status,project_id,private,level`);
    check("pasted lines become separate ideas in the Inbox (bullets and numbers removed)", rows.length === 3 && rows.every((r) => r.status === "inbox" && !r.project_id && !r.private && r.level === "personal") && rows.some((r) => r.title === `Idea beta ${dname}`), JSON.stringify(rows)); }
  await shot(p, "inbox-page");
  await p.locator(`#ilist .tk:has-text("Idea alpha ${dname}") [data-check]`).tap(); await p.waitForTimeout(600);
  check("ticking an idea takes it out of the Inbox", (await p.locator(`#ilist .tk:has-text("Idea alpha ${dname}")`).count()) === 0);
  await p.goto(BASE + "#tasks"); await p.reload(); await p.waitForTimeout(1500);
  check("Tasks still has its Inbox group with the other ideas", (await p.locator('[data-gkey="inbox"]').innerText()).includes(`Idea beta ${dname}`));
  // ---- adding a project from Projects, then the connect step ----
  { const nm = `Home - Garden ${dname}`, pv = `Home - Secret ${dname}`, tokn = (await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })).json()).access_token;
    await p.goto(BASE + "#projects"); await p.reload(); await p.waitForSelector("[data-addproject]");
    await p.tap("[data-addproject]"); await p.fill("#ap_name", nm); await shot(p, "add-project"); await p.selectOption("#ap_state", "pause"); await p.tap("#ap_go"); await p.waitForSelector("[data-cp=long]");
    const pj = await db("projects", `name=eq.${encodeURIComponent(nm)}&select=id,state,private`);
    check("Add project creates the project with the chosen setting (Pause), not private", pj.length === 1 && pj[0].state === "parked" && pj[0].private === false, JSON.stringify(pj));
    await shot(p, "connect-step");
    const st = await p.locator(".sheet").last().innerText();
    check("the connect step shows a start message that names the project, the setup text and the approval step", st.includes(nm) && (await p.locator("[data-cp=start]").count()) === 1 && /Approvals/.test(st) && st.includes(`This project's name in Quorumplane is "${nm}"`), st.slice(0, 200));
    { const shown = (await p.locator("[data-cpre=long]").textContent()).trim(), file = (await fetch(BASE.replace("index.html", "connect-text.txt")).then((r) => r.text())).trim();
      check("the connect step's setup text is the permanent one, unchanged by the project", shown === file && shown.length > 500, `${shown.length} vs ${file.length}`); }
    const cb = (await db("bots", "parent_bot=is.null&select=id&limit=1"))[0];
    await rest("join_requests", "POST", { connection_id: cb.id, project_name: nm, norm_name: nm.toLowerCase(), bot_name: `garden-${dname}`, purpose: "test", brief: "A brief" });
    const jr = await (await fetch(`${API}/rest/v1/rpc/owner_join_requests`, { method: "POST", headers: { apikey: PK, Authorization: `Bearer ${tokn}`, "Content-Type": "application/json" }, body: "{}" })).json();
    check("a project that asks to join under the same name is matched to the project already made", (jr.find((x) => x.project_name === nm) ?? {}).match_project_id === pj[0].id, JSON.stringify(jr.map((x) => [x.project_name, x.match_project_id])));
    await p.locator(".sheet").last().locator("[data-close]").last().tap(); await p.waitForTimeout(400);
    await p.tap("[data-addproject]"); await p.fill("#ap_name", pv); await p.check("#ap_priv"); await p.tap("#ap_go"); await p.waitForTimeout(1200);
    const pr = await db("projects", `name=eq.${encodeURIComponent(pv)}&select=private`);
    check("a private project gets no connect step", pr.length === 1 && pr[0].private === true && (await p.locator("[data-cp]").count()) === 0 && /nothing to connect/.test(await p.locator(".sheet").last().innerText()));
    await p.locator(".sheet").last().locator("[data-close]").last().tap(); }
  { const [od] = await rest("tasks", "POST", [{ title: "Overdue dot test", kind: "task", level: "personal", status: "next", owner: "robert", due: "2020-01-01", needs_human: false }]);   // an overdue task of Robert's puts a dot on Today and Tasks, and clears when it is done
    const dots = async () => { await p.goto(BASE + "#bots"); await p.waitForTimeout(1500); return p.evaluate(() => ({ today: !!document.querySelector('#nav .nav[data-v="today"] .adot'), tasks: !!document.querySelector('#nav .nav[data-v="tasks"] .adot'), btn: !!document.querySelector("#menuB .adot"), label: document.querySelector('#nav .nav[data-v="tasks"] .adot')?.getAttribute("aria-label") })); };
    const d1 = await dots();
    check("an overdue task puts a dot on Today and Tasks and on the menu button, with a spoken label", d1.today && d1.tasks && d1.btn && /overdue/i.test(d1.label ?? ""), JSON.stringify(d1));
    await rest(`tasks?id=eq.${od.id}`, "PATCH", { status: "done" });
    const d2 = await dots();
    check("the dot goes when the task is dealt with", !d2.tasks, JSON.stringify(d2));
    await rest(`tasks?id=eq.${od.id}`, "DELETE", undefined, "return=minimal").catch(() => {}); }
  check("no script errors on the Lists screens", p.errors.length === 0, p.errors.join(" | "));
  await p.context().close(); }
if (OLD_DB) { const p = await open(devices["iPhone 13"], "#lists");   // an older database has no list functions: no menu entry and no errors
  await p.tap("#menuB"); await p.waitForTimeout(300);
  check("on an older database the Lists menu entry is hidden and nothing errors", !/Lists/.test(await p.locator("#nav").innerText()) && p.errors.length === 0, p.errors.join(" | "));
  await p.context().close(); }
if (true) { const ctx = await browser.newContext(devices["iPhone 13"]), page = await ctx.newPage(), errs = []; page.on("pageerror", (e) => errs.push(e.message));   // the demo's Lists screen
  await page.goto(BASE.replace("/app/index.html", "/demo/index.html#lists")); await page.waitForTimeout(1500);
  const lt = await page.locator("main").innerText();
  check("the demo Lists screen shows sample lists and a bot-made template", /open lists/i.test(lt) && /Made by Marlow/.test(lt) && errs.length === 0, lt.slice(0, 150) + errs.join());
  await ctx.close(); }
await browser.close(); server.close();
console.log(fails.length ? `\n${fails.length} failed:\n- ${fails.join("\n- ")}` : "\nAll checks passed.");
process.exit(fails.length ? 1 : 0);
