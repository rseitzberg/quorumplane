// The project key, used and attacked through the real rules server (made-up data). A locked project bot needs its key whenever a
// connection acts as it with `as`. Usage: node scripts/test-project-key.mjs   (needs supabase start and the functions served)
import { execFileSync } from "node:child_process";
const R = Date.now().toString(36);
const URL = "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
const call = async (t, name, args = {}) => { const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }); const body = await r.text(); let res; try { res = JSON.parse(body).result; } catch { /* keep */ } return { err: r.status !== 200 || !!res?.isError || !res, text: res?.content?.[0]?.text ?? body }; };
let bad = 0; const check = (ok, l) => { console.log(`${ok ? "ok" : "NOT OK"} - ${l}`); if (!ok) bad++; };
const OWNER = "eeeeeeee-0000-4000-8000-0000000000d1", PA = "dddddddd-0000-4000-8000-0000000000d1", PB2 = "dddddddd-0000-4000-8000-0000000000d2", PP = "dddddddd-0000-4000-8000-0000000000d3";
sql(`
 insert into auth.users (id, instance_id, aud, role, email) values ('${OWNER}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','pk-owner@example.test') on conflict do nothing;
 insert into public.owners (user_id) values ('${OWNER}') on conflict do nothing;
 update public.deployment_settings set value = '1' where key in ('usage_brake_on', 'writes_limit_on', 'starts_limit_on');
 create table if not exists public._pk_paused as select id from public.bots where false; truncate public._pk_paused;
 insert into public._pk_paused select id from public.bots where role = 'chief_of_staff' and not paused; update public.bots set paused = true where role = 'chief_of_staff';
 insert into public.projects (id, name, state) values ('${PA}','pk-proj-a','focus'), ('${PB2}','pk-proj-b','focus') on conflict do nothing;
 insert into public.projects (id, name, state, private) values ('${PP}','pk-proj-private','focus', true) on conflict do nothing;
 insert into public.bots (name, platform, role, lane_projects, token_hash) values
  ('pk-conn-${R}','claude','worker','{}',encode(extensions.digest('pk-tok-conn','sha256'),'hex')),
  ('pk-conn2-${R}','claude','worker','{}',encode(extensions.digest('pk-tok-conn2','sha256'),'hex')),
  ('pk-chief-${R}','grok','chief_of_staff','{}',encode(extensions.digest('pk-tok-chief','sha256'),'hex'));
 select public._add_sub_bot('test', (select id from public.bots where name = 'pk-conn-${R}'), 'pk-a-${R}', 'worker', array['${PA}'::uuid]);
 select public._add_sub_bot('test', (select id from public.bots where name = 'pk-conn-${R}'), 'pk-b-${R}', 'worker', array['${PB2}'::uuid]);
 select public._add_sub_bot('test', (select id from public.bots where name = 'pk-conn-${R}'), 'pk-p-${R}', 'worker', array['${PP}'::uuid]);
 select public._add_sub_bot('test', (select id from public.bots where name = 'pk-conn2-${R}'), 'pk-x-${R}', 'worker', '{}');
 insert into public.tasks (project_id, title, kind, level, status, owner, private) values ('${PA}', 'pk task A ${R}', 'task', 'project', 'next', 'pk-a-${R}', false), ('${PP}', 'pk task private ${R}', 'task', 'project', 'next', 'pk-p-${R}', false);`);
const owner = (stmt) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims','{"sub":"${OWNER}","role":"authenticated"}',true); ${stmt}; commit;`).split("\n").filter((l) => l && l !== "BEGIN" && l !== "COMMIT" && !/^set_config|^SET$|^\{/.test(l) && l !== "SET");
const CONN = "pk-tok-conn", CONN2 = "pk-tok-conn2", A = `pk-a-${R}`, B = `pk-b-${R}`, P = `pk-p-${R}`;
const idOf = (n) => sql(`select id from public.bots where name = '${n}'`);

