import { workspaceURL } from "../../app/router.js";
import { qty, basis } from "../../domain/portfolio.js";
import { esc, money } from "../../shared/format.js";

export function usableQuote(quote) {
  return (
    Number.isFinite(quote?.price) &&
    quote.price > 0 &&
    (!quote.currency || quote.currency === "EUR")
  );
}

export function holdingValuation(holding, quotes) {
  const quote = quotes[holding.symbol];
  const priced = usableQuote(quote);
  const previous =
    quote?.previousCloseEUR ??
    (!quote?.converted ? quote?.previousClose : null);
  const dailyChange =
    priced && Number.isFinite(previous) && previous > 0
      ? (quote.price / previous - 1) * 100
      : null;
  const dated = Number.isFinite(quote?.time) && quote.time > 0;
  const date = dated
    ? new Date(quote.time * 1000).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Date unavailable";
  const status = holding.demo
    ? "Illustrative demo price"
    : priced
      ? quote.error
        ? "Last known quote"
        : "Last price"
      : "EUR quote unavailable";
  return {
    priced,
    dailyChange,
    previous,
    price: priced ? quote.price : null,
    value: priced ? quote.price * qty(holding) : null,
    source: priced
      ? `${status} · ${date}`
      : `${status}${dated ? " · " + date : ""}`,
    detail: holding.demo
      ? "Demo data"
      : quote?.error ||
        (priced
          ? [
              quote.source || "Quote",
              quote.converted ? quote.originalCurrency + "→EUR" : "",
            ]
              .filter(Boolean)
              .join(" · ")
          : "Enter a sale price to calculate an estimate."),
    retained: priced && !!quote.error,
  };
}

export function plannerQuote(holding, quotes) {
  const reading = holdingValuation(holding, quotes);
  const quote = quotes[holding.symbol];
  const title = [reading.source, reading.detail].join(" · ");
  if (!reading.priced)
    return { available: false, caption: "Manual price", title };
  const caption = holding.demo
    ? "Demo price"
    : [
        reading.retained ? "Last known" : quote.exchange || "Quote",
        quote.converted && quote.originalCurrency
          ? quote.originalCurrency + "→EUR"
          : "",
        Number.isFinite(quote.time) && quote.time > 0
          ? new Date(quote.time * 1000).toLocaleDateString("de-DE", {
              day: "2-digit",
              month: "2-digit",
            })
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
  return { available: true, caption, title };
}

export function valuationCoverage(model) {
  return model.state.holdings
    .map((holding) => {
      const reading = holdingValuation(holding, model.quotes);
      return `<li data-coverage-holding="${esc(holding.id)}"><div><a href="${esc(workspaceURL("portfolio", { asset: holding.id }))}">${esc(holding.symbol)} <span>${esc(holding.broker)}</span></a><p data-coverage-source>${esc(reading.source)}</p><p data-coverage-detail>${esc(reading.detail)}</p></div><div><strong data-coverage-value>${reading.priced ? money(reading.value) : "Unpriced"}</strong><a class="link" data-coverage-manual ${reading.priced ? "hidden" : ""} href="${esc(workspaceURL("portfolio", { asset: holding.id, view: "plan", price: "manual" }))}">Enter sale price</a></div></li>`;
    })
    .join("");
}

// A single snapshot feeds the initial render and every in-place quote update.
export function portfolioSummary({ state, quotes }) {
  const { holdings, settings } = state;
  let invested = 0,
    value = 0,
    priced = 0,
    retained = 0,
    converted = 0;
  let daily = 0,
    dailyBase = 0,
    dailyCount = 0;
  let gains = 0,
    losses = 0,
    etfGains = 0;
  const candidates = [];
  for (const holding of holdings) {
    const cost = basis(holding);
    invested += cost;
    const reading = holdingValuation(holding, quotes);
    if (!reading.priced) continue;
    priced++;
    if (reading.retained) retained++;
    value += reading.value;
    const gain = reading.value - cost;
    if (gain >= 0) {
      gains += gain;
      if (holding.assetType === "ETF") etfGains += gain;
    } else {
      losses -= gain;
      candidates.push({ symbol: holding.symbol, loss: -gain });
    }
    const quote = quotes[holding.symbol];
    if (quote.converted) converted++;
    if (reading.dailyChange !== null) {
      const previous = reading.previous * qty(holding);
      daily += reading.value - previous;
      dailyBase += previous;
      dailyCount++;
    }
  }
  const rate = settings?.rate ?? 26.375;
  const tax =
    (Math.max(0, gains - etfGains * 0.3 - losses - 1000) * rate) / 100;
  const total = holdings.length;
  const full = total > 0 && priced === total;
  return {
    invested,
    value,
    total,
    full,
    priced,
    retained,
    converted,
    demo: holdings.some((h) => h.demo),
    gain: full ? value - invested : null,
    daily: dailyCount ? daily : null,
    change: dailyBase ? (daily / dailyBase) * 100 : null,
    dailyCount,
    gains,
    losses,
    tax,
    rate,
    candidates: candidates.sort((a, b) => b.loss - a.loss),
  };
}

export function dailyTone(reading) {
  if (reading.retained) return "retained";
  return reading.dailyChange === null
    ? ""
    : reading.dailyChange >= 0
      ? "positive"
      : "negative";
}

export function dailyLabel(reading) {
  if (reading.retained) return "Last known";
  const change = reading.dailyChange;
  return change === null
    ? "—"
    : (change >= 0 ? "+" : "") + change.toFixed(2) + "%";
}
