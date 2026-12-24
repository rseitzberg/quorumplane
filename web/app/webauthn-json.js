// Browser side of WebAuthn: turns the server's JSON options into what navigator.credentials wants, and the answer back into
// JSON. Written out by hand (not parseCreationOptionsFromJSON / toJSON) so it also works on older iPhone Safari versions.
export const b2buf = (s) => { const t = s.replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(t + "=".repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0)).buffer; };
export const buf2b = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const desc = (d) => ({ ...d, id: b2buf(d.id) });

export async function createCredential(o) {
  const cred = await navigator.credentials.create({ publicKey: { ...o, challenge: b2buf(o.challenge), user: { ...o.user, id: b2buf(o.user.id) },
    excludeCredentials: (o.excludeCredentials ?? []).map(desc) } });
  return { id: cred.id, rawId: buf2b(cred.rawId), type: cred.type, authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
    clientExtensionResults: cred.getClientExtensionResults(),
    response: { clientDataJSON: buf2b(cred.response.clientDataJSON), attestationObject: buf2b(cred.response.attestationObject),
      transports: cred.response.getTransports?.() ?? [] } };
}
export async function getCredential(o) {
  const cred = await navigator.credentials.get({ publicKey: { ...o, challenge: b2buf(o.challenge), allowCredentials: (o.allowCredentials ?? []).map(desc) } });
  return { id: cred.id, rawId: buf2b(cred.rawId), type: cred.type, authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
    clientExtensionResults: cred.getClientExtensionResults(),
    response: { clientDataJSON: buf2b(cred.response.clientDataJSON), authenticatorData: buf2b(cred.response.authenticatorData),
      signature: buf2b(cred.response.signature), userHandle: cred.response.userHandle ? buf2b(cred.response.userHandle) : undefined } };
}
