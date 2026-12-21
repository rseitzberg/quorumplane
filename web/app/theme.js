// Sets the look before the page draws (no flash): palette from config.js, mode from the saved
// choice or the phone's own setting. The sidebar's switch calls window.QPtheme.toggle().
(function () {
  var root = document.documentElement, KEY = "qp-mode";
  var palette = (window.QP && window.QP.palette) || "sage";
  var dark = function () { var s = null; try { s = localStorage.getItem(KEY); } catch (e) {}
    return s ? s === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; };
  function apply() {
    root.setAttribute("data-palette", palette);
    root.setAttribute("data-theme", dark() ? "dark" : "light");
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", getComputedStyle(root).getPropertyValue("--paper").trim() || "#fafaf7");
    var t = document.getElementById("modeT");
    if (t) { t.setAttribute("aria-checked", String(dark())); document.getElementById("modeL").textContent = dark() ? "Dark mode on" : "Dark mode off"; }
  }
  window.QPtheme = { apply: apply, toggle: function () { try { localStorage.setItem(KEY, dark() ? "light" : "dark"); } catch (e) {} apply(); } };
  apply();
})();
