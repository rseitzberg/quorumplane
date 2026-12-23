// docs/ARCHITECTURE.md must mention every database table (from the migrations) and every bot tool (from the rules server),
// so the page cannot fall behind what is built. Run in CI.
import { readFileSync, readdirSync } from "node:fs";
const doc = readFileSync("docs/ARCHITECTURE.md", "utf8");
const sql = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).map((f) => readFileSync("supabase/migrations/" + f, "utf8")).join("\n");
const created = new Set([...sql.matchAll(/create table (?:if not exists )?(?:public\.)?([a-z_]+)/gi)].map((m) => m[1].toLowerCase()));
for (const m of sql.matchAll(/drop table (?:if exists )?(?:public\.)?([a-z_]+)/gi)) created.delete(m[1].toLowerCase());
const idx = readFileSync("supabase/functions/mcp/index.ts", "utf8");
const tools = new Set([...idx.matchAll(/\{ name: "([a-z_]+)", rpc:/g)].map((m) => m[1]));
for (const t of ["list_actions", "read_action", "change_action"]) tools.add(t);
const missing = [...[...created].filter((t) => !doc.includes("`" + t + "`")).map((t) => "table " + t), ...[...tools].filter((t) => !doc.includes("`" + t + "`")).map((t) => "tool " + t)];
if (missing.length) { console.error("FAIL: docs/ARCHITECTURE.md does not mention: " + missing.join(", ")); process.exit(1); }
console.log(`ok: ARCHITECTURE.md names all ${created.size} tables and ${tools.size} tools`);
