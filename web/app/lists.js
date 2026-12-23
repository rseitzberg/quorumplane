// Lists: templates (a store, packing, anything) and the lists made from them. Everything here is the owner's own data.
// Works without a service worker: an open list is kept in localStorage and ticks wait in a queue until there is signal,
// because iPhone Lockdown Mode switches service workers off. Design: design/grocery-list/list-templates-design.md.
let C, sb, esc, DEMO;
export function init(ctx) { C = ctx; ({ sb, esc, DEMO } = ctx); }
const store = {
  get: (k, d) => { try { const v = localStorage.getItem("qp_" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem("qp_" + k, JSON.stringify(v)); return true; } catch { return false; } },
};
const missing = (e) => !!e && (e.code === "PGRST202" || /could not find the function|schema cache/i.test(e.message ?? ""));
const fail = (e) => alert(String(e?.message ?? e ?? "Something went wrong").slice(0, 200));
const day = (t) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const by = (n) => (n && n !== "owner" ? `<span class="l-chip">🤖 Made by ${esc(n)}</span>` : "");
const backBtn = (to, label) => `<button class="l-back" data-lgo="${to}">‹ ${label}</button>`;
const stepper = (id, q) => `<span class="l-step"><button data-lq="${id}" data-d="-1" aria-label="Fewer">−</button><b>${q}</b><button data-lq="${id}" data-d="1" aria-label="More">+</button></span>`;
const sectionRuns = (items) => { const out = []; for (const it of items) { const s = it.section || ""; const last = out[out.length - 1]; if (last && last.s === s) last.items.push(it); else out.push({ s, items: [it] }); } return out; };

// ---- ticks queue (no service worker needed) ----
const queue = () => store.get("lq", []);
let flushing = false, lastFail = false;
async function flush() {
  const q = queue(); if (DEMO || flushing || !q.length) return true;
  flushing = true;
  try {
    const { error } = await sb.rpc("owner_check_list_items", { p_changes: q.map(({ id, checked }) => ({ id, checked })) });
    lastFail = !!error; if (!error) { const sent = new Set(q.map((x) => x.id + ":" + x.t)); store.set("lq", queue().filter((x) => !sent.has(x.id + ":" + x.t))); }
    return !error;
  } catch { lastFail = true; return false; } finally { flushing = false; }
}
addEventListener("online", () => { flush().then(() => C.onSynced?.()); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) flush(); });

