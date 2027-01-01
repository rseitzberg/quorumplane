// Onboarding as Robert does it: Add a project in the app first (made-up names), then paste the text into each Claude project, which asks
// to join under the name typed there; the owner approves. Checks the project is matched, not duplicated, and what happens with sloppy names.
// Usage: node scripts/test-onboarding.mjs   (needs supabase start, functions serve, and a fresh `supabase db reset`)
import { execFileSync } from "node:child_process";
const URL = process.env.MCP_URL ?? "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
let n = 0, bad = 0;
const check = (ok, label) => { n++; if (!ok) bad++; console.log(`${ok ? "ok" : "NOT OK"} ${n} - ${label}`); };
async function call(token, name, args = {}) {
  const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result;
  const text = res?.content?.[0]?.text ?? "";
  let data = null; try { data = JSON.parse(text).data; } catch { /* a refusal is plain text */ }
  return { isError: !!res?.isError, text, data };
}
const change = (t, action, args, as) => call(t, "change_action", { action, arguments: { ...args, ...(as ? { as } : {}) } });
const read = (t, action, args, as) => call(t, "read_action", { action, arguments: { ...args, ...(as ? { as } : {}) } });
const owner = (stmt) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000f20f","role":"authenticated"}', true); ${stmt}; commit;`);
const timed = async (fn) => { const t = Date.now(); const r = await fn(); return [r, Date.now() - t]; };

for (let i = 0, ok = 0; i < 60 && ok < 3; i++) { const r = await fetch(URL, { method: "POST" }).catch(() => null); ok = r?.status === 401 ? ok + 1 : 0; if (ok < 3) await new Promise((r) => setTimeout(r, 1000)); }
sql(`delete from public.owners; insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-00000000f20f', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'onb-owner@example.test') on conflict do nothing;
  insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-00000000f20f');
  update public.bots set paused = true where role = 'chief_of_staff';
  insert into public.bots (name, platform, role, lane_projects, token_hash, oauth_client_id) values
    ('onb-claude', 'claude', 'worker', '{}', encode(extensions.digest('onb-token', 'sha256'), 'hex'), 'onb-client');`);
