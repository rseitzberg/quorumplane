// The owner's second sign-in step: security keys (WebAuthn, for example a YubiKey), an optional authenticator
// app and one emergency (recovery) key. The factors live in Supabase Auth; the database decides what a session may do
// (public.is_owner() needs the second step once it is required). This file is only the screens.
// Keys are bound to a domain: window.QP.rpId (default: this page's host name) is that domain.

let sb, esc;
export function init(ctx) { ({ sb, esc } = ctx); }

const rpId = () => window.QP?.rpId || location.hostname;
const wa = () => ({ rpId: rpId(), rpOrigins: [location.origin] });
const $ = (id) => document.getElementById(id);
const say = (el, t, bad) => { if (el) { el.textContent = t; el.className = bad ? "warn" : "mut"; } };
// Some hosted Supabase projects refuse security keys outright (HTTP 422, "not currently supported"). Say so plainly and stop offering them.
const refused = (e) => /not currently supported|not supported|webauthn.*(disabled|not enabled)/i.test(e?.message ?? "");
const NOKEYS = "This Supabase project does not accept security-key second steps, so they cannot be added here. Nothing was changed, and you cannot get locked out by this. You can use passkeys instead (below), or the authenticator app.";
const keysOff = () => { try { return sessionStorage.getItem("qp_nokeys") === "1"; } catch { return false; } };
const markKeysOff = () => { try { sessionStorage.setItem("qp_nokeys", "1"); } catch { /* ignore */ } };
const nice = (e) => /not allowed|NotAllowed|abort/i.test(e?.message ?? e?.name ?? "") ? "That was cancelled or timed out. Try again and touch the key when it blinks." : (e?.message ?? String(e));

// Tell the rules server there is something to announce (fixed sentence to the owner's phone). Best effort, no answer needed.
export function nudgeAlerts(url) { try { fetch(`${url}/functions/v1/mcp/security-tick`, { method: "POST", mode: "no-cors", keepalive: true }); } catch { /* the 5 minute check does it */ } }

// ---- sign-in: after the password, if the account has a second step ----
export async function passkeyMode() { const ps = await pkState(); return !!(ps && ps.mode === "passkey"); }

export async function pendingChallenge() {
  const ps = await pkState();
  if (ps && ps.mode === "passkey" && ps.required) return ps.checked_in ? null : { passkey: true, state: ps };
  const a = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (a.error || !a.data) return null;
  if (a.data.nextLevel !== "aal2" || a.data.currentLevel === "aal2") return null;
  const f = await sb.auth.mfa.listFactors();
  return { factors: (f.data?.all ?? []).filter((x) => x.status === "verified") };
}

export async function drawChallenge(el, { required, url, done }) {
  const pc = await pendingChallenge(); if (pc?.passkey) return drawPasskeyChallenge(el, { url, done, state: pc.state });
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
  const ps = await pkState();
  if (ps && (ps.mode === "passkey" || ps.keys.length || pkChosen())) return drawPasskeySettings(main, { reload, ps });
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
      ${keysOff() && !keys.length ? `<p class="warn">${esc(NOKEYS)}</p><p><button data-usepk>Use passkeys instead</button></p>` : `<p><input id="ss_kname" placeholder="Name for the new key" maxlength="40"> <button data-addkey>Add a security key</button></p>`}</div>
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
      else if (d.usepk !== undefined) { try { localStorage.setItem("qp_passkeys", "1"); } catch { /* ignore */ } reload(); }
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


// ---- passkeys as the second step: password first, then a security key (see supabase/migrations/20261224250000_passkey_gate.sql) ----
const pkChosen = () => { try { return localStorage.getItem("qp_passkeys") === "1"; } catch { return false; } };
async function pkState() {
  if (!sb?.auth?.passkey) return null;
  const r = await sb.rpc("owner_passkey_state"); return r.error ? null : r.data;
}
const pkNice = (e) => /not allowed|NotAllowed|abort/i.test(e?.message ?? e?.name ?? "") ? "That was cancelled or timed out. Try again and touch the key when it blinks." : (e?.message ?? String(e));
async function pkRegister(name) {
  const before = new Set(((await sb.rpc("owner_passkey_state")).data?.keys ?? []).map((k) => k.id));
  const s = await sb.auth.passkey.startRegistration(); if (s.error) throw s.error;
  const o = s.data.options ?? s.data;
  const cred = await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(o.publicKey ?? o) });
  const v = await sb.auth.passkey.verifyRegistration({ challengeId: s.data.challenge_id, credential: cred.toJSON() }); if (v.error) throw v.error;
  const mine = ((await sb.rpc("owner_passkey_state")).data?.keys ?? []).find((k) => !before.has(k.id));   // the key just made
  if (name && mine) { try { await sb.auth.passkey.update({ passkeyId: mine.id, friendlyName: name }); } catch { /* the name is cosmetic */ } }
  return mine?.id;
}
async function pkSignInAndCheckIn() {   // a new session made by the key, then the check-in that ties it to the password sign-in
  const s = await sb.auth.passkey.startAuthentication(); if (s.error) throw s.error;
  const cred = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(s.data.options?.publicKey ?? s.data.options ?? s.data) });
  const v = await sb.auth.passkey.verifyAuthentication({ challengeId: s.data.challenge_id, credential: cred.toJSON() }); if (v.error) throw v.error;
  const c = await sb.rpc("owner_passkey_checkin"); if (c.error) throw c.error;
  return c.data === true;
}
const PK_REFUSED = "That key was not accepted. The password sign-in and the key must be within 10 minutes of each other, and the key must be one you approved. If it keeps failing, sign out and start again.";

