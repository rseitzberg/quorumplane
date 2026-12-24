// For the browser tests only: web/projects.js as the PUBLIC site has it (the demo alone) plus a stand-in "personal" entry, so
// the tests can still drive the app against a local database. The real personal address lives in the owner's own site build
// (scripts/build-personal-site.mjs), not in web/projects.js.
import fs from "node:fs";
export const TEST_PERSONAL = ["https://grwryedteipeouqeiqho.supabase.co", "sb_publishable_JCP1FQexcjDoCGLp7g7vTA_2-jZoZqd"];
export const projectsJs = () => fs.readFileSync(new URL("../web/projects.js", import.meta.url), "utf8") + `\nwindow.QP_PROJECTS.personal = ${JSON.stringify(TEST_PERSONAL)};\n`;
export const serveProjects = (q, s) => { if (q.url.split("?")[0] !== "/projects.js") return false; s.writeHead(200, { "Content-Type": "text/javascript" }); s.end(projectsJs()); return true; };
