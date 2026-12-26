// Shared rules for keeping a screen current without disturbing the person using it.
// Nothing runs while the page is hidden or offline, while a sheet is open, or while a text box has the cursor.
export const idle = () => {
  const a = document.activeElement;
  return document.visibilityState === "visible" && navigator.onLine !== false && !document.querySelector(".sheet, .dim")
    && !(a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable));
};
// Call `fn` every `ms` and when the page comes back to the front, only while `alive()` is true and the person is idle.
// One run at a time; a failed run is ignored (the next one tries again). Returns a function that stops it.
export function poll(fn, ms, alive) {
  let busy = false, stopped = false;
  const stop = () => { stopped = true; clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  const run = async () => {
    if (stopped) return; if (!alive()) return stop();
    if (busy || !idle()) return;
    busy = true; try { await fn(); } catch { /* offline or a hiccup: try again next time */ } finally { busy = false; }
  };
  const onVis = () => { if (document.visibilityState === "visible") run(); };
  const t = setInterval(run, ms); document.addEventListener("visibilitychange", onVis);
  return stop;
}
