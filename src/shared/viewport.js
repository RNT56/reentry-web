const editingSelector =
  'input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]):not([type=hidden]):not([readonly]):not([disabled]),textarea:not([readonly]):not([disabled]),[contenteditable="true"]';
const properties = [
  "--visual-viewport-height",
  "--visual-viewport-width",
  "--visual-viewport-top",
  "--visual-viewport-left",
  "--keyboard-inset-height",
];
const positive = (value, fallback) =>
  Number.isFinite(value) && value > 0 ? value : fallback;
const offset = (value) => (Number.isFinite(value) ? Math.max(0, value) : 0);

/** Keyboard state uses an unzoomed baseline, never a pinch-reduced viewport. */
export function createViewportState({ now = Date.now } = {}) {
  let width = 0,
    baseline = 0,
    keyboard = false,
    rotation = null;
  return (measurement) => {
    const layoutWidth = positive(measurement.width, 1),
      layoutHeight = positive(measurement.height, 1),
      visibleWidth = positive(measurement.visibleWidth, layoutWidth),
      visibleHeight = positive(measurement.visibleHeight, layoutHeight),
      top = offset(measurement.top),
      left = offset(measurement.left),
      zoomed = Math.abs(positive(measurement.scale, 1) - 1) > 0.02;
    const rotated = Math.abs(layoutWidth - width) > 40;
    if (rotated) {
      // Safari may publish the new landscape width before replacing the old
      // portrait height. Do not turn that intermediate height into a permanent
      // keyboard baseline. The old width bounds the new landscape height.
      rotation =
        width && layoutWidth > width * 1.2 && layoutHeight > width * 1.25
          ? { ceiling: width, expires: now() + 1200 }
          : null;
    }
    if (
      rotation &&
      (layoutHeight <= rotation.ceiling + 40 || now() > rotation.expires)
    )
      rotation = null;
    const baselineHeight = rotation
      ? Math.min(layoutHeight, rotation.ceiling)
      : layoutHeight;
    if (!baseline || rotated) {
      width = layoutWidth;
      baseline = baselineHeight;
      keyboard = false;
    }
    if (!zoomed) {
      // During focus transfer Safari can briefly report body as active. Keep
      // the pre-keyboard baseline until the visual viewport actually recovers.
      if (!keyboard && !measurement.editing) baseline = baselineHeight;
      else baseline = Math.max(baseline, baselineHeight);
      const threshold = Math.max(80, Math.min(140, baseline * 0.18)),
        gap = baseline - visibleHeight;
      keyboard = !!(
        measurement.touch &&
        measurement.hasVisualViewport &&
        (measurement.editing || keyboard) &&
        gap > threshold * (keyboard ? 0.65 : 1)
      );
    }
    // Pinch zoom must not masquerade as an on-screen keyboard or reset the
    // baseline. An already visible keyboard retains its state while zooming.
    return {
      width: visibleWidth,
      height: visibleHeight,
      top,
      left,
      keyboard,
      inset: keyboard ? Math.max(0, baseline - visibleHeight - top) : 0,
    };
  };
}

// Scroll only in response to a focus, caret or keyboard size change. A user
// scrolling back to read while typing must remain in control of the document.
export function keyboardScroll(rect, visible, header = 0) {
  const top = Math.max(visible.top, header) + 12;
  const bottom = visible.top + visible.height - 18;
  if (!rect || rect.height <= 0 || rect.height > bottom - top) return 0;
  if (rect.bottom > bottom) return Math.ceil(rect.bottom - bottom);
  if (rect.top < top) return Math.floor(rect.top - top);
  return 0;
}

// On a phone the title and draft actions can occupy almost all the room
// above the keyboard. Make room once when writing starts, never on a scroll.
export function manuscriptScroll(rect, visible, toolbar, firstFocus) {
  // At scale 1, iOS already includes the keyboard pan in a caret range's
  // client rectangle. Adding visualViewport.offsetTop would count it twice.
  const top = toolbar + 12;
  const bottom = visible.height - 50;
  if (!rect.height || rect.height > bottom - top) return 0;
  if (firstFocus && (rect.top < top || rect.bottom > bottom - 72))
    return Math.round(rect.top - top - (bottom - top - rect.height) * 0.3);
  if (rect.top < top) return Math.floor(rect.top - top);
  return Math.max(0, Math.ceil(rect.bottom - bottom));
}

