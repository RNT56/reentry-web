import { test } from "node:test";
import assert from "node:assert/strict";
import { createMarketService } from "../server/market/service.js";
import {
  applyQuotes,
  refreshQuotes,
} from "../src/features/portfolio/quotes.js";
import {
  portfolioSummary,
  holdingValuation,
  dailyLabel,
  plannerQuote,
} from "../src/features/portfolio/valuation.js";
import {
  portfolioMetrics,
  pricingStatus,
  taxSummary,
} from "../src/features/portfolio/view.js";
import { money } from "../src/shared/format.js";

const rows = [
  ["SAP.DE", 55, 174.8, 218.4, 216.2],
  ["ASML.AS", 12, 737.5, 812.5, 814.2],
  ["SIE.DE", 40, 165.2, 191.2, 188.84],
  ["ALV.DE", 24, 289.3, 273.9, 274.44],
  ["DTE.DE", 180, 24.1, 29.3, 29.48],
  ["AIR.PA", 26, 145.9, 153.4, 152.43],
];
function example() {
  const holdings = rows.map(([symbol, qty, price]) => ({
    symbol,
    lots: [{ qty, price, fee: 0 }],
  }));
  const quotes = Object.fromEntries(
    rows.map(([symbol, , , price, previousClose]) => [
      symbol,
      { price, previousClose, currency: "EUR", time: 1796200000 },
    ]),
  );
  return { state: { holdings, settings: { rate: 26.375 } }, quotes };
}

test("first load and refresh derive all figures together and flag retained values", async () => {
  const { state, quotes } = example();
  const model = { state, quotes: {} };
  const fetch = async () =>
    refreshQuotes(
      Object.keys(quotes),
      async () => ({ quotes }),
      () => true,
      (entries) => applyQuotes(model.quotes, entries),
    );
  assert.equal(portfolioSummary(model).daily, null);
  await fetch();
  const initial = portfolioSummary(model);
  assert.equal(initial.value, 45246);
  assert.equal(initial.daily.toFixed(2), "174.86");
  assert.equal(initial.gain.toFixed(2), "5099.40");
  assert.equal(initial.tax.toFixed(2), "1081.22");
  assert.ok(portfolioMetrics(initial).includes(money(initial.daily)));
  quotes["SAP.DE"] = null;
  quotes["SIE.DE"] = { ...quotes["SIE.DE"], price: 201.2 };
  await fetch();
  const after = portfolioSummary(model);
  assert.equal(after.value, 45646);
  assert.equal(after.gain.toFixed(2), "5499.40");
  assert.equal(after.daily.toFixed(2), "574.86");
  assert.equal((after.tax - initial.tax).toFixed(2), "105.50");
  assert.ok(taxSummary(after).includes(money(after.tax)));
  assert.match(pricingStatus(after), /6 of 6 holdings priced · 1 last known/);
  const known = holdingValuation(state.holdings[0], model.quotes);
  assert.equal(dailyLabel(known), "Last known");
  assert.equal(model.quotes["SAP.DE"].time, 1796200000);
  assert.equal(known.price, 218.4);
  assert.match(
    plannerQuote(state.holdings[0], model.quotes).caption,
    /^Last known/,
  );
  quotes["SAP.DE"] = { price: 220, previousClose: 217, currency: "EUR" };
  await fetch();
  assert.equal(portfolioSummary(model).retained, 0);
  assert.equal(model.quotes["SAP.DE"].error, undefined);
});

test("incomplete valuations separate daily coverage, cost basis and priced amounts", () => {
  const model = example();
  model.quotes["SIE.DE"].currency = "USD";
  model.quotes["AIR.PA"].previousClose = null;
  const summary = portfolioSummary(model);
  assert.equal(summary.value, 37598);
  const manual = plannerQuote(model.state.holdings[2], model.quotes);
  assert.equal(manual.available, false);
  assert.equal(manual.caption, "Manual price");
  assert.equal(summary.priced, 5);
  assert.equal(summary.dailyCount, 4);
  assert.equal(summary.gain, null);
  assert.match(portfolioMetrics(summary), /Priced subtotal/);
  assert.match(portfolioMetrics(summary), /Vs\. prior close \(4\/6\)/);
  assert.match(taxSummary(summary), /Priced positions only/);
});

