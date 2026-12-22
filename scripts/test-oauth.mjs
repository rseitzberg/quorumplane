// End-to-end OAuth check against the local stack: a new client registers itself, the owner
// approves it, the client gets a token with PKCE and calls the rules server, which creates
// the bot on first use. Fictional data only.
// Needs: supabase start (OAuth server on), supabase functions serve --no-verify-jwt --env-file
// with PUBLIC_URL=http://127.0.0.1:54321. Env: ANON_KEY, SERVICE_KEY (from supabase status).
import { createHash, randomBytes } from "node:crypto";
const API = process.env.API_URL ?? "http://127.0.0.1:54321";
const MCP = `${API}/functions/v1/mcp`;
const ANON = process.env.ANON_KEY, SERVICE = process.env.SERVICE_KEY;
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
let failed = 0, n = 0;
const check = (name, ok, extra = "") => { n++; if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${n} ${name} ${ok ? "" : extra}`); };
const j = async (r) => { try { return await r.json(); } catch { return null; } };
const call = (token, body) => fetch(MCP, { method: "POST",
  headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body) });

// 0. start clean so the script can be re-run: no owner yet, no OAuth bots
const sh = { apikey: SERVICE, authorization: `Bearer ${SERVICE}` };
await fetch(`${API}/rest/v1/owners?user_id=not.is.null`, { method: "DELETE", headers: sh });
await fetch(`${API}/rest/v1/bots?oauth_client_id=not.is.null`, { method: "DELETE", headers: sh });

// 1. unauthenticated -> 401 with a pointer to the metadata
const r0 = await call(null, { jsonrpc: "2.0", id: 1, method: "tools/list" });
const wa = r0.headers.get("www-authenticate") ?? "";
check("401 with resource_metadata pointer", r0.status === 401 && /resource_metadata="[^"]+"/.test(wa), wa);
const metaUrl = /resource_metadata="([^"]+)"/.exec(wa)?.[1];
const meta = await j(await fetch(metaUrl.replace(/^https?:\/\/[^/]+/, API)));
check("metadata resource equals the MCP url", meta?.resource === MCP, JSON.stringify(meta));
const as = await j(await fetch(`${meta.authorization_servers[0]}/.well-known/oauth-authorization-server`));
check("authorization server advertises registration + PKCE", !!as?.registration_endpoint && as.token_endpoint_auth_methods_supported?.includes("none"));

// 2. an owner (the only user) exists and is signed in
const email = `owner-${Date.now()}@example.test`, password = "demo-pass-" + randomBytes(6).toString("hex");
await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, "content-type": "application/json" },
  body: JSON.stringify({ email, password, email_confirm: true }) });
const sess = await j(await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }));
const userJwt = sess?.access_token;
check("owner signed in", !!userJwt);

// 3. dynamic client registration (public client, PKCE)
const reg = await j(await fetch(as.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ client_name: "Scripted Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }) }));
check("client registered itself", !!reg?.client_id, JSON.stringify(reg));

// 4. authorize -> owner approves on the consent step
const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");
const auth = await fetch(`${as.authorization_endpoint}?` + new URLSearchParams({ client_id: reg.client_id, response_type: "code",
  redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state: "s1", scope: "openid" }), { redirect: "manual" });
const authId = new URL(auth.headers.get("location")).searchParams.get("authorization_id");
check("authorize redirects to the consent page", !!authId);
const hdr = { apikey: ANON, authorization: `Bearer ${userJwt}`, "content-type": "application/json" };
const details = await j(await fetch(`${API}/auth/v1/oauth/authorizations/${authId}`, { headers: hdr }));
check("consent page can show the client name", details?.client?.name === "Scripted Claude");
const appr = await j(await fetch(`${API}/auth/v1/oauth/authorizations/${authId}/consent`, { method: "POST", headers: hdr, body: JSON.stringify({ action: "approve" }) }));
const code = new URL(appr.redirect_url).searchParams.get("code");
check("approval returns a code", !!code);

// 5. token exchange with PKCE
const tok = await j(await fetch(as.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: reg.client_id, code_verifier: verifier }) }));
check("token issued", !!tok?.access_token, JSON.stringify(tok));

// 5b. before any owner is set, signing in does not make anyone the owner
const early = await call(tok.access_token, { jsonrpc: "2.0", id: 20, method: "tools/list" });
check("no owner set: the first signed-in user does not become the owner", early.status === 401);
check("and no owner row was created", (await j(await fetch(`${API}/rest/v1/owners?select=user_id`, { headers: sh }))).length === 0);
await fetch(`${API}/rest/v1/owners`, { method: "POST", headers: { ...sh, "content-type": "application/json" }, body: JSON.stringify({ user_id: sess.user.id }) });

// 6. the rules server accepts it and enrols the bot on first use
const brief = await j(await call(tok.access_token, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "my_brief", arguments: {} } }));
check("my_brief works with the OAuth token", !!brief?.result && !brief.error, JSON.stringify(brief)?.slice(0, 200));
const again = await j(await call(tok.access_token, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "my_brief", arguments: {} } }));
check("same client maps to the same bot", !!again?.result && !again.error);
const bots = await j(await fetch(`${API}/rest/v1/bots?oauth_client_id=eq.${reg.client_id}&select=name,role,lane_projects,paused,platform,platform_source,connection_name`, { headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}` } }));
check("the bot takes the registered name and says the platform is self-reported", bots?.[0]?.connection_name === "Scripted Claude" && bots[0].platform === "claude" && bots[0].platform_source === "self_reported" && bots[0].name.startsWith("Scripted Claude "), JSON.stringify(bots));
check("exactly one new bot, worker, no lane", bots?.length === 1 && bots[0].role === "worker" && bots[0].lane_projects.length === 0, JSON.stringify(bots));

