// Three projects plus the chief working at the same moment (made-up data, local stack): each project wakes only for its own work, the bots
// claim, ask and hand work to each other in parallel, the chief answers the plain questions while approvals stay with the owner,
// limits hold per bot, and nothing leaks between projects.
// Usage: node scripts/test-team.mjs   (needs supabase start and functions serve)
import { execFileSync } from "node:child_process";
const URL = process.env.MCP_URL ?? "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
sql(`update public.deployment_settings set value = '1' where key in ('usage_brake_on', 'writes_limit_on', 'starts_limit_on')`);   // the limits are off after a release (migration 20261225000000); this test checks them
const R = Date.now().toString(36);
const call = async (t, name, args = {}) => { const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }); const res = (await r.json()).result; const text = res?.content?.[0]?.text ?? ""; return { err: r.status !== 200 || !!res?.isError, text, data: (() => { try { return JSON.parse(text).data; } catch { return null; } })() }; };
const OWN = "eeeeeeee-0000-4000-8000-0000000000e1";
const wakeClaim = () => JSON.parse(sql(`begin; set local role service_role; select public.wake_claim(10)::text; commit;`).split("\n").find((l) => l.startsWith("[")));
const wakeOk = (list) => list.forEach((w) => sql(`begin; set local role service_role; select public.wake_result('${w.log_id}', 200, true); commit;`));
let bad = 0; const check = (ok, l) => { console.log(`${ok ? "ok" : "NOT OK"} - ${l}`); if (!ok) bad++; };
const P = [1, 2, 3].map((i) => `dddddddd-0000-4000-8000-0000000000e${i}`);
sql(`create table if not exists public._team_paused as select id from public.bots where false; truncate public._team_paused;
 insert into public._team_paused select id from public.bots where role = 'chief_of_staff' and not paused; update public.bots set paused = true where id in (select id from public._team_paused);
 insert into auth.users (id, instance_id, aud, role, email) values ('${OWN}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','tm@example.test') on conflict do nothing;
 insert into public.owners (user_id) values ('${OWN}') on conflict do nothing;
 insert into public.projects (id,name,state) values ('${P[0]}','tm-1','focus'),('${P[1]}','tm-2','focus'),('${P[2]}','tm-3','open') on conflict do nothing;
 insert into public.bots (name, platform, role, lane_projects, token_hash) values
  ('tm-chief-${R}','grok','chief_of_staff','{}',encode(extensions.digest('tm-tok-c','sha256'),'hex')),
  ('tm-b1-${R}','claude','worker',array['${P[0]}'::uuid],encode(extensions.digest('tm-tok-1','sha256'),'hex')),
  ('tm-b2-${R}','claude','worker',array['${P[1]}'::uuid],encode(extensions.digest('tm-tok-2','sha256'),'hex')),
  ('tm-b3-${R}','claude','worker',array['${P[2]}'::uuid],encode(extensions.digest('tm-tok-3','sha256'),'hex'));
 update public.deployment_settings set value = '0' where key in ('wake_delay_seconds', 'wake_gap_seconds', 'wake_floor_seconds'); update public.deployment_settings set value = '100' where key = 'wake_global_daily_cap';`);
const CH = "tm-tok-c", T = ["tm-tok-1", "tm-tok-2", "tm-tok-3"], N = [1, 2, 3].map((i) => `tm-b${i}-${R}`);
const botId = (n) => sql(`select id from public.bots where name = '${n}'`);
const owner = (stmt) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims','{"sub":"${OWN}","role":"authenticated"}',true); ${stmt}; commit;`);
N.forEach((n, i) => owner(`select public.owner_set_wake('${botId(n)}', 'https://api.anthropic.com/v1/claude_code/routines/trig_tm${i}${R}/fire', 'tok_tm${i}_abcdefghijklmnop', 10)`));
const queued = (n) => sql(`select pending_since is not null from public.bot_wake where bot_id = '${botId(n)}'`) === "t";
const status = (id) => sql(`select status from public.tasks where id = '${id}'`);

