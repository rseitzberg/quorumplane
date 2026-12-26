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
};
export const AVATARS = Object.keys(P);
const COLORS = ["#2456d6", "#0f766e", "#9a5b00", "#7a3e9d", "#a8442a", "#3b6b2f", "#8a3b5c", "#34607a"];
const hash = (n) => { let h = 0; for (const c of String(n ?? "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
export const colorFor = (name) => COLORS[hash(name) % COLORS.length];
export const pickFor = (name) => AVATARS[(hash(name) >>> 3) % AVATARS.length];
export const isAvatar = (k) => Object.prototype.hasOwnProperty.call(P, k);
// the picture as markup: a disc with the shape in white; `key` is the owner's choice (or empty), `name` decides the fallback
export function avatarHtml(key, name, cls = "", esc = (s) => s) {
  const k = isAvatar(key) ? key : pickFor(name);
  return `<span class="av ${esc(cls)}" style="background:${colorFor(name)}" aria-hidden="true"><svg viewBox="0 0 24 24" width="62%" height="62%" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[k]}</svg></span>`;
}
// a row of all pictures to choose from (used in settings); `cur` is the current choice
export function avatarPicker(cur, name, esc = (s) => s) {
  return `<div class="avpick" role="radiogroup" aria-label="Picture">${AVATARS.map((k) => `<button type="button" role="radio" class="avo${k === cur ? " on" : ""}" data-avatar="${k}" aria-checked="${k === cur}" aria-label="${k}">${avatarHtml(k, name, "", esc)}</button>`).join("")}<button type="button" role="radio" class="avo auto${isAvatar(cur) ? "" : " on"}" data-avatar="" aria-checked="${!isAvatar(cur)}">Automatic</button></div>`;
}
