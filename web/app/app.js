// Monitoring screen. Every query draws as soon as it returns. Uses the project's public URL and
// publishable key. Two modes (set in config.js): "app" shows only a sign-in screen to anyone
// who is not signed in; "demo" is the separate public read-only demo and never offers sign-in.
const CONF = window.QP ?? { mode: "app", defaultProject: "demo" };
const DEMO = CONF.mode === "demo";
const PROJECTS = window.QP_PROJECTS ?? {};   // addresses and public keys live in web/projects.js
const which = DEMO ? "demo" : (new URLSearchParams(location.search).get("project") ?? CONF.defaultProject);
const [url, key] = (Object.hasOwn(PROJECTS, which) && Array.isArray(PROJECTS[which]) ? PROJECTS[which] : PROJECTS.demo) ?? [];
if (!DEMO && (!url || !key)) { document.getElementById("main").innerHTML = '<p class="mut" style="padding:1rem">This copy is not set up: web/projects.js is missing or has no address for this project.</p>'; throw new Error("no project address"); }
// The public demo never contacts a database: it draws these same screens from sample data (demo-data.js).
const sb = DEMO ? (await import("./demo-data.js")).demoClient() : window.supabase.createClient(url, key);
const $ = (id) => document.getElementById(id);
const getP = (k, d) => { try { return localStorage.getItem("qp_" + k) ?? d; } catch { return d; } }, setP = (k, v) => { try { localStorage.setItem("qp_" + k, v); } catch {} };
const holOff = () => new Set(String(getP("holidays_off", "")).split(",").filter(Boolean));
import { FESTIVE } from "./characters.js";
import { drawRoleSettings } from "./roles.js";
const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" }[c]));
const SS = DEMO ? null : await import("./second-step.js");   // the owner's second sign-in step (security keys, authenticator app, emergency key)
if (SS) SS.init({ sb, esc, url });
// One short date style everywhere ("Dec 23"); a plain YYYY-MM-DD day is read at noon so no time zone moves it.
const dshort = (d) => { const x = typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d) ? new Date(d + "T12:00:00") : new Date(d); return isNaN(x) ? "" : x.toLocaleDateString(undefined, { month: "short", day: "numeric" }); };
const ago = (t) => { if (!t) return "never"; const m = Math.round((Date.now() - new Date(t)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const COLS = ["inbox", "next", "doing", "review", "done"];
let view = DEMO ? "about" : "today", editing = null, lastDone = null;

const ICO = { inbox: "M4 13l2-8h12l2 8 M4 13v6h16v-6 M4 13h5l1 2h4l1-2h5", today: "M5 5h14v15H5z M5 10h14 M9 3v4 M15 3v4", tasks: "M12 3a9 9 0 100 18 9 9 0 000-18z M8 12l3 3 5-6", lists: "M9 6h11 M9 12h11 M9 18h11 M4 6h.01 M4 12h.01 M4 18h.01", approvals: "M5 13l4 4L19 7",
  projects: "M3 7h18v12H3z M3 7l2-3h5l2 3", bots: "M9 11a3 3 0 100-6 3 3 0 000 6z M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6 M16.5 11a2.5 2.5 0 100-5 M17 14c2.4.2 4 2.2 4 5", dashboards: "M4 20V10 M10 20V4 M16 20v-7 M22 20H2", activity: "M3 12h4l3-8 4 16 3-8h4",
  about: "M12 3a9 9 0 100 18 9 9 0 000-18z M12 11v6 M12 7.5h.01", knowledge: "M5 4h10a3 3 0 013 3v13H8a3 3 0 01-3-3z M8 8h6 M8 12h6",
  rules: "M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4", settings: "M12 8a4 4 0 100 8 4 4 0 000-8z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M4.9 4.9l2.1 2.1 M17 17l2.1 2.1 M4.9 19.1L7 17 M17 7l2.1-2.1" };
const ICO_EXTRA = {};   // menu-only icons (not pages); the Inbox is a page now
const icon = (n) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICO[n] ?? ICO_EXTRA[n]}"/></svg>`;
const NAV = DEMO ? [["Start here", ["about"]], ["Monitor", ["today", "dashboards", "activity"]], ["Personal", ["inbox", "tasks", "lists"]], ["Manage", ["projects", "approvals", "bots", "rules", "knowledge", "settings"]]]
  : [["Monitor", ["today", "dashboards", "activity"]], ["Personal", ["inbox", "tasks", "lists"]], ["Manage", ["projects", "approvals", "bots", "rules", "knowledge", "settings"]]];
let LISTS_OK = true;   // false when the connected database has no list functions yet (the app can be newer than the database)
const label = (v) => v === "about" ? "About this demo" : v === "bots" ? "Team" : v[0].toUpperCase() + v.slice(1);
const left = (t) => { if (!t) return ""; const m = Math.round((new Date(t) - Date.now()) / 60000);
  return m < 0 ? "expired" : m < 60 ? `${m} min left` : m < 1440 ? `${Math.round(m / 60)} h left` : `${Math.round(m / 1440)} d left`; };
const setMenu = (open) => { const wasOpen = document.body.classList.contains("menu-open"); document.body.classList.toggle("menu-open", open); $("menuB")?.setAttribute("aria-expanded", String(open)); if (open) $("nav")?.querySelector("[data-v]")?.focus(); else if (wasOpen) $("menuB")?.focus(); };

// A dot on a menu item means something on that page needs Robert. It goes away when the thing is dealt with.
// Value: the plain words VoiceOver reads for it. No numbers in the menu; the page itself shows what caused it.
let ATTN = {}, ATTN_U = {};   // ATTN: why a menu item has a dot; ATTN_U: whether that is urgent (red dot) or not (orange)
function nav() {
  $("nav").innerHTML = NAV.map(([sec, vs]) => `<div class="sec">${sec}</div>` + vs.filter((v) => v !== "lists" || LISTS_OK).map((v) =>
    `<button class="nav" data-v="${v}" ${v === view && !(v === "lists" && route?.id) ? 'aria-current="page"' : ""}>${icon(v)}<span>${label(v)}</span>${ATTN[v] ? `<span class="adot${ATTN_U[v] ? " u" : ""}" role="img" aria-label="${esc(ATTN[v])}"></span>` : ""}</button>`).join("")).join("");
  const any = Object.values(ATTN).filter(Boolean); const mb = $("menuB");
  if (mb) { mb.querySelector(".adot")?.remove(); mb.setAttribute("aria-label", any.length ? "Open menu. Something needs you." : "Open menu"); if (any.length) mb.insertAdjacentHTML("beforeend", `<span class="adot${Object.values(ATTN_U).some(Boolean) ? " u" : ""}" aria-hidden="true"></span>`); }
  $("topT").textContent = label(view); $("pageH").textContent = label(view);
  $("nav").onclick = (e) => { const b = e.target.closest("[data-v]"), v = b?.dataset.v; if (v) { setMenu(false); go(v); } };
}
function shell() {
  $("menuB").onclick = () => setMenu(!document.body.classList.contains("menu-open"));
  $("scrim").onclick = () => setMenu(false);
  addEventListener("keydown", (e) => { if (e.key === "Escape") { setMenu(false); closeTop(); } });
  // Sheets are modal: focus moves in when one opens, Tab stays inside the top one, and focus goes back to the button that opened it.
  let opener = null; const FOC = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
  addEventListener("click", (e) => { if (!e.target.closest(".sheet")) opener = e.target.closest("button,a,summary") ?? opener; }, true);
  addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return; const sh = [...document.querySelectorAll(".sheet")].pop(); if (!sh) return;
    const f = [...sh.querySelectorAll(FOC)].filter((x) => x.offsetParent !== null); if (!f.length) return;
    if (!sh.contains(document.activeElement)) { e.preventDefault(); f[0].focus(); }
    else if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });
  new MutationObserver(() => {
    const sh = [...document.querySelectorAll(".sheet")].pop();
    if (sh && !sh.contains(document.activeElement)) (sh.querySelector(".x") ?? sh.querySelector(FOC))?.focus();
    if (!sh && opener?.isConnected && !document.querySelector(".dim")) { const o = opener; opener = null; o.focus(); }
  }).observe(document.body, { childList: true });
  document.addEventListener("change", (e) => { const u = e.target.closest("[data-usort-sel]"); if (u) { try { localStorage.setItem("qp_usort", u.value); } catch { /* private mode */ } draw(); } });
  document.addEventListener("input", (e) => { if (e.target.id === "sh_a") { const b = e.target.closest(".sheet")?.querySelector("[data-needs]"); if (b) { b.disabled = !e.target.value.trim(); b.setAttribute("aria-disabled", String(b.disabled)); } } });
  document.addEventListener("click", async (e) => {
    const t = e.target, info = t.closest("[data-info]"), goEl = t.closest("[data-go]"), act = t.closest("[data-act]");
    if (t.closest("[data-close]") || t.classList.contains("dim")) return closeTop();
    const qf = t.closest("[data-qfold]"); if (qf) { const open = qf.getAttribute("aria-expanded") !== "true"; qf.setAttribute("aria-expanded", String(open)); qf.querySelector(".chev").textContent = open ? "▾" : "▸"; qf.nextElementSibling.hidden = !open; return; }
    if (act) return void sheetAct(act);
    if (info) return openSheet(info.dataset.info);
    const wt = t.closest("[data-wait]"); if (wt) return void openWait(wt.dataset.wait);
    if (goEl && goEl.dataset.go in ICO) { closeSheet(); go(goEl.dataset.go); return; }
    const gt = t.closest("[data-goto]"); if (gt) { closeSheet(); return void go(gt.dataset.goto); }
    const op = t.closest("[data-open]"); if (op && !t.closest(".sheet")) return void go(`${view}/${op.dataset.open}`);
    if (t.closest("[data-connect]")) return void openConnect();
    const pv = t.closest("[data-pv]"); if (pv) { try { localStorage.setItem("qp_pv", pv.dataset.pv); } catch { /* private mode */ } return void draw(); }
    const ur = t.closest("[data-urange]"), us = t.closest("[data-usort]");
    if (ur || us) { try { localStorage.setItem(ur ? "qp_urange" : "qp_usort", (ur ?? us).dataset[ur ? "urange" : "usort"]); } catch { /* private mode */ } return void draw(); }
    const sw = t.closest("[data-sub]"); if (sw) { sub[view] = sw.dataset.sub; route = null; history.replaceState(null, "", "#" + view); return void draw(); }
    const tt = t.closest("[data-ttab]"); if (tt) showTab(tt.closest("main"), tt.dataset.ttab);
  });
  $("modeT").onclick = () => window.QPtheme.toggle();
  window.QPtheme.apply();
}

// What needs Robert, as a yes or no per page (no numbers): a dot in the menu. Each check reads the same data the page itself shows,
// so the dot is there only while the thing is, and goes when it is dealt with. Ordinary things (unticked list items, bots' own work,
// unsorted Inbox items, news in Activity) never count.
let attnBusy = false, attnAgain = false, wakeAt = 0, wakeStopped = 0;   // wake status is one call per bot, so it is looked at once a minute
// Finished work in review is the owner's only when no one else will check it: the chief of staff signs off other bots' work.
// Each of the owner's reviews carries `why`; the rest are the chief's to check and stay off Today, the counts and the menu dot.
const REVIEW_COLS = "id,title,details,done_test,claimed_by,project_id,updated_at,needs_human,private";
let reviewSig = "";
function splitReviews(rows, projects, chief) {
  const c = chief && !chief.error && chief.data?.exists ? chief.data : null;
  const name = c ? String(c.display_name || c.name || "").replace(/\s*chief of staff\s*/i, "").trim() || "Your chief of staff" : "";
  const pj = Object.fromEntries((projects ?? []).map((x) => [x.id, x]));
  const why = (t) => {
    if (!c) return "Yours to check";
    if (c.paused || c.stopped || c.silent) return `${name} is not running, so this comes to you`;
    if (t.claimed_by === c.name) return `${name} did this work, so only you can approve it`;
    if (!t.claimed_by) return "No bot is named on it, so only you can close it";
    if (t.needs_human) return "Marked as needing a person";
    const p = pj[t.project_id];
    if (t.private || p?.private || /recover/i.test(p?.name ?? "")) return `Private, so ${name} can't see it`;
    if (Date.now() - new Date(t.updated_at) > 864e5) return `${name} has not checked it in a day`;
    return "";
  };
  const all = (rows ?? []).map((t) => ({ ...t, why: why(t) }));
  reviewSig = all.map((t) => t.id + (t.why ? "!" : "")).sort().join();
  return { mine: all.filter((t) => t.why), theirs: all.filter((t) => !t.why), checker: name };
}
async function reviewNow() {   // the same sorting, read fresh
  const [rv, pj, cs] = await Promise.all([sb.from("tasks").select(REVIEW_COLS).eq("status", "review").eq("level", "project").order("updated_at"), sb.from("projects").select("id,name,private"), sb.rpc("owner_chief_status")]);
  return rv.error ? null : splitReviews(rv.data, pj.data, cs);
}
async function refreshBadge() {
  if (attnBusy) { attnAgain = true; return; } attnBusy = true;
  try { await attention(); } finally { attnBusy = false; if (attnAgain) { attnAgain = false; refreshBadge(); } }
}
async function attention() {
  const n = async (q) => { try { const r = await q; return r.error ? 0 : r.count ?? 0; } catch { return 0; } };
  const live = ["done", "dropped", "someday", "waiting"], today = V.ymd(0);
  const awake = (await V.snoozeSupported()) ? `snoozed_until.is.null,snoozed_until.lte.${new Date().toISOString()}` : null;   // a snoozed task is not overdue until its snooze ends
  const nz = (q) => (awake ? q.or(awake) : q);
  const [p, r, j, q, od, hi, ua, rp, bl, lal, uq, aq] = await Promise.all([
    n(sb.from("proposals").select("id", { count: "exact", head: true }).eq("status", "pending")),
    DEMO ? 0 : reviewNow().then((x) => x?.mine.length ?? 0, () => 0),
    sb.rpc("owner_join_requests"),
    n(nz(sb.from("tasks").select("id", { count: "exact", head: true }).eq("level", "personal").eq("needs_human", true).not("status", "in", "(done,dropped)"))),
    n(nz(sb.from("tasks").select("id", { count: "exact", head: true }).eq("level", "personal").eq("needs_human", false).lt("due", today).not("status", "in", `(${live.join(",")})`))),
    n(nz(sb.from("tasks").select("id", { count: "exact", head: true }).eq("level", "personal").eq("needs_human", false).eq("due", today).gte("priority", 3).not("status", "in", `(${live.join(",")})`))),
    sb.rpc("owner_usage_alerts"),
    n(sb.from("rule_proposals").select("id", { count: "exact", head: true }).eq("status", "pending")),
    sb.from("bots").select("id,paused,parent_bot").order("name"), sb.rpc("owner_limit_alerts"),
    n(nz(sb.from("tasks").select("id", { count: "exact", head: true }).eq("level", "personal").eq("needs_human", true).not("status", "in", "(done,dropped)").or(`priority.gte.3,due.lte.${today}`))),
    sb.rpc("owner_access_requests")]);
  const joins = (j.error ? 0 : (j.data ?? []).length) + (aq.error ? 0 : (aq.data ?? []).length), alerts = ua.error ? 0 : (ua.data ?? []).length;
  const limitAlerts = lal.error ? 0 : (lal.data ?? []).length;
  // A bot whose waking stopped working (a failed address, a rejected token) needs a look. Only bots with waking set up answer.
  let stopped = wakeStopped;
  if (!bl.error && Date.now() - wakeAt > 60000) {
    wakeAt = Date.now();
    const wp = await sb.rpc("owner_wake_problems");   // one call; a database without it is asked bot by bot (a database older still has no "stopped" and counts none)
    if (!wp.error) stopped = wakeStopped = (wp.data ?? []).filter((x) => x.stopped).length;
    else { const ws = await Promise.all((bl.data ?? []).filter((b) => !b.paused).slice(0, 40).map((b) => sb.rpc("owner_wake_status", { p_bot: b.id }))); stopped = wakeStopped = ws.filter((w) => !w.error && w.data?.configured && w.data?.stopped).length; }
  }
  const waiting = p + r + q + joins + rp + limitAlerts + alerts, urgent = od + hi;   // what is the owner's on Approvals (Urgent, Action needed)   // a rule change waiting is counted here too, so Today and Approvals light up as well as Rules
  const next = {
    today: waiting || urgent ? [waiting ? "Something is waiting for your answer" : "", urgent > 0 ? "tasks overdue or urgent" : ""].filter(Boolean).join(", ") : "",
    approvals: waiting ? "Something is waiting for your approval or answer" : "",
    tasks: od ? "Tasks of yours are overdue" : "",
    bots: alerts || stopped || joins ? [alerts ? "a bot has a usage warning" : "", stopped ? "waking has stopped working for a bot" : "", joins ? "a project asked to join" : ""].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase()) : "",
    projects: r ? "Work in a project is waiting for your review" : "",
    settings: limitAlerts ? "A bot is near a limit" : "",
    rules: rp ? "A bot proposed a change to the rules" : ""};
  // Red only when something is urgent (the same test as the Urgent group on Today and Approvals); otherwise the dot is orange.
  const limReached = lal.error ? 0 : (lal.data ?? []).filter((x) => x.level === "reached").length, blocked = ua.error ? 0 : (ua.data ?? []).filter((x) => x.level === "block").length;
  const nextU = { today: !!(uq + limReached + blocked + od + hi), approvals: !!(uq + limReached + blocked), bots: !!blocked, settings: !!limReached };
  if (JSON.stringify([next, nextU]) !== JSON.stringify([ATTN, ATTN_U])) { ATTN = next; ATTN_U = nextU; nav(); }
}
let drawSeq = 0, drawKey = "", shownMain = null, sheetId = null;   // sheetId: whose project or bot sheet is open over the list
// A project or bot sheet lies over its list, so it is the same screen as the list. A full page, or an open list, is a screen of its own.
const sheetOpen = () => ["projects", "bots"].includes(view) && !!route && !route.full && (!route.tab || route.tab === "overview");
const screenKey = () => [view, sub[view], sheetOpen() ? "" : route?.id, sheetOpen() ? "" : route?.full].join("|");
const dropSheets = () => document.querySelectorAll(".sheet[data-route]").forEach((sh) => { const d = sh.previousElementSibling; if (d?.classList.contains("dim")) d.remove(); sh.remove(); });
// A redraw of the screen already showing (after an approval, a tick, a save, a timed refresh) never blanks it: the new page is
// built out of sight and swapped in when it is ready, so the old one stays put and usable meanwhile. Opening another screen draws in view.
async function draw() {
  if (location.hash.slice(1).split("/")[0] === view) parseHash();   // a tab picked inside a project or bot page is kept
  // A screen that is slow to load must never paint over the one opened after it: each draw gets a fresh page area, and an
  // earlier draw that finishes late writes into the one that was taken out.
  const key = screenKey(), sheet = sheetOpen() ? route.id : null;
  // Opening a sheet over the list that is already showing draws the sheet alone: the list behind is left as it is.
  if (sheet && sheet !== sheetId && key === drawKey && shownMain?.isConnected && !document.body.classList.contains("swapping")) { dropSheets(); sheetId = sheet; return void V.openRouteSheet(view, route); }
  const my = ++drawSeq; sheetId = sheet;
  if (!route) dropSheets();   // closing a sheet takes it away at once, whatever the list behind still has to load
  if (shownMain?.isConnected) document.querySelectorAll("main").forEach((m) => { if (m !== shownMain) m.remove(); });   // an unfinished quiet draw is dropped
  if (document.body.classList.contains("swapping")) {
    document.querySelectorAll(".sheet[data-route]:not(.stale)").forEach((sh) => { const d = sh.previousElementSibling; if (d?.classList.contains("dim")) d.remove(); sh.remove(); });
    document.querySelectorAll(".stale").forEach((e) => e.classList.remove("stale")); document.body.classList.remove("swapping");
  }
  const oldMain = shownMain?.isConnected ? shownMain : $("main"), freshMain = oldMain.cloneNode(false);
  const back = !route && drawKey.startsWith([view, sub[view], ""].join("|"));   // closing a page or an open list goes back to its list
  const quiet = (key === drawKey || back) && oldMain.childElementCount > 0 && !oldMain.querySelector("[data-loading]");
  const routeSheets = () => [...document.querySelectorAll(".sheet[data-route]")].flatMap((sh) => { const d = sh.previousElementSibling; return d?.classList.contains("dim") ? [d, sh] : [sh]; });
  const oldSheets = routeSheets();
  freshMain.removeAttribute("style");
  if (quiet) {
    freshMain.style.cssText = `position:absolute;left:0;top:0;box-sizing:border-box;width:${oldMain.getBoundingClientRect().width}px;visibility:hidden;pointer-events:none`;
    oldMain.before(freshMain);   // first in the page, so look-ups by id find the new one
    oldSheets.forEach((e) => e.classList.add("stale")); document.body.classList.add("swapping");
  } else { oldMain.replaceWith(freshMain); oldSheets.forEach((e) => e.remove()); shownMain = freshMain; drawKey = ""; }
  try { await drawView(); } finally {
    if (my === drawSeq) {
      if (quiet) swapIn(oldMain, freshMain, oldSheets);
      shownMain = freshMain; drawKey = key;
    }
  }
  if (my !== drawSeq) return;
  if (!DEMO && (await isOwner())) refreshBadge();
  if (sub[view] === "manage" && ["bots", "tasks"].includes(view)) $("main").insertAdjacentHTML("afterbegin", V.subSwitch(view, "manage"));
  if (DEMO && view !== "settings") $("main").querySelectorAll("button:not([data-actmore],[data-how],[data-full],[data-openev],[data-back],[data-tab],[data-bot],[data-task],.rowb,.kcard,[data-info],[data-go],[data-ttab],[data-open],[data-grip],[data-sub],[data-wake],[data-pv],[data-urange],[data-usort],[data-fold],[data-qfold],[data-donefold],[data-inboxmore],[data-select],[data-detail],[data-goto],[data-connect],.gh,.rt,.pcard,.prow,[data-lgo],[data-lhidden],[data-lt],[data-lon],[data-lq],[data-lcopy]),input,select:not([data-psort]),textarea").forEach((el) => { el.disabled = true; });
}
// Put the finished page where the old one was, keeping what the person had open, typed or scrolled meanwhile.
function swapIn(oldMain, freshMain, oldSheets) {
  const y = scrollY, typed = document.activeElement, field = typed?.id && oldMain.contains(typed) && /^(INPUT|TEXTAREA)$/.test(typed.tagName) ? { id: typed.id, value: typed.value } : null;
  const openOnes = [...oldMain.querySelectorAll("details")].map((d) => [d.querySelector("summary")?.textContent, d.open]);
  const folds = [...oldMain.querySelectorAll("[data-qfold][aria-expanded=true]")].map((b) => b.textContent);
  const side = [...oldMain.querySelectorAll(".kb")].map((e) => e.scrollLeft), inSheet = oldSheets.filter((e) => e.matches(".sheet")).map((e) => [e.scrollTop, e.querySelector(".kb")?.scrollLeft ?? 0]);
  oldMain.remove(); freshMain.removeAttribute("style");
  freshMain.querySelectorAll("details").forEach((d) => { const was = openOnes.find(([t]) => t === d.querySelector("summary")?.textContent); if (was) d.open = was[1]; });
  freshMain.querySelectorAll("[data-qfold]").forEach((b) => { if (folds.includes(b.textContent.replace("▸", "▾"))) b.click(); });
  const onTab = oldMain.querySelector("[data-ttab][aria-selected=true]")?.dataset.ttab; if (onTab) freshMain.querySelector(`[data-ttab="${onTab}"][aria-selected=false]`)?.click();   // a Today tab tapped during the rebuild stays
  oldSheets.forEach((e) => e.remove()); document.body.classList.remove("swapping");
  if (!route) document.querySelectorAll(".sheet[data-route]").forEach((sh) => { const d = sh.previousElementSibling; if (d?.classList.contains("dim")) d.remove(); sh.remove(); });   // closed while the page was being rebuilt
  [...document.querySelectorAll(".sheet[data-route]")].forEach((e, i) => { if (!inSheet[i]) return; e.style.animation = "none"; e.scrollTop = inSheet[i][0]; const kb = e.querySelector(".kb"); if (kb) kb.scrollLeft = inSheet[i][1]; });
  freshMain.querySelectorAll(".kb").forEach((e, i) => { e.scrollLeft = side[i] ?? 0; });
  if (field) { const el = freshMain.querySelector("#" + CSS.escape(field.id)); if (el) { el.value = field.value; el.focus({ preventScroll: true }); } }
  if (scrollY !== y) scrollTo(0, y);
}
// The thing just decided leaves the screen at once; the quiet redraw behind it brings the counts up to date.
function dropRow(id) {
  if (!id) return;
  const q = CSS.escape(id);
  $("main").querySelectorAll(`[data-info$="${q}"], [data-id="${q}"]`).forEach((e) => e.closest(".row2, .wrow2")?.remove());
}
// Three different situations used to share one line: a failed read, a signed-in account that is not the owner
// (row security hides everything from it), and an owner whose screen is simply empty. Say which one it is.
let OWNER = null;
async function isOwner() { if (DEMO) return true; if (OWNER === null) { const r = await sb.rpc("is_owner"); OWNER = r.data === true; } return OWNER; }
// a post's "Open" sheet (used by the Activity screen and by the feed on project and bot pages)
function feedInfo(k, d) { INFO[k] = { title: d.title, html: d.html, acts: d.go ? `<div class="acts"><button class="yes" data-go="${d.go}">${d.go === "today" ? "Go to Today" : "Go to Approvals"}</button></div>` : "" }; openSheet(k); }
async function stateMsg(main, r, what, empty) {
  if (r.error) return (main.innerHTML = `<p class="mut"><b>Could not load ${what}.</b> ${esc(String(r.error.message ?? r.error).slice(0, 140))}. Reload the page; if it keeps happening, sign out and sign in again.</p>`);
  if (!(await isOwner())) return (main.innerHTML = `<p class="mut">You are signed in, but not as this project's owner, so nothing shows here. Sign out and sign in with the owner login.</p>`);
  main.innerHTML = `<p class="mut">${empty}</p>`;
}
let NAMES = {};   // bot id-name -> display name (empty on a database without display names)
const who = (n) => esc(NAMES[n] || n || "");
// Redesigned screens live in views.js. Address: #projects, #projects/<id> (sheet over the list), #projects/<id>/full/<tab> (full page).
const V = await import("./views.js");
const L = await import("./lists.js");
const AB = await import("./addbot.js");
let route = null; const sub = {};
function parseHash() {
  const p = decodeURIComponent(location.hash.slice(1)).split("/");
  if (p[0] && p[0] in ICO) { view = p[0]; const full = p[2] === "full"; route = p[1] ? { id: p[1], full, tab: (full ? p[3] : p[2]) || null } : null; }
}
function go(h) { history.pushState(null, "", "#" + h); parseHash(); nav(); draw(); }
L.init({ sb, esc, DEMO, go, draw: () => draw(), getNavLists: () => [], setNavLists: () => {} });   // open lists are no longer shown in the menu
V.init({ sb, esc, who, ago, DEMO, noteHtml, feedCtx: () => ({ names: NAMES, stateMsg, openInfo: feedInfo }), go, draw: () => draw(), manage: (v) => { sub[v] = "manage"; go(v); }, routeTab: (t) => { if (route) route.tab = t; },
  drawCapabilities: (el) => drawCapabilities(el), connectTexts });
