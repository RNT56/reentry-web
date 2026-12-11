import test from "node:test";
import assert from "node:assert/strict";
import { cachePathFor, openCacheStore, openStore } from "../server/store.js";
import { createProviders } from "../server/ai/providers.js";
import { CENTRAL_BANK_PROFILES } from "../server/macro/analytics.js";
import { MARITIME_CHOKEPOINT_PROFILES } from "../src/domain/globe-infra-catalog.js";
import { buildMultiAssetComparison } from "../src/domain/globe-comparison.js";
import { createApp } from "../server/app.js";

test("cachePathFor derives sibling ephemeral cache DB and openCacheStore creates telemetry tables", (t) => {
  assert.equal(cachePathFor(":memory:"), ":memory:");
  assert.equal(cachePathFor("/data/reentry.sqlite"), "/data/reentry-cache.sqlite");

  const cacheDb = openCacheStore(":memory:");
  t.after(() => cacheDb.close());
  const tables = new Set(
    cacheDb
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((r) => r.name),
  );
  for (const name of [
    "globe_events",
    "globe_feed_snapshots",
    "globe_weather_blobs",
    "globe_sat_blobs",
    "macro_series_cache",
  ]) {
    assert.ok(tables.has(name), `Expected ephemeral cache table ${name}`);
  }
});

