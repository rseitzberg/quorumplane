// The picture on a big moment in the feed: a short scene drawn from the project's colour and icon, plus a small badge for what happened.
// Chosen by a fixed table from the kind of event (no bot, no tokens, no stored image). Only fixed tags are written here; the colour is one of
// the built-in project colours and the icon shape comes from the built-in set.
import { shapeOf } from "./avatars.js";
const HILLS = '<path class="h1" d="M0 56C50 40 90 42 150 54S260 60 320 44V84H0z"/><path class="h2" d="M0 70C60 60 120 64 180 70S280 72 320 65V84H0z"/>';
const ART = {
  finished: '<circle class="sunf" cx="262" cy="22" r="12"/>' + HILLS,
  released: '<g class="ln"><path d="M262 22v-9M245 29l-6-6M279 29l6-6M233 44h-10M291 44h10"/></g><circle class="sunf" cx="262" cy="46" r="16"/>' + HILLS,
  question: '<circle class="sunf" cx="262" cy="20" r="11" opacity=".5"/>' + HILLS + '<path class="fork" d="M214 84C226 70 236 64 248 58M248 58C262 52 272 50 284 46M248 58C260 64 272 66 286 72"/><rect class="mist" x="0" y="30" width="100" height="6" rx="3"/><rect class="mist" x="20" y="44" width="90" height="6" rx="3"/><rect class="mist" x="215" y="26" width="105" height="6" rx="3"/>',
  problem: '<g class="cl"><circle cx="246" cy="24" r="12"/><circle cx="262" cy="18" r="15"/><circle cx="280" cy="26" r="11"/><rect x="236" y="24" width="52" height="13" rx="6"/></g><g class="rain"><path d="M248 43l-3 8M262 43l-3 8M276 43l-3 8"/></g>' + HILLS,
  proposal: HILLS + '<path class="fork" d="M150 84C190 70 210 66 236 58S280 46 300 40" stroke-dasharray="1 7"/><circle class="sunf" cx="276" cy="18" r="10"/>',
};
const SYM = {   // 24 grid badge symbols, colour role
  finished: ['<path d="M5 12.5l4.5 4.5L19 7.5"/>', "var(--go)", "Finished"],
  released: ['<path d="M6 21V4M6 5h11l-2.5 4 2.5 4H6"/>', "var(--pcl)", "Released"],
  question: ['<path d="M9.2 9a2.9 2.9 0 1 1 4.2 2.6c-.9.5-1.4 1.1-1.4 2.1M12 17.5v.1"/>', "var(--warn)", "Question"],
  problem: ['<path d="M12 7v6M12 17v.1"/>', "var(--alert)", "Problem"],
  proposal: ['<path d="M7 4h8l3 3v13H7zM10 12h5M10 16h5"/>', "var(--go)", "Proposal"],
};
export const SCENES = Object.keys(ART);
export function sceneHtml(kind, color, icon) {
  if (!ART[kind]) return "";
  const [p, c, n] = SYM[kind];
  return `<div class="scene" style="--pc:${color};--sc:${c}" role="img" aria-label="${n}"><svg class="bg" viewBox="0 0 320 84" preserveAspectRatio="none" aria-hidden="true">${ART[kind]}</svg><div class="hero"><svg viewBox="0 0 24 24" aria-hidden="true">${shapeOf(icon)}</svg></div><span class="sym"><svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg></span></div>`;
}