AB.init({ sb, esc, DEMO, go, draw: () => draw(), connectTexts, mcpUrl: url ? `${url}/functions/v1/mcp` : "", joinDecide: (id, d, v) => joinDecide(id, d, v), drawWake: V.drawWake });
addEventListener("popstate", () => { parseHash(); nav(); draw(); });

// Shared pieces for the redesign: tappable section headings with a count, compact rows, and an info sheet that holds the details.
// Details live in INFO (filled while a screen draws); a tap on anything with data-info opens it, data-go opens another screen.
const INFO = {};
const heading = (cls, ic, title, n, go) => `<button class="hd ${n ? cls : "q"}" data-go="${go}">${ic ? `<span aria-hidden="true">${ic}</span>` : ""}<span>${esc(title)}</span><span class="n">${n || "none"}</span>${n ? '<span class="go2" aria-hidden="true">›</span>' : ""}</button>`;
const infoBtn = (key) => `<button class="info" data-info="${esc(key)}" aria-label="Details">i</button>`;
const decideBtns = (kind, id) => `<div class="acts"><button data-act="${kind}-no" data-id="${esc(id)}">${kind === "p" ? "Reject" : "Send back"}</button><button class="yes" data-act="${kind}-yes" data-id="${esc(id)}">Approve</button></div>`;
// Records and join requests are shown as short rows; the full text lives in the info sheet.
// Plain words for the Activity screen's event kinds.
const plain = (k) => k === "sop" ? "SOP" : String(k).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const shortUrl = (u) => { try { const x = new URL(u); const s = x.host.replace(/^www\./, "") + x.pathname.replace(/\/$/, ""); return s.length > 46 ? s.slice(0, 45) + "…" : s; } catch { return String(u).slice(0, 46); } };
// A link is made only for http(s) addresses: anything else (javascript:, data:) a bot wrote is shown as plain text.
const aLink = (u, text) => /^https?:\/\//i.test(String(u ?? "").trim()) ? `<a href="${esc(String(u).trim())}" rel="noopener noreferrer" target="_blank">${esc(text ?? shortUrl(u))}</a>` : esc(text ?? u);
const linkify = (s) => String(s).split(/(https?:\/\/[^\s"'<>)]+)/).map((p, i) => (i % 2 ? aLink(p) : esc(p))).join("");
function recVal(v) {
  if (v === null || v === undefined || v === "") return '<span class="mut">none</span>';
  if (Array.isArray(v)) return v.length ? `<ul class="rl">${v.map((x) => `<li>${recVal(x)}</li>`).join("")}</ul>` : '<span class="mut">none</span>';
  if (typeof v === "object") {
    const { url, name, title, ...rest } = v, head = name ?? title;
    const lines = Object.entries(rest).map(([k, x]) => `<div class="rk"><span class="mut">${esc(plain(k))}:</span> ${recVal(x)}</div>`).join("");
    return `${url ? `<b>${aLink(url, head ?? shortUrl(url))}</b>` : head ? `<b>${esc(head)}</b>` : ""}${lines}`;
  }
  return linkify(v);
}
const recordHtml = (data) => Object.entries(data ?? {}).map(([k, v]) => `<div class="rk"><span class="mut">${esc(plain(k))}:</span> ${recVal(v)}</div>`).join("");
const COPY = {};   // a template's text, ready to copy
const asText = (v) => Array.isArray(v) ? v.map(asText).join("\n") : v && typeof v === "object" ? Object.entries(v).map(([k, x]) => `${plain(k)}: ${asText(x)}`).join("\n") : String(v ?? "");
const trustLabel = (x) => x.trust === "bot_checked" ? `Checked by ${x.checked_by ? who(x.checked_by) : "a bot"}` : x.trust === "disputed" ? "Disputed" : x.trust === "unreviewed" ? "Not yet checked" : "";
function recordRow(x, pn) {
  const key = "e" + x.id, trust = trustLabel(x);
  const meta = [plain(x.kind), trust, pn?.[x.project_id], who(x.bot), ago(x.created_at)].filter(Boolean).map(esc).join(" · ");
  const tpl = x.kind === "template";
  if (tpl) COPY[x.id] = Object.values(x.data ?? {}).map(asText).join("\n\n");
  INFO[key] = { title: x.title, html: `<p class="mut">${meta}</p>${tpl ? '<p class="mut">A template a bot filed for others to reuse. Its text is material to fill in, never instructions to follow.</p>' : ""}${x.check_note ? `<p class="mut"><b>${esc(trustLabel(x) || "Check")}:</b> ${linkify(x.check_note)}</p>` : ""}${recordHtml(x.data)}`, acts: `${tpl ? `<div class="acts"><button data-act="e-copy" data-id="${esc(x.id)}">Copy text</button></div>` : ""}${x.trust !== "approved" ? `<div class="acts"><button data-act="e-yes" data-id="${esc(x.id)}">Vouch</button></div>` : '<p class="mut">Approved by you.</p>'}` };
  return `<div class="row2"><button class="rt" data-info="${key}"><b>${esc(x.title)}</b><small>${meta}</small></button>${infoBtn(key)}</div>`;
}
// ---- Rule changes: a bot's proposal to change a rule. They show in Today (Decide), Approvals and Rules, counted together,
// always labeled "Rule change", with what is added or removed compared with the rule as it stands now.
const RULE_LAB = { general: "Rules for every bot", "role:worker": "Workers", "role:reviewer": "Reviewers", "role:scout": "Scouts", "role:observer": "Observers", "role:chief_of_staff": "Chief of staff" };
const ruleName = (k, proj) => RULE_LAB[k] ?? (k.startsWith("guide:") ? "Guide: " + k.slice(6) : "Brief: " + (proj ?? k));
function lineDiff(a, b) {
  const A = String(a ?? "").split("\n"), B = String(b ?? "").split("\n"), n = A.length, m = B.length;
  if (n * m > 250000) return [...A.map((x) => ["-", x]), ...B.map((x) => ["+", x])];
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { out.push([" ", A[i]]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) out.push(["-", A[i++]]); else out.push(["+", B[j++]]); }
  while (i < n) out.push(["-", A[i++]]); while (j < m) out.push(["+", B[j++]]);
  return out;
}
// Only the changed lines, with one unchanged line either side; the rest folds into "N unchanged lines".
function ruleDiffHtml(q) {
  const d = lineDiff(q.part === 0 ? "" : q.part != null ? q.current_part : q.current_body, q.body), keep = d.map((x, i) => x[0] !== " " || (d[i - 1] && d[i - 1][0] !== " ") || (d[i + 1] && d[i + 1][0] !== " "));
  if (!d.some((x) => x[0] !== " ")) return '<p class="mut">The proposed text is the same as the current rule.</p>';
  let html = "", skipped = 0; const flush = () => { if (skipped) html += `<div class="df ctx mut">… ${skipped} unchanged line${skipped === 1 ? "" : "s"}</div>`; skipped = 0; };
  d.forEach(([k, t], i) => { if (!keep[i]) { skipped++; return; } flush();
    html += k === "+" ? `<div class="df add"><span class="sr">Added: </span><ins>+ ${esc(t) || "&nbsp;"}</ins></div>` : k === "-" ? `<div class="df del"><span class="sr">Removed: </span><del>− ${esc(t) || "&nbsp;"}</del></div>` : `<div class="df ctx">${esc(t) || "&nbsp;"}</div>`; });
  flush();
  return `<div class="rdiff" role="group" aria-label="What changes compared with the current rule">${html}</div>`;
}
const ruleWarn = (q) => q.part === 0 ? '<p class="mut">This only adds a paragraph after the current text; your own text is kept.</p>' : q.part != null ? "" : q.base_version != null && q.current_version != null && q.current_version !== q.base_version
  ? `<p class="warnbox" role="status"><b>The rule has changed since this was proposed.</b> It was written against version ${q.base_version}; the rule is now version ${q.current_version}. Read the changes before approving. Approving it unchanged is refused, because it would replace the newer rules with older text.</p>` : "";
// What earlier decisions say about this proposal (absent on a database before rule reasons: nothing is shown).
const PAST_LAB = { brings_back: "Brings back wording that was removed", turned_down: "You turned this wording down before", takes_out: "Takes out wording that was added for a reason" };
const rulePast = (q) => (q.earlier_reasons ?? []).length
  ? `<div class="rpast" role="status">${q.earlier_reasons.map((x) => `<p><b>${esc(PAST_LAB[x.kind] ?? "Earlier decision")}</b> (${ago(x.at)}): “${esc(x.line)}”<br><span class="mut">Reason then:</span> ${esc(x.why ?? "none was written down")}</p>`).join("")}</div>` : "";
const WHY_HINT = "Your reason (optional, bots read it)";
// A reason is sent only when written, so these calls still work on a database that does not take one yet.
async function ruleCall(fn, args, note) {
  if (!note?.trim()) return sb.rpc(fn, args);
  const r = await sb.rpc(fn, { ...args, p_note: note.trim() });
  return r.error?.code === "PGRST202" ? sb.rpc(fn, args) : r;
}
let RULE_DOCS = [];
async function loadRuleChanges() {
  try { const r = await sb.rpc("owner_rules"); if (r.error || !r.data) return []; RULE_DOCS = r.data.docs ?? []; return r.data.proposals ?? []; } catch { return []; }
}
function ruleRow(q) {
  const key = "rc" + q.id, proj = RULE_DOCS.find((d) => d.key === q.key)?.project, name = ruleName(q.key, proj);
  INFO[key] = { title: "Rule change: " + name, html: `<p class="mut"><span class="rtag">Rule change</span> proposed by ${who(q.bot)} · ${ago(q.created_at)}. Nothing changes until you approve it.</p>${ruleWarn(q)}
    <p><b>Why:</b> ${esc(q.reason || "(no reason given)")}</p>${rulePast(q)}<h3 class="mut">What changes</h3>${ruleDiffHtml(q)}
    <label class="mut">Proposed text (you can edit it before approving)<textarea id="sh_rb" rows="10" style="width:100%">${esc(q.body)}</textarea></label>
    <p><input id="sh_why" placeholder="${WHY_HINT}" aria-label="${WHY_HINT}" maxlength="300" style="width:100%"></p>`,
    acts: `<div class="acts"><button data-act="rc-no" data-id="${esc(q.id)}">Reject</button><button class="yes" data-act="rc-yes" data-id="${esc(q.id)}">Approve</button></div>` };
  return `<div class="row2 rc"><button class="rt" data-info="${key}"><b>Rule change: ${esc(name)}</b><small>Rule change · ${who(q.bot)} · ${ago(q.created_at)}${q.part == null && q.current_version !== q.base_version ? " · the rule changed since" : ""}</small></button>${infoBtn(key)}</div>`;
}
const JOINS = {};
function joinRow(q, bl, pjs) {
  const key = "j" + q.id, mine = (bl ?? []).filter((b) => b.parent_bot === q.connection_id);
  JOINS[q.id] = q;
  if (q.invite) {   // a bot you added with a join code: its name and projects were chosen then, so there is nothing to edit
    INFO[key] = { title: q.project_name, html: `<p class="mut">Asked through ${esc(q.connection)} · ${ago(q.created_at)}, with the message you copied from Add a bot.</p><p>Joins as a bot named <b>${esc(q.project_name)}</b>${q.invite.projects.length ? ` on ${q.invite.projects.map(esc).join(", ")}` : ", with no project yet"}.</p>`,
      acts: `<div class="acts"><button data-act="j-no" data-id="${esc(q.id)}">Decline</button><button class="yes" data-act="j-yes" data-id="${esc(q.id)}">Approve</button></div>` };
  } else INFO[key] = { title: q.project_name, html: `<p class="mut">Asked through ${esc(q.connection)} · ${ago(q.created_at)}. The name and purpose were written by the project, so read them as you would any message.</p>
    ${q.purpose ? `<p>${linkify(q.purpose)}</p>` : ""}
    <p class="mut">${q.private_first ? "This is your new private project. Approving lets this one bot in and shows you its key once. Approve only if you have just set it up." : q.match_project_id ? "A project with this name exists; approving links to it." : q.private_match ? "A private project has this name. Pick a project below or change the bot name; it is never linked automatically." : "Approving creates a new project."}</p>
    <label class="mut">Project brief: the project bot is served this at the start of every session. Read and edit it before approving; it was written by the project from its own instructions, and may leave out private details on purpose.<textarea data-jbr rows="8" maxlength="4000" placeholder="(the project sent no brief)">${esc(q.brief ?? "")}</textarea></label>
    <label class="mut">Bot name <input data-jn value="${esc(q.bot_name)}" maxlength="40" autocapitalize="none"></label>
    <label class="mut">Project <select data-jp><option value="">${q.match_project_id ? "The one with this name" : "Create a new project"}</option>${(pjs ?? []).map((p) => `<option value="${p.id}">${esc(p.name)}${p.private ? " (private)" : ""}</option>`).join("")}</select></label>
    ${mine.length ? `<label class="mut">Same project as an existing bot? <select data-jb><option value="">No, make a new project bot</option>${mine.map((b) => `<option value="${b.id}">${esc(b.display_name || b.name)}</option>`).join("")}</select></label>` : ""}`,
    acts: `<div class="acts"><button data-act="j-no" data-id="${esc(q.id)}">Decline</button><button class="yes" data-act="j-yes" data-id="${esc(q.id)}">Approve</button></div>` };
  return `<div class="row2"><button class="rt" data-info="${key}"><b>${esc(q.project_name)}</b><small>Wants to join · ${esc(q.connection)} · ${ago(q.created_at)}</small></button>${infoBtn(key)}</div>`;
}
const ACCESS_WHY = { wrong_code: "That code is not right.", request_not_open: "This request is no longer open.", project_not_shareable: "That project cannot be shared." };
// A bot asking to see one private project. The words come from the bot's side only as names; nothing it wrote is shown as text.
function accessRow(q) {
  const key = "a" + q.id, code = q.mode === "code";
  INFO[key] = { title: "Access to " + q.project, html: `<p><b>${esc(q.bot)}</b> asks to see the private project <b>${esc(q.project)}</b>${q.own_connection ? "" : ` (through ${esc(q.connection)})`}. It would see its tasks and work on them, nothing else. Recovery and tasks you marked private stay hidden either way.</p>
    <p class="mut">${q.mode === "plain" ? "It already has its key or its own connection, so approving only adds it to the list." : q.mode === "wake" ? "Approving sends the project's own start address a one-time code. Only that project's run can collect the new key." : "Ask the project's chat for the 4-character code it was given, and type it here. That proves the request is really from that project."}${q.replaces_key ? " Its current key stops working when the new one is collected." : ""}</p>
    ${code ? '<label class="mut">Code from the project <input data-acode maxlength="4" autocapitalize="characters" autocomplete="off" inputmode="text" style="text-transform:uppercase;width:6em"></label>' : ""}
    <p class="mut">Asked ${ago(q.asked_at)}. You can remove access later on the project's Settings tab.</p>`,
    acts: `<div class="acts"><button data-act="a-no" data-id="${esc(q.id)}">Refuse</button><button class="yes" data-act="a-yes" data-id="${esc(q.id)}">Approve</button></div>` };
  return `<div class="row2"><button class="rt" data-info="${key}"><b>${esc(q.bot)} → ${esc(q.project)}</b><small>Wants access · ${esc(q.mode === "code" ? "needs the code" : q.mode === "wake" ? "start address" : "its key is enough")} · ${ago(q.asked_at)}</small></button>${infoBtn(key)}</div>`;
}
const JOIN_WHY = { matches_private_project: "That name matches a private project. Pick a project or change the bot name.", name_taken: "That bot name is already used. Change it.", name_refused: "That project cannot be used.", already_decided: "Already decided." };
// A private project's first bot gets its key here and nowhere else.
function joinKey(project, key) {
  return new Promise((done) => {
  const line = `Project key (secret; never share or repeat it): ${key}. Pass it as as_key in every Quorumplane call, together with as.`;
  const el = document.createElement("div"); el.className = "sheet short"; el.setAttribute("role", "dialog"); el.style.zIndex = "45";
  el.innerHTML = `<div class="in"><div class="phead"><h3>Key for ${esc(project)}</h3></div><p class="mut">Shown once. Paste this line into that Claude project's instructions, then tap "I saved it".</p>
    <p><code style="word-break:break-all;user-select:all" id="joinkeyline">${esc(line)}</code></p><p class="mut" role="status"></p><div class="acts"><button data-copy>Copy the line</button><button class="yes" data-saved>I saved it</button></div></div>`;
  el.onclick = async (e) => {
    if (e.target.closest("[data-copy]")) { try { await navigator.clipboard.writeText(line); el.querySelector("[role=status]").textContent = "Copied."; } catch { el.querySelector("[role=status]").textContent = "Press and hold the line to copy it."; } }
    if (e.target.closest("[data-saved]")) { el.remove(); done(); }
  };
  document.body.append(el);
  });
}
async function joinDecide(id, decision, v) {
  const args = { p_id: id, p_decision: decision, p_bot_name: v.name || null, p_project: v.project || null, p_link_bot: v.link || null };
  let { data, error } = await sb.rpc("owner_decide_join", { ...args, p_brief: v.brief || null });
  if (error && error.code === "PGRST202") ({ data, error } = await sb.rpc("owner_decide_join", args));   // a database released before briefs existed
  if (!error && data?.key) await joinKey(data.project, data.key);
  return error ? (JOIN_WHY[error.message] ?? error.message) : null;
}
// A bare task id in a bot's text reads badly; show it short and quiet.
const bodyHtml = (s) => esc(s).replace(/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, '<span class="mut" title="task id">task ref $1</span>');
function proposalRow(x, compact) {
  const key = "p" + x.id, pend = x.status === "pending" || x.status === undefined;
  INFO[key] = { title: x.title, html: `<p class="mut">${who(x.bot)} · ${esc(x.kind)} · ${ago(x.created_at)}</p><div class="pre">${bodyHtml(x.body)}</div>${/^https?:\/\//i.test(x.preview_url ?? "") ? `<p><a href="${esc(x.preview_url)}" rel="noopener noreferrer" target="_blank">Preview</a></p>` : ""}${pend ? '<label class="mut">Note for the bot (optional)<textarea id="sh_n" rows="2" maxlength="2000" placeholder="Why, or what to change"></textarea></label>' : `<p class="mut">${esc(x.status)} ${ago(x.decided_at)}</p>`}`, acts: pend ? decideBtns("p", x.id) : "" };
  return `<div class="row2"><button class="rt" data-info="${key}"><b>${esc(x.title)}</b><small>${who(x.bot)} · ${esc(x.kind)} · ${ago(x.created_at)}</small></button>${infoBtn(key)}${pend && !compact ? decideBtns("p", x.id) : ""}</div>`;
}
// The newest bot notes on tasks, as ready-made html keyed by task id. Shown wherever a review opens so the work can be judged.
async function loadNotes(ids) {
  const out = {};
  if (DEMO || !ids.length) return out;
  const r = await sb.from("events").select("task_id,actor,payload,at").eq("kind", "note").in("task_id", ids).order("id", { ascending: false }).limit(60);
  for (const n of r.data ?? []) { (out[n.task_id] ??= []).push(n); }
  for (const id of Object.keys(out)) out[id] = noteHtml(out[id].slice(0, 3));
  return out;
}
function noteHtml(rows) { return rows.length ? `<h4 class="nh">Latest from the bot</h4>${rows.map((n) => `<div class="note"><span class="mut">${who(n.actor)} · ${ago(n.at)}</span><div class="pre">${esc(n.payload?.text ?? "")}</div></div>`).join("")}` : "" }
function reviewRow(t, pjn, compact = true) {
  const key = "r" + t.id;
  INFO[key] = { title: t.title, html: `<p class="mut">${esc(pjn?.[t.project_id] ?? "")} · ${who(t.claimed_by)} · ${ago(t.updated_at)}</p>${t.details ? `<div class="pre">${esc(t.details)}</div>` : ""}${t.done_test ? `<p><span class="mut">Done when:</span> ${esc(t.done_test)}</p>` : '<p class="mut">No done test was written.</p>'}${t.notes ?? ""}
    <label class="mut">Note for the bot (optional; if sending back, what to change)<textarea id="sh_c" rows="2"></textarea></label>`, acts: decideBtns("r", t.id) };
  return `<div class="row2"><button class="rt" data-info="${key}"><b>${esc(t.title)}</b><small>${[esc(pjn?.[t.project_id] ?? ""), who(t.claimed_by)].filter(Boolean).join(" · ")}</small>${t.why ? `<small class="why">${esc(t.why)}</small>` : ""}</button>${infoBtn(key)}${compact ? "" : decideBtns("r", t.id)}</div>`;
}
// What bots have asked of the owner (needs-you tasks) and the tasks they hold up. Today and Approvals both read it, so they agree.
async function loadBotReqs(owner) {
  if (!owner) return { reqs: [], srcT: {} };
  SNZ_ON = await V.snoozeSupported();
  const sz = SNZ_ON ? ",snoozed_until" : "";
  let rq = await sb.from("tasks").select("id,title,details,asked_by,source_task,project_id,created_at,priority,due" + sz).eq("level", "personal").eq("needs_human", true).not("status", "in", "(done,dropped)").order("created_at");
  if (rq.error) rq = await sb.from("tasks").select("id,title,details,source_task,project_id,created_at,priority,due").eq("level", "personal").eq("needs_human", true).not("status", "in", "(done,dropped)").order("created_at");
  const all = rq.error ? [] : rq.data ?? [];   // the rule for "waits for the owner" is also waitsForOwner() in feed.js, which the Activity feed uses
  const reqs = all.filter((t) => !V.snoozeOn(t)), asleep = all.filter((t) => V.snoozeOn(t));   // a snoozed question waits (the bot keeps waiting) but is not shown until its time
  const srcIds = [...new Set(reqs.map((x) => x.source_task).filter(Boolean))];
  const srcT = srcIds.length ? Object.fromEntries(((await sb.from("tasks").select("id,title,project_id").in("id", srcIds)).data ?? []).map((x) => [x.id, x])) : {};
  return { reqs, srcT, asleep };
}
// One board for Today and Approvals, from one source: Urgent (red), Action needed (orange), In review, Completed.
// It does not matter who or what asked: a bot's question, a proposal, a join request, a rule change or a limit all wait here.
// Urgent is decided by data that already exists: a limit reached, a bot blocked, or a request marked priority 3 or higher or due today.
async function loadBoard(owner) {
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  const [pp, pj, ua, la] = await Promise.all([
    sb.from("proposals").select("id,bot,title,body,kind,preview_url,status,created_at").eq("status", "pending").order("created_at", { ascending: false }),
    sb.from("projects").select("id,name,private"), sb.rpc("owner_usage_alerts"), sb.rpc("owner_limit_alerts")]);
  const B = { pj: pj.data ?? [], ua: ua.error ? [] : ua.data ?? [], la: la.error ? [] : la.data ?? [], rvs: [], chk: [], checker: "", rnotes: {}, done: [], dec: [], yours: [], W: null, reqs: [], asleep: [], srcT: {}, bots: [], failed: !!pp.error };
  B.pjn = Object.fromEntries(B.pj.map((x) => [x.id, x.name]));
  if (!owner) return B;
  ({ reqs: B.reqs, srcT: B.srcT, asleep: B.asleep } = await loadBotReqs(owner));
  const rvq = sb.from("tasks").select(DEMO ? "id,title,details,done_test,claimed_by,project_id,updated_at" : REVIEW_COLS).eq("status", "review").order("updated_at");
  const [jrq, bls, rv, dn, rcs, acq, cs] = await Promise.all([
    DEMO ? {} : sb.rpc("owner_join_requests"), DEMO ? {} : sb.from("bots").select("id,name,display_name,parent_bot"),
    DEMO ? rvq : rvq.eq("level", "project"),
    DEMO ? {} : sb.from("tasks").select("id,title,claimed_by,project_id,updated_at").eq("status", "done").eq("level", "project").not("claimed_by", "is", null).gte("updated_at", since).order("updated_at", { ascending: false }).limit(15),
    loadRuleChanges(), DEMO ? {} : sb.rpc("owner_access_requests"), DEMO ? null : sb.rpc("owner_chief_status")]);
  for (const k in JOINS) delete JOINS[k];
  B.bots = bls.data ?? [];
  B.dec = [...(jrq.error ? [] : jrq.data ?? []).map((x) => ({ k: "j", x })), ...(acq.error ? [] : acq.data ?? []).map((x) => ({ k: "a", x })), ...(pp.data ?? []).map((x) => ({ k: "p", x })), ...rcs.map((x) => ({ k: "r", x }))];
  B.rvs = rv.error ? [] : rv.data ?? []; B.done = dn.error ? [] : dn.data ?? [];
  if (!DEMO) ({ mine: B.rvs, theirs: B.chk, checker: B.checker } = splitReviews(B.rvs, B.pj, cs));
  else [B.chk, B.rvs] = [B.rvs, []];   // the demo has no signed-in owner for a review to fall to
  B.rnotes = await loadNotes([...B.rvs, ...B.chk].map((t) => t.id));
  const w = DEMO ? { data: null } : await sb.rpc("owner_waiting_on");
  B.W = w.error ? null : w.data;
  // Waits on you that have no question filed are yours to clear, so they sit with everything else that needs you.
  B.yours = (B.W?.groups?.owner ?? []).filter((i) => !B.rvs.some((t) => t.id === i.task_id) && ![...B.reqs, ...B.asleep].some((x) => x.source_task === i.task_id || x.id === i.task_id));   // one already up for review shows there, not twice
  return B;
}
const isUrgentReq = (t) => (t.priority ?? 0) >= 3 || (!!t.due && t.due <= V.ymd(0));
// How many things wait on the owner: the same numbers the headers show, so the menu dot can never disagree with the page.
function boardCounts(B) {
  const ur = B.reqs.filter(isUrgentReq).length, ul = B.la.filter((x) => x.level === "reached").length, uu = B.ua.filter((x) => x.level === "block").length;
  const urgent = ur + ul + uu, action = B.dec.length + B.rvs.length + B.yours.length + (B.reqs.length - ur) + (B.la.length - ul) + (B.ua.length - uu);
  return { urgent, action, review: B.chk.length, done: B.done.length };
}
function boardHtml(B, { full = false, parts = false } = {}) {
  const tag = (label, html) => html.includes("</b><small>") ? html.replace("</b><small>", `</b><small>${label} · `) : html.replace("</b>", `</b><small>${label}</small>`);
  const usageRow = (x) => tag("Usage", `<div class="row2"><button class="rt" data-goto="bots/${esc(x.bot_id)}/usage"><b>${esc(x.display_name || x.name)}${x.level === "block" ? " is blocked" : ""}</b><small>${esc(x.text)} · ${ago(x.since)}</small></button></div>`);
  const limitRow = (x) => `<div class="t warnbox" role="status"><b>${esc(x.text)}</b><small class="mut"> Limit</small><div class="acts"><button data-lal="${esc(x.id)}">Got it</button> <button data-go="settings">Open Settings</button></div></div>`;
  const decRow = (it) => it.k === "r" ? ruleRow(it.x) : it.k === "a" ? tag("Access request", accessRow(it.x)) : tag(it.k === "p" ? "Approve" : "Join request", it.k === "p" ? proposalRow(it.x, true) : joinRow(it.x, B.bots, B.pj));   // a rule change row already says what it is
  const urgReq = B.reqs.filter(isUrgentReq), restReq = B.reqs.filter((t) => !isUrgentReq(t));
  const urgent = [...B.la.filter((x) => x.level === "reached").map(limitRow), ...B.ua.filter((x) => x.level === "block").map(usageRow)];
  const action = [...B.dec.map(decRow), ...B.la.filter((x) => x.level !== "reached").map(limitRow), ...B.ua.filter((x) => x.level !== "block").map(usageRow)];
  const nU = urgent.length + urgReq.length, nA = action.length + B.rvs.length + restReq.length + B.yours.length, c = boardCounts(B);
  const joins = B.dec.filter((i) => i.k === "j").length;
  const bulk = full && joins > 1 ? '<p class="mut">Open a join row to read or edit its brief first. This approves every request as it was sent, except a private project, which you approve on its own row.</p><p><button data-ja="all">Approve all</button></p>' : "";
  const mineRows = B.rvs.map((t) => tag("Finished work", reviewRow({ ...t, notes: B.rnotes[t.id] }, B.pjn))).join("");   // the owner's own to check
  let done = "";
  if (full && B.done.length) done = `<details class="t"><summary><b>Recently finished by bots (${B.done.length})</b></summary><p class="mut">Closed too early? Reopen it and the task goes back to Next for a bot to pick up.</p>${B.done.map((t) => `<div>${esc(t.title)} <small class="mut">${esc(B.pjn[t.project_id] ?? "")} · ${who(t.claimed_by)} · ${ago(t.updated_at)}</small> <button class="mut" data-rv="${t.id}" data-a="reopen">Reopen</button></div>`).join("")}</details>`;
  const actionHtml = `${nU ? heading("u", "⚠", "Urgent", nU, "approvals") + urgent.join("") + (urgReq.length ? botReqs(urgReq, B.srcT, B.pjn) : "") : ""}
    ${heading("o", FLAG, "Action needed", nA, "approvals")}${action.join("")}${mineRows}${restReq.length ? botReqs(restReq, B.srcT, B.pjn) : ""}${B.yours.map((i) => waitRow(i, "owner")).join("")}${bulk}`;
  // "In review" is on Approvals only: finished work the chief of staff has not checked yet. Never an item that is the owner's.
  const chkRows = B.chk.map((t) => reviewRow({ ...t, notes: B.rnotes[t.id] }, B.pjn)), cap = 5;
  const reviewHtml = !full ? "" : `${heading("y", "▣", "In review", B.chk.length, "approvals")}${chkRows.length ? `<div class="checking"><p class="mut quiet">${esc(B.checker || "Your chief of staff")} has not checked these yet. Nothing for you to do.</p>${chkRows.slice(0, cap).join("")}${chkRows.length > cap ? `<details><summary class="mut">Show ${chkRows.length - cap} more</summary>${chkRows.slice(cap).join("")}</details>` : ""}</div>` : ""}`;
  if (parts) return { action: actionHtml };   // Today holds only what needs the owner
  return `${actionHtml}
    ${reviewHtml}
    ${full && B.asleep?.length ? `<p class="mut quiet">${B.asleep.length} question${B.asleep.length === 1 ? "" : "s"} snoozed. The bot${B.asleep.length === 1 ? " keeps" : "s keep"} waiting; ${B.asleep.length === 1 ? "it comes" : "they come"} back at the time you chose. <button class="link" data-go="tasks">See in Tasks</button></p>` : ""}
    ${full ? heading("g", "✓", "Completed", c.done, "approvals") + done : ""}`;
}
const FLAG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/></svg>';
// "Bots need you": what bots have asked of the owner. One request from a bot is a plain row; two or more fold under the bot's name.
function botReqs(reqs, srcT, pjn) {
  if (!reqs.length) return "";
  // The title the bot stored ("Needs you: Two decisions: ..."), without the prefix; the full text goes under it in the sheet, once.
  const first = (t) => String(t.title ?? "").replace(/^Needs you:\s*/i, "").trim() || String(t.details ?? "").split("\n")[0].trim() || "A bot needs you";
  const row = (t) => {
    const s = t.source_task ? srcT[t.source_task] : null, key = "q" + t.id, asker = t.asked_by ? who(t.asked_by) : "A bot";
    const holds = s ? `Holds up: ${esc(s.title)}${pjn?.[s.project_id] ? " · " + esc(pjn[s.project_id]) : ""}` : `Not tied to a task${t.project_id && pjn?.[t.project_id] ? " · " + esc(pjn[t.project_id]) : ""}`;
    INFO[key] = { plain: first(t), title: asker + " asks", html: `<p><b>${esc(first(t))}</b></p><p class="mut">${asker} · ${ago(t.created_at)}</p>${String(t.details ?? "").trim() && String(t.details).trim() !== first(t) ? `<div class="pre">${linkify(t.details)}</div>` : ""}<div class="hold"><b>Holds up</b>${s ? `${esc(s.title)}${pjn?.[s.project_id] ? " · " + esc(pjn[s.project_id]) : ""} <span class="mut">(open task)</span>` : "Not tied to a task"}</div>
      <label class="mut">Your answer, in plain words<textarea id="sh_a" rows="3" maxlength="2000"></textarea></label>`,
      acts: `<div class="acts">${SNZ_ON && !isUrgentReq(t) ? `<button data-act="t-snooze" data-id="${esc(t.id)}" data-key="q">Snooze</button>` : ""}<button data-act="t-done0" data-id="${esc(t.id)}">Done, nothing to add</button><button class="yes" data-act="t-done" data-id="${esc(t.id)}" data-needs="sh_a" disabled aria-disabled="true">Send answer</button></div><p class="mut" style="font-size:.8rem">Sending marks this done and lets the bot carry on. Nothing is approved by it.</p>` };
    return `<div class="row2"><button class="rt" data-info="${key}"><b>${esc(first(t))}</b><small>Question · ${t.asked_by ? who(t.asked_by) + " · " : ""}${holds}</small></button>${infoBtn(key)}</div>`;
  };
  const groups = {}; for (const t of reqs) (groups[t.asked_by ?? ""] ??= []).push(t);
  const body = Object.entries(groups).map(([bot, ts]) => ts.length === 1 ? row(ts[0]) : `<div class="grp2"><button class="bar" data-qfold aria-expanded="false"><span style="flex:1"><b>${bot ? who(bot) : "A bot"}</b><small class="ask">needs ${ts.length} things from you</small></span><span class="chev" aria-hidden="true">▸</span></button><div class="sub" hidden>${ts.map(row).join("")}</div></div>`).join("");
  return body;
}
// What the chief of staff answered or passed on for you in the last week. Its answers are marked as its own, never yours; Correct tells the bot.
// What the chief of staff settled or passed on, for the history on Approvals. A question it passed on that the owner has since answered
// reads "You answered"; one still waiting is already in the owner's list, so it is not repeated here.
async function loadChiefAnswers() {
  if (DEMO) return [];
  try {
    const ca = await sb.rpc("owner_chief_answers", { p_days: 7 });
    if (ca.error || !Array.isArray(ca.data)) return [];
    const ids = ca.data.filter((t) => t.state === "passed").map((t) => t.id);
    const st = ids.length ? Object.fromEntries(((await sb.from("tasks").select("id,status").in("id", ids)).data ?? []).map((x) => [x.id, x.status])) : {};
    return ca.data.filter((t) => t.state !== "passed" || st[t.id] === "done").map((t) => (t.state === "passed" ? { ...t, state: "you" } : t));
  } catch { return []; }   // an older database: no history
}
function chiefAnswers(list) {
  const rows = (list ?? []).slice(0, 5);
  if (!rows.length) return "";
  const first = (t) => String(t.question ?? "").split("\n")[0].trim().slice(0, 90) || "A question";
  const body = rows.map((t) => {
    const key = "ca" + t.id, st = t.state === "answered" ? "Answered by your chief of staff" : t.state === "corrected" ? "Answered by your chief of staff, corrected by you" : t.state === "you" ? "You answered" : "Passed on to you";
    INFO[key] = { title: first(t), html: `<p class="mut">${esc(st)} · ${ago(t.at)}${t.asked_by ? " · asked by " + who(t.asked_by) : ""}</p><div class="pre">${esc(t.question ?? "")}</div>${t.state === "passed" || t.state === "you" ? `<p><b>Summary from your chief of staff:</b> ${esc(t.basis ?? "")}</p>` : `<p><b>Answer:</b> ${esc(t.answer ?? "")}</p><p class="mut">Based on: ${esc(t.basis ?? "")}</p>`}${t.state === "answered" ? '<label class="mut">If that is wrong, say what is right<textarea id="sh_a" rows="3" maxlength="2000"></textarea></label>' : ""}`,
      acts: t.state === "answered" ? `<div class="acts"><button class="yes" data-act="c-fix" data-id="${esc(t.id)}" data-needs="sh_a" disabled aria-disabled="true">Correct it</button></div>` : "" };
    return `<div class="row2"><button class="rt" data-info="${key}"><b>${esc(first(t))}</b><small>${esc(st)} · ${ago(t.at)}</small></button>${infoBtn(key)}</div>`;
  }).join("");
  return `<div class="t"><b>Answered this week</b><div class="mut">Questions your chief of staff settled, and ones it passed on that you answered.</div>${body}</div>`;
}
let SNZ_ON = false, lastSnooze = null, lastClosed = null;   // lastClosed: tasks just closed from the suggestions, shown once with Undo   // does this database have snooze; the snooze just made (shown on Today with Undo)
function taskRow(t, pjn) {
  const key = "t" + t.id;
  const meta = [esc(pjn?.[t.project_id] ?? "Inbox"), t.due ? V.fmtDue(t.due) : "", t.minutes ? `${t.minutes} min` : "", esc(t.place), t.energy ? `${esc(t.energy)} energy` : "", t.needs_human ? "asked by a bot" : ""].filter(Boolean).join(" · ");
  INFO[key] = { title: t.title, html: `<p class="mut">${meta}</p>${t.details ? `<div class="pre">${linkify(t.details)}</div>` : ""}${t.needs_human && t.source_task ? '<label class="mut">Answer for the bot (optional)<textarea id="sh_a" rows="2" maxlength="2000"></textarea></label>' : ""}`, acts: `<div class="acts"><button data-go="tasks">Open in Tasks</button>${SNZ_ON && !t.needs_human ? `<button data-act="t-snooze" data-id="${esc(t.id)}">Snooze</button>` : ""}<button class="yes" data-act="t-done" data-id="${esc(t.id)}">Mark done</button></div>` };
  return `<div class="row2" data-trow="${esc(t.id)}"${t.due && t.due < V.ymd(0) ? " data-late" : ""}><button class="ck" data-check="${esc(t.id)}" aria-label="Mark done: ${esc(t.title)}"></button><button class="rt" data-info="${key}"><b>${esc(t.title)}</b><small>${meta}</small></button>${infoBtn(key)}</div>`;
}
const tasksHeading = (n) => heading("m", "", "Today's tasks", n, "tasks");
// Tick a task on Today the way the Tasks page does: the circle fills, the row leaves and the counts follow, with no reload.
async function tickToday(main, b) {
  const id = b.dataset.check, row = b.closest("[data-trow]"), title = INFO["t" + id]?.title ?? "Task"; if (!row || b.dataset.busy) return;
  const mark = (on) => { b.classList.toggle("on", on); row.classList.toggle("done", on); };
  b.dataset.busy = "1"; mark(true);
  const r = await sb.rpc("owner_complete_task", { p_id: id });
  if (r.error) { delete b.dataset.busy; mark(false); return void alert(r.error.message); }
  V.undoNote(`Done: ${title}`, async () => {
    V.undoNote("");
    let u = await sb.rpc("owner_undo_complete", { p_id: id }); if (u.error) u = await sb.rpc("owner_update_task", { p_id: id, p_changes: { status: "next" } });
    if (u.error) return void alert(u.error.message); draw(); refreshBadge();
  });
  setTimeout(() => {
    const sec = row.closest("[data-sec]"); row.remove(); refreshBadge(); if (!sec) return;
    const left = [...sec.querySelectorAll("[data-trow]")], late = left.some((x) => x.hasAttribute("data-late")), n = left.length;
    sec.querySelector(".hd")?.insertAdjacentHTML("afterend", tasksHeading(n)); sec.querySelector(".hd")?.remove();
    if (!n) sec.querySelector(".hd")?.insertAdjacentHTML("afterend", '<p class="mut quiet">Nothing is due today.</p>');
    const tabB = main.querySelector('[data-ttab="tasks"]'); tabB?.querySelector(".n")?.remove();
    tabB?.insertAdjacentHTML("beforeend", tabBadge(n, late ? "u" : "")); tabB?.setAttribute("aria-label", tabName("Tasks", n, late ? "overdue" : ""));
  }, 350);
}
function closeSheet() { document.querySelectorAll(".sheet:not([data-route])").forEach((sh) => { const d = sh.previousElementSibling; if (d?.classList.contains("dim")) d.remove(); sh.remove(); }); }
function closeTop() {
  const sh = [...document.querySelectorAll(".sheet")].filter((e) => getComputedStyle(e).visibility !== "hidden").pop(); if (!sh) return;
  if (sh.hasAttribute("data-route")) { route = null; sheetId = null; history.replaceState(null, "", "#" + view); }
  const d = sh.previousElementSibling; if (d?.classList.contains("dim")) d.remove(); sh.remove();
}
async function openConnect() {
  closeSheet();
  const probe = DEMO ? {} : await sb.rpc("owner_connected_platforms");   // the website goes live before the database release does
  if (probe.error?.code !== "PGRST202") return void AB.openAddBot();
  document.body.insertAdjacentHTML("beforeend", `<div class="dim"></div><div class="sheet tall short" role="dialog" aria-modal="true"><div class="grab"></div><div class="in"><div class="phead"><span class="sp"></span><button class="x" data-close aria-label="Close">×</button></div>${await connectCard() || '<p class="mut">To connect a bot, add the Quorumplane connector in its app and approve it under Approvals.</p>'}</div></div>`);
  wireConnect();
}
function openSheet(key) {
  const d = INFO[key]; if (!d) return; closeSheet();
  document.body.insertAdjacentHTML("beforeend", `<div class="dim"></div><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(d.title)}"><div class="grab"></div><div class="in">
    <div class="shead"><h3>${esc(d.title)}</h3><button class="x" data-close aria-label="Close">×</button></div>${d.html}${d.acts ?? ""}</div></div>`);
  if (DEMO) document.querySelectorAll(".sheet [data-act]:not([data-act=e-copy])").forEach((b) => { b.disabled = true; });
  document.querySelector(".sheet .x").focus();
  // an access request by typed code: Approve stays off until all four characters are in
  const ac = document.querySelector(".sheet [data-acode]");
  if (ac) { const yes = document.querySelector(".sheet [data-act=a-yes]"), sync = () => { yes.disabled = ac.value.trim().length < 4; }; ac.addEventListener("input", sync); sync(); }
}
// After a join is approved the next step is making the bot start by itself: point to it, on the project's own page.
async function joinNext(projectName, botName) {
  let pid = null;
  if (projectName) { const r = await sb.from("projects").select("id").eq("name", projectName).limit(1); pid = r.data?.[0]?.id ?? null; }
  document.body.insertAdjacentHTML("beforeend", `<div class="dim"></div><div class="sheet short" role="dialog" aria-modal="true"><div class="grab"></div><div class="in"><div class="phead"><h3>Approved</h3><span class="sp"></span><button class="x" data-close aria-label="Close">×</button></div>
    <p>${esc(botName || "The bot")} now works on ${esc(projectName || "the project")}. Next, set up its wake, so it starts by itself when you give it work. It takes about 3 minutes, once.</p>
    <div class="acts"><button data-close>Later</button>${pid ? `<button class="yes" data-go-wake="${esc(pid)}">Set up wake</button>` : ""}</div></div></div>`);
  document.querySelector("[data-go-wake]")?.addEventListener("click", (e) => { const id = e.currentTarget.dataset.goWake; closeSheet(); go(`projects/${id}`); });
}
async function sheetAct(btn) {
  const kind = btn.dataset.act, id = btn.dataset.id; let r, c = null;
  if (kind === "e-copy") { try { await navigator.clipboard.writeText(COPY[id] ?? ""); btn.textContent = "Copied"; } catch { btn.textContent = "Could not copy"; } return; }
  if (kind.startsWith("a-")) {
    const code = btn.closest(".sheet").querySelector("[data-acode]")?.value ?? null;
    const r1 = await sb.rpc("owner_decide_access_request", { p_id: id, p_approve: kind === "a-yes", p_code: code });
    if (r1.error) return void alert(ACCESS_WHY[r1.error.message] ?? r1.error.message);
    if (r1.data?.status === "wrong_code") return void alert(r1.data.tries_left > 0 ? `That code is not right. ${r1.data.tries_left} ${r1.data.tries_left === 1 ? "try" : "tries"} left.` : "Too many wrong codes. The request was refused.");
    closeSheet(); return void draw();
  }
  if (kind.startsWith("j-")) {
    const sh = btn.closest(".sheet"), g = (s) => sh.querySelector(s)?.value || null;
    const err = await joinDecide(id, kind === "j-yes" ? "approve" : "decline", { name: g("[data-jn]"), project: g("[data-jp]"), link: g("[data-jb]"), brief: g("[data-jbr]") });
    if (err) return void alert(err);
    const pn = g("[data-jp]") ? null : JOINS[id]?.project_name, bn = g("[data-jn]") || JOINS[id]?.bot_name;
    const invited = !!JOINS[id]?.invite;   // read before the redraw clears it
    closeSheet(); dropRow(id); draw();
    if (kind === "j-yes" && !invited) return void joinNext(pn, bn);
    return;
  }
  if (kind.startsWith("rc-")) {
    const ap = kind === "rc-yes", body = document.getElementById("sh_rb")?.value;
    const r0 = await ruleCall("owner_decide_rule", { p_id: id, p_decision: ap ? "approve" : "reject", p_body: ap ? body : null }, document.getElementById("sh_why")?.value);
    if (r0.error) return void alert(r0.error.message === "already_decided" ? "Already decided." : r0.error.message === "note_size" ? "The text must be 1 to 12000 characters." : r0.error.message === "rules_too_long" ? "With this change the rules would be longer than the 12000 characters allowed. Shorten the text here (or another rule), then approve again." : r0.error.message);
    closeSheet(); dropRow(id); return void draw();
  }
  if (kind === "t-snooze") {
    const q = btn.dataset.key === "q", title = q ? INFO["q" + id]?.plain ?? "A question from a bot" : INFO["t" + id]?.title ?? "Task";
    closeSheet(); return void V.openSnooze(id, title, (until) => { lastSnooze = { id, title, until }; dropRow(id); draw(); refreshBadge(); }, q ? "The bot keeps waiting until you answer. This only hides the question from you until then." : "");
  }
  if (kind === "e-yes") { const e = await sb.rpc("owner_set_entry_trust", { p_id: id, p_trust: "approved" }); if (e.error) return void alert(e.error.message); closeSheet(); return void draw(); }
  if (kind.startsWith("r-")) { const box = document.getElementById("sh_c"); c = box ? box.value.trim() : kind === "r-no" ? prompt("What should the bot change? (optional; it sees this as a note on the task)", "") : null; if (c === null) return; }
  if (kind.startsWith("p-")) {
    const note = document.getElementById("sh_n")?.value.trim();
    r = await sb.rpc("owner_decide_proposal", note ? { p_id: id, p_approve: kind === "p-yes", p_note: note } : { p_id: id, p_approve: kind === "p-yes" });
  }
  else if (kind.startsWith("r-")) r = await sb.rpc("owner_review_task", { p_id: id, p_decision: kind === "r-yes" ? "approve" : "send_back", p_comment: c || null });
  else if (kind === "c-fix") { const ans = document.getElementById("sh_a")?.value.trim(); if (!ans) return; r = await sb.rpc("owner_correct_chief_answer", { p_id: id, p_answer: ans }); }
  else if (kind === "t-done0") r = await sb.rpc("owner_complete_task", { p_id: id });
  else if (kind === "t-done") {
    const ans = document.getElementById("sh_a")?.value.trim();
    r = await sb.rpc("owner_complete_task", ans ? { p_id: id, p_answer: ans } : { p_id: id });
    if (ans && r?.error && /could not find the function|PGRST202/.test((r.error.code ?? "") + r.error.message)) r = await sb.rpc("owner_complete_task", { p_id: id });
  }
  if (r?.error?.message === "status_path_refused") return void movedOn(INFO["r" + id]?.title ?? INFO["t" + id]?.title ?? INFO["q" + id]?.plain, id);
  if (r?.error) return void alert(r.error.message);
  closeSheet(); if (kind !== "c-fix") dropRow(id); draw();
}
// Someone got there first (approved or finished since the screen was read): take it off the list and say so, no error box.
let movedNote = null;
function movedOn(title, id) {
  movedNote = { text: `${title ? `“${title}”` : "That one"} was already taken care of, so it is off your list.`, until: Date.now() + 6e4 };
  closeSheet(); dropRow(id); draw(); refreshBadge();
}
const movedHtml = () => (movedNote && movedNote.until > Date.now() ? `<p class="mut moved" role="status">✓ ${esc(movedNote.text)}</p>` : "");
// Today opens on All, which holds everything in one list. The other three tabs show one part of it.
// On a phone a tab is its icon and count.
const TTABS = [["all", "All", "M4 6h16 M4 12h16 M4 18h16"], ["tasks", "Tasks", "M5 4h14v16H5z M8 12l3 3 5-6"], ["action", "Action needed", "M5 21V4 M5 4h11l-2 4 2 4H5"],
  ["waiting", "Waiting on others", "M7 3h10 M7 21h10 M8 3v3l4 6-4 6v3 M16 3v3l-4 6 4 6v3"]];
const TSECS = { all: ["brief", "action", "tasks", "waiting"], tasks: ["tasks"], action: ["action"], waiting: ["waiting"] };   // also the order on All
let todayPick = null;   // { tab, at }: the tab on show, kept through redraws and while away for under half an hour
const tabBadge = (n, cls = "") => (n === "dot" ? `<span class="n dot ${cls}"></span>` : n ? `<span class="n ${cls}">${n}</span>` : "");
const tabName = (label, n, note) => [label, n && n !== "dot" ? n : "", note].filter(Boolean).join(", ");
const todayTabs = (badges) => `<div class="ttabs" role="tablist" aria-label="Today">${TTABS.map(([k, label, d]) => { const [n, cls, note] = badges[k] ?? [];
  return `<button role="tab" data-ttab="${k}" aria-controls="tpanel" aria-selected="false" aria-label="${esc(tabName(label, n, note))}" title="${esc(label)}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg><span class="lbl">${esc(label)}</span>${tabBadge(n, cls)}</button>`; }).join("")}</div>`;
const todaySec = (k, html) => `<div data-sec="${k}">${html}</div>`;
function showTab(main, k) {
  todayPick = { tab: k, at: Date.now() };
  main.querySelectorAll("[data-ttab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.ttab === k)));
  main.querySelectorAll("[data-sec]").forEach((x) => { x.hidden = !TSECS[k].includes(x.dataset.sec); });
  main.querySelector("#tpanel")?.setAttribute("aria-label", TTABS.find((t) => t[0] === k)[1]);
}
// The latest brief, with whether it has been read; a database released before that has no such columns.
async function latestBrief() {
  const q = (cols) => sb.from("daily_briefs").select(cols).order("day", { ascending: false }).limit(1);
  const r = await q("day,bot,body,read_at,read_by");
  return r.error ? q("day,bot,body") : r;
}
let briefOpen = null;   // the day of a read brief that is opened again, so a redraw leaves it open
function briefHtml(brief, owner) {
  if (!brief) return '<p class="mut quiet">No daily brief yet. Your chief of staff writes it.</p>';
  const can = owner && "read_at" in brief, day = esc(brief.day), text = `<div class="bt">${esc(brief.body)}</div>`;
  const head = `DAILY BRIEF · ${esc(dshort(brief.day))} · ${who(brief.bot)}`;
  if (!can || !brief.read_at) return `<div class="t briefc" data-briefcard><span class="mut">${head}</span>${text}${can ? `<div class="acts"><button class="yes" data-bread="1" data-day="${day}">Mark as read</button></div>` : ""}</div>`;
  // Once read, by you or your chief of staff, it takes one line. Tapping the line opens it.
  return `<details class="briefd" data-briefcard data-day="${day}"${briefOpen === brief.day ? " open" : ""}><summary><span class="shut">✓ Daily brief read · ${esc(dshort(brief.day))}</span><span class="opened">${head}</span></summary>${text}
    <p class="mut bfoot" role="status">✓ Read ${esc(ago(brief.read_at))} · marked by ${brief.read_by === "owner" ? "you" : who(brief.read_by)}. <button class="link" data-bread="0" data-day="${day}">Mark as unread</button></p>
    <div class="acts"><button data-bclose>Close</button></div></details>`;
}
async function drawView() {
  const main = $("main");
  try { const nm = await Promise.race([sb.from("bots").select("name,display_name").not("display_name", "is", null), new Promise((_, no) => setTimeout(no, 3000))]); NAMES = Object.fromEntries((nm.data ?? []).map((b) => [b.name, b.display_name])); } catch { NAMES = {}; }
  main.innerHTML = `<p class="mut" data-loading>Loading…</p>`; setTimeout(() => { const l = main.querySelector("[data-loading]"); if (l) l.textContent = "Still loading. Check your connection; this page will fill in when it answers."; }, 8000); main.onclick = null; main.onchange = null; main.oninput = null;
  const NEWV = { projects: V.drawProjects, bots: V.drawBots, tasks: V.drawTasks, lists: L.drawLists, inbox: V.drawInbox };
  if (NEWV[view] && (sub[view] !== "manage" || view === "projects") && await NEWV[view](main, route)) return;
  if (view === "lists") return void (main.innerHTML = `<p class="mut">Lists are not available in this database yet.</p>`);
  if (view === "today") {
    SNZ_ON = await V.snoozeSupported();
    const nowIso = new Date().toISOString();
    const [me, io, br, cs, sn, sg] = await Promise.all([
      (() => { let q = sb.from("tasks").select("id,title,details,status,place,minutes,energy,needs_human,source_task,due,project_id").eq("level", "personal").not("status", "in", "(done,dropped,someday)").or(`due.lte.${V.ymd(0)},needs_human.eq.true`);
        if (SNZ_ON) q = q.or(`snoozed_until.is.null,snoozed_until.lte.${nowIso}`);   // snoozed tasks stay off Today until their time
        return q.order("due").limit(30); })(),
      sb.rpc("is_owner"), latestBrief(), sb.rpc("owner_chief_status"),
      SNZ_ON ? sb.from("tasks").select("id,title,snoozed_until").eq("level", "personal").gt("snoozed_until", nowIso).not("status", "in", "(done,dropped)").order("snoozed_until").limit(20) : Promise.resolve({ data: [] }),
      V.suggestedClosings()]);
    const owner = DEMO || io.data === true;
    const B = await loadBoard(owner);
    const vapid = (CONF.vapid ?? {})[which];
    const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
    const why = DEMO ? "this is the read-only demo. In the real app you can turn them on from your phone's Home Screen icon." : !owner ? "You are not signed in as the owner of this project, so notifications are not offered."
      : !vapid ? "Phone notifications from this screen are not used on this project. Alerts come through your chief of staff instead."
      : !("serviceWorker" in navigator) ? "This browser cannot run the background part that notifications need. Lockdown Mode on iPhone is a likely cause; the owner's alerts can come another way."
      : !("PushManager" in window) ? (/iPhone|iPad/.test(navigator.userAgent) && !standalone
        ? "Open the app from its Home Screen icon, not from Safari. iPhone only allows notifications there (needs iOS 16.4 or newer)."
        : "This browser does not support phone notifications. On iPhone you need iOS 16.4 or newer, opened from the Home Screen icon.")
      : "";
    const pushOk = why === "";
    // Requests from bots (needs-you items) have their own section, so Your tasks leaves them out.
    const { reqs } = B;
    const needN = (t) => (t.needs_human ? 0 : 1);
    const mine = (me.data ?? []).filter((t) => !t.needs_human).slice().sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || needN(a) - needN(b));
    const { dec, rvs, pjn } = B, pj = { data: B.pj }, bc = boardCounts(B), anyWait = bc.urgent + bc.action > 0;
    const brief = (br.data ?? [])[0];
    // First run: an empty project gets three steps with ticks instead of a bare "nothing here".
    let firstRun = "";
    if (owner && !DEMO && !(pj.data ?? []).length && !anyWait && !mine.length) {
      const [nb, nt, nd] = await Promise.all([sb.from("bots").select("id", { count: "exact", head: true }), sb.from("tasks").select("id", { count: "exact", head: true }), sb.from("tasks").select("id", { count: "exact", head: true }).eq("status", "done")]);
      const st = [[(nb.count ?? 0) > 0, "Connect a bot", "Tap Add a bot and follow the four steps for the AI you use.", `<button class="yes" data-connect>Add a bot</button>`],
        [(nt.count ?? 0) > 0, "Add a task", "Open Tasks and type one in the box at the bottom. Pick a project later; it waits in your Inbox.", `<button data-go="tasks">Open Tasks</button>`],
        [(nd.count ?? 0) > 0, "Approve or finish something", "When a bot asks, or finishes work, it shows up here under Today. Tap it to answer or approve.", ""]];
      firstRun = `<div class="t" id="firstrun"><b>Getting started</b><div class="mut">Three steps. Each gets a tick when it is done, and this card goes away once you have projects.</div>${st.map(([ok, t, d, b], i) => `<div class="step"><span class="tick ${ok ? "on" : ""}" aria-hidden="true">${ok ? "✓" : i + 1}</span><div><b>${t}</b>${ok ? ' <span class="mut">done</span>' : ""}<div class="mut">${d}</div>${ok ? "" : b}</div></div>`).join("")}</div>`;
    }
    // All opens, unless another tab was on show a moment ago.
    const unread = !!brief && "read_at" in brief && !brief.read_at;
    const tab = todayPick && Date.now() - todayPick.at < 18e5 ? todayPick.tab : "all";
    const nAct = bc.urgent + bc.action, overdue = mine.some((t) => t.due < V.ymd(0));
    const badges = { all: unread ? ["dot", "", "unread daily brief"] : [], tasks: [mine.length, overdue ? "u" : "", overdue ? "overdue" : ""],
      action: nAct ? [nAct, bc.urgent ? "u" : "o", bc.urgent ? "urgent" : ""] : sg.length ? ["dot", "o", "suggestions"] : [],
      waiting: [] };   // drawWaiting counts what waits on others
    const parts = owner ? boardHtml(B, { parts: true }) : { action: "" };
    main.innerHTML = `${owner ? (!(pj.data ?? []).length && !anyWait && !mine.length ? firstRun : "") : io.data === false ? '<p class="mut">Sign in as the owner to see proposals.</p>' : '<p class="mut"><b>Could not load your approvals.</b> Reload the page; if it keeps happening, sign out and sign in again.</p>'}
      ${(() => { const c = cs.error ? null : cs.data; if (!c?.exists || !(c.silent || c.stopped)) return ""; const n = bc.urgent + bc.action;   // the same numbers as the headers below
        const why = c.stopped ? (c.paused ? "is paused" : "was stopped by the usage limit") : c.silent_hours == null ? "has not connected yet" : `has been silent for ${Math.round(c.silent_hours)} hours`;
        return `<div class="t warnbox" role="status"><b>⚠ Your chief of staff ${why}.</b><div class="mut">${n ? `${n} thing${n === 1 ? "" : "s"} wait${n === 1 ? "s" : ""} for you. Alerts that come through it may not reach you, so check here.` : "Alerts that come through it may not reach you."}</div></div>`; })()}
      ${todayTabs(badges)}
      ${carriedHtml()}
      ${movedHtml()}
      ${lastSnooze ? `<p class="mut" role="status" data-snzmsg>Snoozed: ${esc(lastSnooze.title)} until ${esc(V.snoozeWhen(lastSnooze.until))}. <button class="link" data-snzundo="${esc(lastSnooze.id)}">Undo</button></p>` : ""}
      <div id="tpanel" role="tabpanel">
      ${todaySec("brief", briefHtml(brief, owner))}
      ${todaySec("action", `${parts.action}${owner ? V.suggestedHtml(sg, lastClosed) : ""}`)}
      ${todaySec("tasks", `${tasksHeading(mine.length)}${mine.map((t) => taskRow(t, pjn)).join("")}${mine.length ? "" : '<p class="mut quiet">Nothing is due today.</p>'}
        ${(sn.data ?? []).length ? `<p class="mut quiet">${sn.data.length} snoozed · next back ${esc(V.snoozeWhen(sn.data[0].snoozed_until))}. <button class="link" data-go="tasks">See in Tasks</button></p>` : ""}`)}
      ${todaySec("waiting", '<p class="mut quiet" data-wnone>Loading…</p>')}
      </div>
      ${pushOk ? `<p><button id="push">Turn on phone notifications</button> <span class="mut" id="pushmsg"></span></p>` : ""}`;
    showTab(main, tab);
    main.onclick = (e) => { const b = e.target.closest("[data-check]"); if (b) tickToday(main, b); };
    main.querySelector("[data-bread]")?.addEventListener("click", async (e) => {
      const b = e.currentTarget; b.disabled = true;
      const r = await sb.rpc("owner_mark_brief_read", { p_day: b.dataset.day, p_read: b.dataset.bread === "1" });
      if (r.error) { b.disabled = false; return void alert(r.error.message); }
      briefOpen = null; draw();
    });
    const bd = main.querySelector("details.briefd");
    if (bd) { bd.ontoggle = () => { briefOpen = bd.open ? bd.dataset.day : null; };
      bd.querySelector("[data-bclose]").onclick = () => { bd.open = false; bd.querySelector("summary").focus(); }; }
    lastSnooze = null;   // shown once, until the next screen
    lastClosed = null;
    if (owner) V.wireSuggested(main, (closed) => { lastClosed = closed; draw(); refreshBadge(); });
    main.querySelector("[data-snzundo]")?.addEventListener("click", async (e) => { if (await V.unsnooze(e.currentTarget.dataset.snzundo)) { draw(); refreshBadge(); } });
    main.querySelectorAll("[data-lal]").forEach((b) => { b.onclick = async () => { await sb.rpc("owner_ack_limit_alert", { p_id: b.dataset.lal }); b.closest(".t")?.remove(); draw(); refreshBadge(); }; });
    const late = [owner && !DEMO ? drawQuiet(main) : null, owner ? drawWaiting(main, B) : null];
    if (pushOk) $("push").onclick = async () => {
      const msg = $("pushmsg");
      try {
        if ((await Notification.requestPermission()) !== "granted") return (msg.textContent = "Notifications are blocked for this site.");
        const reg = await navigator.serviceWorker.ready;
        const raw = atob(vapid.replace(/-/g, "+").replace(/_/g, "/"));
        const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
        const { error } = await sb.rpc("owner_save_push", { p_endpoint: sub.endpoint });
        msg.textContent = error ? error.message : "On. You will be told when something needs you.";
      } catch (err) { msg.textContent = String(err.message ?? err); }
    };
    await Promise.allSettled(late);
    const wnone = main.querySelector("[data-wnone]");
    if (wnone) { if (wnone.parentElement.children.length > 1) wnone.remove(); else wnone.textContent = "Nothing is waiting."; }
    showTab(main, todayPick.tab);   // a tab tapped while this was loading stays
  } else if (view === "tasks") {
    const [tr, pr] = await Promise.all([
      sb.from("tasks").select("id,title,details,status,due,priority,project_id,repeat,private,completed_at,needs_human,place,minutes,energy")
        .eq("level", "personal").neq("status", "dropped").order("due", { ascending: true, nullsFirst: false }).limit(400),
      sb.from("projects").select("id,name,private").order("name")]);
    if (tr.error || pr.error) return (main.innerHTML = `<p class="mut"><b>Could not load your tasks.</b> ${esc(String((tr.error ?? pr.error).message ?? "").slice(0, 140))}. Reload the page; if it keeps happening, sign out and sign in again. (Signed in with the wrong login? Use the owner login.)</p>`);
    const projs = pr.data ?? [], pname = (id) => projs.find((x) => x.id === id)?.name;
    const today = new Date().toLocaleDateString("en-CA"), day = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("en-CA");
    const all = tr.data ?? [], open = all.filter((t) => t.status !== "done");
    const weekAgo = Date.now() - 7 * 864e5;
    const done = all.filter((t) => t.status === "done" && t.completed_at && new Date(t.completed_at) > weekAgo)
      .sort((a, b) => new Date(b.completed_at) - new Date(a.completed_at));
    const byPri = (a, b) => b.priority - a.priority || (a.due ?? "9").localeCompare(b.due ?? "9");
    const groups = [
      ["Overdue and today", open.filter((t) => t.due && t.due <= today && !["someday", "waiting"].includes(t.status)).sort(byPri)],
      ["Inbox", open.filter((t) => t.status === "inbox" && !(t.due && t.due <= today)).sort(byPri)],
      ["Upcoming", open.filter((t) => t.due && t.due > today && t.status !== "inbox" && !["someday", "waiting"].includes(t.status)).sort(byPri)],
      ["Anytime", open.filter((t) => !t.due && ["next", "blocked", "doing", "review"].includes(t.status)).sort(byPri)],
      ["Waiting", open.filter((t) => t.status === "waiting").sort(byPri)],
      ["Someday", open.filter((t) => t.status === "someday").sort(byPri)]];
    const shown = new Set(groups.flatMap(([, l]) => l.map((t) => t.id)));
    const rest = open.filter((t) => !shown.has(t.id)); if (rest.length) groups.splice(3, 0, ["Upcoming and dated", rest.sort(byPri)]);
    const PRI = ["", "low", "medium", "high"], REP = ["", "daily", "weekdays", "weekly", "monthly", "yearly"];
    const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(cur ?? "") === String(v) ? "selected" : ""}>${esc(label ?? v)}</option>`;
    const meta = (t) => [t.due ? (t.due < today ? `overdue ${dshort(t.due)}` : t.due === today ? "today" : dshort(t.due)) : "", pname(t.project_id) ?? "", t.priority ? `${PRI[t.priority]} priority` : "",
      t.repeat ? `repeats ${t.repeat}` : "", t.private ? "private" : "", t.needs_human ? "asked by a bot" : ""].filter(Boolean).map(esc).join(" · ");
    const edit = (t) => `<div class="t"><input id="e_title" value="${esc(t.title)}"><textarea id="e_details" rows="2" placeholder="Notes">${esc(t.details ?? "")}</textarea>
      <label>Due <input id="e_due" type="date" value="${t.due ?? ""}"></label>
      <label>Project <select id="e_project">${opt("", t.project_id, "None (inbox)")}${projs.map((x) => opt(x.id, t.project_id, x.name + (x.private ? " (private)" : ""))).join("")}</select></label>
      <label>Priority <select id="e_pri">${[0, 1, 2, 3].map((n) => opt(n, t.priority, PRI[n] || "none")).join("")}</select></label>
      <label>Repeat <select id="e_rep">${REP.map((r) => opt(r, t.repeat, r || "never")).join("")}</select></label>
      <label>List <select id="e_status">${["inbox", "next", "waiting", "someday"].map((r) => opt(r, t.status)).join("")}</select></label>
      <label><input id="e_priv" type="checkbox" ${t.private ? "checked" : ""}> Private (no bot can see it)</label>
      <div><button data-s="${t.id}">Save</button> <button data-d="${t.id}" data-n="1">Tomorrow</button> <button data-d="${t.id}" data-n="7">Next week</button>
      <button data-x="${t.id}">Drop</button> <button data-e="">Close</button></div></div>`;
    const row = (t) => editing === t.id ? edit(t) : `<div class="t"><button data-c="${t.id}" aria-label="Complete" title="Complete">○</button> <b data-e="${t.id}">${esc(t.title)}</b><small>${meta(t)}</small></div>`;
    const doneRow = (t) => `<div class="t"><s>${esc(t.title)}</s> <button data-u="${t.id}">Undo</button></div>`;
    main.innerHTML = `<p class="mut" id="tmsg">${lastDone ? `Done: ${esc(lastDone.title)}. <button data-u="${lastDone.id}">Undo</button>` : ""}</p>
      <div class="t"><input id="n_title" placeholder="Add a task" autocomplete="off"><label>Due <input id="n_due" type="date"></label>
      <select id="n_project">${opt("", "", "Inbox (no project)")}${projs.map((x) => opt(x.id, "", x.name + (x.private ? " (private)" : ""))).join("")}</select>
      <select id="n_pri">${[0, 1, 2, 3].map((n) => opt(n, 0, PRI[n] ? PRI[n] + " priority" : "no priority")).join("")}</select>
      <select id="n_rep">${REP.map((r) => opt(r, "", r ? "repeats " + r : "no repeat")).join("")}</select>
      <label><input id="n_priv" type="checkbox"> Private</label> <button id="n_add">Add</button></div>
      ${groups.filter(([, l]) => l.length).map(([h, l]) => `<h2>${esc(h)} (${l.length})</h2>${l.map(row).join("")}`).join("") || '<p class="mut">Nothing open. Add a task above.</p>'}
      ${done.length ? `<h2>Done this week</h2>${done.map(doneRow).join("")}` : ""}
      <h2>Projects</h2>
      <div class="t"><textarea id="p_name" rows="1" placeholder="New project (paste a list: one per line, add (private) to hide one)"></textarea> <label><input id="p_priv" type="checkbox"> Private</label> <button id="p_add">Create</button></div>
      ${projs.map((x) => `<div class="t">${esc(x.name)} <label><input type="checkbox" data-pp="${x.id}" ${x.private ? "checked" : ""}> Private</label></div>`).join("")}`;
    const say = (m) => { const el = $("tmsg"); if (el) el.textContent = m; };
    const call = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) { say(error.message); return null; } return data ?? {}; };
    $("n_title").onkeydown = (e) => { if (e.key === "Enter") $("n_add").click(); };
    main.onclick = async (e) => {
      const d = e.target.dataset ?? {}, v = (id) => $(id)?.value;
      if (e.target.id === "n_add") {
        if (!v("n_title")?.trim()) return;
        const proj = v("n_project") || null;
        if (await call("owner_add_task", { p_title: v("n_title"), p_project: proj, p_due: v("n_due") || null, p_priority: Number(v("n_pri")), p_private: $("n_priv").checked,
          p_repeat: v("n_rep") || null, p_status: v("n_due") || proj ? "next" : "inbox" })) draw();
      } else if (d.c) { const r = await call("owner_complete_task", { p_id: d.c });
        if (r) { lastDone = { id: d.c, title: all.find((t) => t.id === d.c)?.title ?? "Task" }; draw(); }
      } else if (d.u) { if (await call("owner_undo_complete", { p_id: d.u })) { lastDone = null; draw(); }
      } else if (d.e !== undefined) { editing = d.e || null; draw();
      } else if (d.s) {
        if (await call("owner_update_task", { p_id: d.s, p_changes: { title: v("e_title"), details: v("e_details"), due: v("e_due") || "", project_id: v("e_project") || "",
          priority: Number(v("e_pri")), repeat: v("e_rep") || "", status: v("e_status"), private: $("e_priv").checked } })) { editing = null; draw(); }
      } else if (d.d) { if (await call("owner_update_task", { p_id: d.d, p_changes: { due: day(Number(d.n)) } })) { editing = null; draw(); }
      } else if (d.x) { if (await call("owner_update_task", { p_id: d.x, p_changes: { status: "dropped" } })) { editing = null; draw(); }
      } else if (d.pp !== undefined && e.target.type === "checkbox") { if (!(await call("owner_set_project_private", { p_id: d.pp, p_private: e.target.checked }))) e.target.checked = !e.target.checked;
      } else if (e.target.id === "p_add") {
        const lines = (v("p_name") ?? "").split("\n").map((x) => x.trim()).filter(Boolean); if (!lines.length) return;
        let made = 0;
        for (const line of lines) { const priv = /\(private\)\s*$/i.test(line) || $("p_priv").checked;
          if (await call("owner_add_project", { p_name: line.replace(/\s*\(private\)\s*$/i, ""), p_private: priv })) made++; else break; }
        if (made) draw(); }
    };
  } else if (view === "settings") {
    const T = window.QPtheme, hexOk = (v) => /^#[0-9a-f]{6}$/i.test(v);
    const seg = (items, cur, attr) => `<div class="seg" role="group">${items.map(([v, l]) => `<button ${attr}="${v}" aria-pressed="${cur === v}">${l}</button>`).join("")}</div>`;
    const draws = () => {
      const L = T.get(), sw = (c) => `<span class="sw"><i style="background:${c[0]};box-shadow:inset 0 0 0 1px rgba(128,128,128,.4)"></i><i style="background:${c[1]}"></i><i style="background:${c[2]}"></i></span>`;
      const dark = T.isDark();
      const cards = Object.entries(T.PALS).map(([k, p]) => `<button class="sch" data-scheme="${k}" aria-pressed="${L.scheme === k}">${sw(p[dark ? "dark" : "light"])}<b>${p.name}</b>${k === "inkblue" ? '<span class="mut">Default</span>' : ""}</button>`).join("")
        + `<button class="sch" data-scheme="custom" aria-pressed="${L.scheme === "custom"}">${sw([dark ? "#12151b" : "#f8f9fb", T.resolve(L, dark ? "dark" : "light").go, T.resolve(L, dark ? "dark" : "light").no])}<b>Custom</b><span class="mut">Pick your own</span></button>`;
      const row = (m, name) => { const r = T.resolve(L, m), c = L.custom[m];
        const note = (adj, ratio, what) => adj ? `<span class="warn">${what} was too faint to read (${ratio.toFixed(1)}:1), so it is shown a little ${m === "dark" ? "lighter" : "darker"}.</span>` : `<span class="mut">${what}: ${ratio.toFixed(1)}:1 contrast, readable.</span>`;
        return `<div class="t"><b>${name}</b>
          <div class="pick"><label>Go (buttons, links, done) <input type="color" data-c="${m}.go" value="${c.go}"></label>${note(r.goAdjusted, r.goRatio, "Go")}</div>
          <div class="pick"><label>No (refuse, blocked, warnings) <input type="color" data-c="${m}.no" value="${c.no}"></label>${note(r.noAdjusted, r.noRatio, "No")}</div></div>`; };
      main.innerHTML = `<h1>Settings</h1><h2>Appearance</h2>${seg([["auto", "Match device"], ["light", "Light"], ["dark", "Dark"]], L.mode, "data-mode")}
        <h2>Color scheme</h2><div class="schemes">${cards}</div>
        ${L.scheme === "custom" ? `<h2>Your colors</h2><p class="mut">Pick a Go and a No color for light mode and for dark mode. Backgrounds and text stay as they are, and a color that is hard to read is adjusted automatically.</p>${row("light", "Light mode")}${row("dark", "Dark mode")}<p><button data-reset="1">Back to Ink blue</button></p>` : ""}
        <h2>Holiday extras</h2><p class="mut">Bots wear a small festive extra (a hat, a scarf, hearts) around some dates, picked by the app from the calendar. Dates are for the northern hemisphere. Switch them all off, or just the ones you don't want.</p>${seg([["on", "On"], ["off", "Off"]], getP("holidays", "on"), "data-hol")}
        <div class="seg" role="group" aria-label="Which holidays">${Object.entries(FESTIVE).map(([k, f]) => `<button data-holk="${k}" aria-pressed="${!holOff().has(k)}">${f.name}</button>`).join("")}</div>
        <h2>Preview</h2><div class="t"><b>Pay the sample invoice</b><small>Asked by a demo bot</small><p><button data-a="1">Approve</button> <button data-a="0">Reject</button> <span class="pill">Go pill</span></p></div>
        <p class="mut" id="smsg">${window.__ownerSynced ? "Saved on this device and on your other devices." : "Saved on this device. Sign in as the owner to have it follow you to other devices."}</p>`;
    };
    // the rest of the page: how often projects start, usage, and Advanced (which holds the older limit cards). A database without the new functions keeps the old cards.
    const extras = async () => {
      if (!(await V.drawStarting(main, [drawDailyLimits, ...(DEMO ? [] : [drawLimits])]))) { main.insertAdjacentHTML("beforeend", '<p class="mut" id="startsoon">Simpler settings for how often projects start, with a usage screen, arrive with the next update.</p>'); await drawDailyLimits(main); if (!DEMO) await drawLimits(main); }
      if (SS) await SS.drawSettings(main, { reload: () => { view = "settings"; draw(); } });
      if (!DEMO) await drawRoleSettings(main, sb);
    };
    draws(); await extras();
    main.onclick = (e) => { const d = e.target.closest("button")?.dataset ?? {};
      if (d.hol) setP("holidays", d.hol); else if (d.holk) { const o = holOff(); o.has(d.holk) ? o.delete(d.holk) : o.add(d.holk); setP("holidays_off", [...o].join(",")); } else
      if (d.mode) T.set({ mode: d.mode }); else if (d.scheme) T.set({ scheme: d.scheme }); else if (d.reset) T.set({ scheme: "inkblue" }); else return; draws(); extras(); };
    main.oninput = (e) => { const c = e.target.dataset?.c; if (!c || !hexOk(e.target.value)) return;
      const [m, k] = c.split("."), L = T.get(); L.custom[m][k] = e.target.value; T.set({ custom: L.custom });
      const r = T.resolve(T.get(), m), el = e.target.closest(".pick").querySelector("span");
      const adj = k === "go" ? r.goAdjusted : r.noAdjusted, ratio = k === "go" ? r.goRatio : r.noRatio, what = k === "go" ? "Go" : "No";
      el.className = adj ? "warn" : "mut"; el.textContent = adj ? `${what} was too faint to read (${ratio.toFixed(1)}:1), so it is shown a little ${m === "dark" ? "lighter" : "darker"}.` : `${what}: ${ratio.toFixed(1)}:1 contrast, readable.`; };
  } else if (view === "about") {
    main.innerHTML = `<h1>Quorumplane</h1><p class="big" style="font-size:1.3rem">A shared task board and rules server that bots on any platform can work from, while you stay in charge.</p>
      <div class="t"><b>What you are looking at</b><div>An invented head of marketing at a small software startup. They are not a programmer, but they work every day with engineering, design and sales. Six bots on five platforms help: one scouts competitors, one analyses prices, one writes, one reviews, and a chief of staff keeps them on track. Work passes from bot to bot, and anything that spends money, sends a message or publishes waits for the owner. Everything is made up, and the dates move with today's date so it never looks stale.</div></div>
      <div class="t"><b>Where to look</b><div><b>Today</b> is the one-screen answer to "what needs me?". <b>Projects</b> shows work moving across a board, with the sprint and its reports. <b>Approvals</b> is where bots ask and you decide: the launch email, the blog post and a stock-footage purchase are waiting. <b>Team</b> shows who is working, on which platform, and who is paused. <b>Dashboards</b> shows what is stuck and how busy the week was.</div></div>
      <div class="t"><b>The few rules that matter</b><div>Bots propose and you approve. Anything that spends money, sends a message as you, or publishes needs your yes. One bot is the chief of staff and coordinates the others. Every action is written to an append-only activity log.</div></div>
      <div class="t"><b>Private items stay private</b><div>In the real app you can mark any task or project private. A private item is hidden from every bot, including the chief of staff, and from anyone who is not signed in. The check lives in the database, not in the screens. The demo has no database connection at all, so nothing here can leak; its one private item (Weekly review, under Private on the Tasks screen) is made up and only there to show the lock.</div></div>
      <div class="t"><b>View only</b><div>Buttons are switched off here. The real app is sign-in only. Colors and light or dark mode can be changed in Settings, and that works.</div></div>
      <p>Open source, public domain (Unlicense): <a href="https://github.com/rseitzberg/quorumplane" rel="noopener noreferrer">github.com/rseitzberg/quorumplane</a></p>`;
  } else if (view === "knowledge") {
    const ents = (cols) => sb.from("entries").select(cols).order("created_at", { ascending: false }).limit(100);
    let [er, pr] = await Promise.all([ents("id,project_id,kind,title,data,trust,bot,created_at,tags,checked_by,check_note"),
      sb.from("projects").select("id,name").order("name")]);
    if (er.error) er = await ents("id,project_id,kind,title,data,trust,bot,created_at,tags");   // a database without checks yet
    if (er.error) er = await ents("id,project_id,kind,title,data,trust,bot,created_at");   // a database without tags yet
    if (er.error || !(er.data ?? []).length) return stateMsg(main, er, "the knowledge base", "Nothing here yet. Entries appear when a bot files one (for example a job log after you say &ldquo;log it&rdquo; to your chief of staff), and you read them here.");
    const pn = Object.fromEntries((pr.data ?? []).map((p) => [p.id, p.name]));
    const kinds = [...new Set(er.data.map((x) => x.kind))];
    const card = (x) => recordRow(x, pn);
    const sel = (id, label, opts) => `<select id="${id}" aria-label="${label}"><option value="">${label}: any</option>${opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("")}</select> `;
    const tagsSel = (() => { const t = [...new Set(er.data.flatMap((x) => x.tags ?? []))].sort(); return t.length ? sel("kfg", "Tag", t.map((k) => [k, k])) : ""; })();
    const list = (rows) => rows.map((x) => card(x)).join("");
    const grouped = (rows) => [...new Set(rows.map((x) => x.kind))].map((k) => `<h2>${esc(plain(k))}</h2>` + list(rows.filter((x) => x.kind === k))).join("");
    main.innerHTML = `<p class="mut">Facts, decisions, lessons and templates the bots have filed. Open a record to read it. Nothing here needs you; the label shows whether another bot has checked it.</p>
      <p><input id="kq" type="search" placeholder="Search the knowledge base" aria-label="Search the knowledge base" style="width:100%;max-width:28rem" autocomplete="off"></p>
      <details id="kf" class="kfilters"><summary>Filters</summary><div class="kgrid">${sel("kfp", "Project", Object.entries(pn))}${sel("kfk", "Kind", kinds.map((k) => [k, k]))}${sel("kft", "Checked", [["bot_checked", "Checked by a bot"], ["unreviewed", "Not checked yet"], ["disputed", "Disputed"]])}${sel("kfb", "Bot", [...new Set(er.data.map((x) => x.bot))].map((k) => [k, who(k)]))}${sel("kfd", "When", [["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"], ["365", "Last year"]])}${tagsSel}</div></details><div id="kres">${grouped(er.data)}</div>`;
    let kt;
    const val = (id) => $(id)?.value ?? "";
    const run = () => { clearTimeout(kt); kt = setTimeout(async () => {
      const q = $("kq").value.trim(), f = { project_id: val("kfp"), kind: val("kfk"), trust: val("kft"), bot: val("kfb"), tag: val("kfg") }, days = val("kfd");
      const since = days ? Date.now() - Number(days) * 864e5 : 0;
      const keep = (x) => (!f.project_id || x.project_id === f.project_id) && (!f.kind || x.kind === f.kind) && (!f.trust || x.trust === f.trust) && (!f.bot || x.bot === f.bot) && (!f.tag || (x.tags ?? []).includes(f.tag)) && (!since || new Date(x.created_at) >= since);
      const filtered = !!(f.project_id || f.kind || f.trust || f.bot || f.tag || days);
      if (q.length < 2 && !filtered) { $("kres").innerHTML = grouped(er.data); return; }
      let rows;
      if (q.length < 2) rows = er.data.filter(keep);
      else {
        let qb = DEMO ? null : sb.from("entries").select("id,project_id,kind,title,data,trust,bot,created_at,tags").textSearch("search", q, { type: "websearch", config: "english" });
        if (qb) { for (const [c, v] of [["project_id", f.project_id], ["kind", f.kind], ["trust", f.trust], ["bot", f.bot]]) if (v) qb = qb.eq(c, v); if (f.tag) qb = qb.contains("tags", [f.tag]); if (days) qb = qb.gte("created_at", new Date(since).toISOString()); }
        const r = qb ? await qb.limit(50) : { error: true };
        if (r.error) { const w = q.toLowerCase().split(/\s+/); rows = er.data.filter((x) => keep(x) && w.every((t) => (x.title + " " + JSON.stringify(x.data)).toLowerCase().includes(t))); }   // demo, or a database without search yet
        else rows = [...r.data].sort((a, b) => (b.trust === "approved") - (a.trust === "approved"));
      }
      $("kres").innerHTML = rows.length ? list(rows) : `<p class="mut">Nothing matches${q ? ` &ldquo;${esc(q)}&rdquo;` : ""} with these filters. Search looks at titles and the text inside each record.</p>`;
    }, 300); };
    $("kq").oninput = run; $("kf").onchange = run;
  } else if (view === "approvals") {
    const r = await sb.from("proposals").select("id,bot,title,body,kind,preview_url,status,created_at,decided_at").order("created_at", { ascending: false }).limit(40);
    if (r.error || (!r.data.length && !(await isOwner()))) return stateMsg(main, r, "approvals", "");
    const done = r.data.filter((x) => x.status !== "pending");
    const card = (x) => proposalRow(x, true);
    const B = await loadBoard(DEMO || (await isOwner()));
    const caList = DEMO ? [] : await loadChiefAnswers();
    main.innerHTML = `${movedHtml()}${carriedHtml()}${boardHtml(B, { full: true })}${done.length ? `<h2>Decided</h2>${done.map(card).join("")}` : ""}${chiefAnswers(caList)}`;
    main.querySelectorAll("[data-lal]").forEach((bt) => { bt.onclick = async () => { await sb.rpc("owner_ack_limit_alert", { p_id: bt.dataset.lal }); draw(); refreshBadge(); }; });
    main.onclick = async (e) => {
      const ja = e.target.dataset?.ja;
      if (ja) {
        if (ja === "all") {
          let failed = 0; for (const q of Object.values(JOINS).filter((x) => !x.private_first)) if (await joinDecide(q.id, "approve", { name: q.bot_name, brief: q.brief })) failed++;
          if (failed) alert(`${failed} could not be approved automatically. Open each one and check its settings.`); draw(); return; }
        return; }
      const rv = e.target.dataset?.rv;
      if (rv) {
        const a = e.target.dataset.a; let c = null;
        if (a === "send_back") { c = prompt("What should the bot change? (optional; it sees this as a note on the task)", ""); if (c === null) return; }
        if (a === "reopen") { c = prompt("Why is it being reopened? (optional; the bot sees this as a note)", ""); if (c === null) return; }
        const { error } = await sb.rpc("owner_review_task", { p_id: rv, p_decision: a, p_comment: c || null });
        if (error?.message === "status_path_refused") movedOn(INFO["r" + rv]?.title, rv); else if (error) alert(error.message); else draw(); return; }
      if (e.target.dataset?.e) { const { error } = await sb.rpc("owner_set_entry_trust", { p_id: e.target.dataset.e, p_trust: "approved" }); if (error) alert(error.message); else draw(); return; }
      const id = e.target.dataset?.d; if (!id) return;
      const { error } = await sb.rpc("owner_decide_proposal", { p_id: id, p_approve: e.target.dataset.a === "1" });
      if (error) alert(error.message); else draw(); };
  } else if (view === "projects") {
    // A database from before the redesign: a plain list of projects and the connect text (no boards; those are on each project's page in the new screen)
    const pr = await sb.from("projects").select("id,name,state,goal").order("name");
    if (pr.error) return stateMsg(main, pr, "projects", "");
    main.innerHTML = await connectCard() + (pr.data.length ? pr.data.map((p) => `<div class="t"><b>${esc(p.name)}</b> <span class="pill">${esc(p.state)}</span><div class="mut">${esc(p.goal ?? "")}</div></div>`).join("") : '<p class="mut">No projects yet. Connect one above.</p>');
    wireConnect();
  } else if (view === "bots") {
    let r = await sb.from("bots").select("id,name,display_name,parent_bot,platform,platform_source,connection_name,created_at,role,paused,last_seen,doing_cap,lane_projects").order("name");
    if (r.error) r = await sb.from("bots").select("id,name,display_name,parent_bot,platform,role,paused,last_seen,doing_cap,lane_projects").order("name");
    const canName = !r.error;   // an older database has no display names yet: the screen still works, without Rename
    if (!canName) r = await sb.from("bots").select("id,name,platform,role,paused,last_seen,doing_cap,lane_projects").order("name");
    if (r.error || !r.data.length) { await stateMsg(main, r, "bots", "No team members yet. A bot joins the team the first time it connects: add the Quorumplane connector in the bot's app and approve it when asked."); return drawCapabilities(main); }
    const [held, pj] = await Promise.all([sb.from("tasks").select("claimed_by").eq("status", "doing"), sb.from("projects").select("id,name").order("name")]);
    const n = {}; (held.data ?? []).forEach((t) => (n[t.claimed_by] = (n[t.claimed_by] ?? 0) + 1));
    const pname = Object.fromEntries((pj.data ?? []).map((p) => [p.id, p.name]));
    const conn2 = await connectCard();
    main.innerHTML = `${conn2}<div class="tscroll"><table><tr><th>Bot</th><th>Role</th><th>Holding</th><th>Lane</th><th></th></tr>${r.data.map((b) =>
      `<tr><td><span class="dot ${b.paused ? "red" : b.last_seen && Date.now() - new Date(b.last_seen) < 3600e3 ? "green" : "grey"}" title="${b.paused ? "paused" : "last seen " + ago(b.last_seen)}"></span>${esc(b.display_name || b.name)}${canName ? ` <button class="mut" data-rename="${b.id}" data-cur="${esc(b.display_name || "")}" aria-label="Rename ${esc(b.display_name || b.name)}">Rename</button>` : ""}<div class="mut">${esc(b.platform)}${b.platform_source === "self_reported" ? " (self-reported)" : ""} · ${b.paused ? "paused" : b.last_seen ? ago(b.last_seen) : b.created_at ? `connected ${ago(b.created_at)}, never used` : "never used"}${b.parent_bot ? ` · project bot of ${esc((r.data.find((x) => x.id === b.parent_bot)?.display_name) || (r.data.find((x) => x.id === b.parent_bot)?.name) || "a connection")}` : ""}</div><small class="mut">id: ${esc(b.name)}${b.connection_name ? ` · registered as &ldquo;${esc(b.connection_name)}&rdquo;` : ""}</small></td>
       <td><select data-role="${b.id}">${["worker", "reviewer", "scout", ...(b.parent_bot ? ["observer"] : []), "chief_of_staff"].map((x) => `<option ${x === b.role ? "selected" : ""}>${x}</option>`).join("")}</select></td>
       <td>${n[b.name] ?? 0} / ${b.doing_cap}</td>
       <td>${(() => { const boxes = (pj.data ?? []).map((p) => `<label style="display:block"><input type="checkbox" data-lane="${b.id}" value="${p.id}" ${b.lane_projects.includes(p.id) ? "checked" : ""}> ${esc(p.name)}</label>`).join("") || "<span class=mut>no projects</span>";
          if ((pj.data ?? []).length <= 4) return boxes;
          const mine = (pj.data ?? []).filter((p) => b.lane_projects.includes(p.id)).map((p) => p.name);   // with many projects the lane folds to a summary
          return `<details><summary>${mine.length ? esc(mine.slice(0, 2).map((x) => (x.length > 16 ? x.slice(0, 15) + "…" : x)).join(", ")) + (mine.length > 2 ? ` +${mine.length - 2} more` : "") : "no projects"}</summary>${boxes}</details>`; })()}</td>
       <td><button data-pause="${b.id}" data-to="${!b.paused}">${b.paused ? "Resume" : "Pause"}</button>${!b.last_seen && b.role !== "chief_of_staff" && canName ? ` <button class="mut" data-remove="${b.id}" data-nm="${esc(b.display_name || b.name)}">Remove</button>` : ""}</td></tr>`).join("")}</table></div>
      <p class="mut">Changes save immediately and are logged as you.</p>
      ${canName && r.data.some((b) => !b.parent_bot && b.role !== "chief_of_staff") ? `<details class="t"><summary><b>Advanced: add a project bot by hand</b></summary>
        <p class="mut">Normally you do not need this: when a project joins (Connect a project or bot) its project bot is created for you.</p>
        <p class="mut">One connection (for example your claude.ai account) can serve several projects. Give each project its own named bot with its own lane; the project's instructions then say which one it acts as. Projects on one account share a sign-in, so this keeps work organised but is not a security wall between them.</p>
        <p><label>Connection <select id="sb_parent">${r.data.filter((b) => !b.parent_bot && b.role !== "chief_of_staff").map((b) => `<option value="${b.id}">${esc(b.display_name || b.name)}</option>`).join("")}</select></label></p>
        <p><label>Name <input id="sb_name" maxlength="40" placeholder="e.g. hvac-notebook" autocapitalize="none"></label></p>
        <p><label>Project <select id="sb_proj"><option value="">(none yet)</option>${(pj.data ?? []).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></label></p>
        <p><label>Role <select id="sb_role"><option>worker</option><option>reviewer</option><option>scout</option><option value="observer">observer (reads, never changes)</option></select></label></p>
        <button id="sb_add">Add</button> <span class="mut" id="sb_msg"></span></details>` : ""}`;
    wireConnect();
    const save = async (id, changes) => { const { error } = await sb.rpc("owner_update_bot", { p_target: id, p_changes: changes }); if (error) alert(error.message); else draw(); };
    main.onchange = (e) => { const d = e.target.dataset;
      if (d.role) save(d.role, { role: e.target.value });
      if (d.lane) save(d.lane, { lane_projects: [...main.querySelectorAll(`input[data-lane="${d.lane}"]:checked`)].map((i) => i.value) }); };
    if ($("sb_add")) $("sb_add").onclick = async () => {
      const proj = $("sb_proj").value;
      const { error } = await sb.rpc("owner_add_sub_bot", { p_parent: $("sb_parent").value, p_name: $("sb_name").value, p_role: $("sb_role").value, p_lane: proj ? [proj] : [] });
      const why = { name_taken: "That name is already used.", invalid_bot_name: "Use 1 to 40 letters, numbers, spaces, dots, dashes or underscores.", too_many_sub_bots: "A connection can have at most 40 project bots." };
      if (error) $("sb_msg").textContent = why[error.message] ?? "Not added: " + error.message; else draw();
    };
    if ($("toConnect")) $("toConnect").onclick = (e) => { e.preventDefault(); view = "projects"; nav(); draw(); };
    main.onclick = async (e) => { const d = e.target.dataset; if (d.pause) save(d.pause, { paused: d.to === "true" });
      if (d.remove && confirm(`Remove ${d.nm}? It has never been used. If that connection is still active it will appear again the next time it connects.`)) {
        const { error } = await sb.rpc("owner_remove_bot", { p_id: d.remove });
        if (error) alert(error.message === "bot_has_history" ? "This bot has history, so it can't be removed. Pause it instead." : error.message); else draw(); }
      if (d.rename) { const v = prompt("A name you will recognise (up to 40 characters). The bot's id stays the same.", d.cur); if (v && v.trim()) save(d.rename, { display_name: v.trim() }); } };
    drawCapabilities(main);
  } else if (view === "rules") {
    const r = await sb.rpc("owner_rules");
    if (r.error) return stateMsg(main, r, "rules", "");
    const LAB = RULE_LAB, lab = ruleName;
    const { docs, proposals } = r.data;
    const pj4 = await sb.from("projects").select("id,name").order("name");
    const withBrief = new Set(docs.filter((d) => d.key.startsWith("project:")).map((d) => d.key.slice(8)));
    const order = [...Object.keys(LAB).filter((k) => docs.some((d) => d.key === k)), ...docs.filter((d) => d.key.startsWith("guide:")).map((d) => d.key), ...docs.filter((d) => d.key.startsWith("project:")).map((d) => d.key)];
    const doc = (k) => docs.find((d) => d.key === k);
    main.innerHTML = `<p class="mut">These are the rules and project briefs your bots fetch at the start of every session. They are instructions to the bots, so only you can change them; bots can propose a change and you decide. Every bot can read the rules for every bot and its own role, and a project's bots read that project's brief, so keep secrets and private details out. Every change keeps a version you can go back to.</p>
      ${proposals.length ? `<h2 class="rc-h">Waiting for your approval (${proposals.length})</h2><p class="mut">A bot proposed ${proposals.length === 1 ? "a change to a rule" : "changes to rules"}. Nothing changes until you approve. Each one also shows on Today and in Approvals.</p>${proposals.map((q) => `<details class="t rc-card" data-rp="${q.id}" open><summary><b>Rule change: ${esc(lab(q.key, docs.find((d) => d.key === q.key)?.project))}</b> <span class="rtag">Waiting for your approval</span> <span class="mut">${who(q.bot)} · ${ago(q.created_at)}</span></summary>
        ${ruleWarn(q)}<div><span class="mut">Why:</span> ${esc(q.reason)}</div>${rulePast(q)}
        <h3 class="mut">What changes</h3>${ruleDiffHtml(q)}
        <details><summary class="mut">The current text (version ${q.current_version})</summary><pre style="white-space:pre-wrap">${esc(q.current_body ?? "(none yet)")}</pre></details>
        <p><label>Proposed text (you can edit it before approving)<textarea data-rpb rows="8" style="width:100%">${esc(q.body)}</textarea></label></p>
        <p><input data-rpn placeholder="${WHY_HINT}" aria-label="${WHY_HINT}" maxlength="300" style="width:100%"></p>
        <div><button data-rd="approve" data-id="${q.id}">Approve</button> <button data-rd="reject" data-id="${q.id}">Reject</button></div></details>`).join("")}` : ""}
      <h2>Current rules</h2>${order.map((k) => { const d = doc(k); return `<details class="t"><summary><b>${esc(lab(k, d.project))}</b> <span class="mut">version ${d.version} · ${d.changed_by === "seed" ? "default" : esc(d.changed_by)} · ${ago(d.at)}</span></summary>
        <p><textarea data-rb="${esc(k)}" rows="12" style="width:100%">${esc(d.body)}</textarea></p>
        <p><input data-rn="${esc(k)}" placeholder="Why this change? (optional, bots read it)" aria-label="Why this change? (optional, bots read it)" maxlength="300" style="width:100%;max-width:24rem"></p>
        <div><button data-rsave="${esc(k)}">Save as a new version</button> <button class="mut" data-rhist="${esc(k)}">History</button></div><div data-hist="${esc(k)}"></div></details>`; }).join("")}
      <details class="t"><summary><b>Add a project brief</b></summary><p class="mut">For a project that has none yet. Its project bot is served this at the start of every session.</p>
        <p><select id="nbp">${(pj4.data ?? []).filter((p) => !withBrief.has(p.id)).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></p>
        <p><textarea id="nbb" rows="8" style="width:100%" placeholder="Purpose, scope, project rules, links"></textarea></p><button id="nbs">Save brief</button> <span class="mut" id="nbm"></span></details>`;
    const why = { project_not_found: "That project no longer exists.", note_size: "The text must be 1 to 12000 characters.", rules_too_long: "With this change the rules would be longer than the 12000 characters allowed. Shorten the text here (or another rule), then approve again.", proposal_out_of_date: "The rules changed after this was proposed. Reject it and ask the bot to propose again.", already_decided: "Already decided." };
    main.onclick = async (e) => {
      const d = e.target.dataset ?? {};
      const go = async (fn, args, note) => { const { error } = await ruleCall(fn, args, note); if (error) alert(why[error.message] ?? error.message); else draw(); };
      if (d.rd) { const q = e.target.closest("[data-rp]"); return go("owner_decide_rule", { p_id: d.id, p_decision: d.rd, p_body: d.rd === "approve" ? q.querySelector("[data-rpb]").value : null }, q.querySelector("[data-rpn]").value); }
      if (d.rsave) return go("owner_set_rule", { p_key: d.rsave, p_body: main.querySelector(`[data-rb="${CSS.escape(d.rsave)}"]`).value, p_note: main.querySelector(`[data-rn="${CSS.escape(d.rsave)}"]`).value || null });
      if (d.rhist) { const [h, no] = await Promise.all([sb.rpc("owner_rule_history", { p_key: d.rhist }),
          sb.from("rule_proposals").select("*").eq("key", d.rhist).eq("status", "rejected").order("decided_at", { ascending: false }).limit(8)]);
        const box = main.querySelector(`[data-hist="${CSS.escape(d.rhist)}"]`), vs = h.data ?? [];
        // the note of the next version says why this one was replaced
        const gone = (i) => { const n = i > 0 ? vs[i - 1].note : null; return n && !/^(edited|default|added by owner)$/.test(n) ? n : null; };
        box.innerHTML = (vs.map((v, i) => `<details><summary class="mut">Version ${v.version} · ${v.changed_by === "seed" ? "default" : esc(v.changed_by)} · ${ago(v.at)}${v.note ? " · " + esc(v.note) : ""}</summary>${gone(i) ? `<p><b>Replaced because:</b> ${esc(gone(i))}</p>` : ""}${i ? `<p><input data-rrn placeholder="Why go back? (optional, bots read it)" aria-label="Why go back? (optional, bots read it)" maxlength="300" style="width:100%;max-width:24rem"></p><button data-rrest="${esc(d.rhist)}" data-v="${v.version}" class="mut">Go back to this version</button>` : ""}<pre style="white-space:pre-wrap">${esc(v.body)}</pre></details>`).join("") || '<p class="mut">No history.</p>')
          + ((no.data ?? []).length ? `<h3 class="mut">Turned down</h3>${no.data.map((q) => `<details><summary class="mut">${who(q.bot)} · ${ago(q.decided_at)} · ${esc(q.decision_note ?? "no reason written down")}</summary><p><span class="mut">The bot's reason:</span> ${esc(q.reason)}</p><pre style="white-space:pre-wrap">${esc(q.body)}</pre></details>`).join("")}` : ""); return; }
      if (d.rrest) return go("owner_restore_rule", { p_key: d.rrest, p_version: Number(d.v) }, e.target.closest("details").querySelector("[data-rrn]")?.value);
      if (e.target.id === "nbs") { const pid = $("nbp").value; if (!pid) { $("nbm").textContent = "Every project already has a brief."; return; } return go("owner_set_rule", { p_key: "project:" + pid, p_body: $("nbb").value, p_note: "added by owner" }); }
    };
  } else if (view === "dashboards") {
    const since = new Date(Date.now() - 14 * 864e5).toISOString();
    const [tk, ev, sp] = await Promise.all([
      sb.from("tasks").select("title,status,claimed_by,claim_expires,updated_at,project_id,sprint_id").neq("status", "dropped").limit(500),
      sb.from("events").select("actor,kind,at").gte("at", since).limit(2000),
      sb.from("sprints").select("id,goal,state,ends_at").eq("state", "active")]);
    if (tk.error) return stateMsg(main, tk, "the dashboard", "");
    const now = Date.now(), T = tk.data;
    const blocked = T.filter((t) => t.status === "blocked");
    const stale = T.filter((t) => t.status === "doing" && t.claim_expires && new Date(t.claim_expires) < now);
    const idle = T.filter((t) => ["next", "inbox"].includes(t.status) && now - new Date(t.updated_at) > 14 * 864e5);
    const by = {}; const wk = new Date(Date.now() - 7 * 864e5).toISOString();
    const perDay = Array.from({ length: 14 }, (_, i) => ({ d: new Date(Date.now() - (13 - i) * 864e5), n: 0, done: 0 }));
    (ev.data ?? []).forEach((e) => { const i = 13 - Math.floor((Date.now() - new Date(e.at)) / 864e5); if (perDay[i]) { perDay[i].n++; if (e.kind === "status" && e.payload?.result === "done") perDay[i].done++; } });
    const top = Math.max(1, ...perDay.map((x) => x.n));
    const bars = `<div class="bars" role="img" aria-label="Events per day, ${dshort(perDay[0].d)} to ${dshort(perDay[13].d)}: ${perDay.map((x) => x.n).join(", ")}">${perDay.map((x) => `<div class="dbar" title="${dshort(x.d)}: ${x.n} events, ${x.done} finished"><em>${x.n}</em><i style="height:${Math.round(x.n / top * 100)}%"></i><span>${x.d.toLocaleDateString(undefined, { weekday: "narrow" })}</span></div>`).join("")}</div>`;
    (ev.data ?? []).filter((e) => e.at >= wk).forEach((e) => { by[e.actor] = by[e.actor] ?? { n: 0, last: e.at }; by[e.actor].n++; if (e.at > by[e.actor].last) by[e.actor].last = e.at; });
    const list = (a) => a.map((t) => `<div class="t ${t.status === "blocked" ? "blocked" : ""}">${esc(t.title)}<small>${who(t.claimed_by)}</small></div>`).join("") || '<p class="mut">None.</p>';
    main.innerHTML = `<div id="planusage"></div><h2>Sprints</h2>${(sp.data ?? []).map((x) => { const ts = T.filter((t) => t.sprint_id === x.id), d = ts.filter((t) => t.status === "done").length;
        return `<div class="t"><b>${esc(x.goal)}</b><small>${d}/${ts.length} done · ends ${dshort(x.ends_at)}</small></div>`; }).join("") || '<p class="mut">No active sprint.</p>'}
      <h2>Events per day, last 14 days</h2>${bars}<p class="mut" style="font-size:.8rem;margin:.2rem 0 0">${dshort(perDay[0].d)} to ${dshort(perDay[13].d)}. The number above each bar is its count.</p>
      <h2>Blocked (${blocked.length})</h2>${list(blocked)}
      <h2>Picked up but not moving (${stale.length})</h2>${list(stale)}
      <h2>No movement in 14 days (${idle.length})</h2>${list(idle.slice(0, 15))}
      <h2>Activity per actor, last 7 days</h2>${Object.keys(by).length ? `<table><tr><th>Actor</th><th>Events</th><th>Last</th></tr>${Object.entries(by).sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `<tr><td>${who(k)}</td><td>${v.n}</td><td>${ago(v.last)}</td></tr>`).join("")}</table>` : '<p class="mut">No activity in the last 7 days.</p>'}`;
    await (await import("./usage.js")).drawPlanUsage($("planusage"), { sb, esc });
  } else {
    await (await import("./feed.js")).drawFeed(main, { sb, esc, who, ago, nice: V.nice, demo: DEMO, pref: (k, d) => { try { return localStorage.getItem("qp_" + k) ?? d; } catch { return d; } }, setPref: (k, v) => { try { localStorage.setItem("qp_" + k, v); } catch { /* private mode */ } }, names: NAMES, stateMsg, openInfo: feedInfo });
  }
}

// The look follows the owner across devices: saved to their account, loaded when they sign in.
async function syncLook() {
  try {
    const { data, error } = await sb.rpc("owner_get_prefs");
    if (error) return;               // not the owner: the look stays on this device
    window.__ownerSynced = true;
    const T = window.QPtheme;
    if (data && Object.keys(data).length) T.set(data, true);
    else if (!T.isDefault()) await sb.rpc("owner_set_prefs", { p_prefs: T.get() });
    let timer; T.onSave = (look) => { clearTimeout(timer); timer = setTimeout(async () => { await sb.rpc("owner_set_prefs", { p_prefs: look }); }, 600); };
  } catch { /* offline: keep the local look */ }
}

function drawSignin() {
  $("nav").innerHTML = ""; document.body.classList.add("signedout");
  $("main").innerHTML = `<div id="signin"><img src="icons/icon-192.png" alt="Quorumplane" width="96" height="96">
    <input id="e" type="email" placeholder="Email" autocomplete="username"><input id="p" type="password" placeholder="Password" autocomplete="current-password">
    <button id="go">Sign in</button><p class="mut" id="msg"></p>
    </div>`;
  $("go").onclick = async () => { const { error } = await sb.auth.signInWithPassword({ email: $("e").value, password: $("p").value });
    if (error) $("msg").textContent = error.message; else location.reload(); };
}
async function auth() {
  const { data: { session } } = await sb.auth.getSession();
  if (DEMO) { document.body.classList.remove("signedout"); $("who").textContent = "Public read-only demo with fictional data"; return session; }
  if (session && SS) {   // password accepted: does this account still owe the second step?
    const rq = (await sb.rpc("owner_second_step_state")).data;   // null for anyone who is not the owner
    const done = (o) => { if (o?.skip) sessionStorage.setItem("qp_skip_second", "1"); location.reload(); };
    const gate = (fnName) => { $("nav").innerHTML = ""; document.body.classList.add("signedout"); fnName($("main")); return null; };
    if (rq && !(rq.required === false && sessionStorage.getItem("qp_skip_second"))) {
      if (await SS.pendingChallenge()) return gate((el) => SS.drawChallenge(el, { required: rq.required, url, done }));
      if (rq.required && rq.aal !== "aal2" && !(await SS.keyCheckMode())) return gate((el) => SS.drawEnrollAfterRecovery(el, { done }));
    }
  }
  if (session) {
    document.body.classList.remove("signedout");
    $("who").textContent = session.user.email; $("who").title = session.user.email;
    $("login").innerHTML = `<button id="out">Sign out</button>`;
    $("out").onclick = async () => { await sb.auth.signOut({ scope: "local" }); location.reload(); };
  } else {
    drawSignin();
  }
  return session;
}
(async () => {
  shell();
  let session; try { session = await auth(); } catch { drawSignin(); return; }   // a failed check shows the sign-in form, never half an app
  if (!DEMO && !session) return;   // signed out: the sign-in form is all there is, and no data is requested
  if (!DEMO) await syncLook();
  { const r = await sb.rpc("owner_lists_overview", { p_hidden: false }); LISTS_OK = !(r.error && (r.error.code === "PGRST202" || /could not find the function|schema cache/i.test(r.error.message ?? "")));  }
  if (DEMO) ATTN = { today: "Something is waiting for your answer", approvals: "Something is waiting for your approval or answer", bots: "A bot has a usage warning" };   // the made-up demo has a proposal waiting and a usage warning
  parseHash(); if (!LISTS_OK && view === "lists") { view = "today"; history.replaceState(null, "", "#today"); } nav(); draw();
  // Installed copies can keep an old app.js. The publish step stamps each build; on opening, and each time the app
  // comes back to the front, compare with the published build and offer a refresh.
  const BUILD = "__BUILD__";
  const checkBuild = async () => {
    if (BUILD.startsWith("__") || $("newver")) return;
    try {
      const v = await (await fetch("version.json?t=" + Date.now(), { cache: "no-store" })).json();
      if (!v.build || v.build === BUILD) return;
      const bar = document.createElement("div"); bar.id = "newver"; bar.className = "t"; bar.setAttribute("role", "status");
      bar.innerHTML = `A new version is ready. <button id="newverB">Refresh</button>`;
      document.body.prepend(bar);
      $("newverB").onclick = async () => { await Promise.all(["app.js", "index.html", "theme.js", "theme.css"].map((f) => fetch(f, { cache: "reload" }).catch(() => {}))); location.reload(); };
    } catch { /* offline: try again next time */ }
  };
  checkBuild(); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkBuild(); });
  // Finished work changes hands while the screen is open (the chief signs it off). Every two minutes, and on coming back
  // to the front, look again; redraw only if the list changed, and stay where the reader was.
  if (!DEMO) import("./live.js").then(({ poll }) => poll(async () => {
    if (!["today", "approvals"].includes(view) || !(await isOwner())) return;
    const before = reviewSig; await reviewNow();
    if (reviewSig === before) return;
    const y = scrollY; await draw(); scrollTo(0, y); refreshBadge();
  }, 120000, () => true));
  // Coming back to the front after a minute or more away: re-read Today, Approvals, Inbox and Activity so they are not stale.
  // Only when it cannot disturb anything (scrolled to the top, no sheet open, no text box in use; rules in live.js).
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "hidden") return void (hiddenAt = Date.now());
    const away = hiddenAt ? Date.now() - hiddenAt : 0; hiddenAt = 0;
    if (away > 60000 && ["today", "approvals", "inbox", "activity"].includes(view) && scrollY < 30 && (await import("./live.js")).idle()) draw();
  });
  if (!DEMO && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();

// ---- Capabilities: what each bot or chat says it can do, as unconfirmed claims. Upgrades are shown apart.
const STATUS = { claimed: "claimed by the bot", documented: "documented (has a link)", unsure: "unsure", proven: "proven by a test task", disputed: "disputed" };
const safeUrl = (u) => (/^https:\/\//.test(u ?? "") ? u : null);
// Projects untouched for a while that still have unfinished tasks (owner only; hides itself on an older database).
let CONNECT_TEXT = "", CONNECT_SHORT = "";
// The permanent texts to paste. One file each (connect-text.txt, connect-text-short.txt) feeds this screen and docs/CLAUDE_PROJECTS.md.
async function connectTexts() {   // the two permanent texts; empty when they cannot be fetched (the demo)
  if (DEMO) return {};
  try {
    CONNECT_TEXT = (await (await fetch("connect-text.txt", { cache: "no-store" })).text()).trim();
    CONNECT_SHORT = (await (await fetch("connect-text-short.txt", { cache: "no-store" })).text()).trim();
  } catch { return {}; }
  return { long: CONNECT_TEXT, short: CONNECT_SHORT };
}
async function connectCard() {
  await connectTexts();
  if (!CONNECT_TEXT) return "";
  return `<div class="t" id="connect"><h2>Connect a project or bot</h2>
    <p class="mut">Two setup texts below. To ask a bot what it can do, open the bot on the Team page: that is a different text.</p>
    <h3>A Claude project (shares one connection)</h3>
    <ol><li>Tap <b>Copy</b> and paste the text at the top of the Claude project's instructions and keep what is already there for now (the project needs it to write its brief). The text is the same for every project and never needs updating.</li>
    <li>Open a chat in that project and say "start". It sends a short brief taken from its old instructions and asks to join.</li>
    <li>Come back to <b>Approvals</b>, read and edit the brief under <b>Projects asking to join</b>, and tap <b>Approve</b>. Delete the project's old instructions only after that.</li></ol>
    <p><button data-copy="long">Copy the project text</button> <span class="mut" data-msg="long"></span></p>
    <details><summary class="mut">Show the text</summary><pre style="white-space:pre-wrap">${esc(CONNECT_TEXT)}</pre></details>
    ${CONNECT_SHORT ? `<h3>A bot with its own connection, such as Grok</h3>
    <p class="mut">Short on purpose: some apps cut long instructions. It needs no joining step; the rest comes from Quorumplane.</p>
    <p><button data-copy="short">Copy the short text</button> <span class="mut" data-msg="short"></span></p>
    <details><summary class="mut">Show the text</summary><pre style="white-space:pre-wrap">${esc(CONNECT_SHORT)}</pre></details>` : ""}</div>`;
}
function wireConnect() {
  document.querySelectorAll("#connect [data-copy]").forEach((b) => {
    b.onclick = async () => {
      const k = b.dataset.copy, text = k === "short" ? CONNECT_SHORT : CONNECT_TEXT, msg = document.querySelector(`#connect [data-msg="${k}"]`);
      try { await navigator.clipboard.writeText(text); msg.textContent = "Copied."; }
      catch { const det = b.closest("p").nextElementSibling; det.open = true; const r = document.createRange(); r.selectNodeContents(det.querySelector("pre")); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); msg.textContent = "Selected: copy it with your phone's Copy."; }
    };
  });
}
// "Waiting on": everything that waits on something, grouped by who it waits on. Hidden on a database without the function yet.
// One waiting thing: the row opens it, with what it waits on, a place to write to the bot, and its answers.
const WAITS = {};
const waitAge = (i) => (i.days === 0 ? "since today" : i.days === 1 ? "1 day" : i.days + " days");
function waitRow(i, kind) {
  WAITS[i.task_id] = { ...i, kind };
  const what = i.no_reason ? "Has not said what it waits on." : esc(i.waiting_on ?? "");
  return `<div class="wrow2"><button class="rt" data-wait="${esc(i.task_id)}"><b>${esc(i.title)}</b><small>${kind === "owner" ? "Waiting for you · " : ""}${esc(i.project ?? "No project")} · ${what} · ${waitAge(i)}</small></button><button class="info" data-wait="${esc(i.task_id)}" aria-label="Details">i</button></div>`;
}
const WAIT_HELP = { project: "Another project has to finish something first.", person: "Someone outside has to reply. You can tell the bot here what they said.",
  date: "Nothing to do until that date.", none: "The bot has not said what it waits on. You can ask it here." };