function keepEditingVisible(focused, doc, win, visible, firstFocus) {
  if (
    !focused?.getBoundingClientRect ||
    focused.closest("dialog,[popover],.chart-fullscreen,[aria-modal=true]")
  )
    return;
  let rect = focused.getBoundingClientRect();
  if (focused.isContentEditable) {
    const selection = doc.getSelection();
    if (
      !selection?.isCollapsed ||
      !selection.rangeCount ||
      !focused.contains(selection.anchorNode)
    )
      return;
    rect = selection.getRangeAt(0).getBoundingClientRect();
  }
  const header =
    doc.querySelector(".app-header")?.getBoundingClientRect().bottom || 0;
  const tools =
    focused
      .closest(".studio-workbench")
      ?.querySelector(".studio-modes")
      ?.getBoundingClientRect().bottom || 0;
  const toolbar = focused
    .closest(".writing-surface")
    ?.querySelector(".writing-toolbar");
  const delta =
    toolbar && visible.width <= 680 && focused.closest(".writing-prose")
      ? manuscriptScroll(
          rect,
          visible,
          (parseFloat(win.getComputedStyle(toolbar).top) || 0) +
            toolbar.offsetHeight,
          firstFocus,
        )
      : keyboardScroll(
          rect,
          visible,
          Math.max(header, tools, toolbar?.getBoundingClientRect().bottom || 0),
        );
  if (delta) win.scrollBy({ top: delta, behavior: "instant" });
}

