// A small, safe Markdown reader for documents that bots write. Everything is escaped first, so raw HTML shows as text.
// Links are only http, https and mailto. Images are never loaded; they show as their text. No scripts, no styles, no remote content.
const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" }[c]));
const SAFE = /^(https?:\/\/|mailto:)[^\s<>"']+$/i;

function inline(src) {
  const codes = [];
  let s = String(src ?? "").replace(/\u0000/g, "").replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]*)\)/g, (_, alt) => `<span class="md-img">[image${alt ? ": " + alt : ""}]</span>`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) => {
    const raw = url.replace(/&amp;/g, "&");
    return SAFE.test(raw) ? `<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${text}</a>` : text;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\*)/g, "$1<em>$2</em>").replace(/~~([^~]+)~~/g, "<del>$1</del>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[Number(i)])}</code>`);
}

const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

const LONG = 1000;   // a longer line is shown as plain text: no pattern matching on it, so no bot text can make the page slow
export function renderMarkdown(text, depth = 0) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n"), out = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (l.length > LONG) { out.push(`<p>${esc(l.trim())}</p>`); i++; continue; }
    const fence = l.match(/^\s*(```|~~~)/);
    if (fence) { const buf = []; i++; while (i < lines.length && !lines[i].trim().startsWith(fence[1])) buf.push(lines[i++]); i++; out.push(`<pre class="md-pre"><code>${esc(buf.join("\n"))}</code></pre>`); continue; }
    const h = l.trim().match(/^(#{1,6})\s+(.*)$/);
    if (h && /^\s{0,3}#/.test(l)) { let t = h[2], e = t.length; while (e > 0 && t[e - 1] === "#") e--; t = t.slice(0, e).trimEnd() || t; const n = Math.min(h[1].length + 1, 6); out.push(`<h${n} class="md-h">${inline(t)}</h${n}>`); i++; continue; }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push("<hr>"); i++; continue; }
    if (/^\s*>/.test(l)) {
      const buf = []; while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(depth >= 6 ? `<p>${esc(buf.join("\n"))}</p>` : `<blockquote>${renderMarkdown(buf.join("\n"), depth + 1)}</blockquote>`); continue;
    }
    if (l.includes("|") && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1])) {
      const head = cells(l); i += 2; const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) rows.push(cells(lines[i++]));
      out.push(`<div class="md-tw"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      continue;
    }
    const li = (x) => x.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (li(l)) {
      const items = [];
      while (i < lines.length && li(lines[i])) { const m = li(lines[i]); items.push({ lvl: Math.min(Math.floor(m[1].replace(/\t/g, "  ").length / 2), 4), ord: /\d/.test(m[2]), t: m[3] }); i++; }
      let html = "", stack = [];
      for (const it of items) {
        while (stack.length > it.lvl + 1) html += `</li></${stack.pop()}>`;
        if (stack.length === it.lvl + 1) html += "</li>";
        while (stack.length < it.lvl + 1) { const tag = it.ord ? "ol" : "ul"; html += `<${tag}>`; stack.push(tag); }
        const task = it.t.match(/^\[([ xX])\]\s+(.*)$/);
        html += task ? `<li class="md-task">${task[1] === " " ? "☐" : "☑"} ${inline(task[2])}` : `<li>${inline(it.t)}`;
      }
      while (stack.length) html += `</li></${stack.pop()}>`;
      out.push(html); continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^\s{0,3}(#{1,6}\s|```|~~~|>)/.test(lines[i]) && !li(lines[i])) buf.push(lines[i++]);
    out.push(`<p>${buf.map((b) => inline(b.trim())).join("<br>")}</p>`);
  }
  return out.join("\n");
}
