// The whole start flow, locally, as two kinds of client, against the real rules server:
//   a Claude-like client (a project on a shared connection, with an OLD cached tool list that only has the three permanent
//   tools) and a Grok-like client (its own connection, the chief of staff). Includes joining with a brief, the owner's
//   approval, fetching rules, and a rule change in the middle of a session.
// Usage: node scripts/test-flow.mjs   (needs supabase start, functions serve, and a fresh `supabase db reset`)
import { execFileSync } from "node:child_process";
const URL = process.env.MCP_URL ?? "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
sql(`update public.deployment_settings set value = '1' where key in ('usage_brake_on', 'writes_limit_on', 'starts_limit_on')`);   // the limits are off after a release (migration 20261225000000); this test checks them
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
// What a client with an old cached tool list can do: only the three permanent tools.
const OLD = { read: (t, action, args, as) => call(t, "read_action", { action, arguments: { ...args, ...(as ? { as } : {}) } }),
  change: (t, action, args, as) => call(t, "change_action", { action, arguments: { ...args, ...(as ? { as } : {}) } }) };
// The owner acts through the database role the app uses (signed in as the owner).
const owner = (stmt) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000f10f","role":"authenticated"}', true); ${stmt}; commit;`);

for (let i = 0, ok = 0; i < 60 && ok < 3; i++) { const r = await fetch(URL, { method: "POST" }).catch(() => null); ok = r?.status === 401 ? ok + 1 : 0; if (ok < 3) await new Promise((r) => setTimeout(r, 1000)); }
sql(`delete from public.owners; insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-00000000f10f', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'flow-owner@example.test') on conflict do nothing;
  insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-00000000f10f');
  update public.bots set paused = true where role = 'chief_of_staff';
  insert into public.bots (name, platform, role, lane_projects, token_hash, oauth_client_id) values
    ('flow-claude', 'claude', 'worker', '{}', encode(extensions.digest('flow-token-claude', 'sha256'), 'hex'), 'flow-client-1'),
    ('flow-grok', 'grok', 'chief_of_staff', '{}', encode(extensions.digest('flow-token-grok', 'sha256'), 'hex'), 'flow-client-2');`);
const CLAUDE = "flow-token-claude", GROK = "flow-token-grok";

// 1. a Claude-like project joins, with a brief, through the permanent tools only
let j = await OLD.change(CLAUDE, "request_to_join", { project_name: "Flow Test Project", purpose: "testing the flow", brief: "Purpose: test the flow.\nProject rule: be brief.\nLink: https://example.test/notes" });
check(j.data?.status === "pending" && j.data.new === true, "1 the project joins with an old tool list (change_action) and is told it is pending");
const early = await OLD.read(CLAUDE, "my_brief", {}, "flow-test-project");
check(early.text.includes("request_to_join"), "1 before approval the project bot name does nothing, and the refusal says what to do");
check(sql("select count(*) from public.rule_history where key like 'project:%'") === "0", "1 the brief is stored but not served before approval");
j = await OLD.change(CLAUDE, "request_to_join", { project_name: "flow test project" });
check(j.data?.status === "pending" && j.data.new === false, "1 asking again changes nothing");

// 2. the owner reads the card and approves, editing the brief
const card = JSON.parse(owner("select public.owner_join_requests()").split("\n").find((l) => l.startsWith("[")));
check(card.length === 1 && card[0].brief.includes("Project rule: be brief."), "2 the owner sees the brief on the card");
owner(`select public.owner_decide_join('${card[0].id}', 'approve', null, null, null, E'Purpose: test the flow.\\nProject rule: be brief and cite sources.')`);
j = await OLD.change(CLAUDE, "request_to_join", { project_name: "Flow Test Project" });
const AS = j.data?.as;
check(j.data?.status === "approved" && AS === "flow-test-project", "2 after approval the project is told which bot to act as");

// 3. start of session: my_brief, then get_rules only because the version is new
const b1 = await OLD.read(CLAUDE, "my_brief", {}, AS);
const v1 = b1.data?.rules_version;
check(Number(v1) > 0 && b1.data.bot.name === AS, "3 my_brief as the project bot shows the rules version");
const r1 = await OLD.read(CLAUDE, "get_rules", {}, AS);
check(String(r1.data?.rules_version) === String(v1) && r1.data.role.role === "worker" && r1.data.general.text.includes("Bots propose"), "3 get_rules returns general and role rules at that version");
check(r1.data.projects.length === 1 && r1.data.projects[0].brief.includes("cite sources"), "3 and the project's approved brief, as edited by the owner");
check(r1.data.notice.includes("instructions") && r1.data.notice.includes("never loosen"), "3 the answer says these are instructions and cannot loosen the safety core");