test("batches every symbol, falls back on a failed group and drops superseded responses", async () => {
  const symbols = Array.from({ length: 85 }, (_, i) => "S" + i);
  const quotes = {},
    sizes = [];
  let active = 0,
    peak = 0;
  await refreshQuotes(
    symbols,
    async (url) => {
      const params = new URL(url, "https://test.invalid").searchParams;
      if (params.has("symbols")) {
        const group = params.get("symbols").split(",");
        sizes.push(group.length);
        if (group.includes("S40")) throw Error("Batch unavailable");
        return {
          quotes: Object.fromEntries(group.map((s) => [s, { price: 1 }])),
        };
      }
      active++;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active--;
      if (params.get("symbol") === "S43") throw Error("Missing");
      return { price: 2 };
    },
    () => true,
    (entries) => applyQuotes(quotes, entries),
  );
  assert.deepEqual(sizes, [40, 40, 5]);
  assert.equal(Object.keys(quotes).length, 85);
  assert.equal(quotes.S43.error, "Missing");
  assert.equal(quotes.S41.price, 2);
  assert.equal(quotes.S84.price, 1);
  assert.ok(peak <= 4);
  let live = true;
  await refreshQuotes(
    symbols,
    async () => {
      live = false;
      return { quotes };
    },
    () => live,
    () => assert.fail("Superseded quote batch applied"),
  );
});

test("daily movement uses the same FX rate and unit for price and close", async () => {
  const service = createMarketService({
    provider: {
      async quote(symbol) {
        if (symbol === "GBPEUR=X") return { price: 1.2, time: 1796200000 };
        return {
          price: 1100,
          previousClose: 1000,
          currency: "GBp",
          time: 1796200000,
        };
      },
    },
  });
  const quote = await service.quote("TEST.L");
  assert.equal(quote.currency, "EUR");
  assert.equal(quote.price, 13.2);
  assert.equal(quote.previousClose, 1000);
  assert.equal(quote.previousCloseEUR, 12);
  const model = example();
  model.state.holdings = [{ ...model.state.holdings[0], symbol: "TEST.L" }];
  model.quotes = { "TEST.L": quote };
  assert.equal(portfolioSummary(model).daily.toFixed(2), "66.00");
  assert.equal(portfolioSummary(model).change.toFixed(2), "10.00");
  delete quote.previousCloseEUR;
  assert.equal(portfolioSummary(model).daily, null);
  assert.equal(quote.originalPrice, 1100);
});

test("a throttled quote batch retains last prices without fanning out into more requests", async () => {
  const symbols = Array.from({ length: 45 }, (_, i) => "S" + i);
  for (const status of [401, 403, 429]) {
    const quotes = { S0: { price: 42, time: 123 } };
    let calls = 0;
    await refreshQuotes(
      symbols,
      async () => {
        calls++;
        throw Object.assign(Error("Paused"), { status });
      },
      () => true,
      (entries) => applyQuotes(quotes, entries),
    );
    assert.equal(calls, 1);
    assert.deepEqual(quotes.S0, { price: 42, time: 123, error: "Paused" });
    assert.equal(quotes.S44.error, "Paused");
  }
});

test("a rate limit during individual quote fallback stops the queue but keeps successes", async () => {
  const quotes = {};
  let calls = 0;
  await refreshQuotes(
    Array.from({ length: 45 }, (_, i) => "S" + i),
    async (url) => {
      if (url.startsWith("/api/quotes?")) throw Error("Batch unavailable");
      calls++;
      if (url.endsWith("=S0"))
        throw Object.assign(Error("Paused"), { status: 429 });
      return { price: 15 };
    },
    () => true,
    (entries) => applyQuotes(quotes, entries),
  );
  assert.equal(calls, 4);
  assert.equal(quotes.S1.price, 15);
  assert.equal(quotes.S44.error, "Paused");
});