function drawPasskeyChallenge(el, { url, done, state }) {
  const recovering = state.recovering;
  el.innerHTML = `<div id="signin"><img src="${new URL("icons/icon-192.png", import.meta.url).href}" alt="Quorumplane" width="96" height="96">
    <h2>Second step</h2>${recovering
      ? `<p class="mut">The emergency key was accepted and your old keys were removed. Add a new security key to finish.</p><input id="ss_name" placeholder="Name this key (for example Blue key)" value="Security key"><button class="yes" data-adopt>Add a security key</button>`
      : `<p class="mut">Your password was accepted. Now hold your security key to the phone (or touch it) and enter its PIN if asked.</p><button class="yes" data-pk>Use my security key</button>`}
    <p class="mut" id="ss_msg" role="status"></p>
    <details><summary>Lost your keys? Use the emergency key</summary>
      <p class="mut">The emergency key removes all registered keys so you can add a new one. It does not sign you in by itself, and it can be used once.</p>
      <input id="ss_rk" placeholder="Emergency key" autocomplete="off" autocapitalize="off" spellcheck="false"><button data-rk>Use the emergency key</button></details>
    <p><button data-out>Sign out</button></p></div>`;
  const msg = $("ss_msg");
  el.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
    try {
      if (d.pk !== undefined) { say(msg, "Touch your key…"); if (await pkSignInAndCheckIn()) done(); else say(msg, PK_REFUSED, true); }
      else if (d.adopt !== undefined) { say(msg, "Touch your key…"); const id = await pkRegister($("ss_name").value.trim() || "Security key");
        const a = await sb.rpc("owner_passkey_approve", { p_id: id }); if (a.error) return say(msg, a.error.message, true);
        say(msg, "Now sign in with it. Touch your key again…"); if (await pkSignInAndCheckIn()) done(); else say(msg, PK_REFUSED, true); }
      else if (d.rk !== undefined) {
        const r = await sb.rpc("owner_recovery_use", { p_key: $("ss_rk").value });
        if (r.error) return say(msg, /locked/.test(r.error.message) ? "Too many wrong tries. Wait an hour, or use the way back in from the Supabase dashboard (docs/SECURITY.md)." : /unavailable/.test(r.error.message) ? "There is no usable emergency key." : r.error.message, true);
        if (!r.data) return say(msg, "That emergency key is not right.", true);
        nudgeAlerts(url); drawPasskeyChallenge(el, { url, done, state: { ...state, recovering: true } }); }
      else if (d.out !== undefined) { await sb.auth.signOut({ scope: "local" }); location.reload(); }
    } catch (err) { say(msg, pkNice(err), true); }
  };
}

