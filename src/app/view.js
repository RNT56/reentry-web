import { navigation, parseRoute, routeParams, workspaceURL } from "./router.js";
import { esc } from "../shared/format.js";
import { icon, logo } from "../shared/ui.js";
import { portfolioView } from "../features/portfolio/view.js";

export const accountSections = [
  ["security", "Security"],
  ["defaults", "Calculations"],
  ["backups", "Backups"],
  ["ai", "AI & spending"],
];
export function settingsSection(hash) {
  const section = routeParams(hash).get("section");
  return accountSections.some(([id]) => id === section) ? section : "security";
}
function content(model, services) {
  const { page, currentUser } = model;
  if (page === "portfolio" || page === "activity") {
    const count = model.state.sales.filter(
      (s) => s.status === "waiting",
    ).length;
    return `<header class="workspace-heading portfolio-heading"><h1>${page === "activity" ? "Buybacks" : "Portfolio"}</h1><nav class="section-nav" aria-label="Portfolio views"><a href="#/portfolio" ${page === "portfolio" ? 'aria-current="page"' : ""}>Holdings</a><a href="#/activity" ${page === "activity" ? 'aria-current="page"' : ""}>Buybacks${count ? ` <span title="Open buybacks">${count} open</span>` : ""}</a></nav>${page === "portfolio" && model.state.holdings.length ? `<button class="secondary small-button" id="add">${icon("plus")} Add holding</button>` : ""}</header>
      ${page === "portfolio" ? portfolioView(model, services) : services.activity(routeParams(location.hash).get("sale"))}`;
  }
  if (page === "explore")
    return '<section class="intelligence-page" id="intelligence"></section>';
  if (page === "markets")
    return '<section id="macro-workspace" class="macro-workspace"></section>';
  if (page === "politics")
    return '<section id="capitol-workspace" class="capitol-workspace"></section>';
  if (page === "journal") return '<section id="journal-workspace"></section>';
  if (page === "studio" || page === "owner") {
    const title = page === "studio" ? "Studio" : "Owner";
    return `<header class="workspace-heading"><h1>${title}</h1><a class="link" href="#/settings">Account</a></header>${currentUser.author ? `<section id="${page === "studio" ? "author-studio" : "owner-workspace"}"></section>` : '<p class="sub">This workspace requires author access.</p>'}`;
  }
  const section = settingsSection(location.hash);
  const from = history.state?.settingsFrom;
  const origin =
    typeof from === "string" && from.startsWith("#/")
      ? { explore: "Research", studio: "Studio", owner: "Owner" }[
          parseRoute(from).page
        ]
      : "";
  const returnLink = origin
    ? `<a class="link workspace-return" href="${esc(from)}">${icon("arrowLeft")} Back to ${origin}</a>`
    : "";
  return `<header class="workspace-heading"><h1>Account</h1>${returnLink}${currentUser.author ? '<nav class="workspace-tools" aria-label="Author workspaces"><a class="link" href="#/studio">Studio</a><a class="link" href="#/owner">Owner</a></nav>' : ""}</header><nav class="section-nav" aria-label="Account settings">${accountSections.map(([id, label]) => `<a href="${workspaceURL("settings", { section: id })}" ${id === section ? 'aria-current="page"' : ""}>${label}</a>`).join("")}</nav>${section === "ai" ? '<section id="ai-settings" class="ai-settings"></section>' : services.settings(section)}`;
}
export function workspaceView(model, services) {
  const { saveProblem, pendingSave, saving } = services.sync;
  const active =
    model.page === "activity"
      ? "portfolio"
      : model.page === "studio"
        ? "journal"
        : model.page;
  const destination = (id) =>
    (id !== model.page && id !== "journal" && services.workspacePaths?.[id]) ||
    workspaceURL(id);
  const account = ["settings", "owner"].includes(model.page);
  return `<div class="shell" data-view="${model.page}"><a class="workspace-skip" href="#workspace-content">Skip to workspace</a><header class="app-header"><a class="brand" href="#/portfolio" aria-label="Reentry home">${logo()}<span>reentry</span></a><nav class="nav" aria-label="Main navigation">${navigation.map(({ id, label, icon: glyph }) => `<a href="${esc(destination(id))}" data-page="${id}" class="${active === id ? "active" : ""}" ${active === id ? 'aria-current="page"' : ""}>${active === id ? '<i class="nav-selection" aria-hidden="true"></i>' : ""}${icon(glyph)}<span>${label}</span></a>`).join("")}</nav><div class="header-right"><a class="account-username" href="#/settings" aria-label="Account settings" ${account ? 'aria-current="page"' : ""}>${icon("sliders")}<span>${esc(model.currentUser.username)}</span></a></div></header><main id="workspace-content" tabindex="-1" class="workspace-main">${content(model, services)}<footer class="foot"><span><button class="link" id="sync-status">${saveProblem ? "Not saved · retry" : pendingSave || saving ? "Saving…" : ""}</button></span><a class="logo-credit" href="https://parqet.com/api" target="_blank" rel="noopener">Logos provided by Parqet</a></footer></main></div>`;
}
