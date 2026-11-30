// The server renders complete, visible text. Animation never determines visibility.
export function installReadingMotion(doc = document, win = window) {
  const media = win.matchMedia("(prefers-reduced-motion: reduce)");
  const control = doc.querySelector("[data-reading-motion]");
  let preference = "system";
  try {
    preference = win.localStorage.getItem("reentry:reading-motion") || "system";
  } catch {
    /* Private browsing can disable storage. */
  }
  const reduced = () => media.matches || preference === "reduce";
  function sync() {
    const quiet = reduced();
    doc.documentElement.dataset.readingMotion = quiet ? "reduce" : "full";
    if (control) {
      control.setAttribute("aria-pressed", String(quiet));
      control.textContent = quiet ? "Reduced motion" : "Reduce motion";
      control.title = media.matches
        ? "Reduced motion follows your device preference"
        : "Toggle reading animations";
      control.disabled = media.matches;
    }
  }
  sync();
  control?.addEventListener("click", () => {
    preference = reduced() ? "system" : "reduce";
    try {
      win.localStorage.setItem("reentry:reading-motion", preference);
    } catch {
      /* Preference still applies to this page. */
    }
    sync();
    win.dispatchEvent(new Event("reentry:reading-motion"));
  });
  media.addEventListener("change", sync);
  win.addEventListener("storage", (event) => {
    if (event.key === "reentry:reading-motion") {
      preference = event.newValue || "system";
      sync();
      win.dispatchEvent(new Event("reentry:reading-motion"));
    }
  });
  return { reduced };
}
