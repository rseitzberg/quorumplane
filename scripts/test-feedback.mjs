// App feedback from the chief to this project's own bot (made-up data, local stack): the chief files several tasks in a row for
// the bot "system-bot-coordination"; they are grouped into ONE wake that goes out only after the grouping window; the bot claims
// each and hands it in; the chief sees them waiting for review and signs them off; the bot is not woken again for finished work.
// Usage: node scripts/test-feedback.mjs   (needs supabase start and functions serve)
import { execFileSync } from "node:child_process";
const URL = process.env.MCP_URL ?? "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
const call = async (t, name, args = {}) => { const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
  const res = (await r.json()).result; const text = res?.content?.[0]?.text ?? ""; let data = null; try { data = JSON.parse(text).data; } catch { /* plain refusal */ } return { err: !!res?.isError, text, data }; };
const OWN = "eeeeeeee-0000-4000-8000-0000000000f1", PID = "dddddddd-0000-4000-8000-0000000000f9";
const owner = (stmt) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims','{"sub":"${OWN}","role":"authenticated"}',true); ${stmt}; commit;`);
const wakeClaim = () => JSON.parse(sql(`begin; set local role service_role; select public.wake_claim(10)::text; commit;`).split("\n").find((l) => l.startsWith("[")));
const wakeOk = (list) => list.forEach((w) => sql(`begin; set local role service_role; select public.wake_result('${w.log_id}', 200, true); commit;`));
let bad = 0; const check = (ok, l) => { console.log(`${ok ? "ok" : "NOT OK"} - ${l}`); if (!ok) bad++; };
const BOT = "system-bot-coordination";
sql(`create table if not exists public._fb_paused as select id from public.bots where false; truncate public._fb_paused;
 insert into public._fb_paused select id from public.bots where role = 'chief_of_staff' and not paused; update public.bots set paused = true where id in (select id from public._fb_paused);
 insert into auth.users (id, instance_id, aud, role, email) values ('${OWN}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','fb@example.test') on conflict do nothing;
 insert into public.owners (user_id) values ('${OWN}') on conflict do nothing;
 insert into public.projects (id,name,state) values ('${PID}','System - Bot coordination (test)','focus') on conflict do nothing;
 insert into public.bots (name, platform, role, lane_projects, token_hash) values
  ('fb-chief','grok','chief_of_staff','{}',encode(extensions.digest('fb-tok-chief','sha256'),'hex')),
  ('${BOT}','claude','worker',array['${PID}'::uuid],encode(extensions.digest('fb-tok-bot','sha256'),'hex'));
 update public.deployment_settings set value = '600' where key in ('wake_delay_seconds', 'wake_gap_seconds', 'wake_floor_seconds'); update public.deployment_settings set value = '100' where key = 'wake_global_daily_cap';`);
sql(`update public.bots set display_name = 'Feedback Claude' where name = '${BOT}'`);
await new Promise((r) => setTimeout(r, 6000));   // the rules server keeps display names for 5 seconds
const [CH, BT] = ["fb-tok-chief", "fb-tok-bot"];
const bid = sql(`select id from public.bots where name = '${BOT}'`);
owner(`select public.owner_set_wake('${bid}', 'https://api.anthropic.com/v1/claude_code/routines/trig_fb1/fire', 'tok_fb_abcdefghijklmnop', 20)`);
const queued = () => sql(`select pending_since is not null from public.bot_wake where bot_id = '${bid}'`) === "t";
const status = (id) => sql(`select status from public.tasks where id = '${id}'`);

const ids = [];
for (const t of ["Today page: show the next action first", "Approvals: keep the question text visible", "Add project: say when a name is taken"]) {
  const mk = await call(CH, "create_task", { project_id: PID, title: t, owner_bot: BOT, done_test: "change described in a note", status: "next", details: "From Robert's app feedback" });
  check(!mk.err && mk.data?.task, "the chief files feedback: " + t.slice(0, 40)); ids.push(mk.data?.task);
}
check(queued(), "the project's bot has one wake queued");
check(wakeClaim().length === 0, "nothing goes out inside the grouping window");
sql(`update public.bot_wake set pending_since = now() - interval '11 minutes' where bot_id = '${bid}'`);
let w = wakeClaim();
check(w.length === 1 && w[0].waiting === 3, "after the window ONE wake goes out and says three tasks wait");
wakeOk(w);
check(!queued(), "the queue is empty once it went out");
for (const id of ids) {
  check(!(await call(BT, "claim_task", { task_id: id })).err, "the woken bot claims a task");
  await call(BT, "add_note", { task_id: id, text: "Done in a branch; picture attached for Robert." });
  check(!(await call(BT, "set_status", { task_id: id, to: "review" })).err && status(id) === "review", "and hands it in for review");
}
const brief = JSON.stringify((await call(CH, "my_brief")).data);
check(ids.every((id) => brief.includes(id)), "the chief sees all three waiting for review");
for (const id of ids) check(!(await call(CH, "review_task", { task_id: id, decision: "approve", note: "Looks right." })).err && status(id) === "done", "the chief signs one off");
check(sql(`select count(*) from public.tasks where id = any ('{${ids.join(",")}}') and status = 'done'`) === "3", "all three are done");
check(!queued(), "the bot is not woken again for finished work");
// the chief reads bots by their display name; the real name stays for tool calls
const mk4 = await call(CH, "create_task", { project_id: PID, title: "Which colour should the Today header be?", owner_bot: BOT, done_test: "owner answered", status: "next" });
await call(BT, "claim_task", { task_id: mk4.data?.task });
const q = await call(BT, "flag_needs_human", { task_id: mk4.data?.task, question: "Which colour?", kind: "information" });
const cb = (await call(CH, "my_brief")).data;
check(cb.questions_for_you?.some((x) => x.asked_by === BOT && x.asked_by_display === "Feedback Claude") && cb.bot_names?.[BOT] === "Feedback Claude", "the chief's brief names the bot by its display name and keeps the real name");
check(typeof cb.questions_hint === "string" && cb.questions_hint.includes("chief_answer"), "an open question carries the hint to record a chat answer with chief_answer");
const qid = cb.questions_for_you?.find((x) => x.asked_by === BOT)?.id;
check(!(await call(CH, "chief_answer", { task_id: qid, answer: "Blue", basis: "The owner answered me in chat at 08:00" })).err, "the chief records the owner's chat answer with chief_answer");
sql(`delete from public.bots where name in ('fb-chief', '${BOT}'); update public.bots set paused = false where id in (select id from public._fb_paused); drop table public._fb_paused;`);
console.log(bad ? "FAIL" : "PASS"); process.exit(bad ? 1 : 0);
