import { referenceLevels } from "../../domain/chart-levels.js";
import { mountAssetChart } from "./asset-chart.js";
import { loadChartHistory } from "./history-data.js";
import {
  fetchGlobeChartMarkers,
  renderGlobeChartMarkers,
} from "./globe-markers.js";
export { fetchPriceHistory } from "./history-data.js";
export function mountPriceChart(
  root,
  holding,
  initialLevels = {},
  { ownerId } = {},
) {
  let levels = initialLevels;
  let markersVisible = false;
  let markers = null;
  let alive = true;
  const chart = mountAssetChart(root, {
    ownerId,
    symbol: holding.symbol,
    surface: "price",
    label: holding.symbol + " · Price history",
    ranges: true,
    currencyControl: true,
    candles: true,
    reserveReferences: Number.isFinite(initialLevels.buyIn) || !!holding.lots,
    toolActions: holding.demo
      ? ""
      : '<button type="button" class="link price-globe-events-toggle" data-price-globe-events aria-pressed="false" title="Toggle Globe geopolitical events &amp; macro catalysts on this chart">Globe events</button>',
    extra: (g) =>
      markersVisible && markers ? renderGlobeChartMarkers(markers, g) : "",
    load: (state, current) =>
      holding.demo
        ? Promise.resolve({
            symbol: holding.symbol,
            points: [],
            source: "Demo",
            currency: state.currency,
          })
        : loadChartHistory(holding.symbol, state, current),
    history: !holding.demo,
    references: (data) =>
      referenceLevels({
        ...levels,
        currency: data.currency,
        symbol: data.symbol,
        displayFx: data.referenceFx,
      }).levels,
  });
  const toggleBtn = root.querySelector("[data-price-globe-events]");
  if (toggleBtn) {
    toggleBtn.addEventListener("click", async () => {
      markersVisible = !markersVisible;
      toggleBtn.setAttribute("aria-pressed", String(markersVisible));
      if (markersVisible && !markers) {
        try {
          markers = await fetchGlobeChartMarkers(holding.symbol);
        } catch {
          markers = { events: [], catalysts: [] };
        }
      }
      if (alive) chart.redraw();
    });
  }
  return {
    setLevels(next) {
      levels = next;
      chart.redraw();
    },
    setMarkers(next) {
      markers = next || null;
      if (markersVisible && alive) chart.redraw();
    },
    destroy() {
      alive = false;
      chart.destroy();
    },
    canLeave: chart.canLeave,
  };
}
