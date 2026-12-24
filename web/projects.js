// The ONE place that says which Supabase projects the screens talk to. The app, the demo and both
// OAuth consent pages read this file. Each entry is [project address, publishable key]. Both are
// public by design (they ship to every browser); never put a secret key or password here.
//
// The owner's own project is NOT listed here: their site is built by scripts/build-personal-site.mjs from variables (docs/PERSONAL.md).
//
// Running your own copy: replace the two addresses and keys below with your own project's
// (Supabase dashboard > Project Settings > API), and set QP_SITE to where you publish the web folder.
// Which project the app opens by default is "defaultProject" in app/config.js.
window.QP_SITE = "https://rseitzberg.github.io/quorumplane";   // where the web folder is published
window.QP_PROJECTS = {
  demo: ["https://tjyhrwoqlwvnmgggckqd.supabase.co", "sb_publishable_z3DPw4_lxLtSmxI88DEfRg_1W7PUOvE"],
};
