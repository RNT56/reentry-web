const timelines = new WeakMap();

export function installEditionTimeline(root = document) {
  timelines.get(root)?.();
  const list = root.querySelector("[data-edition-list]");
  if (!list) return () => {};
  const doc = list.ownerDocument;
  const win = doc.defaultView;
  const stops = [...list.querySelectorAll("[data-edition-stop]")];
  if (!stops.length) return () => {};
  const index = root.querySelector("[data-edition-index]");
  const indexScroller = index?.querySelector(".edition-index-links");
  const links = [...(index?.querySelectorAll("[data-edition-jump]") || [])];
  const stories = stops.map((stop) => stop.querySelector(".edition-story"));
  const media = win.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let destroyed = false;
  let current = -1;
  let indexResized = true;
  let quiet = reduced();
  let preferredTarget = locationTarget();
  let clampedTarget = false;

  function locationTarget() {
    try {
      const hash = win.location.hash;
      const id = /^#\/journal(?:\?|$)/.test(hash)
        ? "edition-" +
          new URLSearchParams(hash.split("?")[1] || "").get("entry")
        : decodeURIComponent(hash.slice(1));
      return stops.findIndex((stop) => stop.id === id);
    } catch {
      return -1;
    }
  }

  function navigation() {
    preferredTarget = locationTarget();
    clampedTarget = false;
    queue();
  }

  function reduced() {
    if (media.matches || doc.documentElement.dataset.readingMotion === "reduce")
      return true;
    try {
      return win.localStorage.getItem("reentry:reading-motion") === "reduce";
    } catch {
      return false;
    }
  }

  function update() {
    frame = 0;
    if (destroyed || !list.isConnected) return;
    const height = win.innerHeight;
    const scrollMargin =
      parseFloat(win.getComputedStyle(stops[0]).scrollMarginTop) || 0;
    const scrollPadding =
      parseFloat(win.getComputedStyle(doc.documentElement).scrollPaddingTop) ||
      0;
    const readingLine =
      scrollPadding + scrollMargin + Math.min(height * 0.2, 160);
    const rects = stops.map((stop) => stop.getBoundingClientRect());
    let active = rects.findIndex((rect) => rect.bottom > readingLine);
    if (active < 0) active = stops.length - 1;
    if (
      win.scrollY + height >= doc.documentElement.scrollHeight - 2 &&
      rects.at(-1)?.top < height
    ) {
      const requested = rects[preferredTarget];
      clampedTarget =
        !!requested && requested.top < height && requested.bottom > readingLine;
      active = clampedTarget ? preferredTarget : stops.length - 1;
    } else if (
      clampedTarget ||
      rects[preferredTarget]?.top <= scrollPadding + scrollMargin + 1
    ) {
      // Once the destination fits normally or the reader leaves the bottom,
      // ordinary scroll geometry resumes control of the current edition.
      preferredTarget = -1;
      clampedTarget = false;
    }
    const changed = active !== current;
    if (changed) {
      current = active;
      stops.forEach((stop, position) => {
        stop.toggleAttribute("data-current", position === active);
        stop.toggleAttribute("data-past", position < active);
      });
      links.forEach((link, position) => {
        if (position === active) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    }
    if (changed || indexResized) keepCurrentVisible();
    indexResized = false;

    stories.forEach((story, position) => {
      if (!story) return;
      if (quiet || story.contains(doc.activeElement)) {
        story.style.removeProperty("--edition-opacity");
        story.style.removeProperty("--edition-offset");
        return;
      }
      const rect = rects[position];
      const entering = Math.max(
        0,
        Math.min(1, (rect.top - height * 0.62) / (height * 0.38)),
      );
      const leaving = Math.max(
        0,
        Math.min(1, (readingLine - rect.bottom) / (height * 0.25)),
      );
      story.style.setProperty(
        "--edition-opacity",
        String(1 - Math.max(entering, leaving) * 0.72),
      );
      story.style.setProperty(
        "--edition-offset",
        `${entering * 22 - leaving * 12}px`,
      );
    });
  }

  function queue() {
    if (!destroyed && !frame) frame = win.requestAnimationFrame(update);
  }

  function keepCurrentVisible() {
    const link = links[current];
    if (!link || !indexScroller?.clientWidth) return;
    if (
      index.contains(doc.activeElement) &&
      doc.activeElement.closest("[data-edition-jump]") !== link
    )
      return;
    const container = indexScroller.getBoundingClientRect();
    const rect = link.getBoundingClientRect();
    const left = container.left + indexScroller.clientLeft;
    const top = container.top + indexScroller.clientTop;
    if (rect.left < left) indexScroller.scrollLeft += rect.left - left;
    else if (rect.right > left + indexScroller.clientWidth)
      indexScroller.scrollLeft += rect.right - left - indexScroller.clientWidth;
    if (rect.top < top) indexScroller.scrollTop += rect.top - top;
    else if (rect.bottom > top + indexScroller.clientHeight)
      indexScroller.scrollTop += rect.bottom - top - indexScroller.clientHeight;
  }

  function resized() {
    indexResized = true;
    queue();
  }

  function jump(event) {
    const link = event.target.closest("[data-edition-jump]");
    if (
      !link ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const target = stops[links.indexOf(link)];
    if (!target) return;
    event.preventDefault();
    preferredTarget = stops.indexOf(target);
    clampedTarget = false;
    // Keep workspace routing in its existing hash. Public anchors remain shareable.
    if (link.getAttribute("href").startsWith("#"))
      win.history.pushState(null, "", link.getAttribute("href"));
    const card = target.querySelector(".journal-public-card");
    card?.focus({ preventScroll: true });
    target.scrollIntoView({
      block: "start",
      behavior: quiet ? "instant" : "smooth",
    });
    queue();
  }

  function preferenceChanged(event) {
    if (event.key && event.key !== "reentry:reading-motion") return;
    quiet = reduced();
    queue();
  }

  win.addEventListener("scroll", queue, { passive: true });
  win.addEventListener("resize", resized);
  win.addEventListener("pageshow", preferenceChanged);
  win.addEventListener("hashchange", navigation);
  win.addEventListener("popstate", navigation);
  win.addEventListener("storage", preferenceChanged);
  win.addEventListener("reentry:reading-motion", preferenceChanged);
  media.addEventListener("change", preferenceChanged);
  list.addEventListener("focusin", queue);
  list.addEventListener("focusout", queue);
  index?.addEventListener("click", jump);
  const observer = win.ResizeObserver ? new win.ResizeObserver(resized) : null;
  observer?.observe(list);
  if (indexScroller) observer?.observe(indexScroller);
  doc.fonts?.ready.then(resized);
  update();

  function destroy() {
    destroyed = true;
    win.cancelAnimationFrame(frame);
    observer?.disconnect();
    win.removeEventListener("scroll", queue);
    win.removeEventListener("resize", resized);
    win.removeEventListener("pageshow", preferenceChanged);
    win.removeEventListener("hashchange", navigation);
    win.removeEventListener("popstate", navigation);
    win.removeEventListener("storage", preferenceChanged);
    win.removeEventListener("reentry:reading-motion", preferenceChanged);
    media.removeEventListener("change", preferenceChanged);
    list.removeEventListener("focusin", queue);
    list.removeEventListener("focusout", queue);
    index?.removeEventListener("click", jump);
    stories.forEach((story) => {
      story?.style.removeProperty("--edition-opacity");
      story?.style.removeProperty("--edition-offset");
    });
    stops.forEach((stop) => {
      stop.removeAttribute("data-current");
      stop.removeAttribute("data-past");
    });
    links.forEach((link) => link.removeAttribute("aria-current"));
    if (timelines.get(root) === destroy) timelines.delete(root);
  }
  timelines.set(root, destroy);
  return destroy;
}
