// A stand-alone check that a security key works here: no login, no server, no stored data. Registers a key for this page's
// host name, asks it to sign a fresh challenge, and verifies that signature in the browser itself (WebCrypto).
const $ = (id) => document.getElementById(id);
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (buf) => new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
const out = $("out"), lines = [];
const note = (cls, text) => { const li = document.createElement("li"); li.className = cls; li.textContent = text; out.append(li); lines.push((cls === "ok" ? "OK   " : cls === "bad" ? "FAIL " : "     ") + text); $("sum").textContent = summary(); };
const env = () => `Page: ${location.host}. Browser: ${navigator.userAgent}`;
const summary = () => env() + "\n" + lines.join("\n");
$("where").textContent = `Keys made here only work on ${location.hostname}.`;
let cred = null;

const flagsOf = (authData) => { const f = authData[32]; return { up: !!(f & 1), uv: !!(f & 4), be: !!(f & 8), bs: !!(f & 16) }; };
const derToRaw = (der) => { // ECDSA signature: DER -> r||s (32 bytes each)
  let i = 2; if (der[1] & 0x80) i += der[1] & 0x7f;
  const rd = () => { i++; let len = der[i++]; let v = der.slice(i, i + len); i += len; while (v.length > 32 && v[0] === 0) v = v.slice(1); const o = new Uint8Array(32); o.set(v, 32 - v.length); return o; };
  const r = rd(), s = rd(); return new Uint8Array([...r, ...s]);
};

$("reg").onclick = async () => {
  out.textContent = ""; lines.length = 0; cred = null; $("chk").disabled = true;
  try {
    const c = await navigator.credentials.create({ publicKey: { challenge: rnd(32), rp: { name: "Key test", id: location.hostname },
      user: { id: rnd(16), name: "keytest", displayName: "Key test" }, pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { residentKey: "discouraged", userVerification: "required" }, attestation: "none", timeout: 120000 } });
    const r = c.response, ad = new Uint8Array(r.getAuthenticatorData ? r.getAuthenticatorData() : new ArrayBuffer(0));
    note("ok", "The key was registered.");
    note("info", `Connection: ${(r.getTransports?.() ?? []).join(", ") || "not reported"}. Kind: ${c.authenticatorAttachment ?? "not reported"}.`);
    if (ad.length > 32) { const f = flagsOf(ad); note(f.uv ? "ok" : "bad", f.uv ? "The key's PIN was used (user verification)." : "The key did NOT use a PIN. Set a PIN on the key and try again."); note(f.be ? "info" : "info", f.be ? "This is a copyable (synced) passkey, not a single hardware key." : "Single device key (not copied anywhere)."); }
    else note("info", "This browser does not report the key's flags.");
    cred = { id: c.rawId, alg: r.getPublicKeyAlgorithm?.(), spki: r.getPublicKey?.() };
    if (!cred.spki) note("bad", "This browser cannot give the public key, so the check in step 2 cannot run.");
    $("chk").disabled = !cred.spki;
  } catch (e) { note("bad", "Registering failed: " + (e?.name ?? "") + " " + (e?.message ?? e)); }
};

$("chk").onclick = async () => {
  try {
    const challenge = rnd(32);
    const a = await navigator.credentials.get({ publicKey: { challenge, rpId: location.hostname, allowCredentials: [{ type: "public-key", id: cred.id }], userVerification: "required", timeout: 120000 } });
    const r = a.response, ad = new Uint8Array(r.authenticatorData), cdj = new Uint8Array(r.clientDataJSON), client = JSON.parse(new TextDecoder().decode(cdj));
    const f = flagsOf(ad), rpHash = await sha256(new TextEncoder().encode(location.hostname));
    note(client.type === "webauthn.get" && client.challenge === b64u(challenge) ? "ok" : "bad", "The key answered this page's fresh challenge.");
    note(client.origin === location.origin ? "ok" : "bad", "The answer names this address: " + client.origin);
    note(ad.slice(0, 32).every((v, i) => v === rpHash[i]) ? "ok" : "bad", "The answer is tied to this site name.");
    note(f.up ? "ok" : "bad", f.up ? "You touched the key." : "No touch was reported.");
    note(f.uv ? "ok" : "bad", f.uv ? "The key's PIN was used." : "No PIN was used. Set a PIN on the key.");
    const data = new Uint8Array([...ad, ...(await sha256(cdj))]), sig = new Uint8Array(r.signature);
    const es = cred.alg === -7;
    const key = await crypto.subtle.importKey("spki", cred.spki, es ? { name: "ECDSA", namedCurve: "P-256" } : { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const good = await crypto.subtle.verify(es ? { name: "ECDSA", hash: "SHA-256" } : { name: "RSASSA-PKCS1-v1_5" }, key, es ? derToRaw(sig) : sig, data);
    note(good ? "ok" : "bad", good ? "The signature is correct for the key registered in step 1." : "The signature did not match.");
    const counter = new DataView(ad.buffer, ad.byteOffset + 33, 4).getUint32(0);
    note("info", `Signature counter: ${counter}.`);
    note(good && f.up && f.uv ? "ok" : "bad", good && f.up && f.uv ? "Result: this key works here with its PIN." : "Result: not fully working, see the lines above.");
  } catch (e) { note("bad", "Checking failed: " + (e?.name ?? "") + " " + (e?.message ?? e)); }
};
