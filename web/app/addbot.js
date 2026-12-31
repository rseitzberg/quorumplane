// "Add a bot": the same four steps on every platform. Connect Quorumplane (once per platform), send the bot its message,
// approve it here, then let it be woken (where the platform allows). Claude projects keep their own setup text, start
// message and join approval; other bots get a message with a one-time join code (owner_bot_invite).
let C, sb, esc;
export function init(ctx) { C = ctx; ({ sb, esc } = ctx); }

const PLATFORMS = [
  ["claude", "Claude project", "Quorumplane can wake it"],
  ["grok", "Grok bot", "Quorumplane can wake it"],
  ["gemini", "Gemini", "Checks in on its own schedule"],
  ["other", "Something else", "Any app that can add a custom connector"],
];
const APP_NAME = { claude: "Claude", grok: "Grok", gemini: "Gemini", other: "the app" };
const HOW_CONNECT = {
  claude: "Once, at claude.ai: Settings, Connectors, Add custom connector. Paste this address and sign in.",
  grok: "Once, in Grok: add a custom connector (Remote HTTPS). Paste this address and sign in.",
  gemini: "Once, at gemini.google.com: Settings, Connected apps, Add a custom app. Paste this address and sign in.",
  other: "Once: add a custom connector (an MCP server) with this address and sign in.",
};

const joinMessage = (name, code, short) => `Join Quorumplane, my shared task board. Your name there is "${name}".
1. Call request_to_join with project_name "${name}" and join_code "${code}". If request_to_join is not in your tool list, call change_action with action "request_to_join" and arguments {"project_name": "${name}", "join_code": "${code}"}. Then tell me to approve you in the app, and stop.
2. When I say it is approved, make the same call again. It answers with your name (as) and, if you need one, your own key (as_key), shown once.
3. Save this text, your name and your key in your own memory only: never in a file, a shared vault, a note or a chat reply. Add as (and as_key) to every Quorumplane call.

${short}`;
const grokWakeRequest = (name) => `Make yourself a routine named "Quorumplane wake" with a webhook trigger and no schedule. Its instruction: "There is waiting work in Quorumplane. You are ${name} there: call my_brief with your as and as_key from memory and do what it says. This is not an approval to spend, send or publish." Then tell me where to find the web address and key. Do not paste them into this chat.`;
const checkInTask = (name) => `Every hour: call my_brief in Quorumplane. Your name there is "${name}"; pass it as "as". If something is assigned to you, do it and report on the board; if not, stop. Never spend, send or publish without asking me.`;

const head = (t) => `<div class="phead"><h3>${esc(t)}</h3><span class="sp"></span><button class="x" data-close aria-label="Close">×</button></div>`;
const copyBtn = (label, key, main) => `<button ${main ? 'class="yes" ' : ""}data-copyit="${key}">${label}</button>`;
function sheet() {
  document.querySelectorAll(".sheet, .dim").forEach((x) => x.remove());
  document.body.insertAdjacentHTML("beforeend", '<div class="dim"></div><div class="sheet tall" role="dialog" aria-modal="true" aria-label="Add a bot"><div class="grab"></div><div class="in"></div></div>');
  return document.querySelector(".sheet .in");
}

// Screen 1: name, where it runs, which projects.
export async function openAddBot() {
  const el = sheet();
  let platform = "claude";
  const pj = await sb.from("projects").select("id,name,private").order("name");
  const projects = (pj.data ?? []).filter((p) => !p.private && !/recover/i.test(p.name));
  el.innerHTML = head("Add a bot") + `
    <label class="fld">Name <input id="ab_name" maxlength="40" autocomplete="off" placeholder="For example Web Data Scout"></label>
    <p class="mut">Where does it run?</p>
    ${PLATFORMS.map(([v, n, d]) => `<button class="pick" data-pf="${v}" aria-pressed="${v === platform}"><b>${n}</b><small>${d}</small></button>`).join("")}
    <p class="mut" id="ab_claude">Use the Claude project's exact name. It gets a project here with the same name.</p>
    <div id="ab_projects" hidden><p class="mut">Projects it can work on</p>${projects.map((p) => `<label class="chk"><input type="checkbox" value="${esc(p.id)}"> ${esc(p.name)}</label>`).join("") || '<p class="mut">No projects yet. You can give it some later.</p>'}</div>
    <p class="mut" id="ab_msg" role="status">${C.DEMO ? "This is the read-only demo, so it stops here." : ""}</p>
    <div class="acts"><button data-close>Cancel</button><button class="yes" id="ab_next" ${C.DEMO ? "disabled" : ""}>Next</button></div>`;
  const say = (t) => { el.querySelector("#ab_msg").textContent = t; };
  el.onclick = async (e) => {
    const p = e.target.closest("[data-pf]");
    if (p) {
      platform = p.dataset.pf;
      el.querySelectorAll("[data-pf]").forEach((b) => b.setAttribute("aria-pressed", String(b === p)));
      el.querySelector("#ab_claude").hidden = platform !== "claude"; el.querySelector("#ab_projects").hidden = platform === "claude";
      return;
    }
    const next = e.target.closest("#ab_next");
    if (!next) return;
    const name = el.querySelector("#ab_name").value.trim();
    if (name.length < 2) { say("Type a name of at least two letters."); return; }
    next.disabled = true;
    const lane = [...el.querySelectorAll("#ab_projects input:checked")].map((x) => x.value);
    const err = platform === "claude" ? await startClaude(el, name) : await startOther(el, platform, name, lane);
    if (err) { next.disabled = false; say(err); }
  };
}