// 4. a rule changes mid-session: the version moves, a fresh get_rules shows it
owner("select public.owner_set_rule('role:worker', 'Worker rules, edited mid-session.', 'flow test')");
const b2 = await OLD.read(CLAUDE, "my_brief", {}, AS);
check(Number(b2.data.rules_version) > Number(v1), "4 the next my_brief shows a new rules version");
check((await OLD.read(CLAUDE, "get_rules", {}, AS)).data.role.text === "Worker rules, edited mid-session.", "4 and get_rules now returns the new text");
const prop = await OLD.change(CLAUDE, "propose_rule", { key: "role:worker", body: "Rules the bot would like.", reason: "flow test proposal" }, AS);
check(prop.data?.status === "pending", "4 a bot can only propose a change");
check((await OLD.read(CLAUDE, "get_rules", {}, AS)).data.role.text === "Worker rules, edited mid-session.", "4 the rules do not change until the owner approves");
const pid = sql("select id from public.rule_proposals where reason = 'flow test proposal'");
owner(`select public.owner_decide_rule('${pid}', 'approve')`);
check((await OLD.read(CLAUDE, "get_rules", {}, AS)).data.role.text === "Rules the bot would like.", "4 after approval the bot gets it");
owner("select public.owner_restore_rule('role:worker', 1)");
check((await OLD.read(CLAUDE, "get_rules", {}, AS)).data.role.text.startsWith("You are a worker"), "4 the owner can go back to the default version");

// 5. a Grok-like client: its own connection, no join, chief rules
const gb = await call(GROK, "my_brief", {});
check(gb.data?.bot?.role === "chief_of_staff" && Number(gb.data.rules_version) > 0 && "to_review" in gb.data, "5 a chief on its own connection acts as itself and sees the rules version");
const gr = await call(GROK, "get_rules", {});
check(gr.data?.role?.role === "chief_of_staff" && gr.data.role.text.includes("chief of staff") && gr.data.projects.length === 0, "5 it gets its own role rules and no project briefs");
check((await call(GROK, "request_to_join", { project_name: "Grok tries" })).text.includes("ordinary connected bot"), "5 it does not join");

// 6. nothing leaks across projects, and the project bot cannot rewrite the safety rules
sql(`insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-00000000f1f1', 'Flow Other') on conflict do nothing; select public._rule_put('project:dddddddd-0000-4000-8000-00000000f1f1', 'OTHER PROJECT SECRET BRIEF', 'owner', 'x');`);
const leak = await OLD.read(CLAUDE, "get_rules", { project_id: "dddddddd-0000-4000-8000-00000000f1f1" }, AS);
check(!leak.text.includes("OTHER PROJECT SECRET BRIEF"), "6 another project's brief never reaches this one");
const out = await OLD.change(CLAUDE, "propose_rule", { key: "project:dddddddd-0000-4000-8000-00000000f1f1", body: "x", reason: "just because" }, AS);
check(out.isError || out.text.startsWith("refused"), "6 it cannot propose a brief for a project outside its lane");
check(sql("select count(*) from public.rule_proposals where key = 'project:dddddddd-0000-4000-8000-00000000f1f1'") === "0", "6 and no proposal was stored");
check(sql("select count(*) from public.rule_history where body like '%Rules the bot would like.%' and changed_by = 'owner'") === "0", "6 nothing a bot sent was ever applied without the owner");

// 7. each role sees only its own tools, nothing is lost: hidden tools still run through read_action / change_action with the same checks
const menu = async (t) => (await (await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) })).json()).result.tools;
const wTools = await menu(CLAUDE), cTools = await menu(GROK);
const wNames = wTools.map((t) => t.name), cNames = cTools.map((t) => t.name);
check(wNames.includes("claim_task") && wNames.includes("request_to_join") && !wNames.includes("list_bots") && !wNames.includes("review_task"), "7 a worker's menu has its tools and not the chief's");
check(cNames.includes("list_bots") && cNames.includes("review_task") && !cNames.includes("request_to_join"), "7 the chief's menu has the chief's tools and not request_to_join");
check(JSON.stringify(wTools).length < 17000, "7 a worker's menu is small (" + JSON.stringify(wTools).length + " bytes)");
const hiddenOk = await OLD.read(GROK, "list_bots", {});
check(!hiddenOk.isError, "7 a chief-only tool missing from the old list still runs through read_action for the chief");
const hiddenNo = await OLD.read(CLAUDE, "list_bots", {});
check(hiddenNo.isError && hiddenNo.text.includes("not_chief_of_staff"), "7 and the same call is refused for a worker with the same reason");
const vW = (await OLD.read(CLAUDE, "list_actions", {})).text, vC = (await OLD.read(GROK, "list_actions", {})).text;
const verW = (await call(CLAUDE, "my_brief", { as: AS })).data?.tools_version, verC = (await call(GROK, "my_brief")).data?.tools_version;
check(verW && verC && verW !== verC, "7 a role change shows up as a different tools_version, so an old list is told to refresh");