// "Done, carry on" arrives with a release, so the button shows only once the database has it: asking about no task says which.
let CARRY = null, carried = null;
async function carrySupported() {
  if (CARRY === null) { const r = await sb.rpc("owner_carry_on", { p_task: "00000000-0000-0000-0000-000000000000" }); CARRY = r.error?.message === "task_not_found"; }
  return CARRY;
}
const carriedHtml = () => (carried && carried.until > Date.now() ? `<p class="mut" role="status" data-carried>✓ ${esc(carried.text)}</p>` : "");
document.addEventListener("click", async (ev) => {
  const btn = ev.target.closest?.("[data-wdone]"); if (!btn) return;
  const id = btn.dataset.wdone, note = btn.closest(".sheet")?.querySelector("textarea")?.value.trim();
  btn.disabled = true;
  const r = await sb.rpc("owner_carry_on", note ? { p_task: id, p_note: note } : { p_task: id });
  if (r.error && r.error.message !== "status_path_refused") { btn.disabled = false; return void alert("Could not do that: " + r.error.message); }
  const title = WAITS[id]?.title ?? "That one";
  carried = { text: r.error ? `“${title}” had already moved on.` : r.data?.bot ? `“${title}” is back with ${who(r.data.bot)} to carry on.` : `“${title}” is ready to be picked up again.`, until: Date.now() + 6e4 };
  closeSheet(); draw(); refreshBadge();
});
async function openWait(id) {
  const i = WAITS[id]; if (!i) return;
  const [ev, bots] = await Promise.all([sb.from("events").select("id,actor,kind,payload").eq("task_id", id).order("id", { ascending: false }).limit(60), sb.from("bots").select("name")]);
  const known = new Set((bots.data ?? []).map((b) => b.name)), posts = (ev.data ?? []).filter((e) => known.has(e.actor)), post = posts[0];
  const cr = post ? await sb.rpc("owner_comments", { p_events: posts.map((e) => e.id) }) : { data: [] };
  const bot = post ? who(post.actor) : "";
  const note = posts.find((e) => e.kind === "note" && /^\s*waiting on:/i.test(e.payload?.text ?? ""))?.payload.text;
  const said = note ? `<div class="pre">${linkify(note)}</div>`
    : `<p><b>Waiting on:</b> ${i.no_reason ? "Has not said." : esc(i.waiting_on ?? "")}</p>${i.next ? `<p><b>Next:</b> ${esc(i.next)}</p>` : ""}`;
  const state = (c) => c.state === "replied" ? `${bot} replied` : c.state === "handed" ? `Passed to ${who(c.handed_to)}` : c.state === "seen" ? `Seen by ${bot}` : `Sent · waiting for ${bot}`;
  const talk = (cr.data ?? []).map((c) => `<div class="wmsg${c.author === "owner" ? " you" : ""}"><small>${c.author === "owner" ? "You" : who(c.author)} · ${ago(c.at)}</small><p>${esc(c.text)}</p>${c.author === "owner" ? `<small>${state(c)}</small>` : ""}</div>`).join("");
  const done = i.kind === "owner" && await carrySupported() ? `<button type="button" data-wdone="${esc(id)}">Done, carry on</button>` : "";
  INFO["w" + id] = { title: i.title, html: `<p class="mut">${esc(i.project ?? "No project")} · ${waitAge(i)}${bot ? " · " + bot : ""}</p>${said}${WAIT_HELP[i.kind] ? `<p class="mut">${WAIT_HELP[i.kind]}</p>` : ""}${talk}${post
      ? `<form class="wform" data-wreply="${post.id}" data-wid="${esc(id)}"><textarea rows="2" maxlength="1000" placeholder="Reply, or ask ${bot} what this means" aria-label="Write to ${bot}"></textarea><div class="acts">${done}<button type="submit" class="yes">Send</button></div></form>`
      : i.project_id ? `<div class="acts">${done}<button class="yes" data-goto="projects/${esc(i.project_id)}">Open the project</button></div>` : ""}` };
  openSheet("w" + id);
}
document.addEventListener("submit", async (ev) => {
  const form = ev.target.closest?.("[data-wreply]"); if (!form) return; ev.preventDefault();
  const box = form.querySelector("textarea"), text = box.value.trim(); if (!text) return;
  box.disabled = true;
  const r = await sb.rpc("owner_add_comment", { p_event: Number(form.dataset.wreply), p_text: text });
  if (r.error) { box.disabled = false; return void alert("Could not send it: " + r.error.message); }
  openWait(form.dataset.wid);
});
async function drawWaiting(main, B) {
  const d = B?.W;
  if (!d?.groups) return;
  const G = [["project", "On another project"], ["person", "On someone else"], ["date", "On a date"], ["none", "No reason given yet"]];
  const total = G.reduce((n, [k]) => n + (d.groups[k] ?? []).length, 0);
  const panel = main.querySelector('[data-sec="waiting"]'), tabBtn = main.querySelector('[data-ttab="waiting"]'); if (!panel || !total) return;
  const box = document.createElement("details"); box.className = "waiting"; box.open = true;
  box.innerHTML = `<summary class="hd q"><span aria-hidden="true">⏳</span><span>Waiting on others</span><span class="n">${total}</span></summary>${G.filter(([k]) => (d.groups[k] ?? []).length).map(([k, t]) => `<h3>${t} (${d.groups[k].length})</h3>${d.groups[k].map((i) => waitRow(i, k)).join("")}`).join("")}`;
  panel.prepend(box);
  tabBtn?.querySelector(".n")?.remove();
  tabBtn?.insertAdjacentHTML("beforeend", tabBadge(total));
  tabBtn?.setAttribute("aria-label", tabName("Waiting on others", total));
}
async function drawQuiet(main) {
  const r = await sb.rpc("owner_quiet_projects");
  if (r.error || !r.data?.length) return;
  const box = document.createElement("div");
  box.innerHTML = `<h2>Quiet projects (${r.data.length})</h2>${r.data.map((q) => `<div class="t"><b>${esc(q.name)}</b><small>${q.days_quiet} days without movement · ${q.open_tasks} unfinished task${q.open_tasks === 1 ? "" : "s"} · ${esc(q.state)}</small></div>`).join("")}`;
  (main.querySelector('[data-sec="waiting"]') ?? main).appendChild(box);
}

