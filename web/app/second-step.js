// The owner's second sign-in step: security keys (WebAuthn, for example a YubiKey), an optional authenticator
// app and one emergency (recovery) key. The factors live in Supabase Auth; the database decides what a session may do
// (public.is_owner() needs the second step once it is required). This file is only the screens.
// Keys are bound to a domain: window.QP.rpId (default: this page's host name) is that domain.

import { createCredential, getCredential } from "./webauthn-json.js";

let sb, esc, projectUrl;
export function init(ctx) { ({ sb, esc } = ctx); projectUrl = ctx.url; }

const rpId = () => window.QP?.rpId || location.hostname;
const wa = () => ({ rpId: rpId(), rpOrigins: [location.origin] });
const $ = (id) => document.getElementById(id);
const say = (el, t, bad) => { if (el) { el.textContent = t; el.className = bad ? "warn" : "mut"; } };
// Some hosted Supabase projects refuse security keys outright (HTTP 422, "not currently supported"). Say so plainly and stop offering them.
const refused = (e) => /not currently supported|not supported|webauthn.*(disabled|not enabled)/i.test(e?.message ?? "");
const NOKEYS = "This Supabase project does not accept security-key second steps, so they cannot be added that way. Nothing was changed, and you cannot get locked out by this. You can use our own key check instead, or the authenticator app.";
const keysOff = () => { try { return sessionStorage.getItem("qp_nokeys") === "1"; } catch { return false; } };
const markKeysOff = () => { try { sessionStorage.setItem("qp_nokeys", "1"); } catch { /* ignore */ } };
const nice = (e) => /not allowed|NotAllowed|abort/i.test(e?.message ?? e?.name ?? "") ? "That was cancelled or timed out. Try again and touch the key when it blinks." : (e?.message ?? String(e));

// Tell the rules server there is something to announce (fixed sentence to the owner's phone). Best effort, no answer needed.
export function nudgeAlerts(url) { try { fetch(`${url}/functions/v1/mcp/security-tick`, { method: "POST", mode: "no-cors", keepalive: true }); } catch { /* the 5 minute check does it */ } }

// ---- sign-in: after the password, if the account has a second step ----
export async function keyCheckMode() { const ks = await kcState(); return !!(ks && ks.mode === "key_check"); }

export async function pendingChallenge() {
  const ks = await kcState();
  if (ks && ks.mode === "key_check" && ks.required) return ks.verified ? null : { keycheck: true, state: ks };
  const a = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (a.error || !a.data) return null;
  if (a.data.nextLevel !== "aal2" || a.data.currentLevel === "aal2") return null;
  const f = await sb.auth.mfa.listFactors();
  return { factors: (f.data?.all ?? []).filter((x) => x.status === "verified") };
}