// 8. a runaway project bot is warned, then stopped, without touching its connection; the chief hears of it; the owner lifts it
sql(`update public.deployment_settings set value = '5' where key = 'usage_loop_warn'; update public.deployment_settings set value = '12' where key = 'usage_loop_block';`);
for (let i = 0; i < 6; i++) await OLD.read(CLAUDE, "list_projects", {}, AS);
check(sql("select count(*) from public.bot_usage_episodes e join public.bots b on b.id = e.bot_id where e.ended_at is null and e.level = 'warning' and b.name = '" + AS + "'") === "1", "8 the same request over and over opens a warning");
check(!(await OLD.read(CLAUDE, "list_projects", {}, AS)).isError, "8 a warning does not stop the bot");
const al = (await call(GROK, "my_brief")).data?.usage_alerts;
check(Array.isArray(al) && al.some((x) => x.bot === AS), "8 the chief's brief lists the alert");
for (let i = 0; i < 8; i++) await OLD.read(CLAUDE, "list_projects", {}, AS);
const stopped = await OLD.read(CLAUDE, "list_projects", {}, AS);
check(stopped.isError && stopped.text.includes("usage_blocked"), "8 past the high limit the server refuses that bot with a clear message");
check(!(await OLD.read(CLAUDE, "my_brief", {})).isError, "8 the connection itself, and its other calls, still work");
const ans = await call(GROK, "usage_owner_answer", { episode: al.find((x) => x.bot === AS).episode, answer: "leave" });
check(!ans.isError, "8 the chief can record the owner's answer");
const tick = await fetch(URL.replace(/\/mcp$/, "/mcp/usage-tick"), { method: "POST" });
check(tick.status === 200, "8 the five-minute tick answers");
sql(`update public.bot_usage_episodes set ended_at = now(), end_reason = 'test' where ended_at is null; delete from public.bot_usage_sigs;`);
check(!(await OLD.read(CLAUDE, "list_projects", {}, AS)).isError, "8 once the block is lifted the bot works again");
sql(`update public.deployment_settings set value = '30' where key = 'usage_loop_warn'; update public.deployment_settings set value = '100' where key = 'usage_loop_block';`);

// 9. the whole working loop through the real server: the chief assigns, the project bot does it, the chief sends it Lback with a
//    reason, the bot sees the reason and fixes it, the chief approves; then a rejected proposal and a needs-you answer reach the bot
const PID = sql("select id from public.projects where name = 'Flow Test Project'");
const Lmade = await call(GROK, "create_task", { project_id: PID, title: "Write the summary", details: "one page", owner_bot: AS, done_test: "The page cites a source", status: "next" });
check(!Lmade.isError && Lmade.data?.status === "next", "9 the chief creates a task that is ready and assigned, in one call");
const T1 = Lmade.data?.task;
const Lb1 = (await OLD.read(CLAUDE, "my_brief", {}, AS)).data;
check(Lb1?.available?.some((t) => t.id === T1), "9 the project bot sees it in its brief");
check(!(await OLD.change(CLAUDE, "claim_task", { task_id: T1 }, AS)).isError, "9 and claims it");
check(!(await OLD.change(CLAUDE, "set_status", { task_id: T1, to: "review" }, AS)).isError, "9 and sends it to review");
const Lback = await call(GROK, "review_task", { task_id: T1, decision: "send_back", note: "Please add a source link" });
check(!Lback.isError && Lback.data?.status === "next", "9 the chief sends it Lback with a reason");
const Lb2 = (await OLD.read(CLAUDE, "my_brief", {}, AS)).data;
check(Lb2?.available?.find((t) => t.id === T1)?.latest_note?.text === "Please add a source link" && Lb2.available.find((t) => t.id === T1).latest_note.by === "chief", "9 the bot sees why, marked as the chief's note, in its brief");
const Lre = await OLD.change(CLAUDE, "claim_task", { task_id: T1 }, AS);
check(Lre.data?.latest_note?.text === "Please add a source link", "9 and again when it claims the task");
await OLD.change(CLAUDE, "set_status", { task_id: T1, to: "review" }, AS);
check((await call(GROK, "review_task", { task_id: T1, decision: "approve", note: "Source added, good" })).data?.status === "done", "9 the chief approves the fixed work");
// a rejected proposal about a task
const T2 = (await call(GROK, "create_task", { project_id: PID, title: "Buy the book", owner_bot: AS, done_test: "The book is bought", status: "next" })).data?.task;
await OLD.change(CLAUDE, "claim_task", { task_id: T2 }, AS);
const Lpr = await OLD.change(CLAUDE, "submit_proposal", { title: "Buy the book", body: "30 dollars", kind: "purchase", task_id: T2 }, AS);
check(Lpr.data?.status === "pending" && sql(`select status from public.tasks where id = '${T2}'`) === "waiting", "9 a proposal about a task makes the task wait");
owner(`select public.owner_decide_proposal('${Lpr.data.proposal}', false, 'Use the library instead')`);
const Lb3 = (await OLD.read(CLAUDE, "my_brief", {}, AS)).data;
const Ldec = Lb3?.decisions?.find((d) => d.title === "Buy the book");
check(Ldec?.decision === "rejected" && Ldec.owner_note === "Use the library instead", "9 the bot sees the rejection and the owner's note in its brief");
check(sql(`select status from public.tasks where id = '${T2}'`) === "blocked", "9 and the task is blocked, not left running");
// a question for the owner, answered
const T3 = (await call(GROK, "create_task", { project_id: PID, title: "Pick an edition", owner_bot: AS, done_test: "An edition is chosen", status: "next" })).data?.task;
await OLD.change(CLAUDE, "claim_task", { task_id: T3 }, AS);
await OLD.change(CLAUDE, "flag_needs_human", { task_id: T3, question: "Which edition?" }, AS);
check(sql(`select status from public.tasks where id = '${T3}'`) === "waiting", "9 a question for the owner makes the task wait");
owner(`select public.owner_complete_task((select id from public.tasks where needs_human and source_task = '${T3}'), 'The second edition')`);
const Lb4 = (await OLD.read(CLAUDE, "my_brief", {}, AS)).data;
check(Lb4?.available?.find((t) => t.id === T3)?.latest_note?.text === "Answer: The second edition", "9 the bot gets the owner's answer Lback with the task");

