import { money, number, esc } from "../../shared/format.js";
import { icon, monogram } from "../../shared/ui.js";
import { qty } from "../../domain/portfolio.js";
import { reorderHandle } from "../../shared/reorder.js";
import { holdingValuation, dailyLabel, dailyTone } from "./valuation.js";

export function holdingCard(asset, model) {
  const selected = asset.id === model.selected;
  const reading = holdingValuation(asset, model.quotes);
  return `<div class="holding-shell">
    <button type="button" data-holding="${esc(asset.id)}" class="holding ${selected ? "selected" : ""}" aria-pressed="${selected}">
      <div class="row">${monogram(asset)}<div class="stock-info"><b>${esc(asset.name.replace(/\s+I$/, "").trim())}</b><span>${esc(asset.symbol)} · ${esc(asset.broker)}${asset.demo ? " · Demo" : ""}</span></div></div>
      <div class="holding-position"><span class="sr-only">Position value</span><strong data-holding-value>${reading.priced ? money(reading.value) : "Unpriced"}</strong><small data-holding-daily class="${dailyTone(reading)}">${dailyLabel(reading)}</small></div>
      <div class="sr-only"><span>Shares <b>${number(qty(asset))}</b></span> <span>Last price <b data-holding-price>${reading.priced ? money(reading.price) : "—"}</b></span></div>
      <span class="sr-only" data-holding-source>${esc(reading.retained ? "Last known quote · refresh unavailable" : reading.priced ? reading.source : "EUR quote unavailable")}</span>
    </button>
    <div class="holding-actions"><button type="button" data-manage-holding="${esc(asset.id)}" aria-label="Manage ${esc(asset.symbol)} in ${esc(asset.broker)}">${icon("sliders")}</button>${reorderHandle(`Reorder ${asset.symbol} · ${asset.broker}`).replace("data-reorder-handle", 'data-reorder-handle aria-description="Press Space to lift, use arrow keys to move, press Space to place or Escape to cancel."')}</div>
  </div>`;
}
