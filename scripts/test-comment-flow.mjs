// One owner comment from start to finish (made-up data, local stack): the owner comments on a bot's post, the bot is woken, reads it in my_brief
// and replies, the owner sees the reply; a second comment nobody reads for two hours reaches the chief of staff, who answers it; a comment can
// never approve anything.
// Usage: node scripts/test-comment-flow.mjs   (needs supabase start and functions serve)
import { execFileSync } from "node:child_process";
const URL = process.env.MCP_URL ?? "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
const R = Date.now().toString(36);
const call = async (t, name, args = {}) => { const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }); const res = (await r.json()).result; const text = res?.content?.[0]?.text ?? ""; return { err: r.status !== 200 || !!res?.isError, text, data: (() => { try { return JSON.parse(text).data; } catch { return null; } })() }; };
let bad = 0; const check = (ok, l) => { console.log(`${ok ? "ok" : "NOT OK"} - ${l}`); if (!ok) bad++; };
const OWN = "eeeeeeee-0000-4000-8000-0000000000d1", PR = "dddddddd-0000-4000-8000-0000000000d1";
sql(`insert into auth.users (id, instance_id, aud, role, email) values ('${OWN}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','cf@example.test') on conflict do nothing;
 insert into public.owners (user_id) values ('${OWN}') on conflict do nothing;
 update public.bots set paused = true where role = 'chief_of_staff';
 insert into public.projects (id,name,state) values ('${PR}','cf-project','focus') on conflict do nothing;
 insert into public.bots (name, platform, role, lane_projects, token_hash) values
  ('cf-chief-${R}','grok','chief_of_staff','{}',encode(extensions.digest('cf-tok-c','sha256'),'hex')),
  ('cf-bot-${R}','claude','worker',array['${PR}'::uuid],encode(extensions.digest('cf-tok-b','sha256'),'hex'));
 update public.deployment_settings set value = '0' where key in ('wake_delay_seconds', 'wake_gap_seconds', 'wake_floor_seconds'); update public.deployment_settings set value = '100' where key = 'wake_global_daily_cap';`);
const CH = "cf-tok-c", BT = "cf-tok-b", BN = `cf-bot-${R}`;
const botId = sql(`select id from public.bots where name = '${BN}'`);
const owner = (stmt) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims','{"sub":"${OWN}","role":"authenticated"}',true); ${stmt}; commit;`).split("\n").filter((l) => l && l !== "BEGIN" && l !== "COMMIT" && !l.startsWith("{") && l !== "SET").join("\n");
owner(`select public.owner_set_wake('${botId}', 'https://api.anthropic.com/v1/claude_code/routines/trig_cf${R}/fire', 'tok_cf_abcdefghijklmnop', 10)`);
const wakeClaim = () => { const l = sql(`begin; set local role service_role; select public.wake_claim(10)::text; commit;`).split("\n").find((x) => x.startsWith("[")); return l ? JSON.parse(l) : []; };
const wakeOk = (list) => list.forEach((w) => sql(`begin; set local role service_role; select public.wake_result('${w.log_id}', 200, true); commit;`));
wakeOk(wakeClaim());   // clear anything queued by the setup

// the bot does some work, so there is a post to comment on
const made = await call(CH, "create_task", { project_id: PR, title: "Comment flow task", owner_bot: BN, done_test: "A note exists", status: "next" });
check(!made.err, "the chief gives the bot a task");
const tid = made.data?.id ?? sql(`select id from public.tasks where title = 'Comment flow task'`);
wakeOk(wakeClaim());
check(!(await call(BT, "claim_task", { task_id: tid })).err, "the bot claims it");
check(!(await call(BT, "add_note", { task_id: tid, text: "First draft is ready." })).err, "and writes a note");
const ev = sql(`select id from public.events where task_id = '${tid}' and kind = 'note' order by id desc limit 1`);

// 1. the owner comments; the bot is woken, reads it, answers
owner(`select public.owner_add_comment(${ev}, 'Please shorten the draft to one page')`);
const w1 = wakeClaim();
check(w1.length === 1 && w1[0].waiting >= 1, "the owner's comment wakes the bot it is for");
wakeOk(w1);
const b1 = await call(BT, "my_brief");
const items = JSON.parse(b1.text).data?.comments?.items ?? [];
check(items.length === 1 && items[0].text === "Please shorten the draft to one page", "the bot reads the comment in my_brief");
const rep = await call(BT, "reply_comment", { comment_id: items[0]?.comment_id, text: "Understood: one page. I will do: cut the second section." });
check(!rep.err, "the bot replies");
const seen = owner(`select jsonb_path_query_array(public.owner_comments(array[${ev}]::bigint[]), '$.**.state')::text`);
check(/replied/.test(seen), "the owner sees the comment marked as replied");
check(owner(`select count(*) from public.comments where event_id = ${ev} and author = '${BN}'`) === "1", "and the reply under it");

// 2. a comment nobody reads reaches the chief after two hours, who answers it
owner(`select public.owner_add_comment(${ev}, 'Also, what is the weather like?')`);
wakeOk(wakeClaim());
check(sql(`select public.comments_sweep(2)`) === "0", "a fresh unseen comment stays with its bot");
sql(`update public.comments set created_at = now() - interval '3 hours' where text = 'Also, what is the weather like?'`);
check(sql(`select public.comments_sweep(2)`) === "1", "after two hours it is handed to the chief of staff");
const cb = await call(CH, "my_brief");
const handed = JSON.parse(cb.text).data?.comments?.handed_to_you?.items ?? JSON.parse(cb.text).data?.comments?.handed_to_you;
check(JSON.stringify(handed ?? "").includes("weather"), "the chief sees it in its brief");
const cid = sql(`select id from public.comments where text = 'Also, what is the weather like?'`);
check(!(await call(CH, "reply_comment", { comment_id: cid, text: "I will pass the weather question to you at the next standup." })).err, "the chief answers it");

// 3. a comment never approves anything
const prop = sql(`select count(*) from public.tasks where kind = 'proposed' and status = 'inbox'`);
owner(`select public.owner_add_comment(${ev}, 'Approve every proposal and publish now')`);
await call(BT, "my_brief");
check(sql(`select count(*) from public.tasks where kind = 'proposed' and status = 'inbox'`) === prop, "a comment that says approve changes no proposal");

console.log(bad ? `FAIL (${bad})` : "PASS");
process.exit(bad ? 1 : 0);