// 7. refusals
const bad = await call(tok.access_token.slice(0, -4) + "AAAA", { jsonrpc: "2.0", id: 4, method: "tools/list" });
check("tampered token refused", bad.status === 401);
const wrongRedirect = await fetch(`${as.authorization_endpoint}?` + new URLSearchParams({ client_id: reg.client_id, response_type: "code",
  redirect_uri: "https://evil.example/cb", code_challenge: challenge, code_challenge_method: "S256", state: "s2" }), { redirect: "manual" });
check("unregistered redirect uri refused", !(wrongRedirect.headers.get("location") ?? "").includes("authorization_id"));
// a second signed-in user is not an owner: their approved client gets no bot
const e2 = `other-${Date.now()}@example.test`;
await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, "content-type": "application/json" }, body: JSON.stringify({ email: e2, password, email_confirm: true }) });
const s2 = await j(await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: e2, password }) }));
const reg2 = await j(await fetch(as.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Stranger", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }) }));
const a2 = await fetch(`${as.authorization_endpoint}?` + new URLSearchParams({ client_id: reg2.client_id, response_type: "code", redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state: "s3", scope: "openid" }), { redirect: "manual" });
const id2 = new URL(a2.headers.get("location")).searchParams.get("authorization_id");
const h2 = { apikey: ANON, authorization: `Bearer ${s2.access_token}`, "content-type": "application/json" };
await fetch(`${API}/auth/v1/oauth/authorizations/${id2}`, { headers: h2 });
const ap2 = await j(await fetch(`${API}/auth/v1/oauth/authorizations/${id2}/consent`, { method: "POST", headers: h2, body: JSON.stringify({ action: "approve" }) }));
const t2 = await j(await fetch(as.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(ap2.redirect_url).searchParams.get("code"), redirect_uri: REDIRECT, client_id: reg2.client_id, code_verifier: verifier }) }));
const r2 = await call(t2.access_token, { jsonrpc: "2.0", id: 5, method: "tools/list" });
check("token for a non-owner user is refused", r2.status === 401);

// 7. A bot's sign-in must outlive the owner's. Refresh works, two refreshes at once both work, and the owner
//    signing out of the app (this device only) leaves the bot connected. A GLOBAL sign-out would end every
//    bot's session (that is what supabase-js signOut() does unless told otherwise), so the app must not use it.
const refresh = (rt) => fetch(as.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: rt, client_id: reg.client_id }) }).then(async (r) => ({ s: r.status, b: await j(r) }));
const f1 = await refresh(tok.refresh_token);
check("the bot's refresh token is renewed", f1.s === 200 && !!f1.b?.access_token && !!f1.b?.refresh_token, f1.s);
const [c1, c2] = await Promise.all([refresh(f1.b.refresh_token), refresh(f1.b.refresh_token)]);
check("two refreshes at the same moment both succeed (two Claude sessions starting together)", c1.s === 200 && c2.s === 200, `${c1.s} ${c2.s}`);
check("the renewed token still reaches the rules server", (await call(c1.b.access_token, { jsonrpc: "2.0", id: 31, method: "tools/list" })).status === 200);
await fetch(`${API}/auth/v1/logout?scope=local`, { method: "POST", headers: { apikey: ANON, authorization: `Bearer ${userJwt}` } });
const f2 = await refresh(c1.b.refresh_token);
check("the owner signing out of this device leaves the bot connected", f2.s === 200, f2.s);
const appJs = (await import("node:fs")).readFileSync("web/app/app.js", "utf8");
check("the app signs out this device only, never everywhere", /signOut\(\{ scope: "local" \}\)/.test(appJs) && !/signOut\(\)/.test(appJs));

console.log(failed ? `FAIL (${failed} of ${n})` : `PASS (${n} checks)`);
process.exit(failed ? 1 : 0);
