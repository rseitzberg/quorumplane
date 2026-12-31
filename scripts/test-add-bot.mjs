// "Add a bot" end to end: the real app in a browser and a bot calling the rules server, against a local Supabase stack.
// Run after `supabase start`, `supabase db reset` and `supabase functions serve`:
//   API_URL=... PUBLISHABLE_KEY=... SECRET_KEY=... node scripts/test-add-bot.mjs      (SHOTS_DIR=... saves screenshots)
import { serveProjects } from "./test-projects.mjs";
import { chromium } from "playwright";
import crypto from "node:crypto";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const API = process.env.API_URL ?? "http://127.0.0.1:54321", PK = process.env.PUBLISHABLE_KEY, SK = process.env.SECRET_KEY;
if (!PK || !SK) throw new Error("set PUBLISHABLE_KEY and SECRET_KEY (supabase status -o env)");
const HOST = "https://grwryedteipeouqeiqho.supabase.co";
const SHOTS = process.env.SHOTS_DIR;
const fails = [];
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + extra}`); if (!ok) fails.push(name); };
const sk = { apikey: SK, Authorization: `Bearer ${SK}`, "Content-Type": "application/json" };
const rest = async (p, method = "GET", body) => {
  const r = await fetch(`${API}/rest/v1/${p}`, { method, headers: { ...sk, Prefer: "return=representation" }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${t}`); return t ? JSON.parse(t) : null;
};

// ---- static server for web/ ----
const root = path.resolve("web");
const server = http.createServer((q, s) => {
  if (serveProjects(q, s)) return;
  const asked = decodeURIComponent(q.url.split("?")[0]);
  const f = path.resolve(root, "." + (asked.endsWith("/") ? asked + "index.html" : asked));
  if (!f.startsWith(root + path.sep)) { s.writeHead(404); return s.end(); }   // nothing outside web/
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { "Content-Type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".txt": "text/plain" }[path.extname(f)] ?? "application/octet-stream" }); s.end(d); });
}).listen(0, "127.0.0.1");
await new Promise((done) => server.once("listening", done));
const BASE = `http://127.0.0.1:${server.address().port}/app/index.html`;

// ---- an owner, two connections (Grok is the chief of staff, with no platform on record), a project ----
const stamp = Date.now(), tag = SHOTS ? "" : ` ${stamp}`;   // screenshots use plain names, on a freshly reset database
const email = `owner${stamp}@example.test`, password = "test-pass-12345";
const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: sk, body: JSON.stringify({ email, password, email_confirm: true }) })).json();
await rest("owners", "POST", { user_id: u.id });
const session = await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: PK, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })).json();
const hash = (t) => crypto.createHash("sha256").update(t).digest("hex");
const [project] = await rest("projects", "POST", { name: `HVAC Business plan${tag}` });
const [chief] = await rest("bots", "POST", { name: `chief-${stamp}`, display_name: "Grok chief", platform: "unknown", role: "chief_of_staff", token_hash: hash(`chief-${stamp}`) });
await rest("bots", "POST", { name: `gemini-conn-${stamp}`, platform: "gemini", token_hash: hash(`gemini-${stamp}`) });

const asOwner = (fn, args) => fetch(`${API}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: PK, Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify(args) }).then((r) => r.json());
const mcp = async (token, name, args = {}) => {
  const r = await fetch(`${API}/functions/v1/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
  const j = await r.json();
  return { error: !!j.result?.isError || !!j.error, text: j.result?.content?.[0]?.text ?? JSON.stringify(j.error) };
};
const data = (r) => JSON.parse(r.text).data;