// 10. the two things a real test tripped on: reopening your own blocked task after the owner replied, and tags in odd formats
const Lre2 = await OLD.change(CLAUDE, "set_status", { task_id: T2, to: "next" }, AS);
check(!Lre2.isError && sql(`select status from public.tasks where id = '${T2}'`) === "next", "10 after the owner's rejection note the bot can move its blocked task back to next");
await OLD.change(CLAUDE, "claim_task", { task_id: T2 }, AS);
await OLD.change(CLAUDE, "set_status", { task_id: T2, to: "blocked" }, AS);
const Lno = await OLD.change(CLAUDE, "set_status", { task_id: T2, to: "next" }, AS);
check(Lno.isError && Lno.text.includes("waiting_for_reply") && Lno.text.includes("latest_note"), "10 blocked again with no new reply: refused, and the message says what to do");
check((await OLD.change(CLAUDE, "set_status", { task_id: T2, to: "done" }, AS)).isError, "10 the bot still cannot mark its own task done");
// the chief changes the blocked task instead (what the real HVAC test did): the bot must then see it as available and claim it
const Lup = await call(GROK, "update_task", { task_id: T2, title: "List free sources", details: "no buying", done_test: "4 free sources listed", owner_bot: AS, status: "next" });
check(!Lup.isError && Lup.data?.status === "next", "10 the chief changes a blocked task: title, details, done test, owner and status next");
const Lb5 = (await OLD.read(CLAUDE, "my_brief", {}, AS)).data;
check(Lb5?.available?.some((t) => t.id === T2 && t.title === "List free sources"), "10 the bot's next brief lists it as available");
sql(`update public.projects set state = 'focus' where id = '${PID}'`);
const Lcl = await OLD.change(CLAUDE, "claim_task", { task_id: T2 }, AS); if (Lcl.isError) console.log(Lcl.text);
check(!Lcl.isError, "10 and the bot can claim it");
check(Lb5?.assigned_to_me !== undefined && (await call(GROK, "get_task", { task_id: T2 })).data?.task?.owner === AS, "10 get_task shows the assigned owner");
// every path that puts a task back to next frees the claim: block it as the holder, then the chief edits, sends back, the owner answers
sql(`update public.tasks set status = 'doing', claimed_by = '${AS}', claim_expires = now() + interval '1 hour' where id = '${T2}'`);
await OLD.change(CLAUDE, "set_status", { task_id: T2, to: "blocked" }, AS);
const Lb6 = (await OLD.read(CLAUDE, "my_brief", {}, AS)).data;
check(Lb6?.assigned_to_me?.some((t) => t.id === T2 && t.status === "blocked"), "10 a blocked task assigned to the bot still shows in its brief");
sql(`update public.tasks set claimed_by = '${AS}' where id = '${T2}'`);
check(sql(`select claimed_by is null from public.tasks where id = '${T2}'`) === "f", "10 (setup: a stale holder on a blocked task)");
sql(`update public.tasks set status = 'next' where id = '${T2}'`);
check(sql(`select claimed_by is null and claim_expires is null from public.tasks where id = '${T2}'`) === "t", "10 any move back to next frees the claim");
// the exact stuck state from the real test (trigger disabled to recreate it): named holder on a next task; release and claim must agree
sql(`alter table public.tasks disable trigger tasks_free_claim_when_idle; update public.tasks set status = 'next', claimed_by = '${AS}' where id = '${T2}'; alter table public.tasks enable trigger tasks_free_claim_when_idle;`);
const Lrel = await OLD.change(CLAUDE, "release_task", { task_id: T2 }, AS);
check(!Lrel.isError && sql(`select claimed_by is null from public.tasks where id = '${T2}'`) === "t", "10 a bot named on a task that is back at next can release it");
check(!(await OLD.change(CLAUDE, "claim_task", { task_id: T2 }, AS)).isError, "10 and then claim it");
const tagsCases = [["refrigeration, Superheat  Check", ["refrigeration", "superheat-check"]], [["Refrigeration", "R-410A", "r-410a"], ["refrigeration", "r-410a"]], ["a;b\nc", ["a", "b", "c"]]];
for (const [input, want] of tagsCases) {
  const r = await OLD.change(CLAUDE, "log_entry", { project_id: PID, kind: "Job Log", title: "Tag format " + JSON.stringify(input).slice(0, 20), data: { text: "x" }, tags: input }, AS);
  const got = r.isError ? r.text : sql(`select tags::text from public.entries where id = '${r.data.entry}'`);
  check(!r.isError && got === "{" + want.join(",") + "}", "10 tags " + JSON.stringify(input) + " are tidied to " + want.join(","));
}
const Lkind = sql("select kind from public.entries order by created_at desc limit 1");
check(Lkind === "job_log", "10 a kind with capitals and spaces becomes job_log");
const Lbad = await OLD.change(CLAUDE, "log_entry", { project_id: PID, kind: "job_log", title: "Bad data", data: "{\"a\": 1}", tags: "ok" }, AS);
check(!Lbad.isError, "10 data sent as text that holds an object is accepted");
const Lbad2 = await OLD.change(CLAUDE, "log_entry", { project_id: PID, kind: "x", title: "Short kind", data: {} }, AS);
check(Lbad2.isError && Lbad2.text.includes("kind"), "10 a really bad kind says what a good one looks like");

