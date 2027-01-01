// Security-key check for the owner's second sign-in step. The browser asks for a one-time challenge tied to ITS session, the
// key signs it, and this function checks the signature with SimpleWebAuthn (a maintained WebAuthn library; no hand-written

//
// Routes (POST, JSON, Authorization: Bearer <the user's access token>):
//   /register-options  /register-verify   add a key (needs a verified session once the requirement is on)
//   /verify-options    /verify-finish     prove a key for this session
// Checked here: the user and session come from the access token (validated by Supabase Auth); the challenge is single use and
// expires after 2 minutes (database); the site address and relying party id match the project's settings; the key's PIN was
// used (user verification required); the signature counter went up (database).
// @ts-ignore vendored bundle (see vendor/README.md)
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse }
  from "./vendor/simplewebauthn-server-14.2.1.js";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
// The server's own database key. Supabase is retiring the old service_role key (early 2027), so the new secret key is used
// wherever the platform provides one. A new secret key is not a JWT: it goes only in the apikey header.
function serviceKey(): string {
  try { const k = (JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>).default; if (k) return k; } catch { /* older platform */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const SERVICE = serviceKey();
const SERVICE_HEADERS: Record<string, string> = SERVICE.startsWith("sb_secret_") ? { apikey: SERVICE } : { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` };
type Json = Record<string, unknown>;

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function rpc(fn: string, args: Json): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { ...SERVICE_HEADERS, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  const t = await r.text();
  if (!r.ok) { let m = t; try { m = (JSON.parse(t) as Json).message as string; } catch { /* keep text */ } return { ok: false, error: String(m).slice(0, 80) }; }
  try { return { ok: true, data: t ? JSON.parse(t) : null }; } catch { return { ok: true, data: t }; }
}

// who is calling, and which session: Supabase Auth validates the token; the session id is read from the validated token
async function caller(req: Request): Promise<{ user: string; session: string } | null> {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = (await r.json()) as Json;
  try {
    const p = JSON.parse(new TextDecoder().decode(unb64u(token.split(".")[1]))) as Json;
    if (typeof u.id !== "string" || typeof p.session_id !== "string" || p.sub !== u.id) return null;
    return { user: u.id, session: p.session_id };
  } catch { return null; }
}

const cors = (req: Request): Record<string, string> => ({
  "Access-Control-Allow-Origin": req.headers.get("origin") ?? "*", "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" });
const reply = (req: Request, body: Json, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const fail = (req: Request, code: string, status = 400) => reply(req, { error: code }, status);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const path = new URL(req.url).pathname.replace(/\/+$/, "").split("/").pop() ?? "";
  const who = await caller(req);
  if (!who) return fail(req, "sign_in_first", 401);
  let body: Json = {};
  try { const t = await req.text(); if (t.length > 20000) return fail(req, "too_big"); body = t ? JSON.parse(t) : {}; } catch { return fail(req, "bad_json"); }

  try {
    if (path === "register-options" || path === "verify-options") {
      const kind = path === "register-options" ? "register" : "verify";
      const b = await rpc("key_begin", { p_user: who.user, p_session: who.session, p_kind: kind });
      if (!b.ok) return fail(req, b.error ?? "refused", 403);
      const d = b.data as Json;
      let keys = (d.keys as Json[]).map((k) => ({ id: String(k.credential_id), transports: k.transports as never }));
      if (kind === "verify" && typeof body.only === "string") keys = keys.filter((k) => k.id === body.only);   // "use this key" (Settings test button)
      if (kind === "verify" && !keys.length) return fail(req, "no_keys", 403);
      const challenge = unb64u(String(d.challenge));
      const options = kind === "register"
        ? await generateRegistrationOptions({ rpName: "Quorumplane", rpID: String(d.rp_id), userName: String(d.email ?? "owner"), userID: new TextEncoder().encode(who.user), challenge,
            attestationType: "none", excludeCredentials: keys, authenticatorSelection: { residentKey: "discouraged", userVerification: "required" }, timeout: 120000 })
        : await generateAuthenticationOptions({ rpID: String(d.rp_id), challenge, allowCredentials: keys, userVerification: "required", timeout: 120000 });
      return reply(req, { challenge_id: d.challenge_id, options });
    }
    if (path === "register-verify" || path === "verify-finish") {
      const kind = path === "register-verify" ? "register" : "verify";
      const site = await rpc("key_begin_site", {});
      const ch = await rpc("key_take_challenge", { p_id: String(body.challenge_id), p_user: who.user, p_session: who.session, p_kind: kind });
      if (!ch.ok) return fail(req, "bad_challenge", 403);
      const s = site.data as Json, origins = String(s.origins).split(",").map((x) => x.trim()).filter(Boolean).map((x) => { try { return new URL(x).origin; } catch { return x; } }), rpID = String(s.rp_id);
      const response = body.response as never;
      if (kind === "register") {
        const v = await verifyRegistrationResponse({ response, expectedChallenge: String(ch.data), expectedOrigin: origins, expectedRPID: rpID, requireUserVerification: true });
        if (!v.verified || !v.registrationInfo) return fail(req, "not_verified", 403);
        const c = v.registrationInfo.credential;
        const st = await rpc("key_store", { p_user: who.user, p_session: who.session, p_credential: c.id, p_public_key: b64u(c.publicKey), p_counter: c.counter,
          p_transports: c.transports ?? [], p_name: String(body.name ?? ""), p_aaguid: v.registrationInfo.aaguid ?? null });
        if (!st.ok) return fail(req, st.error ?? "refused", 403);
        return reply(req, { ok: true, id: st.data });
      }
      const credId = String((response as Json).id ?? "");
      const k = await rpc("key_lookup", { p_user: who.user, p_credential: credId });
      if (!k.ok || !k.data) return fail(req, "unknown_key", 403);
      const kd = k.data as Json;
      const v = await verifyAuthenticationResponse({ response, expectedChallenge: String(ch.data), expectedOrigin: origins, expectedRPID: rpID, requireUserVerification: true,
        credential: { id: credId, publicKey: unb64u(String(kd.public_key)), counter: Number(kd.counter), transports: kd.transports as never } });
      if (!v.verified) return fail(req, "not_verified", 403);
      const m = await rpc("key_mark_verified", { p_user: who.user, p_session: who.session, p_key: kd.id, p_counter: v.authenticationInfo.newCounter });
      if (!m.ok) return fail(req, m.error ?? "refused", 403);
      return reply(req, { ok: true });
    }
    return fail(req, "not_found", 404);
  } catch {
    return fail(req, "not_verified", 403);   // any library error (wrong site, wrong challenge, no PIN, bad signature) is a plain refusal
  }
});
