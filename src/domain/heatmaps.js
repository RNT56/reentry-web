import { basis, qty } from "./portfolio.js";
import { target } from "./reentry.js";

export const windows = [1, 5, 21];
export const replayLength = 20;
export const historyDepth = replayLength + Math.max(...windows) + 1;

export function relativeChange(value, reference) {
  if (!Number.isFinite(value) || !Number.isFinite(reference) || reference <= 0)
    return null;
  const change = ((value - reference) / reference) * 100;
  return Number.isFinite(change) ? change : null;
}

// A step is one available daily observation on this listing's own calendar.
export function priceReading(history, offset = 0) {
  const end = Math.max(0, (history?.points.length || 0) - offset);
  const points = history?.points.slice(Math.max(0, end - 22), end) || [];
  const last = points.at(-1);
  return {
    last,
    points,
    changes: windows.map((n) =>
      relativeChange(last?.price, points.at(-1 - n)?.price),
    ),
  };
}

export function positionReadings(
  state,
  quotes,
  buybacks = false,
  limitRows = Infinity,
) {
  const records = buybacks
    ? state.sales.filter((s) => s.status === "waiting")
    : state.holdings;
  return records.slice(0, limitRows).map((record) => {
    const quote = quotes[record.symbol] || quotes[record.symbol.toUpperCase()];
    const valid =
      !record.demo &&
      !quote?.error &&
      quote?.price > 0 &&
      Number.isFinite(quote.price) &&
      (!quote.currency || quote.currency === "EUR") &&
      Number.isFinite(quote.time) &&
      quote.time > 0 &&
      quote.time <= 4102444800;
    const time = valid ? quote.time : null;
    const comparable =
      valid &&
      (!buybacks ||
        new Date(time * 1000).toISOString().slice(0, 10) >= record.date);
    const price = comparable ? quote.price : null;
    const cost = buybacks ? record.cash : basis(record);
    const limit = buybacks
      ? target(record, record.targetGain ?? 0, state.settings.whole).price
      : null;
    const value = comparable && !buybacks ? price * qty(record) : null;
    const change = buybacks
      ? price !== null && limit > 0
        ? relativeChange(limit, price)
        : null
      : relativeChange(value, cost);
    return { record, cost, price, time, value, limit, change };
  });
}

// Range position is unitless. Do not mix changes in rates, indices and prices.
export function rangePosition(values) {
  const usable = values.filter(Number.isFinite);
  const low = Math.min(...usable),
    high = Math.max(...usable);
  if (!Number.isFinite(values.at(-1)) || high <= low) return null;
  return (100 * (values.at(-1) - low)) / (high - low);
}

// Recursive bisection preserves input order and apportions the entire rectangle.
export function treemap(items, width, height) {
  const boxes = [];
  function split(rows, x, y, w, h) {
    if (rows.length === 1) {
      boxes.push({ item: rows[0], x, y, w, h });
      return;
    }
    const total = rows.reduce((sum, r) => sum + r.weight, 0);
    let at = 1,
      left = rows[0].weight;
    while (at < rows.length - 1 && left + rows[at].weight / 2 < total / 2)
      left += rows[at++].weight;
    const ratio = left / total;
    const dx = w >= h ? w * ratio : 0,
      dy = w >= h ? 0 : h * ratio;
    split(rows.slice(0, at), x, y, dx || w, dy || h);
    split(rows.slice(at), x + dx, y + dy, w - dx, h - dy);
  }
  if (items.length) split(items, 0, 0, width, height);
  return boxes;
}

const compareText = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
}).compare;

export const heatOrders = {
  grouped: "Grouped",
  high: "Highest first",
  low: "Lowest first",
  az: "A–Z",
  za: "Z–A",
};

// Rank raw readings, so rounded ties and missing values do not swap on refresh.
// A grouped board keeps the source order (including a user's watchlist order).
export function orderHeatRows(rows, index, order) {
  if (order === "grouped") return rows;
  return [...rows].sort((a, b) => {
    if (order === "high" || order === "low") {
      const left = a.values[index],
        right = b.values[index];
      const available =
        Number(Number.isFinite(right)) - Number(Number.isFinite(left));
      if (available) return available;
      if (Number.isFinite(left) && left !== right)
        return order === "low" ? left - right : right - left;
    }
    const label = compareText(a.label, b.label);
    return (
      (order === "za" ? -label : label) ||
      compareText(a.group, b.group) ||
      compareText(a.id, b.id)
    );
  });
}

export function replayDepth(rows, index) {
  const bars = rows.reduce((max, row) => Math.max(max, row.bars || 0), 0);
  return Math.max(0, Math.min(replayLength, bars - windows[index] - 1));
}
