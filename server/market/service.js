import { commodity, commodityMatches } from "../../src/domain/commodities.js";
import { commodityProvider } from "./commodities.js";
import { historyWindow } from "./history-window.js";
import { convertHistory } from "./history-currency.js";
import { yahooProvider } from "./yahoo.js";
import { createRequestCache } from "./cache.js";
import { featuredAssets } from "../../src/domain/assets.js";
import { validateHistoryInput } from "../../src/domain/market-history.js";
import { currencyUnit } from "../../src/domain/currency.js";
const invalid = (message) => Object.assign(Error(message), { statusCode: 400 });
function checkSymbol(symbol) {
  if (typeof symbol !== "string" || !/^[A-Za-z0-9.^=-]{1,32}$/.test(symbol))
    throw invalid("Invalid symbol.");
}
export function createMarketService({
  provider = yahooProvider(),
  spots = commodityProvider(),
  cache = createRequestCache(),
} = {}) {
  const historyCache = createRequestCache({ limit: 64, maxPending: 12 }),
    archiveCache = createRequestCache({
      ttl: 24 * 60 * 60 * 1000,
      limit: 64,
      maxPending: 12,
    });
  async function searchListings(query, includeBenchmarks) {
    const matches = commodityMatches(query);
    let results;
    try {
      results = await provider.search(query, { includeBenchmarks });
    } catch (error) {
      if (!matches.length) throw error;
      results = [];
    }
    return [...matches, ...results.filter((r) => !commodity(r.symbol))].slice(
      0,
      20,
    );
  }
  const rawQuote = (symbol) =>
    cache("raw:" + symbol, () =>
      (commodity(symbol) ? spots : provider).quote(symbol),
    );
  return {
    rawQuote(symbol) {
      checkSymbol(symbol);
      return rawQuote(symbol);
    },
    returnHistory(symbol) {
      checkSymbol(symbol);
      if (commodity(symbol))
        throw invalid("Spot benchmarks have no security return history.");
      return provider.returnHistory(symbol);
    },
    search(query = "", { includeBenchmarks = false } = {}) {
      if (typeof query !== "string" || query.length > 80)
        throw invalid("Search is too long.");
      query = query.trim();
      return query.length < 2
        ? { results: featuredAssets }
        : cache(
            (includeBenchmarks ? "globe-search:" : "search:") + query,
            async () => ({
              results: await searchListings(query, includeBenchmarks),
            }),
          );
    },
    history(symbol, range = "1mo", targetCurrency, before) {
      validateHistoryInput(symbol, range);
      if (
        targetCurrency !== undefined &&
        !["EUR", "USD"].includes(targetCurrency)
      )
        throw invalid("Invalid chart currency.");
      const window = historyWindow(symbol, range, before),
        cached = window ? archiveCache : historyCache,
        suffix = window ? ":" + window.from + ":" + window.to : "";
      const native = () =>
        cached("history:" + symbol + ":" + range + suffix, () =>
          commodity(symbol)
            ? spots.history(symbol, range, window)
            : provider.history(symbol, range, false, window),
        );
      if (!targetCurrency) return native();
      return cached(
        "history:" + symbol + ":" + range + ":" + targetCurrency + suffix,
        async () => {
          const nativeHistory = await native();
          let referenceFx;
          if (targetCurrency === "USD") {
            try {
              const q = await rawQuote("EURUSD=X");
              if (Number.isFinite(q.price) && q.price > 0)
                referenceFx = { rate: q.price, time: q.time };
            } catch {
              /* Reference overlays can remain unavailable independently. */
            }
          }
          const history = { ...nativeHistory, referenceFx };
          if (history.currency === targetCurrency) return history;
          if (!/^[A-Z]{3}$/.test(history.currency || ""))
            return {
              ...history,
              requestedCurrency: targetCurrency,
              conversionUnavailable: true,
            };
          try {
            const pair = history.currency + targetCurrency + "=X";
            const fx = await cached(
              "fxhistory:" + pair + ":" + range + suffix,
              () => provider.history(pair, range, true, window),
            );
            return convertHistory(history, fx, targetCurrency);
          } catch {
            return {
              ...history,
              requestedCurrency: targetCurrency,
              conversionUnavailable: true,
            };
          }
        },
      );
    },
    quote(symbol) {
      checkSymbol(symbol);
      return cache("eur:" + symbol, async () => {
        const raw = await rawQuote(symbol),
          [currency, unit] = currencyUnit(raw.currency);
        if (!/^[A-Z]{3}$/.test(currency || ""))
          throw Error("Unsupported currency. Enter a EUR price.");
        let fxRate = 1,
          fxTime = null;
        if (currency !== "EUR") {
          const fx = await rawQuote(currency + "EUR=X");
          if (!Number.isFinite(fx.price) || fx.price <= 0)
            throw Error("FX quote unavailable.");
          fxRate = fx.price;
          fxTime = fx.time;
        }
        return {
          ...raw,
          originalPrice: raw.price,
          originalCurrency: raw.currency,
          price: raw.price * unit * fxRate,
          // Globe compares previousClose to originalPrice in listing units.
          // Portfolio needs both prices in euros at the same FX rate.
          ...(Number.isFinite(raw.previousClose)
            ? { previousCloseEUR: raw.previousClose * unit * fxRate }
            : {}),
          currency: "EUR",
          fxRate,
          fxTime,
          converted: currency !== "EUR",
          source:
            (commodity(symbol) && raw.source) ||
            provider.source ||
            "Market provider",
        };
      });
    },
  };
}