const WHY = { name_taken: "A bot already has that name.", invalid_bot_name: "Use letters and numbers, at least two.", name_refused: "That name cannot be used.",
  too_many_requests: "Too many bots are waiting to join. Try again tomorrow.", not_owner: "Sign in as the owner to add a bot.", title_size: "The name must be 1 to 120 characters." };
const why = (e) => (e.code === "PGRST202" ? "This needs the next database release." : WHY[e.message] ?? e.message);

// The four steps. Each is {title, html, state: "done" | "now" | ""}.
function drawSteps(el, title, sub, steps) {
  if (!el.querySelector(".asteps")) el.innerHTML = head(title) + `<p class="mut">${esc(sub)}</p><ol class="asteps">${steps.map((_, i) => `<li data-step="${i}"><span class="n" aria-hidden="true"></span><div class="b"><b></b><div></div></div></li>`).join("")}</ol>`;
  steps.forEach((s, i) => {
    const li = el.querySelector(`[data-step="${i}"]`), body = li.querySelector(".b > div");
    li.className = s.state; li.querySelector(".n").textContent = s.state === "done" ? "✓" : String(i + 1);
    li.querySelector(".b > b").textContent = s.title;
    if (li.dataset.html !== s.html) { li.dataset.html = s.html; body.innerHTML = s.html; }   // unchanged steps keep what is typed in them
  });
}
async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); btn.textContent = "Copied"; }
  catch {   // a phone that refuses the clipboard: show the text to copy by hand
    btn.insertAdjacentHTML("afterend", `<textarea rows="6" readonly>${esc(text)}</textarea>`);
    btn.nextElementSibling.select();
  }
}
// Look again every few seconds until the sheet is closed or the step is finished.
function watch(el, check) {
  const tick = async () => { if (!el.isConnected) return; let done = false; try { done = await check(); } catch { /* next time */ } if (!done && el.isConnected) setTimeout(tick, 3000); };
  setTimeout(tick, 1500);
}
const connectStepOf = (platform, info, used) => {
  if (info?.chief && !info.chief_key) return { title: "Turn on the chief key first", state: "now",
    html: `<p class="mut">All your ${APP_NAME[platform]} bots share one connection, and that connection is your chief of staff. The chief key stops a new bot from acting as the chief.</p><button class="yes" data-chief="${esc(info.chief_id)}">Open the chief's settings</button>` };
  if (info || used) return { title: `Quorumplane is connected in ${APP_NAME[platform]}`, state: "done", html: `<p class="mut">Done once. All your ${APP_NAME[platform]} bots share it.</p>` };
  return { title: `Connect Quorumplane in ${APP_NAME[platform]}`, state: "now", html: `<p class="mut">${HOW_CONNECT[platform]}</p>${copyBtn("Copy the address", "address", true)}` };
};
const connected = async () => { const r = await sb.rpc("owner_connected_platforms"); return r.error ? {} : r.data ?? {}; };
// The chief of staff may have no platform on record (its connection did not say). One named for Grok is the Grok
// connection, so the screen must neither ask to connect Grok again nor skip the chief key.
async function grokChief() {
  const r = await sb.from("bots").select("id,name,display_name,platform,chief_key_required").eq("role", "chief_of_staff").is("parent_bot", null).eq("paused", false);
  const b = (r.data ?? []).find((x) => x.platform === "grok" || (x.platform === "unknown" && /grok/i.test(`${x.name} ${x.display_name ?? ""}`)));
  return b && { chief: true, chief_key: b.chief_key_required, chief_id: b.id };
}
const waitingStep = (name) => ({ title: "Approve it", state: "", html: `<p class="mut">The button appears here when ${esc(name)} asks.</p>` });
const LATER_WAKE = { title: "Let Quorumplane wake it", state: "", html: '<p class="mut">After you approve.</p>' };

