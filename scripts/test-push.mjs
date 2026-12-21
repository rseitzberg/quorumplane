// Checks the push helper offline: the VAPID header it builds is a valid ES256 JWT for the right
// audience, verifiable with the public key. Run: node --experimental-strip-types scripts/test-push.mjs
import { generateKeyPairSync, createPublicKey, verify } from "node:crypto";
import { vapidAuth } from "../supabase/functions/mcp/push.ts";
let n = 0, bad = 0;
const check = (ok, name) => { n++; if (!ok) bad++; console.log(`${ok ? "ok" : "NOT OK"} ${n} - ${name}`); };

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const jwk = privateKey.export({ format: "jwk" });
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]).toString("base64url");
const header = await vapidAuth(JSON.stringify(jwk), pub, "https://example.test/x", "https://push.example.test");
const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
check(!!m && m[4] === pub, "header has the token and the public key");
const claims = JSON.parse(Buffer.from(m[2], "base64url").toString());
check(claims.aud === "https://push.example.test" && claims.sub === "https://example.test/x", "audience and subject are right");
check(claims.exp > Date.now() / 1000 && claims.exp <= Date.now() / 1000 + 12 * 3600 + 5, "expires within 12 hours");
const pubKey = createPublicKey({ key: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y }, format: "jwk" });
check(verify("sha256", Buffer.from(`${m[1]}.${m[2]}`), { key: pubKey, dsaEncoding: "ieee-p1363" }, Buffer.from(m[3], "base64url")), "signature verifies with the public key");
console.log(bad === 0 ? `PASS (${n} checks)` : `FAIL (${bad} of ${n})`);
process.exit(bad === 0 ? 0 : 1);