// before any lock: as works as it always did
check(!(await call(CONN, "my_brief", { as: A })).err, "an unlocked project bot works with `as` and no key");
check((await call(CONN, "my_brief", { as: A, as_key: "whatever" })).err, "a wrong key sent to an unlocked project bot is refused (and counted), never ignored");
const refusedUnknown = await call(CONN, "my_brief", { as: "no-such-bot" });
check(refusedUnknown.err, "a name that does not exist is refused");

// the owner locks pk-a
const made = owner(`select public.owner_bot_key_make('${idOf(A)}')`);
const KEY = made.find((l) => /^qpk-[0-9a-f]{32}$/.test(l));
check(!!KEY, "the owner gets a key once (qpk- and 32 hex characters)");
check(sql(`select key_required from public.bots where id = '${idOf(A)}'`) === "t", "the bot now needs a key");
check(!sql(`select key_hash from public.bots where id = '${idOf(A)}'`).includes(KEY), "only a hash is stored");

const none = await call(CONN, "my_brief", { as: A });
const wrong = await call(CONN, "my_brief", { as: A, as_key: "qpk-" + "0".repeat(32) });
check(none.err && wrong.err, "no key and a wrong key are both refused");
check(none.text === refusedUnknown.text && wrong.text === refusedUnknown.text, "the refusal is the same words as for a name that does not exist");
check(!(await call(CONN, "my_brief", { as: A, as_key: KEY })).err, "the right key works");
check(!(await call(CONN, "my_brief", { as: A, as_key: KEY.toUpperCase().replace(/^QPK-/, "qpk-").replace(/(.{8})/g, "$1 ").trim() })).err, "the key still works when typed in capitals with spaces");
check(!(await call(CONN, "read_action", { action: "my_brief", arguments: { as: A, as_key: KEY } })).err, "read_action works with the key inside its arguments");
check((await call(CONN, "read_action", { action: "my_brief", arguments: { as: A } })).err, "read_action without the key is refused");
check((await call(CONN, "change_action", { action: "set_plan", arguments: { as: A, line: "x" } })).err, "change_action without the key is refused");
check((await call(CONN, "change_action", { as: A, action: "set_plan", arguments: { line: "x" } })).err, "change_action with `as` outside and no key is refused");
check(!(await call(CONN, "change_action", { as: A, as_key: KEY, action: "set_plan", arguments: { line: "pk plan" } })).err, "change_action with `as` and the key outside works");
check(!(await call(CONN, "my_brief", { as: B })).err, "another, unlocked project bot on the same connection is unaffected");
check(!(await call(CONN, "my_brief")).err, "the connection acting as itself is unaffected");
check((await call(CONN2, "my_brief", { as: A, as_key: KEY })).err, "another connection cannot use the key (the bot is not its own)");
check((await call("pk-tok-chief", "my_brief", { as: A, as_key: KEY })).err, "the chief of staff connection cannot use the key either");
let plainRefused = false; try { sql(`select public.sub_bot_for('${idOf("pk-conn-" + R)}', '${A}')`); } catch { plainRefused = true; }
check(plainRefused, "the older plain lookup also refuses a locked bot, so no other route skips the key");

// the key is not in the tools list text and not echoed
const list = await call(CONN, "list_actions", {});
check(!list.text.includes(KEY), "the key is not in the menu");
check(!(await call(CONN, "my_brief", { as: A, as_key: KEY })).text.includes(KEY), "an answer never repeats the key");

