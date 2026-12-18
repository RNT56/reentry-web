import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";
import { openStore } from "../server/store.js";
import { heatmapBatch } from "../server/market/heatmaps.js";
import {
  historyDepth,
  orderHeatRows,
  replayDepth,
  priceReading,
  rangePosition,
  relativeChange,
  treemap,
} from "../src/domain/heatmaps.js";
import { heatLevel, heatLink, heatPercent } from "../src/shared/heat.js";
import {
  personalMap,
  priceMap,
  capitolMap,
  globeMap,
  journalMap,
  macroMap,
} from "../src/features/heatmaps/data.js";
import {
  inspector,
  toolbar,
  matrix,
  format,
} from "../src/features/heatmaps/view.js";

const time = Date.UTC(2026, 1, 1) / 1000;
const points = Array.from({ length: 60 }, (_, i) => ({
  time: time + i * 86400,
  price: 100 + i,
  volume: 1e6,
}));
const holding = {
  id: "a",
  symbol: "AAA",
  name: "Acme",
  broker: "One",
  lots: [{ qty: 2, price: 49, fee: 2 }],
};
const quotes = { AAA: { price: 55, currency: "EUR", time } };

test("heatmap batches are private, bounded, deduplicated and failure isolated", async (t) => {
  const db = openStore(":memory:");
  let active = 0,
    peak = 0;
  const calls = [];
  const service = {
    async history(symbol, range, currency) {
      calls.push([symbol, range, currency]);
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      if (symbol === "BAD") throw Error("offline");
      return {
        symbol,
        points,
        currency: "USD",
        interval: "1d",
        source: "Fixture",
      };
    },
  };
  const app = await createApp({
    db,
    logger: false,
    marketService: service,
    platform: { startWorker: false, workerEnabled: false },
  });
  t.after(async () => {
    await app.close();
    db.close();
  });
  const anonymous = await app.inject({ url: "/api/heatmaps?symbols=AAA" });
  assert.equal(anonymous.statusCode, 401);
  assert.equal(calls.length, 0);
  for (const input of [
    "A,B,C,D,E,F,G,H,I",
    "A,,C",
    "A,invalid$",
    "",
    undefined,
  ])
    await assert.rejects(heatmapBatch(service, input), { statusCode: 400 });
  const { series } = await heatmapBatch(service, "aaa,AAA,BAD,E,B,C,D,F");
  assert.equal(peak, 4);
  assert.equal(calls.length, 7);
  assert.deepEqual(calls[0], ["AAA", "3mo", undefined]);
  assert.equal(series.BAD, null);
  assert.deepEqual(series.AAA.points, points.slice(-historyDepth));
  assert.equal(series.AAA.currency, "USD");
});

test("replay reads 1, 5 and 21 available bars back without seeing later prices", () => {
  const all = { points: points.slice(-historyDepth) };
  const past = priceReading(all, 20);
  assert.equal(past.last.price, 139);
  assert.equal(past.points.length, 22);
  assert.deepEqual(
    past.changes,
    [1, 5, 21].map((n) => (n / (139 - n)) * 100),
  );
  assert.deepEqual(priceReading({ points: points.slice(0, 1) }).changes, [
    null,
    null,
    null,
  ]);
  assert.equal(relativeChange(1, 0), null);
  assert.equal(relativeChange(null, 1), null);
  const { rows } = priceMap(
    "stocks",
    [holding, { symbol: "XYZ" }],
    { AAA: { points, currency: "USD" }, XYZ: null },
    0,
  );
  assert.equal(rows[1].values[0], null);
  assert.ok(rows[0].links[0][1].includes("symbol=AAA"));
});

test("cost shares include unpriced positions while change uses fees and valid EUR quotes only", () => {
  const state = {
    holdings: [holding, { ...holding, id: "b", broker: "Two", symbol: "BBB" }],
  };
  const data = personalMap(state, quotes, false);
  assert.deepEqual(
    data.rows.map((r) => r.values),
    [
      [10, 50],
      [null, 50],
    ],
  );
  for (const q of [
    { ...quotes.AAA, error: "stale" },
    { ...quotes.AAA, currency: "USD" },
    { price: 55 },
  ])
    assert.equal(personalMap(state, { AAA: q }, false).rows[0].values[0], null);
  assert.equal(
    personalMap({ holdings: [{ ...holding, demo: true }] }, quotes, false)
      .rows[0].values[0],
    null,
  );
});

