// A bot given a role of the owner's own loses the other actions: from its menu, from list_actions and when called by name.
// Usage: node scripts/test-bot-roles.mjs (supabase start + functions serve, after `supabase db reset`)
import { execFileSync } from "node:child_process";
const URL = process.env.MCP_URL ?? "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
const U = "aaaaaaaa-0000-4000-8000-00000000b01e";
const owner = (q) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims','{"sub":"${U}","role":"authenticated"}',true); ${q}; commit;`).split("\n");
let n = 0, bad = 0;
const check = (ok, label) => { n++; if (!ok) bad++; console.log(`${ok ? "ok" : "NOT OK"} ${n} - ${label}`); };
const rpc = async (method, params) => (await (await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer br-token" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()).result;
const call = async (name, args = {}) => { const r = await rpc("tools/call", { name, arguments: args }); return { refused: !!r.isError, text: r.content[0].text }; };
const names = async () => JSON.parse((await call("list_actions")).text).actions.map((a) => a.name);
for (let i = 0, ok = 0; i < 60 && ok < 3; i++) { const r = await fetch(URL, { method: "POST" }).catch(() => null); ok = r?.status === 401 ? ok + 1 : 0; if (ok < 3) await new Promise((res) => setTimeout(res, 1000)); }
sql(`insert into public.owners (user_id) values ('${U}') on conflict do nothing;
  insert into public.bots (name, platform, role, lane_projects, token_hash) values ('br-bot', 'claude', 'worker', '{}', encode(extensions.digest('br-token', 'sha256'), 'hex'));`);
const bot = sql("select id from public.bots where name = 'br-bot'");
const before = await names();
check(before.includes("create_task") && before.includes("set_plan"), "with no roles the menu is the worker's");
const role = JSON.parse(owner("select public.owner_save_role('Reads tasks', array['list_tasks', 'get_task'])").findLast((l) => l.startsWith("{"))).name;
owner(`select public.owner_set_bot_roles('${bot}', array['${role}'])`);
const after = await names();
check(after.includes("list_tasks") && after.includes("my_brief") && !after.includes("create_task") && !after.includes("set_plan"), "list_actions leaves out what the role does not allow: " + after.join(" "));
const menu = (await rpc("tools/list", {})).tools.map((t) => t.name);
check(menu.includes("list_tasks") && !menu.includes("create_task"), "so does the menu");
const direct = await call("create_task", { title: "x" });
const byName = await call("change_action", { action: "create_task", arguments: { title: "x" } });
check(direct.refused && /role_not_allowed/.test(direct.text) && byName.refused && /role_not_allowed/.test(byName.text), "calling it anyway is refused, by name too");
check(!(await call("list_tasks")).refused && !(await call("my_brief")).refused, "what it allows still works");
owner(`select public.owner_set_bot_roles('${bot}', '{}')`);
check((await names()).includes("create_task"), "taking the role off gives the menu back");
// The lookup itself failing must refuse, not let the call through. The real function is put back afterwards.
const real = sql("select pg_get_functiondef('public.denied_actions(uuid)'::regprocedure)");
try {
  sql("create or replace function public.denied_actions(p_bot uuid) returns text[] language plpgsql stable security definer set search_path = '' as $$ begin raise exception 'broken'; end $$");
  const made = () => sql("select count(*) from public.tasks where title = 'br-unchecked'");
  const d = await call("create_task", { title: "br-unchecked" });
  const via = await call("change_action", { action: "create_task", arguments: { title: "br-unchecked" } });
  check(d.refused && /role_check_failed/.test(d.text) && via.refused && /role_check_failed/.test(via.text) && made() === "0", "a failed role lookup refuses the call, by name too, and nothing is written");
} finally { sql(real); }
check(!(await call("list_tasks")).refused, "and calls work again once the lookup does");
console.log(bad ? `FAIL (${bad} of ${n})` : `PASS (${n} checks)`);
process.exit(bad ? 1 : 0);
