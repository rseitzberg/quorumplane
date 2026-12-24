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
const NOKEYS = "This Supabase project does not accept security keys, so they cannot be added here. Nothing was changed, and you cannot get locked out by this. Use the authenticator app, or see docs/SECOND_STEP.md for other options.";
const keysOff = () => { try { return sessionStorage.getItem("qp_nokeys") === "1"; } catch { return false; } };
const markKeysOff = () => { try { sessionStorage.setItem("qp_nokeys", "1"); } catch { /* ignore */ } };
const nice = (e) => /not allowed|NotAllowed|abort/i.test(e?.message ?? e?.name ?? "") ? "That was cancelled or timed out. Try again and touch the key when it blinks." : (e?.message ?? String(e));

// Tell the rules server there is something to announce (fixed sentence to the owner's phone). Best effort, no answer needed.
export function nudgeAlerts(url) { try { fetch(`${url}/functions/v1/mcp/security-tick`, { method: "POST", mode: "no-cors", keepalive: true }); } catch { /* the 5 minute check does it */ } }

// ---- sign-in: after the password, if the account has a second step ----
export async function pendingChallenge() {
  const a = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (a.error || !a.data) return null;
  if (a.data.nextLevel !== "aal2" || a.data.currentLevel === "aal2") return null;
  const f = await sb.auth.mfa.listFactors();
  return { factors: (f.data?.all ?? []).filter((x) => x.status === "verified") };
}

export async function drawChallenge(el, { required, url, done }) {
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
      ${keysOff() && !keys.length ? `<p class="warn">${esc(NOKEYS)}</p>` : `<p><input id="ss_kname" placeholder="Name for the new key" maxlength="40"> <button data-addkey>Add a security key</button></p>`}</div>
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
