// The default rules served to bots live in docs/rules/*.md. Each must appear in a migration as the latest
// _seed_rule call for its key, so the public defaults and the database seed cannot drift apart. Run in CI.
import { readFileSync, readdirSync } from "node:fs";
const keys = { "general": "general", "role-worker": "role:worker", "role-reviewer": "role:reviewer", "role-scout": "role:scout", "role-chief_of_staff": "role:chief_of_staff" };
const sql = readdirSync("supabase/migrations").sort().map((f) => readFileSync("supabase/migrations/" + f, "utf8")).join("\n");
let bad = 0;
for (const [file, key] of Object.entries(keys)) {
  const doc = readFileSync(`docs/rules/${file}.md`, "utf8").trim();
  const calls = [...sql.matchAll(new RegExp(`_seed_rule\\('${key}', \\$rule\\$([\\s\\S]*?)\\$rule\\$\\)`, "g"))];
  if (!calls.length || calls[calls.length - 1][1].trim() !== doc) { console.error(`FAIL: docs/rules/${file}.md differs from the latest seed of ${key}`); bad++; }
}
if (bad) process.exit(1);
console.log("ok: the default rules in docs/rules match the database seed");
