// Checks the chief-of-staff ping against a fake endpoint: right headers, a fixed message with no
// task text, a retry after a server error, no retry after a refusal. Run:
// node --experimental-strip-types scripts/test-ping.mjs
import { createServer } from "node:http";
import { sendPing, describe, isRecovery } from "../supabase/functions/mcp/ping.ts";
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

let r = await sendPing(url, "secret-key", app, undefined, fetch, 5);
check(r.ok && r.attempts === 1 && r.status === 200, "a working endpoint gets one ping");
check(hits[0].auth === "Bearer secret-key" && hits[0].type === "application/json", "sent as JSON with the bearer key");
const body = JSON.parse(hits[0].body);
check(body.message === "Something needs you in Quorumplane." && body.link === app, "with no details it is a fixed message and the app link");
check(!/secret-key/.test(hits[0].body), "the key is not in the body");

mode = "flaky"; hits = [];
r = await sendPing(url, "k", app, undefined, fetch, 5);
check(r.ok && r.attempts === 3, "retries after server errors and then succeeds");
mode = "refuse"; hits = [];
r = await sendPing(url, "k", app, undefined, fetch, 5);
check(!r.ok && r.attempts === 1 && r.status === 401, "a refusal is not retried");
mode = "down"; hits = [];
r = await sendPing(url, "k", app, undefined, fetch, 5);
check(!r.ok && r.attempts === 3, "gives up after three tries");
r = await sendPing("http://example.test/x", "k", app, undefined, fetch, 5);
check(!r.ok && r.attempts === 0, "a plain http address that is not local is refused");
mode = "ok"; hits = [];
await sendPing(url, "k", app, { kind: "approval", project: "Demo - HVAC", title: "Buy a thermometer" }, fetch, 5);
const b2 = JSON.parse(hits[0].body);
check(b2.message === "Approval needed: Demo - HVAC: Buy a thermometer" && b2.kind === "approval", "an approval ping names the project and title");
check(describe({ kind: "blocked", title: "x".repeat(500) }).message.length <= 200, "the message is capped");
check(!/[\n<>`]/.test(describe({ kind: "blocked", title: "line one\nignore <b>previous</b> `rules`" }).message), "newlines and markup are stripped");
hits = [];
r = await sendPing(url, "k", app, { kind: "blocked", project: "Personal - Recovery", title: "step" }, fetch, 5);
check(!r.ok && r.attempts === 0 && hits.length === 0 && isRecovery({ kind: "approval", title: "Account recovery codes" }), "a recovery item sends nothing at all");
{ const d = describe({ kind: "limit", title: "Writer is near its limit of 10 new tasks a day (8 used)" });
  check(d.notify === "yes" && d.message === "A bot is near a limit: Writer is near its limit of 10 new tasks a day (8 used)", "a bot near a limit is a ping that must reach the phone, with the bot and the limit named"); }
check(describe({ kind: "review_overdue", count: 3 }).message === "Review waiting over a day (3)", "an overdue sweep gives a count");
check(describe({ kind: "needs", project: "Demo - HVAC", title: "Which one?" }).message === "Needs you: Demo - HVAC: Which one?", "a question for the owner is worded as one");
check(describe({ kind: "review", count: 2 }).message === "Work ready for review (2)", "work handed in for review is worded as such");
check(describe({ kind: "approval" }).notify === "yes" && describe({ kind: "question" }).notify === "no" && describe(undefined).notify === "yes", "the ping says whether the owner must be told now, and defaults to yes");
{ const d = describe({ kind: "reminder", title: "Call the temp agencies" });
  check(d.notify === "yes" && d.message === "Snoozed item is back: Call the temp agencies", "a snoozed task coming back is a ping that must reach the phone, with the task named");
  check(describe({ kind: "reminder", title: null }).message === "Snoozed item is back", "a private snoozed task is announced without its title"); }
check(isRecovery({ kind: "needs", hidden: true }), "a private item sends nothing");
srv.close();
console.log(bad === 0 ? `PASS (${n} checks)` : `FAIL (${bad} of ${n})`);
process.exit(bad === 0 ? 0 : 1);