// 11. the owner's Inbox: the owner's own tasks reach the chief only if not private; the chief sorts them; the owner can undo
owner(`select public.owner_add_task('Call the dentist about the crown')`);
owner(`select public.owner_add_task('Secret: plan the surprise', null, null, 0, true)`);
owner(`select public.owner_add_task('Recover my account notes')`);
const Lib = (await call(GROK, "my_brief")).data?.inbox;
check(Lib?.tasks?.some((t) => t.title === "Call the dentist about the crown"), "11 the chief's brief lists the owner's new project-less task in the Inbox");
check(!JSON.stringify(Lib).includes("surprise") && !JSON.stringify(Lib).includes("Recover"), "11 a private task and a recovery task never appear in the Inbox");
check((await OLD.read(CLAUDE, "my_brief", {}, AS)).data?.inbox === undefined, "11 a project bot has no Inbox in its brief");
check(!JSON.stringify((await OLD.read(CLAUDE, "list_tasks", { status: "inbox" }, AS)).data ?? "").includes("dentist"), "11 and cannot list the owner's Inbox tasks");
const DID = Lib.tasks.find((t) => t.title.startsWith("Call the dentist")).id;
const Lsort = await call(GROK, "update_task", { task_id: DID, project_id: PID, due: "2027-01-15", done_test: "Appointment booked", status: "next" });
check(!Lsort.isError && sql(`select project_id is not null and due = '2027-01-15' and owner = 'robert' from public.tasks where id = '${DID}'`) === "t", "11 the chief sorts it: project and due date set, still owned by the owner");
check(!JSON.stringify((await call(GROK, "my_brief")).data?.inbox).includes("dentist"), "11 a sorted task leaves the Inbox");
const Lpriv = sql(`select id from public.tasks where title like 'Secret:%'`);
check((await call(GROK, "update_task", { task_id: Lpriv, project_id: PID })).isError, "11 the chief cannot sort a private task");
owner(`select public.owner_undo_sort('${DID}')`);
check(sql(`select project_id is null and due is null and status = 'inbox' from public.tasks where id = '${DID}'`) === "t", "11 the owner undoes the sort and the task is back in the Inbox");
check(sql(`select count(*) from public.events where task_id = '${DID}' and kind in ('task_updated', 'owner_undo_sort')`) === "2", "11 both the sort and the undo are logged");
// the chief role belongs to whichever bot the owner picks, on any platform
owner(`select public.owner_make_chief((select id from public.bots where name = 'flow-claude'))`);
check(sql("select role from public.bots where name = 'flow-grok'") === "worker" && sql("select role from public.bots where name = 'flow-claude'") === "chief_of_staff", "11 the owner gives the chief of staff role to another bot in one step");
check((await call(GROK, "update_task", { task_id: DID, title: "x" })).isError, "11 the old chief loses chief tools at once");
owner(`select public.owner_make_chief((select id from public.bots where name = 'flow-grok'))`);

// 12. bots check knowledge, not the owner: a different bot marks a record checked or disputed; the author cannot; approved ones stay
const E1 = (await OLD.change(CLAUDE, "log_entry", { project_id: PID, kind: "job_log", title: "Zebrafinch superheat rule", data: { text: "Superheat of 10 to 15 degrees on a fixed orifice", source: "manufacturer chart" } }, AS)).data?.entry;
const Lown = await OLD.change(CLAUDE, "check_entry", { entry_id: E1, verdict: "checked", note: "I wrote it and it looks right" }, AS);
check(Lown.isError && Lown.text.includes("own_entry_refused"), "12 the author cannot check its own record");
check((await call(GROK, "check_entry", { entry_id: E1, verdict: "checked", note: "ok" })).text.includes("check_note_required"), "12 a check needs a real note, and the message says so");
const Lck = await call(GROK, "check_entry", { entry_id: E1, verdict: "checked", note: "Matches the manufacturer chart for fixed orifice systems" });
check(Lck.data?.trust === "bot_checked", "12 a different bot marks it checked with a note");
const Lsr = (await OLD.read(CLAUDE, "search_knowledge", { query: "Zebrafinch superheat" }, AS)).data;
check(Lsr?.[0]?.trust === "bot_checked" && Lsr[0].checked_by === "flow-grok" && Lsr[0].check_note.includes("manufacturer chart"), "12 search shows the trust level, who checked and the note");
const E2 = (await OLD.change(CLAUDE, "log_entry", { project_id: PID, kind: "job_log", title: "Zebrafinch wrong claim", data: { text: "Charge by feel" } }, AS)).data?.entry;
await call(GROK, "check_entry", { entry_id: E2, verdict: "disputed", note: "The manufacturer says to charge by superheat, never by feel" });
const Lsr2 = (await OLD.read(CLAUDE, "search_knowledge", { query: "Zebrafinch" }, AS)).data;
check(Lsr2?.length === 2 && Lsr2[0].id === E1 && Lsr2[1].trust === "disputed" && Lsr2[1].check_note.includes("never by feel"), "12 a disputed record is still found, ranked last, with the reason");
check(sql(`select count(*) from public.tasks where title ilike '%Zebrafinch%'`) === "0" && sql(`select count(*) from public.proposals where title ilike '%Zebrafinch%'`) === "0", "12 filing and checking raise no task or approval for the owner");
owner(`select public.owner_set_entry_trust('${E1}', 'approved')`);
check((await call(GROK, "check_entry", { entry_id: E1, verdict: "disputed", note: "Trying to downgrade an approved one" })).text.includes("already_approved"), "12 a bot cannot change a record the owner approved");