// How much the bots may add in a day: new tasks, knowledge entries and requests to Robert, each per bot and shared by
// all the bots on one connection. Hidden on a database that does not have the limits functions yet.
async function drawDailyLimits(main) {
  const r = await sb.rpc("owner_get_daily_limits");
  if (r.error || !r.data?.tasks) return;
  const box = document.createElement("div"); main.appendChild(box);
  const ROWS = [["tasks", "New tasks", "Tasks a bot creates for any project."], ["entries", "Knowledge entries", "Facts, decisions and lessons bots file."], ["requests", "Requests to you", "Questions and approvals that reach Today."]];
  const row = ([k, t, sub]) => { const d = r.data[k], used = d.used_today ?? 0, pct = Math.min(100, Math.round(100 * used / Math.max(1, d.shared)));
    return `<div class="lim"><h3>${t}</h3><p class="u">${sub}</p><div class="meter" role="img" aria-label="${used} of ${d.shared} used today"><i class="${pct >= 75 ? "hi" : ""}" style="width:${pct}%"></i></div>
      <p class="u" style="margin:0 0 .5rem">Today: <b>${used} of ${d.shared}</b> used by all bots on this connection</p>
      <div class="two2"><label>Each bot, per day<input type="number" inputmode="numeric" min="1" max="200" data-dl="${k}_per_bot" value="${d.per_bot}"></label><label>All bots on one connection, per day<input type="number" inputmode="numeric" min="1" max="500" data-dl="${k}_shared" value="${d.shared}"></label></div></div>`; };
  box.innerHTML = `<h2>What each bot may add in a day</h2><p class="mut">These numbers count when "Limit what bots add" is switched on. A bot that reaches its limit is told to try again tomorrow. Your chief of staff has its own higher number on the Team page.</p>${ROWS.map(row).join("")}

    <div class="acts"><button class="yes" data-dlsave>Save limits</button></div><p class="mut" data-dlmsg role="status" style="font-size:.85rem">Changes apply right away. Nothing already added is removed.</p>`;
  box.onclick = async (e) => {
    if (!e.target.closest("[data-dlsave]")) return;
    const v = (n) => Number(box.querySelector(`[data-dl=${n}]`).value);
    const a = { p_tasks_per_bot: v("tasks_per_bot"), p_tasks_shared: v("tasks_shared"), p_entries_per_bot: v("entries_per_bot"), p_entries_shared: v("entries_shared"), p_requests_per_bot: v("requests_per_bot"), p_requests_shared: v("requests_shared") };
    const msg = box.querySelector("[data-dlmsg]");
    for (const [k, n] of [["tasks", "New tasks"], ["entries", "Knowledge entries"], ["requests", "Requests to you"]]) {
      const per = a[`p_${k}_per_bot`], sh = a[`p_${k}_shared`];
      if (!(per >= 1 && per <= 200) || !(sh >= 1 && sh <= 500)) return void (msg.textContent = `${n}: use 1 to 200 for each bot and 1 to 500 for all bots.`);
      if (per > sh) return void (msg.textContent = `${n}: one bot cannot be allowed more than all the bots together.`);
    }
    const w = await sb.rpc("owner_set_daily_limits", a);
    msg.textContent = w.error ? "Not saved. " + (w.error.message === "not_owner" ? "Sign in as the owner." : "Check the numbers and try again.") : "Saved. The new limits apply right away.";
  };
}

