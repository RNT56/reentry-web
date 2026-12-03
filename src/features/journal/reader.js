import { journalText } from "./language.js";
const language = document.documentElement.lang;
const t = (value) => journalText(language, value);
import "./cover.js";
import { mountChartFullscreen } from "../../shared/chart-fullscreen.js";
import { icon } from "../../shared/icons.js";
import { installArticleMedia } from "../../shared/article-media-runtime.js";
installArticleMedia();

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

const progress = document.querySelector(".journal-progress");
const prose = document.querySelector(".journal-prose");
const tools = document.querySelector(".journal-reading-tools");
if (tools && typeof ResizeObserver !== "undefined") {
  const observer = new ResizeObserver(() => {
    document.body.style.setProperty(
      "--journal-tools-height",
      `${tools.getBoundingClientRect().height}px`,
    );
    queueReading();
  });
  observer.observe(tools);
}
const storyHead = document.querySelector(".journal-story-head");
const sectionLinks = [...document.querySelectorAll(".journal-reading-rail a")];
const sections = sectionLinks
  .map((link) => ({
    link,
    target: document.getElementById(link.hash.slice(1)),
  }))
  .filter(({ target }) => target);
let queued = false;
let activeSection;
function updateReading() {
  queued = false;
  if (!prose || !progress) return;
  const toolbarHeight = tools?.getBoundingClientRect().height || 0;
  const rect = prose.getBoundingClientRect();
  const range = Math.max(1, rect.height - innerHeight * 0.45);
  progress.style.transform = `scaleX(${Math.max(0, Math.min(1, (innerHeight * 0.2 - rect.top) / range))})`;
  tools?.classList.toggle(
    "is-reading",
    !!storyHead && storyHead.getBoundingClientRect().bottom <= toolbarHeight,
  );
  const readingLine = toolbarHeight + Math.min(100, innerHeight * 0.15);
  let current;
  for (const section of sections) {
    if (section.target.getBoundingClientRect().top <= readingLine)
      current = section;
  }
  if (current !== activeSection) {
    activeSection = current;
    sections.forEach(({ link }) => {
      if (link === current?.link) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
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
    back.href = from.pathname + from.search;
    back.lastChild.textContent = " " + t("Results");
    back.setAttribute("aria-label", t("Back to Journal results"));
  }
}
