import { sectors } from "../heatmaps/catalog.js";

// Keep the same address for every sector when the heatmap is sorted,
// searched or replayed. A filtered or missing observation leaves an empty site.
export function skylineSnapshot(rows, index, selected, alt, last = {}) {
  const values = sectors.map(
    ({ symbol }) => rows.find((r) => r.id === symbol)?.values[index],
  );
  const changed =
    !last.values || values.some((v, i) => !Object.is(last.values[i], v));
  const high = Math.max(4, ...values.filter(Number.isFinite).map(Math.abs));
  const unit = 5.22 / high;
  return {
    values,
    high,
    unit,
    changed,
    alt,
    selected: sectors.findIndex((s) => s.symbol === selected),
    prior: changed ? (last.values ?? values) : last.prior,
    priorUnit: changed ? (last.unit ?? unit) : last.priorUnit,
  };
}
