// Two worker bots in ONE project plus the chief (made-up data, local stack): work for one bot starts only that bot,
// two bots cannot both take one task, a hand-off between them works, a question wakes only the bot that asked,
// a bot with a second project keeps the two apart, and Pause stops both.
// Usage: node scripts/test-same-project.mjs   (needs supabase start and functions serve)
import { execFileSync } from "node:child_process";
const URL = process.env.MCP_URL ?? "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
const R = Date.now().toString(36);
const call = async (t, name, args = {}) => { const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }); const res = (await r.json()).result; const text = res?.content?.[0]?.text ?? ""; return { err: r.status !== 200 || !!res?.isError, text, data: (() => { try { return JSON.parse(text).data; } catch { return null; } })() }; };
const OWN = "eeeeeeee-0000-4000-8000-0000000000f1";
const wakeClaim = () => JSON.parse(sql(`begin; set local role service_role; select public.wake_claim(10)::text; commit;`).split("\n").find((l) => l.startsWith("[")));
const wakeOk = (list) => list.forEach((w) => sql(`begin; set local role service_role; select public.wake_result('${w.log_id}', 200, true); commit;`));
let bad = 0; const check = (ok, l) => { console.log(`${ok ? "ok" : "NOT OK"} - ${l}`); if (!ok) bad++; };
const P = ["dddddddd-0000-4000-8000-0000000000f1", "dddddddd-0000-4000-8000-0000000000f2"];
sql(`create table if not exists public._sp_paused as select id from public.bots where false; truncate public._sp_paused;
 update public.deployment_settings set value = '0' where key in ('wake_delay_seconds', 'wake_gap_seconds', 'wake_floor_seconds'); update public.deployment_settings set value = '100' where key = 'wake_global_daily_cap';
 insert into public._sp_paused select id from public.bots where role = 'chief_of_staff' and not paused; update public.bots set paused = true where id in (select id from public._sp_paused);
 insert into auth.users (id, instance_id, aud, role, email) values ('${OWN}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sp@example.test') on conflict do nothing;
 insert into public.owners (user_id) values ('${OWN}') on conflict do nothing;
 insert into public.projects (id,name,state) values ('${P[0]}','sp-main','focus'),('${P[1]}','sp-other','focus') on conflict do nothing;
 insert into public.bots (name, platform, role, lane_projects, token_hash) values
  ('sp-chief-${R}','grok','chief_of_staff','{}',encode(extensions.digest('sp-tok-c','sha256'),'hex')),
  ('sp-a-${R}','claude','worker',array['${P[0]}'::uuid, '${P[1]}'::uuid],encode(extensions.digest('sp-tok-a','sha256'),'hex')),
  ('sp-b-${R}','claude','worker',array['${P[0]}'::uuid],encode(extensions.digest('sp-tok-b','sha256'),'hex'));
 update public.deployment_settings set value = '0' where key = 'wake_group_seconds'; update public.deployment_settings set value = '100' where key = 'wake_global_daily_cap';`);
const CH = "sp-tok-c", TA = "sp-tok-a", TB = "sp-tok-b", A = `sp-a-${R}`, B = `sp-b-${R}`;
const botId = (n) => sql(`select id from public.bots where name = '${n}'`);
const owner = (stmt) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims','{"sub":"${OWN}","role":"authenticated"}',true); ${stmt}; commit;`);
[A, B].forEach((n, i) => owner(`select public.owner_set_wake('${botId(n)}', 'https://api.anthropic.com/v1/claude_code/routines/trig_sp${i}${R}/fire', 'tok_sp${i}_abcdefghijklmnop', 10)`));
const queued = (n) => sql(`select pending_since is not null from public.bot_wake where bot_id = '${botId(n)}'`) === "t";
const clear = () => sql("update public.bot_wake set pending_since = null");
const status = (id) => sql(`select status from public.tasks where id = '${id}'`);
const level = (id, l) => owner(`select public.owner_set_project_level('${id}', '${l}')`);

// 1. work for one bot starts only that bot
const ta = await call(CH, "create_task", { project_id: P[0], title: "For A", owner_bot: A, done_test: "x", status: "next" });
check(!ta.err && queued(A) && !queued(B), "a task for bot A wakes A and not B");
let w = wakeClaim(); check(w.length === 1 && new Set(w.map((x) => x.url)).size === 1, "one wake goes out"); wakeOk(w);
const tu = await call(CH, "create_task", { project_id: P[0], title: "For nobody yet", done_test: "x" });
console.log("   (no-owner create: " + tu.text.slice(0, 200) + ")");
check(!tu.err && !queued(B), "a task with no owner starts nobody");
const tb = await call(CH, "create_task", { project_id: P[0], title: "For B", owner_bot: B, done_test: "x", status: "next" });
check(!tb.err && queued(B), "a task for bot B wakes B");
w = wakeClaim(); wakeOk(w); clear();

