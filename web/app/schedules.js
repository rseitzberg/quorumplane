// A bot's schedule, on its profile: when it checks for work, and jobs it does at set times. Both are kept in
// Quorumplane (owner_schedules, owner_save_schedule, owner_remove_schedule), so they are the same on any platform.
// On a database without them nothing is drawn.

const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [7, "Sun"]];
const ALL = [1, 2, 3, 4, 5, 6, 7], WEEK = [1, 2, 3, 4, 5];
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
export const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };
const clock = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "AM" : "PM"}`; };
const dayWords = (d) => same(d, ALL) ? "Every day" : same(d, WEEK) ? "Weekdays" : DAYS.filter(([n]) => d.includes(n)).map(([, l]) => l).join(", ");
const timeWords = (ts) => ts.length <= 3 ? ts.map(clock).join(", ") : `${ts.length} times, ${clock(ts[0])} to ${clock(ts[ts.length - 1])}`;
export const summary = (s) => `${dayWords(s.days)} · ${timeWords(s.times)}`;
const when = (x) => x ? new Date(x).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : "";
// every N hours from one time to another, both ends included
export function fill(from, to, hours) {
  const min = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)), out = [];
  for (let m = min(from); m <= min(to) && out.length < 96; m += hours * 60) out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  return out;
}
const ERR = { schedule_times: "Add at least one time (a job takes up to 24).", schedule_days: "Pick at least one day.", schedule_title: "Say what it should do, in up to 160 characters.",
  schedule_project: "Pick the project this job belongs to.", schedule_limit: "A bot keeps up to 10 jobs. Delete one first.", note_size: "The details are too long (2000 characters at most).",
  name_refused: "A job cannot be about recovery codes or keys.", not_owner: "Sign in as the owner to change this." };

export async function drawSchedule(box, o) {
  const { sb, esc, botId, projects = [], demo, canStart } = o;
  const r = await sb.rpc("owner_schedules", { p_bot: botId });
  if (r.error) { box.innerHTML = ""; return; }
  const w = await sb.rpc("owner_wake_status", { p_bot: botId }), starts = !w.error && !!w.data?.configured && w.data.enabled !== false;
  const all = r.data ?? [], check = all.find((s) => s.kind === "checkin"), jobs = all.filter((s) => s.kind === "job");
  const ui = box._ui ?? (box._ui = { open: null, form: null });   // which job is unfolded, and the form being edited

  const daySeg = (days) => { const mode = ui.form.pick ? "pick" : same(days, ALL) ? "all" : same(days, WEEK) ? "week" : "pick";
    return `<div class="fld">Days<div class="seg" role="group">${[["all", "Every day"], ["week", "Weekdays"], ["pick", "Pick days"]].map(([v, l]) => `<button type="button" data-dmode="${v}" aria-pressed="${mode === v}">${l}</button>`).join("")}</div>
      ${mode === "pick" ? `<div class="sdays">${DAYS.map(([n, l]) => `<button type="button" data-day="${n}" aria-pressed="${days.includes(n)}">${l}</button>`).join("")}</div>` : ""}</div>`; };
  const timesBox = (times, every) => `<div class="fld">Times
      <div class="stimes">${times.map((t) => `<button type="button" class="chip" data-untime="${t}" aria-label="Remove ${clock(t)}">${clock(t)} ×</button>`).join("") || '<span class="mut">None yet.</span>'}</div>
      <div class="srow"><input type="time" data-newtime value="${ui.form.draft}" aria-label="A time to add"><button type="button" data-addtime>Add time</button></div>
      ${every ? `<details class="sfill"${ui.form.fillOpen ? " open" : ""}><summary>Repeat through the day</summary><div class="srow">Every <select data-fhours aria-label="Hours between checks">${[1, 2, 3, 4, 6].map((h) => `<option value="${h}" ${h === 2 ? "selected" : ""}>${h} hour${h > 1 ? "s" : ""}</option>`).join("")}</select>
        from <input type="time" data-ffrom value="08:00" aria-label="From"> to <input type="time" data-fto value="20:00" aria-label="To"><button type="button" data-fill>Use these</button></div></details>` : ""}</div>`;
  const tzLine = (tz) => `<p class="mut">Times are in ${esc(tz.replace(/_/g, " "))}.</p>`;

  const checkCard = () => {
    const editing = ui.form?.kind === "checkin", on = !!check?.enabled, set = editing || on;
    return `<div class="t"><b>Checks for work</b><div class="seg" role="group" aria-label="When this bot checks for work"><button data-mode="any" aria-pressed="${!set}">When work waits</button><button data-mode="set" aria-pressed="${set}">At set times</button></div>
      ${editing ? `${daySeg(ui.form.days)}${timesBox(ui.form.times, true)}${tzLine(ui.form.tz)}<p class="mut">Urgent tasks and anything you do yourself still start it right away.</p>
          <div class="acts"><button data-cancel>Cancel</button><button class="yes" data-save>Save times</button></div>`
        : on ? `<div>${esc(summary(check))}</div><div class="mut">Next: ${when(check.next)}. Urgent work and your own actions do not wait.</div><div class="acts"><button data-editcheck>Change times</button></div>`
          : '<div class="mut">It is started whenever work is waiting for it.</div>'}</div>`;
  };
  const jobForm = () => { const f = ui.form;
    return `<div class="t" data-jobform><label class="fld">What should it do?<input data-jtitle maxlength="160" value="${esc(f.title)}" placeholder="Check the board and tidy up"></label>
      <label class="fld">Details (optional)<textarea data-jdetails rows="3" maxlength="2000">${esc(f.details)}</textarea></label>
      ${projects.length > 1 ? `<label class="fld">Project<select data-jproj>${projects.map((p) => `<option value="${p.id}" ${p.id === f.project ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>` : ""}
      ${daySeg(f.days)}${timesBox(f.times, false)}${tzLine(f.tz)}<div class="acts"><button data-cancel>Cancel</button><button class="yes" data-save>${f.id ? "Save job" : "Add job"}</button></div></div>`; };
  const jobRow = (j) => ui.form?.id === j.id ? jobForm() : `<div class="t sjob"><div class="srow"><span><b>${esc(j.title)}</b><span class="mut">${j.enabled ? esc(summary(j)) : "Paused"}</span></span><button class="info" data-info="${j.id}" aria-label="Details of ${esc(j.title)}" aria-expanded="${ui.open === j.id}">i</button></div>
      ${ui.open === j.id ? `${j.details ? `<div class="pre">${esc(j.details)}</div>` : ""}<div class="mut">${j.enabled ? `Next: ${when(j.next)}. ` : ""}${projects.find((p) => p.id === j.project_id)?.name ? "In " + esc(projects.find((p) => p.id === j.project_id).name) + ". " : ""}Set by ${j.set_by === "owner" ? "you" : "the chief of staff"}.</div>
        <div class="acts"><button data-del="${j.id}">Delete</button><button data-onoff="${j.id}">${j.enabled ? "Pause" : "Resume"}</button><button data-edit="${j.id}">Edit</button></div>` : ""}</div>`;

  box.innerHTML = `<h2>Schedule</h2>${checkCard()}
    ${starts ? "" : `<p class="mut">${canStart ? "Quorumplane cannot start this bot until its wake is set up (Connections tab). Until then it picks up jobs the next time it runs." : "Quorumplane cannot start this bot by itself, so it sees its schedule and picks up jobs the next time it runs."}</p>`}
    <h3 class="sh">Jobs at set times</h3>${jobs.map(jobRow).join("") || (ui.form?.kind === "job" ? "" : '<p class="mut">None. A job puts a task on this bot\'s list at the times you pick.</p>')}
    ${ui.form?.kind === "job" && !ui.form.id ? jobForm() : `<p><button data-addjob>+ Add a job</button></p>`}<p class="mut" data-smsg role="status"></p>`;
  if (demo) box.querySelectorAll("[data-save],[data-del],[data-onoff]").forEach((b) => { b.disabled = true; });   // the demo changes nothing

  const redraw = () => drawSchedule(box, o);
  const say = (m) => { const e = box.querySelector("[data-smsg]"); if (e) e.textContent = m; };
  // what is typed survives a redraw
  const keep = () => { const f = ui.form; if (!f) return; const v = (s) => box.querySelector(s)?.value;
    f.title = v("[data-jtitle]") ?? f.title; f.details = v("[data-jdetails]") ?? f.details; f.project = v("[data-jproj]") ?? f.project; f.draft = v("[data-newtime]") ?? f.draft; };
  const startForm = (kind, s) => { ui.form = { kind, id: s?.id ?? null, days: s?.days?.slice() ?? ALL.slice(), times: s?.times?.slice() ?? (kind === "checkin" ? ["08:00", "13:00", "18:00"] : ["08:00"]),
    tz: s?.time_zone ?? zone(), title: s?.title ?? "", details: s?.details ?? "", project: s?.project_id ?? projects[0]?.id ?? "", draft: "", pick: false }; };
  const save = async (p) => { const x = await sb.rpc("owner_save_schedule", { p_bot: botId, p }); if (x.error) { say(ERR[x.error.message] ?? "Could not save. " + x.error.message); return false; } return true; };

  box.onclick = async (e) => {
    const t = e.target.closest("button"); if (!t) { if (e.target.closest(".sfill summary") && ui.form) ui.form.fillOpen = !ui.form.fillOpen; return; }
    const d = t.dataset, job = (id) => jobs.find((j) => j.id === id);
    keep();
    if (d.mode === "set") { if (ui.form?.kind !== "checkin") { startForm("checkin", check); redraw(); } }
    else if (d.mode === "any") { ui.form = null; if (check?.enabled && !demo && !(await save({ id: check.id, enabled: false }))) return; redraw(); }
    else if ("editcheck" in d) { startForm("checkin", check); redraw(); }
    else if ("addjob" in d) { startForm("job"); redraw(); }
    else if (d.edit) { startForm("job", job(d.edit)); redraw(); }
    else if ("cancel" in d) { ui.form = null; redraw(); }
    else if (d.info) { ui.open = ui.open === d.info ? null : d.info; redraw(); }
    else if (d.dmode) { ui.form.pick = d.dmode === "pick"; if (d.dmode === "all") ui.form.days = ALL.slice(); if (d.dmode === "week") ui.form.days = WEEK.slice(); redraw(); }
    else if (d.day) { const n = Number(d.day), has = ui.form.days.includes(n); ui.form.days = (has ? ui.form.days.filter((x) => x !== n) : [...ui.form.days, n]).sort(); redraw(); }
    else if ("addtime" in d) { if (ui.form.draft) { ui.form.times = [...new Set([...ui.form.times, ui.form.draft])].sort(); ui.form.draft = ""; redraw(); } }
    else if (d.untime) { ui.form.times = ui.form.times.filter((x) => x !== d.untime); redraw(); }
    else if ("fill" in d) { const v = (s) => box.querySelector(s).value, ts = fill(v("[data-ffrom]"), v("[data-fto]"), Number(v("[data-fhours]"))); if (ts.length) { ui.form.times = ts; redraw(); } }
    else if ("save" in d) { const f = ui.form;
      if (f.draft && !f.times.includes(f.draft)) f.times = [...f.times, f.draft].sort();   // a time typed and not yet added counts
      const p = { kind: f.kind, times: f.times, days: f.days, time_zone: f.tz, enabled: true, ...(f.id ? { id: f.id } : {}), ...(f.kind === "job" ? { title: f.title, details: f.details, project_id: f.project } : {}) };
      if (await save(p)) { ui.form = null; redraw(); } }
    else if (d.onoff) { if (await save({ id: d.onoff, enabled: !job(d.onoff).enabled })) redraw(); }
    else if (d.del) { if (d.sure !== "1") { d.sure = "1"; t.textContent = "Tap again to delete"; return; }
      const x = await sb.rpc("owner_remove_schedule", { p_id: d.del }); if (x.error) say("Could not delete. " + x.error.message); else redraw(); }
  };
}
