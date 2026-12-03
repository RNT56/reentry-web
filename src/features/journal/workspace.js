import {
  journalLanguage,
  journalText,
  languageSwitch,
  preferredJournalLanguage,
  rememberJournalLanguage,
} from "./language.js";
import { archiveURL, archiveView, assetReadingLinks } from "./archive-view.js";
import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { icon } from "../../shared/ui.js";
import { assetRoute, routeParams, workspaceURL } from "../../app/router.js";
import { action } from "../intelligence/shared.js";

import { editionPath, bindEditionLogos } from "./edition-list.js";
import { installArchiveSearch } from "./live-search.js";
export function mountJournal(root, { model, params, go, writeContext, ready }) {
  const controller = new AbortController();
  let destroySearch = () => {};
  const language = journalLanguage(
    params.get("lang") || preferredJournalLanguage(),
  );
  rememberJournalLanguage(language);
  root.lang = language;
  const t = (value) => journalText(language, value);
  const read = (url) =>
    request(url, "GET", undefined, { signal: controller.signal });
  const workspaceTools = `<nav class="workspace-tools" aria-label="${t("Journal tools")}"><a class="link" href="/journal${language === "de" ? "?lang=de" : ""}">${t("Public journal")} ${icon("arrow")}</a>${model.currentUser.author ? `<a class="secondary small-button" href="#/studio">${t("Open Studio")}</a>` : ""}</nav>`;
  const heading = `<header class="workspace-heading"><h1>Journal</h1>${workspaceTools}</header>`;
  const archiveLanguage = (filters) =>
    languageSwitch(language, (lang) => archiveURL({ ...filters, lang }, true));
  async function load() {
    destroySearch();
    root.setAttribute("aria-busy", "true");
    root.innerHTML =
      heading + `<p class="small" role="status">${t("Loading editions…")}</p>`;
    try {
      const slug = params.get("article"),
        revision = params.get("edition");
      if (!slug) {
        const data = await read(
          "/api/journal-reader/archive?" +
            new URLSearchParams({
              ...Object.fromEntries(params),
              lang: language,
            }),
        );
        if (controller.signal.aborted) return;
        root.innerHTML =
          `<div class="journal-workspace-tools">${archiveLanguage(data.filters)}${workspaceTools}</div>` +
          archiveView(data, { signedIn: true, workspace: true });
        destroySearch = installArchiveSearch(root, {
          async load(filters, signal) {
            const result = await request(
              "/api/journal-reader/archive?" +
                new URLSearchParams({ ...filters, lang: language }),
              "GET",
              undefined,
              { signal },
            );
            const template = root.ownerDocument.createElement("template");
            template.innerHTML = archiveView(result, {
              signedIn: true,
              workspace: true,
            });
            return {
              library: template.content.querySelector(".journal-library"),
              sync() {
                root.querySelector(
                  ".journal-workspace-tools .journal-language",
                ).outerHTML = archiveLanguage(result.filters);
              },
            };
          },
          commit(filters) {
            writeContext(
              "journal",
              Object.fromEntries(routeParams(archiveURL(filters, true))),
              { replace: true },
            );
          },
          navigate: go,
        });
      } else {
        const a = await read(
          "/api/public/journal/" +
            encodeURIComponent(slug) +
            "?" +
            new URLSearchParams({
              ...(revision ? { v: revision } : {}),
              lang: language,
            }),
        );
        if (controller.signal.aborted) return;
        const path = editionPath(a.slug, a.revision, undefined, language);
        const reviewHeading =
          heading +
          languageSwitch(
            language,
            (lang) =>
              workspaceURL("journal", { ...Object.fromEntries(params), lang }),
            a.availableLanguages,
          );
        if (!a.symbol || !a.scenario.branches.length) {
          root.innerHTML =
            reviewHeading +
            `<article class="edition-review"><h2>${esc(a.title)}</h2><a class="link" href="${esc(path)}">${t("Read article")} ${icon("arrowRight")}</a></article>`;
        } else {
          const key = params.get("branch");
          const branch = key
            ? a.scenario.branches.find((b) => b.eventKey === key)
            : a.scenario.branches[0];
          if (!branch)
            throw Error(t("This edition has no matching mapped condition."));
          root.innerHTML =
            reviewHeading +
            `<article class="edition-review"><a class="link" href="${path}#scenario-${a.scenario.branches.indexOf(branch) + 1}">${icon("arrowLeft")} ${esc(a.author)} · ${t("Edition")} ${a.revision}</a><h2>${esc(a.title)}</h2>${assetReadingLinks(a)}<blockquote>${esc(branch.passage)}</blockquote><span class="eyebrow">${esc(a.symbol)} · ${t("Mapped condition")}</span><h3>${esc(branch.title)}</h3><p>${esc(branch.condition)}</p><p class="small">${esc(branch.currency)} ${esc(branch.low)}–${esc(branch.high)} · ${esc(branch.horizonDays)} ${t("days")}</p><button class="primary" data-private-copy>${t("Open in my scenarios")} ${icon("arrowRight")}</button><p class="small">${t("Creates a private copy of this edition’s map on your first visit here.")}</p></article>`;
          bindEditionLogos(root);
          root.querySelector("[data-private-copy]").onclick = (event) =>
            action(event.currentTarget, async () => {
              const { id } = await request(
                "/api/public/journal/" + encodeURIComponent(a.slug) + "/fork",
                "POST",
                { revision: a.revision, resume: true, lang: a.language },
                { ownerId: model.currentUser.id },
              );
              if (!controller.signal.aborted)
                go(
                  assetRoute("explore", a.symbol, {
                    tab: "scenarios",
                    scenario: id,
                    branch: branch.eventKey,
                  }),
                );
            });
        }
      }
      ready();
      if (!slug && params.has("entry")) {
        const entry = root.ownerDocument.getElementById(
          "edition-" + params.get("entry"),
        );
        requestAnimationFrame(() => {
          if (controller.signal.aborted || !entry?.isConnected) return;
          entry
            .querySelector(".journal-public-card")
            ?.focus({ preventScroll: true });
          entry.scrollIntoView({ block: "start", behavior: "instant" });
        });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      root.innerHTML =
        heading +
        `<p role="alert">${esc(t(error.message))}</p><button class="secondary" data-retry>${t("Retry")}</button> <a class="link" href="${workspaceURL("journal", { lang: language === "de" ? language : undefined })}">${t("All editions")}</a>`;
      root.querySelector("[data-retry]").onclick = load;
      ready();
    } finally {
      if (!controller.signal.aborted) root.removeAttribute("aria-busy");
    }
  }
  load();
  return {
    destroy: () => {
      destroySearch();
      controller.abort();
      root.removeAttribute("lang");
    },
  };
}