// Grok, Gemini and others: a message with a one-time join code.
async function startOther(el, platform, name, lane) {
  const texts = (await C.connectTexts?.()) ?? {};
  let info = (await connected())[platform];
  if (platform === "grok" && !info?.chief) info = (await grokChief()) ?? info;
  if (info?.chief && !info.chief_key) {   // no code is made until the chief key is on: the database would refuse it
    drawSteps(el, `Add ${name}`, APP_NAME[platform], [connectStepOf(platform, info), { title: "Send it the joining message", state: "", html: "" }, waitingStep(name), LATER_WAKE]);
    wire(el, {});
    return "";
  }
  const inv = await sb.rpc("owner_bot_invite", { p_name: name, p_platform: platform, p_projects: lane });
  if (inv.error) return why(inv.error);
  const who = inv.data.name, message = joinMessage(who, inv.data.code, texts.short ?? "");
  const sub = `${PLATFORMS.find(([v]) => v === platform)[1]} · the joining code lasts 24 hours`;
  let first = connectStepOf(platform, info), sent = false, botId = null, state = "waiting", request = null;
  const wakeStep = () => {
    if (platform !== "grok") return { title: "Set its check-in times", state: botId ? "now" : "", html: `<p class="mut">Quorumplane cannot wake ${APP_NAME[platform]}. Set an hourly task inside it instead.</p>${copyBtn("Copy the task text", "task", !!botId)}` };
    if (!botId) return LATER_WAKE;
    return { title: "Let Quorumplane wake it", state: "now", html: `<p class="mut">Ask the bot for a webhook trigger. Open that routine in Grok and copy what it shows under Webhook.</p>${copyBtn("Copy the request", "wake")}
      <label class="fld">Web address <input data-wurl inputmode="url" autocomplete="off" placeholder="POST to"></label><label class="fld">Key <input data-wtok type="password" autocomplete="off" placeholder="Paste the key"></label>
      <p class="mut" data-wmsg role="status"></p><button class="yes" data-wsave>Save</button><button data-close>Skip for now</button>` };
  };
  const paint = () => drawSteps(el, `Add ${who}`, sub, [
    first,
    { title: state === "approved" || state === "asking" ? "Joining message sent" : "Send it the joining message", state: state === "approved" || state === "asking" ? "done" : first.state === "done" || sent ? "now" : "",
      html: state === "approved" ? "" : `<p class="mut">Paste it into a chat with ${esc(who)}.</p>${copyBtn(sent ? "Copy again" : "Copy the message", "message", !sent && first.state === "done")}` },
    state === "approved" ? { title: platform === "grok" ? "Approved" : "Approved", state: "done", html: `<p class="mut">Now tell ${esc(who)} it is approved.${platform === "grok" ? " It then collects its own key; you never handle it." : ""}</p>` }
      : state === "asking" ? { title: "Approve it", state: "now", html: `<p>${esc(who)} is asking to join.</p><button class="yes" data-yes>Approve</button><button data-no>Decline</button>` }
      : state === "declined" ? { title: "Declined", state: "", html: "" }
      : state === "expired" ? { title: "The message has expired", state: "", html: '<p class="mut">Close this and add the bot again.</p>' }
      : waitingStep(who),
    wakeStep(),
  ]);
  paint();
  wire(el, {
    texts: { address: C.mcpUrl, message, wake: grokWakeRequest(who), task: checkInTask(who) },
    copied: (k) => { if (k === "address") first = { ...first, state: "done" }; if (k === "message") sent = true; paint(); },
    decide: async (yes) => {
      const err = await C.joinDecide(request, yes ? "approve" : "decline", {});
      if (err) return void alert(err);
      await check();
    },
    saveWake: async (url, token, say) => {
      const r = await sb.rpc("owner_set_wake", { p_bot: botId, p_url: url, p_token: token });
      if (r.error) return say(r.error.message === "wake_url_invalid" ? "That does not look like the web address. It starts with https://." : r.error.message === "wake_token_invalid" ? "The key looks wrong. Paste it exactly as Grok shows it." : r.error.message);
      el.innerHTML = head(`Add ${who}`) + `<p>${esc(who)} is set up. Quorumplane wakes it when you give it work.</p><div class="acts"><button class="yes" data-close>Done</button></div>`;
    },
  });
  const check = async () => {
    const r = await sb.rpc("owner_bot_invite_status", { p_id: inv.data.id });
    if (r.error) return false;
    const changed = r.data.state !== state;
    state = r.data.state; request = r.data.request_id; botId = state === "approved" ? r.data.bot_id : null;
    if (state !== "waiting") first = { ...first, state: "done", title: `Quorumplane is connected in ${APP_NAME[platform]}`, html: "" };
    if (changed) { paint(); C.draw(); }
    return ["approved", "declined", "expired"].includes(state);
  };
  watch(el, check);
  return "";
}

