// Two migrations must never share a number: the database would apply one and refuse the other. Names must be <14 digits>_<name>.sql. Run in CI.
import { readdirSync } from "node:fs";
const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql"));
const bad = files.filter((f) => !/^\d{14}_[a-z0-9_]+\.sql$/.test(f));
const seen = new Map(); const dup = [];
for (const f of files) { const n = f.slice(0, 14); if (seen.has(n)) dup.push(`${seen.get(n)} and ${f}`); else seen.set(n, f); }
if (bad.length || dup.length) { if (bad.length) console.error("FAIL: bad migration file names: " + bad.join(", ")); if (dup.length) console.error("FAIL: two migrations share a number: " + dup.join("; ")); process.exit(1); }
console.log(`ok: ${files.length} migrations, every number is unique`);