// ---- the Lists page ----
let showHidden = false, navCache = [];
export async function drawLists(main, route) {
  if (!DEMO) await flush();
  const id = route?.id ?? "";
  if (id.startsWith("list:")) return drawList(main, id.slice(5));
  if (id.startsWith("make:")) return drawMake(main, id.slice(5));
  if (id.startsWith("edit:")) return drawEdit(main, id.slice(5));
  const r = await sb.rpc("owner_lists_overview", { p_hidden: showHidden });
  if (r.error) {
    if (missing(r.error)) return false;
    const cached = store.get("overview", null);
    if (cached) return render(main, cached, true);
    main.innerHTML = `<p class="mut"><b>Could not load your lists.</b> ${esc(String(r.error.message ?? "").slice(0, 140))}. Reload when you have signal.</p>`; return true;
  }
  store.set("overview", r.data);
  return render(main, r.data, false);
}
function render(main, d, offline) {
  const open = d.lists.filter((l) => l.status === "open"), done = d.lists.filter((l) => l.status === "done");
  navCache = open.slice(0, 3).map((l) => ({ id: l.id, name: l.name, left: l.left })); C.setNavLists?.(navCache);
  const listRow = (l) => `<div class="l-row"><button class="l-main" data-lgo="list:${l.id}"><span class="l-t">${esc(l.name)}<small>${l.status === "open" ? `${l.left} of ${l.total} left · started ${day(l.created_at)}` : `Finished ${day(l.finished_at)} · ${l.total - l.left} of ${l.total} bought`}</small></span><span class="l-go">›</span></button></div>`;
  const tRow = (t) => `<div class="l-row l-tpl${t.hidden ? " l-dim" : ""}"><span class="l-t">${esc(t.name)}<small>${by(t.created_by)}${t.project ? ` ${esc(t.project)} ·` : ""} ${t.items} item${t.items === 1 ? "" : "s"}${t.use_sections ? ` · ${t.sections} section${t.sections === 1 ? "" : "s"}` : " · no sections"}${t.hidden ? " · hidden" : ""}</small></span>
    <button class="l-sm" data-lgo="edit:${t.id}">Edit</button><button class="l-pri" data-lgo="make:${t.id}"${t.hidden ? " disabled" : ""}>Create list</button></div>`;
  main.innerHTML = `${offline ? `<p class="l-off">No signal. Showing what this phone last saved.</p>` : ""}
    <div class="l-sec">Open lists</div>${open.map(listRow).join("") || `<p class="mut l-pad">No open lists. Pick a template below and tap Create list.</p>`}
    <div class="l-sec">New list from a template</div>${d.templates.map(tRow).join("") || `<p class="mut l-pad">No templates yet. Make one for a store, a trip or any checklist.</p>`}
    <div class="l-acts"><button data-lgo="edit:new">+ New template</button><button data-lhidden>${showHidden ? "Hide hidden templates" : "Show hidden templates"}</button></div>
    ${done.length ? `<div class="l-sec">Done lists</div>${done.map(listRow).join("")}` : ""}`;
  main.onclick = (e) => { const g = e.target.closest("[data-lgo]"); if (g) return void C.go("lists" + (g.dataset.lgo ? "/" + g.dataset.lgo : "")); if (e.target.closest("[data-lhidden]")) { showHidden = !showHidden; C.draw(); } };
  return true;
}