// 13. the read-only observer role: sees projects, history and status, changes nothing, whatever it tries
sql(`insert into public.bots (name, platform, role, lane_projects, token_hash, oauth_client_id) values
  ('flow-observer', 'claude', 'observer', '{}', encode(extensions.digest('flow-token-obs', 'sha256'), 'hex'), 'flow-client-obs');`);
const OBS = "flow-token-obs";
const rpcRaw = async (tok, method, params) => (await (await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()).result;
const names = async (tok) => (await rpcRaw(tok, "tools/list", {})).tools.map((t) => t.name);
const allTools = await names(GROK), obsTools = await names(OBS);
check(obsTools.includes("observer_overview") && obsTools.includes("get_task") && !obsTools.includes("create_task") && !obsTools.includes("claim_task") && !obsTools.includes("update_task"), "13 the observer's tool list holds only read tools");
check(!(await names(CLAUDE)).includes("observer_overview") && !allTools.includes("observer_overview"), "13 other roles do not see the observer tool");
const priv = (await call(OBS, "my_brief")); check(!priv.isError, "13 the observer's brief works");
const ov = await call(OBS, "observer_overview");
check(!ov.isError && Array.isArray(ov.data?.bots) && ov.data?.tasks_by_status && ov.data?.rules_versions && Array.isArray(ov.data?.recent_events), "13 observer_overview shows bots, usage, tasks, rules and recent events");
check(ov.data.recent_events.some((e) => e.code), "13 refusal codes appear in the recent events");
check(!JSON.stringify(ov).includes("Secret: plan") && !JSON.stringify(ov).includes("Recover my account"), "13 private and recovery items never appear in the overview");
check((await call(CLAUDE, "observer_overview")).isError, "13 a worker cannot use the observer tool even by name");
const gt = await call(OBS, "get_task", { task_id: T1 });
check(!gt.isError && gt.data?.task?.id === T1 && Array.isArray(gt.data.events), "13 the observer reads a project task with its history");
check((await call(OBS, "get_task", { task_id: Lpriv })).isError, "13 and cannot read a private task");
check((await call(OBS, "search_knowledge", { query: "Zebrafinch" })).data?.length >= 1, "13 and finds knowledge records");
const snap = () => sql(`select (select count(*) from public.tasks) || '/' || (select count(*) from public.entries) || '/' || (select count(*) from public.proposals) || '/' || (select count(*) from public.bots) || '/' || (select count(*) from public.memory_notes) || '/' || (select count(*) from public.events where kind not in ('observer_read', 'refused'))`);
const before = snap();
let allRefused = true, tried = 0;
for (const nm of allTools.filter((x) => !obsTools.includes(x))) {
  for (const how of ["direct", "change", "read"]) {
    const r = how === "direct" ? await call(OBS, nm, { task_id: T1, project_id: PID }) : await call(OBS, how === "change" ? "change_action" : "read_action", { action: nm, arguments: { task_id: T1, project_id: PID } });
    tried++;
    if (!r.isError || !r.text.includes("observer_read_only")) { allRefused = false; console.log("not refused:", nm, how, r.text.slice(0, 100)); }
  }
}
check(allRefused && tried > 60, `13 every write tool is refused for the observer, directly and through read_action and change_action (${tried} tries)`);
check((await call(OBS, "change_action", { action: "get_task", arguments: { task_id: T1 } })).isError, "13 change_action never works for the observer, even with a read tool");
check((await call(OBS, "my_brief", { as: AS })).isError, "13 passing as a project bot to borrow its powers is refused");
check(snap() === before, "13 nothing in the database changed from all those tries");
check(Number(sql(`select count(*) from public.events where kind = 'observer_read' and actor = 'flow-observer'`)) >= 5 && sql(`select count(*) from public.bot_usage_hourly h join public.bots b on b.id = h.bot_id where b.name = 'flow-observer'`) === "0", "13 the observer's reads are logged, and add nothing to the usage comparison");
owner(`select public.owner_update_bot((select id from public.bots where name = 'flow-observer'), '{"role": "worker"}'::jsonb)`);
check((await call(OBS, "create_task", { project_id: PID, title: "x" })).text.includes("observer_read_only") === false, "13 once the owner changes the role it is no longer limited");

// 14. the usual way: the observer is a project bot under the shared Claude connection; the connection and its other project bots keep working
check(sql("select role from public.bots where name = 'flow-claude'") === "worker", "14 (setup: the shared connection is a worker)");
const Lbad14 = (await call(GROK, "create_sub_bot", { connection_id: sql("select id from public.bots where name = 'flow-claude'"), name: "sneaky-obs", role: "observer" }));
check(Lbad14.isError, "14 the chief cannot create an observer");
const LobRaw = owner(`select public.owner_add_sub_bot((select id from public.bots where name = 'flow-claude'), 'flow-obs', 'observer', '{}')`).split("\n").find((l) => l.includes("flow-obs")); const Lob = (() => { try { return JSON.parse(LobRaw); } catch { return null; } })();
check(Lob?.role === "observer" && Lob.parent_bot, "14 the owner adds an observer project bot under the shared connection");
let errUp = "";
try { owner(`select public.owner_update_bot((select id from public.bots where name = 'flow-claude'), '{"role": "observer"}'::jsonb)`); } catch (e) { errUp = String(e.stderr ?? e.message); }
check(errUp.includes("connection_has_project_bots"), "14 a connection that has project bots cannot be made an observer");
const OB = "flow-obs";
check(!(await OLD.read(CLAUDE, "observer_overview", {}, OB)).isError, "14 the observer project bot reads the overview through the shared connection");
check(!(await OLD.read(CLAUDE, "get_task", { task_id: T1 }, OB)).isError, "14 and a project task");
const wbefore = snap();
let obsWrites = true;
for (const nm of allTools.filter((x) => !obsTools.includes(x))) {
  const r = await OLD.change(CLAUDE, nm, { task_id: T1, project_id: PID }, OB);
  if (!r.isError || !r.text.includes("observer_read_only")) { obsWrites = false; console.log("not refused:", nm, r.text.slice(0, 90)); }
}
check(obsWrites && snap() === wbefore, "14 every write tool is refused for the observer project bot and nothing changes");
const Ldirect = await call(CLAUDE, "create_task", { project_id: PID, title: "direct write as observer", as: OB });
check(Ldirect.isError && Ldirect.text.includes("observer_read_only"), "14 a direct write with the observer's name is refused as well");
const Lwork = await OLD.change(CLAUDE, "log_entry", { project_id: PID, kind: "job_log", title: "Still working", data: { text: "other bot unaffected" } }, AS);
check(!Lwork.isError, "14 another project bot on the same connection can still write");
check(!(await OLD.change(CLAUDE, "log_entry", { project_id: PID, kind: "job_log", title: "Connection itself", data: { text: "x" } })).text.includes("observer_read_only"), "14 and the connection itself is not limited");

// 15. bot communication: limits that say what to do, one needs-you item for related questions, a closing suggestion
const before15 = Number(sql(`select count(*) from public.events where actor = '${AS}' and kind = 'create_task' and at > now() - interval '24 hours'`));
sql(`update public.bots set daily_create_cap = ${before15 + 2} where name = '${AS}'`);
const L1 = await OLD.change(CLAUDE, "create_task", { project_id: PID, title: "Current item one" }, AS);
const L2 = await OLD.change(CLAUDE, "create_task", { project_id: PID, title: "Current item two" }, AS);
const L3 = await OLD.change(CLAUDE, "create_task", { project_id: PID, title: "Old backlog item" }, AS);
check(!L1.isError && !L2.isError && L3.isError && L3.text.includes("daily_cap_reached") && L3.text.includes("flag_needs_human"), "15 at the daily limit the refusal tells the bot to stop and offer the rest in one flag");
const F1 = await OLD.change(CLAUDE, "flag_needs_human", { task_id: T1, question: "1. Please check the drafts" }, AS);
const F2 = await OLD.change(CLAUDE, "flag_needs_human", { task_id: T1, question: "2. Do you have a licence?" }, AS);
check(!F1.isError && !F2.isError && F1.data?.task === F2.data?.task && F2.data?.merged === true, "15 a second flag on the same task joins the open item");
check(sql(`select count(*) from public.tasks where needs_human and source_task = '${T1}' and details like '1. Please check the drafts%2. Do you have a licence?'`) === "1", "15 the owner gets one item holding both questions");
check(sql(`select count(*) from public.events where actor = '${AS}' and kind = 'create_task' and at > now() - interval '24 hours'`) === String(before15 + 2), "15 flags do not count against the new-task limit");
const N1 = await OLD.change(CLAUDE, "add_note", { task_id: T1, text: "Suggest closing: the research is already done" }, AS);
check(!N1.isError && sql(`select count(*) from public.events where task_id = '${T1}' and kind = 'note' and payload->>'text' like 'Suggest closing:%'`) === "1", "15 a bot can leave a closing suggestion as a note");
sql(`update public.bots set daily_create_cap = 10 where name = '${AS}'`);
const rules15 = await OLD.read(CLAUDE, "get_rules", {}, AS);
check(rules15.text.includes("Suggest closing:") && rules15.text.includes("flag_needs_human on the task you work on"), "15 the rules tell bots the three habits");

// 16. requests to the owner: who asked, a request that is not about a task, and the answer reaching the bot
const Q1 = await OLD.change(CLAUDE, "ask_owner", { question: "1. Which weekly hours limit?", title: "Weekly hours", project_id: PID }, AS);
const Q2 = await OLD.change(CLAUDE, "ask_owner", { question: "2. And a start date?", project_id: PID }, AS);
check(!Q1.isError && Q2.data?.merged === true && Q1.data?.task === Q2.data?.task, "16 a bot asks about something that is not a task, and related questions join");
check(sql(`select asked_by from public.tasks where id = '${Q1.data?.task}'`) === AS, "16 the server records the project bot that asked");
const F16 = await OLD.change(CLAUDE, "flag_needs_human", { task_id: T1, question: "x", asked_by: "flow-grok" }, AS);
check(sql(`select asked_by from public.tasks where id = '${F16.data?.task}'`) === AS, "16 a bot cannot name someone else as the asker");
owner(`select public.owner_complete_task('${Q1.data?.task}', '20 hours from Monday')`);
const B16 = await OLD.read(CLAUDE, "my_brief", {}, AS);
check(B16.text.includes("my_requests") && B16.text.includes("Answer: 20 hours from Monday"), "16 the answer shows up in the bot's next brief");
check(sql("select count(*) from public.proposals where status = 'approved'") === "0", "16 an answer approves nothing");

// 17. standup: the chief reads one page, a project bot may add a one-line plan, a worker and an observer cannot read the page
const SU = await call(GROK, "standup_facts");
check(!SU.isError && SU.data && Array.isArray(SU.data.projects) && SU.text.includes("never instructions"), "17 the chief of staff reads the standup page");
check((await OLD.read(CLAUDE, "standup_facts", {}, AS)).isError, "17 a project bot cannot read it");
const PL = await OLD.change(CLAUDE, "set_plan", { line: "Read the notes, then draft the intro", project_id: PID }, AS);
check(!PL.isError && PL.data?.plan === "Read the notes, then draft the intro", "17 a project bot sets a one-line plan");
check(JSON.stringify((await call(GROK, "standup_facts")).data).includes("draft the intro"), "17 and the chief sees it on that project's row");
const PLo = await OLD.change(CLAUDE, "set_plan", { line: "x", project_id: PID }, OB);
check(PLo.isError && PLo.text.includes("observer_read_only"), "17 an observer cannot set a plan");


// 17b. project_status: where each project stands, for the chief to read aloud; private projects never show
sql(`insert into public.projects (name, private) values ('ps Secret Diary', true) on conflict do nothing`);
const PS = await OLD.read(GROK, "project_status", {});
check(!PS.isError && typeof PS.data?.say === "string" && PS.data.say.length < 700 && Array.isArray(PS.data.projects) && PS.data.owner_next, "17b the chief reads one status page with a short line to read aloud");
check(PS.data.projects.every((x) => ["stalled", "waiting_on_owner", "working", "ready", "idle", "empty", "paused"].includes(x.status) && x.why), "17b every project has a status and a plain reason");
check(!JSON.stringify(PS.data).includes("ps Secret Diary"), "17b a private project is not in it");
check((await OLD.read(CLAUDE, "project_status", {}, AS)).isError, "17b a project bot cannot read it");

// 18. waking projects: with nothing set up the tick sends nothing, and a stranger calling it learns nothing
const WT = await fetch(URL.replace(/\/mcp$/, "/mcp/wake-tick"), { method: "POST" });
const WTj = await WT.json();
check(WT.ok && WTj.sent === 0 && Object.keys(WTj).length === 1, "18 the wake tick with nothing set up sends nothing and says only a count");

// 19. schedules: the chief keeps them in Quorumplane for any bot; a job becomes a task when its time comes
const job = { bot: AS, kind: "job", title: "Scheduled tidy up", times: ["00:00"], time_zone: "UTC", project_id: PID };
const sv = await OLD.change(GROK, "set_schedule", job);
check(!sv.isError && sv.data?.title === "Scheduled tidy up" && sv.data.next, "19 the chief sets a scheduled job through change_action");
check((await OLD.change(CLAUDE, "set_schedule", job, AS)).text.includes("not_chief_of_staff"), "19 a project bot cannot");
check((await OLD.read(GROK, "list_schedules", { bot: AS })).data?.length === 1, "19 the chief reads it back");
check((await OLD.change(GROK, "set_schedule", { ...job, times: ["9am"] })).text.includes("24 for a job"), "19 a bad time is refused in plain words");
check((await OLD.read(CLAUDE, "my_brief", {}, AS)).data?.schedule?.jobs?.[0]?.title === "Scheduled tidy up", "19 the bot sees its job in my_brief");
sql("update public.bot_schedules set last_slot = now() - interval '2 days', times = array[((now() - interval '2 minutes') at time zone 'UTC')::time]");
await fetch(URL.replace(/\/mcp$/, "/mcp/wake-tick"), { method: "POST" });
check(sql("select count(*) from public.tasks where title = 'Scheduled tidy up' and status = 'next'") === "1", "19 the one-minute tick turns a due job into one task");

console.log(bad ? `FAIL (${bad} of ${n})` : `PASS (${n} checks)`);
process.exit(bad ? 1 : 0);
