// Sets the look before the page draws (no flash). The look is { mode, scheme, custom }:
//   mode    "auto" (match the device), "light" or "dark"
//   scheme  "inkblue" (default), "sage", "teal" or "custom"
//   custom  { light: { go, no }, dark: { go, no } } as #rrggbb
// It is kept on this device, and the app also saves it to the owner's account so it follows them.
// A custom color that would be hard to read is nudged until text on it passes 4.5:1; the picked
// value is kept and the Settings screen says when it was adjusted.
(function () {
  // Refuse to run inside another site's frame (clickjacking: an overlay could trick a tap on Approve).
  if (window.top !== window.self) { document.documentElement.innerHTML = ""; throw new Error("framed"); }
  var root = document.documentElement, KEY = "qp-look", OLD = "qp-mode";
  var BASE = { // surfaces and text for custom schemes (same as Ink blue); Go/No come from the picks
    light: { paper: "#f8f9fb", card: "#ffffff", dark: "#0e1626" }, dark: { paper: "#12151b", card: "#1a1f27", dark: "#0e1626" } };
  var PALS = { // for the swatches in Settings: paper, go, no
    inkblue: { name: "Ink blue", light: ["#f8f9fb", "#2456d6", "#a8442a"], dark: ["#12151b", "#8caaf5", "#e5a58f"] },
    sage: { name: "Sage", light: ["#fafaf7", "#1a7f37", "#b00020"], dark: ["#151615", "#8cc6a0", "#e2a097"] },
    teal: { name: "Teal on sand", light: ["#faf6f0", "#0f766e", "#b4472a"], dark: ["#171512", "#6fc1b5", "#e6a184"] } };
  var DEFAULT = { mode: "auto", scheme: (window.QP && PALS[window.QP.palette] ? window.QP.palette : "inkblue"),
    custom: { light: { go: "#2456d6", no: "#a8442a" }, dark: { go: "#8caaf5", no: "#e5a58f" } } };
  var HEX = /^#[0-9a-f]{6}$/i;

  function rgb(h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
  function hex(c) { return "#" + c.map(function (v) { return ("0" + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2); }).join(""); }
  function lum(h) { var c = rgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function mix(a, b, t) { var x = rgb(a), y = rgb(b); return hex(x.map(function (v, i) { return v + (y[i] - v) * t; })); }
  // nudge a color toward black (light mode) or white (dark mode) until it reads on both surfaces
  function readable(c, mode) {
    var s = BASE[mode], target = mode === "dark" ? "#ffffff" : "#000000", out = c, t = 0;
    while (t <= 1 && Math.min(contrast(out, s.paper), contrast(out, s.card)) < 4.5) { t += 0.04; out = mix(c, target, t); }
    return out;
  }
  function resolve(look, mode) {
    var c = look.custom[mode], s = BASE[mode], go = readable(c.go, mode), no = readable(c.no, mode);
    var ink = contrast("#ffffff", go) >= contrast(s.dark, go) ? "#ffffff" : s.dark;
    return { go: go, no: no, goink: ink, goAdjusted: go.toLowerCase() !== c.go.toLowerCase(), noAdjusted: no.toLowerCase() !== c.no.toLowerCase(),
      goRatio: contrast(c.go, s.paper), noRatio: contrast(c.no, s.paper) };
  }
  function clean(x) { // accept only well-formed values
    var l = JSON.parse(JSON.stringify(DEFAULT)); x = x || {};
    if (["auto", "light", "dark"].indexOf(x.mode) >= 0) l.mode = x.mode;
    if (x.scheme === "custom" || PALS[x.scheme]) l.scheme = x.scheme;
    ["light", "dark"].forEach(function (m) { ["go", "no"].forEach(function (k) {
      var v = x.custom && x.custom[m] && x.custom[m][k]; if (typeof v === "string" && HEX.test(v)) l.custom[m][k] = v.toLowerCase(); }); });
    return l;
  }
  function load() {
    var raw = null; try { raw = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    if (!raw) { var old = null; try { old = localStorage.getItem(OLD); } catch (e) {} if (old === "dark" || old === "light") raw = { mode: old }; }
    return clean(raw);
  }
  var look = load();
  function isDark() { return look.mode === "dark" || (look.mode === "auto" && matchMedia("(prefers-color-scheme: dark)").matches); }
  function apply() {
    var m = isDark() ? "dark" : "light", st = root.style;
    root.setAttribute("data-theme", m);
    root.setAttribute("data-palette", look.scheme === "custom" ? "inkblue" : look.scheme);
    ["--go", "--goink", "--alert"].forEach(function (v) { st.removeProperty(v); });
    if (look.scheme === "custom") { var r = resolve(look, m); st.setProperty("--go", r.go); st.setProperty("--goink", r.goink); st.setProperty("--alert", r.no); }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", getComputedStyle(root).getPropertyValue("--paper").trim() || "#f8f9fb");
    var t = document.getElementById("modeT");
    if (t) { t.setAttribute("aria-checked", String(isDark())); document.getElementById("modeL").textContent = isDark() ? "Dark mode on" : "Dark mode off"; }
  }
  function save(silent) {
    try { localStorage.setItem(KEY, JSON.stringify(look)); } catch (e) {}
    apply();
    if (!silent && api.onSave) api.onSave(JSON.parse(JSON.stringify(look)));
  }
  var api = {
    PALS: PALS, contrast: contrast, resolve: resolve, isDark: isDark, apply: apply, onSave: null,
    get: function () { return JSON.parse(JSON.stringify(look)); },
    set: function (patch, silent) { // patch: { mode?, scheme?, custom? }
      var n = JSON.parse(JSON.stringify(look)); for (var k in patch) n[k] = patch[k]; look = clean(n); save(silent); },
    toggle: function () { api.set({ mode: isDark() ? "light" : "dark" }); },
    isDefault: function () { return JSON.stringify(look) === JSON.stringify(clean({})); }
  };
  window.QPtheme = api;
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () { if (look.mode === "auto") apply(); });
  apply();
})();

// iPhone Larger Text: Safari knows the system text size as the font "-apple-system-body" (17 px at the default setting).
// Scale the root so the default setting looks exactly as before (16 px) and bigger or smaller settings follow in proportion.
(function () {
  if (!window.CSS || !CSS.supports || !CSS.supports("font", "-apple-system-body")) return;
  function size() {
    var p = document.createElement("span"); p.style.cssText = "font:-apple-system-body;position:absolute;visibility:hidden";
    document.body.appendChild(p); var px = parseFloat(getComputedStyle(p).fontSize); p.remove();
    if (px > 8 && px < 80) document.documentElement.style.fontSize = (16 * px / 17).toFixed(2) + "px";
  }
  document.addEventListener("DOMContentLoaded", size); document.addEventListener("visibilitychange", function () { if (!document.hidden) size(); });
})();
