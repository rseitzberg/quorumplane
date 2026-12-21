// Checks the chief-of-staff ping against a fake endpoint: right headers, a fixed message with no
// task text, a retry after a server error, no retry after a refusal. Run:
// node --experimental-strip-types scripts/test-ping.mjs
import { createServer } from "node:http";
import { sendPing } from "../supabase/functions/mcp/ping.ts";
let n = 0, bad = 0;
const check = (ok, name) => { n++; if (!ok) bad++; console.log(`${ok ? "ok" : "NOT OK"} ${n} - ${name}`); };

let mode = "ok", hits = [];
const srv = createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c));
  req.on("end", () => {
    hits.push({ auth: req.headers.authorization, type: req.headers["content-type"], body: b });
    if (mode === "ok") res.writeHead(200).end("{}");
    else if (mode === "flaky") res.writeHead(hits.length < 3 ? 503 : 200).end("{}");
    else if (mode === "refuse") res.writeHead(401).end("no");
    else res.writeHead(500).end("boom");
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${srv.address().port}/hook`;
const app = "https://example.test/app/";

let r = await sendPing(url, "secret-key", app, fetch, 5);
check(r.ok && r.attempts === 1 && r.status === 200, "a working endpoint gets one ping");
check(hits[0].auth === "Bearer secret-key" && hits[0].type === "application/json", "sent as JSON with the bearer key");
const body = JSON.parse(hits[0].body);
check(Object.keys(body).sort().join() === "event,link,message" && body.link === app, "only a fixed message and the app link");
check(!/secret-key/.test(hits[0].body), "the key is not in the body");

mode = "flaky"; hits = [];
r = await sendPing(url, "k", app, fetch, 5);
check(r.ok && r.attempts === 3, "retries after server errors and then succeeds");
mode = "refuse"; hits = [];
r = await sendPing(url, "k", app, fetch, 5);
check(!r.ok && r.attempts === 1 && r.status === 401, "a refusal is not retried");
mode = "down"; hits = [];
r = await sendPing(url, "k", app, fetch, 5);
check(!r.ok && r.attempts === 3, "gives up after three tries");
r = await sendPing("http://example.test/x", "k", app, fetch, 5);
check(!r.ok && r.attempts === 0, "a plain http address that is not local is refused");
srv.close();
console.log(bad === 0 ? `PASS (${n} checks)` : `FAIL (${bad} of ${n})`);
process.exit(bad === 0 ? 0 : 1);
