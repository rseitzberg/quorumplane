// Checks the safe Markdown reader: formatting works, and nothing active gets through.
import { renderMarkdown as r } from "../web/app/markdown.js";
import assert from "node:assert/strict";
const has = (h, s) => assert.ok(h.includes(s), `expected ${s} in ${h}`), no = (h, s) => assert.ok(!h.includes(s), `unexpected ${s} in ${h}`);
has(r("# Plan\n\n- a\n- b"), "<h2"); has(r("# Plan\n\n- a\n- b"), "<ul><li>a</li><li>b</li></ul>");
has(r("1. x\n2. y"), "<ol>"); has(r("**b** and *i* and `c<d>`"), "<strong>b</strong>"); has(r("`c<d>`"), "<code>c&lt;d&gt;</code>");
has(r("| a | b |\n|---|---|\n| 1 | 2 |"), "<th>a</th>"); has(r("- [x] done\n- [ ] open"), "☑");
has(r("- a\n  - b"), "<ul><li>a<ul><li>b</li></ul></li></ul>");
const bad = r("<script>alert(1)</script> <img src=x onerror=alert(1)>\n\n[x](javascript:alert(1)) [y](data:text/html,hi) ![p](https://evil.example/t.png) [ok](https://example.com/a?b=1&c=2)\n\n```\n<b>raw</b>\n```");
no(bad, "<script"); no(bad, "<img"); no(bad, "href=\"javascript"); no(bad, "href=\"data"); has(bad, "&lt;script&gt;"); has(bad, 'href="https://example.com/a?b=1&amp;c=2"'); has(bad, "[image: p]"); has(bad, "&lt;b&gt;raw");
no(r('[a](https://x.example/"onmouseover="alert(1))'), "onmouseover=\"");
const fast = (txt) => { const t = Date.now(); r(txt); assert.ok(Date.now() - t < 200, "slow input: " + txt.slice(0, 20)); };
fast("# a" + " ".repeat(19000)); fast("# a" + " #".repeat(9000)); fast("#".repeat(19000)); fast(">".repeat(19000)); fast("[".repeat(19000)); fast("- ".repeat(9000)); fast("|".repeat(19000) + "\n|---|"); fast("*a ".repeat(6000)); fast("[a](".repeat(5000));
fast(("> ".repeat(40) + "x\n").repeat(200)); fast("\n".repeat(19000)); fast("a\n".repeat(9000));
has(r("## Title ##"), "Title</h3>"); no(r("## Title ##"), "##");
console.log("markdown checks passed");
