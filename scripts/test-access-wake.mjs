// The start-address path for private-project access, end to end against the real rules server with a FAKE start address (made-up data):
// approval fires the project's own start address with a one-time code; the run collects its key; a late code, a repeated code,
// two requests at once and a failed start. Needs: supabase start, functions served with WAKE_TEST_ORIGIN set (see ci.yml).
import { execFileSync } from "node:child_process";
import http from "node:http";
const R = Date.now().toString(36), BASE = "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
let bad = 0; const check = (ok, l) => { console.log(`${ok ? "ok" : "NOT OK"} - ${l}`); if (!ok) bad++; };
const OWNER = "eeeeeeee-0000-4000-8000-0000000000a1";
const gw = process.env.FAKE_HOST ?? execFileSync("docker", ["network", "inspect", "supabase_network_quorumplane", "--format", "{{(index .IPAM.Config 0).Gateway}}"], { encoding: "utf8" }).trim();
const hits = []; let mode = "ok";
const fake = http.createServer((q, s) => { let b = ""; q.on("data", (d) => (b += d)); q.on("end", () => { hits.push({ url: q.url, auth: q.headers.authorization, body: b }); s.writeHead(mode === "fail" ? 500 : 200); s.end("{}"); }); }).listen(18999, "0.0.0.0");
await new Promise((r) => fake.on("listening", r));
const ORIGIN = `http://${gw}:${fake.address().port}`;
const idOf = (n) => sql(`select id from public.bots where name = '${n}'`);
const owner = (stmt) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims','{"sub":"${OWNER}","role":"authenticated"}',true); ${stmt}; commit;`).split("\n");
sql(`
 insert into auth.users (id, instance_id, aud, role, email) values ('${OWNER}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','aw-owner@example.test') on conflict do nothing;
 insert into public.owners (user_id) values ('${OWNER}') on conflict do nothing;
 update public.deployment_settings set value = '1' where key in ('usage_brake_on', 'writes_limit_on', 'starts_limit_on');
 insert into public.projects (id, name, state, private) values ('dddddddd-0000-4000-8000-0000000000a1','aw-private-1-${R}','open',true), ('dddddddd-0000-4000-8000-0000000000a2','aw-private-2-${R}','open',true), ('dddddddd-0000-4000-8000-0000000000a3','aw-private-3-${R}','open',true);
 insert into public.bots (name, platform, role, lane_projects, token_hash) values ('aw-conn-${R}','claude','worker','{}',encode(extensions.digest('aw-tok','sha256'),'hex'));
 select public._add_sub_bot('test', (select id from public.bots where name = 'aw-conn-${R}'), 'aw-1-${R}', 'worker', '{}');
 select public._add_sub_bot('test', (select id from public.bots where name = 'aw-conn-${R}'), 'aw-2-${R}', 'worker', '{}');
 select public._add_sub_bot('test', (select id from public.bots where name = 'aw-conn-${R}'), 'aw-3-${R}', 'worker', '{}');`);
// a fake start address for each project bot (the real one is checked by owner_set_wake; here we write the same rows)
for (const n of [1, 2, 3]) sql(`
 with s as (select vault.create_secret('{"url":"${ORIGIN}/fire-${n}-${R}/fire","token":"fake-token-${n}"}', 'aw-wake-${n}-${R}') as id)
 insert into public.bot_wake (bot_id, secret_id, daily_cap, enabled) select (select id from public.bots where name = 'aw-${n}-${R}'), id, 10, true from s;`);
const CONN = idOf(`aw-conn-${R}`);
const ask = (n, p) => sql(`select public.request_project_access('${CONN}', 'aw-private-${p}-${R}', 'aw-${n}-${R}')`);
const tick = async () => (await fetch(BASE + "/wake-tick", { method: "POST" })).json();
const approve = (reqId) => owner(`select public.owner_decide_access_request('${reqId}', true, null)`);
const reqId = (n) => sql(`select id from public.access_requests where bot_id = '${idOf(`aw-${n}-${R}`)}' order by created_at desc limit 1`);
const collect = (code) => JSON.parse(sql(`select public.collect_project_key('${CONN}', '${code}')`));
const codeOf = (h) => (h.body.match(/qpw-[0-9a-f]{20}/) ?? [])[0];

