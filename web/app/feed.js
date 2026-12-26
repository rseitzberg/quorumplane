// The Activity screen as a feed: one card per thing that happened, with a picture, a short line, a tag, and a place to comment.
// The owner's comments and a bot's one-line replies hang under the post. Routine events (picked up, gave back, notes, check-ins)
// fold into one row. Comments never approve anything; they are plain instructions, handled by the bot whose post it is.
// Comments need the database from the release after v0.20.0: where it is missing, the feed still draws, without the reply boxes.
const NEEDS = new Set(["flag_needs_human", "ask_owner", "needs_human", "proposal", "rule_proposed", "memory_proposed", "join_requested", "sprint_proposed", "capability_requests"]);
const PROBLEM = new Set(["usage_blocked", "limit_switch_changed"]);
const DONE = new Set(["entry", "daily_brief", "sprint_report", "review", "done", "memory_accepted", "chief_answered"]);
const HIDE = new Set(["comment_reply", "owner_comment", "heartbeat", "selftest_run", "ping"]);   // never a post, never counted
const COLORS = ["#2456d6", "#0f766e", "#9a5b00", "#7a3e9d", "#a8442a", "#3b6b2f", "#8a3b5c", "#34607a"];
const color = (n) => { let h = 0; for (const c of String(n ?? "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
// 1 needs the owner, 2 a problem, 3 finished work, 4 everything else
export function rank(e) {
  if (NEEDS.has(e.kind)) return 1;
  if (PROBLEM.has(e.kind) || (e.kind === "status" && ["blocked", "failed"].includes(e.payload?.result))) return 2;
  if (DONE.has(e.kind) || (e.kind === "status" && e.payload?.result === "done")) return 3;
  return 4;
}
const routine = (e) => rank(e) === 4 && !(e.kind === "note" && String(e.payload?.text ?? "").length > 160);
const TAG = { 1: ["Needs you", "need"], 2: ["Problem", "need"], 3: ["Finished work", ""] };
// "Most important first": the last 7 days by rank, newest first inside a rank; older posts follow in date order.
export function order(events, how, now = Date.now()) {
  const byNew = events.slice().sort((a, b) => b.id - a.id);
  if (how !== "important") return byNew;
  const week = now - 7 * 864e5, recent = byNew.filter((e) => new Date(e.at) >= week), old = byNew.filter((e) => new Date(e.at) < week);
  return recent.sort((a, b) => rank(a) - rank(b) || b.id - a.id).concat(old);
}
const missing = (e) => !!e && (e.code === "PGRST202" || /could not find the function|schema cache/i.test(e.message ?? ""));
const WHY = { post_not_found: "This post cannot be commented on.", comment_length: "A comment is 1 to 1000 characters.", comment_limit: "You reached today's limit for comments.", not_owner: "Only the owner can comment." };

export async function drawFeed(main, x) {
  const { sb, esc, who, ago, nice, demo, pref, setPref, stateMsg } = x;
  const r = await sb.from("events").select("id,at,actor,kind,payload").order("id", { ascending: false }).limit(120);
  if (r.error || !r.data.length) return stateMsg(main, r, "activity", "Nothing has happened yet. Every pickup, note, approval and change will be listed here as it happens.");
  const events = r.data.filter((e) => !HIDE.has(e.kind));
  const ids = events.map((e) => e.id);
  let canComment = false, C = {};
  if (!demo) {
    const cr = await sb.rpc("owner_comments", { p_events: ids });
    if (!cr.error) { canComment = true; for (const c of cr.data) (C[c.event_id] ??= []).push(c); } else if (!missing(cr.error)) canComment = false;
  }
  let how = pref("afeed", "new"), shown = 30;
  const avatar = (n, s = "") => `<span class="av ${s}" style="background:${color(n)}" aria-hidden="true">${esc(String(x.names?.[n] || n || "?").slice(0, 1).toUpperCase())}</span>`;
  const stateLine = (c, bot) => c.state === "replied" ? `${who(bot)} replied` : c.state === "handed" ? `Passed to ${who(c.handed_to)}` : c.state === "seen" ? `Seen by ${who(bot)}` : `Sent · waiting for ${who(bot)}${c.bot_last_seen ? ", last active " + ago(c.bot_last_seen) : ""}`;
  const thread = (e) => {
    const cs = C[e.id] ?? []; if (!cs.length) return "";
    return `<div class="th">${cs.map((c) => c.author === "owner"
      ? `<div class="cm">${avatar("you")}<div><p>${esc(c.text)}</p><small>${stateLine(c, e.actor)}${c.state === "sent" ? "" : " · " + ago(c.at)}</small></div></div>`
      : `<div class="cm">${avatar(c.author)}<div><p>${esc(c.text)}</p><small>${who(c.author)} · ${ago(c.at)}</small>${c.needs_answer ? '<span class="tag need">Needs your answer</span> <button class="tagbtn" data-go="approvals">Open</button>' : ""}</div></div>`).join("")}</div>`;
  };
  const post = (e) => {
    const k = rank(e), tag = TAG[k], text = String(e.payload?.text ?? ""), title = e.payload?.title ?? "";
    const long = text.length > 140, body = `${esc(nice(e.kind))}${title && e.kind !== "daily_brief" ? ` <i>${esc(title)}</i>` : ""}`;
    return `<article class="fp" data-post="${e.id}">${avatar(e.actor)}<div><div class="fh"><b>${who(e.actor)}</b><span class="h">${ago(e.at)}</span></div>
      <p class="fb">${body}${text ? `<br><span class="mut">${esc(long ? text.slice(0, 140) + "…" : text)}</span>${long ? ` <button class="more" data-full="${e.id}">Show more</button>` : ""}` : ""}</p>
      ${tag ? `<span class="tag ${tag[1]}">${tag[0]}</span>` : ""}${k === 1 ? ' <button class="tagbtn" data-go="approvals">Open</button>' : ""}</div>
      ${thread(e)}${canComment ? `<form class="rep" data-reply="${e.id}"><input maxlength="1000" placeholder="Comment to ${who(e.actor)}" aria-label="Comment to ${who(e.actor)}" autocomplete="off"><button type="submit">Send</button></form>` : ""}</article>`;
  };
  const line = (e) => `<div class="rl2"><b>${who(e.actor)}</b> ${esc(nice(e.kind))}${e.payload?.title ? ` <span class="mut">${esc(e.payload.title)}</span>` : ""}<small>${ago(e.at)}</small></div>`;
  const draw = () => {
    const list = order(events, how), cut = list.slice(0, shown); let html = "", run = [];
    const flush = () => { if (run.length) html += `<button class="rt" aria-expanded="false" data-fold>▸ ${run.length} routine update${run.length === 1 ? "" : "s"} (picked up, gave back, small notes)</button><div class="rb" hidden>${run.map(line).join("")}</div>`; run = []; };
    for (const e of cut) { if (routine(e)) run.push(e); else { flush(); html += post(e); } }
    flush();
    main.innerHTML = `<div class="fseg" role="group" aria-label="Order"><button data-how="new" class="${how === "new" ? "on" : ""}">Newest first</button><button data-how="important" class="${how === "important" ? "on" : ""}">Most important first</button></div>
      ${demo ? '<p class="mut">Comments are off in the read-only demo.</p>' : canComment ? "" : '<p class="mut">Comments open after the next release.</p>'}
      ${html}${list.length > shown ? `<button class="more" data-actmore>Show ${list.length - shown} more</button>` : ""}`;
  };
  draw();
  main._feedAbort?.abort(); const ac = (main._feedAbort = new AbortController()), opt = { signal: ac.signal };
  main.addEventListener("click", (ev) => {
    const t = ev.target;
    const h = t.closest("[data-how]"); if (h) { how = h.dataset.how; setPref("afeed", how); return void draw(); }
    if (t.closest("[data-actmore]")) { shown += 30; return void draw(); }
    const f = t.closest("[data-fold]"); if (f) { const open = f.getAttribute("aria-expanded") !== "true"; f.setAttribute("aria-expanded", String(open)); f.textContent = f.textContent.replace(/^[▸▾]/, open ? "▾" : "▸"); f.nextElementSibling.hidden = !open; return; }
    const m = t.closest("[data-full]"); if (m) { const e = events.find((q) => String(q.id) === m.dataset.full); const p = m.closest(".fb").querySelector(".mut"); p.textContent = String(e?.payload?.text ?? ""); m.remove(); }
  }, opt);
  main.addEventListener("submit", async (ev) => {
    const form = ev.target.closest("[data-reply]"); if (!form) return; ev.preventDefault();
    const input = form.querySelector("input"), text = input.value.trim(); if (!text) return;
    const id = Number(form.dataset.reply); input.disabled = true;
    const res = await sb.rpc("owner_add_comment", { p_event: id, p_text: text });
    if (res.error) { input.disabled = false; input.value = text; input.setCustomValidity(WHY[res.error.message] ?? "Could not send the comment."); input.reportValidity(); input.oninput = () => input.setCustomValidity(""); return; }
    const cr = await sb.rpc("owner_comments", { p_events: [id] });
    if (!cr.error) C[id] = cr.data;
    draw();
  }, opt);
}
