// The free demo project is shared with another app's own schemas (crm, crm_api). Two commands would damage it from
// our side: `supabase config push` (replaces the project's exposed API schemas with our local list; our local list must NOT
// name crm_api, because a listed schema that does not exist stops the whole API) and
// `supabase db reset` against a linked project (wipes every schema). No workflow or script may run either. Run in CI.
import { readFileSync, readdirSync } from "node:fs";
const files = [...readdirSync(".github/workflows").map((f) => ".github/workflows/" + f), ...readdirSync("scripts").filter((f) => !f.startsWith("check-demo-guards")).map((f) => "scripts/" + f)];
const bad = [];
for (const f of files) {
  const t = readFileSync(f, "utf8").split("\n");
  t.forEach((line, i) => {
    if (/^\s*#/.test(line) || /^\s*\/\//.test(line)) return;
    if (/supabase\s+config\s+push/.test(line)) bad.push(`${f}:${i + 1} runs config push`);
    if (/supabase\s+db\s+reset[^\n]*--linked/.test(line)) bad.push(`${f}:${i + 1} resets a linked project`);
  });
}
if (bad.length) { console.error("FAIL: " + bad.join("; ")); process.exit(1); }
console.log("ok: no config push or linked reset in workflows or scripts");
