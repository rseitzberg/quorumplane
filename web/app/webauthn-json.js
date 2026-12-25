// Browser side of WebAuthn: turns the server's JSON options into what navigator.credentials wants, and the answer back into
// JSON. Written out by hand (not parseCreationOptionsFromJSON / toJSON) so it also works on older iPhone Safari versions.
export const b2buf = (s) => { const t = s.replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(t + "=".repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0)).buffer; };
export const buf2b = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const desc = (d) => ({ type: d.type, id: b2buf(d.id) });   // no transport hints: the plain request is what iPhone Safari handles best over NFC
// The same request shape the stand-alone key test page sends (that one works on Robert's iPhone): ES256 and RS256 only,
// no extensions, no hints, a non-empty display name.
const ALGS = [-7, -257];
const shape = (o) => { const { extensions, hints, ...rest } = o; const algs = (o.pubKeyCredParams ?? []).filter((p) => ALGS.includes(p.alg));
  const out = { ...rest, pubKeyCredParams: algs.length ? algs : ALGS.map((alg) => ({ type: "public-key", alg })) };
  if (out.user) out.user = { ...out.user, displayName: out.user.displayName || out.user.name || "Owner" };
  if (out.authenticatorSelection) { const { requireResidentKey, ...sel } = out.authenticatorSelection; out.authenticatorSelection = sel; }
  return out; };

export async function createCredential(o) {
  const cred = await navigator.credentials.create({ publicKey: { ...shape(o), challenge: b2buf(o.challenge), user: { ...shape(o).user, id: b2buf(o.user.id) },
    excludeCredentials: (o.excludeCredentials ?? []).map(desc) } });
  return { id: cred.id, rawId: buf2b(cred.rawId), type: cred.type, authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
    clientExtensionResults: cred.getClientExtensionResults(),
    response: { clientDataJSON: buf2b(cred.response.clientDataJSON), attestationObject: buf2b(cred.response.attestationObject),
      transports: cred.response.getTransports?.() ?? [] } };
}
export async function getCredential(o) {
  const cred = await navigator.credentials.get({ publicKey: { ...(({ extensions, hints, ...r }) => r)(o), challenge: b2buf(o.challenge), allowCredentials: (o.allowCredentials ?? []).map(desc) } });
  return { id: cred.id, rawId: buf2b(cred.rawId), type: cred.type, authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
    clientExtensionResults: cred.getClientExtensionResults(),
    response: { clientDataJSON: buf2b(cred.response.clientDataJSON), authenticatorData: buf2b(cred.response.authenticatorData),
      signature: buf2b(cred.response.signature), userHandle: cred.response.userHandle ? buf2b(cred.response.userHandle) : undefined } };
}