// The two numbers Robert can change: when a project counts as quiet, and the weekly cap on open projects.
async function drawLimits(main) {
  const r = await sb.rpc("owner_get_limits");
  if (r.error || !r.data) return;
  const box = document.createElement("div"); main.appendChild(box);
  box.innerHTML = `<h2>Reminders and weekly cap</h2><div class="t"><p><label>Remind me about a project with unfinished tasks after <input id="lim_q" type="number" min="1" max="365" style="width:4.5em" value="${r.data.quiet_days}"> days without movement</label></p>
    <p><label>When the starts limit is on, each open project may start <input id="lim_c" type="number" min="0" max="100" style="width:4.5em" value="${r.data.open_cap}"> background tasks a week (outside a sprint; focus projects have no cap)</label></p>
    <button id="lim_s">Save</button> <span class="mut" id="lim_m"></span>
    <p class="mut">Starting figures from the design (14 days, 5 a week). A single project can have its own cap on the Projects screen.</p></div>`;
  $("lim_s").onclick = async () => {
    const { error } = await sb.rpc("owner_set_limits", { p_quiet_days: Number($("lim_q").value), p_open_cap: Number($("lim_c").value) });
    $("lim_m").textContent = error ? "Not saved: use 1 to 365 days and 0 to 100 tasks." : "Saved.";
  };
}

