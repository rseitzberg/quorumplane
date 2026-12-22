// The setup text lives in web/app/connect-text.txt (what the app shows and copies). docs/CLAUDE_PROJECTS.md must hold the
// identical text between its markers, so the two cannot drift apart. Run in CI.
import { readFileSync } from "node:fs";
const src = readFileSync("web/app/connect-text.txt", "utf8").trim();
const doc = readFileSync("docs/CLAUDE_PROJECTS.md", "utf8");
const m = doc.match(/<!-- connect-text:start -->\s*```\n([\s\S]*?)\n```\s*<!-- connect-text:end -->/);
if (!m) { console.error("FAIL: markers not found in docs/CLAUDE_PROJECTS.md"); process.exit(1); }
if (m[1].trim() !== src) { console.error("FAIL: docs/CLAUDE_PROJECTS.md differs from web/app/connect-text.txt"); process.exit(1); }
console.log("ok: the setup text matches in the app file and the docs");