async function drawPasskeySettings(main, { reload, ps }) {
  const box = document.createElement("div"); box.id = "ss_box";
  const h1 = main.querySelector("h1"); if (h1) h1.after(box); else main.prepend(box);
  const approved = ps.keys.filter((k) => k.approved), loose = ps.keys.filter((k) => !k.approved), R = ps.recovery;
  const todo = [approved.length < 2 ? `add and approve two security keys (${approved.length} of 2)` : null, loose.length ? "approve or remove the unapproved key" : null,
    !R.exists ? "make an emergency key" : !R.tested ? "test the emergency key" : null, !ps.checked_in ? "sign in once with a key (button below)" : null].filter(Boolean);
  box.innerHTML = `<h2>Second step (security keys)</h2>
    <div class="t"><b>${ps.required ? "Required" : "Not required yet"}</b><div class="mut">${ps.required ? "Signing in takes your password and then a security key. Nothing in the app or the database answers to a password alone." : "Your password alone still opens everything. Add two keys and an emergency key, test them, then turn it on."}</div>
      ${ps.required ? `<p><button data-off>Turn off</button></p>` : `<p><button class="yes" data-on ${todo.length ? "disabled" : ""}>Require password and key</button> ${todo.length ? `<span class="mut">First: ${esc(todo.join(", then "))}.</span>` : ""}</p>`}</div>
    <div class="t"><b>Security keys</b><div class="mut">Keys work only on this address (${esc(rpId())}). Add at least two and keep one somewhere safe. A key you did not add yourself shows as unapproved and blocks sign-in until you remove it or use the emergency key.</div>
      ${ps.keys.map((k) => `<p>${esc(k.name || "key")} · ${k.approved ? "approved" : `<b class="warn">unapproved</b>`} · added ${esc(String(k.created_at).slice(0, 10))}
        ${k.approved ? "" : `<button data-approve="${esc(k.id)}">Approve</button>`} <button data-del="${esc(k.id)}">Remove</button></p>`).join("") || `<p class="mut">None yet.</p>`}
      <p><input id="ss_kname" placeholder="Name for the new key" maxlength="40"> <button data-addkey>Add a security key</button></p>
      <p><button data-signin>Sign in with a key now (test)</button></p></div>
    <div class="t"><b>Emergency key</b><div class="mut">${R.exists ? `${R.tested ? "Tested" : "Not tested"}.` : "None yet."} It is shown once and only a scrambled copy is kept. It removes all your keys so you can add new ones; it never signs you in by itself.</div>
      <p><button data-mkrk>${R.exists ? "Replace the emergency key" : "Make an emergency key"}</button></p><div id="ss_rkshow"></div>
      ${R.exists ? `<p><input id="ss_rktest" placeholder="Type the key to test it" autocomplete="off" autocapitalize="off" spellcheck="false"> <button data-rktest>Test</button></p>` : ""}</div>
    <p class="mut" id="ss_msg" role="status"></p>`;
  const msg = $("ss_msg");
  box.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b || b.disabled) return; const d = b.dataset;
    try {
      if (d.addkey !== undefined) { say(msg, "Touch your key…"); const id = await pkRegister($("ss_kname").value.trim() || "Security key");
        if (id) { const a = await sb.rpc("owner_passkey_approve", { p_id: id }); if (a.error) { say(msg, "The key was added but not approved: " + a.error.message, true); return; } } reload(); }
      else if (d.approve) { const a = await sb.rpc("owner_passkey_approve", { p_id: d.approve }); if (a.error) return say(msg, a.error.message, true); reload(); }
      else if (d.del) { if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to remove"; return; }
        const r = await sb.auth.passkey.delete({ passkeyId: d.del }); if (r.error) return say(msg, r.error.message, true); reload(); }
      else if (d.signin !== undefined) { say(msg, "Touch your key…"); if (await pkSignInAndCheckIn()) location.reload(); else say(msg, PK_REFUSED, true); }
      else if (d.mkrk !== undefined) { const r = await sb.rpc("owner_recovery_regenerate"); if (r.error) return say(msg, r.error.message, true);
        $("ss_rkshow").innerHTML = `<div class="t"><b>Your emergency key. It is shown once.</b><p><code style="word-break:break-all">${esc(r.data)}</code></p><p class="mut">Save it now in your password manager, and print or write it down for a safe place. Then reload this page and test it.</p></div>`; }
      else if (d.rktest !== undefined) { const r = await sb.rpc("owner_recovery_test", { p_key: $("ss_rktest").value }); if (r.error) return say(msg, /locked/.test(r.error.message) ? "Locked for an hour after wrong tries." : r.error.message, true); if (!r.data) return say(msg, "That is not the emergency key.", true); reload(); }
      else if (d.on !== undefined) { const r = await sb.rpc("owner_passkey_set_required", { p_on: true }); if (r.error) return say(msg, r.error.message, true); reload(); }
      else if (d.off !== undefined) { const r = await sb.rpc("owner_passkey_set_required", { p_on: false }); if (r.error) return say(msg, r.error.message, true); reload(); }
    } catch (err) { say(msg, pkNice(err), true); }
  };
}
