import { esc } from "../../shared/format.js";
import { bindLogos } from "../../shared/ui.js";
import { installTooltips } from "../../shared/tooltips.js";
import { journalText } from "./language.js";
import "./appearance.js";
import { mountChartFullscreen } from "../../shared/chart-fullscreen.js";
import { icon } from "../../shared/icons.js";
import { installArticleMedia } from "../../shared/article-media-runtime.js";
const language = document.documentElement.lang;
const t = (value) => journalText(language, value);
bindLogos();
installTooltips();
installArticleMedia();

const liveGlobeHost = document.querySelector("[data-journal-live-globe]");
if (liveGlobeHost && !document.body.classList.contains("journal-preview")) {
  const slug = liveGlobeHost.getAttribute("data-journal-live-globe");
  if (slug) {
    fetch(`/api/public/journal/${encodeURIComponent(slug)}/live-context`)
      .then((r) => (r.ok ? r.json() : null))
      .then((ctx) => {
        if (!ctx) return;
        const items = [];
        for (const n of (ctx.nodes || []).slice(0, 3)) {
          items.push(
            `<a class="journal-live-chip status-${esc(n.status || "open")}" href="/#/globe?node=${encodeURIComponent(n.id)}"><b>${esc(n.name)}</b><span>${esc(n.status || "open")}</span></a>`,
          );
        }
        for (const c of (ctx.conflicts || []).slice(0, 2)) {
          items.push(
            `<a class="journal-live-chip status-elevated" href="/#/globe?node=${encodeURIComponent(`conflict:${c.id}`)}"><b>${esc(c.name)}</b><span>${esc(c.status || "active")}${c.intensity != null ? ` · ${esc(c.intensity)}` : ""}</span></a>`,
          );
        }
        if (!items.length) return;
        const globeHref = ctx.symbol
          ? `/#/globe?symbol=${encodeURIComponent(ctx.symbol)}`
          : "/#/globe";
        liveGlobeHost.innerHTML = `<div class="journal-live-head"><span>${language === "de" ? "Aktuelle Lage (Globe)" : "Live conditions (Globe)"}</span><a href="${globeHref}">${language === "de" ? "Auf Globe öffnen" : "Inspect on Globe"} ${icon("globe")}</a></div><div class="journal-live-chips">${items.join("")}</div>`;
        liveGlobeHost.hidden = false;
      })
      .catch(() => {});
  }
}

// srcdoc inherits the workspace URL, so preview passage links need local scrolling.
document.addEventListener("click", (event) => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || !document.body.classList.contains("journal-preview")) return;
  const target = document.getElementById(link.getAttribute("href").slice(1));
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView({ block: "start", behavior: "instant" });
  queueReading();
});

// Keep the public sentence and its mapped condition connected in both directions.
for (const link of document.querySelectorAll(".journal-passage-link")) {
  const passage = document.getElementById(link.hash.slice(1));
  const branch = link.closest(".journal-scenario");
  if (!passage || !branch) continue;
  let group = passage.nextElementSibling;
  if (!group?.classList.contains("passage-conditions")) {
    group = document.createElement("nav");
    group.className = "passage-conditions";
    group.setAttribute("aria-label", t("Conditions mapped to this passage"));
    passage.after(group);
  }
  if (group.querySelector(`a[href="#${branch.id}"]`)) continue;
  const anchor = document.createElement("a");
  anchor.href = "#" + branch.id;
  anchor.textContent = branch.querySelector("h3").textContent;
  const label = document.createElement("span");
  label.textContent = t("Mapped condition");
  anchor.prepend(label);
  group.append(anchor);
}

for (const map of document.querySelectorAll(".journal-map")) {
  map.style.setProperty(
    "--scenario-fs-branches",
    String(Math.max(1, map.querySelectorAll(".journal-scenario").length)),
  );
  const fullscreen = mountChartFullscreen(map, {
    label: () =>
      `${document.querySelector(".journal-story-head h1")?.textContent || "Journal"} · ${t("scenarios")}`,
    buttonHost: map.querySelector(".journal-section-heading"),
    native: true,
  });
  map.addEventListener(
    "click",
    (event) => {
      if (event.target.closest("a[href]")) fullscreen.close();
    },
    true,
  );
}