export async function drawChallenge(el, { required, url, done }) {
  const pc = await pendingChallenge(); if (pc?.keycheck) return drawKeyChallenge(el, { url, done });
  const fs = (await pendingChallenge())?.factors ?? [];
  const keys = fs.filter((f) => f.factor_type === "webauthn"), totp = fs.filter((f) => f.factor_type === "totp");
  el.innerHTML = `<div id="signin"><img src="${new URL("icons/icon-192.png", import.meta.url).href}" alt="Quorumplane" width="96" height="96">
    <h2>Second step</h2><p class="mut">Your password was accepted. Finish signing in with ${keys.length ? "a security key" : "your authenticator app"}.</p>
    ${keys.map((k) => `<button class="yes" data-key="${esc(k.id)}">Use security key: ${esc(k.friendly_name || "key")}</button>`).join("")}
    ${totp.map((t) => `<input id="ss_code_${esc(t.id)}" inputmode="numeric" autocomplete="one-time-code" placeholder="6-digit code from ${esc(t.friendly_name || "your authenticator app")}"><button data-totp="${esc(t.id)}">Check the code</button>`).join("")}
    <p class="mut" id="ss_msg" role="status"></p>
    <details><summary>Lost your keys? Use the emergency key</summary>
      <p class="mut">The emergency key removes your registered keys so you can add a new one. It does not sign you in by itself, and it can be used once.</p>
      <input id="ss_rk" placeholder="Emergency key" autocomplete="off" autocapitalize="off" spellcheck="false"><button data-rk>Use the emergency key</button></details>
    ${required ? "" : `<p><button data-skip>Continue without the second step (not required yet)</button></p>`}
    <p><button data-out>Sign out</button></p></div>`;
  const msg = $("ss_msg");
  el.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
    if (d.key) { say(msg, "Touch your key…"); const r = await sb.auth.mfa.webauthn.authenticate({ factorId: d.key, webauthn: wa() });
      if (r.error) return say(msg, nice(r.error), true); done(); }
    else if (d.totp) { const r = await sb.auth.mfa.challengeAndVerify({ factorId: d.totp, code: $("ss_code_" + d.totp).value.trim() });
      if (r.error) return say(msg, "That code was not accepted.", true); done(); }
    else if (d.rk !== undefined) {
      const r = await sb.rpc("owner_recovery_use", { p_key: $("ss_rk").value });
      if (r.error) return say(msg, /locked/.test(r.error.message) ? "Too many wrong tries. Wait an hour, or use the way back in from the Supabase dashboard (docs/SECURITY.md)." : /unavailable/.test(r.error.message) ? "There is no usable emergency key (none made, or already used)." : r.error.message, true);
      if (!r.data) return say(msg, "That emergency key is not right.", true);
      nudgeAlerts(url); drawEnrollAfterRecovery(el, { url, done }); }
    else if (d.skip !== undefined) done({ skip: true });
    else if (d.out !== undefined) { await sb.auth.signOut({ scope: "local" }); location.reload(); }
  };
}

export function drawEnrollAfterRecovery(el, { done }) {
  el.innerHTML = `<div id="signin"><h2>Add a new security key</h2><p class="mut">The second step is required, and this account has no security key. Add one to finish signing in (if you just used the emergency key, it is now used up: make a new one in Settings afterwards).</p>
    <input id="ss_name" placeholder="Name this key (for example Blue key)" value="Security key"><button class="yes" data-add>Add a security key</button><p class="mut" id="ss_msg" role="status"></p></div>`;
  el.onclick = async (e) => { if (!e.target.closest("[data-add]")) return;
    say($("ss_msg"), "Touch your key…"); const r = await sb.auth.mfa.webauthn.register({ friendlyName: $("ss_name").value.trim() || "Security key", webauthn: wa() });
    if (r.error) return say($("ss_msg"), refused(r.error) ? NOKEYS : nice(r.error), true); done(); };
}

