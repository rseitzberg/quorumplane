// Pictures for bots and projects: a calm set of simple shapes on a coloured disc, drawn here (no image files, no cost).
// A bot or project shows the picture its owner chose; with no choice, one is picked from its name so every bot always has the same one.
const P = {   // 24x24 line drawings, stroke only
  compass: '<circle cx="12" cy="12" r="8"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  leaf: '<path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14z"/><path d="M5 19l8-8"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  wave: '<path d="M3 9c3-3 6 3 9 0s6-3 9 0"/><path d="M3 15c3-3 6 3 9 0s6-3 9 0"/>',
  mountain: '<path d="M3 19l6-10 4 6 2-3 6 7z"/>',
  bolt: '<path d="M13 3L6 13h5l-1 8 8-11h-5z"/>',
  key: '<circle cx="8" cy="12" r="3.5"/><path d="M11.5 12H20M17 12v3M20 12v2"/>',
  book: '<path d="M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z"/>',
  anchor: '<circle cx="12" cy="6" r="2"/><path d="M12 8v12M7 12H5a7 7 0 0 0 14 0h-2M8 20h8"/>',
  moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5 7.5 7.5 0 1 0 19 14.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
  hive: '<path d="M12 3l7 4v6l-7 4-7-4V7z"/><path d="M12 11l3.5-2M12 11l-3.5-2M12 11v4"/>',
  house: '<path d="M4 11l8-7 8 7"/><path d="M6 10v9h12v-9M10 19v-5h4v5"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0 4.7 5l-8.7 8.7a2 2 0 0 1-3-3l8.7-8.7a4 4 0 0 0-1.7-2z"/>',
  globe: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c-3 3-3 13 0 16M12 4c3 3 3 13 0 16"/>',
  person: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-4 3.5-6 7-6s7 2 7 6"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  folder: '<path d="M3 7h7l2 2h9v10H3z"/>',
  shield: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/>',
  chart: '<path d="M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6"/>',
  camera: '<path d="M4 8h4l2-3h4l2 3h4v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  mail: '<rect x="3.5" y="6" width="17" height="12" rx="1.5"/><path d="M4 7l8 6 8-6"/>',
};
export const AVATARS = Object.keys(P);
const COLORS = ["#2456d6", "#0f766e", "#9a5b00", "#7a3e9d", "#a8442a", "#3b6b2f", "#8a3b5c", "#34607a"];
const hash = (n) => { let h = 0; for (const c of String(n ?? "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
export const colorFor = (name) => COLORS[hash(name) % COLORS.length];
export const pickFor = (name) => AVATARS[(hash(name) >>> 3) % AVATARS.length];
// A fitting shape when the name makes it obvious
const FIT = [[/home|house/, "house"], [/website|web|site/, "globe"], [/crm|contact|people|relationship/, "person"], [/secur/, "shield"], [/filing|file|docs?|inbox|archive/, "folder"],
  [/hvac|repair|notebook|field/, "wrench"], [/social|media|post/, "chat"], [/financ|money|bill|budget/, "chart"], [/photo|picture|video/, "camera"], [/mail/, "mail"],
  [/learn|language|book|read/, "book"], [/coordinat|system|rules/, "hive"], [/plan|roadmap|strategy/, "compass"], [/chief|staff/, "key"]];
const fit = (name) => FIT.find(([re]) => re.test(String(name).toLowerCase()))?.[1];
// Automatic pictures for a list of names given in the order they joined: each gets a fitting shape if that one is still free, otherwise the first free shape
// from a spot picked by its name; only when every shape is taken are they shared. A later arrival never changes an earlier one.
export function autoMap(names) {
  const out = {}, used = new Set();
  for (const n of names) {
    let k = fit(n);
    if (!k || used.has(k)) { const start = hash(n) >>> 3; k = null; for (let i = 0; i < AVATARS.length && !k; i++) { const c = AVATARS[(start + i) % AVATARS.length]; if (!used.has(c)) k = c; } }
    k ??= pickFor(n); used.add(k); out[n] = k;
  }
  return out;
}
// A project's automatic colour and icon come from its join order and its id, never its name, so renaming a project changes nothing:
// the first eight projects get eight different colours, a later project never changes an earlier one's.
export const projectColors = (ids) => Object.fromEntries(ids.map((id, i) => [id, COLORS[i % COLORS.length]]));
export const projectIcons = (ids) => autoMap(ids.map(String));
export const PROJECT_COLORS = COLORS;
// Each project's look, from its rows: the owner's colour and icon when chosen, otherwise the automatic ones (join order and id, never the name).
export function projectLooks(rows) {
  const ids = rows.slice().sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || String(a.id).localeCompare(String(b.id))).map((p) => p.id);
  const col = projectColors(ids), ico = projectIcons(ids);
  return Object.fromEntries(rows.map((p) => [p.id, { color: /^#[0-9a-f]{6}$/.test(p.color ?? "") ? p.color : col[p.id], icon: isAvatar(p.avatar) ? p.avatar : ico[p.id] }]));
}
// a project's icon on its colour, as markup
export const projectFace = (look, cls = "") => look ? `<span class="av ${cls}" style="background:${look.color}" aria-hidden="true"><svg viewBox="0 0 24 24" width="62%" height="62%" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${shapeOf(look.icon)}</svg></span>` : "";
// the colour row on a project's settings; `cur` is the current choice (a hex value or empty for automatic)
export const colorPicker = (cur) => `<div class="avpick" role="radiogroup" aria-label="Colour">${COLORS.map((c) => `<button type="button" role="radio" class="avo${c === cur ? " on" : ""}" data-pcolor="${c}" aria-checked="${c === cur}" aria-label="${c}"><span class="av" style="background:${c}"></span></button>`).join("")}<button type="button" role="radio" class="avo auto${COLORS.includes(cur) ? "" : " on"}" data-pcolor="" aria-checked="${!COLORS.includes(cur)}">Automatic</button></div>`;
export const shapeOf = (k) => P[isAvatar(k) ? k : "compass"];
export const isAvatar = (k) => Object.prototype.hasOwnProperty.call(P, k);
// the picture as markup: a disc with the shape in white; `key` is the owner's choice (or empty), `name` decides the fallback
export function avatarHtml(key, name, cls = "", esc = (s) => s, auto = null) {
  const k = isAvatar(key) ? key : auto?.[name] ?? fit(name) ?? pickFor(name);
  return `<span class="av ${esc(cls)}" style="background:${colorFor(name)}" aria-hidden="true"><svg viewBox="0 0 24 24" width="62%" height="62%" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[k]}</svg></span>`;
}
// a row of all pictures to choose from (used in settings); `cur` is the current choice
export function avatarPicker(cur, name, esc = (s) => s) {
  return `<div class="avpick" role="radiogroup" aria-label="Picture">${AVATARS.map((k) => `<button type="button" role="radio" class="avo${k === cur ? " on" : ""}" data-avatar="${k}" aria-checked="${k === cur}" aria-label="${k}">${avatarHtml(k, name, "", esc)}</button>`).join("")}<button type="button" role="radio" class="avo auto${isAvatar(cur) ? "" : " on"}" data-avatar="" aria-checked="${!isAvatar(cur)}">Automatic</button></div>`;
}