// misses: three in fifteen minutes make one alert event, and the key is nowhere in the database
sql(`delete from public.bot_key_misses; delete from public.security_events where kind = 'project_key_misses';`);
for (let i = 0; i < 4; i++) { await call(CONN, "my_brief", { as: A, as_key: "qpk-" + String(i).repeat(32) }); sql(`update public.bot_key_misses set at = at - interval '2 minutes'`); }
check(sql(`select count(*) from public.bot_key_misses`) === "4", "each wrong try is remembered (one a minute)");
check(sql(`select count(*) from public.security_events where kind = 'project_key_misses'`) === "1", "three misses make exactly one alert event, not one per try");
const dump = execFileSync("docker", ["exec", "supabase_db_quorumplane", "pg_dump", "-U", "postgres", "--data-only"], { encoding: "utf8", maxBuffer: 1 << 28 });
check(!dump.includes(KEY) && !dump.includes(KEY.slice(4)), "the key appears nowhere in the database (tasks, events, usage, logs)");
let logs = ""; try { logs = execFileSync("docker", ["logs", "supabase_edge_runtime_quorumplane"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 }); } catch (e) { logs = String(e.stdout ?? "") + String(e.stderr ?? ""); }
check(!logs.includes(KEY), "the key appears nowhere in the rules server's logs");

// replace: the old key stops working at once
const KEY2 = owner(`select public.owner_bot_key_make('${idOf(A)}')`).find((l) => /^qpk-/.test(l));
check(KEY2 && KEY2 !== KEY, "a new key is made");
check((await call(CONN, "my_brief", { as: A, as_key: KEY })).err, "the old key stops working at once");
check(!(await call(CONN, "my_brief", { as: A, as_key: KEY2 })).err, "the new key works");

// only the owner can make, replace or remove
let strangerStopped = false; try { sql(`begin; set local role authenticated; select set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-4000-8000-0000000000d9","role":"authenticated"}',true); select public.owner_bot_key_make('${idOf(B)}');`); } catch { strangerStopped = true; }
check(strangerStopped, "someone who is not the owner cannot make a key");
let chiefStopped = false; try { owner(`select public.owner_bot_key_make('${idOf("pk-conn-" + R)}')`); } catch { chiefStopped = true; }
check(chiefStopped, "a connection (not a project bot) cannot be given a key");
check((await call(CONN, "my_brief", { as: B })).err === false, "and nothing changed for the other bots");

// remove: back to no key
owner(`select public.owner_bot_key_remove('${idOf(A)}')`);
check(!(await call(CONN, "my_brief", { as: A })).err, "after removing the key the bot works without one");
check(sql(`select key_hash is null and key_salt is null from public.bots where id = '${idOf(A)}'`) === "t", "the hash is gone");

// a private project's own bot: unlocked it sees nothing; locked, it sees its own tasks only with the key; nobody else does
const priv = await call(CONN, "list_tasks", { as: P });
check(!priv.text.includes("pk task private"), "an UNLOCKED bot of a PRIVATE project does not see that project's own tasks");
const kp = owner(`select public.owner_bot_key_make('${idOf(P)}')`).find((l) => /^qpk-[0-9a-f]{32}$/.test(l));
const privNoKey = await call(CONN, "list_tasks", { as: P });
check(privNoKey.err && !privNoKey.text.includes("pk task private"), "once locked, the private project's bot is refused without its key");
const privKeyOnly = await call(CONN, "list_tasks", { as: P, as_key: kp });
check(!privKeyOnly.text.includes("pk task private"), "the key only proves who it is: without a grant the private project stays closed");
owner(`select public.owner_grant_project_access('${PP}', '${idOf(P)}')`);
const privKey = await call(CONN, "list_tasks", { as: P, as_key: kp });
check(privKey.text.includes("pk task private"), "with the key and a grant, the bot sees its private project's tasks");
const chiefSees = await call("pk-tok-chief", "list_tasks", { limit: 200 });
check(!chiefSees.text.includes("pk task private"), "the chief of staff still does not see them");
const otherSees = await call(CONN, "list_tasks", { as: A });
check(!otherSees.text.includes("pk task private"), "and neither does another project's bot");
const pa = await call(CONN, "list_tasks", { as: A });
check(pa.text.includes("pk task A"), "a bot of an ordinary project sees its own tasks");

sql(`update public.bots set paused = true where name like 'pk-chief-%'; update public.bots set paused = false where id in (select id from public._pk_paused); drop table public._pk_paused;`);
console.log(bad ? `\n${bad} failed` : "\nall passed");
process.exit(bad ? 1 : 0);
