// What the rules server sends to start a bot, per platform, and which addresses it refuses to call.
import assert from "node:assert/strict";
import { wakeHosts, wakeRequest, WAKE_TEXT } from "../supabase/functions/mcp/wake.ts";

const hosts = wakeHosts("https://hooks.example.com/chief", "Other.Example.org, not a host,10.0.0.1");
assert.deepEqual([...hosts].sort(), ["hooks.example.com", "other.example.org"]);
assert.equal(wakeHosts("http://hooks.example.com/x").size, 0);
assert.equal(wakeHosts(undefined, undefined).size, 0);

const c = wakeRequest("https://api.anthropic.com/v1/claude_code/routines/standin0test/fire", "tok", hosts);
assert.equal(c.headers["anthropic-version"], "2023-06-01");
assert.equal(JSON.parse(c.body).text, WAKE_TEXT);

const g = wakeRequest("https://hooks.example.com/routines/abc?x=1", "key", hosts);
assert.equal(g.url, "https://hooks.example.com/routines/abc?x=1");
assert.equal(g.headers.Authorization, "Bearer key");
assert.equal(g.headers["anthropic-beta"], undefined);
assert.equal(JSON.parse(g.body).message, WAKE_TEXT);

for (const bad of ["https://evil.example.net/r/a", "http://hooks.example.com/r/a", "https://hooks.example.com:444/r/a",
  "https://u:p@hooks.example.com/r/a", "https://hooks.example.com.evil.net/r/a", "not an address"])
  assert.equal(wakeRequest(bad, "key", hosts), null, bad);
console.log("ok wake requests");
