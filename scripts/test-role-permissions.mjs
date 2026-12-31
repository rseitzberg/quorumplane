// The permissions table must say exactly what the rules server offers each role (supabase start + functions serve).
// Usage: node scripts/test-role-permissions.mjs ; with PRINT=1 it prints what the server offers, one "role action" per line.
import { execFileSync } from "node:child_process";

const URL = process.env.MCP_URL ?? "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"],
  { encoding: "utf8", input: q }).trim();
const ROLES = ["worker", "reviewer", "scout", "chief_of_staff", "observer"];
sql(`update public.bots set paused = true where role = 'chief_of_staff';
  insert into public.bots (name, platform, role, lane_projects, token_hash) values
  ${ROLES.map((r) => `('perm-${r}', 'claude', '${r}', '{}', encode(extensions.digest('perm-token-${r}', 'sha256'), 'hex'))`).join(",\n  ")}
  on conflict (name) do update set paused = false, token_hash = excluded.token_hash;`);

for (let i = 0, ok = 0; i < 60 && ok < 3; i++) {
  const r = await fetch(URL, { method: "POST" }).catch(() => null);
  ok = r?.status === 401 ? ok + 1 : 0;
  if (ok < 3) await new Promise((res) => setTimeout(res, 1000));
}
let bad = 0;
for (const role of ROLES) {
  const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer perm-token-${role}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_actions", arguments: {} } }) });
  const offered = JSON.parse((await r.json()).result.content[0].text).actions.map((a) => a.name).sort();
  if (process.env.PRINT) { for (const a of offered) console.log(`${role} ${a}`); continue; }
  const table = sql(`select permission from public.role_permissions where role = '${role}' order by permission`).split("\n").filter(Boolean).sort();
  const missing = offered.filter((a) => !table.includes(a)), extra = table.filter((a) => !offered.includes(a));
  if (missing.length || extra.length) bad++;
  console.log(`${missing.length || extra.length ? "NOT OK" : "ok"} - ${role}: ${offered.length} actions${missing.length ? `; add to role_permissions: ${missing.join(", ")}` : ""}${extra.length ? `; in the table but not offered: ${extra.join(", ")}` : ""}`);
}
if (!process.env.PRINT) console.log(bad ? `FAIL: ${bad} role(s) differ` : "PASS");
process.exit(bad ? 1 : 0);
