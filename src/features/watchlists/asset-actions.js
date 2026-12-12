import { esc } from "../../shared/format.js";
import { icon } from "../../shared/icons.js";
import { commodity } from "../../domain/commodities.js";

export function assetActions(asset) {
  if (!asset?.symbol || asset.demo) return "";
  const { symbol, name, assetType, isin, broker } = asset;
  const data = esc(
    JSON.stringify({
      symbol,
      name: (name || symbol).slice(0, 160),
      assetType,
      isin,
      broker,
    }),
  );
  return `<span class="asset-actions" data-listing="${data}">
    <button type="button" data-save-asset="watchlist" aria-label="Add ${esc(symbol)} to watchlist">${icon("bookmark")} Watchlist</button>
    <button type="button" data-save-asset="portfolio" aria-label="Add ${esc(symbol)} to portfolio">${icon("plus")} Portfolio</button>
  </span>`;
}

export function listingForAction(button, holdings) {
  const asset = JSON.parse(button.closest("[data-listing]").dataset.listing);
  const known =
    holdings.find(
      (h) =>
        !h.demo &&
        h.symbol === asset.symbol &&
        (!asset.broker || h.broker === asset.broker),
    ) || commodity(asset.symbol);
  if (known) {
    asset.name = known.name;
    asset.broker = known.broker || asset.broker;
    asset.taxRate = known.taxRate;
    asset.assetType = known.assetType || asset.assetType;
    asset.isin = known.isin || asset.isin;
  }
  return asset;
}
