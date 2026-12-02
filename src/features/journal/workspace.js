import { archiveView, bindArchive, assetReadingLinks } from "./archive-view.js";
import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { icon } from "../../shared/ui.js";
import { assetRoute, workspaceURL } from "../../app/router.js";
import { action } from "../intelligence/shared.js";

import { editionPath, bindEditionLogos } from "./edition-list.js";
export function mountJournal(root, { model, params, go, ready }) {
  const controller = new AbortController();
  const read = (url) =>
    request(url, "GET", undefined, { signal: controller.signal });
  const heading = `<header class="workspace-heading"><h1>Journal</h1><nav class="workspace-tools" aria-label="Journal tools"><a class="link" href="/journal">Public journal ${icon("arrow")}</a>${model.currentUser.author ? '<a class="secondary small-button" href="#/studio">Open Studio</a>' : ""}</nav></header>`;
  async function load() {
    root.setAttribute("aria-busy", "true");
    root.innerHTML =
      heading + '<p class="small" role="status">Loading editions…</p>';
    try {
      const slug = params.get("article"),
        revision = params.get("edition");
      if (!slug) {
        const data = await read(
          "/api/journal-reader/archive?" + params.toString(),
        );
        if (controller.signal.aborted) return;
        root.innerHTML =
          heading + archiveView(data, { signedIn: true, workspace: true });
        bindArchive(root, go);
        bindEditionLogos(root);
      } else {
        const a = await read(
          "/api/public/journal/" +
            encodeURIComponent(slug) +
            (revision ? "?v=" + encodeURIComponent(revision) : ""),
        );
        if (controller.signal.aborted) return;
        const key = params.get("branch");
        const branch = key
          ? a.scenario.branches.find((b) => b.eventKey === key)
          : a.scenario.branches[0];
        if (!branch)
          throw Error("This edition has no matching mapped condition.");
        const path = editionPath(a.slug, a.revision);
        root.innerHTML =
          heading +
          `<article class="edition-review"><a class="link" href="${path}#scenario-${a.scenario.branches.indexOf(branch) + 1}">${icon("arrowLeft")} ${esc(a.author)} · Edition ${a.revision}</a><h2>${esc(a.title)}</h2>${assetReadingLinks(a)}<blockquote>${esc(branch.passage)}</blockquote><span class="eyebrow">${esc(a.symbol)} · Mapped condition</span><h3>${esc(branch.title)}</h3><p>${esc(branch.condition)}</p><p class="small">${esc(branch.currency)} ${esc(branch.low)}–${esc(branch.high)} · ${esc(branch.horizonDays)} days</p><button class="primary" data-private-copy>Open in my scenarios ${icon("arrowRight")}</button><p class="small">Creates a private copy of this edition’s map on your first visit here.</p></article>`;
        root.querySelector("[data-private-copy]").onclick = (event) =>
          action(event.currentTarget, async () => {
            const { id } = await request(
              "/api/public/journal/" + encodeURIComponent(a.slug) + "/fork",
              "POST",
              { revision: a.revision, resume: true },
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
      ready();
    } catch (error) {
      if (controller.signal.aborted) return;
      root.innerHTML =
        heading +
        `<p role="alert">${esc(error.message)}</p><button class="secondary" data-retry>Retry</button> <a class="link" href="${workspaceURL("journal")}">All editions</a>`;
      root.querySelector("[data-retry]").onclick = load;
    } finally {
      if (!controller.signal.aborted) root.removeAttribute("aria-busy");
    }
  }
  load();
  return { destroy: () => controller.abort() };
}