/** Publish the visible viewport for auth, overlays and the authenticated shell. */
export function mountViewport(root) {
  const doc = root.ownerDocument || document,
    win = doc.defaultView || window,
    html = doc.documentElement,
    viewport = win.visualViewport,
    measure = createViewportState();
  const previousStyles = properties.map((name) => [
    name,
    html.style.getPropertyValue(name),
    html.style.getPropertyPriority(name),
  ]);
  const previousKeyboard = html.classList.contains("keyboard-open");
  const rails = new WeakMap();
  let frame = 0,
    holdings = null,
    alive = true;
  function set(name, value) {
    const next = `${Math.round(value * 100) / 100}px`;
    if (html.style.getPropertyValue(name) !== next)
      html.style.setProperty(name, next);
  }
  let reveal = false,
    firstFocus = false,
    settle = null;
  function cancelSettle() {
    if (settle !== null) win.clearTimeout(settle);
    settle = null;
    firstFocus = false;
  }
  function update() {
    frame = 0;
    if (!alive) return;
    const focused = doc.activeElement,
      editing = !!focused?.matches(editingSelector),
      visible = measure({
        width: win.innerWidth,
        height: win.innerHeight,
        visibleWidth: viewport?.width,
        visibleHeight: viewport?.height,
        top: viewport?.offsetTop,
        left: viewport?.offsetLeft,
        scale: viewport?.scale,
        hasVisualViewport: !!viewport,
        editing,
        touch:
          win.matchMedia("(any-pointer: coarse)").matches ||
          (win.navigator?.maxTouchPoints || 0) > 0,
      });
    set("--visual-viewport-height", visible.height);
    set("--visual-viewport-width", visible.width);
    set("--visual-viewport-top", visible.top);
    set("--visual-viewport-left", visible.left);
    set("--keyboard-inset-height", visible.inset);
    html.classList.toggle("keyboard-open", visible.keyboard);
    if (
      reveal &&
      visible.keyboard &&
      editing &&
      Math.abs((viewport?.scale || 1) - 1) <= 0.02
    ) {
      if (
        firstFocus &&
        visible.width <= 680 &&
        focused.matches(".writing-prose")
      ) {
        // WebKit can pan the document again after the first viewport resize.
        // Wait for that animation before aligning the insertion point.
        if (settle !== null) win.clearTimeout(settle);
        settle = win.setTimeout(() => {
          cancelSettle();
          if (
            doc.activeElement !== focused ||
            !alive ||
            !html.classList.contains("keyboard-open") ||
            Math.abs((viewport?.scale || 1) - 1) > 0.02
          )
            return;
          keepEditingVisible(
            focused,
            doc,
            win,
            {
              ...visible,
              height: viewport?.height ?? visible.height,
            },
            true,
          );
        }, 240);
      } else {
        cancelSettle();
        keepEditingVisible(focused, doc, win, visible, false);
      }
    }
    reveal = false;
    for (const rail of root.querySelectorAll(
      ".section-nav,.macro-filters,.intelligence-tabs,.journal-categories",
    )) {
      const selected = rail.querySelector(
        '[aria-current]:not([aria-current="false"]),[aria-selected="true"],[aria-pressed="true"]',
      );
      if (!selected) continue;
      const width = rail.clientWidth;
      const previous = rails.get(rail);
      if (previous?.selected === selected && previous.width === width) continue;
      rails.set(rail, { selected, width });
      if (rail.scrollWidth <= width + 1) continue;
      const bounds = rail.getBoundingClientRect();
      const item = selected.getBoundingClientRect();
      const inset = Math.min(12, Math.max(0, (width - item.width) / 2));
      if (item.right > bounds.right - inset)
        rail.scrollLeft += item.right - bounds.right + inset;
      else if (item.left < bounds.left + inset)
        rail.scrollLeft += item.left - bounds.left - inset;
    }
    const shell = root.querySelector(".shell");
    if (!shell) return;
    const headerHeight = shell.querySelector(".app-header")?.offsetHeight || 64,
      plannerRect = shell.querySelector(".planner")?.getBoundingClientRect(),
      targetRect = shell.querySelector(".ceiling")?.getBoundingClientRect(),
      inPlanner =
        plannerRect &&
        plannerRect.top < visible.top + headerHeight + 40 &&
        plannerRect.bottom > visible.top + headerHeight + 180,
      targetVisible =
        targetRect &&
        targetRect.top >= visible.top + headerHeight + 8 &&
        targetRect.bottom <= visible.top + visible.height - 94;
    shell.classList.toggle(
      "dock-visible",
      !!inPlanner && !targetVisible && !visible.keyboard,
    );
    const nextHoldings = shell.querySelector(".holdings-list");
    if (nextHoldings && nextHoldings !== holdings) {
      holdings = nextHoldings;
      const selected = holdings.querySelector(".selected");
      if (selected && !editing && !visible.keyboard) {
        const listRect = holdings.getBoundingClientRect(),
          selectedRect = selected.getBoundingClientRect();
        if (win.matchMedia("(min-width: 851px)").matches) {
          if (selectedRect.bottom > listRect.bottom)
            holdings.scrollTop += selectedRect.bottom - listRect.bottom + 8;
          else if (selectedRect.top < listRect.top)
            holdings.scrollTop += selectedRect.top - listRect.top - 8;
        } else if (selectedRect.right > listRect.right) {
          holdings.scrollLeft += selectedRect.right - listRect.right + 8;
        } else if (selectedRect.left < listRect.left) {
          holdings.scrollLeft += selectedRect.left - listRect.left - 8;
        }
      }
    }
  }
  function schedule() {
    if (alive && !frame) frame = win.requestAnimationFrame(update);
  }
  function revealEditor(event) {
    if (event?.isComposing) return;
    if (event?.type === "focusin") firstFocus = true;
    reveal = true;
    schedule();
  }
  const observer = new win.MutationObserver(schedule);
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-current", "aria-selected", "aria-pressed"],
  });
  win.addEventListener("scroll", schedule, { passive: true });
  win.addEventListener("resize", revealEditor, { passive: true });
  win.addEventListener("pageshow", schedule);
  viewport?.addEventListener("resize", revealEditor, { passive: true });
  viewport?.addEventListener("scroll", schedule, { passive: true });
  doc.addEventListener("touchstart", cancelSettle, { passive: true });
  doc.addEventListener("focusout", cancelSettle);
  doc.addEventListener("focusin", revealEditor);
  doc.addEventListener("focusout", schedule);
  doc.addEventListener("input", revealEditor);
  doc.addEventListener("visibilitychange", schedule);
  schedule();
  return {
    refresh: schedule,
    destroy() {
      alive = false;
      observer.disconnect();
      win.cancelAnimationFrame(frame);
      win.removeEventListener("scroll", schedule);
      win.removeEventListener("resize", revealEditor);
      win.removeEventListener("pageshow", schedule);
      viewport?.removeEventListener("resize", revealEditor);
      viewport?.removeEventListener("scroll", schedule);
      cancelSettle();
      doc.removeEventListener("touchstart", cancelSettle);
      doc.removeEventListener("focusout", cancelSettle);
      doc.removeEventListener("focusin", revealEditor);
      doc.removeEventListener("focusout", schedule);
      doc.removeEventListener("input", revealEditor);
      doc.removeEventListener("visibilitychange", schedule);
      html.classList.toggle("keyboard-open", previousKeyboard);
      for (const [name, value, priority] of previousStyles) {
        if (value) html.style.setProperty(name, value, priority);
        else html.style.removeProperty(name);
      }
    },
  };
}
