// Redesigned screens: projects, bots and tasks. Loaded by app.js; every read and write goes through the
// owner_* functions that already exist (see supabase/migrations 20261222120000 and 20261222130000).
// A database without them answers "function not found": each screen then returns false and app.js draws the
// classic screen instead, so this file can ship before the database release.
let C, sb, esc, who, ago, DEMO, noteHtml;
export function init(ctx) { C = ctx; ({ sb, esc, who, ago, DEMO, noteHtml } = ctx); }

const missing = (e) => !!e && (e.code === "PGRST202" || e.code === "42703" || e.code === "PGRST204" || /could not find the function|does not exist|schema cache/i.test(e.message ?? ""));
const pref = (k, d) => { try { return localStorage.getItem("qp_" + k) ?? d; } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem("qp_" + k, v); } catch { /* private mode */ } };
const hashFor = (v, id, full, tab) => `${v}${id ? "/" + id : ""}${id && full ? "/full" : ""}${id && tab ? "/" + tab : ""}`;
const SV = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const LOCKED = SV('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'), OPEN = SV('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>');
const lock = `<span class="lock" title="Private" role="img" aria-label="Private">${LOCKED}</span>`;
// a two-state lock button: open lock = not private (the default), closed lock = private; CSS shows the right one from aria-checked
const lockToggle = (on, attr, label) => `<button class="lk" role="switch" aria-checked="${!!on}" aria-label="${label}" ${attr}><span class="lk-o">${OPEN}</span><span class="lk-c">${LOCKED}</span></button>`;
const STATUS = { inbox: "Inbox", next: "Next", doing: "Doing", review: "Review", blocked: "Blocked", waiting: "Waiting", someday: "Someday", done: "Done" };
const NICE = { owner_task_added: "added a task", owner_task_edited: "edited a task", note: "left a note", claimed: "claimed", done: "finished", released: "released", created: "created", proposal: "proposed" };
const nice = (k) => NICE[k] ?? String(k ?? "").replace(/^owner_/, "").replace(/_/g, " ");
// The owner's own calendar day (not UTC), as YYYY-MM-DD; n days from today.
export const ymd = (n = 0) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
// "Today", "Tomorrow", a weekday within the week, otherwise "Dec 28". Overdue gets words and color.
export function fmtDue(d) {
  if (!d) return "";
  const t0 = new Date(); t0.setHours(0, 0, 0, 0); const dt = new Date(d + "T00:00:00"), n = Math.round((dt - t0) / 864e5);
  const lab = n === 0 ? "Today" : n === 1 ? "Tomorrow" : n > 1 && n < 7 ? dt.toLocaleDateString("en-US", { weekday: "short" }) : dt.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(dt.getFullYear() !== t0.getFullYear() ? { year: "numeric" } : {}) });
  return n < 0 ? `<span class="od">Overdue · ${esc(lab)}</span>` : esc(lab);
}
// ---------- repeating tasks ----------
const personal0 = (t) => t.level === "personal";
const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], UNITS = ["day", "week", "month", "year"];
// A rule in words: "Daily", "Weekdays", "Every 2 weeks". Falls back to the old short label.
export function repLabel(t) {
  const r = t?.repeat_rule;
  if (!r) return t?.repeat ? ({ daily: "Daily", weekdays: "Weekdays", weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" }[t.repeat] ?? "Repeats") : "";
  const n = r.interval ?? 1, w = (r.weekdays ?? []).slice().sort().join("");
  if (r.unit === "week" && n === 1 && w === "12345") return "Weekdays";
  if (n === 1) return { day: "Daily", week: "Weekly", month: "Monthly", year: "Yearly" }[r.unit] ?? "Repeats";
  return `Every ${n} ${r.unit}s`;
}
const dlong = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
// A short message at the bottom with an Undo button. It is announced to screen readers and waits 10 seconds.
let toastT;
export function toast(msg, undo) {
  document.getElementById("toast")?.remove(); clearTimeout(toastT);
  const el = document.createElement("div"); el.id = "toast"; el.className = "toast"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
  el.innerHTML = `<span>${msg}</span>${undo ? '<button data-undo>Undo</button>' : ""}`; document.body.appendChild(el);
  el.querySelector("[data-undo]")?.addEventListener("click", async () => { clearTimeout(toastT); el.remove(); await undo(); });
  toastT = setTimeout(() => el.remove(), 10000);
}
// Finish a task. A repeating one stays open with its next date, says so, and offers Undo while nothing else has changed.
async function finishTask(id, answer, after) {
  const args = { p_id: id, ...(answer ? { p_answer: answer } : {}), p_today: ymd(0) };
  let r = await sb.rpc("owner_complete_task", args);
  if (r.error && missing(r.error)) { delete args.p_today; r = await sb.rpc("owner_complete_task", args); }
  if (r.error && answer && missing(r.error)) { delete args.p_answer; r = await sb.rpc("owner_complete_task", args); }
  if (r.error) { err(r.error); return false; }
  const o = r.data;
  if (o && typeof o === "object" && o.next_due) repeatToast(id, "Done", o, after);
  return true;
}
function repeatToast(id, verb, o, after) {
  const when = o.next_due === ymd(0) ? "<b>today</b>" : o.next_due === ymd(1) ? "<b>tomorrow</b>" : `<b>${esc(dlong(o.next_due))}</b>`;
  toast(`${verb}. Next due ${when}.${o.skipped ? ` Skipped ${o.skipped} missed ${o.skipped === 1 ? "day" : "days"}.` : ""}`, async () => {
    const u = await sb.rpc("owner_undo_complete", { p_id: id, p_version: o.version ?? null });
    if (u.error) toast(/changed_since_finish/.test(u.error.message ?? "") ? "This task has changed since, so it can't be undone." : "Could not undo.");
    else { toast("Undone."); after?.(); }
  });
  after?.();
}
const err = (e) => alert(e?.message === "status_path_refused" ? "That task has already moved on." : e?.message === "connection_has_project_bots" ? "A connection that has project bots cannot be an observer. Set the role on a project bot instead." : (e?.message ?? String(e)));

// A layer is a sheet over the current screen (bottom sheet on a phone, side panel on a wide screen).
let L = 0;
function layer(opts = {}) {
  const id = ++L;
  document.body.insertAdjacentHTML("beforeend", `<div class="dim" data-l="${id}"></div><div class="sheet tall ${opts.cls ?? ""}" data-l="${id}" ${opts.route ? "data-route" : ""} role="dialog" aria-modal="true"><div class="grab"></div><div class="in"></div></div>`);
  return document.querySelector(`.sheet[data-l="${id}"] .in`);
}
const seg = (name, opts, cur) => `<span class="seg" role="group">${opts.map(([v, l]) => `<button data-${name}="${v}" aria-pressed="${v === cur}">${l}</button>`).join("")}</span>`;
export const subSwitch = (view, cur) => `<div class="subsw">${seg("sub", [["browse", "Browse"], ["manage", "Connections and settings"]], cur)}</div>`;

// ---------- projects ----------
let psearch = "";
export async function drawProjects(main, route) {
  const r = await sb.rpc("owner_projects_list", { p_limit: 300 });
  if (r.error) return missing(r.error) ? false : (main.innerHTML = `<p class="mut"><b>Could not load projects.</b> ${esc(String(r.error.message ?? "").slice(0, 140))}. Reload the page; if it keeps happening, sign out and sign in again. (Signed in with the wrong login? Use the owner login.)</p>`, true);
  const all = r.data ?? [], mode = pref("pv", all.length > 8 ? "list" : "cards"), pq = (psearch ?? "").trim().toLowerCase(), list = pq ? all.filter((p) => p.name.toLowerCase().includes(pq)) : all;
  const chips = (p) => [p.open_tasks ? `<span class="chip">${p.open_tasks} open</span>` : "", p.in_review ? `<span class="chip a">${p.in_review} in review</span>` : "",
    p.blocked ? `<span class="chip r">${p.blocked} blocked</span>` : "", p.done_this_week ? `<span class="chip">${p.done_this_week} done this week</span>` : ""].join("");
  const bots = (p) => p.bots.length ? p.bots.map((b) => esc(b.display_name || b.name)).join(", ") : "Just you";
  const item = (p) => mode === "cards"
    ? `<button class="pcard" data-open="${p.id}"><span class="t1"><b>${esc(p.name)}</b>${p.private ? lock : ""}<span class="pill">${esc(p.state)}</span></span><span class="s">${esc(p.area ?? "")}${p.area ? " · " : ""}${bots(p)}</span><span class="chips">${chips(p) || '<span class="s">Nothing open</span>'}</span></button>`
    : `<button class="prow" data-open="${p.id}"><b>${esc(p.name)}</b>${p.private ? lock : ""}<span class="s">${p.open_tasks} open</span>${p.blocked ? `<span class="chip r">${p.blocked} blocked</span>` : ""}<span class="go2">›</span></button>`;
  const full = route?.id && route.full;
  main.innerHTML = full ? "" : `<div class="bar2">${seg("pv", [["cards", "Cards"], ["list", "List"]], mode)}<span class="sp"></span><button class="yes" data-connect>+ Connect</button></div>
    ${all.length > 8 ? `<p><input id="psearch" type="search" placeholder="Find a project" aria-label="Find a project" value="${esc(psearch ?? "")}" autocomplete="off" style="width:100%"></p>` : ""}
    <div class="${mode === "cards" ? "pgrid" : "plist"}">${list.map(item).join("") || '<p class="mut">No projects yet. Use + Connect, or add one on the Tasks screen.</p>'}</div>`;
  const ps = main.querySelector("#psearch");
  if (ps) ps.oninput = () => { psearch = ps.value; const q = psearch.trim().toLowerCase(), rows = q ? all.filter((p) => p.name.toLowerCase().includes(q)) : all; main.querySelector(".pgrid, .plist").innerHTML = rows.map(item).join("") || '<p class="mut">No project matches.</p>'; };
  if (route?.id) {
    if (full) { main.innerHTML = `<div class="page" id="pp"></div>`; openProject(document.getElementById("pp"), route.id, route.tab, "page"); }
    else openProject(layer({ route: true }), route.id, route.tab, "sheet");
  }
  return true;
}

async function openProject(el, id, tab0, mode) {
  el.innerHTML = '<p class="mut">Loading…</p>';
  const ov = await sb.rpc("owner_project_overview", { p_id: id });
  if (ov.error) { el.innerHTML = `<p class="mut"><b>Could not open this project.</b> ${esc(ov.error.message === "project_not_found" ? "It no longer exists." : ov.error.message)}</p>`; return; }
  const o = ov.data, p = o.project;
  const TABS = [["overview", "Overview"], ["breakdown", "Breakdown"], ["board", "Board"], ["activity", "Activity"], ["bots", "Bots"], ["knowledge", "Knowledge"], ["settings", "⚙"]];
  let tab = TABS.some(([k]) => k === tab0) ? tab0 : "overview";
  el.innerHTML = `<div class="phead">${mode === "page" ? '<button class="x" data-back aria-label="Back to projects">‹</button>' : ""}<h3>${esc(p.name)}${p.private ? lock : ""}</h3><span class="pill">${esc(p.state)}</span><span class="sp"></span>
    ${mode === "sheet" ? '<button class="x" data-expand aria-label="Open as full page" title="Open as full page">⤢</button><button class="x" data-close aria-label="Close">×</button>' : ""}</div>
    <div class="ptabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="false">${l}</button>`).join("")}</div><div class="pbody"></div>`;
  const body = el.querySelector(".pbody");
  async function paint() {
    el.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
    history.replaceState(null, "", "#" + hashFor("projects", id, mode === "page", tab));
    body.innerHTML = '<p class="mut">Loading…</p>';
    await TAB[tab](body);
  }
  const taskRows = async (status) => { const r = await sb.rpc("owner_project_tasks", { p_id: id, p_status: status, p_limit: 500 }); if (r.error) { body.innerHTML = `<p class="mut">${esc(r.error.message)}</p>`; return null; } return r.data.tasks; };
  const TAB = {
    overview: async (b) => {
      const cnt = o.counts ?? {}, n = (k) => cnt[k] ?? 0;
      b.innerHTML = `${o.active_sprint ? `<div class="t"><span class="mut">SPRINT GOAL</span><div>${esc(o.active_sprint.goal)}</div></div>` : ""}
        <div class="stats">${["inbox", "next", "doing", "review", "blocked", "done"].map((k) => `<button class="stat ${k === "blocked" && n(k) ? "r" : k === "review" && n(k) ? "a" : ""}" data-tab="board"><b>${n(k)}</b>${STATUS[k]}</button>`).join("")}</div>
        <h2>Working on it</h2>${o.bots.length ? o.bots.map((x) => `<button class="rowb" data-bot="${x.id}"><b>${esc(x.display_name || x.name)}</b><span class="s">${esc(x.platform ?? "")} · ${esc(x.role)}${x.paused ? " · paused" : ""} · seen ${ago(x.last_seen)}</span></button>`).join("") : '<p class="mut">Just you. No bot works on this project.</p>'}
        ${o.sections.length ? `<h2>Sections</h2>${o.sections.map((s) => `<button class="rowb" data-tab="breakdown"><b>${esc(s.name)}</b><span class="s">${s.open} open</span></button>`).join("")}` : ""}
        <h2>Knowledge</h2><button class="rowb" data-tab="knowledge"><b>${o.knowledge.entries} records, ${o.knowledge.notes} notes</b><span class="s">Last activity ${ago(o.last_event_at)}</span></button>
        ${o.brief ? `<p class="mut">Project brief v${o.brief.version}, last changed by ${who(o.brief.changed_by)} ${ago(o.brief.at)}.</p>` : ""}`;
    },
    breakdown: async (b) => {
      const ts = await taskRows("open"); if (!ts) return;
      const by = new Map(ts.map((t) => [t.id, { ...t, kids: [] }])), tops = [];
      for (const t of by.values()) (t.parent_id && by.get(t.parent_id) ? by.get(t.parent_id).kids : tops).push(t);
      const row = (t, lvl) => `<div class="brow" style="padding-left:${lvl * 22}px"><span class="st s-${esc(t.status)}">${esc(STATUS[t.status] ?? t.status)}</span><button class="rt" data-task="${t.id}"><b>${esc(t.title)}</b><small>${t.assigned_to || t.claimed_by ? who(t.claimed_by || t.assigned_to) : ""}${t.due ? ` · ${fmtDue(t.due)}` : ""}</small></button>${t.hidden ? lock : ""}</div>${t.kids.map((k) => row(k, lvl + 1)).join("")}`;
      const grp = (name, items) => `<details class="sec2" open><summary><b>${esc(name)}</b> <span class="n">${items.length}</span></summary>${items.map((t) => row(t, 0)).join("") || '<p class="mut">Empty.</p>'}</details>`;
      b.innerHTML = o.sections.map((s) => grp(s.name, tops.filter((t) => t.section_id === s.id))).join("") + grp(o.sections.length ? "No section" : "All open tasks", tops.filter((t) => !t.section_id)) || '<p class="mut">No open tasks.</p>';
    },
    board: async (b) => {
      const ts = await taskRows("all"); if (!ts) return;
      const COL = [["inbox", "Inbox"], ["next", "Next"], ["doing", "Doing"], ["review", "Review"], ["blocked", "Blocked"], ["later", "Later"], ["done", "Done"]];
      const colOf = (t) => ["waiting", "someday"].includes(t.status) ? "later" : t.status;
      const wk = Date.now() - 14 * 864e5;
      b.innerHTML = `<div class="kb">${COL.map(([k, l]) => { const items = ts.filter((t) => colOf(t) === k && !(k === "done" && (!t.completed_at || new Date(t.completed_at) < wk)));
        if (!items.length && !["next", "doing", "review"].includes(k)) return "";
        return `<div class="kcol"><h4>${l} <span class="n">${items.length}</span></h4>${items.map((t) => `<button class="kcard" data-task="${t.id}"><b>${esc(t.title)}</b>${t.hidden ? lock : ""}<small>${t.claimed_by ? who(t.claimed_by) : ""}${t.due ? ` · ${fmtDue(t.due)}` : ""}</small></button>`).join("") || '<p class="s">Nothing</p>'}</div>`; }).join("")}</div>`;
    },
    activity: async (b) => feed(b, (before) => sb.rpc("owner_project_activity", { p_id: id, p_before: before, p_limit: 30 })),
    bots: async (b) => { b.innerHTML = (o.bots.map((x) => `<button class="rowb" data-bot="${x.id}"><b>${esc(x.display_name || x.name)}</b><span class="s">${esc(x.platform ?? "")} · ${esc(x.role)}${x.paused ? " · paused" : ""} · seen ${ago(x.last_seen)}</span></button>`).join("")) || '<p class="mut">No bot works on this project. Add it to a bot\'s lane in that bot\'s settings.</p>'; },
    knowledge: async (b) => {
      const r = await sb.rpc("owner_project_knowledge", { p_id: id, p_limit: 30 });
      if (r.error) return void (b.innerHTML = `<p class="mut">${esc(r.error.message)}</p>`);
      b.innerHTML = knowledge(r.data);
    },
    settings: async (b) => {
      b.innerHTML = `<div class="sw2"><span>Private (hidden from every bot)</span>${lockToggle(p.private, 'data-set="private"', "Private: hidden from every bot")}</div>
        <label class="fld">State <select data-set="state">${["open", "focus", "parked", "closed"].map((s) => `<option ${s === p.state ? "selected" : ""}>${s}</option>`).join("")}</select></label>
        <h2>Sections</h2>${o.sections.map((s) => `<div class="sw2"><span>${esc(s.name)} <span class="s">${s.open} open</span></span><button data-delsec="${s.id}">Delete</button></div>`).join("") || '<p class="mut">No sections yet. Sections group the breakdown.</p>'}
        <div class="bar2"><input id="newsec" maxlength="60" placeholder="New section name"><button data-addsec>Add</button></div>
        <p class="mut" style="margin-top:1rem">Weekly caps, lanes and connecting a project are under <button class="link" data-sub-go="manage">Connections and settings</button>.</p>`;
    },
  };
  el.onclick = async (e) => {
    const t = e.target, q = (s) => t.closest(s);
    if (q("[data-tab]")) { tab = q("[data-tab]").dataset.tab; return void paint(); }
    if (q("[data-expand]")) return void C.go(hashFor("projects", id, true, tab));
    if (q("[data-back]")) return void C.go("projects");
    if (q("[data-task]")) return void taskDetail(q("[data-task]").dataset.task, () => paint());
    if (q("[data-bot]")) return void C.go("bots/" + q("[data-bot]").dataset.bot);
    if (q("[data-more]")) return;   // handled by the feed
    const set = q("[data-set]");
    if (set) {
      const k = set.dataset.set; let r;
      if (k === "private") r = await sb.rpc("owner_set_project_private", { p_id: id, p_private: set.getAttribute("aria-checked") !== "true" });
      else if (k === "state" && t.tagName === "SELECT") return;
      if (r?.error) return err(r.error);
      return void C.draw();
    }
    if (q("[data-addsec]")) { const v = el.querySelector("#newsec").value.trim(); if (!v) return; const r = await sb.rpc("owner_add_section", { p_project: id, p_name: v }); if (r.error) return err(r.error); return void C.draw(); }
    if (q("[data-delsec]")) { if (!confirm("Delete this section? Its tasks stay in the project.")) return; const r = await sb.rpc("owner_delete_section", { p_id: q("[data-delsec]").dataset.delsec }); if (r.error) return err(r.error); return void C.draw(); }
    if (q("[data-sub-go]")) return void C.manage("projects");
  };
  el.onchange = async (e) => { if (e.target.dataset.set === "state") { const r = await sb.rpc("owner_set_project_state", { p_id: id, p_state: e.target.value, p_cap: null }); if (r.error) err(r.error); else C.draw(); } };
  paint();
}

// Shared by project activity and bot logs: a paged list of events.
async function feed(b, fetch) {
  let before = null; b.innerHTML = '<div class="feed"></div><div class="mut" data-state></div>';
  const box = b.querySelector(".feed"), st = b.querySelector("[data-state]");
  const load = async () => {
    const r = await fetch(before); if (r.error) { st.textContent = r.error.message; return; }
    box.insertAdjacentHTML("beforeend", (r.data.events ?? []).map((v) => `<div class="ev"><b>${who(v.actor)}</b> ${esc(nice(v.kind))}${v.task_title ? ` <i>${esc(v.task_title)}</i>` : ""}<small>${ago(v.at)}${v.payload?.text ? " · " + esc(String(v.payload.text).slice(0, 200)) : ""}</small></div>`).join(""));
    before = r.data.next_before ?? null;
    st.innerHTML = before ? '<button data-more>Load more</button>' : (box.children.length ? "" : "Nothing yet.");
    const m = st.querySelector("[data-more]"); if (m) m.onclick = load;
  };
  await load();
}
function knowledge(d) {
  const en = d.entries ?? [], notes = d.notes ?? [];
  return `<h2>Records (${en.length}${d.next ? "+" : ""})</h2>${en.map((x) => `<div class="ev"><b>${esc(x.title)}</b> <span class="pill">${esc(x.kind)}</span><small>${who(x.bot)} · ${esc(x.trust ?? "")} · ${ago(x.created_at)}</small></div>`).join("") || '<p class="mut">None.</p>'}
    <h2>Notes (${notes.length})</h2>${notes.map((x) => `<div class="ev"><b>${esc(x.key)}</b> <span class="pill">v${x.version}</span><small>${who(x.updated_by)} · ${ago(x.updated_at)}</small></div>`).join("") || '<p class="mut">None.</p>'}`;
}

// ---------- bots ----------
export async function drawBots(main, route) {
  const probe = await sb.rpc("owner_bot_profile", { p_id: "00000000-0000-0000-0000-000000000000" });
  if (probe.error && missing(probe.error)) return false;
  const [br, held] = await Promise.all([sb.from("bots").select("id,name,display_name,parent_bot,platform,role,paused,last_seen,lane_projects").order("name"), sb.from("tasks").select("claimed_by").eq("status", "doing")]);
  if (br.error) return (main.innerHTML = `<p class="mut"><b>Could not load bots.</b> ${esc(String(br.error.message ?? "").slice(0, 140))}. Reload the page; if it keeps happening, sign out and sign in again. (Signed in with the wrong login? Use the owner login.)</p>`, true);
  const n = {}; (held.data ?? []).forEach((t) => (n[t.claimed_by] = (n[t.claimed_by] ?? 0) + 1));
  const range = pref("urange", "24h"), sort = pref("usort", "busiest");
  let U = {}; const ur = await sb.rpc("owner_bots_usage", { p_range: range });
  const hasUsage = !ur.error && Array.isArray(ur.data);
  if (hasUsage) U = Object.fromEntries(ur.data.map((u) => [u.id, { requests: u.totals?.calls ?? 0, bytes_out: u.totals?.bytes_out, tasks_done: u.totals?.finished, warning: u.state ? { text: u.state.text, level: u.state.level } : null }]));
  let bots = br.data ?? [];
  if (hasUsage) {
    const req = (x) => U[x.id]?.requests ?? 0, nm = (x) => String(x.display_name || x.name);
    bots = bots.slice().sort((a, b) => (sort === "warn" ? (U[b.id]?.warning ? 1 : 0) - (U[a.id]?.warning ? 1 : 0) : 0) || req(b) - req(a) || (a.parent_bot ? 1 : 0) - (b.parent_bot ? 1 : 0) || nm(a).localeCompare(nm(b), undefined, { numeric: true }));
  }
  const top = Math.max(1, ...bots.map((b) => U[b.id]?.requests ?? 0));
  const mb = (x) => x == null ? "" : x >= 1048576 ? (x / 1048576).toFixed(1) + " MB" : Math.max(0, Math.round(x / 1024)) + " KB";
  const live = (b) => b.paused ? "red" : b.last_seen && Date.now() - new Date(b.last_seen) < 3600e3 ? "green" : "grey";
  const item = (b) => { const u = U[b.id];
    return `<button class="pcard" data-open="${b.id}"><span class="t1"><span class="dot ${live(b)}"></span><b>${esc(b.display_name || b.name)}</b><span class="pill">${esc(b.role)}</span>${b.paused ? '<span class="chip r">paused</span>' : ""}</span>
      <span class="s">${esc(b.platform ?? "")} · seen ${ago(b.last_seen)} · holding ${n[b.name] ?? 0} · ${b.lane_projects.length} project${b.lane_projects.length === 1 ? "" : "s"}</span>
      ${u ? `<span class="ubar"><i style="width:${Math.round((u.requests ?? 0) / top * 100)}%" class="${u.warning ? "w" : ""}"></i></span><span class="s"><b>${(u.requests ?? 0).toLocaleString()}</b> requests${u.bytes_out != null ? " · " + mb(u.bytes_out) + " written" : ""}${u.tasks_done != null ? " · " + u.tasks_done + " tasks done" : ""}</span>${u.warning ? `<span class="warn2">⚠ ${esc(u.warning.text ?? u.warning)}</span>` : ""}` : ""}</button>`; };
  const full = route?.id && route.full;
  main.innerHTML = full ? "" : `<div class="bar2">${hasUsage ? seg("urange", [["24h", "24 hours"], ["7d", "7 days"], ["30d", "30 days"]], range) + `<select class="cs" data-usort-sel aria-label="Sort"><option value="busiest" ${sort === "busiest" ? "selected" : ""}>Busiest first</option><option value="warn" ${sort === "warn" ? "selected" : ""}>Warnings first</option></select>` : ""}<span class="sp"></span><button class="yes" data-connect>+ Connect</button></div>
    <div class="pgrid">${bots.map(item).join("") || '<p class="mut">No bots yet. Use + Connect: a bot appears here the first time it connects.</p>'}</div>`;
  if (route?.id) {
    if (full) { main.innerHTML = `<div class="page" id="pp"></div>`; openBot(document.getElementById("pp"), route.id, route.tab, "page", hasUsage); }
    else openBot(layer({ route: true }), route.id, route.tab, "sheet", hasUsage);
  }
  return true;
}

async function openBot(el, id, tab0, mode, hasUsage) {
  el.innerHTML = '<p class="mut">Loading…</p>';
  const pr = await sb.rpc("owner_bot_profile", { p_id: id });
  if (pr.error) { el.innerHTML = `<p class="mut"><b>Could not open this bot.</b> ${esc(pr.error.message)}</p>`; return; }
  const d = pr.data, b = d.bot;
  const TABS = [["overview", "Overview"], ["logs", "Logs"], ["knowledge", "Knowledge"], ["connections", "Connections"], ["tasks", "Tasks"], ...(hasUsage ? [["usage", "Usage"]] : []), ["settings", "⚙"]];
  let tab = TABS.some(([k]) => k === tab0) ? tab0 : "overview";
  el.innerHTML = `<div class="phead">${mode === "page" ? '<button class="x" data-back aria-label="Back to bots">‹</button>' : ""}<h3>${esc(b.display_name || b.name)}</h3><span class="pill">${esc(b.role)}</span>${b.paused ? '<span class="chip r">paused</span>' : ""}<span class="sp"></span>
    ${mode === "sheet" ? '<button class="x" data-expand aria-label="Open as full page" title="Open as full page">⤢</button><button class="x" data-close aria-label="Close">×</button>' : ""}</div>
    <div class="ptabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="false">${l}</button>`).join("")}</div><div class="pbody"></div>`;
  const body = el.querySelector(".pbody");
  async function paint() {
    el.querySelectorAll("[data-tab]").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.tab === tab)));
    history.replaceState(null, "", "#" + hashFor("bots", id, mode === "page", tab));
    body.innerHTML = '<p class="mut">Loading…</p>'; await TAB[tab](body);
  }
  const prow = (p) => `<button class="rowb" data-proj="${p.id}"><b>${esc(p.name)}</b>${p.private ? lock : ""}</button>`;
  const TAB = {
    overview: async (x) => {
      const c = d.counts;
      x.innerHTML = `<p class="mut">${esc(b.platform ?? "")}${b.model ? " · " + esc(b.model) : ""} · last seen ${ago(b.last_seen)} · last action ${ago(d.last_event_at)}</p>
        <div class="stats"><div class="stat"><b>${c.holding}</b>holding</div><div class="stat"><b>${c.assigned}</b>assigned</div><div class="stat"><b>${c.entries}</b>records</div><div class="stat"><b>${c.events_7d}</b>actions in 7 days</div></div>
        <h2>Works on</h2>${d.projects.map(prow).join("") || '<p class="mut">No project yet.</p>'}
        ${d.sub_bots.length ? `<h2>Project bots under this connection</h2>${d.sub_bots.map((s) => `<button class="rowb" data-bot="${s.id}"><b>${esc(s.display_name || s.name)}</b><span class="s">${esc(s.role)}${s.paused ? " · paused" : ""}</span></button>`).join("")}` : ""}`;
    },
    logs: async (x) => feed(x, (before) => sb.rpc("owner_bot_activity", { p_id: id, p_before: before, p_limit: 30 })),
    knowledge: async (x) => { const r = await sb.rpc("owner_bot_knowledge", { p_id: id, p_limit: 30 }); x.innerHTML = r.error ? `<p class="mut">${esc(r.error.message)}</p>` : knowledge(r.data); },
    connections: async (x) => {
      x.innerHTML = `<div class="t"><b>Platform</b><div>${esc(b.platform ?? "unknown")}${b.platform_source ? ` <span class="mut">(${esc(b.platform_source)})</span>` : ""}</div>${d.connection ? `<div class="mut">Connected through <button class="link" data-bot="${d.connection.id}">${esc(d.connection.display_name || d.connection.name)}</button></div>` : '<div class="mut">Signs in directly.</div>'}
        <div class="mut">Added ${ago(b.created_at)}. Last capability report ${d.last_capability_report ? ago(d.last_capability_report) : "never"}.</div></div>
        <h2>Projects it can work on</h2>${d.projects.map(prow).join("") || '<p class="mut">None.</p>'}
        <h2>Ask a bot what it can do</h2><p class="mut">Not the project setup text. Copy the question into this bot's own chat and file its answer here.</p><div id="capbox"></div>`;
      C.drawCapabilities(x.querySelector("#capbox"));
    },
    tasks: async (x) => {
      const r = await sb.rpc("owner_bot_tasks", { p_id: id, p_limit: 50 }); if (r.error) return void (x.innerHTML = `<p class="mut">${esc(r.error.message)}</p>`);
      const ts = r.data.tasks ?? r.data ?? [];
      x.innerHTML = ts.map((t) => `<div class="brow"><span class="st s-${esc(t.status)}">${esc(STATUS[t.status] ?? t.status)}</span><button class="rt" data-task="${t.id}"><b>${esc(t.title)}</b><small>${fmtDue(t.due)}</small></button></div>`).join("") || '<p class="mut">Nothing held or assigned.</p>';
    },
    usage: async (x) => {
      const [r, all] = await Promise.all([sb.rpc("owner_bot_usage", { p_id: id, p_hours: 24 }), sb.rpc("owner_bots_usage", { p_range: "24h" })]);
      if (r.error) return void (x.innerHTML = '<p class="mut">Usage numbers are not available on this database yet.</p>');
      const u = r.data, ser = u.series ?? [], sum = (k) => ser.reduce((a, h) => a + (h[k] ?? 0), 0), st = (all.data ?? []).find((q) => q.id === id)?.state;
      const mb = (v) => v >= 1048576 ? (v / 1048576).toFixed(1) + " MB" : Math.round(v / 1024) + " KB";
      const base = u.normal_per_hour ?? 0, mx = Math.max(1, base, ...ser.map((h) => h.calls ?? 0)), W = 300, H = 90, rep0 = (u.top_repeats ?? [])[0];
      const pts = ser.map((h, i) => `${(i * W / Math.max(1, ser.length - 1)).toFixed(0)},${(H - (h.calls ?? 0) / mx * H).toFixed(0)}`).join(" ");
      x.innerHTML = `${st ? `<div class="t warnbox"><b>⚠ ${esc(st.text)}</b>${rep0 ? `<div class="mut">Most repeated: “${esc(rep0.action)}” ${rep0.times} times.</div>` : ""}${st.blocked_until ? `<div class="mut">Blocked until ${esc(new Date(st.blocked_until).toLocaleString())}.</div>` : ""}
          <div class="acts">${st.level === "block" ? `<button data-lift="${esc(st.episode)}">Lift the block</button>` : `<button data-answer="${esc(st.episode)}:leave">Leave it running</button>`}<button data-answer="${esc(st.episode)}:pause">${b.paused ? "Paused" : "Pause bot"}</button></div></div>` : '<div class="t"><span class="mut">Normal. Nothing to do.</span></div>'}
        <h2>Requests per hour, last 24 h</h2><div class="t"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Requests per hour against this bot's normal level"><line x1="0" x2="${W}" y1="${H - base / mx * H}" y2="${H - base / mx * H}" stroke="currentColor" stroke-dasharray="4 3" opacity=".5"/><polyline fill="none" stroke="${st ? "var(--alert)" : "var(--go)"}" stroke-width="2.5" points="${pts}"/></svg><div class="mut">Dashed line: this bot's normal level (${Math.round(base)} an hour).</div></div>
        <div class="stats"><div class="stat"><b>${sum("reads")}</b>reads</div><div class="stat"><b>${sum("changes")}</b>changes</div><div class="stat ${sum("refused") > 10 ? "r" : ""}"><b>${sum("refused")}</b>refused</div><div class="stat"><b>${sum("added")}</b>items added</div><div class="stat"><b>${mb(sum("bytes_in"))}</b>data to bot</div><div class="stat"><b>${mb(sum("bytes_out"))}</b>data it wrote</div></div>
        <p class="mut">Data amounts are the size of requests and answers inside Quorumplane, not tokens or cost.</p>`;
      x.onclick = async (ev) => { const a = ev.target.closest("[data-answer]"), l = ev.target.closest("[data-lift]");
        if (a) { const [ep, ans] = a.dataset.answer.split(":"); const q = await sb.rpc("owner_usage_answer", { p_episode: ep, p_answer: ans }); if (q.error) err(q.error); else C.draw(); }
        if (l) { const q = await sb.rpc("owner_lift_block", { p_episode: l.dataset.lift }); if (q.error) err(q.error); else C.draw(); } };
    },
    settings: async (x) => {
      const pj = await sb.from("projects").select("id,name").order("name");
      x.innerHTML = `<div class="sw2"><span>Paused</span><button class="switch" role="switch" aria-checked="${!!b.paused}" data-pause="${b.paused ? "0" : "1"}"><span class="track"></span></button></div>
        ${b.role === "chief_of_staff" ? '<p class="mut">This bot is the chief of staff.</p>' : `<label class="fld">Role <select data-role>${(b.parent_bot ? ["worker", "reviewer", "scout", "observer"] : ["worker", "reviewer", "scout"]).map((r) => `<option ${r === b.role ? "selected" : ""}>${r}</option>`).join("")}</select></label>${b.role === "observer" ? '<p class="mut">Observer: can read everything except private items and recovery, changes nothing. Use it for a bot that only watches and reports.</p>' : ""}`}
        ${b.role !== "chief_of_staff" && !b.parent_bot ? '<p><button data-chief>Make chief of staff</button></p>' : ""}<p class="mut warnkeep" data-chiefmsg></p>
        <label class="fld">Name you will recognise <input data-rename value="${esc(b.display_name ?? "")}" maxlength="40" placeholder="${esc(b.name)}"></label>
        ${b.daily_create_cap !== undefined ? `<h2>Limits</h2><label class="fld">New tasks per day (0 to 200)<input type="number" min="0" max="200" data-cap="daily_create_cap" value="${Number(b.daily_create_cap)}"></label>
          <label class="fld">Tasks at once (1 to 20)<input type="number" min="1" max="20" data-cap="doing_cap" value="${Number(b.doing_cap)}"></label>` : ""}
        <h2>Projects it works on</h2>${(pj.data ?? []).map((p) => `<label class="chk"><input type="checkbox" data-lane value="${p.id}" ${d.projects.some((q) => q.id === p.id) ? "checked" : ""}> ${esc(p.name)}</label>`).join("")}`;
    },
  };
  const save = async (changes) => { const r = await sb.rpc("owner_update_bot", { p_target: id, p_changes: changes }); if (r.error) err(r.error); else C.draw(); };
  el.onclick = (e) => {
    const t = e.target, q = (s) => t.closest(s);
    if (q("[data-tab]")) { tab = q("[data-tab]").dataset.tab; return void paint(); }
    if (q("[data-expand]")) return void C.go(hashFor("bots", id, true, tab));
    if (q("[data-back]")) return void C.go("bots");
    if (q("[data-task]")) return void taskDetail(q("[data-task]").dataset.task, () => paint());
    if (q("[data-proj]")) return void C.go("projects/" + q("[data-proj]").dataset.proj);
    if (q("[data-bot]")) return void C.go("bots/" + q("[data-bot]").dataset.bot);
    if (q("[data-chief]")) return void (async () => {
      const cur = ((await sb.from("bots").select("name,display_name").eq("role", "chief_of_staff").eq("paused", false)).data ?? [])[0], nm = b.display_name || b.name, old = cur ? cur.display_name || cur.name : null;
      if (!confirm(`Make ${nm} the chief of staff?${old ? ` ${old} will become a worker and lose chief access on its next call.` : ""}`)) return;
      const r = await sb.rpc("owner_make_chief", { p_target: id });
      if (r.error) return void (missing(r.error) ? alert("This needs the next app update on the database.") : alert(r.error.message === "bot_not_found" ? "That bot was not found." : r.error.message));
      el.querySelector("[data-chiefmsg]").innerHTML = `${esc(nm)} is now the chief of staff. Phone alerts still go to ${esc(old ?? "the old chief")} until you change the alert address: save CHIEF_WEBHOOK_URL and CHIEF_WEBHOOK_KEY as secrets of the GitHub environment, then run "Connect the chief of staff ping". Steps: <a href="https://github.com/rseitzberg/quorumplane/blob/main/docs/OAUTH.md" rel="noopener noreferrer" target="_blank">docs/OAUTH.md</a>, "Setup, per project". Until then the Today banner still tells you if the chief goes silent.`;
    })();
    if (q("[data-pause]")) return void save({ paused: q("[data-pause]").dataset.pause === "1" });
  };
  el.onchange = async (e) => { const t = e.target;
    if (t.dataset.role !== undefined) save({ role: t.value });
    if (t.dataset.rename !== undefined && t.value.trim()) save({ display_name: t.value.trim() });
    if (t.dataset.cap !== undefined) { const r = await sb.rpc("owner_update_bot", { p_target: id, p_changes: { [t.dataset.cap]: Number(t.value) } }); if (r.error) { alert(r.error.message === "limit_out_of_range" ? "That number is out of range." : r.error.message); C.draw(); } }
    if (t.dataset.lane !== undefined) save({ lane_projects: [...el.querySelectorAll("[data-lane]:checked")].map((i) => i.value) }); };
  paint();
}