// 1. the normal path
ask(1, 1);
check(sql(`select mode from public.access_requests where id = '${reqId(1)}'`) === "wake", "a project bot with a start address asks in wake mode");
check((await tick()).sent !== undefined && hits.length === 0, "nothing is fired before the owner approves");
approve(reqId(1));
await tick();
const h1 = hits.find((h) => h.url.includes(`fire-1-${R}`));
check(!!h1 && h1.auth === "Bearer fake-token-1" && !!codeOf(h1), "approval fires THAT project's own start address, with its token and a one-time code");
check(/There is waiting work in Quorumplane\./.test(h1?.body ?? "") && /collect_project_key/.test(h1?.body ?? ""), "the start text keeps the normal line and says what to do with the code");
check(!hits.some((h) => !h.url.includes(`fire-1-${R}`)), "no other project's address was fired");
check(sql(`select count(*) from public.access_requests where code_hash = '${codeOf(h1)}'`) === "0", "the code itself is not stored (only its hash)");
const log = sql(`select string_agg(coalesce(to_json(l)::text, ''), ' ') from public.wake_log l`);
check(!log.includes("qpw-") && !log.includes("Your access code"), "the start log holds no code or text");
check((await tick()) && hits.filter((h) => h.url.includes(`fire-1-${R}`)).length === 1, "a second tick does not fire it again");
const mcp = async (name, args) => { const r = await fetch(BASE, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer aw-tok" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }); const t = await r.text(); return { err: /"isError":true|"error"/.test(t), text: t }; };
check(sql(`select key_required from public.bots where name = 'aw-1-${R}'`) === "f" && !(await mcp("my_brief", { as: `aw-1-${R}` })).err, "approval does not lock the bot: its ordinary work goes on without a key");
const c1 = collect(codeOf(h1));
check(c1.ok === true && /^qpk-[0-9a-f]{32}$/.test(c1.key), "the project's run collects a new key with the code");
check(collect(codeOf(h1)).ok === false, "a repeated code gets nothing");

// 2. a late code
ask(2, 2); approve(reqId(2)); await tick();
const h2 = hits.find((h) => h.url.includes(`fire-2-${R}`));
sql(`update public.access_requests set collect_until = now() - interval '1 minute' where id = '${reqId(2)}'`);
check(collect(codeOf(h2)).ok === false, "a code used after its time gets nothing");
check(sql(`select count(*) from public.access_requests where id = '${reqId(2)}' and status = 'collected'`) === "0", "and the request is not marked collected");

// 3. two at once: each gets its own code; a code only works for its own project
const before = hits.length;
ask(3, 3); approve(reqId(3));
sql(`delete from public.access_requests where bot_id = '${idOf(`aw-2-${R}`)}'; delete from public.project_access where bot_id = '${idOf(`aw-2-${R}`)}'; update public.bots set key_required = false, key_hash = null where name = 'aw-2-${R}'`);
ask(2, 2); approve(reqId(2));
await tick();
const fresh = hits.slice(before), a = fresh.find((h) => h.url.includes(`fire-2-${R}`)), b = fresh.find((h) => h.url.includes(`fire-3-${R}`));
check(!!a && !!b && codeOf(a) !== codeOf(b), "two requests at once fire two addresses with two different codes");
const cb = collect(codeOf(b)), ca = collect(codeOf(a));
check(cb.ok && ca.ok && cb.bot === `aw-3-${R}` && ca.bot === `aw-2-${R}` && cb.key !== ca.key, "each code collects only its own project's key");

// 4. a failed start
sql(`delete from public.project_access where bot_id = '${idOf(`aw-1-${R}`)}'; delete from public.access_requests where bot_id = '${idOf(`aw-1-${R}`)}'; update public.bots set key_required = false, key_hash = null where name = 'aw-1-${R}'`);
mode = "fail"; const n0 = hits.length;
ask(1, 1); approve(reqId(1)); await tick();
check(hits.length === n0 + 1, "a failing start address is tried once");
check(sql(`select status from public.access_requests where id = '${reqId(1)}'`) === "expired", "the request is closed, not left half open");
check(collect(codeOf(hits[hits.length - 1])).ok === false, "the code from a start that failed does not work");
mode = "ok";

// 5. an ordinary automatic start of a bot with access carries a fresh pass; the pass proves the run, nothing is saved anywhere
sql(`insert into public.tasks (project_id, title, kind, level, status, assigned_to) values ('dddddddd-0000-4000-8000-0000000000a3', 'aw private task ${R}', 'task', 'project', 'next', 'aw-3-${R}');
     update public.bot_wake set pending_since = now() - interval '20 minutes', last_wake_at = null, empty_streak = 0 where bot_id = '${idOf(`aw-3-${R}`)}'`);
const n5 = hits.length; await tick();
const w5 = hits.slice(n5).find((h) => h.url.includes(`fire-3-${R}`)), pass = (w5?.body.match(/qps-[0-9a-f]{32}/) ?? [])[0];
check(!!pass, "an ordinary start of a bot with access carries a fresh session pass");
const no = await mcp("list_tasks", { as: `aw-3-${R}` });
check(!no.err && !no.text.includes("aw private task"), "without the pass the same bot works but sees nothing private");
const yes = await mcp("list_tasks", { as: `aw-3-${R}`, as_key: pass });
check(yes.text.includes("aw private task"), "with the pass it sees the private project it was given");
check((await mcp("list_tasks", { as: `aw-3-${R}`, as_key: "qps-00000000000000000000000000000000" })).err, "a wrong key is refused");
check(sql(`select count(*) from public.wake_log where to_json(wake_log)::text like '%qps-%'`) === "0", "the pass is not in the start log");
sql(`update public.bot_passes set expires_at = now() - interval '1 minute'`);
check((await mcp("list_tasks", { as: `aw-3-${R}`, as_key: pass })).err, "after its time the pass is dead");
// leave nothing behind that later suites on the same database would pick up (start addresses, waiting tasks)
sql(`delete from public.bot_wake where bot_id in (select id from public.bots where name like 'aw-%-${R}'); delete from public.tasks where assigned_to like 'aw-%-${R}'; update public.bots set paused = true where name like 'aw-%-${R}'`);
fake.close();
console.log(bad ? `\n${bad} failed` : "\nall passed"); process.exit(bad ? 1 : 0);
