// The whole loop past the first wake, and work passing between two projects (made-up data, local stack).
//  1. chief hands a task to a project bot -> bot is woken -> bot asks Robert -> Robert answers -> bot is woken again
//     -> bot sends it to review -> chief sends it back once -> bot is woken -> second try accepted. At every step
//     someone is told (a wake is queued, an item is on Robert's list, or the chief has it to review).
//  2. a bot in project A needs something from project B: the chief hands it to B's bot saying who asked; B is woken;
//     when it is done A is woken and sees the answer in its brief.
// Usage: node scripts/test-loop.mjs   (needs supabase start and functions serve)
import { execFileSync } from "node:child_process";
const URL = process.env.MCP_URL ?? "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
sql(`update public.deployment_settings set value = '1' where key in ('usage_brake_on', 'writes_limit_on', 'starts_limit_on')`);   // the limits are off after a release (migration 20261225000000); this test checks them
const R = Date.now().toString(36);
const call = async (t, name, args = {}) => { const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }); const res = (await r.json()).result; const text = res?.content?.[0]?.text ?? ""; return { err: r.status !== 200 || !!res?.isError, text, data: (() => { try { return JSON.parse(text).data; } catch { return null; } })() }; };
const OWN = "eeeeeeee-0000-4000-8000-0000000000d1", PA = "dddddddd-0000-4000-8000-0000000000d1", PB = "dddddddd-0000-4000-8000-0000000000d2";
const owner = (stmt) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims','{"sub":"${OWN}","role":"authenticated"}',true); ${stmt}; commit;`);
const wakeClaim = () => JSON.parse(sql(`begin; set local role service_role; select public.wake_claim(10)::text; commit;`).split("\n").find((l) => l.startsWith("[")));
const wakeOk = (list) => list.forEach((w) => sql(`begin; set local role service_role; select public.wake_result('${w.log_id}', 200, true); commit;`));
let bad = 0; const check = (ok, l) => { console.log(`${ok ? "ok" : "NOT OK"} - ${l}`); if (!ok) bad++; };
sql(`create table if not exists public._loop_paused as select id from public.bots where false; truncate public._loop_paused;
 insert into public._loop_paused select id from public.bots where role = 'chief_of_staff' and not paused; update public.bots set paused = true where id in (select id from public._loop_paused);
 insert into auth.users (id, instance_id, aud, role, email) values ('${OWN}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','d1@example.test') on conflict do nothing;
 insert into public.owners (user_id) values ('${OWN}') on conflict do nothing;
 insert into public.projects (id,name,state) values ('${PA}','loop-a','focus'),('${PB}','loop-b','focus') on conflict do nothing;
 insert into public.bots (name, platform, role, lane_projects, token_hash) values
  ('lp-chief-${R}','grok','chief_of_staff','{}',encode(extensions.digest('lp-tok-chief','sha256'),'hex')),
  ('lp-a-${R}','claude','worker',array['${PA}'::uuid],encode(extensions.digest('lp-tok-a','sha256'),'hex')),
  ('lp-b-${R}','claude','worker',array['${PB}'::uuid],encode(extensions.digest('lp-tok-b','sha256'),'hex'));
 update public.deployment_settings set value = '0' where key in ('wake_delay_seconds', 'wake_gap_seconds', 'wake_floor_seconds'); update public.deployment_settings set value = '100' where key = 'wake_global_daily_cap';`);
const [CH, A, B] = ["lp-tok-chief", "lp-tok-a", "lp-tok-b"], NA = `lp-a-${R}`, NB = `lp-b-${R}`;
const botId = (n) => sql(`select id from public.bots where name = '${n}'`);
for (const [n, k] of [[NA, "a"], [NB, "b"]]) owner(`select public.owner_set_wake('${botId(n)}', 'https://api.anthropic.com/v1/claude_code/routines/trig_lp${k}${R}/fire', 'tok_lp${k}_abcdefghijklmnop', 20)`);
const queued = (n) => sql(`select pending_since is not null from public.bot_wake where bot_id = '${botId(n)}'`) === "t";
const status = (id) => sql(`select status from public.tasks where id = '${id}'`);

