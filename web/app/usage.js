// "AI plan usage" on Dashboards: how much of each platform's weekly allowance is used, what changed since the last
// reading, what was used each day, and a way to type a number in. The database works the change out (owner_plan_usage);
// this only draws it.
const PLATFORMS = [["claude", "Claude"], ["grok", "Grok"], ["antigravity", "Antigravity"], ["gemini", "Gemini app"], ["chatgpt", "ChatGPT"], ["other", "Other"]];
const clock = (t) => new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const weekday = (day) => new Date(day + "T12:00:00").toLocaleDateString(undefined, { weekday: "short" });
const daysAgo = (day) => Math.round((new Date(new Date().toLocaleDateString("en-CA") + "T12:00:00") - new Date(day + "T12:00:00")) / 864e5);
const when = (m) => `${weekday(m.day)}${daysAgo(m.day) > 6 ? ", " + new Date(m.day + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""}`;

function readAt(m) {
  if (m.source === "owner") return m.today ? "typed by you" : `typed by you ${when(m)}`;
  if (m.today) return `read ${clock(m.read_at)}`;
  return daysAgo(m.day) === 1 ? `read yesterday ${clock(m.read_at)}` : `read ${when(m)}`;
}
function change(m) {
  if (m.new_week) return "new week";
  if (m.change == null) return "first reading";
  const n = Number(m.change), since = m.since_yesterday ? "yesterday" : weekday(m.since);
  return n === 0 ? `no change since ${since}` : `${n > 0 ? "+" : ""}${n} since ${since}`;
}
function resets(m) {
  if (!m.resets_at) return "";
  if (new Date(m.resets_at) <= new Date()) return "Reset since this reading";
  return `Resets ${new Date(m.resets_at).toLocaleDateString(undefined, { weekday: "short" })} ${clock(m.resets_at)}`;
}
const meter = (m) => `<div class="meter" role="img" aria-label="${Number(m.used)}% used"><i class="${Number(m.used) >= 80 ? "hi" : ""}" style="width:${Math.min(100, Number(m.used))}%"></i></div>`;
function bars(m) {
  const v = (m.days ?? []).map((x) => (x == null ? null : Number(x)));
  if (!v.some((x) => x != null)) return "";
  const top = Math.max(20, ...v.map((x) => x ?? 0));
  const said = v.map((x) => (x == null ? "no reading" : x + "%")).join(", ");
  return `<div class="pu-days"><div class="pu-spark" role="img" aria-label="Used each day, last 7 days, oldest first: ${said}">${v.map((x) => x == null ? '<i class="none"></i>' : `<i style="height:${Math.round(x / top * 100)}%" title="${x}%"></i>`).join("")}</div><small>each day, 7 days</small></div>`;
}

function card(esc, meters) {
  const m = meters[0], one = meters.length === 1 && m.meter === "week", old = !meters.some((x) => x.today);
  const newest = meters.reduce((a, b) => (a.read_at > b.read_at ? a : b));
  const head = `<div class="pu-h"><b>${esc(m.name)}</b><small>${esc(readAt(newest))}</small></div>`;
  const entry = old ? `<div class="pu-entry">${meters.map((x) => enter(esc, x)).join("")}</div>` : "";
  if (old && daysAgo(newest.day) > 1) return `<div class="pu" data-platform="${esc(m.platform)}">${head}<p class="mut">No reading since ${esc(when(newest))} (${meters.map((x) => `${x.meter === "week" ? "" : esc(x.meter) + " "}${Number(x.used)}%`).join(", ")} then).</p>${entry}</div>`;
  const body = one
    ? `<div class="pu-n"><span class="big">${Number(m.used)}%</span><span class="of">used this week</span><span class="chg">${esc(change(m))}</span></div>${meter(m)}
       <div class="pu-sub"><span>${esc(resets(m))}${m.new_week && m.last_week != null ? `<br>Last week ended at ${Number(m.last_week)}%` : ""}</span>${bars(m)}</div>`
    : `${meters.map((x) => `<div class="pu-pool"><div class="l"><b>${esc(x.meter === "week" ? "This week" : x.meter)}</b><span>${Number(x.used)}% used · ${esc(change(x))}</span></div>${meter(x)}</div>`).join("")}
       <div class="pu-sub"><span>${esc(resets(newest))}</span></div>`;
  return `<div class="pu" data-platform="${esc(m.platform)}">${head}${body}${entry}</div>`;
}
const enter = (esc, m) => `<form class="pu-form" data-pu="${esc(m.platform)}" data-meter="${esc(m.meter)}" hidden><label>${m.meter === "week" ? "Percent used" : esc(m.meter) + ", percent used"} <input type="number" min="0" max="100" step="0.1" inputmode="decimal" required></label><button>Save</button></form>`;

export async function drawPlanUsage(el, { sb, esc }) {
  const r = await sb.rpc("owner_plan_usage");
  if (r.error || !Array.isArray(r.data)) return;   // a database released before this has no such function: show nothing
  const by = new Map();
  r.data.forEach((m) => by.set(m.platform, [...(by.get(m.platform) ?? []), m]));
  el.innerHTML = `<h2>AI plan usage</h2>${by.size ? [...by.values()].map((ms) => card(esc, ms)).join("")
    : '<p class="mut">No readings yet. A bot sends one with report_usage, or you can type a number in.</p>'}
    <details class="pu-add"><summary class="mut">Type in a number for a platform</summary><form class="pu-form" data-pu-new><label>Platform <select>${PLATFORMS.map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}</select></label><label>Percent used <input type="number" min="0" max="100" step="0.1" inputmode="decimal" required></label><button>Save</button></form></details>
    <p class="mut pu-msg" role="status"></p>`;
  el.querySelectorAll(".pu-entry").forEach((box) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = "Enter today's number";
    b.onclick = () => { box.querySelectorAll("form").forEach((f) => { f.hidden = false; }); b.remove(); box.querySelector("input")?.focus(); };
    box.prepend(b);
  });
  el.querySelectorAll("form.pu-form").forEach((f) => {
    f.onsubmit = async (e) => {
      e.preventDefault();
      const platform = f.dataset.pu ?? f.querySelector("select").value;
      const res = await sb.rpc("owner_report_usage", { p_platform: platform, p_used: Number(f.querySelector("input").value), p_meter: f.dataset.meter ?? null });
      if (res.error) { el.querySelector(".pu-msg").textContent = "That was not saved: " + res.error.message; return; }
      await drawPlanUsage(el, { sb, esc });
    };
  });
}
