// Builds the owner's own site from web/: the app and the personal consent page only, pointed at ONE project, with
// real security headers. For a host that can send headers and takes variables (Cloudflare Workers static assets or Pages, Netlify, ...).
// The public repository then never needs to name the owner's project: the address and public key come from variables.
//
//   PERSONAL_SUPABASE_URL=https://<ref>.supabase.co PERSONAL_PUBLISHABLE_KEY=sb_publishable_... \
//   SITE_ORIGIN=https://app.example.com RP_ID=example.com node scripts/build-personal-site.mjs [outdir]
//
// Build command: node scripts/build-personal-site.mjs     Output folder: dist-personal
// Variables are public values (the project address and the publishable key). Never put a secret key in them.
// A host form that takes only ONE variable can use PERSONAL_CONFIG instead: the four values separated by spaces, in this order:
//   <project address> <publishable key> <site origin> <RP id>      (the last two may be left off)
// Cloudflare Workers: build command  node scripts/build-personal-site.mjs ; deploy command  npx wrangler deploy  (see wrangler.jsonc).
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const out = path.resolve(process.argv[2] ?? "dist-personal");
const packed = (process.env.PERSONAL_CONFIG ?? "").trim().split(/\s+/).filter(Boolean);
const url = (process.env.PERSONAL_SUPABASE_URL || packed[0] || "").trim().replace(/\/$/, "");
const key = (process.env.PERSONAL_PUBLISHABLE_KEY || packed[1] || "").trim();
const site = (process.env.SITE_ORIGIN || packed[2] || process.env.CF_PAGES_URL || "").trim().replace(/\/$/, "");
const rpId = (process.env.RP_ID || packed[3] || "").trim();
const die = (m) => { console.error("build-personal-site: " + m); process.exit(1); };

if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)) die("PERSONAL_SUPABASE_URL must look like https://<20-character project ref>.supabase.co");
if (!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key)) die("PERSONAL_PUBLISHABLE_KEY must be the publishable key (starts with sb_publishable_). A secret key must never be used here.");
if (site && !/^https:\/\/[a-z0-9.-]+(:[0-9]+)?$/.test(site)) die("SITE_ORIGIN must look like https://app.example.com (no path)");
if (rpId && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(rpId)) die("RP_ID must be a plain domain name such as example.com");
if (rpId && site && !(new URL(site).hostname === rpId || new URL(site).hostname.endsWith("." + rpId))) die("SITE_ORIGIN is not on the RP_ID domain; security keys would not work");

const web = path.resolve("web");
fs.rmSync(out, { recursive: true, force: true });
const copy = (rel) => fs.cpSync(path.join(web, rel), path.join(out, rel), { recursive: true });
for (const d of ["app", "vendor"]) copy(d);
copy("frame-guard.js");
fs.mkdirSync(path.join(out, "oauth"), { recursive: true });
fs.copyFileSync(path.join(web, "oauth/consent-personal.html"), path.join(out, "oauth/consent-personal.html"));   // the demo's consent page is not part of this site
fs.copyFileSync(path.join(web, "oauth/consent.js"), path.join(out, "oauth/consent.js"));

// The one project this site talks to, and the app's settings for it.
fs.writeFileSync(path.join(out, "projects.js"),
  `// Written by scripts/build-personal-site.mjs. Public values only.\nwindow.QP_SITE = ${JSON.stringify(site)};\nwindow.QP_PROJECTS = { personal: [${JSON.stringify(url)}, ${JSON.stringify(key)}] };\n`);
fs.writeFileSync(path.join(out, "app/config.js"),
  `// Written by scripts/build-personal-site.mjs.\nwindow.QP = { mode: "app", palette: "inkblue", defaultProject: "personal", vapid: { personal: "" }${rpId ? `, rpId: ${JSON.stringify(rpId)}` : ""} };\n`);
// the consent page defaults to the personal project by itself (data-project on <html>)

// Stamp the build so installed copies can tell when a newer one is published (as the GitHub Pages publish does).
let sha = process.env.WORKERS_CI_COMMIT_SHA ?? process.env.CF_PAGES_COMMIT_SHA ?? process.env.GITHUB_SHA ?? "";
if (!sha) { try { sha = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim(); } catch { sha = "dev" + Date.now(); } }
const appJs = path.join(out, "app/app.js");
fs.writeFileSync(appJs, fs.readFileSync(appJs, "utf8").replace("__BUILD__", sha));
fs.writeFileSync(path.join(out, "app/version.json"), JSON.stringify({ build: sha }) + "\n");

// Real headers (a meta tag cannot set frame-ancestors) and a front door that goes to the app.
const csp = ["default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self'",
  `connect-src 'self' ${url}`, "manifest-src 'self'", "worker-src 'self'", "base-uri 'none'", "form-action 'none'", "object-src 'none'", "frame-ancestors 'none'"].join("; ");
fs.writeFileSync(path.join(out, "_headers"), `/*
  Content-Security-Policy: ${csp}
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Cross-Origin-Opener-Policy: same-origin
/app/
  Cache-Control: no-cache
/app/index.html
  Cache-Control: no-cache
/app/app.js
  Cache-Control: no-cache
/app/version.json
  Cache-Control: no-store
/app/sw.js
  Cache-Control: no-cache
`);
fs.writeFileSync(path.join(out, "_redirects"), "/ /app/ 302\n");
console.log(`built ${out}: personal project ${url}, site ${site || "(not set)"}, rpId ${rpId || "(page host name)"}, build ${sha.slice(0, 7)}`);
