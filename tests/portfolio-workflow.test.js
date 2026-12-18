import test from "node:test";
import assert from "node:assert/strict";
import { emptyPortfolio, qty } from "../src/domain/portfolio.js";
import { recordSale, recordBuyback } from "../src/domain/trades.js";
import {
  holdingValuation,
  valuationCoverage,
} from "../src/features/portfolio/valuation.js";
import { holdingCard } from "../src/features/portfolio/holding-card.js";
import { holdingView, portfolioView } from "../src/features/portfolio/view.js";
import {
  createActivity,
  saleReceipt,
  buybackReceipt,
} from "../src/features/activity/controller.js";
import { money, counted } from "../src/shared/format.js";

const holding = (id = "position") => ({
  id,
  symbol: "AAPL",
  name: "Apple",
  broker: "Trade Republic",
  lots: [{ id: id + "-lot", qty: 100, price: 20, fee: 1, date: "2026-01-15" }],
});
function model() {
  const state = emptyPortfolio();
  state.holdings = [holding(), { ...holding("unpriced"), symbol: "UNKNOWN" }];
  return {
    state,
    selected: "position",
    scenario: {},
    quotes: {
      AAPL: { price: 50, currency: "EUR", time: 1796200000, source: "Fixture" },
      UNKNOWN: { error: "Quote feed unavailable" },
    },
  };
}

test("holding values label position size and quote independently and preserve selection and keyboard reorder", () => {
  const m = model();
  const card = holdingCard(m.state.holdings[0], m);
  assert.match(card, /Position value/);
  assert.ok(card.includes(money(5000)));
  assert.ok(card.includes(money(50)));
  assert.match(card, /Shares <b>100/);
  assert.match(card, /Last price/);
  assert.match(card, /data-manage-holding="position"/);
  assert.match(card, /data-reorder-handle/);
  assert.match(card, /aria-description="Press Space/);
  assert.match(card, /aria-pressed="true"/);
  assert.doesNotMatch(card, /data-remove-holding/);
});

test("unpriced and non-EUR quotes stay outside valuation while retained quotes expose refresh failure", () => {
  const m = model();
  const h = m.state.holdings[0];
  for (const quote of [
    { price: 50, currency: "USD" },
    { price: 0 },
    { price: NaN },
    {},
  ]) {
    assert.equal(holdingValuation(h, { AAPL: quote }).priced, false);
  }
  const reading = holdingValuation(h, {
    AAPL: { ...m.quotes.AAPL, error: "Refresh failed" },
  });
  assert.equal(reading.value, 5000);
  assert.equal(reading.retained, true);
  assert.match(reading.source, /Last known quote/);
  assert.equal(reading.detail, "Refresh failed");
  const coverage = valuationCoverage(m);
  assert.match(coverage, /EUR quote unavailable/);
  assert.match(coverage, /Quote feed unavailable/);
  assert.match(coverage, /asset=unpriced&amp;view=plan&amp;price=manual/);
});

test("the position opens with price history and the sale planner opens with its estimate", () => {
  const m = model();
  const services = {
    current: () => m.state.holdings[0],
    quoteInput: () => 50,
    quoteLabel: () => "Fixture",
  };
  const markup = portfolioView(m, services);
  assert.match(markup, /Priced subtotal/);
  assert.match(markup, /1 of 2 holdings priced/);
  assert.match(markup, /Valuation coverage/);
  assert.match(
    markup,
    /id="price-history".*data-position-value.*data-manual-price.*id="asset-context"/s,
  );
  const plan = portfolioView(m, { ...services, planning: true });
  assert.match(plan, /id="sellprice".*id="price-history"/s);
});

test("position changes reserve the chart without rebuilding holdings or exposure", () => {
  const m = model();
  const markup = holdingView(m, m.state.holdings[0], false);
  assert.match(
    markup,
    /asset-chart-heading.*asset-chart-controls.*asset-plot.*asset-reference-legend.*asset-chart-caption.*position-details/s,
  );
  assert.match(markup, /<div class="portfolio-insights"><\/div>/);
  assert.doesNotMatch(markup, /portfolio-holdings|portfolio-risk-strip/);
});

test("the fixed demo quote keeps the planner available without empty history tools", () => {
  const m = model();
  const h = m.state.holdings[0];
  h.demo = true;
  const services = { current: () => h, quoteInput: () => 50 };
  const page = portfolioView(m, services);
  assert.match(page, /fixed price/);
  assert.match(page, /Plan sale/);
  assert.doesNotMatch(page, /id="price-history"|id="asset-context"/);
  const plan = portfolioView(m, { ...services, planning: true });
  assert.match(plan, /id="sellprice"/);
  assert.doesNotMatch(plan, /id="price-history"/);
});

test("sale actuals, open buyback and completed share change form a consistent recorded journey", () => {
  const m = model();
  m.state = recordSale(m.state, {
    id: "sale",
    holdingId: "position",
    quantity: 10,
    price: 50,
    sellFee: 2,
    buyFee: 1,
    tax: 20,
    targetGain: 5,
    date: "2026-12-01",
  });
  assert.equal(qty(m.state.holdings[0]), 90);
  const sale = m.state.sales[0];
  assert.equal(sale.cash, 478);
  const receipt = saleReceipt(sale);
  assert.match(receipt, /Recorded sale · 2026-12-01/);
  assert.ok(receipt.includes(money(2)));
  assert.ok(receipt.includes(money(20)));
  assert.ok(receipt.includes(money(478)));
  const activity = createActivity(m, {});
  let view = activity.activity("sale");
  assert.match(
    view,
    /aria-current="step"><span aria-hidden="true">3<\/span>Open buyback/,
  );
  assert.match(view, /data-rebuy="sale"/);
  assert.match(view, /Cash available for buyback/);
  m.state = recordBuyback(m.state, {
    saleId: "sale",
    quantity: 11,
    price: 40,
    fee: 1,
    date: "2026-12-02",
    holdingId: "new",
    lotId: "buyback-lot",
  });
  assert.equal(qty(m.state.holdings[0]), 101);
  view = activity.activity("sale");
  assert.match(
    view,
    /aria-current="step"><span aria-hidden="true">4<\/span>Completed/,
  );
  assert.match(view, /\+1 share\b/);
  assert.match(view, /\+10\.00%/);
  assert.match(view, /Cash remaining/);
  assert.doesNotMatch(view, /data-rebuy="sale"/);
});

test("completed legacy receipts retain missing transaction metadata as unavailable", () => {
  const receipt = buybackReceipt({
    q: 10,
    rebuyQty: 9,
    rebuyPrice: 40,
    leftover: 2,
  });
  assert.match(receipt, /-1 share\b/);
  assert.match(receipt, /-10\.00%/);
  assert.match(receipt, /Date unavailable/);
  assert.match(receipt, /Not recorded/);
});

test("Position labels use singular for one share gained or lost and preserve fractional quantities", () => {
  assert.equal(counted(-1, "share"), "-1 share");
  assert.equal(counted(0, "share"), "0 shares");
  assert.equal(counted(1.25, "share"), "1.25 shares");
});
