import { pickFor, isAvatar, shapeOf, projectColors, projectIcons } from "./avatars.js";
import { characterHtml, autoCharacters, isCharacter, festiveFor, chooseMood, MOODS as MOOD_LIST } from "./characters.js";
import { sceneHtml } from "./scenes.js";
// The Activity screen as a feed: one card per thing that happened, with a picture, a short line, a tag, and a place to comment.
// The owner's comments and a bot's one-line replies hang under the post. Routine events (picked up, gave back, notes, check-ins)
// fold into one row. Comments never approve anything; they are plain instructions, handled by the bot whose post it is.
// Comments need the database from the release after v0.20.0: where it is missing, the feed still draws, without the reply boxes.
// Kinds whose post stands for an item somebody must decide. "Needs you" is shown only while that item is open AND the owner is the one to act
// (see view() below); with no item found, the post is an ordinary one.
const ITEM = new Set(["needs_human", "proposal", "rule_proposed", "memory_proposed", "join_requested", "sprint_proposed"]);
const PROBLEM = new Set(["usage_blocked", "limit_switch_changed"]);
const DONE = new Set(["entry", "daily_brief", "sprint_report", "review", "done", "memory_accepted", "chief_answered"]);
const HIDE = new Set(["daily_brief_read", "comment_reply", "owner_comment", "heartbeat", "selftest_run", "ping", "mood"]);   // never a post, never counted
const COLORS = ["#2456d6", "#0f766e", "#9a5b00", "#7a3e9d", "#a8442a", "#3b6b2f", "#8a3b5c", "#34607a"];
const color = (n) => { let h = 0; for (const c of String(n ?? "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
// 1 needs the owner, 2 a problem, 3 finished work, 4 everything else
export function rank(e) {
  if (e._v) return e._v.rank;
  if (PROBLEM.has(e.kind) || (e.kind === "status" && e.payload?.result === "blocked" && e.payload?.from === "review")) return 2;
  if (DONE.has(e.kind) || (e.kind === "status" && e.payload?.result === "done")) return 3;
  return 4;
}
const routine = (e) => !e._v?.keep && rank(e) === 4 && !(e.kind === "note" && String(e.payload?.text ?? "").length > 160);
const TAG = { 1: ["Needs you", "need"], 2: ["Problem", "need"], 3: ["Finished work", ""] };
const plainKind = (k) => String(k ?? "").replace(/^owner_/, "").replace(/_/g, " ");
// "Most important first": the last 7 days by rank, newest first inside a rank; older posts follow in date order.
export function order(events, how, now = Date.now()) {
  const byNew = events.slice().sort((a, b) => b.id - a.id);
  if (how !== "important") return byNew;
  const week = now - 7 * 864e5, recent = byNew.filter((e) => new Date(e.at) >= week), old = byNew.filter((e) => new Date(e.at) < week);
  return recent.sort((a, b) => rank(a) - rank(b) || b.id - a.id).concat(old);
}

// What each post stands for, from data the app already has (the item's own row), never from the words of the event.
// _v = { sentence (plain words, may hold <b>/<i> made here), line (outcome, small), rank, keep, sheet {title, html, go} }.
// "Needs you" (rank 1) only while the item is open and the owner is the one to act; any other state shows its outcome and drops to rank 4.
// an open question for the owner: the rule behind Today's and Approvals' "Bots need you" (loadBotReqs in app.js uses this too)
export const waitsForOwner = (t) => t.level === "personal" && t.needs_human === true && !["done", "dropped"].includes(t.status);
const clean = (t) => String(t ?? "").replace(/^Needs you:\s*/i, "").trim();
const RULE_WHO = { general: "every bot", "role:worker": "workers", "role:reviewer": "reviewers", "role:scout": "scouts", "role:observer": "observers", "role:chief_of_staff": "the chief of staff" };
export function makeViews(events, L, h) {
  const { esc, ago, dn, nice } = h, q = (t) => `“${esc(t)}”`;
  const chief = L.chief ? dn(L.chief) : "the chief of staff";
  const T = L.tasks ?? {}, P = L.props ?? [], R = L.rules ?? [], J = L.joins ?? [];
  const sheet = (title, who, at, state, body, go) => ({ title, go, html: `<p class="mut">${who ? esc(who) + " · " : ""}${ago(at)}</p><p><b>${esc(state)}</b></p>${body ? `<div class="pre">${esc(body)}</div>` : ""}` });
  const outcome = (status, by, at) => `${status === "approved" ? "Approved" : status === "declined" ? "Declined" : "Rejected"} by ${by} · ${ago(at)}`;
  for (const e of events) {
    const pl = e.payload ?? {}, who = dn(e.actor);
    let v = null;
    if (e.kind === "proposal" || e.kind === "sprint_proposed") {
      const it = P.find((x) => x.id === pl.proposal) ?? (pl.title ? P.find((x) => x.bot === e.actor && x.title === pl.title) : null);
      if (it) {
        const sys = /^System note: /.test(it.title), sprint = it.kind === "sprint" || e.kind === "sprint_proposed";
        const sentence = sys ? `proposed a change to the system note ${q(it.title.replace(/^System note: /, ""))}` : sprint ? `proposed a sprint: ${q(it.title)}` : `proposed ${q(it.title)}`;
        const open = it.status === "pending";
        v = { sentence, rank: open ? 1 : 4, keep: true, line: open ? "" : outcome(it.status, "you", it.decided_at), sheet: sheet(it.title, who, it.created_at, open ? "Waiting for you" : outcome(it.status, "you", it.decided_at), it.body, open ? "approvals" : null) };
      }
    } else if (e.kind === "rule_proposed") {
      const it = R.find((x) => x.id === pl.proposal);
      if (it) {
        const k = String(it.key ?? pl.key ?? ""), open = it.status === "pending";
        const sentence = `proposed a rule change for ${k.startsWith("project:") ? "a project" : RULE_WHO[k] ?? "the rules"}`;
        v = { sentence, rank: open ? 1 : 4, keep: true, line: open ? "" : outcome(it.status, "you", it.decided_at), sheet: sheet("Rule change", who, it.created_at, open ? "Waiting for you" : outcome(it.status, "you", it.decided_at), it.reason, open ? "approvals" : null) };
      }
    } else if (e.kind === "join_requested") {
      const it = J.find((x) => x.id === pl.request);
      if (it) {
        const open = it.status === "pending";
        v = { sentence: `asked to join ${q(it.project_name)}`, rank: open ? 1 : 4, keep: true, line: open ? "" : outcome(it.status, "you", it.decided_at), sheet: sheet("Join request", who, it.created_at, open ? "Waiting for you" : outcome(it.status, "you", it.decided_at), it.purpose, open ? "approvals" : null) };
      }
    } else if (e.kind === "needs_human") {
      const t = T[pl.new_task];
      if (t) {
        // the same rule Today and Approvals use (loadBotReqs in app.js): an open question on the owner's own list waits for the owner, whoever asked
        // (the chief of staff included) and whether or not the chief may answer it first; a snoozed one waits quietly
        const title = clean(t.title) || "a question", done = !waitsForOwner(t) && ["done", "dropped"].includes(t.status), open = waitsForOwner(t) && !t.snoozed;
        const st = done ? `${t.status === "dropped" ? "Closed" : "Answered"}${t.chief_state === "answered" ? " by " + chief : ""} · ${ago(t.completed_at ?? e.at)}` : t.snoozed ? "Snoozed" : "Waiting for you";
        v = { sentence: `asked: ${q(title)}`, rank: open ? 1 : 4, keep: true, line: open ? "" : st, sheet: sheet(title, who, e.at, st, t.details, open || t.snoozed ? "today" : null) };
      }
    } else if (e.kind === "memory_proposed") {
      const key = pl.key ?? "", later = events.find((x) => x.id > e.id && (x.kind === "memory_accepted" || x.kind === "memory_rejected") && x.payload?.key === key && x.payload?.project === pl.project);
      const st = later ? `${later.kind === "memory_accepted" ? "Accepted" : "Rejected"} by ${dn(later.actor)} · ${ago(later.at)}` : `Waiting for ${chief}`;
      v = { sentence: `proposed a project note ${q(key)}${L.projects?.[pl.project] && dn(e.actor) !== esc(L.projects[pl.project]) ? ` for ${esc(L.projects[pl.project])}` : ""}`, rank: 4, keep: true, line: st, sheet: sheet(key, who, e.at, st, null, null) };
    }
    else if (e.kind === "status") {
      // a task changed state: name the task, say what the change means in words
      const t = T[e.task_id]?.title ?? pl.title, name = t ? q(clean(t)) : "a task", res = pl.result;
      // set_status writes this event two ways: a reviewer sending a task back (from review; blocked only after two retries = a real problem)
      // or the bot itself moving its own task (doing to review or blocked = ordinary, it just cannot go on yet)
      const retried = res === "blocked" && pl.from === "review", own = res === "blocked" && pl.from !== "review";
      const sentence = res === "done" ? `finished ${name}` : retried ? `could not finish ${name}: review sent it back more than twice, so it is blocked` : own ? `marked ${name} as blocked: it cannot go on until something changes` : res === "review" ? `sent ${name} for review` : res === "next" ? `sent ${name} back for another try` : `moved ${name}${pl.from && res ? ` from ${plainKind(pl.from)} to ${plainKind(res)}` : ""}`;
      const why = retried ? "Blocked: review sent it back more than twice, so it waits for a decision. Open the project's Board to look at it, then re-plan it or close it." : own ? "The bot marked its own task as blocked. Open the task on the project's Board to see what it is waiting for." : "";
      v = { sentence, rank: retried ? 2 : res === "done" ? 3 : 4, keep: retried || own, line: "", sheet: why ? sheet(clean(t) || "Blocked task", who, e.at, "Blocked", why, null) : null };
    }
    else if (e.kind === "memory_accepted" || e.kind === "memory_rejected") {
      const ok = e.kind === "memory_accepted", by = pl.by ? ` from ${dn(pl.by)}` : "";
      v = { sentence: `${ok ? "accepted" : "rejected"} a project note ${q(pl.key ?? "")}${by}`, rank: ok ? 3 : 4, keep: true, line: "" };
    }
    if (v) e._v = v;
    else if (ITEM.has(e.kind)) e._v = { sentence: null, rank: 4, keep: false };   // its item is not available (older, or not readable here): an ordinary post
  }
}
const missing = (e) => !!e && (e.code === "PGRST202" || /could not find the function|schema cache/i.test(e.message ?? ""));
const WHY = { post_not_found: "This post cannot be commented on.", comment_length: "A comment is 1 to 1000 characters.", comment_limit: "You reached today's limit for comments.", not_owner: "Only the owner can comment." };

export async function drawFeed(main, x) {
  const { sb, esc, who, ago, nice, demo, pref, setPref, stateMsg } = x;
  // where the posts come from: the whole log (Activity screen) or one page of it (a project's or a bot's own log)
  const source = x.source ?? (async (before) => {
    let q = sb.from("events").select("id,at,actor,kind,task_id,payload").order("id", { ascending: false }).limit(120); if (before) q = q.lt("id", before);
    const r = await q; return r.error ? r : { data: { events: r.data, next_before: r.data.length >= 120 ? r.data[r.data.length - 1].id : null } };
  });
  const first = await source(null);
  if (first.error || !(first.data.events ?? []).length) return stateMsg(main, first, "activity", x.empty ?? "Nothing has happened yet. Every pickup, note, approval and change will be listed here as it happens.");
  const events = []; let nextBefore = null, canComment = false; const C = {}, TASKS = {};
  // the items the posts stand for, read with the owner's own access (each one fails quietly on its own: that post is then an ordinary one)
  const get = async (q) => { try { const r = await q; return r.error ? null : r.data; } catch { return null; } };
  const [bots, projs, props, rules, joins] = await Promise.all([
    get(sb.from("bots").select("name,display_name,role,lane_projects,avatar,created_at")).then((r) => r ?? get(sb.from("bots").select("name,display_name,role,lane_projects,created_at"))).then((r) => r ?? get(sb.from("bots").select("name,display_name,role,lane_projects"))), get(sb.from("projects").select("id,name,avatar,color,created_at")).then((r) => r ?? get(sb.from("projects").select("id,name,avatar,created_at"))).then((r) => r ?? get(sb.from("projects").select("id,name"))),
    get(sb.from("proposals").select("id,bot,title,body,kind,status,created_at,decided_at").order("created_at", { ascending: false }).limit(100)),
    get(sb.from("rule_proposals").select("id,key,reason,bot,status,created_at,decided_at").order("created_at", { ascending: false }).limit(60)),
    get(sb.from("join_requests").select("id,project_name,purpose,status,created_at,decided_at").order("created_at", { ascending: false }).limit(60))]);
  const PN = Object.fromEntries((projs ?? []).map((p) => [p.id, p.name])), BOT = Object.fromEntries((bots ?? []).map((b) => [b.name, b]));
  // a readable name: the display name; else the project the bot works on (a project bot is named after its project); else the id with spaces
  const dn = (n) => { const b = BOT[n]; const nm = x.names?.[n] || b?.display_name || (b?.lane_projects?.length === 1 ? PN[b.lane_projects[0]] : null) || String(n ?? "").replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
    return esc(nm); };
  const views = () => makeViews(events, { chief: (bots ?? []).find((b) => b.role === "chief_of_staff")?.name, projects: PN, props: props ?? [], rules: rules ?? [], joins: joins ?? [], tasks: Object.fromEntries(Object.values(TASKS).map((t) => [t.id, { ...t, snoozed: !!t.snoozed_until && new Date(t.snoozed_until) > new Date() }])) }, { esc, ago, dn, nice });
  // take in a page of events: hide the noise, read their comments and the tasks they mention, work out each post's state
  const MOODEV = [];   // the moods bots passed on their calls: one belongs to the post written in the same call (within half a minute before it)
  const take = async (res, extra = false) => {
    for (const e of res.data.events ?? []) if (e.kind === "mood" && MOOD_LIST.includes(e.payload?.mood)) MOODEV.push({ actor: e.actor, at: +new Date(e.at), mood: e.payload.mood });
    const batch = (res.data.events ?? []).filter((e) => !HIDE.has(e.kind)).map((e) => (e.payload?.title || !e.task_title ? e : { ...e, payload: { ...(e.payload ?? {}), title: e.task_title } }));
    if (!extra) nextBefore = res.data.next_before ?? null;
    if (extra) for (const e of batch) e._extra = true;
    if (!demo) {
      const cr = await sb.rpc("owner_comments", { p_events: batch.map((e) => e.id) });
      if (!cr.error) { canComment = true; for (const c of cr.data) (C[c.event_id] ??= []).push(c); }
    }
    const tid = [...new Set(batch.flatMap((e) => [e.task_id, e.kind === "needs_human" ? e.payload?.new_task : null]).filter(Boolean))];
    if (tid.length) for (const t of (await get(sb.from("tasks").select("id,title,details,status,level,needs_human,chief_state,completed_at,snoozed_until,project_id").in("id", tid)) ?? await get(sb.from("tasks").select("id,title,details,status,level,needs_human,chief_state,completed_at,project_id").in("id", tid)) ?? [])) TASKS[t.id] = t;
    // a post about a task says which one (the log stores only the task id)
    for (const e of batch) if (!e.payload?.title && e.task_id && TASKS[e.task_id]?.title) e.payload = { ...(e.payload ?? {}), title: String(TASKS[e.task_id].title).replace(/^Needs you:\s*/i, "") };
    events.push(...batch); views();
  };
  await take(first);
  let how = pref("afeed", "new"), shown = 30, talkSince = null;
  if (how === "talk" && (demo)) how = "new";
  const byJoin = (xs) => xs.slice().sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || a.name.localeCompare(b.name));
  const CAUTO = autoCharacters(byJoin(bots ?? []).map((b) => b.name));
  const pOrder = byJoin((projs ?? []).map((p) => ({ ...p, name: p.id }))).map((p) => p.id);   // join order, then id: never the name
  const PAUTO = projectIcons(pOrder), PCOL = projectColors(pOrder);
  const PA = Object.fromEntries((projs ?? []).map((p) => [p.id, p.avatar])), PC = Object.fromEntries((projs ?? []).map((p) => [p.id, p.color]));
  // a bot's picture is a character with a face: its own (approved) choice, else one picked from its name; the mood comes from what happened and the
  // festive extra from today's date (the owner can switch them off in Settings). The owner's comments keep a plain "You" disc.
  const off = new Set(String(pref("holidays_off", "")).split(",").filter(Boolean)), holidays = pref("holidays", "on") !== "off", today = new Date();
  const avatar = (n, s = "", mood = "neutral") => {
    if (n === "you") return `<span class="av ${s}" style="background:${color(n)}" aria-hidden="true">You</span>`;
    const b = BOT[n], key = isCharacter(b?.avatar) ? b.avatar : CAUTO[n], joined = b?.created_at ? new Date(b.created_at) : null;
    return characterHtml(key, { mood, fest: holidays ? festiveFor(today, joined, off) : null }, s);
  };
  // the project a post belongs to (its task's project, else the bot's only project), with the colour and icon the scenes use
  const projOf = (e) => { const id = TASKS[e.task_id]?.project_id ?? (BOT[e.actor]?.lane_projects?.length === 1 ? BOT[e.actor].lane_projects[0] : null), name = id ? PN[id] : null; return name ? { name, color: /^#[0-9a-f]{6}$/.test(PC[id] ?? "") ? PC[id] : PCOL[id] ?? color(id), icon: isAvatar(PA[id]) ? PA[id] : PAUTO[id] ?? pickFor(id) } : null; };
  const SCENE_OF = { needs_human: "question", proposal: "proposal", rule_proposed: "proposal", memory_proposed: "proposal", join_requested: "proposal", sprint_proposed: "proposal" };
  // The face follows what the bot said it feels, but the app's own signs win where it matters: a problem always looks worried or frustrated, and a post
  // that needs the owner is never cheerful.
  const botMood = (e) => { const t = +new Date(e.at), m = MOODEV.filter((x) => x.actor === e.actor && x.at >= t && x.at - t <= 30000).sort((a, b) => a.at - b.at)[0]; return m?.mood; };
  const moodOf = (e, k) => chooseMood(k, !!e._v?.keep, botMood(e));
  const stateLine = (c, bot) => c.state === "replied" ? `${dn(bot)} replied` : c.state === "handed" ? `Passed to ${dn(c.handed_to)}` : c.state === "seen" ? `Seen by ${dn(bot)}` : `Sent · waiting for ${dn(bot)}${c.bot_last_seen ? ", last active " + ago(c.bot_last_seen) : ""}`;
  const thread = (e, since = null) => {
    const cs = C[e.id] ?? []; if (!cs.length) return "";
    return `<div class="th">${cs.map((c) => c.author === "owner"
      ? `<div class="cm">${avatar("you")}<div><p class="clamp">${esc(c.text)}</p><small>${stateLine(c, e.actor)}${c.state === "sent" ? "" : " · " + ago(c.at)}</small></div></div>`
      : `<div class="cm">${avatar(c.author)}<div><p class="clamp">${esc(c.text)}</p><small>${dn(c.author)} · ${ago(c.at)}</small>${since != null && +new Date(c.at) > since ? ' <span class="tag need">New reply</span>' : ""}${c.needs_answer ? '<span class="tag need">Needs your answer</span> <button class="tagbtn" data-go="today">Open</button>' : ""}</div></div>`).join("")}</div>`;
  };
  const pi = (pj) => `<span class="pi" style="background:${pj.color}"><svg viewBox="0 0 24 24" aria-hidden="true">${shapeOf(pj.icon)}</svg></span>`;
  const post = (e, since = null) => {
    const k = rank(e), tag = TAG[k], text = String(e.payload?.text ?? ""), title = e.payload?.title ?? "", v = e._v;
    const long = text.length > 140, body = v?.sentence ? v.sentence : `${esc(nice(e.kind))}${title && e.kind !== "daily_brief" ? ` <i>${esc(title)}</i>` : / (of|on|about)$/.test(nice(e.kind)) ? " a task" : ""}`;
    const pj = projOf(e), big = pj && (k === 1 || k === 2 || k === 3), sc = big ? sceneHtml(k === 2 ? "problem" : k === 3 ? "finished" : SCENE_OF[e.kind] ?? "question", pj.color, pj.icon) : "";
    return `<article class="fp" data-post="${e.id}" tabindex="0">${avatar(e.actor, "", moodOf(e, k))}<div><div class="fh"><b>${dn(e.actor)}</b><span class="h">${pj ? `${pi(pj)}${esc(pj.name)} · ` : ""}${ago(e.at)}</span></div>
      <p class="fb clamp">${body}${text && !v?.sentence ? `<br><span class="mut">${esc(text)}</span>` : ""}</p>${sc}
      ${v?.line ? `<p class="mut ol">${esc(v.line)}</p>` : ""}${tag || v?.sheet ? `<div class="fs">${tag ? `<span class="tag ${tag[1]}">${tag[0]}</span>` : ""}${v?.sheet ? `<button class="tagbtn" data-openev="${e.id}">Open</button>` : ""}</div>` : ""}</div>
      ${thread(e, since)}${canComment ? `<form class="rep" data-reply="${e.id}"><input maxlength="1000" placeholder="Comment to ${dn(e.actor)}" aria-label="Comment to ${dn(e.actor)}" autocomplete="off"><button type="submit">Send</button></form>` : ""}</article>`;
  };
  const line = (e) => `<div class="rl2"><b>${dn(e.actor)}</b> ${e.kind === "status" && e.payload?.result ? `changed the status${e.payload.from ? " from " + esc(plainKind(e.payload.from)) : ""} to ${esc(plainKind(e.payload.result))}` : esc(nice(e.kind))}${e.payload?.title && e.kind !== "status" ? ` <span class="mut">${esc(e.payload.title)}</span>` : ""}<small>${ago(e.at)}</small></div>`;
  // Conversations: every post that has a comment, latest comment or reply on top; a dot marks replies that came after the owner last opened it
  const SEEN = "convseen", seenTs = () => Number(pref(SEEN, "0")) || 0;
  const last = (e) => Math.max(0, ...(C[e.id] ?? []).map((c) => +new Date(c.at)));
  const unread = (e, since) => (C[e.id] ?? []).some((c) => c.author !== "owner" && +new Date(c.at) > since);
  const loadTalk = async () => {   // commented posts older than the page already loaded
    if (talkLoaded || demo || x.source) return; talkLoaded = true;
    const cr = await sb.from("comments").select("event_id,created_at").order("created_at", { ascending: false }).limit(300);
    if (cr.error) return;
    const have = new Set(events.map((e) => e.id)), need = [...new Set(cr.data.map((c) => c.event_id))].filter((id) => !have.has(id)).slice(0, 150);
    if (!need.length) return;
    const er = await sb.from("events").select("id,at,actor,kind,task_id,payload").in("id", need);
    if (!er.error && er.data.length) await take({ data: { events: er.data, next_before: null } }, true);
  };
  let talkLoaded = false;
  // the post's own page (a sheet over the feed, so Back returns to the same place): full text, the task and its history, every comment
  const detail = (e) => {
    const v = e._v, t = e.task_id ? TASKS[e.task_id] : null, text = String(e.payload?.text ?? ""), title = e.payload?.title ?? t?.title ?? "";
    const hist = e.task_id ? events.filter((q) => q.task_id === e.task_id && q.id !== e.id).sort((a, b) => b.id - a.id).slice(0, 15) : [];
    const cs = C[e.id] ?? [];
    const html = `<p class="mut">${dn(e.actor)} · ${ago(e.at)}</p><p>${v?.sentence ? v.sentence : `${esc(nice(e.kind))}${title ? ` <i>${esc(title)}</i>` : ""}`}</p>
      ${v?.sheet?.html ?? ""}${text ? `<div class="pre">${esc(text)}</div>` : ""}
      ${t ? `<h4>The task</h4><p><b>${esc(String(t.title ?? "").replace(/^Needs you:\s*/i, ""))}</b><br><span class="mut">Status: ${esc(plainKind(t.status))}</span></p>` : ""}
      ${hist.length ? `<h4>History of the task</h4>${hist.map(line).join("")}` : ""}
      <h4>Comments${cs.length ? ` (${cs.length})` : ""}</h4>${cs.length ? cs.map((c) => `<p><b>${c.author === "owner" ? "You" : dn(c.author)}</b> <span class="mut">${ago(c.at)}</span><br>${esc(c.text)}</p>`).join("") : '<p class="mut">No comments yet.</p>'}
      ${canComment ? `<form class="rep" data-sheetreply="${e.id}"><input maxlength="1000" placeholder="Comment to ${dn(e.actor)}" aria-label="Comment to ${dn(e.actor)}" autocomplete="off"><button type="submit">Send</button></form>` : ""}`;
    return { title: title ? String(title).replace(/^Needs you:\s*/i, "") : "Post", html, go: v?.sheet?.go };
  };
  // a long text is cut after about three lines with "Show more" (the same on posts and comments)
  const clampAll = () => main.querySelectorAll(".clamp").forEach((el) => {
    if (el.dataset.cl || el.scrollHeight <= el.clientHeight + 1) return; el.dataset.cl = "1";
    el.insertAdjacentHTML("afterend", '<button class="more" data-clamp>Show more</button>');
  });
  const draw = () => {
    const talk = how === "talk", since = talkSince ?? seenTs();
    const list = talk ? events.filter((e) => (C[e.id] ?? []).length).sort((a, b) => last(b) - last(a)) : order(events.filter((e) => !e._extra), how), cut = list.slice(0, shown); let html = "", run = [];
    const flush = () => { if (run.length) html += `<button class="rt" aria-expanded="false" data-fold>▸ ${run.length} routine update${run.length === 1 ? "" : "s"} (picked up, gave back, small notes)</button><div class="rb" hidden>${run.map(line).join("")}</div>`; run = []; };
    for (const e of cut) { if (!talk && routine(e) && !(C[e.id] ?? []).length) run.push(e); else { flush(); html += post(e, talk ? since : null); } }
    flush();
    main.innerHTML = `<div class="fseg" role="group" aria-label="Order"><button data-how="new" class="${how === "new" ? "on" : ""}">Newest</button><button data-how="important" class="${how === "important" ? "on" : ""}">Important</button>${demo ? "" : `<button data-how="talk" class="${talk ? "on" : ""}" aria-label="Conversations"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></svg> Conversations${!talk && events.some((e) => unread(e, seenTs())) ? '<i class="dot" aria-label="new reply"></i>' : ""}</button>`}</div>
      ${demo ? '<p class="mut">Comments are off in the read-only demo.</p>' : canComment ? "" : '<p class="mut">Comments open after the next release.</p>'}
      ${talk && !list.length ? '<p class="mut">No conversations yet. Comment on any post and it will be listed here.</p>' : ""}${html}${list.length > shown ? `<button class="more" data-actmore>Show ${list.length - shown} more</button>` : nextBefore && !talk ? `<button class="more" data-actmore>Load older</button>` : ""}`;
    clampAll();
  };
  if (how === "talk") { talkSince = seenTs(); await loadTalk(); }
  draw();
  if (how === "talk") setPref(SEEN, String(Date.now()));
  main._feedAbort?.abort(); const ac = (main._feedAbort = new AbortController()), opt = { signal: ac.signal };
  main.addEventListener("click", async (ev) => {
    const t = ev.target;
    const h = t.closest("[data-how]");
    if (h) {
      how = h.dataset.how; setPref("afeed", how); shown = 30;
      if (how === "talk") { talkSince = seenTs(); await loadTalk(); draw(); setPref(SEEN, String(Date.now())); } else { talkSince = null; draw(); }
      return;
    }
    const am = t.closest("[data-actmore]");
    if (am) { if (order(events, how).length > shown) shown += 30; else { am.disabled = true; const r = await source(nextBefore); if (r.error) { nextBefore = null; } else await take(r); shown += 30; } return void draw(); }
    const f = t.closest("[data-fold]"); if (f) { const open = f.getAttribute("aria-expanded") !== "true"; f.setAttribute("aria-expanded", String(open)); f.textContent = f.textContent.replace(/^[▸▾]/, open ? "▾" : "▸"); f.nextElementSibling.hidden = !open; return; }
    const oe = t.closest("[data-openev]"); if (oe) { const e = events.find((q) => String(q.id) === oe.dataset.openev); if (e?._v?.sheet && x.openInfo) x.openInfo("fe" + e.id, e._v.sheet); return; }
    const cl = t.closest("[data-clamp]"); if (cl) { cl.previousElementSibling?.classList.remove("clamp"); cl.remove(); return; }
    const m = t.closest("[data-full]"); if (m) { const e = events.find((q) => String(q.id) === m.dataset.full); const p = m.closest(".fb").querySelector(".mut"); p.textContent = String(e?.payload?.text ?? ""); m.remove(); }
    // a tap on the post itself (not on a button, link, text box or "Show more") opens its own page
    const art = t.closest("[data-post]");
    if (art && !t.closest("button, a, input, textarea, form, .th") && x.openInfo && !getSelection()?.toString()) { const e = events.find((q) => String(q.id) === art.dataset.post); if (e) { const d = detail(e); x.openInfo("fp" + e.id, d); } }
  }, opt);
  main.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.matches?.("[data-post]") && x.openInfo) { const e = events.find((q) => String(q.id) === ev.target.dataset.post); if (e) x.openInfo("fp" + e.id, detail(e)); } }, opt);
  // the comment box at the bottom of a post's own page (the sheet lives outside the feed)
  globalThis.__feedSheetAc?.abort(); globalThis.__feedSheetAc = new AbortController();
  document.addEventListener("submit", async (ev) => {
    const form = ev.target.closest?.("[data-sheetreply]"); if (!form) return; ev.preventDefault();
    const input = form.querySelector("input"), text = input.value.trim(); if (!text) return;
    const id = Number(form.dataset.sheetreply); input.disabled = true;
    const res = await sb.rpc("owner_add_comment", { p_event: id, p_text: text });
    if (res.error) { input.disabled = false; input.value = text; input.setCustomValidity(WHY[res.error.message] ?? "Could not send the comment."); input.reportValidity(); input.oninput = () => input.setCustomValidity(""); return; }
    const cr = await sb.rpc("owner_comments", { p_events: [id] }); if (!cr.error) C[id] = cr.data;
    const e = events.find((q) => q.id === id); draw(); if (e) x.openInfo("fp" + id, detail(e));
  }, { signal: globalThis.__feedSheetAc.signal });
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