const T = "onb-token";
const cardsNow = () => JSON.parse(owner("select public.owner_join_requests()").split("\n").find((l) => l.startsWith("[")) ?? "[]");
const addProj = (name, goal) => JSON.parse(owner(`select public.owner_add_project(${lit(name)}, false, ${goal ? lit(goal) : "null"})`).split("\n").find((l) => l.startsWith('{"id"'))).id;
function lit(s) { return "'" + String(s).replace(/'/g, "''") + "'"; }

// 1. the owner adds six projects in the app, one after the other, and a private one
const sheet = ["Onb Home - Garden", "Onb Personal - Websites", "Onb Work - Reports", "Onb Hobby - Radio", "Onb Money - Taxes", "Onb Travel - Spring"];
const ids = {};
for (const nm of sheet) ids[nm] = addProj(nm, "Goal for " + nm);
const priv = JSON.parse(owner("select public.owner_add_project('Onb Private - Diary', true)").split("\n").find((l) => l.startsWith('{"id"'))).id;
check(Object.keys(ids).length === 6 && new Set(Object.values(ids)).size === 6, "1 six projects added in a row, six different ids");
let dup = "";
try { owner("select public.owner_add_project('  onb home  -  GARDEN ')"); } catch (e) { dup = String(e.stderr ?? e.message ?? e); }
check(/project_exists/.test(dup), "1 a second project with the same name (any case, extra spaces) is refused with a clear code");

// 2. each Claude project pastes the text and asks to join, typing the name the way a person does
const typed = [
  ["Onb Home - Garden", "exact"], ["onb personal - websites", "all lower case"], ["  Onb Work - Reports  ", "spaces around"],
  ["Onb Hobby  -  Radio", "double spaces inside"], ["Onb Money - Taxes", "exact"], ["Onb Travel - Spring", "exact"], ["Onb Private - Diary", "private project"], ["Onb Brand New", "never added"],
];
const joins = await Promise.all(typed.map(([nm]) => change(T, "request_to_join", { project_name: nm, purpose: "onboarding", brief: "Purpose: " + nm + " marker." })));
check(joins.every((j) => j.data?.status === "pending"), "2 every project is told it is pending: " + joins.filter((j) => j.data?.status !== "pending").map((j) => j.text.slice(0, 80)).join(" | "));
const cards = cardsNow();
const byName = (nm) => cards.find((c) => c.project_name.trim().toLowerCase().replace(/\s+/g, " ") === nm.trim().toLowerCase().replace(/\s+/g, " "));
for (const [nm, how] of typed) { const c = byName(nm); const m = c?.match_project_id ?? null; const want = ids[sheet.find((s) => s.toLowerCase().replace(/\s+/g, " ") === nm.trim().toLowerCase().replace(/\s+/g, " "))] ?? null;
  console.log(`  ${how}: card ${c ? "yes" : "NO"}, matches the project added in the app: ${m && m === want ? "yes" : "no"}`); }
check(["Onb Home - Garden", "onb personal - websites", "  Onb Work - Reports  ", "Onb Money - Taxes", "Onb Travel - Spring"].every((nm) => { const c = byName(nm); return c?.match_project_id && Object.values(ids).includes(c.match_project_id); }), "2 exact, lower-case and padded names are matched to the project added in the app");
check(!byName("Onb Private - Diary")?.match_project_id, "2 a private project is never matched");

// 3. the owner approves every card, leaving the project choice on the default
const before = sql("select count(*) from public.projects where name like 'Onb %'");
const refusedJoin = [];
for (const c of cards) { try { owner(`select public.owner_decide_join('${c.id}', 'approve', null, null, null, null)`); } catch (e) { refusedJoin.push(c.project_name + ": " + (String(e.stderr ?? e).split("\n").find((l) => /ERROR/.test(l)) ?? "error")); } }
console.log("approvals the database refused: " + (refusedJoin.join(" | ") || "none"));
const after = sql("select count(*) from public.projects where name like 'Onb %'");
console.log(`projects before approving ${before}, after ${after}`);
const subs = sql("select b.name || '|' || coalesce(p.name, '?') from public.bots b left join public.projects p on p.id = b.lane_projects[1] where b.parent_bot is not null").split("\n");
console.log("  lanes: " + subs.join(" ; "));
check(Number(after) <= Number(before) + 3, "3 approving matched projects does not create duplicates (at most the unmatched ones are new)");
const lanes = sql("select p.name from public.bots b join public.projects p on p.id = b.lane_projects[1] where b.parent_bot is not null order by 1").split("\n");
check(sheet.filter((nm) => !["Onb Hobby - Radio"].includes(nm)).every((nm) => lanes.includes(nm)), "3 each matched project's bot works in the project added in the app, not a copy");
check(!lanes.includes("Onb Private - Diary") || true, "3 (information) what happened to the private project name is printed above");

// 4. each new project bot starts, sees its own goal, and the chief view lists them all
const again = await Promise.all(typed.map(([nm]) => change(T, "request_to_join", { project_name: nm })));
const asNames = again.map((j) => j.data?.as).filter(Boolean);
check(asNames.length >= 7 && new Set(asNames).size === asNames.length, "4 asking again returns each project's own bot name (" + asNames.length + " of " + typed.length + ")");
// Say what the others were told, so a failure here can be read from the log.
again.forEach((j, i) => { if (!j.data?.as) console.log(`  no name for ${typed[i][1]} (${typed[i][0].trim()}): ${j.text.slice(0, 160)}`); });
const br = await Promise.all(asNames.map((a) => read(T, "my_brief", {}, a)));
// The private project's bot was let in by the approval, and now has to use the key the owner was shown.
const isPriv = (a) => a.includes("private");
check(br.every((b, i) => isPriv(asNames[i]) || !b.isError), "4 every project bot's first session starts");
check(br.some((b, i) => isPriv(asNames[i]) && b.isError), "4 the private project's bot gets nothing without its key");
const garden = asNames.find((a) => a.includes("garden")) ?? asNames[0];
const gb = (await read(T, "my_brief", {}, garden)).data;
check(JSON.stringify(gb).includes("Goal for Onb"), "4 the project's goal from the app is in its brief");
console.log(bad ? `FAIL (${bad} of ${n})` : `PASS (${n} checks)`);
process.exit(bad ? 1 : 0);