test("only open plans use recorded targets, whole shares and post-sale quotes", () => {
  const sale = {
    ...holding,
    status: "waiting",
    cash: 182,
    buyFee: 2,
    date: "2026-01-30",
    q: 2,
    targetGain: 10,
  };
  const state = {
    sales: [sale, { ...sale, id: "b", status: "complete" }],
    settings: { whole: true },
  };
  const data = personalMap(state, quotes, true);
  assert.equal(data.rows.length, 1);
  assert.equal(data.rows[0].values[0], (5 / 55) * 100);
  assert.equal(data.rows[0].links[0][1], "#/activity?sale=a");
  assert.equal(
    personalMap(state, { AAA: { price: 55, time: time - 3 * 86400 } }, true)
      .rows[0].values[0],
    null,
  );
});

test("range position, Globe status, disclosures and editorial counts retain separate units", () => {
  assert.equal(rangePosition([1, 1]), null);
  assert.equal(rangePosition([1, 5, null]), null);
  assert.equal(rangePosition([-2, 2, 0]), 50);
  assert.deepEqual(
    macroMap({ indicators: [{ points: [], id: "rate" }] }).rows[0].values,
    [null, null],
  );
  const globe = globeMap({
    nodes: [{ status: "critical", liveHeadlines: [{}] }, { status: "unknown" }],
  });
  assert.deepEqual(
    globe.rows.map((r) => r.values),
    [
      [2, 1],
      [null, null],
    ],
  );
  const row = capitolMap(
    {
      summary: {
        tickers: [{ symbol: "ABC", count: 5, buys: 1, sells: 3, members: 2 }],
      },
    },
    { days: "30", chamber: "house" },
  ).rows[0];
  assert.deepEqual(row.values, [-2, 5, 2]);
  assert.match(row.links[0][1], /days=30&chamber=house&ticker=ABC/);
  const topic = journalMap({ facets: { capital: 9 } }, "de").rows.find(
    (r) => r.id === "capital",
  );
  assert.deepEqual(topic.values, [9]);
  assert.match(topic.links[0][1], /category=capital&lang=de/);
});

test("treemap conserves area, avoids overlap and keeps a stable order", () => {
  const items = [1, 2, 4, 7, 10].map((weight) => ({ weight }));
  const boxes = treemap(items, 720, 540);
  assert.deepEqual(
    boxes.map((b) => b.item),
    items,
  );
  for (const [i, b] of boxes.entries()) {
    assert.ok(Math.abs(b.w * b.h - (720 * 540 * b.item.weight) / 24) < 1e-6);
    for (const a of boxes.slice(0, i))
      assert.ok(
        a.x + a.w <= b.x + 1e-8 ||
          a.y + a.h <= b.y + 1e-8 ||
          b.x + b.w <= a.x + 1e-8 ||
          b.y + b.h <= a.y + 1e-8,
      );
  }
  assert.deepEqual(treemap([], 500, 200), []);
});

test("missing is distinct from neutral, scales clamp, and private text is escaped", () => {
  assert.deepEqual(
    [null, 0, -12, 1, 12].map((v) => heatLevel(v, 4)),
    ["missing", 0, -4, 1, 4],
  );
  const hostile = '<img src=x onerror="bad()">';
  const data = personalMap(
    { holdings: [{ ...holding, name: hostile, broker: hostile, id: hostile }] },
    quotes,
    false,
  );
  assert.ok(!inspector(data.rows[0], data.metrics, 0).includes("<img"));
  assert.ok(
    !toolbar({ ...data, lists: [{ id: hostile, name: hostile }] }, {}).includes(
      "<img",
    ),
  );
  assert.ok(!heatLink("portfolio", hostile, [0]).includes("<img"));
});

test("every sector ETF drills into a sample and every sample stock can return to its sector", async () => {
  const { stocks, sectors } = await import(
    "../src/features/heatmaps/catalog.js"
  );
  const groups = priceMap("sectors", sectors, {}, 0).rows;
  const samples = priceMap("stocks", stocks, {}, 0).rows;
  assert.equal(groups.length, 11);
  for (const s of groups) {
    const group = new URLSearchParams(s.links[0][1].split("?")[1]).get("group");
    const rows = samples.filter((r) => r.group === group);
    assert.ok(rows.length);
    for (const row of rows) assert.ok(row.links[0][1].endsWith("tile=" + s.id));
  }
});

test("numeric heatmap ranking uses raw readings, stable ties and missing values last in both directions", () => {
  const row = (id, label, value, group = "Core") => ({
    id,
    label,
    group,
    values: [0, value],
  });
  const rows = Object.freeze([
    row("c", "C", null),
    row("b", "Beta", -1),
    row("z", "A10", 0.0002),
    row("y", "A2", 0.0001),
    row("a", "Alpha", NaN),
    row("t", "Beta", -1, "Depot 2"),
    row("s", "Beta", -1, "Depot 1"),
  ]);
  const ids = (order) =>
    orderHeatRows(rows, 1, order)
      .map((r) => r.id)
      .join("");
  assert.equal(ids("high"), "zybstac");
  assert.equal(ids("low"), "bstyzac");
  assert.equal(ids("az"), "yzabstc");
  assert.equal(ids("za"), "cbstazy");
  assert.equal(ids("grouped"), "cbzyats");
});