// ---- browser ----
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ["clipboard-read", "clipboard-write"] });
await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ["sb-grwryedteipeouqeiqho-auth-token", JSON.stringify(session)]);
await ctx.route(`${HOST}/**`, async (route) => {
  const r = route.request(), url = new URL(r.url());
  try { const resp = await route.fetch({ url: API + url.pathname + url.search, headers: { ...r.headers(), apikey: PK } }); await route.fulfill({ response: resp }); } catch { await route.abort(); }
});
const p = await ctx.newPage(); const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("dialog", async (d) => { errors.push("dialog: " + d.message()); await d.dismiss(); });
const shot = async (name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
const sheet = p.locator(".sheet .in");
const clip = () => p.evaluate(() => navigator.clipboard.readText());
const openAdd = async () => {
  await p.goto(BASE + "#bots"); await p.reload(); await p.locator("main [data-connect]").first().tap(); await sheet.locator("#ab_name").waitFor();
};

// ---- Grok: the chief key must be on first ----
await openAdd();
await sheet.locator("#ab_name").fill("Web Data Scout"); await sheet.locator('[data-pf="grok"]').tap();
await sheet.locator("label.chk", { hasText: project.name }).locator("input").check();
await shot("1-add-a-bot");
await sheet.locator("#ab_next").tap(); await p.waitForTimeout(1000);
check("with the chief key off, the screen asks for it first", /Turn on the chief key first/.test(await sheet.innerText()));
check("and no join code is made", (await asOwner("owner_bot_invite_status", { p_id: chief.id })).message === "request_not_found");
await shot("2-chief-key-first");

// ---- Grok: the whole flow ----
const chiefKey = await asOwner("owner_chief_key_make", { p_bot: chief.id });
await openAdd();
await sheet.locator("#ab_name").fill("Web Data Scout"); await sheet.locator('[data-pf="grok"]').tap();
await sheet.locator("label.chk", { hasText: project.name }).locator("input").check();
await sheet.locator("#ab_next").tap();
await sheet.locator('[data-copyit="message"]').tap();
const message = await clip(), code = message.match(/qpj-[0-9a-f]{32}/)?.[0];
check("the copied message names the bot and carries a join code", /Your name there is "Web Data Scout"/.test(message) && !!code, message.slice(0, 200));
await p.waitForTimeout(1200); await shot("3-grok-message");

const asked = await mcp(`chief-${stamp}`, "request_to_join", { project_name: "Web Data Scout", join_code: code });
check("the new bot can ask to join over the locked chief connection without the chief key", !asked.error && data(asked).status === "pending", asked.text);
check("a wrong code is refused", (await mcp(`chief-${stamp}`, "request_to_join", { project_name: "x y", join_code: "qpj-" + "0".repeat(32) })).text.includes("join code does not work"));
await sheet.locator("[data-yes]").waitFor({ timeout: 15000 });
await shot("4-grok-approve");
await sheet.locator("[data-yes]").tap();
await sheet.locator("[data-wsave]").waitFor({ timeout: 15000 });
await shot("5-grok-wake");

const joined = data(await mcp(`chief-${stamp}`, "change_action", { action: "request_to_join", arguments: { project_name: "Web Data Scout", join_code: code } }));
check("after Approve the bot gets its name and its own key", joined.status === "approved" && joined.as === "web-data-scout" && /^qpk-[0-9a-f]{32}$/.test(joined.as_key ?? ""), JSON.stringify(joined));
const again = data(await mcp(`chief-${stamp}`, "request_to_join", { project_name: "Web Data Scout", join_code: code }));
check("the key is given out only once", again.status === "approved" && !again.as_key, JSON.stringify(again));
const brief = await mcp(`chief-${stamp}`, "my_brief", { as: joined.as, as_key: joined.as_key });
check("with its key it works as itself, on the chosen project", !brief.error && data(brief).bot.name === "web-data-scout" && data(brief).bot.role === "worker" && data(brief).lane.some((x) => x.id === project.id), brief.text.slice(0, 300));
check("without the key the name does not work", (await mcp(`chief-${stamp}`, "my_brief", { as: joined.as })).error);
check("and it cannot fall back to the chief", (await mcp(`chief-${stamp}`, "my_brief")).text.includes("chief_key"));
check("the chief still works with the chief key", !(await mcp(`chief-${stamp}`, "my_brief", { chief_key: chiefKey })).error);

await sheet.locator("[data-wurl]").fill("https://hooks.example.com/routines/scout"); await sheet.locator("[data-wtok]").fill("not-a-real-key-000000");
await sheet.locator("[data-wsave]").tap(); await p.waitForTimeout(1500);
check("the webhook address and key are saved", /is set up/.test(await sheet.innerText()), await sheet.innerText());
const [scout] = await rest("bots?name=eq.web-data-scout&select=id,platform,display_name");
check("the bot is filed as a Grok bot under its own name", scout.platform === "grok" && scout.display_name === "Web Data Scout");

// the next Grok bot is told the connection is there already, not to add it again
await openAdd();
await sheet.locator("#ab_name").fill("Website Tester"); await sheet.locator('[data-pf="grok"]').tap(); await sheet.locator("#ab_next").tap();
await sheet.locator('[data-copyit="message"]').waitFor();
check("a second Grok bot is not asked to connect Grok again", /Quorumplane is connected in Grok/.test(await sheet.innerText()) && !/Connect Quorumplane in Grok/.test(await sheet.innerText()), await sheet.innerText());

// ---- Gemini: an ordinary connection, no key, no wake; approved from the Approvals list ----
await openAdd();
await sheet.locator("#ab_name").fill("Gemini helper"); await sheet.locator('[data-pf="gemini"]').tap(); await sheet.locator("#ab_next").tap();
await sheet.locator('[data-copyit="message"]').tap();
const code2 = (await clip()).match(/qpj-[0-9a-f]{32}/)?.[0];
await p.waitForTimeout(1200); await shot("6-gemini");
check("Gemini is told it cannot be woken", /cannot wake Gemini/.test(await sheet.innerText()));
await mcp(`gemini-${stamp}`, "request_to_join", { project_name: "Gemini helper", join_code: code2 });
await p.goto(BASE + "#approvals"); await p.reload(); await p.waitForTimeout(1500);
await p.locator("main [data-info]", { hasText: "Gemini helper" }).first().tap(); await p.waitForTimeout(500);
check("the Approvals card says it joins as a bot, with no brief to edit", /Joins as a bot named Gemini helper, with no project yet/.test(await p.locator(".sheet").innerText()) && (await p.locator(".sheet [data-jbr]").count()) === 0);
await p.locator('.sheet [data-act="j-yes"]').tap(); await p.waitForTimeout(1500);
const g = data(await mcp(`gemini-${stamp}`, "request_to_join", { project_name: "Gemini helper", join_code: code2 }));
check("Gemini joins under its own name with no key to keep", g.status === "approved" && g.as === "gemini-helper" && !g.as_key, JSON.stringify(g));
check("and no project was made for it", (await rest("projects?name=eq.Gemini%20helper")).length === 0);

// ---- a Claude project: the usual texts, approved on the same screen ----
await openAdd();
await sheet.locator("#ab_name").fill(`Garden${tag}`); await sheet.locator("#ab_next").tap();
await sheet.locator('[data-copyit="start"]').tap();
check("a Claude project gets the usual start message", (await clip()) === `start. This project's name in Quorumplane is "Garden${tag}".`);
await rest("bots", "POST", { name: `claude-conn-${stamp}`, platform: "claude", token_hash: hash(`claude-${stamp}`) });
await mcp(`claude-${stamp}`, "request_to_join", { project_name: `Garden${tag}`, purpose: "testing", brief: "Purpose: the garden." });
await sheet.locator("[data-brief]").waitFor({ timeout: 15000 });
check("its brief can be read before approving", (await sheet.locator("[data-brief]").inputValue()) === "Purpose: the garden.");
await shot("7-claude-approve");
await sheet.locator("[data-yes]").tap();
await sheet.locator("[data-wakebox] [data-wsave]").waitFor({ timeout: 15000 });
check("then the Fire URL step appears", /Fire URL/.test(await sheet.innerText()));
await shot("8-claude-wake");

// ---- a database from before this release: the website keeps the old connect sheet ----
await ctx.route(`${HOST}/rest/v1/rpc/owner_connected_platforms`, (route) => route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ code: "PGRST202", message: "not found" }) }));
await p.goto(BASE + "#bots"); await p.reload(); await p.locator("main [data-connect]").first().tap(); await p.waitForTimeout(1500);
check("on the older database, Add a bot opens the old connect sheet", (await p.locator(".sheet").count()) === 1 && (await p.locator(".sheet #ab_name").count()) === 0);

check("no page errors or alerts", errors.length === 0, errors.join(" | "));
await browser.close(); server.close();
console.log(fails.length ? `FAIL (${fails.length})` : "PASS");
process.exit(fails.length ? 1 : 0);
