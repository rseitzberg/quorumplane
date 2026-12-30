// Snooze on the signed-in screens, against a local Supabase stack (like test-ui.mjs):
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... [SHOTS_DIR=dir] node scripts/test-snooze-ui.mjs
// Checks: a task can be snoozed from Today; it leaves Today and the badge, stays in Tasks with its time, keeps its due date,
// comes back when the time passes, and the snooze can be ended early. Made-up data only.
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
// Static files: a fixed table built once from the web folder (request paths are only looked up in it, never turned into file paths).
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
const email = `owner${Date.now()}@example.test`, password = "test-pass-12345";
const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
await rest("owners", "POST", { user_id: u.id });
const session = await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })).json();
const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });   // the browser below runs on Chicago time
const [agency] = await rest("tasks", "POST", { title: "Call the temp agencies", level: "personal", status: "next", owner: "robert", due: today });
await rest("tasks", "POST", { title: "Renew the library card", level: "personal", status: "next", owner: "robert", due: today });

const browser = await chromium.launch();
async function open(device, hash = "#today") {
  const ctx = await browser.newContext({ ...device, timezoneId: "America/Chicago" });
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ["sb-grwryedteipeouqeiqho-auth-token", JSON.stringify(session)]);
  await ctx.route(`${HOST}/**`, async (route) => {
    const r = route.request(), url = new URL(r.url());
    try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); await route.fulfill({ response: resp }); } catch { await route.abort(); }
  });
  const page = await ctx.newPage(); page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("dialog", async (d) => { page.errors.push("dialog: " + d.message()); await d.dismiss(); });
  await page.goto(BASE + hash); await page.waitForSelector("#main", { timeout: 15000 }); await page.waitForTimeout(1200);
  return page;
}
const shot = (p, n) => SHOTS && p.screenshot({ path: path.join(SHOTS, n + ".png") });
const one = async (id) => (await rest(`tasks?id=eq.${id}&select=due,status,snoozed_until,snooze_alerted_at`))[0];

