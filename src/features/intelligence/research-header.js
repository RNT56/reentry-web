import { esc } from "../../shared/format.js";
import { icon, monogram } from "../../shared/ui.js";
import { assetActions } from "../watchlists/asset-actions.js";

function switcher(asset, expanded) {
  const name = asset.name || asset.symbol;
  const detail = [name !== asset.symbol && asset.symbol, asset.exchange]
    .filter(Boolean)
    .join(" · ");
  const label = esc([name, detail].filter(Boolean).join(" · "));
  return `<button type="button" class="research-switcher" aria-expanded="${expanded}" aria-controls="research-picker"
      aria-description="Change asset" title="Change asset, ${label}">
    ${monogram(asset)}
    <span class="research-selected-name"><b>${esc(name)}</b>${detail ? `<small>${esc(detail)}</small>` : ""}</span>
    ${icon("chevron")}
  </button>`;
}

export function researchHeading(asset, expanded = false) {
  return `<header class="workspace-heading research-heading">
    <h1>Research</h1>
    ${asset ? switcher(asset, expanded) + assetActions(asset) : ""}
  </header>`;
}

export function researchTabs(selected, heatmap) {
  const views = [
    ["chart", "Chart"],
    ["scenarios", "Scenarios"],
    ["strategies", "Strategies"],
  ];
  return `<nav class="intelligence-tabs section-nav" aria-label="Research views">
    ${views.map(([id, label]) => `<button data-tab="${id}" aria-current="${selected === id ? "page" : "false"}">${label}</button>`).join("")}
    <a data-watchlist-map aria-label="Watchlist heatmap" title="Watchlist heatmap" href="${esc(heatmap)}">${icon("heatmap")}<span>Heatmap</span></a>
    <button data-tab="research" aria-current="${selected === "research" ? "page" : "false"}">Evidence</button>
  </nav>`;
}