// ---- one list: shopping / using it ----
async function loadList(id) {
  const r = await sb.rpc("owner_get_list", { p_id: id });
  if (!r.error) { store.set("list_" + id, r.data); return { list: r.data, offline: false }; }
  const c = store.get("list_" + id, null); return c ? { list: c, offline: true } : { error: r.error };
}
const withQueue = (list) => { const q = queue(); const m = new Map(q.map((x) => [x.id, x.checked])); return { ...list, items: list.items.map((i) => (m.has(i.id) ? { ...i, checked: m.get(i.id) } : i)) }; };
const asText = (l) => `${l.name}\n` + sectionRuns(l.items.filter((i) => !i.checked)).map((r) => (r.s ? `\n${r.s}\n` : "") + r.items.map((i) => `- ${i.name}${i.qty && i.qty > 1 ? " x" + i.qty : ""}`).join("\n")).join("\n");
async function drawList(main, id) {
  const got = await loadList(id);
  if (got.error) { main.innerHTML = `${backBtn("", "Lists")}<p class="mut"><b>Could not open this list.</b> ${esc(String(got.error.message ?? "").slice(0, 140))}. Open it once with signal and it stays on this phone.</p>`; main.onclick = (e) => { if (e.target.closest("[data-lgo]")) C.go("lists"); }; return true; }
  let list = withQueue(got.list), offline = got.offline || lastFail || (typeof navigator !== "undefined" && navigator.onLine === false);
  const paint = () => {
    const todo = list.items.filter((i) => !i.checked), got2 = list.items.filter((i) => i.checked);
    navCache = C.getNavLists?.() ?? navCache;
    if (navCache.some((n) => n.id === id)) { navCache = navCache.map((n) => (n.id === id ? { ...n, left: todo.length } : n)); C.setNavLists?.(navCache); }
    const row = (i) => `<div class="l-row${i.checked ? " l-dim" : ""}"><button class="l-box${i.checked ? " on" : ""}" role="checkbox" aria-checked="${i.checked}" data-lt="${i.id}" aria-label="${esc(i.name)}">${i.checked ? "✓" : ""}</button>
      <span class="l-t">${esc(i.name)}${i.qty && i.qty > 1 ? `<small>${i.qty}</small>` : ""}${i.extra && !DEMO ? `<small>added by ${esc(i.added_by === "owner" ? "you" : i.added_by)}</small>` : ""}</span>${i.extra && !i.checked && !DEMO ? `<button class="l-sm" data-lsave="${i.id}">Save to template</button>` : ""}</div>`;
    main.innerHTML = `${backBtn("", "Lists")}<h2 class="l-h">${esc(list.name)}</h2>
      ${offline ? `<p class="l-off">Offline. Everything you tick is saved on this phone and syncs when you have signal. Keep this page open until then: if you close the app it cannot reopen without signal.${queue().length ? ` (${queue().length} waiting)` : ""}</p>` : ""}
      ${list.status === "done" ? `<p class="mut l-pad">Finished ${day(list.finished_at)}.</p>` : ""}
      ${sectionRuns(todo).map((r) => `${r.s ? `<div class="l-sec">${esc(r.s)} · ${r.items.length} left</div>` : ""}${r.items.map(row).join("")}`).join("") || (list.items.length ? `<p class="mut l-pad">Everything is in the cart.</p>` : "")}
      ${got2.length ? `<div class="l-sec">In the cart · ${got2.length}</div>${got2.map(row).join("")}` : ""}
      ${list.status === "open" ? `<form class="l-add" data-ladd><input id="l_new" placeholder="Add an item" autocomplete="off" aria-label="Add an item"><button>Add</button></form>` : ""}
      <div class="l-acts"><button data-lcopy>Copy list as text</button>${list.status === "open" ? `<button data-lfin>Finish (${got2.length} of ${list.items.length} bought)</button>` : ""}<button data-ldel>Delete list</button></div><div id="l_copy"></div>`;
  };
  paint();
  main.onclick = async (e) => {
    const t = e.target;
    if (t.closest("[data-lgo]")) return void C.go("lists");
    const tick = t.closest("[data-lt]");
    if (tick) {
      const it = list.items.find((x) => x.id === tick.dataset.lt); it.checked = !it.checked;
      const q = queue().filter((x) => x.id !== it.id); q.push({ id: it.id, checked: it.checked, t: Date.now() });
      if (!DEMO) { store.set("lq", q); store.set("list_" + id, { ...got.list, items: list.items.map((x) => ({ ...x })) }); }
      paint(); if (!DEMO) { const ok = await flush(); offline = !ok; if (ok) store.set("list_" + id, { ...list }); paint(); } return;
    }
    const sv = t.closest("[data-lsave]"); if (sv) { const { error } = await sb.rpc("owner_save_item_to_template", { p_item: sv.dataset.lsave }); return void (error ? fail(error) : (sv.textContent = "Saved", sv.disabled = true)); }
    if (t.closest("[data-lcopy]")) { const txt = asText(list); try { await navigator.clipboard.writeText(txt); $copy(main, "Copied. Paste it into Notes or a message."); } catch { $copy(main, null, txt); } return; }
    if (t.closest("[data-lfin]")) { if (DEMO) return; await flush(); const { error } = await sb.rpc("owner_finish_list", { p_id: id }); return void (error ? fail(error) : C.go("lists")); }
    if (t.closest("[data-ldel]")) { if (DEMO || !confirm("Delete this list?")) return; const { error } = await sb.rpc("owner_delete_list", { p_id: id }); if (error) fail(error); else { store.set("list_" + id, null); C.go("lists"); } }
  };
  main.onsubmit = async (e) => {
    e.preventDefault(); const inp = main.querySelector("#l_new"), name = inp.value.trim(); if (!name) return;
    if (DEMO) return;
    const { data, error } = await sb.rpc("owner_add_list_item", { p_list: id, p_name: name });
    if (error) return void fail(error.message === "list_closed" ? "This list is finished." : error);
    const again = await loadList(id); if (!again.error) { list = withQueue(again.list); offline = again.offline; } paint();
  };
  C.onSynced = async () => { const again = await loadList(id); if (!again.error) { list = withQueue(again.list); offline = false; paint(); } };
  return true;
}
function $copy(main, ok, text) { const el = main.querySelector("#l_copy"); el.innerHTML = ok ? `<p class="mut l-pad">${esc(ok)}</p>` : `<p class="mut l-pad">Select and copy:</p><textarea readonly rows="8" style="width:100%;font-size:16px">${esc(text)}</textarea>`; el.querySelector("textarea")?.select(); }

