import { workspaceURL } from "../../app/router.js";
import { qty } from "../../domain/portfolio.js";
import { esc, money } from "../../shared/format.js";

export function holdingValuation(holding, quotes) {
  const quote = quotes[holding.symbol];
  const priced =
    Number.isFinite(quote?.price) &&
    quote.price > 0 &&
    (!quote.currency || quote.currency === "EUR");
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

export function valuationCoverage(model) {
  return model.state.holdings
    .map((holding) => {
      const reading = holdingValuation(holding, model.quotes);
      return `<li data-coverage-holding="${esc(holding.id)}"><div><a href="${esc(workspaceURL("portfolio", { asset: holding.id }))}">${esc(holding.symbol)} <span>${esc(holding.broker)}</span></a><p data-coverage-source>${esc(reading.source)}</p><p data-coverage-detail>${esc(reading.detail)}</p></div><div><strong data-coverage-value>${reading.priced ? money(reading.value) : "Unpriced"}</strong><a class="link" data-coverage-manual ${reading.priced ? "hidden" : ""} href="${esc(workspaceURL("portfolio", { asset: holding.id, view: "plan", price: "manual" }))}">Enter sale price</a></div></li>`;
    })
    .join("");
}