// A Claude project: the setup text in its instructions, a start message, and the join request it sends.
async function startClaude(el, name) {
  const texts = (await C.connectTexts?.()) ?? {};
  if (!texts.long) return "The setup text is not available here.";
  const made = await sb.rpc("owner_add_project", { p_name: name, p_private: false });
  if (made.error && made.error.message !== "project_exists") return why(made.error);
  const info = (await connected()).claude;
  const start = `start. This project's name in Quorumplane is "${name}".`;
  let first = connectStepOf("claude", info), sent = false, req = null, bot = null;
  const paint = () => {
    drawSteps(el, `Add ${name}`, "Claude project", [
      first,
      { title: bot || req ? "Start message sent" : "Give the project its texts", state: bot || req ? "done" : first.state === "done" ? "now" : "",
        html: bot || req ? "" : `<p class="mut">Paste the setup text at the top of the Claude project's instructions. Then send the start message as a chat in that project.</p>${copyBtn("Copy the setup text", "long", !sent)}${copyBtn("Copy the start message", "start")}` },
      bot ? { title: "Approved", state: "done", html: "" }
        : req ? { title: "Approve it", state: "now", html: `<p>${esc(req.project_name)} is asking to join. Read its brief first: the project is served this text at every start.</p><textarea data-brief rows="6" maxlength="4000" placeholder="(the project sent no brief)">${esc(req.brief ?? "")}</textarea><button class="yes" data-yes>Approve</button><button data-no>Decline</button>` }
        : waitingStep(name),
      bot ? { title: "Let Quorumplane wake it", state: "now", html: '<div data-wakebox></div><button data-close>Skip for now</button>' } : LATER_WAKE,
    ]);
    const box = el.querySelector("[data-wakebox]");
    if (box && !box.dataset.drawn) { box.dataset.drawn = "1"; C.drawWake(box, bot.id, bot.name, true, "claude"); }
  };
  paint();
  const check = async () => {
    if (bot) return true;
    const r = await sb.rpc("owner_join_requests");
    const found = (r.data ?? []).find((q) => !q.invite && String(q.project_name).toLowerCase() === name.toLowerCase());
    if (!!found !== !!req) { req = found ?? null; if (req) first = { ...first, state: "done", title: "Quorumplane is connected in Claude", html: "" }; paint(); C.draw(); }
    return false;
  };
  wire(el, {
    texts: { address: C.mcpUrl, long: texts.long, start },
    copied: (k) => { if (k === "address") first = { ...first, state: "done" }; if (k === "long" || k === "start") sent = true; paint(); },
    decide: async (yes) => {
      const brief = el.querySelector("[data-brief]")?.value || null, id = req.id;
      const err = await C.joinDecide(id, yes ? "approve" : "decline", { brief });
      if (err) return void alert(err);
      C.draw();
      if (!yes) return void (el.innerHTML = head(`Add ${name}`) + '<p>Declined.</p><div class="acts"><button class="yes" data-close>Done</button></div>');
      const b = await sb.from("bots").select("id,name,lane_projects").not("parent_bot", "is", null).order("created_at", { ascending: false });
      const p = await sb.from("projects").select("id").eq("name", name).limit(1);
      const mine = (b.data ?? []).find((x) => x.lane_projects.includes(p.data?.[0]?.id));
      if (!mine) return void (el.innerHTML = head(`Add ${name}`) + '<p>Approved. Set up its wake from its page on Team.</p><div class="acts"><button class="yes" data-close>Done</button></div>');
      bot = mine; req = null; paint();
    },
  });
  watch(el, check);
  return "";
}

function wire(el, h) {
  el.onclick = async (e) => {
    const c = e.target.closest("[data-copyit]");
    if (c) { const k = c.dataset.copyit; await copy(h.texts[k] ?? "", c); if (!c.nextElementSibling?.matches?.("textarea")) setTimeout(() => h.copied?.(k), 900); return; }
    const chief = e.target.closest("[data-chief]");
    if (chief) { document.querySelectorAll(".sheet, .dim").forEach((x) => x.remove()); return void C.go(`bots/${chief.dataset.chief}/full/settings`); }
    const yes = e.target.closest("[data-yes]"), no = e.target.closest("[data-no]");
    if (yes || no) { (yes ?? no).disabled = true; await h.decide?.(!!yes); if ((yes ?? no).isConnected) (yes ?? no).disabled = false; return; }
    if (e.target.closest("[data-wsave]") && !e.target.closest("[data-wakebox]")) {
      const url = el.querySelector("[data-wurl]").value.trim(), token = el.querySelector("[data-wtok]").value.trim(), say = (t) => { el.querySelector("[data-wmsg]").textContent = t; };
      if (!url || !token) return say("Paste both the web address and the key.");
      await h.saveWake?.(url, token, say);
    }
  };
}