// ---- 1. the loop
const mk = await call(CH, "create_task", { project_id: PA, title: "Loop task", owner_bot: NA, done_test: "x works", status: "next" });
const T = mk.data?.task; check(!mk.err && T, "chief hands a task to the project bot: " + mk.text.slice(0, 60));
check(queued(NA), "the bot has a wake queued");
let w = wakeClaim(); check(w.length === 1 && w[0].waiting === 1, "the wake goes out for exactly its one waiting task"); wakeOk(w);
check(!(await call(A, "claim_task", { task_id: T })).err, "the woken bot claims the task");
const fl = await call(A, "flag_needs_human", { task_id: T, question: "1. Which colour?" });
check(!fl.err && status(T) === "waiting", "it asks Robert and the task waits");
const item = fl.data?.task;
check(sql(`select count(*) from public.tasks where id = '${item}' and needs_human and status = 'inbox' and owner = 'robert'`) === "1", "the question is on Robert's list (someone is told)");
check(!queued(NA), "no wake is queued while only Robert can move it");
owner(`select public.owner_complete_task('${item}', 'Blue')`);
check(status(T) === "next", "Robert's answer puts the task back in next");
check(queued(NA), "and wakes the bot again");
w = wakeClaim(); check(w.length === 1, "second wake goes out"); wakeOk(w);
check((await call(A, "get_task", { task_id: T })).text.includes("Blue"), "the bot can read the answer");
await call(A, "claim_task", { task_id: T });
check(!(await call(A, "set_status", { task_id: T, to: "review" })).err && status(T) === "review", "the bot sends it to review");
check(JSON.stringify((await call(CH, "my_brief")).data).includes(T), "the chief sees it waiting for review (someone is told)");
check(!(await call(CH, "review_task", { task_id: T, decision: "send_back", note: "Needs the second page too." })).err && status(T) === "next", "the chief sends it back once");
check(queued(NA), "the bot is woken for the second try");
w = wakeClaim(); check(w.length === 1, "third wake goes out"); wakeOk(w);
await call(A, "claim_task", { task_id: T }); await call(A, "set_status", { task_id: T, to: "review" });
check(!(await call(CH, "review_task", { task_id: T, decision: "approve", note: "Second page is there now." })).err && status(T) === "done", "the second try is accepted");
check(sql(`select retries from public.tasks where id = '${T}'`) === "1", "one send-back recorded");

// ---- 2. work between two projects
const rq = await call(CH, "create_task", { project_id: PB, title: "Need the dimensions from B", owner_bot: NB, done_test: "dimensions in a note", status: "next", asked_by_bot: NA });
const T2 = rq.data?.task; check(!rq.err && T2, "chief passes A's need to B's bot, naming who asked: " + rq.text.slice(0, 60));
check((await call(A, "create_task", { project_id: PB, title: "x", asked_by_bot: NB })).err, "a project bot cannot name another asker");
check(queued(NB) && !queued(NA), "only B's bot is woken");
w = wakeClaim(); check(w.length === 1 && w[0].url.includes(`lp${"b"}${R}`), "the wake goes to B's own address only"); wakeOk(w);
await call(B, "claim_task", { task_id: T2 });
await call(B, "add_note", { task_id: T2, text: "Dimensions: 4 by 6." });
await call(B, "set_status", { task_id: T2, to: "review" });
check(!queued(NA), "A is not woken before the work is accepted");
await call(CH, "review_task", { task_id: T2, decision: "approve", note: "Dimensions: 4 by 6, as B's note says." });
check(status(T2) === "done" && queued(NA), "when it is accepted A is woken");
w = wakeClaim(); check(w.length === 1 && w[0].waiting === 1, "A's wake says one answer is waiting"); wakeOk(w);
const mb = JSON.stringify((await call(A, "my_brief")).data);
check(mb.includes("Need the dimensions from B") && mb.includes("4 by 6"), "A's brief shows its request and the answer (the latest note, here the chief's sign-off)");
check(!JSON.stringify((await call(B, "my_brief")).data).includes(PA), "B's brief shows nothing from A's project");

