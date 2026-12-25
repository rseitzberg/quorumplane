// The daily security check's direct route (made-up data, local stack): a project worker files a "SECURITY:" task in its own project
// and flags it as a permission question starting APPROVAL:. It must go straight to the owner (owner-only item), never into the chief's
// queue; the chief cannot answer it; the owner's answer closes it and the worker is woken.
// Usage: node scripts/test-security-alert.mjs   (needs supabase start and functions serve)
import { execFileSync } from "node:child_process";
const URL = process.env.MCP_URL ?? "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
const call = async (t, name, args = {}) => { const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result; const text = res?.content?.[0]?.text ?? ""; let data = null; try { data = JSON.parse(text).data; } catch { /* plain refusal */ } return { err: !!res?.isError, text, data }; };
const OWN = "eeeeeeee-0000-4000-8000-0000000000f2", PID = "dddddddd-0000-4000-8000-0000000000fa";
const owner = (stmt) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims','{"sub":"${OWN}","role":"authenticated"}',true); ${stmt}; commit;`);
let bad = 0; const check = (ok, l) => { console.log(`${ok ? "ok" : "NOT OK"} - ${l}`); if (!ok) bad++; };
sql(`create table if not exists public._sa_paused as select id from public.bots where false; truncate public._sa_paused;
 insert into public._sa_paused select id from public.bots where role = 'chief_of_staff' and not paused; update public.bots set paused = true where id in (select id from public._sa_paused);
 insert into auth.users (id, instance_id, aud, role, email) values ('${OWN}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sa@example.test') on conflict do nothing;
 insert into public.owners (user_id) values ('${OWN}') on conflict do nothing;
 insert into public.projects (id,name,state) values ('${PID}','Security check (test)','open') on conflict do nothing;
 insert into public.bots (name, platform, role, lane_projects, token_hash) values
  ('sa-chief','grok','chief_of_staff','{}',encode(extensions.digest('sa-tok-chief','sha256'),'hex')),
  ('sa-security','claude','worker',array['${PID}'::uuid],encode(extensions.digest('sa-tok-w','sha256'),'hex'));`);
const [CH, W] = ["sa-tok-chief", "sa-tok-w"];
const status = (id) => sql(`select status from public.tasks where id = '${id}'`);

const mk = await call(W, "create_task", { project_id: PID, title: "SECURITY: patch for a tool in use", details: "Daily check found an actively exploited flaw." });
const T = mk.data?.task; check(!mk.err && T, "the security worker files its task in its own project: " + mk.text.slice(0, 60));
const fl = await call(W, "flag_needs_human", { task_id: T, question: "APPROVAL: SECURITY: update the tool today?", kind: "permission" });
const item = fl.data?.task; check(!fl.err && item, "it flags a permission question starting APPROVAL: " + fl.text.slice(0, 60));
check(sql(`select owner_only from public.tasks where id = '${item}'`) === "t", "the item is owner-only");
check(sql(`select (public.ping_context('${item}', null)->>'owner_only')`) === "true", "the ping route reads it as owner-only, so the owner is pinged at once and not the chief's queue");
const brief = JSON.stringify((await call(CH, "my_brief")).data.questions_for_you ?? []);
check(!brief.includes(item), "it is not in the chief's list of questions");
const ca = await call(CH, "chief_answer", { task_id: item, answer: "Yes, update it.", basis: "The board says security updates are fine to apply." });
check(ca.err && ca.text.includes("owner_only_item"), "the chief cannot answer it");
check(sql(`select escalated_at is null and chief_state is null and status = 'inbox' from public.tasks where id = '${item}'`) === "t", "nothing marked it as handled by the chief; it waits for the owner");
owner(`select public.owner_complete_task('${item}', 'Yes, update it today.')`);
check(["inbox", "next"].includes(status(T)), "the owner's answer closes the question and the task is no longer waiting on it");
check(sql(`select count(*) from public.tasks where id = '${item}' and status = 'done'`) === "1", "the question item is done");
sql(`delete from public.bots where name in ('sa-chief', 'sa-security'); update public.bots set paused = false where id in (select id from public._sa_paused); drop table public._sa_paused;`);
console.log(bad ? "FAIL" : "PASS"); process.exit(bad ? 1 : 0);
