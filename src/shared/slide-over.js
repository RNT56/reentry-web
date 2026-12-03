import { beginDialogSession, finishDialogSession } from "./dialog-session.js";

let activeSurface;

/** A top-layer reader; the underlying workspace keeps its viewport. */
export function openSlideOver({ markup, onClose = () => {} }) {
  activeSurface?.destroy();
  const dialog = document.createElement("dialog");
  const win = dialog.ownerDocument.defaultView;
  const preference = win.matchMedia("(prefers-reduced-motion: reduce)");
  dialog.className = "asset-drawer";
  dialog.setAttribute("aria-labelledby", "asset-drawer-title");
  dialog.innerHTML = markup;
  let disposed = false,
    closing = false,
    timer,
    animation;
  const stopAnimation = () => {
    clearTimeout(timer);
    animation?.cancel();
    animation = null;
  };
  const finish = () => {
    if (disposed) return;
    disposed = true;
    stopAnimation();
    preference.removeEventListener("change", settleMotion);
    win.removeEventListener("resize", settleMotion);
    win.visualViewport?.removeEventListener("resize", settleMotion);
    win.removeEventListener("pagehide", finish);
    if (activeSurface?.dialog === dialog) activeSurface = null;
    try {
      onClose();
    } finally {
      if (dialog.open) dialog.close();
      finishDialogSession(dialog);
      dialog.remove();
    }
  };
  const offset = (distance) =>
    win
      .getComputedStyle(dialog)
      .getPropertyValue("--drawer-placement")
      .trim() === "bottom"
      ? `translateY(${distance}px)`
      : `translateX(${distance}px)`;
  function settleMotion() {
    if (closing) finish();
    else stopAnimation();
  }
  const close = () => {
    if (disposed || closing) return;
    closing = true;
    if (preference.matches || !dialog.animate) return finish();
    const current = win.getComputedStyle(dialog);
    const from = { transform: current.transform, opacity: current.opacity };
    stopAnimation();
    animation = dialog.animate([from, { transform: offset(32), opacity: 0 }], {
      duration: 160,
      easing: "cubic-bezier(.4,0,1,1)",
      fill: "forwards",
    });
    const exit = animation;
    exit.finished
      ?.then(() => {
        if (animation === exit) finish();
      })
      .catch(() => {});
    // Retain a close deadline if an engine suspends its animation timeline.
    timer = setTimeout(finish, 200);
  };
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("close", finish);
  let outsideDown = false;
  const outside = (e) => {
    const b = dialog.getBoundingClientRect();
    return (
      e.target === dialog &&
      (e.clientX < b.left ||
        e.clientX > b.right ||
        e.clientY < b.top ||
        e.clientY > b.bottom)
    );
  };
  dialog.addEventListener("pointerdown", (event) => {
    outsideDown = outside(event);
  });
  dialog.addEventListener("click", (event) => {
    if (outsideDown && outside(event)) close();
    outsideDown = false;
  });
  document.body.append(dialog);
  beginDialogSession(dialog);
  try {
    dialog.showModal();
  } catch (error) {
    finish();
    throw error;
  }
  const dismiss = dialog.querySelector("[data-drawer-close]");
  dismiss.addEventListener("click", close);
  dismiss.focus({ preventScroll: true });
  if (!preference.matches && dialog.animate)
    animation = dialog.animate(
      [
        { transform: offset(40), opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 230, easing: "cubic-bezier(.16,1,.3,1)" },
    );
  // Focus navigation and changing geometry complete an entry immediately.
  dialog.addEventListener("focusin", () => {
    if (!closing) stopAnimation();
  });
  preference.addEventListener("change", settleMotion);
  win.addEventListener("resize", settleMotion, { passive: true });
  win.visualViewport?.addEventListener("resize", settleMotion, {
    passive: true,
  });
  win.addEventListener("pagehide", finish);
  activeSurface = {
    dialog,
    close,
    destroy: finish,
    isOpen: () => !disposed && !closing,
  };
  return activeSurface;
}
