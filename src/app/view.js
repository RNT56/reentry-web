import { loadingSurface } from "../shared/motion.js";
import { legalLinks } from "../shared/legal-links.js";
import { heatLink } from "../shared/heat.js";
import { positionReadings } from "../domain/heatmaps.js";
import {
  navigation,
  parseRoute,
  routeParams,
  workspaceLabel,
  workspaceURL,
} from "./router.js";
import { esc } from "../shared/format.js";
import { globeLoadingSkeleton } from "../shared/globe-skeleton.js";
import { icon, logo } from "../shared/ui.js";
import { portfolioView } from "../features/portfolio/view.js";
import { themePicker } from "../shared/theme.js";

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
function opening(page) {
  if (page === "explore") return loadingSurface("research");
  if (page === "owner" || page === "settings") return loadingSurface(page);
  return `<div class="workspace-opening" role="status" aria-label="Opening ${workspaceLabel(page)}"><span class="skeleton-line"></span></div>`;
}
export function positionHeatLink(model) {
  const sales = model.page === "activity";
  const values = positionReadings(model.state, model.quotes, sales, 24).map(
    (r) => r.change,
  );
  return heatLink(
    sales ? "buybacks" : "portfolio",
    sales
      ? "Buyback heatmap · target gap"
      : "Portfolio heatmap · unrealized gain",
    values,
    sales ? 10 : 25,
  );
}
function content(model, services) {
  const { page, currentUser } = model;
  if (page === "portfolio" || page === "activity") {
    const count = model.state.sales.filter(
      (s) => s.status === "waiting",
    ).length;
    const tabs = `<nav class="section-nav" data-workspace-tabs="portfolio" aria-label="Portfolio views">
      <a href="#/portfolio" ${page === "portfolio" ? 'aria-current="page"' : ""}>Holdings <span>${model.state.holdings.length}</span></a>
      <a href="#/activity" ${page === "activity" ? 'aria-current="page"' : ""}>Buybacks${count ? ` <span title="Open buybacks">${count}</span>` : ""}</a>
    </nav>`;
    const map = `<div data-position-map>${positionHeatLink(model)}</div>`;
    if (page === "portfolio")
      return portfolioView(model, { ...services, tabs, map });
    return `<header class="workspace-heading portfolio-heading"><h1>Buybacks</h1>${tabs}</header>
      ${services.activity(routeParams(location.hash).get("sale"))}${count ? map : ""}`;
  }
  if (page === "explore")
    return `<section class="intelligence-page" id="intelligence">${opening(page)}</section>`;
  if (page === "markets") {
    const heatmaps = routeParams(location.hash).get("view") === "heatmap";
    return `<header class="workspace-heading markets-heading"><h1>Markets</h1>
      <nav class="section-nav" data-workspace-tabs="markets" aria-label="Market views">
        <a href="#/markets" ${heatmaps ? "" : 'aria-current="page"'}>Indicators</a>
        <a href="#/markets?view=heatmap" ${heatmaps ? 'aria-current="page"' : ""}>${icon("heatmap")} Heatmaps</a>
      </nav></header>
      ${heatmaps ? `<section class="hm" id="heatmaps">${opening(page)}</section>` : `<section id="macro-workspace" class="macro-workspace">${loadingSurface("macro")}</section>`}`;
  }
  if (page === "globe")
    return `<section id="globe-workspace" class="globe-workspace">${globeLoadingSkeleton("Loading 3D observatory…", 24)}</section>`;
  if (page === "politics")
    return `<section id="capitol-workspace" class="capitol-workspace">${opening(page)}</section>`;
  if (page === "journal")
    return `<section id="journal-workspace">${opening(page)}</section>`;
  if (page === "studio" || page === "owner") {
    const title = page === "studio" ? "Studio" : "Owner";
    return `<header class="workspace-heading"><h1>${title}</h1>${page === "studio" && currentUser.author ? `<button type="button" class="link" data-studio-library aria-controls="article-index" aria-expanded="false" disabled>Articles <span></span>${icon("chevron")}</button>` : ""}<a class="link" href="#/settings">Account</a></header>${currentUser.author ? `<section id="${page === "studio" ? "author-studio" : "owner-workspace"}">${opening(page)}</section>` : '<p class="sub">This workspace requires author access.</p>'}`;
  }
  const section = settingsSection(location.hash);
  const from = history.state?.settingsFrom;
  const origin =
    typeof from === "string" && from.startsWith("#/")
      ? workspaceLabel(parseRoute(from).page)
      : "";
  const returnLink = origin
    ? `<a class="link workspace-return" href="${esc(from)}">${icon("arrowLeft")} Back to ${origin}</a>`
    : "";
  return `<header class="workspace-heading"><h1>Account</h1>${returnLink}${currentUser.author ? '<nav class="workspace-tools" aria-label="Author workspaces"><a class="link" href="#/studio">Studio</a><a class="link" href="#/owner">Owner</a></nav>' : ""}</header><nav class="section-nav" data-workspace-tabs="settings" aria-label="Account settings">${accountSections.map(([id, label]) => `<a href="${workspaceURL("settings", { section: id })}" ${id === section ? 'aria-current="page"' : ""}>${label}</a>`).join("")}</nav>${section === "ai" ? `<section id="ai-settings">${opening(page)}</section>` : services.settings(section)}`;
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
    (id !== model.page && services.workspacePaths?.[id]) || workspaceURL(id);
  const links = navigation
    .map(({ id, label, icon: glyph }) => {
      const current = active === id;
      const location = id === model.page ? "page" : "location";
      return `<a href="${esc(destination(id))}" data-page="${id}"${current ? ` class="active" aria-current="${location}"` : ""}>
      ${current ? '<i class="nav-selection" aria-hidden="true"></i>' : ""}${icon(glyph)}<span>${label}</span>
    </a>`;
    })
    .join("");
  const account =
    model.page === "settings"
      ? ' aria-current="page"'
      : model.page === "owner"
        ? ' aria-current="location"'
        : "";
  const syncText = saveProblem
    ? saveProblem.status === 409
      ? "Conflict · tap to resolve"
      : "Not saved · retry"
    : pendingSave || saving
      ? "Saving…"
      : "";
  return `<div class="shell" data-view="${model.page}">
    <a class="workspace-skip" href="#workspace-content">Skip to workspace</a>
    <header class="app-header">
      <a class="brand" href="#/portfolio" aria-label="Reentry home">${logo()}<span>reentry</span></a>
      <nav class="nav" aria-label="Main navigation">${links}</nav>
      <div class="header-right">
        <button class="command-trigger" type="button" data-open-commands aria-description="Search workspaces and holdings" aria-keyshortcuts="Control+k Meta+k" aria-haspopup="dialog">${icon("research")}<span>Search</span><kbd aria-hidden="true">${/Mac|iPhone|iPad/.test(globalThis.navigator?.platform) ? "⌘ K" : "Ctrl K"}</kbd></button>
        ${themePicker()}
        <a class="account-username" href="#/settings" aria-label="Account settings" title="Account settings for ${esc(model.currentUser.username)}"${account}>${icon("sliders")}<span>Account</span></a>
      </div>
    </header>
    <span class="sync-state" aria-live="polite"><button class="link${saveProblem ? " sync-error" : ""}" id="sync-status"${saveProblem ? "" : " disabled"}>${syncText}</button></span>
    <main id="workspace-content" tabindex="-1" class="workspace-main">
      ${content(model, services)}
      <footer class="foot">
        ${legalLinks()}
        <a class="logo-credit" href="https://parqet.com/api" target="_blank" rel="noopener">Logos provided by Parqet</a>
      </footer>
    </main>
  </div>`;
}