// ---- Settings ----
export async function drawSettings(main, { reload }) {
  const ks = await kcState();
  if (ks && (ks.mode === "key_check" || ks.has_keys || kcChosen())) return drawKeySettings(main, { reload, ks });
  const st = await sb.rpc("owner_second_step_state");
  if (st.error || !st.data) return;   // not the owner (or an older database): no section
  const S = st.data, box = document.createElement("div"); box.id = "ss_box";
  const h1 = main.querySelector("h1"); if (h1) h1.after(box); else main.prepend(box);
  const keys = S.factors.filter((f) => f.type === "webauthn" && f.status === "verified"), tot = S.factors.filter((f) => f.type === "totp" && f.status === "verified");
  const R = S.recovery, tested = keys.filter((k) => k.tested).length;
  const todo = [keys.length < 2 || tested < 2 ? `test two security keys (${tested} of 2 tested)` : null, !R.exists ? "make an emergency key" : !R.tested ? "test the emergency key" : null].filter(Boolean);
  box.innerHTML = `<h2>Second step</h2>
    <div class="t"><b>${S.required ? "Required" : "Not required yet"}</b><div class="mut">${S.required ? "Nothing in the app or the database answers to your login without the second step." : "Your password alone still opens everything. Add two security keys and an emergency key, test each, then turn it on."}</div>
      ${S.required ? `<p><button data-off>Turn off</button></p>` : `<p><button class="yes" data-on ${todo.length ? "disabled" : ""}>Require the second step</button> ${todo.length ? `<span class="mut">First: ${esc(todo.join(", then "))}.</span>` : ""}</p>`}</div>
    <div class="t"><b>Security keys</b><div class="mut">Keys work only on this address (${esc(rpId())}). Add at least two, and keep one somewhere safe.</div>
      ${keys.map((k) => `<p>${esc(k.name || "key")} · ${k.tested ? "tested" : "not tested"} <button data-test="${esc(k.id)}">Test</button> <button data-del="${esc(k.id)}">Remove</button></p>`).join("") || `<p class="mut">None yet.</p>`}
      ${keysOff() && !keys.length ? `<p class="warn">${esc(NOKEYS)}</p><p><button data-usekc>Use our own key check instead</button></p>` : `<p><input id="ss_kname" placeholder="Name for the new key" maxlength="40"> <button data-addkey>Add a security key</button></p>`}</div>
    <div class="t"><b>Authenticator app (optional)</b>
      ${tot.map((k) => `<p>${esc(k.name || "app")} <button data-del="${esc(k.id)}">Remove</button></p>`).join("")}
      ${tot.length ? "" : `<p><button data-addtotp>Add an authenticator app</button></p><div id="ss_totp"></div>`}</div>
    <div class="t"><b>Emergency key</b><div class="mut">${R.exists ? `Made ${esc(String(R.created_at).slice(0, 10))}, ${R.tested ? "tested" : "not tested"}.` : R.used_at ? "Used. Make a new one." : "None yet."} It is shown once and only a scrambled copy is kept. It removes your keys so you can add a new one; it never signs you in by itself.</div>
      <p><button data-mkrk>${R.exists ? "Replace the emergency key" : "Make an emergency key"}</button></p><div id="ss_rkshow"></div>
      ${R.exists ? `<p><input id="ss_rktest" placeholder="Type the key to test it" autocomplete="off" autocapitalize="off" spellcheck="false"> <button data-rktest>Test</button></p>` : ""}</div>
    <p class="mut" id="ss_msg" role="status"></p><details><summary>Recent security events</summary><div id="ss_log" class="mut">Loading…</div></details>`;
  const msg = $("ss_msg");
  sb.rpc("owner_security_log").then((r) => { $("ss_log").innerHTML = (r.data ?? []).map((e) => `<div>${esc(String(e.at).replace("T", " ").slice(0, 16))} · ${esc(String(e.kind).replace(/_/g, " "))}</div>`).join("") || "Nothing yet."; });
  box.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b || b.disabled) return; const d = b.dataset;
    try {
      if (d.addkey !== undefined) { say(msg, "Touch your key…"); const r = await sb.auth.mfa.webauthn.register({ friendlyName: $("ss_kname").value.trim() || "Security key", webauthn: wa() }); if (r.error) { if (refused(r.error)) { markKeysOff(); reload(); return; } return say(msg, nice(r.error), true); } reload(); }
      else if (d.test) { say(msg, "Touch the key you want to test…"); const r = await sb.auth.mfa.webauthn.authenticate({ factorId: d.test, webauthn: wa() }); if (r.error) return say(msg, nice(r.error), true);
        const m = await sb.rpc("owner_factor_mark_tested", { p_factor: d.test }); if (m.error) return say(msg, "The test did not count: " + m.error.message, true); reload(); }
      else if (d.del) { if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to remove"; return; }
        const r = await sb.auth.mfa.unenroll({ factorId: d.del }); if (r.error) return say(msg, r.error.message, true); reload(); }
      else if (d.usekc !== undefined) { try { localStorage.setItem("qp_keycheck", "1"); } catch { /* ignore */ } reload(); }
      else if (d.addtotp !== undefined) { const r = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app" }); if (r.error) return say(msg, r.error.message, true);
        const q = r.data.totp; $("ss_totp").innerHTML = `<img alt="QR code to scan" width="180" height="180" src="${esc(q.qr_code)}"><p class="mut">Or type this key into the app: <code>${esc(q.secret)}</code></p><input id="ss_tc" inputmode="numeric" placeholder="6-digit code"> <button data-vtotp="${esc(r.data.id)}">Finish</button>`; }
      else if (d.vtotp) { const r = await sb.auth.mfa.challengeAndVerify({ factorId: d.vtotp, code: $("ss_tc").value.trim() }); if (r.error) return say(msg, "That code was not accepted.", true); reload(); }
      else if (d.mkrk !== undefined) { const r = await sb.rpc("owner_recovery_regenerate"); if (r.error) return say(msg, r.error.message, true);
        $("ss_rkshow").innerHTML = `<div class="t"><b>Your emergency key. It is shown once.</b><p><code id="ss_rkv" style="word-break:break-all">${esc(r.data)}</code></p><p class="mut">Save it now in your password manager, and print or write it down for a safe place. Then test it below.</p><button data-cprk>Copy</button></div>`; $("ss_rkshow").dataset.k = r.data;
        if (!$("ss_rktest")) $("ss_rkshow").insertAdjacentHTML("beforeend", `<p><input id="ss_rktest" placeholder="Type the key to test it" autocomplete="off" autocapitalize="off" spellcheck="false"> <button data-rktest>Test</button></p>`); }
      else if (d.cprk !== undefined) { await navigator.clipboard?.writeText($("ss_rkshow").dataset.k).catch(() => {}); say(msg, "Copied."); }
      else if (d.rktest !== undefined) { const r = await sb.rpc("owner_recovery_test", { p_key: $("ss_rktest").value }); if (r.error) return say(msg, /locked/.test(r.error.message) ? "Locked for an hour after wrong tries." : r.error.message, true); if (!r.data) return say(msg, "That is not the emergency key.", true); reload(); }
      else if (d.on !== undefined) { const r = await sb.rpc("owner_second_step_set_required", { p_on: true }); if (r.error) return say(msg, r.error.message, true); reload(); }
      else if (d.off !== undefined) { const r = await sb.rpc("owner_second_step_set_required", { p_on: false }); if (r.error) return say(msg, r.error.message, true); reload(); }
    } catch (err) { say(msg, nice(err), true); }
  };
}