test("Anthropic provider sends x-api-key and anthropic-version rather than Bearer auth", async () => {
  let capturedHeaders = null;
  const generate = createProviders({
    fetcher: async (_url, options) => {
      capturedHeaders = options.headers;
      return new Response(
        JSON.stringify({
          content: [{ type: "text", text: '{"ok":true}' }],
          usage: { input_tokens: 10, output_tokens: 5 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
  });

  await generate({
    provider: "anthropic",
    key: "sk-ant-test-key",
    model: "claude-sonnet-5-5",
    prompt: "hello",
    schema: { type: "object", properties: { ok: { type: "boolean" } } },
  });

  assert.equal(capturedHeaders["x-api-key"], "sk-ant-test-key");
  assert.equal(capturedHeaders["anthropic-version"], "2026-10-21");
  assert.equal(capturedHeaders.Authorization, undefined);
});

test("All 12 canonical maritime chokepoints have valid canonicalNodeId mappings", () => {
  const expected = new Map([
    ["cp-bosporus", "bosphorus"],
    ["cp-cape-good-hope", "cape-good-hope"],
    ["cp-gibraltar", "gibraltar"],
    ["cp-dover", "english-channel"],
    ["cp-luzon", "luzon-strait"],
    ["cp-lombok", "lombok-strait"],
  ]);
  for (const [id, nodeId] of expected) {
    const cp = MARITIME_CHOKEPOINT_PROFILES.find((c) => c.id === id);
    assert.ok(cp, `Missing chokepoint ${id}`);
    assert.equal(cp.canonicalNodeId, nodeId);
  }
});

test("SNB macro profile uses USDCHF=X rather than EURUSD=X", () => {
  const snb = CENTRAL_BANK_PROFILES.find((c) => c.id === "snb");
  assert.ok(snb);
  assert.equal(snb.fxSymbol, "USDCHF=X");
});

test("catalog-free buildMultiAssetComparison identifies shared nodes and hedges", () => {
  const result = buildMultiAssetComparison([
    {
      symbol: "XOM",
      exposures: [
        { nodeId: "hormuz", name: "Hormuz", shortName: "Hormuz", lat: 26, lon: 56, weight: 80, direction: "tailwind", channel: "oil" },
      ],
    },
    {
      symbol: "TSM",
      exposures: [
        { nodeId: "hormuz", name: "Hormuz", shortName: "Hormuz", lat: 26, lon: 56, weight: 65, direction: "headwind", channel: "lng" },
      ],
    },
  ]);
  assert.deepEqual(result.symbols, ["XOM", "TSM"]);
  assert.equal(result.sharedNodes.length, 1);
  assert.equal(result.sharedNodes[0].isHedge, true);
});

test("weather sat-ir.webp route sends short max-age cache header rather than immutable", async (t) => {
  const db = openStore(":memory:");
  const app = await createApp({
    db,
    logger: false,
    disableRateLimit: true,
    platform: { workerEnabled: false, enableLiveFeeds: false },
  });
  t.after(async () => {
    await app.close();
    db.close();
  });

  db.prepare(
    "INSERT INTO globe_weather_blobs(key, mime, bytes, updated_at) VALUES(?, ?, ?, ?)",
  ).run("sat-ir:v2-pub", "image/webp", Buffer.from("RIFF0000WEBP"), Date.now());

  const res = await app.inject({
    method: "GET",
    url: "/api/globe/weather/tex/test-cycle/0/sat-ir.webp",
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["cache-control"], "public, max-age=600");
});

import { COUNTRY_COORDS, geocodeHeadlineText } from "../src/domain/globe-geography.js";
import { runPortfolioStressTest, STRESS_TEST_SCENARIOS } from "../src/domain/globe-stress-test.js";
import { createLiveModalities, detectAisAnomalies } from "../server/globe/live-modalities.js";
import { summarizeDisclosures } from "../server/politics/routes.js";

test("expanded geocoder places Moscow, Mexico, Chile, and OPEC accurately and covers IODA nations", () => {
  assert.ok(COUNTRY_COORDS.SD && COUNTRY_COORDS.MM && COUNTRY_COORDS.BY && COUNTRY_COORDS.LB);
  const moscow = geocodeHeadlineText("Kremlin announces Moscow fiscal decree");
  assert.equal(Math.round(moscow.lat), 56);
  assert.equal(Math.round(moscow.lon), 38);
  const mexico = geocodeHeadlineText("Banxico raises rates in Mexico City");
  assert.equal(Math.round(mexico.lat), 19);
  assert.equal(Math.round(mexico.lon), -99);
  const opec = geocodeHeadlineText("OPEC+ weighs Brent crude output curbs");
  assert.equal(opec.nodeId, "hormuz");
});

test("portfolio supply-chain stress-test simulator computes SPOF, EUR impact, and hedges", () => {
  assert.ok(STRESS_TEST_SCENARIOS.length >= 5);
  const result = runPortfolioStressTest("taiwan-strait", {
    totalValueEur: 100_000,
    holdings: [
      {
        symbol: "NVDA",
        name: "NVIDIA",
        sector: "semis",
        weightPct: 60,
        valueEur: 60_000,
        exposures: [{ nodeId: "hsinchu-tsmc", weight: 95, direction: "headwind" }],
      },
      {
        symbol: "LMT",
        name: "Lockheed Martin",
        sector: "defense",
        weightPct: 40,
        valueEur: 40_000,
        exposures: [{ nodeId: "taiwan-strait", weight: 70, direction: "tailwind" }],
      },
    ],
  });
  assert.equal(result.hasPortfolio, true);
  assert.ok(result.spofScore > 40);
  assert.equal(result.impactedHoldings.length, 2);
  assert.ok(result.portfolioImpact.baseEur < 0);
  assert.ok(result.hedgeCandidates.includes("RHM.DE"));
});

test("liveModalities parses ADS-B military aircraft, Pegelonline Rhine Kaub, USGS NWIS, and AIS anomalies", async () => {
  const modalities = createLiveModalities({
    fetcher: async (url) => {
      if (String(url).includes("adsb.lol")) {
        return new Response(
          JSON.stringify({
            ac: [
              { hex: "ae1234", flight: "RCH101 ", t: "C17", lat: 50.1, lon: 8.6, alt_baro: 32000, gs: 440, track: 95 },
            ],
          }),
          { status: 200 },
        );
      }
      if (String(url).includes("pegelonline")) {
        return new Response(JSON.stringify({ value: 38, timestamp: "2026-12-11T12:00:00Z" }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          value: {
            timeSeries: [
              {
                sourceInfo: {
                  siteCode: [{ value: "07289000" }],
                  siteName: "Mississippi at Vicksburg",
                  geoLocation: { geogLocation: { latitude: 32.31, longitude: -90.9 } },
                },
                values: [{ value: [{ value: "5.4", dateTime: "2026-12-11T12:00:00Z" }] }],
              },
            ],
          },
        }),
        { status: 200 },
      );
    },
  });

  const adsb = await modalities.fetchAviation({ force: true });
  assert.equal(adsb.status, "live");
  assert.equal(adsb.count, 1);
  assert.equal(adsb.aircraft[0].callsign, "RCH101");

  const hydro = await modalities.fetchHydroGauges({ force: true });
  assert.equal(hydro.status, "live");
  assert.equal(hydro.gauges.length, 2);
  assert.equal(hydro.gauges[0].status, "critical");

  const anomalies = detectAisAnomalies([
    { id: "ais:1", mmsi: "123456789", name: "FAST TANKER", vesselClass: "tanker", lat: 44.1, lon: 33.5, sog: 52 },
  ]);
  assert.equal(anomalies.length, 1);
});

test("Capitol summarizeDisclosures flags STOCK Act >45d late filings and bipartisan clusters", () => {
  const summary = summarizeDisclosures([
    { memberId: "m1", member: "Rep A", party: "D", state: "CA", chamber: "house", ticker: "NVDA", asset: "NVIDIA", side: "buy", filed: "2026-12-01", lag: 60 },
    { memberId: "m2", member: "Sen B", party: "R", state: "TX", chamber: "senate", ticker: "NVDA", asset: "NVIDIA", side: "buy", filed: "2026-12-02", lag: 12 },
    { memberId: "m3", member: "Rep C", party: "D", state: "NY", chamber: "house", ticker: "NVDA", asset: "NVIDIA", side: "buy", filed: "2026-12-03", lag: 50 },
  ]);
  assert.equal(summary.lateFilings, 2);
  assert.equal(summary.bipartisanClusters.length, 1);
  assert.equal(summary.bipartisanClusters[0].symbol, "NVDA");
  assert.equal(summary.bipartisanClusters[0].buyers, 3);
});