// 2. each one's own work, and a mix-up
const ca = await call(TA, "claim_task", { task_id: ta.data.task });
check(!ca.err, "A claims its own task");
const cx = await call(TA, "claim_task", { task_id: tb.data.task });
console.log(`   (A claims B's assigned task: ${cx.err ? "refused" : "allowed"}${cx.err ? " - " + cx.text.slice(0, 90) : ""})`);
check(cx.err, "A cannot take a task that is assigned to B");
// 3. two bots go for the same task at the same moment
const tr = await call(CH, "create_task", { project_id: P[0], title: "Race", owner_bot: A, done_test: "x", status: "next" }); clear();
const race = await Promise.all([call(TA, "claim_task", { task_id: tr.data.task }), call(TB, "claim_task", { task_id: tr.data.task })]);
check(race.filter((r) => !r.err).length === 1 && !race[0].err, "when both reach for A's task at once, only A gets it");
const ci = await Promise.all([call(TA, "claim_task", { task_id: tu.data.task }), call(TB, "claim_task", { task_id: tu.data.task })]);
console.log(`   (both claim an unsorted inbox task: ${ci.map((c) => (c.err ? "refused" : "allowed")).join(", ")})`);
check(ci.every((c) => c.err), "nobody can claim an unsorted task");
// 4. both see the shared project, and each sees who holds what
const la = await call(TA, "list_tasks", { project_id: P[0] }), lb = await call(TB, "list_tasks", { project_id: P[0] });
check(la.text.includes("For B") && lb.text.includes("For A"), "both bots see the whole project's tasks, so they can tell who is on what");
// 5. a hand-off inside the project: A proposes, the chief sorts it to B
const ho = await call(TA, "create_task", { project_id: P[0], title: "B please check A's work", details: "for B" });
check(!ho.err && !queued(B) && !queued(A), "A proposes a task: it lands unsorted and wakes nobody");
const cs = await call(CH, "update_task", { task_id: ho.data.task, owner_bot: B, done_test: "checked", status: "next" });
check(!cs.err && queued(B) && !queued(A), "the chief sorts it to B: B is woken, A is not");
clear();
await call(TB, "claim_task", { task_id: ho.data.task }); await call(TB, "set_status", { task_id: ho.data.task, to: "review" });
const rv = await call(CH, "review_task", { task_id: ho.data.task, decision: "approve", note: "Checked." });
check(!rv.err, "B hands it in and the chief signs it off");
clear();
// 6. a question from one bot wakes only that bot on the answer
const q = await call(TB, "flag_needs_human", { task_id: tb.data.task, question: "Which paint colour?", kind: "information" });
check(!q.err, "B asks a plain question");
const brief = (await call(CH, "my_brief")).data;
const mine = (brief.questions_for_you ?? []).filter((x) => x.asked_by === B);
check(mine.length === 1, "the chief sees the question and who asked");
await call(CH, "chief_answer", { task_id: mine[0].id, answer: "Blue.", basis: "the brand notes in Knowledge say blue" });
check(queued(B) && !queued(A), "the answer wakes B and not A");
clear();
// 7. a bot in two projects: work in the other project does not start the wrong place, and Pause on one project is respected
const to = await call(CH, "create_task", { project_id: P[1], title: "Other project work", owner_bot: A, done_test: "x", status: "next" });
check(!to.err && queued(A) && !queued(B), "work in A's second project wakes A only");
clear(); wakeClaim().forEach((x) => x); sql("update public.bot_wake set pending_since = null");
level(P[1], "pause");
const tp = await call(CH, "create_task", { project_id: P[1], title: "Waiting while paused", owner_bot: A, done_test: "x", status: "next" });
console.log(`   (new task in a paused project: ${tp.err ? "refused - " + tp.text.slice(0, 80) : "ok"})`);
check(!queued(A), "Pause on A's second project does not start A for that project's work");
const tm = await call(CH, "create_task", { project_id: P[0], title: "Main still works", owner_bot: A, done_test: "x", status: "next" });
check(!tm.err && queued(A), "A is still woken for the main project, which is not paused");
clear();
// 8. Pause on the shared project stops both
level(P[0], "pause");
const blocked = await Promise.all([call(TA, "create_task", { project_id: P[0], title: "A idea" }), call(TB, "create_task", { project_id: P[0], title: "B idea" })]);
const parked = blocked.every((b) => b.err && /project_parked/.test(b.text));
if (!parked) console.log(`   (got: ${JSON.stringify(blocked.map((b) => [b.err, b.text.slice(0, 200)]))})`);
check(parked, "Pause refuses new tasks from both bots");
const cl = await Promise.all([call(TA, "claim_task", { task_id: tm.data.task }), call(TB, "claim_task", { task_id: tb.data.task })]);
check(cl.every((c) => c.err), "and both are refused when they try to claim");
sql("select public.wake_claim(0)") ; // nothing should be pending
check(!queued(A) && !queued(B), "nothing is queued for either bot while the project is paused");
level(P[0], "focus"); level(P[1], "focus");
// 9. leftover work wakes the right bot after the pause lifts
const left = wakeClaim(); console.log(`   (wakes right after Pause lifts: ${left.length})`); wakeOk(left);
sql(`delete from public.bots where name like 'sp-%-${R}'; update public.bots set paused = false where id in (select id from public._sp_paused); drop table public._sp_paused;`);
console.log(bad ? "FAIL" : "PASS"); process.exit(bad ? 1 : 0);