// ---- our own key check: password first, then a security key checked by the `key` function (see docs/SECOND_STEP.md) ----
// Hosted Supabase (*.supabase.co) refuses security-key second steps, so there our own key check is the way from the start; a local or self-hosted stack that accepts them keeps the older screen unless the owner picks ours.
const hostedRefuses = () => /^https:\/\/[a-z0-9]+\.supabase\.co/.test(projectUrl ?? "") && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const kcChosen = () => { try { return hostedRefuses() || localStorage.getItem("qp_keycheck") === "1"; } catch { return hostedRefuses(); } };
async function kcState() { const r = await sb.rpc("owner_keycheck_state"); return r.error ? null : r.data; }
const kcNice = (e) => /not allowed|NotAllowed|abort/i.test(e?.message ?? e?.name ?? "") ? "That was cancelled or timed out (" + (e?.name ?? "error") + "). Try again and touch the key when it blinks." : `${e?.message ?? String(e)}${e?.name && e.name !== "Error" ? " (" + e.name + ")" : ""}`;
const KC_WORDS = { sign_in_first: "Sign in again.", not_allowed: "Adding a key needs a key sign-in first.", no_keys: "No security key is registered.", not_verified: "That key was not accepted. Check that you entered its PIN and are on the right address.",
  bad_challenge: "That took too long or was used already. Try again.", unknown_key: "That is not one of your registered keys.", counter: "That key looks like a copy (its counter did not go up).", owner_only: "This is only for the owner." };