// ---- Create list from a template ----
async function drawMake(main, tid) {
  const r = await sb.rpc("owner_get_template", { p_id: tid });
  if (r.error) { main.innerHTML = `${backBtn("", "Lists")}<p class="mut"><b>Could not open this template.</b> ${esc(String(r.error.message ?? "").slice(0, 140))}</p>`; main.onclick = () => C.go("lists"); return true; }
  const t = r.data, st = {}; for (const i of t.items) st[i.id] = { on: false, qty: i.qty ?? 1 };
  const extras = []; let nm = `${t.name} · ${new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}`;
  const paint = () => {
    const n = Object.values(st).filter((s) => s.on).length + extras.length;
    const row = (i) => `<div class="l-row"><button class="l-box${st[i.id].on ? " on" : ""}" role="checkbox" aria-checked="${st[i.id].on}" data-lon="${i.id}" aria-label="${esc(i.name)}">${st[i.id].on ? "✓" : ""}</button><span class="l-t">${esc(i.name)}</span>${t.use_quantities ? (st[i.id].on ? stepper(i.id, st[i.id].qty) : `<span class="l-chip">usually ${i.qty ?? 1}</span>`) : ""}</div>`;
    main.innerHTML = `${backBtn("", "Lists")}<h2 class="l-h">New list · ${esc(t.name)}</h2>${by(t.created_by)}
      <label class="fld">Name <input id="l_name" value="${esc(nm)}" style="font-size:16px"></label>
      <p class="mut l-pad">Tick what you need this time. Everything stays in your template's order.</p>
      ${sectionRuns(t.items).map((r) => `${r.s ? `<div class="l-sec">${esc(r.s)}</div>` : ""}${r.items.map(row).join("")}`).join("")}
      ${extras.map((x, k) => `<div class="l-row"><span class="l-box on">✓</span><span class="l-t">${esc(x.name)}<small>added just now · at the end</small></span>${t.use_quantities ? stepper("x" + k, x.qty) : ""}<button class="l-sm" data-lrm="${k}" aria-label="Remove">×</button></div>`).join("")}
      <form class="l-add" data-lextra><input id="l_x" placeholder="Add something else to this list…" autocomplete="off"><button>Add</button></form>
      <div class="l-bar"><button class="l-pri l-wide" data-lsave2 ${n ? "" : "disabled"}>Save list · ${n} item${n === 1 ? "" : "s"}</button></div>`;
  };
  paint();
  const keep = () => { const e = main.querySelector("#l_name"); if (e) nm = e.value; };
  main.onclick = async (e) => {
    const g = e.target.closest("[data-lgo]"); if (g) return void C.go("lists");
    const on = e.target.closest("[data-lon]"); if (on) { keep(); st[on.dataset.lon].on = !st[on.dataset.lon].on; return void paint(); }
    const q = e.target.closest("[data-lq]"); if (q) { keep(); const d = Number(q.dataset.d), k = q.dataset.lq; const o = k.startsWith("x") ? extras[Number(k.slice(1))] : st[k]; o.qty = Math.max(1, Math.min(999, o.qty + d)); return void paint(); }
    const rm = e.target.closest("[data-lrm]"); if (rm) { keep(); extras.splice(Number(rm.dataset.lrm), 1); return void paint(); }
    if (e.target.closest("[data-lsave2]")) {
      keep(); if (DEMO) return;
      const items = [...t.items.filter((i) => st[i.id].on).map((i) => ({ from_item: i.id, name: i.name, qty: t.use_quantities ? st[i.id].qty : null })), ...extras.map((x) => ({ name: x.name, qty: t.use_quantities ? x.qty : null }))];
      const { data, error } = await sb.rpc("owner_create_list", { p_template: tid, p_name: nm, p_items: items });
      if (error) return void fail(error); C.go("lists/list:" + data.id);
    }
  };
  main.onsubmit = (e) => { e.preventDefault(); keep(); const v = main.querySelector("#l_x").value.trim(); if (!v) return; extras.push({ name: v, qty: 1 }); paint(); main.querySelector("#l_x").focus(); };
  return true;
}

