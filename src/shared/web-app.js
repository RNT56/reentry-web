// An installed window can survive several background/foreground cycles.
// Keep the document mounted so that offline transitions don't erase edits.
export function mountWebApp() {
  const installed =
    navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  const root = document.documentElement;
  root.classList.toggle("installed", !!installed);
  const indicator = document.createElement("div");
  indicator.className = "connection-status";
  indicator.setAttribute("role", "status");
  document.body.append(indicator);
  const update = () => {
    indicator.hidden = navigator.onLine !== false;
    indicator.textContent = indicator.hidden ? "" : "Offline · Updates paused";
  };
  update();
  window.addEventListener("offline", update);
  window.addEventListener("online", update);
  window.addEventListener("pageshow", update);
  if (installed && "serviceWorker" in navigator) {
    // Defer recovery setup until the initial route is interactive.
    const register = () =>
      navigator.serviceWorker
        .register("/reentry-worker.js", { updateViaCache: "none" })
        .catch(() => {
          // Storage can be disabled. All online features remain available.
        });
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }
}
