// Bot characters: faces on simple bodies, drawn here from path strings only (no image files, no cost, nothing to fetch).
// A character is DATA: parts (path, fill role, outline) + where the face goes. Moods and festive extras are drawn on top by the app.
// Fill roles: b = body colour, a = accent colour, w = white, k = ink, n = none. 48 x 48 grid.
const C = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const E = (x, y, a, b) => `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0z`;
const R = (x, y, w, h, r) => `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
const heart = (x, y, s) => `M${x} ${y + 2 * s}C${x - 4 * s} ${y - 2 * s} ${x - 2 * s} ${y - 6 * s} ${x} ${y - 3 * s}C${x + 2 * s} ${y - 6 * s} ${x + 4 * s} ${y - 2 * s} ${x} ${y + 2 * s}z`;
const CLOUD = "M14 37a8 8 0 0 1-1-15.8 10 10 0 0 1 19-3 8.5 8.5 0 0 1 3 .5 8.2 8.2 0 0 1-1 18.3z";
const p = (d, f = "b", s = 1) => ({ d, f, s });
// face: ex = eye x positions, ey = eye height, m = mouth centre, hat = where a hat sits (head top, centre)
export const CHARACTERS = {
  robot_box:   { name: "Boxy", b: "#a9c7f5", a: "#f2b36b", ex: [18, 30], ey: 23, m: [24, 31], hat: [24, 11], parts: [p("M24 11V6", "n"), p(C(24, 5, 2), "a"), p(R(4.5, 20, 4, 9, 2), "a"), p(R(39.5, 20, 4, 9, 2), "a"), p(R(9, 11, 30, 28, 7))] },
  robot_round: { name: "Beep", b: "#b7e3c8", a: "#f4b6c2", ex: [18, 30], ey: 25, m: [24, 32], hat: [24, 11], parts: [p("M24 11V6", "n"), p(C(24, 5, 2), "a"), p(R(5, 23, 4, 8, 2), "a"), p(R(39, 23, 4, 8, 2), "a"), p(C(24, 27, 16))] },
  robot_tall:  { name: "Stretch", b: "#f2c9a0", a: "#6f7f99", ex: [19, 29], ey: 21, m: [24, 29], hat: [24, 8], parts: [p("M24 8V4", "n"), p(C(24, 3.5, 2), "a"), p(R(15, 40, 6, 5, 2), "a"), p(R(27, 40, 6, 5, 2), "a"), p(R(13, 8, 22, 33, 9))] },
  robot_phones:{ name: "Tune", b: "#d6c7f0", a: "#7d8fe0", ex: [18, 30], ey: 25, m: [24, 32], hat: [24, 11], parts: [p(C(24, 26, 15)), p("M9 26a15 15 0 0 1 30 0", "n"), p(R(5.5, 23, 5, 10, 2.5), "a"), p(R(37.5, 23, 5, 10, 2.5), "a")] },
  cloud:       { name: "Nimbus", b: "#dce8f8", a: "#a9c4e8", ex: [19, 29], ey: 27, m: [24, 33], hat: [24, 14], parts: [p(CLOUD)] },
  cloud_puff:  { name: "Puff", b: "#c9dcf3", a: "#a9c4e8", ex: [18, 30], ey: 26, m: [24, 32], hat: [24, 14], parts: [p("M10 35a7 7 0 0 1 3-13 8 8 0 0 1 12-6 9 9 0 0 1 13 7 7 7 0 0 1 1 12z")] },
  cloud_rose:  { name: "Dusk", b: "#f6d5d0", a: "#e8a9a0", ex: [19, 29], ey: 27, m: [24, 33], hat: [24, 14], parts: [p(CLOUD)] },
  cat:         { name: "Mochi", b: "#f5c9a8", a: "#e58a8a", ex: [18, 30], ey: 26, m: [24, 34], hat: [24, 15], parts: [p("M10 23L11 8l10 7z"), p("M38 23L37 8l-10 7z"), p(E(24, 28, 15, 13)), p("M9 29h-5M9 33l-5 2M39 29h5M39 33l5 2", "n"), p("M22.5 29.5h3l-1.5 2z", "a", 0)] },
  dog:         { name: "Biscuit", b: "#ead7b8", a: "#b8875a", ex: [18, 30], ey: 23, m: [24, 35], hat: [24, 14], parts: [p(E(9, 25, 5, 9), "a"), p(E(39, 25, 5, 9), "a"), p(E(24, 27, 14, 13)), p(E(24, 32, 7, 5), "w"), p(E(24, 30, 2.4, 1.8), "k", 0)] },
  fox:         { name: "Ember", b: "#f4a76b", a: "#fff", ex: [17.5, 30.5], ey: 23, m: [24, 39], hat: [24, 12], parts: [p("M24 42L7 23 9 7l11 7h8l11-7 2 16z"), p("M24 42L9 25q8 5 15 4 7 1 15-4z", "w", 0), p(C(24, 35, 1.8), "k", 0)] },
  owl:         { name: "Hoot", b: "#cdb899", a: "#f0a04b", ex: [17.5, 30.5], ey: 22, m: [24, 36], hat: [24, 12], parts: [p("M11 14l-1-8 8 5zM37 14l1-8-8 5z"), p(E(24, 27, 15, 16)), p(E(24, 35, 9, 7), "w", 0), p(C(17.5, 22, 6), "w"), p(C(30.5, 22, 6), "w"), p("M22 28l2 3 2-3z", "a")] },
  bear:        { name: "Bruno", b: "#d2a679", a: "#b58257", ex: [18, 30], ey: 24, m: [24, 36], hat: [24, 12], parts: [p(C(11, 14, 5)), p(C(37, 14, 5)), p(C(24, 27, 15)), p(E(24, 33, 6.5, 5), "w"), p(E(24, 31, 2.2, 1.6), "k", 0)] },
  rabbit:      { name: "Clover", b: "#f3e6ec", a: "#f0a5b8", ex: [18, 30], ey: 31, m: [24, 38], hat: [24, 22], parts: [p(E(17, 13, 4, 9)), p(E(31, 13, 4, 9)), p(E(17, 14, 1.8, 6), "a", 0), p(E(31, 14, 1.8, 6), "a", 0), p(E(24, 33, 14, 11)), p(C(24, 34, 1.6), "a", 0)] },
  penguin:     { name: "Waddle", b: "#8fa6c8", a: "#f0a04b", ex: [19, 29], ey: 24, m: [24, 36], hat: [24, 11], parts: [p(E(18, 44, 4, 2), "a"), p(E(30, 44, 4, 2), "a"), p(E(24, 27, 15, 16.5)), p(E(24, 28, 11, 10), "w", 0), p("M22 30l2 3 2-3z", "a")] },
  frog:        { name: "Ribbit", b: "#a8dc8f", a: "#7fc566", ex: [15, 33], ey: 18, m: [24, 33], hat: [24, 16], parts: [p(E(24, 30, 16, 11)), p(C(15, 18, 6)), p(C(33, 18, 6)), p(C(15, 18, 4.2), "w", 0), p(C(33, 18, 4.2), "w", 0)] },
  duck:        { name: "Puddle", b: "#fbe08a", a: "#f0a04b", ex: [18, 30], ey: 23, m: [24, 34], hat: [24, 11], parts: [p(C(24, 26, 15)), p("M17 30q7-3 14 0q-1 7-7 7t-7-7z", "a")] },
  octopus:     { name: "Inky", b: "#e8a9c9", a: "#c47fa6", ex: [18, 30], ey: 25, m: [24, 32], hat: [24, 11], parts: [p("M9 30C9 18 16 11 24 11s15 7 15 19v7q-2.5 5-5 0-2.5 5-5 0-2.5 5-5 0-2.5 5-5 0-2.5 5-5 0-2.5 5-5 0z")] },
  elephant:    { name: "Tusker", b: "#b9c3d4", a: "#9fabc0", ex: [18, 30], ey: 24, m: [24, 31], hat: [24, 13], parts: [p(E(8, 26, 7, 9), "a"), p(E(40, 26, 7, 9), "a"), p(E(24, 26, 13, 13)), p("M20 34h8v8a4 4 0 0 1-8 0z")] },
  pig:         { name: "Truffle", b: "#f6b6c4", a: "#f08fa4", ex: [17.5, 30.5], ey: 24, m: [24, 37], hat: [24, 12], parts: [p("M12 17l-2-9 9 4zM36 17l2-9-9 4z", "a"), p(C(24, 27, 15)), p(E(24, 31, 6, 4.5), "a"), p(C(22, 31, .9), "k", 0), p(C(26, 31, .9), "k", 0)] },
  blob:        { name: "Gloop", b: "#c8e69a", a: "#a3cd6c", ex: [19, 30], ey: 24, m: [24.5, 31], hat: [26, 10], parts: [p("M10 30C8 17 18 9 27 11c10 2 14 12 11 21-2 7-9 10-17 9S11 37 10 30z")] },
  ghost:       { name: "Boo", b: "#eef0fa", a: "#c9cde8", ex: [18, 30], ey: 22, m: [24, 29], hat: [24, 8], parts: [p("M10 40V22a14 14 0 0 1 28 0v18l-4.7-4-4.6 4-4.7-4-4.7 4-4.6-4z")] },
  dragon:      { name: "Drake", b: "#8fd3b0", a: "#f0a04b", ex: [18, 30], ey: 24, m: [24, 35], hat: [24, 14], parts: [p("M14 14L11 5l7 5zM34 14l3-9-7 5z", "a"), p(E(24, 27, 15, 13)), p(C(21, 31, .9), "k", 0), p(C(27, 31, .9), "k", 0)] },
  alien:       { name: "Zib", b: "#c9b6ee", a: "#8bd8c9", ex: [17.5, 30.5], ey: 23, m: [24, 33], hat: [24, 8], parts: [p("M18 9L15 3M30 9l3-6", "n"), p(C(15, 3, 1.8), "a"), p(C(33, 3, 1.8), "a"), p("M24 8C12 8 7 18 9 27c2 8 8 13 15 13s13-5 15-13C41 18 36 8 24 8z")] },
  mushroom:    { name: "Spore", b: "#e58a7a", a: "#fff", ex: [19.5, 28.5], ey: 32, m: [24, 37.5], hat: [24, 7], parts: [p(R(14, 25, 20, 17, 7), "w"), p("M5 27C5 15 14 7 24 7s19 8 19 20z"), p(C(15, 17, 3), "w", 0), p(C(29, 14, 2.5), "w", 0), p(C(34, 22, 2.2), "w", 0)] },
  cactus:      { name: "Prickle", b: "#8fcf9e", a: "#f4a3b4", ex: [19.5, 28.5], ey: 22, m: [24, 29], hat: [24, 7], parts: [p(R(6, 18, 6, 12, 3)), p(R(36, 14, 6, 12, 3)), p(R(14, 7, 20, 34, 10))] },
  star:        { name: "Twinkle", b: "#fbe08a", a: "#f0c04b", ex: [19, 29], ey: 22, m: [24, 29.5], hat: [24, 5], parts: [p("M24 5l5.3 11.6 12.6 1.4-9.4 8.5 2.7 12.5L24 32.5 12.8 39l2.7-12.5-9.4-8.5 12.6-1.4z")] },
  moon:        { name: "Luna", b: "#f1ecc8", a: "#ddd5a0", ex: [18, 30], ey: 24, m: [24, 31], hat: [24, 9], parts: [p(C(24, 25, 16)), p(C(32, 34, 2.6), "a", 0), p(C(13, 32, 2), "a", 0), p(C(31, 14, 1.6), "a", 0)] },
  sun:         { name: "Sunny", b: "#fcd27a", a: "#f0a04b", ex: [19, 29], ey: 22.5, m: [24, 30], hat: [24, 10], parts: [p("M24 3v5M24 40v5M3 24h5M40 24h5M9 9l3.5 3.5M35.5 35.5L39 39M9 39l3.5-3.5M35.5 12.5L39 9", "a"), p(C(24, 24, 13.5))] },
};
export const KEYS = Object.keys(CHARACTERS);
export const MOODS = ["neutral", "happy", "worried", "frustrated"];
export const FESTIVE = {   // default set; each can be switched off. Dates are fixed month/day ranges (northern hemisphere default).
  birthday: { name: "Join anniversary", note: "the day the bot joined, each year" },
  newyear: { name: "New Year", from: [12, 31], to: [1, 2] },
  halloween: { name: "Halloween", from: [10, 24], to: [10, 31] },
  valentine: { name: "Valentine's", from: [2, 10], to: [2, 14] },
  winter: { name: "Winter", from: [12, 12], to: [12, 30] },
  spring: { name: "Spring", from: [3, 20], to: [4, 5] },
  summer: { name: "Summer", from: [6, 21], to: [8, 15] },
};
const ORDER = ["birthday", "newyear", "halloween", "valentine", "winter", "spring", "summer"];
const md = (d) => (d.getMonth() + 1) * 100 + d.getDate();
// which festive extra applies on `date` (a Date) for a bot that joined on `joined` (or null); `off` is a Set of switched-off ones, or "all"
export function festiveFor(date, joined = null, off = new Set()) {
  if (off === "all") return null;
  for (const k of ORDER) {
    if (off.has(k)) continue;
    if (k === "birthday") { if (joined && date.getFullYear() > joined.getFullYear() && md(date) === md(joined)) return k; continue; }
    const f = FESTIVE[k], a = f.from[0] * 100 + f.from[1], b = f.to[0] * 100 + f.to[1], t = md(date);
    if (a <= b ? t >= a && t <= b : t >= a || t <= b) return k;
  }
  return null;
}
// the mood comes from the kind of event (a fixed table, no bot tokens); mood is never the only sign: the tag and badge stay
export const MOOD_OF = { finished: "happy", released: "happy", question: "neutral", proposal: "neutral", back: "neutral", problem: "worried", failed: "frustrated" };
const INK = "#1f2633", FILL = (ch, f) => ({ b: ch.b, a: ch.a, w: "#ffffff", k: INK, n: "none" })[f];
function face(ch, mood) {
  const [x1, x2] = ch.ex, y = ch.ey, [mx, my] = ch.m, st = `stroke="${INK}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"`;
  let o = "";
  const dots = (r) => `<circle cx="${x1}" cy="${y}" r="${r}" fill="${INK}"/><circle cx="${x2}" cy="${y}" r="${r}" fill="${INK}"/>`;
  if (mood === "happy") o += [x1, x2].map((x) => `<path d="M${x - 2.6} ${y + 1}q2.6-3.8 5.2 0" fill="none" ${st}/>`).join("") + `<path d="M${mx - 3.5} ${my - 1}h7q-3.5 6.5-7 0z" fill="${INK}" ${st} stroke-width="1"/><ellipse cx="${x1 - 1.6}" cy="${y + 5}" rx="2.5" ry="1.5" fill="#f58aa5" opacity=".55"/><ellipse cx="${x2 + 1.6}" cy="${y + 5}" rx="2.5" ry="1.5" fill="#f58aa5" opacity=".55"/>`;
  else if (mood === "worried") o += dots(1.9) + `<path d="M${x1 - 3} ${y - 3.2}L${x1 + 2.4} ${y - 5.4}M${x2 + 3} ${y - 3.2}L${x2 - 2.4} ${y - 5.4}" fill="none" ${st} stroke-width="1.5"/><path d="M${mx - 3} ${my + .5}q1.5-2.2 3 0t3 0" fill="none" ${st}/><path d="M${x2 + 6} ${y - 8}q-2.4 3.4 0 4.6 2.4-1.2 0-4.6z" fill="#7fc4f0" stroke="${INK}" stroke-width=".8"/>`;
  else if (mood === "frustrated") o += dots(1.7) + `<path d="M${x1 - 3} ${y - 5.4}L${x1 + 2.4} ${y - 3.2}M${x2 + 3} ${y - 5.4}L${x2 - 2.4} ${y - 3.2}" fill="none" ${st} stroke-width="1.7"/><path d="M${mx - 3} ${my + 1.6}q3-3.6 6 0" fill="none" ${st}/>${(() => { const ax = x2 + 6, ay = y - 8, d = `M${ax} ${ay}l3-2M${ax + 1} ${ay + 4}l4-.4`; return `<path d="${d}" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#d7261e" stroke-width="1.8" stroke-linecap="round"/>`; })()}`;
  else o += dots(1.9) + `<path d="M${mx - 2.6} ${my - .2}q2.6 2.2 5.2 0" fill="none" ${st}/>`;
  return o;
}
function festive(ch, k) {
  const [hx, hy] = ch.hat, [x1, x2] = ch.ex, y = ch.ey, h = Math.min(13, hy + 3), o = (d, f, s = "") => `<path d="${d}" fill="${f}"${s ? ` stroke="${INK}" stroke-width="1" stroke-linejoin="round"` : ""}/>`;
  const hh = Math.min(15, hy + 3), rot = (g) => `<g transform="rotate(-10 ${hx} ${hy})">${g}</g>`;
  if (k === "newyear") return rot(o(`M${hx - 6} ${hy + 1}L${hx} ${hy - h}L${hx + 6} ${hy + 1}z`, "#f5c542", 1) + o(`M${hx - 3.4} ${hy - 4}l6.8 0M${hx - 4.8} ${hy - 1}l9.6 0`, "none", 1) + o(C(hx, hy - h, 2.2), "#fff", 1)) + o(C(6, 12, 1.4), "#ef6f8e") + o(C(42, 16, 1.4), "#4ea3f2") + o(C(40, 6, 1.4), "#f5c542") + o(C(8, 22, 1.4), "#3fb982");
  if (k === "birthday") return rot(o(`M${hx - 6} ${hy + 1}L${hx} ${hy - h}L${hx + 6} ${hy + 1}z`, "#f08fb8", 1) + o(`M${hx - 3.4} ${hy - 4}l6.8 0M${hx - 4.8} ${hy - 1}l9.6 0`, "none", 1) + o(C(hx, hy - h, 2.2), "#f5c542", 1)) + o(C(7, 10, 1.4), "#4ea3f2") + o(C(41, 12, 1.4), "#f5c542") + o(C(42, 24, 1.4), "#3fb982");
  if (k === "halloween") return rot(o(E(hx, hy + 1, 11, 2.4), "#3b2a5a", 1) + o(`M${hx - 6} ${hy}L${hx + 1} ${hy - hh}L${hx + 6} ${hy}z`, "#4a3470", 1) + o(R(hx - 5.6, hy - 4, 11.2, 2.5, 1), "#f0a04b"));
  if (k === "winter") return o(`M${hx - 9} ${hy + 2}a9 8 0 0 1 18 0z`, "#d9534f", 1) + o(R(hx - 9.6, hy, 19.2, 4, 2), "#fff", 1) + o(C(hx, hy - 7, 2.6), "#fff", 1) + o(C(6, 9, 1.3), "#fff", 1) + o(C(41, 7, 1.3), "#fff", 1) + o(C(43, 20, 1.3), "#fff", 1);
  if (k === "valentine") return o(heart(8, 9, 1.4), "#ef6f8e", 1) + o(heart(40, 12, 1.1), "#ef6f8e", 1) + o(heart(43, 24, .8), "#f5a0b5");
  if (k === "spring") { const fx = hx - 8, fy = hy - 1; return [[-3, 0], [3, 0], [0, -3], [0, 3], [-2.1, -2.1], [2.1, 2.1]].map(([dx, dy]) => o(C(fx + dx, fy + dy, 2.3), "#f9a8d4", 1)).join("") + o(C(fx, fy, 1.8), "#fbd860", 1); }
  if (k === "summer") return o(E(x1, y, 4.6, 3.8), INK) + o(E(x2, y, 4.6, 3.8), INK) + o(`M${x1 + 4.6} ${y}h${x2 - x1 - 9.2}`, "none", 1) + o(`M${x1 - 3} ${y - 1.6}l2 -1`, "none") + `<path d="M${x1 - 2.6} ${y - 1.4}l1.8-1M${x2 - 2.6} ${y - 1.4}l1.8-1" stroke="#fff" stroke-width="1.2" stroke-linecap="round"/>`;
  return "";
}
// the character as markup; no festive: pass null. Only fixed tags are ever written, so a character can't carry a script.
export function characterSvg(key, { mood = "neutral", fest = null, size = "100%" } = {}) {
  const ch = CHARACTERS[key] || CHARACTERS.robot_round;
  const parts = ch.parts.map((q) => `<path d="${q.d}" fill="${FILL(ch, q.f)}"${q.s ? ` stroke="${INK}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"` : ""}/>`).join("");
  return `<svg viewBox="-4 -6 56 56" width="${size}" height="${size}" role="img" aria-hidden="true">${parts}${face(ch, mood)}${fest ? festive(ch, fest) : ""}</svg>`;
}
// the round avatar: a soft disc tinted from the character's colour with the character in it
export function characterHtml(key, opts = {}, cls = "") {
  const ch = CHARACTERS[key] || CHARACTERS.robot_round;
  return `<span class="av ch ${cls}" style="background:color-mix(in srgb,${ch.b} 38%,var(--card))" aria-hidden="true">${characterSvg(key, opts)}</span>`;
}
export const isCharacter = (k) => Object.prototype.hasOwnProperty.call(CHARACTERS, k);
const hash = (n) => { let h = 0; for (const c of String(n ?? "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
// An automatic character for each name, given in the order the bots joined: the first free one from a spot picked by the name, so the same bot
// always looks the same, nobody shares until all are taken, and a later arrival never changes an earlier one.
export function autoCharacters(names) {
  const out = {}, used = new Set();
  for (const n of names) {
    let k = null; const start = hash(n) >>> 3;
    for (let i = 0; i < KEYS.length && !k; i++) { const c = KEYS[(start + i) % KEYS.length]; if (!used.has(c)) k = c; }
    k ??= KEYS[hash(n) % KEYS.length]; used.add(k); out[n] = k;
  }
  return out;
}
// the picker on a bot's settings: every character (with its name) and "Automatic"; `cur` is the current choice
export function characterPicker(cur, esc = (s) => s) {
  return `<div class="avpick" role="radiogroup" aria-label="Character">${KEYS.map((k) => `<button type="button" role="radio" class="avo${k === cur ? " on" : ""}" data-avatar="${k}" aria-checked="${k === cur}" aria-label="${esc(CHARACTERS[k].name)}">${characterHtml(k, { mood: "happy" })}</button>`).join("")}<button type="button" role="radio" class="avo auto${isCharacter(cur) ? "" : " on"}" data-avatar="" aria-checked="${!isCharacter(cur)}">Automatic</button></div>`;
}
// Which mood a post's face shows. The app's own signs win where it matters: a problem (rank 2) always looks worried or frustrated, and a post that needs
// the owner (rank 1) is never cheerful; elsewhere the bot's own word wins, else finished work is happy and everything else neutral.
export const chooseMood = (rank, keep, bm) => rank === 2 ? (keep ? "frustrated" : "worried") : rank === 1 ? (bm && bm !== "happy" && MOODS.includes(bm) ? bm : "neutral") : (MOODS.includes(bm) ? bm : rank === 3 ? "happy" : "neutral");
