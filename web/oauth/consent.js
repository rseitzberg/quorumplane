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
const sb = createClient(url, key);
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
  const { data, error } = await sb.auth.oauth.getAuthorizationDetails(id);
  if (error) return say(`<p class="err">${esc(error.message)}</p>`);
  say(`<p><b>${esc(data.client?.name)}</b> wants to connect as a bot.</p>
    <p>It will join with <b>no lane and no powers</b> until you assign it a lane. You can pause it any time.</p>
    <p>Redirects to: <code>${esc(data.redirect_uri)}</code></p>
    <div class="row"><button class="ok" id="y">Approve</button><button class="no" id="n">Deny</button></div><p class="err" id="m"></p>`);
  const go = async (fn) => {
    const { data: r, error: er } = await fn(id);
    if (er) m.textContent = er.message; else location.href = r.redirect_url;
  };
  y.onclick = () => go((i) => sb.auth.oauth.approveAuthorization(i));
  n.onclick = () => go((i) => sb.auth.oauth.denyAuthorization(i));
}
show();
