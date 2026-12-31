// Attacker's-eye checks against the local stack: a logged-out visitor, a signed-in stranger who is
// not the owner, malformed or forged tokens, and the public sweep endpoint. Run after
// `supabase start` with the functions served (see ci.yml). Needs API_URL, ANON_KEY, SERVICE_ROLE_KEY
// in the environment (from `supabase status -o env`).
import { randomBytes } from "node:crypto";
const API = process.env.API_URL ?? "http://127.0.0.1:54321", ANON = process.env.ANON_KEY, SERVICE = process.env.SERVICE_ROLE_KEY ?? process.env.SERVICE_KEY;
const MCP = `${API}/functions/v1/mcp`;
let failed = 0, n = 0;
const check = (name, ok, extra = "") => { n++; if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${n} ${name} ${ok ? "" : extra}`); };
const text = async (r) => { try { return await r.text(); } catch { return ""; } };
const anon = { apikey: ANON };
const TABLES = ["memory_proposals", "capability_reports", "capability_proofs", "bots", "daily_briefs", "deployment_settings", "entries", "events", "memory_notes", "notify_state", "owner_prefs", "owners", "ping_sent", "projects", "proposals", "push_endpoints", "sprint_reports", "sprints", "tasks"];

// 1. logged out: no table gives a row (empty list or refused), and no write works
for (const t of TABLES) {
  const r = await fetch(`${API}/rest/v1/${t}?select=*&limit=1`, { headers: anon }); const b = await text(r);
  check(`logged out cannot read ${t}`, b === "[]" || r.status === 401 || r.status === 403, `${r.status} ${b.slice(0, 80)}`);
  const w = await fetch(`${API}/rest/v1/${t}`, { method: "POST", headers: { ...anon, "content-type": "application/json" }, body: "{}" });
  check(`logged out cannot write ${t}`, w.status === 401 || w.status === 403 || w.status === 404, String(w.status));
}
const FUNCS = ["owner_bot_key_make", "owner_bot_key_remove", "sub_bot_for_key", "project_status", "waiting_on", "waiting_check", "_waiting_rows", "_waiting_page", "_waiting_item", "_waiting_for_project", "_waiting_say", "sprint_tick", "ping_catchup", "sort_reminders", "chief_answer", "relay_to_owner", "escalate_unanswered", "owner_chief_answers", "owner_correct_chief_answer", "owner_wake_problems", "owner_get_daily_limits", "owner_lists_overview", "owner_get_template", "owner_save_template", "owner_set_template_hidden", "owner_delete_template", "owner_create_list", "owner_get_list", "owner_check_list_items", "owner_add_list_item", "owner_finish_list", "owner_delete_list", "owner_save_item_to_template", "add_list_template", "update_list_template", "my_list_templates", "open_lists", "add_list_item", "_template_json", "_write_template_items", "_add_list_item", "owner_set_daily_limits", "_busiest_connection", "wake_claim", "wake_result", "_wake_mark", "_tasks_wake", "_wake_waiting", "owner_set_wake", "owner_clear_wake", "owner_set_wake_enabled", "owner_wake_status", "owner_wake_limits", "owner_set_wake_limits", "owner_bot_notes", "standup_facts", "owner_standup", "set_plan", "_standup_page", "_standup_window", "ask_owner", "observer_overview", "log_refusal", "observer_log", "check_entry", "owner_make_chief", "owner_undo_sort", "owner_add_task", "owner_get_prefs", "owner_set_prefs", "owner_update_bot", "owner_decide_proposal", "owner_complete_task", "owner_add_project", "my_brief", "update_bot", "update_task", "list_projects", "bot_for_oauth", "bot_for_token", "run_selftest", "notify_claim", "overdue_unpinged", "push_list", "expire_stale_claims", "submit_daily_brief", "mark_brief_read", "owner_mark_brief_read", "file_capability_report", "file_pasted_capability_report", "list_capabilities", "capability_status", "capability_changes", "request_capability_reports", "prove_capability", "dispute_capability", "get_capability_prompt", "capability_prompt", "read_memory", "write_memory", "list_memory", "propose_system_memory", "create_sub_bot", "search_knowledge", "read_entry", "sub_bot_for", "_add_sub_bot", "quiet_projects", "waiting_work", "owner_remove_bot", "owner_review_task", "get_rules", "propose_rule", "owner_rules", "owner_set_rule", "owner_rule_history", "owner_restore_rule", "owner_decide_rule", "_rule_current", "_rule_put", "_seed_rule", "_rules_version", "_guide_visible", "_clean_block", "_rule_history_append_only", "request_to_join", "owner_join_requests", "owner_decide_join", "_clean_text", "_join_slug", "review_task", "chief_review_queue", "_guess_platform", "_bot_platform_source", "_setting_int", "list_memory_proposals", "decide_memory_proposal", "_mem_apply", "_mem_args", "_file_capability", "_parse_capability", "_cap_view", "bot_role", "_task_depth", "_subtree_height", "_is_descendant", "_task_tree_guard", "_task_order_default", "_siblings", "_write_order", "owner_add_section", "owner_rename_section", "owner_delete_section", "owner_reorder_section", "owner_move_task", "owner_reorder_task", "owner_indent_task", "owner_outdent_task", "owner_add_subtask", "owner_assign_task", "_event_project", "_task_row", "owner_projects_list", "owner_project_overview", "owner_project_tasks", "owner_project_activity", "owner_project_knowledge", "owner_bot_profile", "owner_bot_activity", "owner_bot_knowledge", "owner_bot_tasks", "_calls_sliding", "_normal_per_hour", "usage_record", "usage_gate", "usage_tick", "_bots_usage", "owner_bots_usage", "owner_bot_usage", "owner_usage_alerts", "owner_usage_answer", "owner_lift_block", "owner_usage_limits", "owner_set_usage_limits", "_usage_alerts", "usage_overview", "usage_owner_answer", "_chief_defaults", "owner_chief_status", "_latest_note"];
for (const f of FUNCS) {
  const r = await fetch(`${API}/rest/v1/rpc/${f}`, { method: "POST", headers: { ...anon, "content-type": "application/json" }, body: "{}" });
  check(`logged out cannot call ${f}`, r.status === 401 || r.status === 403 || r.status === 404, String(r.status));
}
const ac = await text(await fetch(`${API}/rest/v1/rpc/attention_counts`, { method: "POST", headers: { ...anon, "content-type": "application/json" }, body: "{}" }));
check("counts are not shown unless public read is on", ac === "null" || !/\d/.test(ac), ac);

// 2. a signed-in stranger (not the owner): same, plus every owner function says not_owner
const email = `stranger-${Date.now()}@example.test`, password = "x-" + randomBytes(8).toString("hex");
await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, "content-type": "application/json" }, body: JSON.stringify({ email, password, email_confirm: true }) });
const sess = await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { ...anon, "content-type": "application/json" }, body: JSON.stringify({ email, password }) })).json();
const me = { ...anon, authorization: `Bearer ${sess.access_token}`, "content-type": "application/json" };
for (const t of ["capability_reports", "capability_proofs", "tasks", "projects", "events", "bots", "proposals", "entries", "daily_briefs", "sprints", "bot_wake", "wake_log"]) {
  const b = await text(await fetch(`${API}/rest/v1/${t}?select=*&limit=1`, { headers: me }));
  check(`a signed-in stranger sees no ${t}`, b === "[]" || /permission denied|42501/.test(b), b.slice(0, 80));
}
for (const [f, body] of [["owner_get_prefs", {}], ["owner_set_prefs", { p_prefs: { mode: "dark" } }], ["owner_add_project", { p_name: "x" }], ["owner_add_task", { p_title: "x" }],
  ["owner_decide_proposal", { p_id: "00000000-0000-0000-0000-000000000000", p_approve: true }], ["owner_update_bot", { p_target: "00000000-0000-0000-0000-000000000000", p_changes: { role: "chief_of_staff" } }],
  ["owner_save_push", { p_endpoint: "https://example.test/x" }],
  ["owner_capabilities", {}], ["owner_file_capability_report", { p_subject: "x", p_report: "1. a\n2. b\n3. c" }], ["owner_dispute_capability", { p_subject: "x", p_item: "web", p_note: "x" }]]) {
  const r = await fetch(`${API}/rest/v1/rpc/${f}`, { method: "POST", headers: me, body: JSON.stringify(body) }); const b = await text(r);
  check(`a signed-in stranger cannot call ${f}`, r.status >= 400 && /not_owner|permission denied/.test(b), `${r.status} ${b.slice(0, 80)}`);
}
for (const f of ["my_brief", "update_bot", "bot_for_token", "run_selftest"]) {
  const r = await fetch(`${API}/rest/v1/rpc/${f}`, { method: "POST", headers: me, body: "{}" });
  check(`a signed-in stranger cannot call ${f}`, r.status === 401 || r.status === 403 || r.status === 404, String(r.status));
}
// the stranger's own login token is not a bot token
const rs = await fetch(MCP, { method: "POST", headers: { authorization: `Bearer ${sess.access_token}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
check("a user's session token is not accepted as a bot", rs.status === 401);

// 3. forged and malformed tokens at the rules server
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const forged = [`${b64({ alg: "none", typ: "JWT" })}.${b64({ iss: `${API}/auth/v1`, sub: "x", client_id: "y", exp: 9999999999 })}.`,
  `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iss: `${API}/auth/v1`, sub: "x", client_id: "y", exp: 9999999999 })}.AAAA`,
  "a.b.c", "....", "x".repeat(100000), "Bearer", "' or 1=1 --", "00000000-0000-0000-0000-000000000000"];
for (const t of forged) {
  const r = await fetch(MCP, { method: "POST", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }).catch(() => null);
  check(`forged or malformed token refused (${t.slice(0, 18)}...)`, r && [400, 401, 413, 431].includes(r.status), r ? String(r.status) : "no response");
}
const noauth = await fetch(MCP, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
check("no token: 401", noauth.status === 401);
const get = await fetch(MCP);
check("GET on the rules server is refused", get.status === 405);

// 4. the public sweep endpoint changes nothing for a stranger and leaks nothing
const sw = await fetch(`${MCP}/sweep`, { method: "POST" }); const swb = await text(sw);
check("sweep answers with a bare count", sw.status === 200 && /^\{"sent":\d+\}$/.test(swb), swb.slice(0, 80));
const swg = await fetch(`${MCP}/sweep`); check("sweep by GET is refused", swg.status === 405);

// 4b. the timer key: once the database says it is required, every timer address (and any new one) refuses a call without it or with a wrong one
const REST = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "content-type": "application/json" };
const setReq = (v) => fetch(`${API}/rest/v1/deployment_settings?key=eq.timer_key_required`, { method: "PATCH", headers: REST, body: JSON.stringify({ value: v }) });
await setReq("true");
for (const t of ["sweep", "security-tick", "usage-tick", "wake-tick", "some-new-tick"]) {
  const a = await fetch(`${MCP}/${t}`, { method: "POST" });
  check(`${t} without the timer key is refused once required`, a.status === 401, String(a.status));
  const b = await fetch(`${MCP}/${t}`, { method: "POST", headers: { "x-timer-key": "0".repeat(64) } });
  check(`${t} with a wrong timer key is refused`, b.status === 401, String(b.status));
}
await setReq("false");
const nf = await fetch(`${MCP}/some-new-tick`, { method: "POST", headers: { "x-timer-key": "0".repeat(64) } });
check("an unknown address is never served", nf.status === 401 || nf.status === 404, String(nf.status));
const wr = await fetch(`${MCP}/sweep`, { method: "POST", headers: { "x-timer-key": "0".repeat(64) } });
check("a wrong timer key is refused even during the rollout", wr.status === 401, String(wr.status));
const ok0 = await fetch(`${MCP}/sweep`, { method: "POST" });
check("during the rollout (not required) a timer call without the key still works", ok0.status === 200, String(ok0.status));

console.log(failed ? `FAIL (${failed} of ${n})` : `PASS (${n} checks)`);
process.exit(failed ? 1 : 0);
