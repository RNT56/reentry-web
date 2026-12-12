import test from "node:test";
import assert from "node:assert/strict";
import {
  commodityProvider,
  copperPrices,
  oilPrices,
  metalPrices,
} from "../server/market/commodities.js";
import { createMarketService } from "../server/market/service.js";
import { commodities } from "../src/domain/commodities.js";
import { assets } from "../src/features/heatmaps/catalog.js";
import { priceMap } from "../src/features/heatmaps/data.js";

const time = Date.parse("2026-02-05T13:00Z") / 1000;
const data = {
  metal: "XAU",
  currency: "USD",
  weight_unit: "oz",
  _embedded: {
    items: [
      { date: "2026-02-03", weight_unit: "oz", close: 10 },
      { date: "2026-02-04", weight_unit: "oz", close: 11 },
      { date: "2026-02-05", weight_unit: "oz", close: 12 },
    ],
  },
};
function feed(closed = 0, stamp = time) {
  const calls = [];
  const provider = commodityProvider({
    now: () => time,
    fetcher: async (url) => {
      calls.push(url);
      return Response.json(
        url.includes("historical-")
          ? data
          : {
              ...data,
              _embedded: {
                markets_closed: closed,
                items: [
                  {
                    date: new Date(stamp * 1000).toISOString(),
                    weight_unit: "oz",
                    mid: 14,
                  },
                ],
              },
            },
      );
    },
  });
  return { provider, calls };
}

test("metals use fresh spot midpoints once per session and share the daily feed across views", async () => {
  const { provider, calls } = feed();
  const [h, q] = await Promise.all([
    provider.history("XAUUSD", "3mo"),
    provider.quote("XAUUSD"),
  ]);
  assert.equal(calls.length, 2);
  assert.deepEqual(
    h.points.map((p) => p.price),
    [10, 11, 14],
  );
  assert.equal(q.previousClose, 11);
  assert.equal(q.price, 14);
  assert.equal(q.unit, "troy oz");
  assert.equal((await provider.history("XAUUSD", "5y")).points.length, 1);
  const earlier = await provider.history("XAUUSD", "1mo", {
    from: time - 86400 * 4,
    to: time - 86400,
    floor: 0,
  });
  assert.deepEqual(
    earlier.points.map((p) => p.price),
    [10, 11],
  );
});
test("closed, stale and future metal ticks leave daily closes intact", async () => {
  for (const { provider } of [
    feed(1),
    feed(0, time - 7200),
    feed(0, time + 60),
  ]) {
    assert.equal((await provider.quote("XAUUSD")).price, 12);
  }
  for (const change of [
    { currency: "EUR" },
    { weight_unit: "kg" },
    { metal: "XAG" },
  ])
    assert.throws(() => metalPrices({ ...data, ...change }, "XAU"));
});
test("oil spot data preserves missing weekdays and copper uses the cash column", () => {
  const html =
    "WTI Spot Price FOB (Dollars per Barrel)<tr><td>2026 Feb- 2 to Feb- 6</td><td>52</td><td></td><td>54</td><td>NA</td><td>56</td></tr>";
  const points = oilPrices(html, "WTI-SPOT");
  assert.deepEqual(
    points.map((p) => new Date(p.time * 1000).getUTCDate()),
    [2, 4, 6],
  );
  assert.throws(() => oilPrices(html, "BRENT-SPOT"));
  const copper =
    "<th>date</th><th>LME Copper Cash-Settlement</th><td>05. February 2026</td><td>10,050.50</td><td>11,000.00</td>";
  assert.equal(copperPrices(copper, 2026)[0].price, 10050.5);
  assert.throws(() =>
    copperPrices(copper.replace("Cash-Settlement", "3-month"), 2026),
  );
});
test("spot instruments share identifiers across search, market history and heatmap drill-down", async () => {
  const service = createMarketService({
    provider: {
      search: async () => [],
      quote: async (symbol) => ({ symbol, price: 0.9, currency: "EUR" }),
    },
    spots: feed().provider,
  });
  assert.equal((await service.search("XAU/USD")).results[0].symbol, "XAUUSD");
  const q = await service.quote("XAUUSD");
  assert.equal(q.originalPrice, 14);
  assert.equal(q.price, 12.6);
  assert.match(q.source, /GoldBroker/);
  const rows = priceMap("assets", assets, {}, 0).rows;
  for (const spec of commodities) {
    const item = rows.find((r) => r.id === spec.symbol);
    assert.equal(item.name, spec.name);
    assert.equal(
      (await service.search(spec.name.split(" ")[0])).results[0].symbol,
      spec.symbol,
    );
    for (const [, href] of item.links)
      assert.equal(
        new URLSearchParams(href.split("?")[1]).get("symbol"),
        spec.symbol,
      );
  }
  assert.equal(
    rows.some((r) => ["GLD", "SLV", "GC=F", "USO"].includes(r.id)),
    false,
  );
});
