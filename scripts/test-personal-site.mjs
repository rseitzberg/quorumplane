// Builds the personal site with made-up values and checks it: no demo, no other project's address, the sign-in screen
// draws with its headers' policy applied, and nothing is requested from anywhere but the one project address.
// Needs Playwright (as the other browser tests). Run: node scripts/test-personal-site.mjs
import { chromium, devices } from "playwright";
import { execFileSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const fails = [];
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + extra}`); if (!ok) fails.push(name); };
const out = fs.mkdtempSync(path.join(os.tmpdir(), "qp-site-"));
const URL_ = "https://abcdefghijklmnopqrst.supabase.co", KEY = "sb_publishable_TESTTESTTESTTESTTEST1234";
const run = (env, args = []) => { try { return { ok: true, out: execFileSync("node", ["scripts/build-personal-site.mjs", ...args], { env: { ...process.env, ...env }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }; } catch (e) { return { ok: false, out: String(e.stderr) }; } };

check("a secret key is refused", !run({ PERSONAL_SUPABASE_URL: URL_, PERSONAL_PUBLISHABLE_KEY: "sb_secret_abcdefghijklmnopqrstuvwxyz" }, [out]).ok);
check("an address that is not a project address is refused", !run({ PERSONAL_SUPABASE_URL: "https://evil.example.com", PERSONAL_PUBLISHABLE_KEY: KEY }, [out]).ok);
check("an address outside the key domain is refused", !run({ PERSONAL_SUPABASE_URL: URL_, PERSONAL_PUBLISHABLE_KEY: KEY, SITE_ORIGIN: "https://app.other.org", RP_ID: "example.com" }, [out]).ok);
const b = run({ PERSONAL_SUPABASE_URL: URL_, PERSONAL_PUBLISHABLE_KEY: KEY, SITE_ORIGIN: "http://localhost:0", RP_ID: "" }, [out]);   // localhost is allowed for the test only below
check("http origins are refused", !b.ok);
const good = run({ PERSONAL_SUPABASE_URL: URL_, PERSONAL_PUBLISHABLE_KEY: KEY, SITE_ORIGIN: "https://app.example.com", RP_ID: "example.com" }, [out]);
check("a good build succeeds", good.ok, good.out);

// one-variable form (Cloudflare's setup form takes a single variable) gives the same build
const out2 = fs.mkdtempSync(path.join(os.tmpdir(), "qp-site2-"));
const packedBuild = run({ PERSONAL_SUPABASE_URL: "", PERSONAL_PUBLISHABLE_KEY: "", SITE_ORIGIN: "", RP_ID: "", PERSONAL_CONFIG: `${URL_} ${KEY} https://app.example.com example.com` }, [out2]);
check("PERSONAL_CONFIG (one variable, four values) builds the same site", packedBuild.ok && fs.readFileSync(path.join(out2, "app/config.js"), "utf8") === fs.readFileSync(path.join(out, "app/config.js"), "utf8"), packedBuild.out);
// the Workers config: static assets only, no code, no public workers.dev or preview addresses, a missing page stays a 404
const wr = fs.readFileSync("wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/\/\/[^"\n]*$/gm, "");
const w = JSON.parse(wr);
check("wrangler.jsonc serves dist-personal as assets only, off workers.dev, 404 for missing pages", w.assets?.directory === "./dist-personal" && !w.main && w.workers_dev === false && w.preview_urls === false && w.assets.not_found_handling === "none" && !("routes" in w) && !("vars" in w));

const files = []; (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? walk(path.join(d, f.name)) : files.push(path.join(d, f.name)); })(out);
const rel = files.map((f) => path.relative(out, f));
check("no demo folder and no demo consent page", !rel.some((f) => f.startsWith("demo") || f === "oauth/consent.html"), rel.filter((f) => f.includes("demo")).join());
const text = files.filter((f) => /\.(js|html|css|json|webmanifest|txt)$/.test(f) && !f.includes("vendor")).map((f) => fs.readFileSync(f, "utf8")).join("\n");
check("neither real project address appears", !/grwryedteipeouqeiqho|tjyhrwoqlwvnmgggckqd/.test(text) && !/sb_publishable_(JCP1|z3DP)/.test(text));
check("the build has the one project and the key domain", /personal: \["https:\/\/abcdefghijklmnopqrst\.supabase\.co"/.test(fs.readFileSync(path.join(out, "projects.js"), "utf8")) && /rpId: "example\.com"/.test(fs.readFileSync(path.join(out, "app/config.js"), "utf8")));
check("the build contains oauth/consent-personal.html (the public site drops its own copy, this one must stay)", fs.existsSync(path.join(out, "oauth/consent-personal.html")));
const hdr = fs.readFileSync(path.join(out, "_headers"), "utf8");
check("headers carry frame-ancestors none and only this project in connect-src", /frame-ancestors 'none'/.test(hdr) && /connect-src 'self' https:\/\/abcdefghijklmnopqrst\.supabase\.co;/.test(hdr));
check("the build is stamped", !fs.readFileSync(path.join(out, "app/app.js"), "utf8").includes("__BUILD__") && JSON.parse(fs.readFileSync(path.join(out, "app/version.json"), "utf8")).build.length > 3);

// serve it with the headers a host would add, and load the sign-in screen
const csp = /Content-Security-Policy: (.*)/.exec(hdr)[1];
const server = http.createServer((q, s) => {
  let f = path.join(out, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { "Content-Type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".webmanifest": "application/json", ".png": "image/png", ".json": "application/json" }[path.extname(f)] ?? "application/octet-stream", "Content-Security-Policy": csp }); s.end(d); });
}).listen(0);
const browser = await chromium.launch();
const page = await (await browser.newContext(devices["iPhone 13"])).newPage();
const hosts = new Set(), errs = [];
page.on("pageerror", (e) => errs.push(e.message)); page.on("console", (m) => { if (/Content.Security.Policy/i.test(m.text())) errs.push(m.text().slice(0, 150)); });
await page.route((u) => u.hostname.endsWith("supabase.co"), (r) => { hosts.add(new URL(r.request().url()).hostname); r.fulfill({ status: 200, contentType: "application/json", body: "{}" }); });
await page.goto(`http://127.0.0.1:${server.address().port}/app/index.html`); await page.waitForTimeout(1500);
check("signed out, the app shows only the sign-in form", (await page.locator("#signin").count()) === 1 && (await page.locator("#e").count()) === 1, errs.join());
check("no script errors or policy violations", errs.length === 0, errs.join(" | "));
check("it asked for nothing from the other project", ![...hosts].some((h) => h !== "abcdefghijklmnopqrst.supabase.co"), [...hosts].join());
await page.goto(`http://127.0.0.1:${server.address().port}/oauth/consent-personal.html?authorization_id=x`); await page.waitForTimeout(1000);
check("the consent page loads for the personal project", (await page.locator("body").innerText()).length > 5 && !errs.length, errs.join());
await browser.close(); server.close(); fs.rmSync(out, { recursive: true, force: true });
if (fails.length) { console.log(`\n${fails.length} failed`); process.exit(1); } console.log("\nall ok");
