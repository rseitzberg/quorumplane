// Dry run: about 15 Claude projects (made-up names) joining through ONE connection at the same moment, then being approved and
// all working at once. Checks nothing is lost or mixed up, the limits hold, and the server stays quick.
// Usage: node scripts/test-many-joins.mjs   (needs supabase start, functions serve, and a fresh `supabase db reset`)
import { execFileSync } from "node:child_process";
const URL = process.env.MCP_URL ?? "http://127.0.0.1:54321/functions/v1/mcp";
const COUNT = Number(process.env.PROJECTS ?? 15);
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
sql(`delete from public.owners; insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-00000000f20f', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'many-owner@example.test') on conflict do nothing;
  insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-00000000f20f');
  update public.bots set paused = true where role = 'chief_of_staff';
  insert into public.bots (name, platform, role, lane_projects, token_hash, oauth_client_id) values
    ('many-claude', 'claude', 'worker', '{}', encode(extensions.digest('many-token', 'sha256'), 'hex'), 'many-client'),
    ('many-chief', 'grok', 'chief_of_staff', '{}', encode(extensions.digest('many-chief-token', 'sha256'), 'hex'), 'many-chief-client');`);
const T = "many-token";
const C = "many-chief-token";
const names = Array.from({ length: COUNT }, (_, i) => `Dry Run Project ${String(i + 1).padStart(2, "0")}`);
const brief = (nm) => `Purpose: marker ${nm.replace(/ /g, "-")}-only.\n` + "Project rule: made-up text for a dry run. ".repeat(60);

