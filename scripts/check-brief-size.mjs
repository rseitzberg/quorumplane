// How big are the texts a bot reads at every start? Builds a made-up busy board on the local stack, measures my_brief for a project bot and the
// chief of staff, and get_rules for each, and fails when one grows past its limit (bytes of JSON; a token is about 4 bytes). Run in CI so
// nothing grows unnoticed. Usage: node scripts/check-brief-size.mjs [--print]   (needs supabase start and functions serve)
import { execFileSync } from "node:child_process";
const URL = process.env.MCP_URL?.includes("/functions/v1/") ? process.env.MCP_URL : "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
const call = async (t, name, args = {}) => { for (let a = 0; a < 3; a++) { const x = await call1(t, name, args); if (x !== "") return x; await new Promise((r) => setTimeout(r, 1500)); } return ""; };
const call1 = async (t, name, args = {}) => { const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }); const res = (await r.json()).result; return res?.content?.[0]?.text ?? ""; };
const R = Date.now().toString(36), PR = "dddddddd-0000-4000-8000-0000000000b1", PR2 = "dddddddd-0000-4000-8000-0000000000b2";
const chiefs = sql(`select string_agg(quote_literal(id::text), ',') from public.bots where role = 'chief_of_staff' and not paused`);   // put back when done
sql(`update public.bots set paused = true where role = 'chief_of_staff';
 insert into public.projects (id,name,state) values ('${PR}','sz-asking','focus'),('${PR2}','sz-doing','focus') on conflict do nothing;
 insert into public.bots (name, platform, role, lane_projects, token_hash) values
  ('sz-chief-${R}','grok','chief_of_staff','{}',encode(extensions.digest('sz-tok-c','sha256'),'hex')),
  ('sz-ask-${R}','claude','worker',array['${PR}'::uuid],encode(extensions.digest('sz-tok-a','sha256'),'hex')),
  ('sz-do-${R}','claude','worker',array['${PR2}'::uuid],encode(extensions.digest('sz-tok-d','sha256'),'hex'));`);
const CH = "sz-tok-c", ASK = "sz-tok-a", DO = "sz-tok-d", AN = `sz-ask-${R}`, DN = `sz-do-${R}`;
const note = (n) => `Answer part ${n}. ` + "The measured value is stable across runs and the cause is the shared cache. ".repeat(26);   // about 2000 characters
// eight answered requests: each was asked by the project bot, done by the other with three long notes, and signed off
for (let i = 1; i <= 8; i++) {
  const raw = await call(ASK, "create_task", { project_id: PR, title: `Size request ${i}`, details: "What is the value?" }); let t; try { t = JSON.parse(raw).data; } catch { throw new Error("create_task: " + raw.slice(0, 200)); }
  const id = t.task ?? t.id;
  sql(`update public.tasks set project_id = '${PR2}', owner = '${DN}', assigned_to = '${DN}', status = 'next', asked_by = '${AN}', done_test = 'A note exists', kind = null where id = '${id}'`);
  await call(DO, "claim_task", { task_id: id });
  for (let k = 1; k <= 3; k++) await call(DO, "add_note", { task_id: id, text: note(k) });
  sql(`update public.tasks set status = 'done', completed_at = now() where id = '${id}'`);
  sql(`insert into public.events (actor, kind, task_id, payload) values ('owner', 'note', '${id}', '{"text":"Signed off: good, thank you. Please use it for the plan.","trust":"owner"}')`);
}
// ten tasks assigned to the project bot and ten new items in the owner's Inbox for the chief
for (let i = 1; i <= 10; i++) sql(`insert into public.tasks (project_id, title, details, status, owner, done_test) values ('${PR}', 'Size task ${i}', 'Do the thing with some detail about it, about as long as a real task description tends to be.', 'next', '${AN}', 'It is done')`);
for (let i = 1; i <= 10; i++) sql(`insert into public.tasks (project_id, title, details, status, kind) values ('${PR}', 'Size inbox ${i}', 'An idea dropped into the inbox for sorting, with a sentence or two of detail.', 'inbox', 'proposed')`);
const size = async (tok, name, args) => (await call(tok, name, args)).length;
const first = {
  "my_brief, project bot, first read": await size(ASK, "my_brief"),
  "my_brief, project bot, second read": await size(ASK, "my_brief"),
  "my_brief, chief of staff": await size(CH, "my_brief"),
  "get_rules, project bot": await size(ASK, "get_rules"),
  "get_rules, chief of staff": await size(CH, "get_rules"),
};
// limits: today's size after the answers are read once, with about 15% room
const LIMIT = { "my_brief, project bot, first read": 12000, "my_brief, project bot, second read": 5500, "my_brief, chief of staff": 7000, "get_rules, project bot": 9000, "get_rules, chief of staff": 15000 };
// leave the board as found: the test bots stop, and the chief of staff that was active is active again
sql(`update public.projects set state = 'closed' where name like 'sz-%'; update public.tasks set private = true where project_id in (select id from public.projects where name like 'sz-%'); update public.bots set paused = true where name like 'sz-%';` + (chiefs ? ` update public.bots set paused = false where id::text in (${chiefs});` : ""));
let bad = 0;
for (const [k, v] of Object.entries(first)) { const ok = v <= LIMIT[k]; if (!ok) bad++; console.log(`${ok ? "ok" : "NOT OK"} - ${k}: ${v} bytes (about ${Math.round(v / 4)} tokens), limit ${LIMIT[k]}`); }
console.log(bad ? `FAIL (${bad})` : "PASS");
process.exit(bad ? 1 : 0);
