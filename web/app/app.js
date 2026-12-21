// Monitoring screen. Every query draws as soon as it returns. Uses the project's public URL and
// publishable key. Two modes (set in config.js): "app" shows only a sign-in screen to anyone
// who is not signed in; "demo" is the separate public read-only demo and never offers sign-in.
const CONF = window.QP ?? { mode: "app", defaultProject: "demo" };
const DEMO = CONF.mode === "demo";
const { createClient } = window.supabase;
const PROJECTS = {
  demo: ["https://tjyhrwoqlwvnmgggckqd.supabase.co", "sb_publishable_z3DPw4_lxLtSmxI88DEfRg_1W7PUOvE"],
  personal: ["https://grwryedteipeouqeiqho.supabase.co", "sb_publishable_JCP1FQexcjDoCGLp7g7vTA_2-jZoZqd"],
};
const which = DEMO ? "demo" : (new URLSearchParams(location.search).get("project") ?? CONF.defaultProject);
const [url, key] = PROJECTS[which] ?? PROJECTS.demo;
const sb = createClient(url, key);
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const ago = (t) => { if (!t) return "never"; const m = Math.round((Date.now() - new Date(t)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const COLS = ["inbox", "next", "doing", "review", "done"];
let view = DEMO ? "projects" : "today";

function nav() {
  $("nav").innerHTML = (DEMO ? ["projects", "dashboards"] : ["today", "projects", "approvals", "bots", "dashboards", "activity"]).map((v) =>
    `<button data-v="${v}" aria-current="${v === view}">${v[0].toUpperCase() + v.slice(1)}</button>`).join("");
  $("nav").onclick = (e) => { const v = e.target.dataset?.v; if (v) { view = v; nav(); draw(); } };
}

async function draw() {
  const main = $("main");
  main.innerHTML = `<p class="mut">Loading…</p>`; main.onclick = null; main.onchange = null;
  if (view === "today") {
    const [pp, rv, me, io, br] = await Promise.all([
      sb.from("proposals").select("id").eq("status", "pending"),
      sb.from("tasks").select("title,claimed_by,project_id").eq("status", "review"),
      sb.from("tasks").select("title,status,place,minutes,energy,needs_human").eq("level", "personal").not("status", "in", "(done,dropped,someday)").order("updated_at", { ascending: false }).limit(30),
      sb.rpc("is_owner"), sb.from("daily_briefs").select("day,bot,body").order("day", { ascending: false }).limit(1)]);
    const owner = !pp.error && io.data === true;
    const vapid = (CONF.vapid ?? {})[which];
    const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
    const why = !owner ? "You are not signed in as the owner of this project, so notifications are not offered."
      : !vapid ? `No notification key is set up for the "${which}" project yet.`
      : !("serviceWorker" in navigator) ? "This browser cannot run the background part that notifications need. Lockdown Mode on iPhone is a likely cause; the owner's alerts can come another way."
      : !("PushManager" in window) ? (/iPhone|iPad/.test(navigator.userAgent) && !standalone
        ? "Open the app from its Home Screen icon, not from Safari. iPhone only allows notifications there (needs iOS 16.4 or newer)."
        : "This browser does not support phone notifications. On iPhone you need iOS 16.4 or newer, opened from the Home Screen icon.")
      : "";
    const pushOk = why === "";
    const need = (owner ? pp.data.length : 0) + (rv.data ?? []).length + (me.data ?? []).filter((t) => t.needs_human).length;
    main.innerHTML = `<div class="big">${need === 0 ? "Nothing needs you" : need === 1 ? "1 thing needs you" : `${need} things need you`}</div>${pushOk ? `<p><button id="push">Turn on phone notifications</button> <span class="mut" id="pushmsg"></span></p>` : `<p class="mut">Notifications are off: ${esc(why)}</p>`}${(br.data ?? [])[0] ? `<h2>Daily brief · ${esc(br.data[0].day)}</h2><div class="t" style="white-space:pre-wrap">${esc(br.data[0].body)}<small>${esc(br.data[0].bot)}</small></div>` : ""}<h2>Waiting on you</h2>
      <p>${owner ? `<b>${pp.data.length}</b> proposal(s) to decide` : '<span class="mut">Sign in as the owner to see proposals.</span>'}</p>
      <h2>In review (${(rv.data ?? []).length})</h2>${(rv.data ?? []).map((t) => `<div class="t">${esc(t.title)}<small>${esc(t.claimed_by ?? "")}</small></div>`).join("") || '<p class="mut">Nothing in review.</p>'}
      <h2>Your tasks</h2>${(me.data ?? []).map((t) => `<div class="t"><b>${esc(t.title)}</b><small>${esc(t.status)}${t.minutes ? ` · ${t.minutes} min` : ""}${t.place ? ` · ${esc(t.place)}` : ""}${t.energy ? ` · ${esc(t.energy)} energy` : ""}</small></div>`).join("") || '<p class="mut">No personal tasks.</p>'}`;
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
  } else if (view === "approvals") {
    const r = await sb.from("proposals").select("id,bot,title,body,kind,preview_url,status,created_at,decided_at").order("created_at", { ascending: false }).limit(40);
    if (r.error) return (main.innerHTML = `<p class="mut">Approvals are visible after you sign in as the owner.</p>`);
    const pend = r.data.filter((x) => x.status === "pending"), done = r.data.filter((x) => x.status !== "pending");
    const card = (x) => `<div class="t"><b>${esc(x.title)}</b> <span class="pill">${esc(x.kind)}</span><small>${esc(x.bot)} · ${ago(x.created_at)}</small>
      <div>${esc(x.body)}</div>${x.preview_url ? `<div><a href="${esc(x.preview_url)}" rel="noopener noreferrer" target="_blank">Preview</a></div>` : ""}
      ${x.status === "pending" ? `<div><button data-d="${x.id}" data-a="1">Approve</button> <button data-d="${x.id}" data-a="0">Reject</button></div>` : `<small>${esc(x.status)} ${ago(x.decided_at)}</small>`}</div>`;
    const en = await sb.from("entries").select("id,kind,title,data,bot,created_at").eq("trust", "unreviewed").order("created_at", { ascending: false }).limit(20);
    const ecard = (x) => `<div class="t"><b>${esc(x.title)}</b> <span class="pill">${esc(x.kind)}</span><small>${esc(x.bot)} · ${ago(x.created_at)}</small>
      <div style="white-space:pre-wrap">${esc(Object.entries(x.data).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n"))}</div>
      <div><button data-e="${x.id}">Confirm</button></div></div>`;
    main.innerHTML = `<h2>To decide (${pend.length})</h2>${pend.map(card).join("") || '<p class="mut">Nothing waiting.</p>'}${(en.data ?? []).length ? `<h2>Records to confirm (${en.data.length})</h2>${en.data.map(ecard).join("")}` : ""}<h2>Decided</h2>${done.map(card).join("")}`;
    main.onclick = async (e) => {
      if (e.target.dataset?.e) { const { error } = await sb.rpc("owner_set_entry_trust", { p_id: e.target.dataset.e, p_trust: "approved" }); if (error) alert(error.message); else draw(); return; }
      const id = e.target.dataset?.d; if (!id) return;
      const { error } = await sb.rpc("owner_decide_proposal", { p_id: id, p_approve: e.target.dataset.a === "1" });
      if (error) alert(error.message); else draw(); };
  } else if (view === "projects") {
    const pq = sb.from("projects").select("id,name,state,goal").order("name");
    const tq = sb.from("tasks").select("id,project_id,title,status,claimed_by,claim_expires,owner,level,sprint_id").neq("status", "dropped").order("updated_at", { ascending: false }).limit(300);
    const [pr, tr, sp, rp] = await Promise.all([pq, tq, sb.from("sprints").select("id,project_id,goal,ends_at,state").eq("state", "active"),
      sb.from("sprint_reports").select("sprint_id,bot,done,not_done,blocked,learned,proposed_next")]);
    if (pr.error || tr.error) return (main.innerHTML = `<p class="mut">Nothing to show. Sign in if this project is private.</p>`);
    if (!pr.data.length) return (main.innerHTML = `<p class="mut">Nothing to show. Sign in if this project is private.</p>`);
    main.innerHTML = pr.data.map((p) => {
      const ts = tr.data.filter((t) => t.project_id === p.id);
      const done = ts.filter((t) => t.status === "done").length;
      const blocked = ts.filter((t) => t.status === "blocked");
      const sprint = (sp.data ?? []).find((x) => x.project_id === p.id);
      const sts = sprint ? ts.filter((t) => t.sprint_id === sprint.id) : [];
      const reps = sprint ? (rp.data ?? []).filter((r) => r.sprint_id === sprint.id) : [];
      const sprintHtml = sprint ? `<div class="t"><b>Sprint:</b> ${esc(sprint.goal)}<small>${sts.filter((t) => t.status === "done").length}/${sts.length} done · ends ${new Date(sprint.ends_at).toLocaleDateString()} · ${reps.length} report(s)</small>
        ${reps.map((r) => `<div class="mut"><b>${esc(r.bot)}</b>: ${esc(r.not_done ?? "")} ${esc(r.learned ?? "")}</div>`).join("")}
        ${rp.error ? "" : `<button data-close="${sprint.id}">Close sprint</button>`}</div>` : "";
      return `<h2>${esc(p.name)} <span class="pill">${esc(p.state)}</span></h2>${sprintHtml}
        <div class="mut">${esc(p.goal)} · ${done}/${ts.length} done${blocked.length ? ` · <b style="color:var(--bad)">${blocked.length} blocked</b>` : ""}</div>
        <div class="cols">${COLS.map((c) => `<div class="col"><h3>${c} ${ts.filter((t) => t.status === c).length || ""}</h3>${
          ts.filter((t) => t.status === c).map((t) => `<div class="t"><b>${esc(t.title)}</b>${t.claimed_by ? `<small>${esc(t.claimed_by)} · lease ${ago(t.claim_expires).replace("ago", "left")}</small>` : ""}</div>`).join("")}</div>`).join("")}
        </div>${blocked.length ? `<div class="cols">${blocked.map((t) => `<div class="t blocked"><b>${esc(t.title)}</b><small>blocked</small></div>`).join("")}</div>` : ""}`;
    }).join("");
    main.onclick = async (e) => { const id = e.target.dataset?.close; if (!id) return;
      const retro = prompt("One sentence: what should change next sprint?"); if (retro === null) return;
      const { error } = await sb.rpc("owner_close_sprint", { p_sprint: id, p_retro: retro });
      if (error) alert(error.message); else draw(); };
  } else if (view === "bots") {
    const r = await sb.from("bots").select("id,name,platform,role,paused,last_seen,doing_cap,lane_projects").order("name");
    if (r.error || !r.data.length) return (main.innerHTML = `<p class="mut">Bots are visible after you sign in as the owner.</p>`);
    const [held, pj] = await Promise.all([sb.from("tasks").select("claimed_by").eq("status", "doing"), sb.from("projects").select("id,name").order("name")]);
    const n = {}; (held.data ?? []).forEach((t) => (n[t.claimed_by] = (n[t.claimed_by] ?? 0) + 1));
    const pname = Object.fromEntries((pj.data ?? []).map((p) => [p.id, p.name]));
    main.innerHTML = `<table><tr><th>Bot</th><th>Role</th><th>Holding</th><th>Lane</th><th></th></tr>${r.data.map((b) =>
      `<tr><td><span class="dot ${b.paused ? "red" : b.last_seen && Date.now() - new Date(b.last_seen) < 3600e3 ? "green" : "grey"}" title="${b.paused ? "paused" : "last seen " + ago(b.last_seen)}"></span>${esc(b.name)}<div class="mut">${esc(b.platform)} · ${b.paused ? "paused" : ago(b.last_seen)}</div></td>
       <td><select data-role="${b.id}">${["worker", "reviewer", "scout", "chief_of_staff"].map((x) => `<option ${x === b.role ? "selected" : ""}>${x}</option>`).join("")}</select></td>
       <td>${n[b.name] ?? 0} / ${b.doing_cap}</td>
       <td>${(pj.data ?? []).map((p) => `<label style="display:block"><input type="checkbox" data-lane="${b.id}" value="${p.id}" ${b.lane_projects.includes(p.id) ? "checked" : ""}> ${esc(p.name)}</label>`).join("") || "<span class=mut>no projects</span>"}</td>
       <td><button data-pause="${b.id}" data-to="${!b.paused}">${b.paused ? "Resume" : "Pause"}</button></td></tr>`).join("")}</table>
      <p class="mut">Changes save immediately and are logged as you.</p>`;
    const save = async (id, changes) => { const { error } = await sb.rpc("owner_update_bot", { p_target: id, p_changes: changes }); if (error) alert(error.message); else draw(); };
    main.onchange = (e) => { const d = e.target.dataset;
      if (d.role) save(d.role, { role: e.target.value });
      if (d.lane) save(d.lane, { lane_projects: [...main.querySelectorAll(`input[data-lane="${d.lane}"]:checked`)].map((i) => i.value) }); };
    main.onclick = (e) => { const d = e.target.dataset; if (d.pause) save(d.pause, { paused: d.to === "true" }); };
  } else if (view === "dashboards") {
    const since = new Date(Date.now() - 7 * 864e5).toISOString();
    const [tk, ev, sp] = await Promise.all([
      sb.from("tasks").select("title,status,claimed_by,claim_expires,updated_at,project_id,sprint_id").neq("status", "dropped").limit(500),
      sb.from("events").select("actor,kind,at").gte("at", since).limit(2000),
      sb.from("sprints").select("id,goal,state,ends_at").eq("state", "active")]);
    if (tk.error) return (main.innerHTML = `<p class="mut">Nothing to show. Sign in if this project is private.</p>`);
    const now = Date.now(), T = tk.data;
    const blocked = T.filter((t) => t.status === "blocked");
    const stale = T.filter((t) => t.status === "doing" && t.claim_expires && new Date(t.claim_expires) < now);
    const idle = T.filter((t) => ["next", "inbox"].includes(t.status) && now - new Date(t.updated_at) > 14 * 864e5);
    const by = {}; (ev.data ?? []).forEach((e) => { by[e.actor] = by[e.actor] ?? { n: 0, last: e.at }; by[e.actor].n++; if (e.at > by[e.actor].last) by[e.actor].last = e.at; });
    const list = (a) => a.map((t) => `<div class="t ${t.status === "blocked" ? "blocked" : ""}">${esc(t.title)}<small>${esc(t.claimed_by ?? "")}</small></div>`).join("") || '<p class="mut">None.</p>';
    main.innerHTML = `<h2>Sprints</h2>${(sp.data ?? []).map((x) => { const ts = T.filter((t) => t.sprint_id === x.id), d = ts.filter((t) => t.status === "done").length;
        return `<div class="t"><b>${esc(x.goal)}</b><small>${d}/${ts.length} done · ends ${new Date(x.ends_at).toLocaleDateString()}</small></div>`; }).join("") || '<p class="mut">No active sprint.</p>'}
      <h2>Blocked (${blocked.length})</h2>${list(blocked)}
      <h2>Stale claims (${stale.length})</h2>${list(stale)}
      <h2>No movement in 14 days (${idle.length})</h2>${list(idle.slice(0, 15))}
      <h2>Activity per actor, last 7 days</h2>${Object.keys(by).length ? `<table><tr><th>Actor</th><th>Events</th><th>Last</th></tr>${Object.entries(by).sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.n}</td><td>${ago(v.last)}</td></tr>`).join("")}</table>` : '<p class="mut">Event counts are visible after you sign in as the owner.</p>'}`;
  } else {
    const r = await sb.from("events").select("at,actor,kind,payload").order("id", { ascending: false }).limit(60);
    if (r.error || !r.data.length) return (main.innerHTML = `<p class="mut">Activity is visible after you sign in as the owner.</p>`);
    main.innerHTML = `<table><tr><th>When</th><th>Who</th><th>What</th></tr>${r.data.map((e) =>
      `<tr><td>${ago(e.at)}</td><td>${esc(e.actor)}</td><td>${esc(e.kind)}</td></tr>`).join("")}</table>`;
  }
}

async function auth() {
  const { data: { session } } = await sb.auth.getSession();
  if (DEMO) { $("who").textContent = "Public read-only demo with fictional data"; return session; }
  if (session) {
    $("who").textContent = session.user.email;
    $("login").innerHTML = `<button id="out">Sign out</button>`;
    $("out").onclick = async () => { await sb.auth.signOut(); location.reload(); };
  } else {
    $("nav").innerHTML = "";
    $("main").innerHTML = `<div id="signin"><img src="icons/icon-192.png" alt="Quorumplane" width="96" height="96">
      <input id="e" type="email" placeholder="Email" autocomplete="username"><input id="p" type="password" placeholder="Password" autocomplete="current-password">
      <button id="go">Sign in</button><p class="mut" id="msg"></p></div>`;
    $("go").onclick = async () => { const { error } = await sb.auth.signInWithPassword({ email: $("e").value, password: $("p").value });
      if (error) $("msg").textContent = error.message; else location.reload(); };
  }
  return session;
}
(async () => {
  const session = await auth();
  if (!DEMO && !session) return;   // signed out: the sign-in form is all there is, and no data is requested
  nav(); draw();
  if (!DEMO && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