const readingOptions = document.querySelector("[data-reading-options]");
if (readingOptions) {
  const narrow = matchMedia("(max-width: 680px)");
  const summary = readingOptions.querySelector("summary");
  const syncOptions = () => {
    readingOptions.open = !narrow.matches;
  };
  syncOptions();
  readingOptions.closest("[data-reading-actions]").hidden = false;
  narrow.addEventListener("change", syncOptions);
  readingOptions.addEventListener("click", (event) => {
    if (narrow.matches && event.target.closest("button")) {
      readingOptions.open = false;
      summary.focus({ preventScroll: true });
    }
  });
  document.addEventListener("click", (event) => {
    if (narrow.matches && !readingOptions.contains(event.target))
      readingOptions.open = false;
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && narrow.matches && readingOptions.open) {
      readingOptions.open = false;
      summary.focus();
    }
  });
  readingOptions.addEventListener("focusout", (event) => {
    if (
      narrow.matches &&
      event.relatedTarget &&
      !readingOptions.contains(event.relatedTarget)
    )
      readingOptions.open = false;
  });
}

const progress = document.querySelector(".journal-progress");
if (progress) {
  progress.removeAttribute("aria-hidden");
  progress.setAttribute("role", "progressbar");
  progress.setAttribute("aria-label", t("Reading progress"));
  progress.setAttribute("aria-valuemin", "0");
  progress.setAttribute("aria-valuemax", "100");
}
const prose = document.querySelector(".journal-prose");
const tools = document.querySelector(".journal-reading-tools");
const readingEnd =
  document.querySelector(".journal-source-list") ||
  document.querySelector(".journal-map") ||
  prose;
const rail = document.querySelector(".journal-reading-rail");
const readouts = [];
function readingReadout(host) {
  const readout = document.createElement("span");
  readout.className = "journal-reading-percent";
  readout.setAttribute("aria-hidden", "true");
  host.append(readout);
  readouts.push(readout);
}
if (rail?.childElementCount) {
  const heading = document.createElement("div");
  heading.className = "journal-reading-rail-heading";
  const label = document.createElement("span");
  label.textContent = t("On this page");
  heading.append(label);
  readingReadout(heading);
  rail.prepend(heading);
}
const mobileSummary = document.querySelector(
  ".journal-mobile-contents summary",
);
if (mobileSummary) readingReadout(mobileSummary);
if (tools && typeof ResizeObserver !== "undefined") {
  const observer = new ResizeObserver(() => {
    document.body.style.setProperty(
      "--journal-tools-height",
      `${tools.getBoundingClientRect().height}px`,
    );
    queueReading();
    updatePassageBounds();
  });
  observer.observe(tools);
}
const storyHead = document.querySelector(".journal-story-head");
const sectionLinks = [...document.querySelectorAll(".journal-reading-rail a")];
const sections = sectionLinks
  .map((link) => ({
    link,
    target: document.getElementById(link.hash.slice(1)),
    mobileLink: document.querySelector(
      `.journal-mobile-contents a[href="${link.getAttribute("href")}"]`,
    ),
  }))
  .filter(({ target }) => target);
let queued = false;
let activeSection;
function updateReading() {
  queued = false;
  if (!prose || !progress) return;
  const toolbarHeight = tools?.getBoundingClientRect().height || 0;
  const readingLine = toolbarHeight + Math.min(100, innerHeight * 0.15);
  const rect = prose.getBoundingClientRect();
  const end = readingEnd.getBoundingClientRect().bottom;
  const range = Math.max(1, end - rect.top - (innerHeight - readingLine));
  const completion = Math.max(0, Math.min(1, (readingLine - rect.top) / range));
  progress.style.transform = `scaleX(${completion})`;
  const completedPercent = String(Math.round(completion * 100));
  if (progress.getAttribute("aria-valuenow") !== completedPercent)
    progress.setAttribute("aria-valuenow", completedPercent);
  const percentage = `${completedPercent}%`;
  readouts.forEach((readout) => {
    if (readout.textContent !== percentage) readout.textContent = percentage;
  });
  tools?.classList.toggle(
    "is-reading",
    !!storyHead && storyHead.getBoundingClientRect().bottom <= toolbarHeight,
  );
  let current;
  const positions = sections.map((section) => ({
    ...section,
    top: section.target.getBoundingClientRect().top,
  }));
  for (const [index, section] of positions.entries()) {
    if (section.top <= readingLine) current = sections[index];
    const nextTop = positions[index + 1]?.top ?? end;
    const sectionProgress = Math.max(
      0,
      Math.min(
        1,
        (readingLine - section.top) / Math.max(1, nextTop - section.top),
      ),
    );
    section.link.style.setProperty("--section-progress", sectionProgress);
    section.link.classList.toggle("is-passed", sectionProgress === 1);
  }
  if (current !== activeSection) {
    activeSection = current;
    sections.forEach(({ link, mobileLink }) => {
      for (const anchor of [link, mobileLink].filter(Boolean)) {
        if (link === current?.link)
          anchor.setAttribute("aria-current", "location");
        else anchor.removeAttribute("aria-current");
      }
    });
    if (current && rail && rail.scrollHeight > rail.clientHeight) {
      const linkRect = current.link.getBoundingClientRect();
      const railRect = rail.getBoundingClientRect();
      if (linkRect.top < railRect.top || linkRect.bottom > railRect.bottom)
        rail.scrollTop +=
          linkRect.top - railRect.top - rail.clientHeight * 0.35;
    }
  }
}
function queueReading() {
  if (!queued) {
    queued = true;
    requestAnimationFrame(updateReading);
  }
}
addEventListener("scroll", queueReading, { passive: true });
addEventListener("resize", queueReading);
addEventListener("pageshow", queueReading);
document.fonts?.ready.then(queueReading);
updateReading();