async function kcCall(route, body) {
  const t = (await sb.auth.getSession()).data.session?.access_token;
  const r = await fetch(`${projectUrl}/functions/v1/key/${route}`, { method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(KC_WORDS[j.error] ?? "The key check refused: " + (j.error ?? r.status));
  return j;
}
// Safari lets a page start a key request only straight from a tap (and over NFC it ignores one that comes after a wait),
// so the one-time challenge is fetched BEFORE the tap and the key call is the first thing the tap does.
const PRE = {};   // kind ("register" | "verify") -> { k, v, at }: the server keeps one open challenge per kind, so one entry each
const preKey = (route, body) => route + JSON.stringify(body ?? {});
async function kcPrepare(route, body) { klog(`preparing ${route} request`); let v; try { v = await kcCall(route + "-options", body); } catch (e) { klog(`prepare ${route} FAILED: ${e?.name ?? ""} ${e?.message ?? e}`); throw e; } klog(`prepared ${route} request ok`); PRE[route] = { k: preKey(route, body), v, at: Date.now() }; return v; }
const kcFresh = (route, body) => { const e = PRE[route]; return e && e.k === preKey(route, body) && Date.now() - e.at < 80000 ? e.v : null; };
// keep a prepared challenge alive (they last 2 minutes) for as long as the element is on screen
function kcKeepReady(el, route, body, onReady, onError) {
  const go = () => { if (!el.isConnected) return clearInterval(t); kcPrepare(route, body).then(() => onReady?.()).catch((e) => { console.warn("key request not ready:", e?.message); onError?.(e); }); };
  const t = setInterval(go, 60000); go();
}
function kcRegisterNow(name, o) { const credP = createCredential(o.options);   // called synchronously inside the tap
  return credP.then((cred) => kcCall("register-verify", { challenge_id: o.challenge_id, response: cred, name })); }
function kcVerifyNow(o) { const credP = getCredential(o.options);
  return credP.then((cred) => kcCall("verify-finish", { challenge_id: o.challenge_id, response: cred })); }

function drawKeyChallenge(el, { url, done }) {
  el.innerHTML = `<div id="signin"><img src="${new URL("icons/icon-192.png", import.meta.url).href}" alt="Quorumplane" width="96" height="96">
    <h2>Second step</h2><p class="mut">Your password was accepted. Now hold your security key to the phone (or touch it) and enter its PIN if asked.</p>
    <button class="yes" data-kc>Use my security key</button>
    <p class="mut" id="ss_msg" role="status"></p>
    <details><summary>Lost your keys, or the key check is down? Use the emergency key</summary>
      <p class="mut">The emergency key signs you in once, without a key. It is then used up: make a new one in Settings and look over your keys.</p>
      <input id="ss_rk" placeholder="Emergency key" autocomplete="off" autocapitalize="off" spellcheck="false"><button data-rk>Use the emergency key</button></details>
    <p><button data-out>Sign out</button></p></div>`;
  const msg = $("ss_msg");
  say(msg, "Getting ready…");
  kcKeepReady(el, "verify", undefined, () => { if (!/Touch/.test(msg.textContent)) say(msg, "Ready. Tap the button, then touch your key."); }, (e) => say(msg, "Could not get the key request ready: " + kcNice(e) + " Tap the button to try again.", true));
  el.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
    try {
      if (d.kc !== undefined) { const o = kcFresh("verify"); klog(`tap: sign-in key; request ready=${!!o}; ${klogState()}`); if (!o) { say(msg, "Getting ready… one moment."); try { await kcPrepare("verify"); say(msg, "Ready. Tap the button once more, then touch your key."); } catch (e) { say(msg, "Could not get the key request ready: " + kcNice(e), true); } return; }
        say(msg, "Touch your key…"); PRE.verify = null; klog("browser key call started"); await kcVerifyNow(o); done(); }
      else if (d.rk !== undefined) {
        const r = await sb.rpc("owner_recovery_use", { p_key: $("ss_rk").value });
        if (r.error) return say(msg, /locked/.test(r.error.message) ? "Too many wrong tries. Wait an hour, or use the way back in from the Supabase dashboard (docs/SECURITY.md)." : /unavailable/.test(r.error.message) ? "There is no usable emergency key." : r.error.message, true);
        if (!r.data) return say(msg, "That emergency key is not right.", true);
        nudgeAlerts(url); try { sessionStorage.setItem("qp_emergency", "1"); } catch { /* ignore */ } done(); }
      else if (d.out !== undefined) { await sb.auth.signOut({ scope: "local" }); location.reload(); }
    } catch (err) { say(msg, kcNice(err), true); }
  };
}

// Does the saved key address fit the page we are on? (A key made for another address is refused by the browser.)
const KEY_UI = "key-ui 2026-12-25c";
// "https://App.example.com/" and "https://app.example.com" are the same origin: compare and save the plain form
const normOrigins = (str) => String(str ?? "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => { try { return new URL(x).origin; } catch { return x.replace(/\/+$/, "").toLowerCase(); } }).join(",");
const rpFits = (rp) => { rp = String(rp ?? "").trim().toLowerCase(); const h = location.hostname.toLowerCase(); return !!rp && (h === rp || h.endsWith("." + rp)); };
const siteFits = (site) => rpFits(site?.rp_id) && normOrigins(site?.origins).split(",").includes(location.origin);
// a small plain-text log the owner can copy; it never holds tokens, challenges, key ids, e-mail or user ids
const KLOG = [];
let KHEAD = () => "";
const klog = (t) => { KLOG.push(new Date().toISOString().slice(11, 19) + " " + t); const el = document.getElementById("ss_klog"); if (el) { el.value = KHEAD() + "\n" + KLOG.join("\n"); el.scrollTop = el.scrollHeight; } };
const klogState = () => `focus=${document.hasFocus()} activation=${navigator.userActivation?.isActive ?? "n/a"}`;
const onLocalHost = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

async function drawKeySettings(main, { reload, ks }) {
  const box = document.createElement("div"); box.id = "ss_box";
  const h1 = main.querySelector("h1"); if (h1) h1.after(box); else main.prepend(box);
  const keys = ks.keys ?? [], used = keys.filter((k) => k.last_used_at), R = ks.recovery ?? {}, site = ks.site ?? {};
  const fits = siteFits(site) || onLocalHost(), sugRp = rpFits(site.rp_id) || onLocalHost() ? (site.rp_id ?? "") : location.hostname, sugOr = fits ? normOrigins(site.origins) : location.origin;
  KHEAD = () => `${KEY_UI}\npage: ${location.origin}\nsaved key domain: ${site.rp_id ?? "(none)"}\nsaved addresses: ${site.origins ?? "(none)"}\nsaved fits this page: ${fits}\nlockdown/standalone: ${matchMedia("(display-mode: standalone)").matches ? "home-screen app" : "browser"}`;
  const todo = [keys.length < 2 || used.length < keys.length ? `add two keys and use each once (${used.length} of ${Math.max(2, keys.length)} used)` : null, !R.exists ? "make an emergency key" : !R.tested ? "test the emergency key" : null, !ks.verified ? "sign in once with a key (Test button)" : null].filter(Boolean);
  let emergency = ""; try { if (sessionStorage.getItem("qp_emergency") === "1") { emergency = `<p class="warn">The emergency key was just used and is spent. Make a new one below, then look over your keys and remove any you do not recognise.</p>`; sessionStorage.removeItem("qp_emergency"); } } catch { /* ignore */ }
  box.innerHTML = `<h2>Second step (security keys)</h2>${emergency}
    <div class="t"><b>${ks.required ? "Required" : "Not required yet"}</b><div class="mut">${ks.required ? "Signing in takes your password and then a security key. Nothing in the app or the database answers to a password alone." : "Your password alone still opens everything. Add two keys and an emergency key, use each once, then turn it on."}</div>
      ${ks.required ? `<p><button data-off>Turn off</button></p>` : `${keys.length ? `<p class="mut">Tick every key that is yours. A key you do not recognise must be removed first.</p>${keys.map((k) => `<p><label><input type="checkbox" data-own="${esc(k.id)}"> ${esc(k.name || "key")} (added ${esc(String(k.created_at).slice(0, 10))})</label></p>`).join("")}` : ""}<p><button class="yes" data-on disabled>Require password and key</button> ${todo.length ? `<span class="mut">First: ${esc(todo.join(", then "))}.</span>` : ""}</p>`}</div>
    ${ks.required ? "" : `<div class="t"><b>Step 1: the address the keys are tied to</b><div class="mut">A security key only works on the web address it was made for. ${fits ? "Yours is saved and matches this page." : `<b>The saved address (${esc(site.rp_id ?? "none")}) does not match this page (${esc(location.hostname)}), so adding a key is switched off until you save the address below.</b>`} The key domain is usually your site's domain (for example example.com); the address is the full web address of this app, as in your browser's address bar.</div>
      <p><input id="ss_rp" value="${esc(sugRp)}" placeholder="example.com" aria-label="Key domain"> <input id="ss_or" value="${esc(sugOr)}" placeholder="https://app.example.com" aria-label="App address"> <button data-site>Save</button></p></div>`}
    <div class="t"><b>Step 2: security keys</b><div class="mut">Keys work only on this address: ${esc(site.rp_id ?? "?")}. Add at least two and keep one somewhere safe. A key you do not recognise: remove it.</div>
      ${keys.map((k) => `<p>${esc(k.name || "key")} · added ${esc(String(k.created_at).slice(0, 10))} · ${k.last_used_at ? `<b class="okbadge">✓ Tested</b> (used ${esc(String(k.last_used_at).slice(0, 10))})` : `<b class="nobadge">Not tested yet</b>`} <button data-test="${esc(k.credential_id)}">Test</button> <button data-del="${esc(k.id)}">Remove</button></p>`).join("") || `<p class="mut">None yet.</p>`}
      <p><input id="ss_kname" placeholder="Name for the new key" maxlength="40"> <button data-addkey ${fits ? "" : "disabled"}>Add a security key</button></p><p id="ss_kstat" class="mut" role="status">${fits ? "Getting ready…" : `This button is off because the saved address does not match this page. Saved: ${esc(site.rp_id ?? "none")} and ${esc(site.origins ?? "none")}. This page: ${esc(location.hostname)} and ${esc(location.origin)}. Save the address in Step 1 (the boxes are filled in for you).`}</p>
      <details><summary class="mut">Key log (copy this if something fails)</summary><textarea id="ss_klog" readonly rows="9" style="width:100%;font:12px/1.3 monospace" aria-label="Key log"></textarea></details></div>
    <div class="t"><b>Emergency key</b><div class="mut">${R.exists ? (R.tested ? `<b class="okbadge">✓ Tested</b>` : `<b class="nobadge">Not tested yet: type it below and tap Test</b>`) : "None yet."} It is shown once and only a scrambled copy is kept. It signs you in once without a key (if the key check is down or every key is lost), then it is used up.</div>
      <p><button data-mkrk>${R.exists ? "Replace the emergency key" : "Make an emergency key"}</button></p><div id="ss_rkshow"></div>
      ${R.exists ? `<p><input id="ss_rktest" placeholder="Type the key to test it" autocomplete="off" autocapitalize="off" spellcheck="false"> <button data-rktest>Test</button></p>` : ""}</div>
    <p class="mut" id="ss_msg" role="status"></p>`;
  const msg = $("ss_msg");
  const kmsg = $("ss_kstat"); klog(`settings drawn; saved fits=${fits}; ${klogState()}`);   // status line right under the key buttons (the general one at the bottom can be off screen)
  if (fits && !ks.required) kcKeepReady(box, "register", undefined, () => { if (kmsg?.isConnected && !/Touch/.test(kmsg.textContent)) say(kmsg, "Ready. Name the key if you like, tap Add a security key, then touch the key."); }, (e) => say(kmsg, "Could not get the key request ready: " + kcNice(e) + " Tap Add a security key to try again.", true));
  const doneNote = (t) => { try { sessionStorage.setItem("qp_keydone", t); } catch { /* ignore */ } reload(); };   // survives the redraw
  try { const n = sessionStorage.getItem("qp_keydone"); if (n) { sessionStorage.removeItem("qp_keydone"); const bn = document.createElement("div"); bn.className = "t keydone"; bn.setAttribute("role", "status"); bn.innerHTML = `<b class="okbadge">✓ ${esc(n)}</b>`; box.prepend(bn); bn.scrollIntoView?.({ block: "center" }); } } catch { /* ignore */ }
  const owned = () => [...box.querySelectorAll("[data-own]")];
  const refreshOn = () => { const on = box.querySelector("[data-on]"); if (on) on.disabled = !!todo.length || !owned().length || !owned().every((c) => c.checked); };
  box.onchange = refreshOn;
  box.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b || b.disabled) return; const d = b.dataset;
    try {
      if (d.addkey !== undefined) { const o = kcFresh("register"); klog(`tap: add key; request ready=${!!o}; ${klogState()}`); if (!o) { say(kmsg, "Getting ready… one moment."); try { await kcPrepare("register"); say(kmsg, "Ready. Tap Add a security key once more, then touch the key."); } catch (e) { say(kmsg, "Could not get the key request ready: " + kcNice(e), true); } return; }
        say(kmsg, "Touch your key…"); const nm = $("ss_kname").value.trim() || "Security key"; PRE.register = null; klog("browser key call started"); try { await kcRegisterNow(nm, o); klog("key registered"); } catch (e) { klog(`browser/key call FAILED: ${e?.name ?? ""} ${e?.message ?? e}`); say(kmsg, "The key was not added: " + kcNice(e), true); kcPrepare("register").catch(() => {}); return; } doneNote(`Key added: ${nm}. Now tap Test beside it so it counts.`); }
      else if (d.test) { const body = { only: d.test }, o = kcFresh("verify", body); klog(`tap: test key; request ready=${!!o}; ${klogState()}`); if (!o) { say(kmsg, "Getting ready…"); try { await kcPrepare("verify", body); say(kmsg, "Ready. Tap Test once more, then touch the key."); } catch (e) { say(kmsg, "Could not get the key request ready: " + kcNice(e), true); } return; }
        say(kmsg, "Touch the key you want to test…"); PRE.verify = null; klog("browser key call started"); try { await kcVerifyNow(o); klog("key test ok"); } catch (e) { klog(`browser/key call FAILED: ${e?.name ?? ""} ${e?.message ?? e}`); say(kmsg, "The test failed: " + kcNice(e), true); return; } doneNote("Key tested: it works."); }
      else if (d.del) { if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to remove"; return; }
        const r = await sb.rpc("owner_key_remove", { p_id: d.del }); if (r.error) return say(msg, /last_key/.test(r.error.message) ? "You cannot remove the last key while the second step is required." : r.error.message, true); doneNote("Key removed."); }
      else if (d.site !== undefined) { const r = await sb.rpc("owner_keycheck_set_site", { p_rp: $("ss_rp").value.trim(), p_origins: normOrigins($("ss_or").value) }); if (r.error) return say(msg, "That address was not accepted.", true); doneNote("Address saved."); }
      else if (d.mkrk !== undefined) { const r = await sb.rpc("owner_recovery_regenerate"); if (r.error) return say(msg, r.error.message, true);
        $("ss_rkshow").innerHTML = `<div class="t keydone"><b class="okbadge">✓ New emergency key made. It is NOT tested yet.</b><br><b>Your emergency key. It is shown once.</b><p><code style="word-break:break-all">${esc(r.data)}</code></p><p class="mut">Save it now in your password manager, and print or write it down for a safe place. Then reload this page and test it.</p></div>`; }
      else if (d.rktest !== undefined) { const r = await sb.rpc("owner_recovery_test", { p_key: $("ss_rktest").value }); if (r.error) return say(msg, /locked/.test(r.error.message) ? "Locked for an hour after wrong tries." : r.error.message, true); if (!r.data) return say(msg, "That is not the emergency key.", true); doneNote("Emergency key tested: it is correct, and it is not used up."); }
      else if (d.on !== undefined) { const r = await sb.rpc("owner_keycheck_set_required", { p_on: true, p_keys: owned().map((c) => c.dataset.own) }); if (r.error) return say(msg, /confirm_keys/.test(r.error.message) ? "The keys ticked are not exactly the keys on the account. Reload and try again." : r.error.message, true); doneNote("Require is ON. From now on signing in takes your password and then a security key."); }
      else if (d.off !== undefined) { const r = await sb.rpc("owner_keycheck_set_required", { p_on: false }); if (r.error) return say(msg, r.error.message, true); doneNote("Require is off. A password alone opens the app again."); }
    } catch (err) { say(msg, kcNice(err), true); }
  };
}