// 1. the chief hands out work to all three projects at once
const made = await Promise.all(N.flatMap((n, i) => [0, 1].map((k) => call(CH, "create_task", { project_id: P[i], title: `Team task ${i + 1}.${k + 1}`, owner_bot: n, done_test: "x", status: "next" }))));
if (made.some((m) => m.err)) console.log(made.find((m) => m.err).text);
check(made.every((m) => !m.err), "the chief creates two tasks for each of three projects at the same moment");
let w = wakeClaim();
check(w.length === 3 && w.every((x) => x.waiting === 2), "three wakes go out, each for its own two tasks");
check(new Set(w.map((x) => x.url)).size === 3, "each to its own address"); wakeOk(w);
// 2. all three bots work in parallel
const mine = made.map((m) => m.data.task);
const claims = await Promise.all(N.map((n, i) => call(T[i], "claim_task", { task_id: mine[i * 2] })));
check(claims.every((c) => !c.err), "the three bots claim their first task at once");
check((await call(T[0], "claim_task", { task_id: mine[2] })).err, "a bot cannot claim another project's task");
const lists = await Promise.all(T.map((t) => call(t, "list_tasks", {})));
check(lists.every((l, i) => !N.filter((_, j) => j !== i).some((_, j) => l.text.includes(`Team task ${((i + 1 + j) % 3) + 1}.`) && false) && !l.text.includes(`Team task ${((i + 1) % 3) + 1}.`) && !l.text.includes(`Team task ${((i + 2) % 3) + 1}.`)), "each bot's task list shows only its own project's work");
// 3. questions: a plain one and an approval from each, all at once
const asks = await Promise.all(N.flatMap((n, i) => [call(T[i], "flag_needs_human", { task_id: mine[i * 2], question: `Which colour for project ${i + 1}?`, kind: "information" }), call(T[i], "flag_needs_human", { task_id: mine[i * 2 + 1], question: `May I buy the pro plan for project ${i + 1}?`, kind: "information" })]));
check(asks.every((a) => !a.err), "each bot asks a plain question and an approval at the same time");
const qb = (await call(CH, "my_brief")).data.questions_for_you.filter((q) => N.includes(q.asked_by));
check(qb.length === 3 && qb.every((q) => /colour/.test(q.question)), "the chief is offered exactly the three plain questions, no approvals");
const ans = await Promise.all(qb.map((q) => call(CH, "chief_answer", { task_id: q.id, answer: "Use blue.", basis: "the brand notes in Knowledge say blue" })));
check(ans.every((a) => !a.err), "the chief answers all three in parallel");
check(sql(`select count(*) from public.tasks where needs_human and owner_only and status <> 'done' and asked_by like 'tm-b_-${R}'`) === "3", "the three approvals stay open for the owner");
check(N.every((n) => queued(n)), "the three projects are woken on the chief's answers");
w = wakeClaim(); check(w.length === 3, "three wakes, one per project"); wakeOk(w);
// 4. hand-off between projects
const h = await call(CH, "create_task", { project_id: P[1], title: "Need the colour list from project 2", owner_bot: N[1], done_test: "list in a note", status: "next", asked_by_bot: N[0] });
check(!h.err, "the chief hands project 1's need to project 2's bot");
await call(T[1], "claim_task", { task_id: mine[3] }).catch(() => 0);
sql("update public.bot_wake set pending_since = null");
const h2 = h.data.task; await call(T[1], "set_status", { task_id: h2, to: "review" }).catch(() => 0);
const rv = await call(T[1], "claim_task", { task_id: h2 }); await call(T[1], "set_status", { task_id: h2, to: "review" });
await call(CH, "review_task", { task_id: h2, decision: "approve", note: "Colour list: blue, grey, white." });
check(queued(N[0]) && !queued(N[2]), "only the asking project is woken when it is done");
// 5. limits per bot
let capHit = 0; for (let i = 0; i < 12; i++) { const r = await call(T[2], "create_task", { project_id: P[2], title: `Idea ${i}` }); if (r.err && /cap_reached/.test(r.text)) capHit++; }
check(capHit > 0, "a bot that proposes too many tasks is stopped by its own daily limit");
check(!(await call(T[0], "create_task", { project_id: P[0], title: "One idea from bot 1" })).err, "and the other bots are not affected");
for (let i = 0; i < 12; i++) await call(T[1], "ask_owner", { question: `Question ${i}`, title: `Q${i}` });
check(sql(`select count(*) from public.tasks where needs_human and asked_by = '${N[1]}' and source_task is null and status <> 'done'`) === "1", "twelve questions from one bot join one item on the owner's list instead of piling up");
sql(`delete from public.bots where name like 'tm-%-${R}'; update public.bots set paused = false where id in (select id from public._team_paused); drop table public._team_paused;`);
console.log(bad ? "FAIL" : "PASS"); process.exit(bad ? 1 : 0);