// Every block intersecting the reading area stays bright, including tall figures.
// Only opacity changes, so motion cannot change the measured passage geometry.
let passageObserver;
let passageInset;
function updatePassageBounds() {
  if (!prose || typeof IntersectionObserver === "undefined") return;
  const topEdge = Math.ceil((tools?.getBoundingClientRect().height || 0) + 24);
  if (passageInset === topEdge) return;
  passageInset = topEdge;
  passageObserver?.disconnect();
  passageObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const above = entry.boundingClientRect.bottom <= topEdge;
        entry.target.dataset.readerPosition = entry.isIntersecting
          ? "visible"
          : above
            ? "past"
            : "ahead";
      }
    },
    { rootMargin: `-${topEdge}px 0px -40px 0px`, threshold: 0 },
  );
  for (const block of prose.children) passageObserver.observe(block);
}
updatePassageBounds();
if (prose) {
  const resizeObserver =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(queueReading)
      : null;
  resizeObserver?.observe(document.querySelector(".journal-story") || prose);
}
document
  .querySelector("[data-reading-focus]")
  ?.addEventListener("click", (event) => {
    const readingLine = (tools?.getBoundingClientRect().height || 0) + 30;
    const anchor = [...document.querySelectorAll(".journal-prose > *")].find(
      (element) => {
        const rect = element.getBoundingClientRect();
        return rect.top <= readingLine && rect.bottom > readingLine;
      },
    );
    const previousTop = anchor?.getBoundingClientRect().top;
    const focused = document.body.classList.toggle("journal-focused");
    const button = event.currentTarget;
    button.setAttribute("aria-pressed", String(focused));
    button.setAttribute(
      "aria-label",
      focused ? t("Exit focused reading") : t("Enable focused reading"),
    );
    button.textContent = focused ? t("Exit focus") : t("Focus");
    if (anchor)
      scrollBy({
        top: anchor.getBoundingClientRect().top - previousTop,
        behavior: "instant",
      });
    queueReading();
  });
document
  .querySelector("[data-reading-share]")
  ?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    try {
      if (navigator.share)
        await navigator.share({ title: document.title, url: location.href });
      else {
        await navigator.clipboard.writeText(location.href);
        document.querySelector("#journal-announcement").textContent =
          t("Link copied");
        button.innerHTML = `${t("Copied")} ${icon("check")}`;
        setTimeout(() => {
          button.innerHTML = `${t("Share")} ${icon("arrow")}`;
        }, 2200);
      }
    } catch (error) {
      if (error.name !== "AbortError")
        document.querySelector("#journal-announcement").textContent = t(
          "Sharing unavailable",
        );
    }
  });

const contents = document.querySelector(".journal-mobile-contents");
contents?.addEventListener("click", (e) => {
  const link = e.target.closest("a[href^='#']");
  if (!link) return;
  contents.open = false;
  const heading = document.getElementById(link.hash.slice(1));
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
});
const back = document.querySelector("[data-back-to-journal]");
if (
  back &&
  !new URLSearchParams(location.search).has("from") &&
  document.referrer
) {
  const from = new URL(document.referrer);
  if (
    from.origin === location.origin &&
    from.pathname === "/journal" &&
    from.search
  ) {
    if (language === "de") from.searchParams.set("lang", "de");
    else from.searchParams.delete("lang");
    const destination = from.pathname + from.search + back.hash;
    for (const link of document.querySelectorAll(
      "[data-back-to-journal], .journal-return",
    ))
      link.href = destination;
    back.lastChild.textContent = " " + t("Results");
    back.setAttribute("aria-label", t("Back to Journal results"));
  }
}
