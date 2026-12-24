// Consent page for the OAuth server. Only needs the project URL and publishable key (both public).
// The page's default project is set by data-project on <html>: consent.html is the demo, consent-personal.html the personal project.
const { createClient } = window.supabase;
const PROJECTS = { ...window.QP_PROJECTS,   // addresses and public keys live in web/projects.js
  local: ["http://127.0.0.1:54321", new URLSearchParams(location.search).get("key") ?? ""],
};
const q = new URLSearchParams(location.search);
const pickName = q.get("project") ?? document.documentElement.dataset.project;
const pick = Object.hasOwn(PROJECTS, pickName) && Array.isArray(PROJECTS[pickName]) ? PROJECTS[pickName] : PROJECTS[document.documentElement.dataset.project];
if (!Array.isArray(pick) || !pick[0] || !pick[1]) {   // projects.js missing or not filled in: say so instead of staying on "Loading…"
  document.getElementById("app").innerHTML = "<p class='err'>This page is not set up (web/projects.js is missing, or has no key for this project).</p>"; throw new Error("no project address");
}
const [url, key] = pick;
const id = q.get("authorization_id");
const sb = createClient(url, key, { auth: { experimental: { passkey: true } } });
const app = document.getElementById("app");
const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" }[c]));
const say = (html) => (app.innerHTML = html);

async function show() {
  if (!id) return say("<p class='err'>Missing authorization id. Start from the bot's connector.</p>");
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    say(`<p>Sign in to approve this bot.</p><input id="e" type="email" placeholder="Email" autocomplete="username">
      <input id="p" type="password" placeholder="Password" autocomplete="current-password"><button class="ok" id="go">Sign in</button><p class="err" id="m"></p>`);
    document.getElementById("go").onclick = async () => {
      const { error } = await sb.auth.signInWithPassword({ email: e.value, password: p.value });
      if (error) m.textContent = error.message; else show();
    };
    return;
  }
  const SS = await import("../app/second-step.js"); SS.init({ sb, esc });
  if (await SS.pendingChallenge()) return SS.drawChallenge(app, { required: true, url, done: show });   // password alone is not enough to approve a bot
  const { data, error } = await sb.auth.oauth.getAuthorizationDetails(id);
  if (error) return say(`<p class="err">${esc(error.message)}</p>`);
  // Anyone can register a client with any name, so the name proves nothing. What matters is who started this: you, just now.
  let host = "", okScheme = false; try { const u = new URL(data.redirect_uri); host = u.host; okScheme = u.protocol === "https:"; } catch { /* shown as unreadable */ }
  const KNOWN = ["claude.ai", "claude.com", "chatgpt.com", "openai.com", "grok.com", "x.com", "x.ai", "gemini.google.com", "google.com"];
  const known = okScheme && KNOWN.some((k) => host === k || host.endsWith("." + k));
  say(`<p class="err"><b>Stop and check.</b> Only approve if you started this connection yourself, a moment ago, from your own AI app. If a message, email or web page sent you here, tap Deny.</p>
    <p>An app called <b>${esc(data.client?.name)}</b> wants to connect as a bot. Anyone can choose that name: it is not checked.</p>
    <p>After you approve, you are sent back to:<br><b>${esc(host || "an address that could not be read")}</b><br><code>${esc(data.redirect_uri)}</code></p>
    <p class="${known ? "" : "err"}">${known ? "This address belongs to a known AI app." : "This address is not one of the AI apps this page recognises. Be extra careful."}</p>
    <p>It will join with <b>no lane and no powers</b> until you assign it a lane. You can pause it any time.</p>
    ${known ? "" : `<label><input type="checkbox" id="sure" style="width:auto"> I started this connection myself and I know this address.</label>`}
    <div class="row"><button class="ok" id="y" disabled>Approve (wait 5 seconds)</button><button class="no" id="n">Deny</button></div><p class="err" id="m"></p>`);
  { let left = 5; const yb = document.getElementById("y"), chk = document.getElementById("sure");
    const upd = () => { yb.disabled = left > 0 || (!!chk && !chk.checked); yb.textContent = left > 0 ? `Approve (wait ${left} seconds)` : "Approve"; };
    if (chk) chk.onchange = upd; upd(); const t = setInterval(() => { left--; upd(); if (left <= 0) clearInterval(t); }, 1000); }
  const go = async (fn) => {
    const { data: r, error: er } = await fn(id);
    if (er) m.textContent = er.message; else location.href = r.redirect_url;
  };
  y.onclick = async () => {   // the database remembers this approval came from a session that finished the second step
    const a = await sb.rpc("owner_allow_bot", { p_client: data.client?.id });
    if (a.error) { m.textContent = /owner_only/.test(a.error.message) ? "This sign-in has not finished the second step. Sign in again and use your security key." : a.error.message; return; }
    go((i) => sb.auth.oauth.approveAuthorization(i)); };
  n.onclick = () => go((i) => sb.auth.oauth.denyAuthorization(i));
}
show();