// ---- 3. the chief answers first
const T3 = (await call(CH, "create_task", { project_id: PA, title: "Chief-first task", owner_bot: NA, done_test: "x", status: "next" })).data?.task;
wakeOk(wakeClaim()); await call(A, "claim_task", { task_id: T3 });
const q1 = (await call(A, "flag_needs_human", { task_id: T3, question: "Which heading colour do the brand notes want?", kind: "information" })).data?.task;
check(JSON.stringify((await call(CH, "my_brief")).data.questions_for_you).includes(q1), "the plain question is in the chief's questions_for_you");
check((await call(A, "chief_answer", { task_id: q1, answer: "x", basis: "a long enough basis" })).err, "a worker cannot answer for the chief");
check(!(await call(CH, "chief_answer", { task_id: q1, answer: "Blue.", basis: "the brand notes in Knowledge say blue" })).err, "the chief answers it");
check(status(T3) === "next" && queued(NA), "the task goes back to next and the project is woken on the chief's answer");
wakeOk(wakeClaim());
check((await call(A, "get_task", { task_id: T3 })).text.includes("not from the owner"), "the bot sees the answer marked as the chief's");
owner(`select public.owner_correct_chief_answer('${q1}', 'Actually green')`);
check(queued(NA) && (await call(A, "get_task", { task_id: T3 })).text.includes("Correction from the owner"), "Robert's correction reaches the bot and wakes it");
await call(A, "claim_task", { task_id: T3 });
const q2 = (await call(A, "flag_needs_human", { task_id: T3, question: "Can I buy the paid plan for 20 dollars?", kind: "information" })).data?.task;
check(!JSON.stringify((await call(CH, "my_brief")).data.questions_for_you).includes(q2), "a money question is not offered to the chief");
check((await call(CH, "chief_answer", { task_id: q2, answer: "Yes", basis: "seems fine to me, really" })).err, "and the chief is refused when it tries");
const q3 = (await call(A, "flag_needs_human", { task_id: T3, question: "Two layouts are possible, which one?", kind: "information" })).data?.task;
check(!(await call(CH, "relay_to_owner", { task_id: q3, summary: "Needs your pick of layout." })).err, "the chief passes a hard question on");
check(sql(`select chief_state from public.tasks where id = '${q3}'`) === "passed" && status(T3) === "waiting", "it shows as passed on and the task keeps waiting");
sql(`update public.tasks set created_at = now() - interval '20 minutes' where id = '${q2}'`);
check(sql(`select count(*) from public.tasks where id = '${q2}' and owner_only`) === "1", "the money question stays the owner's from the start");
// ---- 4. a plan is approved, the project proposes follow-up tasks, the chief sorts them, the project wakes and starts
sql("update public.bot_wake set pending_since = null");
const p1 = await call(A, "create_task", { project_id: PA, title: "Phase 1: convert the manual" });
const p2 = await call(A, "create_task", { project_id: PA, title: "Phase 2: build the index" });
check(!p1.err && !p2.err && p1.data?.status === "inbox", "the project bot proposes two tasks (they land in the inbox)");
check(!queued(NA), "proposing wakes nobody");
const pb = (await call(CH, "my_brief")).data.proposed_tasks;
check(pb.count >= 2 && JSON.stringify(pb.tasks).includes(p1.data.task) && JSON.stringify(pb.tasks).includes(`lp-a-${R}`), "the chief's brief lists them with who proposed them");
check(!(await call(A, "my_brief")).data.proposed_tasks, "a project bot does not see that list");
check(!(await call(CH, "update_task", { task_id: p1.data.task, owner_bot: NA, done_test: "converted file exists", status: "next" })).err, "the chief sorts the first: owner, done test, next");
check(!(await call(CH, "update_task", { task_id: p2.data.task, status: "someday" })).err, "and parks the second");
check(queued(NA), "the project is woken");
w = wakeClaim(); check(w.length === 1 && w[0].waiting === 1, "the wake is for exactly the one started task"); wakeOk(w);
check(!(await call(A, "claim_task", { task_id: p1.data.task })).err, "the project claims it and starts");
check(!(await call(CH, "my_brief")).data.proposed_tasks.tasks.some((t) => t.id === p1.data.task || t.id === p2.data.task), "nothing sorted is left in the chief's list");
// ---- 5. a sprint: the chief proposes, the owner approves, the bots work, reports come in, it closes, the next one is proposed
sql("update public.bot_wake set pending_since = null");
const tasksJson = [1, 2, 3].map((i) => ({ title: `Sprint task ${i}`, done_test: `done ${i}`, owner_bot: NA }));
const sp = await call(CH, "propose_sprint", { project_id: PA, goal: "Get the first pages converted", days: 7, tasks: tasksJson });
check(!sp.err && sp.data?.sprint, "the chief proposes a sprint for a focus project: " + sp.text.slice(0, 50));
check(!queued(NA) && !(JSON.stringify((await call(A, "my_brief")).data.sprints).includes(sp.data.sprint)), "nothing starts and the bots see no sprint until the owner approves");
owner(`select public.owner_decide_proposal('${sp.data.proposal}', true)`);
check(queued(NA), "approving the sprint wakes the bot that owns its tasks");
w = wakeClaim(); check(w.length === 1 && w[0].waiting >= 3, "the wake says three tasks are waiting"); wakeOk(w);
let sb = (await call(A, "my_brief")).data.sprints.find((x) => x.id === sp.data.sprint);
check(sb && sb.days_left >= 6 && sb.report_due === false && sb.tasks_open === 3, "the bot's brief shows the sprint with days left, three tasks open and no report due yet");
const st = sql(`select id from public.tasks where sprint_id = '${sp.data.sprint}' order by title limit 1`);
await call(A, "claim_task", { task_id: st }); await call(A, "set_status", { task_id: st, to: "review" });
await call(CH, "review_task", { task_id: st, decision: "approve", note: "Done test met for sprint task 1." });
check(status(st) === "done", "work inside the sprint goes through claim, review and sign-off as usual");
sql(`update public.sprints set ends_at = now() + interval '20 hours' where id = '${sp.data.sprint}'`);
sql("update public.bot_wake set pending_since = null");
const tk = JSON.parse(sql("begin; set local role service_role; select public.sprint_tick()::text; commit;").split("\n").find((l) => l.startsWith("{")));
check(tk.ending === 1, "a day before the end the tick asks for reports");
check(queued(NA) && !queued(NB), "only the bot that owns sprint tasks is woken for its report");
w = wakeClaim(); check(w.length === 1 && w[0].waiting >= 1, "the wake counts the report as waiting work"); wakeOk(w);
sb = (await call(A, "my_brief")).data.sprints.find((x) => x.id === sp.data.sprint);
check(sb.report_due === true, "the bot's brief says its report is due");
check(!(await call(A, "submit_sprint_report", { sprint_id: sp.data.sprint, done: [st], not_done: "two tasks", learned: "pages convert fine", proposed_next: "do the rest" })).err, "the bot files its report");
check((await call(A, "submit_sprint_report", { sprint_id: sp.data.sprint, done: [] })).err, "a second report is refused");
const cb = (await call(CH, "my_brief")).data.sprints.find((x) => x.id === sp.data.sprint);
check(cb && cb.reports_filed === 1 && cb.tasks_done === 1, "the chief's brief shows the report filed and one task done");
const cl = JSON.parse(owner(`select public.owner_close_sprint('${sp.data.sprint}', 'Good week')`).split("\n").find((l) => l.includes("leftovers")));
check(cl.leftovers === 2, "the owner closes it and the two unfinished tasks go back to next");
const tk2 = JSON.parse(sql("begin; set local role service_role; select public.sprint_tick()::text; commit;").split("\n").find((l) => l.startsWith("{")));
check(tk2.closed === 1, "the chief is told once that it closed");
check(JSON.stringify((await call(CH, "my_brief")).data.sprints).includes("closed"), "and sees it with its reports");
check(!(await call(CH, "propose_sprint", { project_id: PA, goal: "Convert the rest", days: 7, tasks: tasksJson })).err, "the next sprint can be proposed");
sql(`delete from public.bots where name like 'lp-%-${R}'; update public.bots set paused = false where id in (select id from public._loop_paused); drop table public._loop_paused;`);
console.log(bad ? "FAIL" : "PASS"); process.exit(bad ? 1 : 0);
