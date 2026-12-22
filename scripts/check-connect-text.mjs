// The setup texts live in web/app/ (what the app shows and copies). docs/CLAUDE_PROJECTS.md must hold the identical
// text between its markers, and the rules server must send the short one in its own instructions, so none can drift apart.
// The short text has a length limit because platforms cut long instructions. Run in CI.
import { readFileSync } from "node:fs";
const doc = readFileSync("docs/CLAUDE_PROJECTS.md", "utf8");
const fail = (m) => { console.error("FAIL: " + m); process.exit(1); };
const inDoc = (name) => doc.match(new RegExp(`<!-- ${name}:start -->\\s*\`\`\`\\n([\\s\\S]*?)\\n\`\`\`\\s*<!-- ${name}:end -->`))?.[1]?.trim();
const long = readFileSync("web/app/connect-text.txt", "utf8").trim(), short = readFileSync("web/app/connect-text-short.txt", "utf8").trim();
if (inDoc("connect-text") !== long) fail("docs/CLAUDE_PROJECTS.md differs from web/app/connect-text.txt");
if (inDoc("connect-short") !== short) fail("docs/CLAUDE_PROJECTS.md differs from web/app/connect-text-short.txt");
if (short.length > 700) fail(`the short setup text is ${short.length} characters; the limit is 700`);
const idx = readFileSync("supabase/functions/mcp/index.ts", "utf8");
const m = idx.match(/const START_TEXT = "((?:[^"\\]|\\.)*)";/);
if (!m || JSON.parse(`"${m[1]}"`) !== short) fail("the rules server's START_TEXT differs from web/app/connect-text-short.txt");
if (!/^Quorumplane[^.]*\. Safety:/.test(short)) fail("the short text must put the safety rules first");
console.log(`ok: setup texts match (short text ${short.length} of 700 characters)`);