test("replay stays within available bars for each measure and filtered sample", () => {
  const rows = [{ bars: 8 }, { bars: 25 }, { bars: 0 }];
  assert.equal(replayDepth(rows, 0), 20);
  assert.equal(replayDepth(rows, 2), 3);
  assert.equal(replayDepth(rows.slice(0, 1), 1), 2);
  assert.equal(replayDepth(rows.slice(0, 1), 2), 0);
  assert.equal(replayDepth([], 0), 0);
});

test("heatmap labels distinguish tiny returns from zero and missing readings", () => {
  assert.deepEqual([0, 0.001, -0.00001, null, -2].map(heatPercent), [
    "0.00%",
    "+<0.01%",
    "−<0.01%",
    "—",
    "−2.00%",
  ]);
  assert.equal(format(0.001, { type: "share" }), "<0.1%");
  assert.equal(format(-5, { type: "net" }), "−5");
  assert.equal(format(0, { type: "risk" }), "Open");
});

test("comparison table exposes one sort direction and escapes names and readings", () => {
  const data = {
    title: "Comparison",
    metrics: [
      { label: "1D", max: 3 },
      { label: "5D", max: 7 },
    ],
  };
  const rows = [
    {
      id: '" onclick="x',
      label: "ABC",
      group: "<test>",
      name: "<svg>",
      values: [0.001, null],
    },
  ];
  const table = matrix(rows, data, { index: 1, order: "low" });
  assert.equal(table.match(/aria-sort=/g).length, 1);
  assert.match(table, /aria-sort="ascending"><button data-column="1"/);
  assert.match(table, /\+&lt;0.01%/);
  assert.match(table, /data-heat="missing"/);
  assert.doesNotMatch(table, /<svg>|<test>| onclick="x/);
  assert.match(
    matrix(rows, data, { index: 1, order: "za" }),
    /aria-sort="descending"><button data-column="name"/,
  );
});

test("Assets uses spot gold throughout replay and drill-down while watchlists retain GLD", async () => {
  const { assets } = await import("../src/features/heatmaps/catalog.js");
  const history = {
    XAUUSD: { currency: "USD", points },
    GLD: { currency: "USD", points: [...points].reverse() },
  };
  const map = priceMap("assets", assets, history, 1);
  const gold = map.rows.find((row) => row.name === "Gold spot");
  assert.equal(gold.id, "XAUUSD");
  assert.equal(gold.group, "Commodities");
  assert.equal(gold.values[0], relativeChange(158, 157));
  assert.ok(!map.rows.some((row) => row.id === "GLD"));
  for (const [, href] of gold.links)
    assert.equal(
      new URLSearchParams(href.split("?")[1]).get("symbol"),
      "XAUUSD",
    );
  const fund = priceMap(
    "watchlist",
    [{ symbol: "GLD", name: "SPDR Gold Shares" }],
    history,
    0,
  ).rows[0];
  assert.equal(fund.id, "GLD");
  assert.equal(fund.values[0], relativeChange(100, 101));
});

test("heatmap actions preserve the underlying listing and omit non-asset rows", () => {
  for (const [map, symbol, type] of [
    ["assets", "BTC-USD", "CRYPTOCURRENCY"],
    ["sectors", "XLK", "ETF"],
    ["assets", "XAUUSD", "OTHER"],
  ]) {
    const data = priceMap(map, [{ symbol, name: "Sample" }], {}, 0);
    const row = data.rows[0];
    assert.equal(row.asset.assetType, type);
    const html = inspector(row, data.metrics, 0);
    assert.match(html, /data-save-asset="portfolio"/);
    assert.match(html, /data-save-asset="watchlist"/);
    assert.doesNotMatch(
      inspector({ ...row, asset: null }, data.metrics, 0),
      /data-save-asset/,
    );
  }
  const personal = personalMap({ holdings: [holding] }, {}, false);
  assert.equal(personal.rows[0].asset.symbol, "AAA");
  assert.notEqual(personal.rows[0].asset.symbol, personal.rows[0].id);
});

test("Euribor tiles show a monthly period and retain the outage warning", () => {
  const item = {
    id: "EURIBOR3M",
    unit: "%",
    status: "stale",
    points: [{ date: "2026-11-01", value: 2.79 }],
  };
  const tile = macroMap({ indicators: [item] }).rows[0];
  assert.match(tile.detail, /Nov 2026 average · Stale$/);
  assert.ok(tile.stale);
});