// 1. all projects ask to join at the same moment
const [joins, tJoin] = await timed(() => Promise.all(names.map((nm) => change(T, "request_to_join", { project_name: nm, purpose: "dry run", brief: brief(nm) }))));
check(joins.every((j) => j.data?.status === "pending"), `1 all ${COUNT} projects are told pending (${tJoin} ms for all)`);
const cards = JSON.parse(owner("select public.owner_join_requests()").split("\n").find((l) => l.startsWith("[")));
check(cards.length === COUNT && new Set(cards.map((c) => c.id)).size === COUNT, `1 the owner sees ${COUNT} separate cards`);
// the same project asking five times at once is still one card
const same = await Promise.all(Array.from({ length: 5 }, () => change(T, "request_to_join", { project_name: names[0], purpose: "again" })));
check(same.every((j) => j.data?.status === "pending") && JSON.parse(owner("select public.owner_join_requests()").split("\n").find((l) => l.startsWith("["))).length === COUNT, "1 asking five times at once for the same project still leaves one card");
const wo = (await call(C, "my_brief")).data?.waiting_for_owner;
check(wo?.joins === COUNT && wo.join_projects.length === 10, "1 the chief's brief says how many join requests wait for the owner, with up to 10 names");
check(sql("select public.joins_unnotified(0)") === String(COUNT), "1 requests nobody was alerted about are counted for the catch-up ping");
// 2. the owner approves them all
for (const c of cards) owner(`select public.owner_decide_join('${c.id}', 'approve', null, null, null, null)`);
const [again, tAgain] = await timed(() => Promise.all(names.map((nm) => change(T, "request_to_join", { project_name: nm }))));
const as = again.map((j) => j.data?.as);
check(again.every((j) => j.data?.status === "approved") && new Set(as).size === COUNT, `2 every project is approved with its own bot name (${tAgain} ms)`);
// 3. everyone starts a session at once: my_brief, get_rules, and sees only its own brief
const [rules, tRules] = await timed(() => Promise.all(as.map(async (a, i) => { const b = await read(T, "my_brief", {}, a); const r = await read(T, "get_rules", {}, a); return { b, r, i }; })));
check(rules.every((x) => !x.b.isError && !x.r.isError), `3 all ${COUNT} sessions start without a refusal (${tRules} ms)`);
const mark = (nm) => nm.replace(/ /g, "-") + "-only";
check(rules.every((x) => x.r.text.includes(mark(names[x.i]))), "3 each project's rules contain its own brief");
check(rules.every((x) => names.every((nm, j) => j === x.i || !x.r.text.includes(mark(nm)))), "3 and none of the other projects' briefs");
check(rules.every((x) => Number.isInteger(x.b.data?.rules_version) && x.b.data.rules_version > 0), "3 each gets a rules version to compare with next time");
// 4. all work at once: each creates its own task? (a worker may not) so each lists, reads, notes; the connection stays under its limit
const [work, tWork] = await timed(() => Promise.all(as.flatMap((a) => Array.from({ length: 10 }, () => read(T, "list_projects", {}, a)))));
check(work.every((w) => !w.isError), `4 ${COUNT * 10} calls from ${COUNT} projects at once all succeed (${tWork} ms)`);
check(sql("select count(*) from public.bot_usage_episodes where ended_at is null") === "0", "4 no usage warning or stop for ordinary work");
const calls = Number(sql("select coalesce(sum(calls),0) from public.bot_usage_hourly"));
check(calls >= COUNT * 10, `4 every call was counted (${calls})`);
// 5. one project bot stays within its own lane
const lane = sql(`select count(*) from public.bots b where b.parent_bot is not null and cardinality(b.lane_projects) <> 1`);
check(lane === "0", "5 each project bot has exactly its own project as its lane");
// 6. past joining: the chief gives each project a task, the project bot claims it, finishes it, the chief reviews it - all at once
const pid = Object.fromEntries(sql("select b.name || '|' || b.lane_projects[1] from public.bots b where b.parent_bot is not null").split("\n").map((l) => l.split("|")));
const [made, tMake] = await timed(() => Promise.all(as.map((a) => call(C, "create_task", { project_id: pid[a], title: `Dry run job for ${a}`, owner_bot: a, done_test: "A note says it is done", status: "next" }))));
check(made.every((m) => !m.isError && m.data?.status === "next"), `6 the chief creates and assigns ${COUNT} tasks at once (${tMake} ms)`);
const [briefs, tBr] = await timed(() => Promise.all(as.map((a) => read(T, "my_brief", {}, a))));
check(briefs.every((b, i) => b.data?.available?.some((t) => t.id === made[i].data.task)) && briefs.every((b, i) => b.data.available.every((t) => t.id === made[i].data.task)), `6 each bot's brief offers its own task and no one else's (${tBr} ms)`);
const [claims, tCl] = await timed(() => Promise.all(as.map((a, i) => change(T, "claim_task", { task_id: made[i].data.task }, a))));
check(claims.every((c) => !c.isError), `6 all ${COUNT} bots claim (${tCl} ms)` + claims.filter((c) => c.isError).map((c) => " " + c.text.slice(0, 80)).join(""));
const [revs, tRev] = await timed(() => Promise.all(as.map((a, i) => change(T, "set_status", { task_id: made[i].data.task, to: "review" }, a))));
check(revs.every((c) => !c.isError), `6 all send their task to review (${tRev} ms)`);
const [apps, tApp] = await timed(() => Promise.all(made.map((m) => call(C, "review_task", { task_id: m.data.task, decision: "approve", note: "The note says it is done, test met" }))));
if (apps[0].isError) console.log(apps[0].text);
check(apps.every((c) => !c.isError && c.data?.status === "done"), `6 the chief approves all ${COUNT} (${tApp} ms)`);
check(sql("select count(*) from public.tasks where title like 'Dry run job for %' and status = 'done'") === String(COUNT), "6 all tasks end done");
// picking the same task up again and again (release, send-back) uses one slot of the allowance, not many
{
  const a = as[COUNT - 1];
  const m = await call(C, "create_task", { project_id: pid[a], title: "Pick up again", owner_bot: a, done_test: "done", status: "next" });
  let all = true;
  for (let i = 0; i < 8; i++) { const c = await change(T, "claim_task", { task_id: m.data.task }, a); const r = await change(T, "release_task", { task_id: m.data.task }, a); if (c.isError || r.isError) all = false; }
  check(all, "6 claiming and releasing the same task eight times is never stopped by the weekly allowance");
}
// a second round shows how fast the weekly allowance of an open project is used up (it holds only while the starts limit is on; off by default)
sql("update public.deployment_settings set value = '1' where key = 'starts_limit_on'");
// new projects start on Focus (no allowance); the allowance belongs to Light, so set these projects to Light first
sql(`update public.projects set state = 'open' where id in (${Object.values(pid).map((x) => "'" + x + "'").join(",")})`);
let capHit = 0;
for (let round = 2; round <= 7 && !capHit; round++) {
  const r = await Promise.all(as.slice(0, 3).map(async (a) => {
    const m = await call(C, "create_task", { project_id: pid[a], title: `Round ${round} for ${a}`, owner_bot: a, done_test: "done", status: "next" });
    const c = await change(T, "claim_task", { task_id: m.data?.task }, a);
    if (!c.isError) { await change(T, "set_status", { task_id: m.data.task, to: "review" }, a); await call(C, "review_task", { task_id: m.data.task, decision: "approve", note: "Finished, test met" }); }
    return c;
  }));
  if (r.some((x) => x.isError && x.text.includes("project_cap_reached"))) { capHit = round; console.log("cap message: " + r.find((x) => x.isError).text); }
}
sql("update public.deployment_settings set value = '0' where key = 'starts_limit_on'");
check(capHit === 6, `6 an open project's allowance (default 5 claims a week) stops the 6th claim with a clear message (hit in round ${capHit})`);
console.log(`timings: create ${tMake} ms, brief ${tBr} ms, claim ${tCl} ms, review ${tRev} ms, approve ${tApp} ms`);
console.log(`timings: join ${tJoin} ms, approve ${tAgain} ms, session start ${tRules} ms, ${COUNT * 10} calls ${tWork} ms`);
console.log(bad ? `FAIL (${bad} of ${n})` : `PASS (${n} checks)`);
process.exit(bad ? 1 : 0);