// ---------- one task, as a sheet (used by the project page, bot page and Tasks) ----------
export async function taskDetail(id, after) {
  const el = layer({ cls: "short" });
  el.innerHTML = '<p class="mut">Loading…</p>';
  const [tr, pj, kids] = await Promise.all([sb.from("tasks").select("*").eq("id", id), sb.from("projects").select("id,name,private").order("name"), sb.from("tasks").select("id,title,status,parent_id,sort_order").eq("parent_id", id).order("sort_order")]);
  const t = (tr.data ?? [])[0];
  if (!t) { el.innerHTML = `<p class="mut">Could not open this task. ${esc(tr.error?.message ?? "")}</p>`; return; }
  const projs = pj.data ?? [];
  const nrows = DEMO || t.status !== "review" ? [] : ((await sb.from("events").select("actor,payload,at").eq("kind", "note").eq("task_id", id).order("id", { ascending: false }).limit(3)).data ?? []);
  let bots = []; if (t.project_id) { const b = await sb.from("bots").select("id,name,display_name,lane_projects,paused"); bots = (b.data ?? []).filter((x) => (x.lane_projects ?? []).includes(t.project_id)); }
  const personal = t.level === "personal", sub = kids.data ?? [], PRI = ["none", "low", "medium", "high"];
  const repeatOn = personal0(t) && "repeat_rule" in t;   // personal tasks only, and only on a database that has repeating rules
  let repRule = t.repeat_rule ?? null, repMode = t.repeat_mode ?? "schedule", due = t.due;
  const kindOf = (r) => { if (!r) return "never"; const w = (r.weekdays ?? []).slice().sort().join(""), n = r.interval ?? 1;
    if (n === 1 && r.unit === "day") return "daily"; if (n === 1 && r.unit === "week" && w === "12345") return "weekdays"; if (n === 1 && r.unit === "week" && w.length === 1) return "weekly";
    if (n === 1 && r.unit === "month") return "monthly"; return "custom"; };
  let repKind = kindOf(repRule);
  el.innerHTML = `<div class="phead"><h3>Task</h3><span class="sp"></span><button class="x" data-close aria-label="Close">×</button></div>
    ${t.status === "review" ? `<div class="rvbox"><p class="mut">Waiting for your review</p>${t.done_test ? `<p><span class="mut">Done when:</span> ${esc(t.done_test)}</p>` : ""}${noteHtml(nrows)}<label class="fld">If sending back, what should the bot change? (optional)<textarea data-rvc rows="2"></textarea></label><div class="acts"><button data-rv="send_back">Send back</button><button class="yes" data-rv="approve">Approve</button></div></div>` : ""}
    <label class="fld">Title <input data-f="title" value="${esc(t.title)}" maxlength="200"></label>
    <div class="fld">Due <span class="seg qdue" role="group"><button data-qd="0" aria-pressed="${t.due === ymd(0)}">Today</button><button data-qd="1" aria-pressed="${t.due === ymd(1)}">Tomorrow</button><button data-qd="none" aria-pressed="${!t.due}">No date</button></span>
      <label class="fld dpick">Pick a date <input type="date" data-f="due" value="${esc(t.due ?? "")}"></label></div>
${repeatOn ? `<div class="fld" id="repbox">Repeat <span class="chips" role="group">${[["never", "Never"], ["daily", "Daily"], ["weekdays", "Weekdays"], ["weekly", "Weekly"], ["monthly", "Monthly"], ["custom", "Custom…"]].map(([k, l]) => `<button class="chip" data-rep="${k}" aria-pressed="${k === repKind}">${l}</button>`).join("")}</span>
      <div id="repcustom" ${repKind === "custom" ? "" : "hidden"}><div class="rrow"><label>Every <input type="number" min="1" max="99" data-rn value="${repRule?.interval ?? 2}" aria-label="Every how many"></label>
        <select data-ru aria-label="Unit">${UNITS.map((u) => `<option value="${u}" ${u === (repRule?.unit ?? "week") ? "selected" : ""}>${u}s</option>`).join("")}</select></div>
        <div id="repdays" ${(repRule?.unit ?? "week") === "week" ? "" : "hidden"}>On <span class="chips">${WD.map((d, i) => `<button class="dow" data-rdow="${i + 1}" aria-pressed="${(repRule?.weekdays ?? []).includes(i + 1)}" aria-label="${d}">${d[0]}</button>`).join("")}</span></div></div>
      <div id="repmode" ${repRule ? "" : "hidden"}>${seg("rmode", [["schedule", "On a schedule"], ["after_done", "After I finish it"]], repMode)}</div>
      <p class="mut" id="repnext" ${repRule ? "" : "hidden"}></p>
      <div class="acts" id="repacts" ${repRule ? "" : "hidden"}><button data-rskip>Skip this one</button><button data-rstop>Stop repeating</button></div></div>` : ""}
    <label class="fld">Project <select data-f="project_id"><option value="">None: stays in your Inbox</option>${projs.map((p) => `<option value="${p.id}" ${p.id === t.project_id ? "selected" : ""}>${esc(p.name)}${p.private ? " 🔒" : ""}</option>`).join("")}</select></label>
    <p class="mut pnote">A task in a project can be seen by the bots that work on that project. Without one it stays in your Inbox, which only your chief of staff can see. Private hides it from every bot.</p>
    <label class="fld">Notes <textarea data-f="details" rows="3" placeholder="Notes">${esc(t.details ?? "")}</textarea></label>
    <div class="two"><label class="fld">Priority <select data-f="priority">${PRI.map((p, i) => `<option value="${i}" ${i === t.priority ? "selected" : ""}>${p}</option>`).join("")}</select></label></div>
    <div class="fld">Who does it ${seg("who", [["me", "Just me"], ["bot", "A bot"]], t.assigned_to ? "bot" : "me")}
      <select data-assign ${t.assigned_to ? "" : "hidden"}>${bots.map((b) => `<option value="${b.id}" ${b.name === t.assigned_to ? "selected" : ""}>${esc(b.display_name || b.name)}</option>`).join("") || "<option value=''>No bot works on this project</option>"}</select></div>
    <div class="sw2"><span>Private <span class="s">(no bot can see it)</span></span>${lockToggle(t.private, 'data-f="private"', "Private: no bot can see it")}</div>
    <h2>Subtasks</h2>${sub.map((s) => `<div class="brow"><span class="st s-${esc(s.status)}">${esc(STATUS[s.status] ?? s.status)}</span><button class="rt" data-open-task="${s.id}"><b>${esc(s.title)}</b></button></div>`).join("")}
    <div class="bar2"><input data-newsub maxlength="200" placeholder="Add a subtask"><button data-addsub>Add</button></div>
    ${personal && t.needs_human && t.source_task && t.status !== "done" ? '<label class="fld">Answer for the bot (optional) <textarea data-ans rows="2" maxlength="2000"></textarea></label>' : ""}<div class="acts">${t.parent_id ? '<button data-ind="out">⇤ Outdent</button>' : ""}<button data-ind="in">⇥ Indent</button>${personal && t.status !== "done" ? '<button class="yes" data-complete>Mark done</button>' : ""}<button data-drop>Drop</button></div><p class="mut" data-msg></p>`;
  const msg = (m) => { el.querySelector("[data-msg]").textContent = m; };
  const dow = (d) => (new Date(d + "T12:00:00").getDay() + 6) % 7 + 1;
  const showNext = async () => {   // "Next: Mon, Dec 28 · Wed, Dec 30 · ..." for the rule as chosen
    const nx = el.querySelector("#repnext"); if (!nx) return;
    for (const id2 of ["repmode", "repnext", "repacts"]) el.querySelector("#" + id2).hidden = !repRule;
    if (!repRule) return;
    const word = repLabel({ repeat_rule: repRule }).toLowerCase();
    if (repMode === "after_done") { nx.innerHTML = `<b>Next:</b> ${esc(word)}, counted from the day you finish it.`; return; }
    const out = [due ?? ymd(0)];
    for (let i = 0; i < 2; i++) { const r = await sb.rpc("owner_next_due", { p_rule: repRule, p_mode: repMode, p_due: out[out.length - 1], p_today: out[out.length - 1] }); if (r.error || !r.data?.next_due) break; out.push(r.data.next_due); }
    nx.innerHTML = `<b>Next:</b> ${out.map((d) => esc(dlong(d))).join(" · ")}`;
  };
  const saveRule = async (rule, mode) => {
    const ch = { repeat_rule: rule, repeat_mode: rule ? mode : null };
    if (rule && !due) { due = ymd(0); ch.due = due; }
    if (rule && !rule.anchor) rule = { ...rule, anchor: due };
    ch.repeat_rule = rule;
    if (await upd(ch)) { repRule = rule; repMode = mode; const dp = el.querySelector("[data-f=due]"); if (dp) dp.value = due ?? ""; await showNext(); }
  };
  const customRule = () => { const unit = el.querySelector("[data-ru]").value, interval = Math.max(1, Math.min(99, Number(el.querySelector("[data-rn]").value) || 1));
    const days = [...el.querySelectorAll("[data-rdow][aria-pressed=true]")].map((b) => Number(b.dataset.rdow));
    const r = { unit, interval, anchor: repRule?.anchor ?? due ?? ymd(0) }; if (unit === "week") r.weekdays = days.length ? days : [dow(r.anchor)]; return r; };
  const upd = async (changes) => { const r = await sb.rpc("owner_update_task", { p_id: id, p_changes: changes }); if (r.error) { err(r.error); return false; } msg("Saved."); after?.(); return true; };
  const closeMe = () => { const s = el.closest(".sheet"); document.querySelector(`.dim[data-l="${s.dataset.l}"]`)?.remove(); s.remove(); after?.(); };
  el.onchange = async (e) => {
    const f = e.target.dataset.f;
    if (f === "title" && e.target.value.trim()) upd({ title: e.target.value });
    else if (f === "details") upd({ details: e.target.value });
    else if (f === "due") { due = e.target.value; upd({ due: e.target.value }); }
    else if (f === "priority") upd({ priority: Number(e.target.value) });
    else if (f === "project_id") upd({ project_id: e.target.value });
    else if (e.target.dataset.rn !== undefined || e.target.dataset.ru !== undefined) { el.querySelector("#repdays").hidden = el.querySelector("[data-ru]").value !== "week"; repKind = "custom"; await saveRule(customRule(), repMode); }
    else if (e.target.dataset.assign !== undefined) { const r = await sb.rpc("owner_assign_task", { p_id: id, p_bot: e.target.value || null }); if (r.error) err(r.error); else { msg("Assigned."); after?.(); } }
  };
  el.onclick = async (e) => {
    const q = (s) => e.target.closest(s);
    if (q("[data-rv]")) { const r = await sb.rpc("owner_review_task", { p_id: id, p_decision: q("[data-rv]").dataset.rv, p_comment: el.querySelector("[data-rvc]").value.trim() || null }); if (r.error) err(r.error); else closeMe(); }
    else if (q("[data-rep]")) { const k = q("[data-rep]").dataset.rep; repKind = k; el.querySelectorAll("[data-rep]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.rep === k)));
      el.querySelector("#repcustom").hidden = k !== "custom";
      const a = due ?? ymd(0), P = { daily: { unit: "day", interval: 1 }, weekdays: { unit: "week", interval: 1, weekdays: [1, 2, 3, 4, 5] }, weekly: { unit: "week", interval: 1, weekdays: [dow(a)] }, monthly: { unit: "month", interval: 1 } };
      if (k === "never") { const r = await sb.rpc("owner_stop_repeat", { p_id: id }); if (r.error && !/not_repeating/.test(r.error.message ?? "")) err(r.error); else { repRule = null; msg("Saved."); after?.(); await showNext(); } }
      else if (k === "custom") { el.querySelectorAll("[data-rdow]").forEach((b) => b.setAttribute("aria-pressed", String(repRule?.weekdays ? repRule.weekdays.includes(Number(b.dataset.rdow)) : Number(b.dataset.rdow) === dow(a)))); await saveRule(customRule(), repMode); }
      else await saveRule({ ...P[k], anchor: a }, repMode); }
    else if (q("[data-rdow]")) { const b = q("[data-rdow]"); b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); repKind = "custom"; await saveRule(customRule(), repMode); }
    else if (q("[data-rmode]")) { const m = q("[data-rmode]").dataset.rmode; el.querySelectorAll("[data-rmode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.rmode === m))); await saveRule(repRule, m); }
    else if (q("[data-rskip]")) { const r = await sb.rpc("owner_skip_task", { p_id: id, p_today: ymd(0) }); if (r.error) err(r.error); else { due = r.data.next_due; const dp = el.querySelector("[data-f=due]"); if (dp) dp.value = due; repeatToast(id, "Skipped", r.data, after); await showNext(); } }
    else if (q("[data-rstop]")) { const r = await sb.rpc("owner_stop_repeat", { p_id: id }); if (r.error) err(r.error); else { repRule = null; repKind = "never"; el.querySelectorAll("[data-rep]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.rep === "never"))); el.querySelector("#repcustom").hidden = true; msg("This task no longer repeats."); after?.(); await showNext(); } }
    else if (q("[data-qd]")) { const k = q("[data-qd]").dataset.qd, d = k === "none" ? "" : ymd(Number(k)); if (await upd({ due: d })) { due = d; el.querySelector("[data-f=due]").value = d; el.querySelectorAll("[data-qd]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.qd === "none" ? "" : ymd(Number(b.dataset.qd))) === d))); } }
    else if (q("[data-f=private]")) { const on = q("[data-f=private]").getAttribute("aria-checked") !== "true"; if (await upd({ private: on })) q("[data-f=private]").setAttribute("aria-checked", String(on)); }
    else if (q("[data-who]")) { const bot = q("[data-who]").dataset.who === "bot"; el.querySelectorAll("[data-who]").forEach((b) => b.setAttribute("aria-pressed", String(b === q("[data-who]")))); el.querySelector("[data-assign]").hidden = !bot;
      if (!bot) { const r = await sb.rpc("owner_assign_task", { p_id: id, p_bot: null }); if (r.error) err(r.error); else { msg("Assigned to you."); after?.(); } } }
    else if (q("[data-addsub]")) { const v = el.querySelector("[data-newsub]").value.trim(); if (!v) return; const r = await sb.rpc("owner_add_subtask", { p_parent: id, p_title: v, p_details: null }); if (r.error) err(r.error); else { closeMe(); taskDetail(id, after); } }
    else if (q("[data-open-task]")) { closeMe(); taskDetail(q("[data-open-task]").dataset.openTask, after); }
    else if (q("[data-ind]")) { const r = await sb.rpc(q("[data-ind]").dataset.ind === "in" ? "owner_indent_task" : "owner_outdent_task", { p_id: id }); if (r.error) err(r.error); else { msg(q("[data-ind]").dataset.ind === "in" ? "Now a subtask of the task above." : "Moved out one level."); after?.(); } }
    else if (q("[data-complete]")) { const ans = el.querySelector("[data-ans]")?.value.trim(); if (await finishTask(id, ans, after)) closeMe(); }
    else if (q("[data-drop]")) { if (confirm("Drop this task?") && await upd({ status: "dropped" })) closeMe(); }
  };
  if (repeatOn) showNext();
}

// ---------- tasks (Reminders style) ----------
let selected = null, lastGroup = "", inboxAll = false, quickPrivate = false, doneOpen = new Set(), collapsed = new Set(JSON.parse(pref("tcol", "[]")));
export async function drawTasks(main) {
  const TCOLS = "id,title,status,due,priority,project_id,private,completed_at,needs_human,parent_id,sort_order,assigned_to,created_at,repeat";
  let [tr, pr, bt] = await Promise.all([
    sb.from("tasks").select(TCOLS + ",repeat_rule").eq("level", "personal").neq("status", "dropped").limit(600),
    sb.from("projects").select("id,name,private").order("name"),
    sb.from("tasks").select("project_id").eq("level", "project").not("status", "in", "(done,dropped,someday)").limit(1000)]);
  if (tr.error && missing(tr.error)) tr = await sb.from("tasks").select(TCOLS).eq("level", "personal").neq("status", "dropped").limit(600);   // a database before repeating rules
  const botOpen = {}; for (const t of (bt?.data ?? [])) botOpen[t.project_id] = (botOpen[t.project_id] ?? 0) + 1;
  if (tr.error) return missing(tr.error) ? false : (main.innerHTML = `<p class="mut"><b>Could not load your tasks.</b> ${esc(String(tr.error.message ?? "").slice(0, 140))}. Reload the page; if it keeps happening, sign out and sign in again. (Signed in with the wrong login? Use the owner login.)</p>`, true);
  if (pr.error) return false;
  const projs = pr.data ?? [], all = tr.data ?? [];
  const monthAgo = Date.now() - 30 * 864e5, vis = all.filter((t) => t.status !== "done"), doneIn = (g) => all.filter((t) => t.status === "done" && inG(t, g) && !t.parent_id && t.completed_at && new Date(t.completed_at) > monthAgo).sort((x, y) => String(y.completed_at).localeCompare(String(x.completed_at)));
  const ord = (a, b) => (a.sort_order ?? 9e18) - (b.sort_order ?? 9e18) || String(a.created_at).localeCompare(String(b.created_at));
  const byId = new Map(vis.map((t) => [t.id, t])), kids = new Map();
  for (const t of vis) if (t.parent_id && byId.has(t.parent_id)) (kids.get(t.parent_id) ?? kids.set(t.parent_id, []).get(t.parent_id)).push(t);
  // Two groups have no project: the Inbox (the chief of staff sees and sorts it) and Private (no bot sees it).
  const inG = (t, g) => (t.project_id ?? null) === g.id && (g.key === "inbox" ? !t.private : g.key === "private" ? !!t.private : true);
  const tops = (g) => vis.filter((t) => inG(t, g) && !(t.parent_id && byId.has(t.parent_id))).sort(ord);
  const groups = [{ id: null, key: "inbox", name: "Inbox" }, { id: null, key: "private", name: "Private", private: true }, ...projs];
  const cnt = (g) => vis.filter((t) => inG(t, g) && t.status !== "done").length;
  groups.sort((a, b) => (a.key ? (b.key ? (a.key === "inbox" ? -1 : 1) : -1) : b.key ? 1 : (cnt(b) > 0) - (cnt(a) > 0)));
  const gk = (g) => g.key ?? g.id;
  // Finished tasks wait behind one quiet line at the end of each list, as in Reminders.
  const doneBlock = (g) => { const d = doneIn(g); if (!d.length) return ""; const o = doneOpen.has(gk(g));
    return `<button class="cmp" data-donefold="${gk(g)}" aria-expanded="${o}">Completed · ${d.length} <span class="chev">${o ? "▾" : "▸"}</span></button>${o ? d.map((t) => row(t, 0)).join("") : ""}`; };
  const meta = (t) => t.status === "done" ? "" : [fmtDue(t.due), t.repeat_rule || t.repeat ? "↻ " + esc(repLabel(t)) : "", t.assigned_to ? "bot: " + who(t.assigned_to) : "", t.needs_human ? "asked by a bot" : ""].filter(Boolean).join(" · ");
  const row = (t, lvl) => `<div class="tk ${t.status === "done" ? "done" : ""} ${selected === t.id ? "sel" : ""}" data-id="${t.id}" data-pid="${t.project_id ?? ""}" style="margin-left:${lvl * 26}px">
    <button class="ck ${t.status === "done" ? "on" : ""}" data-check="${t.id}" aria-label="${t.status === "done" ? "Done, tap to reopen" : "Mark done"}"></button>
    <button class="rt" data-select="${t.id}"><b>${esc(t.title)}</b>${t.private ? lock : ""}<small>${meta(t)}</small></button>
    <button class="info" data-detail="${t.id}" aria-label="Details">i</button><span class="h" data-drag="${t.id}" role="button" aria-label="Drag to reorder" title="Drag to reorder">⋮⋮</span></div>${(kids.get(t.id) ?? []).sort(ord).map((k) => row(k, lvl + 1)).join("")}`;
  const sel = all.find((t) => t.id === selected);
  main.innerHTML = `<div class="tlist">${all.length ? "" : '<p class="mut" style="margin:.4rem .2rem .8rem">No tasks yet. Type your first one in the box at the bottom and tap Add.</p>'}${groups.map((g) => { const ts0 = tops(g), ts = g.key === "inbox" ? ts0.slice().sort((x, y) => String(y.created_at).localeCompare(String(x.created_at))).slice(0, inboxAll ? 9999 : 10) : ts0, c = cnt(g), col = collapsed.has(gk(g));
      return `<div class="grp" data-gid="${g.id ?? ""}" data-gkey="${gk(g)}"><button class="gh" data-fold="${gk(g)}" aria-expanded="${!col}"><span class="chev">${col ? "▸" : "▾"}</span><b>${esc(g.name)}</b>${g.private ? lock : ""}<span class="n">${c || (!g.key && botOpen[g.id] ? `<span class="mut">${botOpen[g.id]} bot task${botOpen[g.id] > 1 ? "s" : ""}</span>` : "")}</span></button>${col || (!g.key && !ts.length && botOpen[g.id] && !doneIn(g).length) ? "" : (g.key === "inbox" ? '<p class="mut gnote">New tasks land here. Your chief of staff can see them and sorts them into projects, and asks you when unsure.</p>' : g.key === "private" ? '<p class="mut gnote">No bot can see these.</p>' : "") + ts.map((t) => row(t, 0)).join("") + (g.key === "inbox" && ts0.length > ts.length ? `<button class="more" data-inboxmore>Show ${ts0.length - ts.length} more</button>` : "") + doneBlock(g) || (botOpen[g.id] ? `<p class="mut empty">Nothing of yours here. ${botOpen[g.id]} bot task${botOpen[g.id] > 1 ? "s are" : " is"} open in this project: <button class="lnk" data-goto="projects/${g.id}/board">see the board</button>.</p>` : '<p class="mut empty">Nothing here. Add a task below, or drag one in.</p>')}</div>`; }).join("")}</div>
    <div class="dock">${sel ? `<div class="tools"><button data-ind="in">⇥ Indent</button><button data-ind="out">⇤ Outdent</button><button data-moveto>Move to…</button><button data-up>Move up</button><button data-down>Move down</button><button data-priv>${sel.private ? "Make visible" : `${"🔒"} Make private`}</button></div>` : ""}
      <div class="quick"><input id="qadd" placeholder="New task" maxlength="200" aria-label="New task"><button class="lockb lk" role="switch" data-lockq aria-checked="${quickPrivate}" aria-label="Add as private: no bot can see it" title="Private: no bot can see it"><span class="lk-o">${OPEN}</span><span class="lk-c">${LOCKED}</span></button><button class="yes" data-add>Add</button></div></div>`;
  const rerender = () => C.draw();
  const doMove = async (id, to) => { const r = await sb.rpc("owner_move_task", { p_id: id, p_to: to }); if (r.error) err(r.error); rerender(); };
  // Move a task to a group. Inbox and Private have no project; they differ in the private mark.
  const dropTo = async (t, key) => {
    const proj = key === "inbox" || key === "private" ? null : key || null;
    const r = await sb.rpc("owner_move_task", { p_id: t.id, p_to: { project_id: proj, parent_id: null } }); if (r.error) { err(r.error); return rerender(); }
    if ((key === "inbox" && t.private) || (key === "private" && !t.private)) { const u = await sb.rpc("owner_update_task", { p_id: t.id, p_changes: { private: key === "private" } }); if (u.error) err(u.error); }
    rerender();
  };
  const flat = () => [...main.querySelectorAll(".tk")].map((e) => e.dataset.id);
  main.onclick = async (e) => {
    const q = (s) => e.target.closest(s);
    if (q("[data-check]")) { const id = q("[data-check]").dataset.check, t = all.find((x) => x.id === id); if (t.status === "done") { const r = await sb.rpc("owner_update_task", { p_id: id, p_changes: { status: "next" } }); if (r.error) err(r.error); else rerender(); } else { await finishTask(id, null, rerender); rerender(); } }
    else if (q("[data-detail]")) taskDetail(q("[data-detail]").dataset.detail, rerender);
    else if (q("[data-select]")) { selected = selected === q("[data-select]").dataset.select ? null : q("[data-select]").dataset.select; rerender(); }
    else if (q("[data-fold]")) { const k = q("[data-fold]").dataset.fold; collapsed.has(k) ? collapsed.delete(k) : collapsed.add(k); setPref("tcol", JSON.stringify([...collapsed])); rerender(); }
    else if (q("[data-donefold]")) { const k = q("[data-donefold]").dataset.donefold; doneOpen.has(k) ? doneOpen.delete(k) : doneOpen.add(k); rerender(); }
    else if (q("[data-inboxmore]")) { inboxAll = true; rerender(); }
    else if (q("[data-lockq]")) { quickPrivate = !quickPrivate; q("[data-lockq]").setAttribute("aria-checked", String(quickPrivate)); }
    else if (q("[data-add]")) { const v = main.querySelector("#qadd").value.trim(); if (!v) return; const r = await sb.rpc("owner_add_task", { p_title: v, p_project: null, p_private: quickPrivate }); if (r.error) err(r.error); else rerender(); }
    else if (q("[data-ind]") && sel) { const r = await sb.rpc(q("[data-ind]").dataset.ind === "in" ? "owner_indent_task" : "owner_outdent_task", { p_id: sel.id }); if (r.error) err(r.error); else rerender(); }
    else if (q("[data-up]") || q("[data-down]")) {
      const ids = flat(), i = ids.indexOf(sel.id), sibs = ids.filter((x) => { const t = all.find((y) => y.id === x); return (t.project_id ?? null) === (sel.project_id ?? null) && (t.parent_id ?? null) === (sel.parent_id ?? null); }), k = sibs.indexOf(sel.id);
      if (q("[data-up]") && k > 0) doMove(sel.id, { before: sibs[k - 1] }); else if (q("[data-down]") && k < sibs.length - 1) doMove(sel.id, k + 2 < sibs.length ? { before: sibs[k + 2] } : {}); void i;
    }
    else if (q("[data-priv]")) { const r = await sb.rpc("owner_update_task", { p_id: sel.id, p_changes: { private: !sel.private } }); if (r.error) err(r.error); else rerender(); }
    else if (q("[data-moveto]")) {
      const el = layer({ cls: "short" });
      el.innerHTML = `<div class="phead"><h3>Move “${esc(sel.title)}”</h3><span class="sp"></span><button class="x" data-close aria-label="Close">×</button></div>${groups.map((g) => `<button class="rowb" data-to="${gk(g) ?? ""}"><b>${esc(g.name)}</b></button>`).join("")}`;
      el.onclick = (ev) => { const b = ev.target.closest("[data-to]"); if (!b) return; document.querySelector(".sheet:last-of-type")?.remove(); document.querySelector(".dim:last-of-type")?.remove(); dropTo(sel, b.dataset.to); };
    }
  };
  main.onkeydown = (e) => { if (e.key === "Enter" && e.target.id === "qadd") main.querySelector("[data-add]").click(); };
  // Drag from the handle (touch, pen and mouse). The row follows the pointer; where it lands decides the move.
  main.querySelectorAll("[data-drag]").forEach((h) => h.addEventListener("pointerdown", (ev) => {
    ev.preventDefault(); h.setPointerCapture(ev.pointerId);
    const row = h.closest(".tk"), id = h.dataset.drag, y0 = ev.clientY; row.classList.add("drag");
    // Near the top or bottom edge (the bottom edge is above the add bar) the page scrolls, so a far-away group can be reached.
    let lastY = ev.clientY; const sc0 = scrollY;
    const tick = setInterval(() => { if (lastY > innerHeight - 150) scrollBy(0, 14); else if (lastY < 90) scrollBy(0, -14); row.style.transform = `translateY(${lastY - y0 + (scrollY - sc0)}px)`; }, 16);
    const mv = (m) => { lastY = m.clientY; };
    const up = (u) => {
      clearInterval(tick);
      h.removeEventListener("pointermove", mv); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up);
      row.style.pointerEvents = "none"; const hit = document.elementFromPoint(u.clientX, u.clientY); row.style.pointerEvents = ""; row.style.transform = ""; row.classList.remove("drag");
      const tgt = hit?.closest(".tk, .gh, .grp"); if (!tgt || tgt === row || u.type === "pointercancel") return;
      if (tgt.classList.contains("tk")) {
        const rc = tgt.getBoundingClientRect(), after = u.clientY > rc.top + rc.height / 2, ids = flat(), at = ids.indexOf(tgt.dataset.id);
        const tt = all.find((x) => x.id === tgt.dataset.id), same = ids.slice(at + 1).find((x) => { const o = all.find((y) => y.id === x); return o && (o.project_id ?? null) === (tt.project_id ?? null) && (o.parent_id ?? null) === (tt.parent_id ?? null) && x !== id; });
        const to = { project_id: tt.project_id ?? null, parent_id: tt.parent_id ?? null }; const bef = after ? same : tgt.dataset.id; if (bef) to.before = bef;
        doMove(id, to);
      } else { const g = tgt.closest(".grp"); dropTo(all.find((x) => x.id === id), g?.dataset.gkey ?? ""); }
    };
    h.addEventListener("pointermove", mv); h.addEventListener("pointerup", up); h.addEventListener("pointercancel", up);
  }));
  return true;
}