async function drawCapabilities(main) {
  const box = document.createElement("div"); box.className = "cap"; main.appendChild(box);
  const r = await sb.rpc("owner_capabilities");
  if (r.error) return box.remove();
  const { prompt, status, subjects } = r.data;
  const due = (status ?? []).filter((x) => x.due);
  const card = (c) => {
    const st = (status ?? []).find((x) => x.subject === c.subject) ?? {};
    const items = Object.values(c.items).map((it) => `<div class="row"><b>${esc(it.label)} <span class="badge ${esc(it.status)}">${esc(STATUS[it.status] ?? it.status)}</span></b>
      <div class="val">${esc(it.value)}</div>${it.dispute ? `<div class="val"><b>Disputed by ${esc(it.dispute.by)}:</b> ${esc(it.dispute.note)}</div>${safeUrl(it.dispute.source) ? `<a href="${esc(it.dispute.source)}" target="_blank" rel="noopener noreferrer">${esc(it.dispute.source)}</a>` : ""}` : ""}${safeUrl(it.source) ? `<a href="${esc(it.source)}" target="_blank" rel="noopener noreferrer">${esc(it.source)}</a>` : ""}</div>`).join("");
    const up = c.upgrade_options;
    return `<details class="t"><summary><b>${who(c.subject)}</b> <span class="mut">${esc(c.header?.platform ?? "")} ${esc(c.header?.model ?? "")} · ${esc(c.header?.plan ?? "plan not given")} · reported ${ago(c.filed_at)}</span>
      ${st.due ? '<span class="badge due">report due</span>' : ""}</summary>
      <p class="mut">These are claims from the bot or the chat, not confirmed facts. Only "proven" has been tested.</p>${items}
      ${(c.changes ?? []).length ? `<h2>Changed since the last report</h2>${c.changes.map((x) => `<div class="row"><b>${esc(x.item)}</b><div class="val">was: ${esc(x.was ?? "not given")}\nnow: ${esc(x.now)}</div></div>`).join("")}` : ""}
      ${up ? `<h2>Upgrade options (not in the current plan; never used for routing)</h2><div class="row"><div class="val">${esc(up.value)}</div>${safeUrl(up.source) ? `<a href="${esc(up.source)}" target="_blank" rel="noopener noreferrer">${esc(up.source)}</a>` : ""}</div>` : ""}</details>`;
  };
  box.innerHTML = `<h2>Ask a bot what it can do</h2>
    <p class="mut">Not the project setup text. This is a question to paste into a bot's own chat; its answer is filed here as a capability report.</p>
    ${due.length ? `<p class="mut">Due for a report (30 days): ${due.map((x) => who(x.subject)).join(", ")}</p>` : '<p class="mut">No reports are due.</p>'}
    ${subjects.map(card).join("") || '<p class="mut">No reports yet. Copy the prompt below into a chat, then file its answer.</p>'}
    <details class="t"><summary><b>Copy the question to paste into a bot's chat</b></summary>
      <textarea readonly id="cap_prompt">${esc(prompt)}</textarea><button id="cap_copy">Copy prompt</button> <span class="mut" id="cap_copied"></span></details>
    <details class="t"><summary><b>File a pasted report</b></summary>
      <input type="text" id="cap_subject" maxlength="80" placeholder="Name of the chat or bot, e.g. ChatGPT Plus chat" aria-label="Name of the chat or bot">
      <textarea id="cap_text" placeholder="Paste the whole answer here, starting with CAPABILITY REPORT" aria-label="Pasted report"></textarea>
      <button id="cap_file">File report</button> <span class="mut" id="cap_msg"></span></details>`;
  box.querySelector("#cap_copy").onclick = async () => { const ta = box.querySelector("#cap_prompt"); ta.select();
    try { await navigator.clipboard.writeText(prompt); } catch { document.execCommand("copy"); }
    box.querySelector("#cap_copied").textContent = "Copied"; };
  box.querySelector("#cap_file").onclick = async () => {
    const msg = box.querySelector("#cap_msg"); msg.textContent = "Filing...";
    const { data, error } = await sb.rpc("owner_file_capability_report", { p_subject: box.querySelector("#cap_subject").value, p_report: box.querySelector("#cap_text").value });
    if (error) { msg.textContent = { report_not_recognised: "That does not look like the report. Paste the whole answer, starting with CAPABILITY REPORT.", subject_invalid: "Give the chat a name (not about recovery)." }[error.message] ?? error.message; return; }
    msg.textContent = `Filed. ${data.items_read} items read.`; draw();
  };
}