// ---- template editor ----
async function drawEdit(main, tid) {
  let t;
  if (tid === "new") t = { id: null, name: "", use_quantities: true, use_sections: false, items: [], created_by: "owner" };
  else { const r = await sb.rpc("owner_get_template", { p_id: tid }); if (r.error) { main.innerHTML = `${backBtn("", "Lists")}<p class="mut"><b>Could not open this template.</b> ${esc(String(r.error.message ?? "").slice(0, 140))}</p>`; main.onclick = () => C.go("lists"); return true; } t = r.data; }
  const paint = () => {
    const runs = []; t.items.forEach((it, ix) => { const s = t.use_sections ? it.section || "" : ""; const last = runs[runs.length - 1]; if (last && last.s === s) last.ix.push(ix); else runs.push({ s, ix: [ix] }); });
    const row = (ix) => { const it = t.items[ix]; const ext = (t.use_quantities ? `<input class="l-q" type="number" min="1" max="999" inputmode="numeric" data-lqty="${ix}" value="${it.qty ?? ""}" placeholder="Qty" aria-label="Usual quantity" style="font-size:16px">` : "") + (t.use_sections ? `<input class="l-sc" data-lsec="${ix}" value="${esc(it.section ?? "")}" placeholder="Section" list="l_secs" aria-label="Section" style="font-size:16px">` : "");
      return `<div class="l-row l-ed" data-ix="${ix}"><span class="l-grip" aria-hidden="true" title="Drag to move">⋮⋮</span>
      <input class="l-in" data-lname="${ix}" value="${esc(it.name)}" aria-label="Item name" style="font-size:16px"><button class="l-sm" data-lx="${ix}" aria-label="Remove item">×</button><div class="l-ext">${ext}<span class="l-mv"><button data-lup="${ix}" aria-label="Move up">▲</button><button data-ldn="${ix}" aria-label="Move down">▼</button></span></div></div>`; };
    const secs = [...new Set(t.items.map((i) => i.section).filter(Boolean))];
    main.innerHTML = `${backBtn("", "Lists")}<h2 class="l-h">${tid === "new" ? "New template" : "Edit template"}</h2>${by(t.created_by)}${t.created_by !== "owner" ? `<p class="mut l-pad">Made by a bot. Your edits replace its version; it can still edit its own.</p>` : ""}
      <label class="fld">Name (a store, a trip, any checklist) <input id="l_tn" value="${esc(t.name)}" style="font-size:16px"></label>
      <div class="l-sw"><label><input type="checkbox" data-luq ${t.use_quantities ? "checked" : ""}> Quantities</label><label><input type="checkbox" data-lus ${t.use_sections ? "checked" : ""}> Sections (aisles, rooms, anything)</label></div>
      <p class="mut l-pad">Put items in the order you want them: drag the dots, or use ▲ ▼.</p><datalist id="l_secs">${secs.map((s) => `<option value="${esc(s)}">`).join("")}</datalist>
      <div id="l_runs">${runs.map((r, k) => `<div class="l-run" data-run="${k}">${t.use_sections ? `<div class="l-sec"><span class="l-grip l-sgrip" aria-hidden="true" title="Drag to move the section">⋮⋮</span><input class="l-srn" data-lsrn="${k}" value="${esc(r.s)}" placeholder="No section" aria-label="Section name" style="font-size:16px"><span class="l-mv"><button data-lsup="${k}" aria-label="Move section up">▲</button><button data-lsdn="${k}" aria-label="Move section down">▼</button></span></div>` : ""}<div class="l-items" data-sec="${esc(r.s)}">${r.ix.map(row).join("")}</div></div>`).join("")}</div>
      <button class="l-sm" data-lpaste>Paste a list (one item per line)</button><div id="l_paste"></div>
      <form class="l-add" data-lnew><input id="l_ni" placeholder="Add an item" autocomplete="off" style="font-size:16px"><button>Add</button></form>
      <div class="l-bar"><button class="l-pri l-wide" data-lsv>Save template</button></div>
      ${tid !== "new" ? `<div class="l-acts"><button data-lhide>${t.hidden ? "Show template" : "Hide template"}</button><button data-ldelt>Delete template</button></div>` : ""}`;
    makeSortable();
  };
  const makeSortable = () => {
    const S = globalThis.Sortable; if (!S) return;   // the vendored script failed to load: the buttons still work
    const opt = { animation: 150, ghostClass: "l-ghost", forceFallback: false, scroll: true, scrollSensitivity: 90, scrollSpeed: 14 };
    const after = () => setTimeout(() => { sync(); const rows = [...main.querySelectorAll("#l_runs .l-items")]; const next = [];
      for (const box of rows) for (const r of box.querySelectorAll(":scope > .l-row")) { const it = t.items[Number(r.dataset.ix)]; if (t.use_sections) it.section = box.closest(".l-run").querySelector(".l-srn")?.value.trim() || null; next.push(it); }
      t.items = next; paint(); }, 0);
    main.querySelectorAll("#l_runs .l-items").forEach((el) => new S(el, { ...opt, group: "lt-items", handle: ".l-grip", draggable: ".l-row", onEnd: after }));
    if (t.use_sections && main.querySelector("#l_runs")) new S(main.querySelector("#l_runs"), { ...opt, handle: ".l-sgrip", draggable: ".l-run", onEnd: after });
  };
  paint();
  const sync = () => { const v = main.querySelector("#l_tn"); if (v) t.name = v.value; main.querySelectorAll("[data-lname]").forEach((e) => { t.items[Number(e.dataset.lname)].name = e.value; }); main.querySelectorAll("[data-lqty]").forEach((e) => { t.items[Number(e.dataset.lqty)].qty = e.value ? Number(e.value) : null; }); main.querySelectorAll("[data-lsrn]").forEach((e) => { const k = Number(e.dataset.lsrn), run = e.closest(".l-run"); const nm = e.value.trim() || null; run.querySelectorAll(".l-row").forEach((r) => { t.items[Number(r.dataset.ix)].section = nm; }); }); main.querySelectorAll("[data-lsec]").forEach((e) => { t.items[Number(e.dataset.lsec)].section = e.value.trim() || null; }); };
  const swap = (a, b) => { if (b < 0 || b >= t.items.length) return; [t.items[a], t.items[b]] = [t.items[b], t.items[a]]; };
  const runsIx = () => { const runs = []; t.items.forEach((it, ix) => { const s = it.section || ""; const last = runs[runs.length - 1]; if (last && last.s === s) last.ix.push(ix); else runs.push({ s, ix: [ix] }); }); return runs; };
  const moveRun = (k, d) => { const runs = runsIx(), j = k + d; if (j < 0 || j >= runs.length) return; const order = runs.map((r, i) => i); [order[k], order[j]] = [order[j], order[k]]; t.items = order.flatMap((i) => runs[i].ix.map((ix) => t.items[ix])); };
  main.onclick = async (e) => {
    const g = e.target.closest("[data-lgo]"); if (g) return void C.go("lists");
    const T = e.target; sync();
    const q = (a) => { const el = T.closest(`[${a}]`); return el ? Number(el.getAttribute(a)) : null; };
    let v;
    if ((v = q("data-lup")) !== null) { swap(v, v - 1); return void paint(); }
    if ((v = q("data-ldn")) !== null) { swap(v, v + 1); return void paint(); }
    if ((v = q("data-lx")) !== null) { t.items.splice(v, 1); return void paint(); }
    if ((v = q("data-lsup")) !== null) { moveRun(v, -1); return void paint(); }
    if ((v = q("data-lsdn")) !== null) { moveRun(v, 1); return void paint(); }
    if (T.closest("[data-lhide]")) { if (DEMO) return; const { error } = await sb.rpc("owner_set_template_hidden", { p_id: tid, p_hidden: !t.hidden }); return void (error ? fail(error) : C.go("lists")); }
    if (T.closest("[data-ldelt]")) { if (DEMO || !confirm("Delete this template? Lists already made from it stay.")) return; const { error } = await sb.rpc("owner_delete_template", { p_id: tid }); return void (error ? fail(error) : C.go("lists")); }
    if (T.closest("[data-lpaste]")) { const box = main.querySelector("#l_paste"); box.innerHTML = `<textarea id="l_pt" rows="8" placeholder="One item per line.\nA line ending in a colon starts a section:\nProduce:\nBananas\nSpinach x2" style="width:100%;font-size:16px"></textarea><div class="l-acts"><button data-lpadd class="l-pri">Add these</button></div>`; box.querySelector("textarea").focus(); return; }
    if (T.closest("[data-lpadd]")) { const lines = main.querySelector("#l_pt").value.split(/\r?\n/).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()).filter(Boolean); if (!lines.length) return;
      let sec = t.use_sections ? t.items[t.items.length - 1]?.section ?? null : null; const heads = lines.some((x) => /:$/.test(x));
      if (heads && !t.use_sections) t.use_sections = true;
      if (t.use_sections && heads && !t.items.length) sec = null;
      for (const ln of lines) { if (/:$/.test(ln) && t.use_sections) { sec = ln.slice(0, -1).trim().slice(0, 80) || null; continue; }
        const m = t.use_quantities ? ln.match(/^(.*?)\s+x\s*(\d{1,3})$/i) : null;
        t.items.push({ name: (m ? m[1] : ln).slice(0, 160), section: t.use_sections ? sec : null, qty: m ? Number(m[2]) : null }); }
      return void paint(); }
    if (T.closest("[data-lsv]")) {
      if (DEMO) return; if (!t.name.trim()) return void alert("Give the template a name.");
      const items = t.items.filter((i) => i.name.trim()).map((i) => ({ name: i.name.trim(), section: t.use_sections ? i.section : null, qty: t.use_quantities ? i.qty : null }));
      const { error } = await sb.rpc("owner_save_template", { p_id: t.id, p_name: t.name, p_use_quantities: t.use_quantities, p_use_sections: t.use_sections, p_items: items });
      return void (error ? fail(error) : C.go("lists"));
    }
  };
  main.onchange = (e) => { if (e.target.matches("[data-luq]")) { sync(); t.use_quantities = e.target.checked; paint(); } else if (e.target.matches("[data-lus]")) { sync(); t.use_sections = e.target.checked; paint(); } };
  main.onsubmit = (e) => { e.preventDefault(); sync(); const inp = main.querySelector("#l_ni"), v = inp.value.trim(); if (!v) return; const last = t.items[t.items.length - 1]; t.items.push({ name: v, section: t.use_sections ? last?.section ?? null : null, qty: null }); paint(); main.querySelector("#l_ni").focus(); };
  return true;
}
