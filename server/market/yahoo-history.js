import {
  historyRanges,
  validateHistoryInput,
} from "../../src/domain/market-history.js";
import { currencyUnit } from "../../src/domain/currency.js";
export function historyPath(
  symbol,
  range = "1mo",
  padded = false,
  window = null,
) {
  validateHistoryInput(symbol, range);
  if (window) {
    const buffer = padded
      ? (["1d", "1wk"].includes(range) ? 2 : 15) * 86400
      : 0;
    const from = Math.max(window.floor || 0, window.from - buffer);
    return `/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${from}&period2=${window.to}&interval=${historyRanges[range].interval}&includePrePost=false`;
  }
  if (padded) {
    const seconds = {
      "1d": 86400,
      "1wk": 7 * 86400,
      "1mo": 32 * 86400,
      "3mo": 94 * 86400,
      "1y": 367 * 86400,
      "5y": 1830 * 86400,
    };
    const end = Math.floor(Date.now() / 1000),
      buffer = ["1d", "1wk"].includes(range) ? 2 * 86400 : 15 * 86400;
    return `/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${end - seconds[range] - buffer}&period2=${end}&interval=${historyRanges[range].interval}&includePrePost=false`;
  }
  if (range === "1wk") {
    const end = Math.floor(Date.now() / 1000);
    return `/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${end - 7 * 86400}&period2=${end}&interval=15m&includePrePost=false`;
  }
  const events = range === "1y" ? "&events=div%2Csplits%2CcapitalGains" : "";
  return `/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${historyRanges[range].interval}&includePrePost=false${events}`;
}

// Keep actions in their original currency even if a chart is later converted.
// The provider's event date is an exchange-local session, not a payment date.
function marketActions(events, currency, unit) {
  const rows = new Map();
  for (const [group, type] of [
    ["dividends", "dividend"], ["capitalGains", "capital-gain"], ["splits", "split"],
  ]) {
    for (const item of Object.values(events?.[group] || {})) {
      const time = item?.date;
      if (!Number.isSafeInteger(time) || time <= 0 || time > 4102444800) continue;
      const key = type + time;
      if (type === "split") {
        const { numerator, denominator } = item;
        if ([numerator, denominator].every((v) => Number.isFinite(v) && v > 0)) {
          rows.set(key, { time, type, numerator, denominator });
        }
      } else if (Number.isFinite(item.amount) && item.amount > 0) {
        rows.set(key, { time, type, amount: item.amount * unit, currency });
      }
    }
  }
  return [...rows.values()].sort((a, b) => b.time - a.time).slice(0, 64);
}

export function normalizeHistory(payload, symbol, range) {
  const result = payload?.chart?.result?.[0];
  if (!result || payload.chart.error)
    throw Error("Price history is unavailable for this asset.");
  const meta = result.meta || {};
  const [currency, unit] = currencyUnit(meta.currency);
  if (!/^[A-Z]{3}$/.test(currency || ""))
    throw Error("The history currency is unavailable.");
  const quote = result.indicators?.quote?.[0] || {};
  const closes = quote.close || [];
  const positive = (value) =>
    typeof value === "number" && Number.isFinite(value) && value > 0;
  if (
    !Array.isArray(result.timestamp || []) ||
    (result.timestamp || []).length > 2500
  )
    throw Error("The history response is too large.");
  const unique = new Map();
  for (const [i, time] of (result.timestamp || []).entries()) {
    const value = closes[i];
    if (
      Number.isSafeInteger(time) &&
      time > 0 &&
      time <= 4102444800 &&
      typeof value === "number" &&
      Number.isFinite(value) &&
      value > 0
    ) {
      const point = { time, price: value * unit };
      const open = quote.open?.[i],
        high = quote.high?.[i],
        low = quote.low?.[i];
      // Keep only genuine, internally consistent provider candles. A missing
      // open/high/low never becomes a synthetic candle around the close.
      if (
        [open, high, low].every(positive) &&
        low <= Math.min(open, value) &&
        high >= Math.max(open, value)
      )
        Object.assign(point, {
          open: open * unit,
          high: high * unit,
          low: low * unit,
          close: value * unit,
        });
      const volume = quote.volume?.[i];
      if (typeof volume === "number" && Number.isFinite(volume) && volume >= 0)
        point.volume = volume;
      unique.set(time, point);
    }
  }
  const points = [...unique.values()].sort((a, b) => a.time - b.time);
  // Bounded requests use at most a few hundred bars, including intraday crypto.
  if (points.length > 2500) throw Error("The history response is too large.");
  let timeZone = meta.exchangeTimezoneName || "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone }).format(0);
  } catch {
    timeZone = "UTC";
  }
  return {
    symbol,
    range,
    currency,
    timeZone,
    exchange: meta.fullExchangeName || meta.exchangeName || "",
    source: "Yahoo Finance",
    firstTradeTime:
      Number.isSafeInteger(meta.firstTradeDate) &&
      meta.firstTradeDate > 0 &&
      meta.firstTradeDate <= 4102444800
        ? meta.firstTradeDate
        : null,
    interval: historyRanges[range].interval,
    ...(range === "1y" && result.events && meta.symbol?.toUpperCase() === symbol.toUpperCase()
      ? { actions: marketActions(result.events, currency, unit) }
      : {}),
    points,
  };
}