const page = await open(devices["iPhone 13"]);
// Today opens on whatever needs the owner; the owner's own tasks have their own tab.
const myTasks = () => page.locator("#main [data-ttab=tasks]").click();
await myTasks();
if (process.env.OLD_DB === "1") {   // a database from before snooze: the screens work and show no snooze controls
  check("Today still lists both tasks", /Call the temp agencies/.test(await page.locator("#main").innerText()));
  await page.locator('[data-info]', { hasText: "Call the temp agencies" }).first().click(); await page.waitForTimeout(500);
  check("no Snooze button without the column", (await page.locator('.sheet [data-act="t-snooze"]').count()) === 0 && (await page.locator(".sheet [data-act]").count()) > 0);
  await page.goto(BASE + "#tasks"); await page.reload(); await page.waitForTimeout(1500);
  check("Tasks still lists the task", /Call the temp agencies/.test(await page.locator("#main").innerText()));
  await rest("tasks", "POST", { level: "personal", status: "inbox", owner: "robert", needs_human: true, asked_by: "quill-tidepool", title: "Needs you: Which supplier should we pay first?" });
  await page.goto(BASE + "#approvals"); await page.reload(); await page.waitForTimeout(1500);
  check("Approvals still lists a bot's question", /Which supplier/.test(await page.locator("#main").innerText()));
  await page.locator('[data-info]', { hasText: "Which supplier" }).first().click(); await page.waitForTimeout(400);
  check("and its sheet has no Snooze button", (await page.locator('.sheet [data-act="t-snooze"]').count()) === 0 && (await page.locator(".sheet [data-act]").count()) > 0);
  check("no script errors", page.errors.length === 0, page.errors.join("; "));
  await browser.close(); server.close(); process.exit(fails.length ? 1 : 0);
}
await shot(page, "snooze-0-today");
let text = await page.locator("#main").innerText();
check("both tasks show on Today", /Call the temp agencies/.test(text) && /Renew the library card/.test(text));
await page.locator('[data-info]', { hasText: "Call the temp agencies" }).first().click(); await page.waitForTimeout(500);
await shot(page, "snooze-1-sheet");
await page.locator('.sheet [data-act="t-snooze"]').click(); await page.waitForTimeout(500);
await shot(page, "snooze-2-picker");
const labels = await page.locator(".sheet [data-sz] b").allInnerTexts();
check("the picker offers quick choices incl. Sunday night and Tomorrow morning", labels.includes("Sunday night") && labels.includes("Tomorrow morning"), labels.join(","));
await page.locator('.sheet [data-sz]', { hasText: "Sunday night" }).click(); await page.waitForTimeout(1200);
text = await page.locator("#main").innerText();
check("the snoozed task leaves Today", !(await page.locator('#main .row2', { hasText: "Call the temp agencies" }).count()));
check("Today says it was snoozed, with Undo", /Snoozed: Call the temp agencies until (?:Sun|today|tomorrow) 9:00 PM/.test(text) && (await page.locator("[data-snzundo]").count()) === 1, text.slice(0, 300));
check("the other task is still there", /Renew the library card/.test(text));
await shot(page, "snooze-3-today-after");
let row = await one(agency.id);
const sun = new Date(row.snoozed_until);
check("saved: Sunday 9 PM Chicago, due date and status unchanged", row.due === today && row.status === "next" && sun > new Date() && sun.getUTCDay() !== 5 && new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", hour12: false }).format(sun).startsWith("Sun"), JSON.stringify(row));
await page.goto(BASE + "#tasks"); await page.reload(); await page.waitForTimeout(1500);
text = await page.locator("#main").innerText();
check("Tasks still lists it with its snooze time", /Call the temp agencies/.test(text) && /Snoozed until (?:Sun|today|tomorrow) 9:00 PM/.test(text), text.slice(0, 400));
await shot(page, "snooze-4-tasks");
for (const b of await page.locator("#main [data-detail]").all()) { const t = await b.evaluate((e) => e.closest(".tk").innerText); if (/temp agencies/.test(t)) { await b.click(); break; } }
await page.waitForTimeout(600);
await shot(page, "snooze-5-task-sheet");
await page.locator("[data-snooze], [data-unsnooze]").first().evaluate((e) => e.scrollIntoView({ block: "center" }));
check("the task sheet has End snooze", (await page.locator("[data-unsnooze]").count()) === 1);
await page.locator("[data-unsnooze]").click(); await page.waitForTimeout(1200);
row = await one(agency.id);
check("ending the snooze clears it", row.snoozed_until === null);
await page.goto(BASE + "#today"); await page.reload(); await page.waitForTimeout(1500); await myTasks();
check("and the task is back on Today", /Call the temp agencies/.test(await page.locator("#main").innerText()));
// snooze again, then let the time pass: it returns by itself
await page.locator('[data-info]', { hasText: "Call the temp agencies" }).first().click(); await page.waitForTimeout(400);
await page.locator('.sheet [data-act="t-snooze"]').click(); await page.waitForTimeout(400);
await page.locator('.sheet [data-sz]', { hasText: "Tomorrow morning" }).click(); await page.waitForTimeout(1000);
await page.locator("[data-snzundo]").click(); await page.waitForTimeout(1000);
check("Undo on Today ends the snooze", (await one(agency.id)).snoozed_until === null);
await rest(`tasks?id=eq.${agency.id}`, "PATCH", { snoozed_until: new Date(Date.now() + 3600e3).toISOString() });
await page.reload(); await page.waitForTimeout(1500); await myTasks();
check("a snooze an hour away keeps it off Today", !(await page.locator('#main .row2', { hasText: "Call the temp agencies" }).count()));
await rest(`tasks?id=eq.${agency.id}`, "PATCH", { snoozed_until: new Date(Date.now() - 60e3).toISOString() });
await page.reload(); await page.waitForTimeout(1500); await myTasks();
check("when the time has passed it is back on Today", (await page.locator('#main .row2', { hasText: "Call the temp agencies" }).count()) === 1);

// ---- second step: a bot's question, an urgent question, and a Someday idea ----
const ask = { level: "personal", status: "inbox", owner: "robert", needs_human: true, asked_by: "quill-tidepool" };
const [q1] = await rest("tasks", "POST", { ...ask, title: "Needs you: Which supplier should we pay first?", details: "Two quotes came in for the espresso machine." });
const [q2] = await rest("tasks", "POST", { ...ask, title: "Needs you: Is the server down?", priority: 3 });
const [idea] = await rest("tasks", "POST", { title: "Learn to weld", level: "personal", status: "someday", owner: "robert" });
await page.goto(BASE + "#approvals"); await page.reload(); await page.waitForTimeout(1500);
await page.locator('[data-info]', { hasText: "Is the server down" }).first().click(); await page.waitForTimeout(400);
check("an urgent question has no Snooze button", (await page.locator('.sheet [data-act="t-snooze"]').count()) === 0 && (await page.locator(".sheet [data-act]").count()) > 0);
await page.locator(".sheet [data-close]").first().click(); await page.waitForTimeout(300);
await page.locator('[data-info]', { hasText: "Which supplier" }).first().click(); await page.waitForTimeout(400);
await shot(page, "snooze-6-question-sheet");
await page.locator('.sheet [data-act="t-snooze"]').click(); await page.waitForTimeout(500);
check("the picker says the bot keeps waiting", /The bot keeps waiting until you answer/.test(await page.locator(".sheet").last().innerText()));
await shot(page, "snooze-7-question-picker");
await page.locator('.sheet [data-sz]', { hasText: "Tomorrow morning" }).click(); await page.waitForTimeout(1200);
let qrow = (await rest(`tasks?id=eq.${q1.id}&select=status,needs_human,snoozed_until`))[0];
check("the question is snoozed and otherwise untouched", qrow.status === "inbox" && qrow.needs_human === true && !!qrow.snoozed_until, JSON.stringify(qrow));
text = await page.locator("#main").innerText();
check("it leaves Approvals and says the bot keeps waiting", !/Which supplier/.test(text) && /1 question snoozed\. The bot keeps waiting/.test(text), text.slice(0, 500));
await shot(page, "snooze-8-approvals-after");
await rest(`tasks?id=eq.${q1.id}`, "PATCH", { snoozed_until: new Date(Date.now() - 60e3).toISOString() });
await page.reload(); await page.waitForTimeout(1500);
check("when the time has passed the question is back", /Which supplier/.test(await page.locator("#main").innerText()));
// the Someday idea, from its task sheet
await page.goto(BASE + "#tasks"); await page.reload(); await page.waitForTimeout(1500);
for (const b of await page.locator("#main [data-detail]").all()) { const t = await b.evaluate((e) => e.closest(".tk").innerText); if (/Learn to weld/.test(t)) { await b.click(); break; } }
await page.waitForTimeout(600);
await page.locator("[data-snooze]").click(); await page.waitForTimeout(500);
check("the picker says an idea comes back to the Inbox", /comes back to your Inbox/.test(await page.locator(".sheet").last().innerText()));
await shot(page, "snooze-9-idea-picker");
// on a Sunday "Monday morning" is the same as "Tomorrow morning" and is not offered
await page.locator('.sheet [data-sz]', { hasText: new Date().getDay() === 0 ? "Tomorrow morning" : "Monday morning" }).click(); await page.waitForTimeout(1200);
await rest(`tasks?id=eq.${idea.id}`, "PATCH", { snoozed_until: new Date(Date.now() - 60e3).toISOString() });
const due = await (await fetch(`${API}/rest/v1/rpc/snooze_due`, { method: "POST", headers: sk, body: JSON.stringify({ p_limit: 10 }) })).json();
const got = due.find((d) => d.id === idea.id);
check("the server hands out the idea as an idea", got?.kind === "idea" && got.title === "Learn to weld", JSON.stringify(due));
check("and it is back in the Inbox", (await rest(`tasks?id=eq.${idea.id}&select=status`))[0].status === "inbox");
check("no script errors", page.errors.length === 0, page.errors.join("; "));
await browser.close(); server.close();
if (fails.length) { console.log(`\n${fails.length} FAILED`); process.exit(1); }
console.log("\nall snooze screen checks passed");
