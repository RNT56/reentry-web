import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore, emptyPortfolio } from "../server/store.js";
import { createApp } from "../server/app.js";
import {
  geocodeHeadlineText,
  haversineKm,
  inferListingLocation,
  isValidRealCoord,
  coordinatesForGeography,
} from "../src/domain/globe-geography.js";
import { createIntelFeeds } from "../server/globe/intel-feeds.js";
import {
  buildPortfolioGlobalConstellation,
  buildMultiAssetComparison,
  buildStockGlobalProfile,
} from "../src/domain/globe-simulation.js";
import {
  buildUpcomingMacroCatalysts,
  CLOUD_AI_REGIONS,
  ENERGY_LNG_TERMINALS,
  FAB_MINERAL_HUBS,
  GLOBE_NODES,
  GLOBE_CORRIDORS,
  HOTSPOT_MARKET_PROXIES,
  STRATEGIC_PIPELINES,
  SUBSEA_CABLES,
  SUBSEA_LANDING_HUBS,
} from "../src/domain/globe-catalog.js";
import {
  CONFLICT_ARCS,
  CONFLICT_THEATERS,
  extractMentionedNations,
} from "../src/domain/globe-conflicts-catalog.js";
import { createGlobeEventStore } from "../server/globe/event-store.js";
import { validateHistoryInput } from "../src/domain/market-history.js";
import { parseRoute } from "../src/app/router.js";
import { globeLoadingSkeleton } from "../src/shared/globe-skeleton.js";
import {
  renderMaritimeFlagSvg,
  resolveVesselFlag,
} from "../src/shared/maritime-flags.js";
import {
  advanceVesselSpherical,
  computeFlyToDistance,
  GLOBE_MAX_CAM_DIST,
  GLOBE_MIN_CAM_DIST,
  isStationaryNavStatus,
} from "../src/features/globe/engine.js";
import {
  computeHoverPlacement,
  renderDetailModal,
  renderHoverCardContent,
} from "../src/features/globe/hud.js";
import {
  computeHorizonVisibility,
  computeTerrainReliefBlend,
  decodeTerrariumHeight,
  sampleElevationGridBilinear,
} from "../src/features/globe/terrain-conflicts.js";

test("globe route parses cleanly in workspace router", () => {
  assert.equal(parseRoute("#/globe").page, "globe");
  assert.equal(parseRoute("#/globe?symbol=NVDA").page, "globe");
});

test("geography helpers resolve exchange locations, journal regions, and headline keywords", () => {
  assert.equal(inferListingLocation("SAP.DE").code, "DE");
  assert.equal(inferListingLocation("VOD.L").code, "GB");
  assert.equal(inferListingLocation("NVDA").code, "US");
  assert.equal(
    geocodeHeadlineText("Tankers halt near Strait of Hormuz amid Iran tensions")
      ?.nodeId,
    "hormuz",
  );
  assert.equal(
    geocodeHeadlineText("Ukraine Black Sea grain corridor shipments rise")
      ?.nodeId,
    "ukraine-black-sea",
  );
  const geo = coordinatesForGeography({ countries: ["TW"], regions: ["asia"] });
  assert.equal(geo.code, "TW");
  assert.ok(Number.isFinite(geo.lat) && Number.isFinite(geo.lon));
});

test("stock global exposure correlates CYBINT, GEOINT proximity, HUMINT journal, OSINT news, and Capitol FININT", () => {
  const profile = buildStockGlobalProfile({
    symbol: "NVDA",
    name: "NVIDIA Corporation",
    sources: [
      {
        kind: "headline",
        title: "TSMC expands Hsinchu packaging capacity amid Taiwan Strait drills",
        url: "https://example.com/tsmc",
        content: "Taiwan foundry expansion",
      },
    ],
    journalArticles: [
      {
        id: "rev-1",
        slug: "nvda-global",
        title: "Semiconductor Chokepoints",
        geography: { countries: ["TW"], regions: ["asia"] },
      },
    ],
    politicalDisclosures: [
      { member: "Rep. Example", side: "buy", date: "2026-10-01" },
    ],
    cyberAlerts: [
      {
        id: "cisa:CVE-2026-9999",
        cveId: "CVE-2026-9999",
        vendor: "NVIDIA",
        product: "GPU Driver",
        symbol: "NVDA",
        headline: "NVIDIA driver privilege escalation",
        lat: 37.37,
        lon: -122.04,
        place: "Santa Clara, US",
        ransomware: true,
        url: "https://nvd.nist.gov/vuln/detail/CVE-2026-9999",
      },
    ],
    geointAlerts: [
      {
        id: "usgs:tw1",
        intType: "GEOINT",
        name: "Hualien, Taiwan",
        headline: "Magnitude 5.8 earthquake near Hsinchu",
        lat: 24.1,
        lon: 121.6,
        severity: "elevated",
        provenance: "USGS Seismic Network",
      },
    ],
  });

  assert.equal(profile.symbol, "NVDA");
  assert.equal(profile.sector, "semis");
  assert.ok(profile.exposures.length >= 6);
  assert.equal(profile.arcs.length, profile.exposures.length);
  assert.ok(profile.liveSignalCount >= 4);
  assert.ok(profile.exposures.some((e) => e.id === "cybint-CVE-2026-9999"));
  assert.ok(
    profile.exposures.some(
      (e) => e.id === "hsinchu-tsmc" && e.geointRefs.length === 1,
    ),
  );
  assert.ok(
    profile.exposures.some(
      (e) => e.id === "us-tariff-corridor" && e.disclosures.length === 1,
    ),
  );
});

test("portfolio constellation weights holdings, clusters colocated hubs, maps global ETFs, and identifies compare hedges", () => {
  const pf = buildPortfolioGlobalConstellation({
    holdings: [
      { symbol: "NVDA", name: "NVIDIA Corp", valueEur: 5000 },
      { symbol: "AAPL", name: "Apple Inc", valueEur: 3000 },
      { symbol: "ASML", name: "ASML Holding NV", valueEur: 2500 },
      { symbol: "XOM", name: "Exxon Mobil", valueEur: 2000 },
      { symbol: "VWCE.DE", name: "Vanguard FTSE All-World ETF", valueEur: 2500 },
    ],
  });

  assert.equal(pf.holdingCount, 5);
  // NVDA & AAPL are colocated in Silicon Valley -> clustered into one hub!
  assert.ok(pf.holdingHubs.some((hub) => hub.members.length === 2));
  assert.ok(pf.portfolioByNodeId["hsinchu-tsmc"].totalWeightPct > 50);
  assert.ok(pf.holdings.find((h) => h.symbol === "VWCE.DE").isEtf);
  // ASML ADR resolves to Veldhoven, NL -> Europe regional weight > 15%
  assert.ok(
    (pf.regionalWeights.find((r) => r.region === "Europe")?.pct || 0) >= 15,
  );

  const cmp = buildMultiAssetComparison([
    buildStockGlobalProfile({ symbol: "NVDA", name: "NVIDIA" }),
    buildStockGlobalProfile({ symbol: "XOM", name: "Exxon Mobil" }),
    buildStockGlobalProfile({ symbol: "RHM.DE", name: "Rheinmetall" }),
  ]);
  assert.equal(cmp.symbols.length, 3);
  assert.ok(cmp.sharedNodes.some((n) => n.isHedge));
  assert.ok(SUBSEA_CABLES.length >= 4);
});

test("globe API serves public global intel without account and isolates portfolio data to signed-in users", async () => {
  const db = openStore(":memory:");
  const fakeMarket = {
    source: "fake",
    async search(q) {
      return {
        results: [
          { symbol: "NVDA", name: "NVIDIA Corp", exchange: "NMS", query: q },
        ],
      };
    },
    async quote(sym) {
      return {
        symbol: sym,
        price: 185.5,
        currency: "USD",
        time: Math.floor(Date.now() / 1000),
        exchange: "NMS",
      };
    },
    history(sym, range) {
      validateHistoryInput(sym, range);
      return Promise.resolve({
        symbol: sym,
        points: [
          { time: 1700000000, price: 140 },
          { time: 1710000000, price: 185.5 },
        ],
      });
    },
  };
  const fakeMacro = {
    async snapshot() {
      return {
        fetchedAt: Date.now(),
        provider: "FRED",
        indicators: [
          {
            id: "DCOILBRENTEU",
            label: "Brent crude",
            unit: "USD / barrel",
            latest: { value: 78.4, date: "2026-12-01" },
            change: 1.25,
            points: [{ value: 75.1 }, { value: 77.15 }, { value: 78.4 }],
          },
          {
            id: "VIXCLS",
            label: "VIX",
            unit: "index",
            latest: { value: 15.8, date: "2026-12-01" },
            change: -0.4,
            points: [{ value: 16.2 }, { value: 15.8 }],
          },
        ],
      };
    },
  };

  const app = await createApp({
    db,
    origin: "http://localhost:4173",
    logger: false,
    disableRateLimit: true,
    marketService: fakeMarket,
    platform: {
      startWorker: false,
      workerEnabled: false,
      macro: fakeMacro,
      enableLiveFeeds: false,
    },
  });

  try {
    // Public entry route /globe redirects cleanly into the guest Globe view
    const publicRedirect = await app.inject({
      method: "GET",
      url: "/globe?symbol=NVDA",
    });
    assert.equal(publicRedirect.statusCode, 302);
    assert.equal(publicRedirect.headers.location, "/#/globe?symbol=NVDA");

    // Unauthenticated visitors get full global intel, search, stock focus & history — zero portfolio data
    const guestOverviewRes = await app.inject({
      method: "GET",
      url: "/api/globe/overview",
    });
    assert.equal(guestOverviewRes.statusCode, 200);
    const guestOverview = guestOverviewRes.json();
    assert.equal(guestOverview.authenticated, false);
    assert.equal(guestOverview.portfolio.holdingCount, 0);
    assert.deepEqual(guestOverview.trackedStocks, []);
    assert.equal(guestOverview.nodes.length, GLOBE_NODES.length);
    assert.ok(guestOverview.dcFacilities.length >= 35);
    assert.ok(guestOverview.peeringMeta.dcCount >= 35);
    assert.ok(guestOverview.nodes.some((n) => n.id === "china-bri-khorgos"));
    assert.ok(guestOverview.nodes.some((n) => n.id === "russia-arctic-nsr"));
    assert.ok(guestOverview.nodes.some((n) => n.id === "russia-baltic-ustluga"));
    assert.ok(guestOverview.cloudRegions.some((r) => r.id === "ai-china-guian"));
    assert.ok(guestOverview.cloudRegions.some((r) => r.id === "cloud-russia-moscow"));
    assert.ok(Array.isArray(guestOverview.vessels));
    assert.ok(guestOverview.refineries.length >= 100);
    assert.ok(guestOverview.refineriesMeta.oilCount >= 45);
    assert.ok(guestOverview.refineriesMeta.gasCount >= 20);
    assert.ok(guestOverview.refineriesMeta.reeCount >= 14);
    assert.ok(guestOverview.refineriesMeta.metalsCount >= 16);
    assert.equal(guestOverview.macro.brent.value, 78.4);

    const guestVesselRes = await app.inject({
      method: "GET",
      url: "/api/globe/entity/vessel/273253130",
    });
    assert.equal(guestVesselRes.statusCode, 200);
    assert.equal(guestVesselRes.json().kind, "vessel");

    const guestStockRes = await app.inject({
      method: "GET",
      url: "/api/globe/stock/NVDA",
    });
    assert.equal(guestStockRes.statusCode, 200);
    const guestStock = guestStockRes.json();
    assert.equal(guestStock.symbol, "NVDA");
    assert.equal(guestStock.ownership.status, "external");

    const guestSearchRes = await app.inject({
      method: "GET",
      url: "/api/globe/search?q=hormuz",
    });
    assert.equal(guestSearchRes.statusCode, 200);
    assert.ok(guestSearchRes.json().nodes.some((n) => n.id === "hormuz"));

    const guestHistRes = await app.inject({
      method: "GET",
      url: "/api/globe/history?days=30",
    });
    assert.equal(guestHistRes.statusCode, 200);

    // Authenticated user gets their own portfolio mapped, strictly isolated from guest view
    const reg = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      headers: {
        origin: "http://localhost:4173",
        "x-reentry-request": "1",
        "content-type": "application/json",
      },
      payload: { username: "globeuser", password: "StrongPassword123!" },
    });
    assert.equal(reg.statusCode, 200);
    const cookie = reg.headers["set-cookie"];

    const savePortfolioRes = await app.inject({
      method: "PUT",
      url: "/api/portfolio",
      headers: {
        cookie,
        origin: "http://localhost:4173",
        "x-reentry-request": "1",
        "content-type": "application/json",
      },
      payload: {
        revision: 0,
        state: {
          ...emptyPortfolio(),
          holdings: [
            {
              id: "h-aapl",
              symbol: "AAPL",
              name: "Apple Inc.",
              broker: "Trade Republic",
              currency: "USD",
              lots: [
                { id: "lot-1", qty: 10, price: 200, fee: 1, date: "2026-01-01" },
              ],
            },
          ],
        },
      },
    });
    assert.equal(savePortfolioRes.statusCode, 200);

    const overviewRes = await app.inject({
      method: "GET",
      url: "/api/globe/overview",
      headers: { cookie },
    });
    assert.equal(overviewRes.statusCode, 200);
    const overview = overviewRes.json();
    assert.equal(overview.authenticated, true);
    assert.equal(overview.portfolio.holdingCount, 1);
    assert.equal(overview.portfolio.holdings[0].symbol, "AAPL");

    // Confirm unauthenticated overview STILL leaks zero portfolio holdings
    const guestCheckRes = await app.inject({
      method: "GET",
      url: "/api/globe/overview",
    });
    assert.equal(guestCheckRes.statusCode, 200);
    assert.equal(guestCheckRes.json().authenticated, false);
    assert.equal(guestCheckRes.json().portfolio.holdingCount, 0);
    assert.equal(overview.nodes.length, GLOBE_NODES.length);
    assert.equal(overview.corridors.length, GLOBE_CORRIDORS.length);
    assert.equal(overview.subseaLandings.length, SUBSEA_LANDING_HUBS.length);
    assert.ok(overview.subseaLandings.length >= 30);
    assert.ok(overview.subseaMeta && overview.subseaMeta.landingsCount >= 30);
    assert.ok(overview.flagshipCables && overview.flagshipCables.length >= 24);
    assert.ok(Array.isArray(overview.maritimeChokepoints) && overview.maritimeChokepoints.length >= 28);
    assert.ok(overview.maritimeChokepoints.every((c) => Array.isArray(c.commodities) && c.commodities.length >= 3));
    assert.ok(overview.nodes.find((n) => n.id === "suez")?.chokepointTransit?.commodities?.length >= 3);
    assert.ok("chokepoints" in overview.feeds);
    assert.equal(overview.energyTerminals.length, ENERGY_LNG_TERMINALS.length);
    assert.ok(overview.energyTerminals.length >= 36);
    assert.equal(overview.pipelines.length, STRATEGIC_PIPELINES.length);
    assert.ok(overview.pipelines.length >= 33);
    assert.ok(overview.pipelines.some((p) => p.commodity === "oil"));
    assert.ok(overview.pipelines.some((p) => p.commodity === "gas"));
    assert.ok(overview.pipelines.some((p) => p.commodity === "power"));
    assert.ok(overview.pipelines.every((p) => p.operator && p.spec && p.route));
    assert.ok(Array.isArray(overview.gieLngTerminals));
    assert.ok(Array.isArray(overview.gieStorageFacilities));

    // On-demand entity endpoint validates inputs cleanly
    const badKind = await app.inject({ method: "GET", url: "/api/globe/entity/bad/1" });
    assert.equal(badKind.statusCode, 400);
    const badDc = await app.inject({ method: "GET", url: "/api/globe/entity/dc/not-a-num" });
    assert.equal(badDc.statusCode, 400);
    const okEntity = await app.inject({ method: "GET", url: "/api/globe/entity/cable/2africa" });
    assert.equal(okEntity.statusCode, 200);
    assert.equal(okEntity.json().kind, "cable");

    // Dedicated lightweight live AIS vessels endpoint works without account
    const vesselsRes = await app.inject({ method: "GET", url: "/api/globe/vessels" });
    assert.equal(vesselsRes.statusCode, 200);
    const vesselsPayload = vesselsRes.json();
    assert.ok(Array.isArray(vesselsPayload.vessels));
    assert.ok(vesselsPayload.vesselsMeta && typeof vesselsPayload.vesselsMeta === "object");
    assert.equal(overview.fabMinerals.length, FAB_MINERAL_HUBS.length);
    assert.ok(overview.fabMinerals.length >= 65);
    assert.ok(overview.fabMineralsMeta && overview.fabMineralsMeta.fabCount >= 35);
    assert.ok(overview.fabMineralsMeta.batteryCount >= 14);
    assert.ok(overview.fabMineralsMeta.reeUraniumCount >= 15);
    assert.ok("mining" in overview.feeds);
    assert.equal(overview.cloudRegions.length, CLOUD_AI_REGIONS.length);
    assert.ok(overview.cloudRegions.length >= 42);
    assert.ok(
      overview.cloudRegions.filter((r) => r.isAiSupercluster && r.powerGw > 0)
        .length >= 11,
    );
    assert.ok(overview.euGas && typeof overview.euGas === "object");
    assert.ok(overview.powerGrids && typeof overview.powerGrids === "object");
    assert.ok(overview.peeringMeta && typeof overview.peeringMeta === "object");
    assert.ok(overview.providerHealth && typeof overview.providerHealth === "object");
    assert.ok("subsea" in overview.feeds);
    assert.ok("euGas" in overview.feeds);
    assert.ok("peering" in overview.feeds);
    assert.ok("powerGrids" in overview.feeds);
    assert.ok(overview.macroCatalysts.length >= 6);
    assert.equal(overview.macro.brent.value, 78.4);
    assert.equal(overview.feeds.fred, "live");
    assert.equal(overview.scenarios, undefined);

    // SQLite 90-day event archive & feed snapshot persistence
    const store = createGlobeEventStore(db);
    store.saveFeedSnapshot("policy", { status: "live", items: [{ id: "fr:1" }] }, "live");
    const snaps = store.loadFeedSnapshots();
    assert.equal(snaps.policy.status, "live");
    store.recordEvents([
      {
        id: "test-ev-1",
        type: "policy",
        intType: "FININT",
        severity: "elevated",
        name: "Section 301 Semiconductor Tariff Notice",
        lat: 38.89,
        lon: -77.04,
        publishedAt: Date.now() - 3_600_000,
      },
    ]);
    const histRes = await app.inject({
      method: "GET",
      url: "/api/globe/history?days=30",
      headers: { cookie },
    });
    assert.equal(histRes.statusCode, 200);
    const hist = histRes.json();
    assert.ok(hist.events.some((e) => e.id === "test-ev-1"));
    assert.ok(hist.buckets.length >= 1);
    assert.ok(buildUpcomingMacroCatalysts().length >= 6);

    const stockRes = await app.inject({
      method: "GET",
      url: "/api/globe/stock/NVDA",
      headers: { cookie },
    });
    assert.equal(stockRes.statusCode, 200);
    const stock = stockRes.json();
    assert.equal(stock.symbol, "NVDA");
    assert.equal(stock.quote.price, 185.5);

    const searchRes = await app.inject({
      method: "GET",
      url: "/api/globe/search?q=hormuz",
      headers: { cookie },
    });
    assert.equal(searchRes.statusCode, 200);
    const found = searchRes.json();
    assert.ok(found.nodes.some((n) => n.id === "hormuz"));

    const subseaSearch = await app.inject({
      method: "GET",
      url: "/api/globe/search?q=marseille",
      headers: { cookie },
    });
    assert.equal(subseaSearch.statusCode, 200);
    assert.ok(
      subseaSearch.json().nodes.some((n) => n.id === "land-marseille"),
    );

    const aiSearch = await app.inject({
      method: "GET",
      url: "/api/globe/search?q=stargate",
      headers: { cookie },
    });
    assert.equal(aiSearch.statusCode, 200);
    assert.ok(
      aiSearch.json().nodes.some((n) => n.id === "ai-stargate-abilene"),
    );

    const conflictSearch = await app.inject({
      method: "GET",
      url: "/api/globe/search?q=sudan",
      headers: { cookie },
    });
    assert.equal(conflictSearch.statusCode, 200);
    assert.ok(
      conflictSearch.json().nodes.some((n) => n.id === "conflict:sudan-civil-war"),
    );

    const badTile = await app.inject({
      method: "GET",
      url: "/api/globe/terrain-tile/1/0/0",
    });
    assert.equal(badTile.statusCode, 400);

    const outOfBoundsTile = await app.inject({
      method: "GET",
      url: "/api/globe/terrain-tile/4/99/0",
    });
    assert.equal(outOfBoundsTile.statusCode, 400);

    const badLayerTile = await app.inject({
      method: "GET",
      url: "/api/globe/terrain-tile/unknown/5/10/10",
    });
    assert.equal(badLayerTile.statusCode, 400);

    const offlineHydroTile = await app.inject({
      method: "GET",
      url: "/api/globe/terrain-tile/hydro/6/33/22",
    });
    assert.equal(offlineHydroTile.statusCode, 503);

    const badHydroZoom = await app.inject({
      method: "GET",
      url: "/api/globe/terrain-tile/hydro/2/0/0",
    });
    assert.equal(badHydroZoom.statusCode, 400);
  } finally {
    await app.close();
  }
});

test("global conflicts catalog and terrain assets are complete and structurally valid", async () => {
  assert.ok(CONFLICT_THEATERS.length >= 16);
  assert.ok(CONFLICT_ARCS.length >= 6);
  const validRoles = new Set(["belligerent", "deployed", "material_support", "diplomatic"]);
  for (const t of CONFLICT_THEATERS) {
    assert.ok(t.id && t.name && t.terrainFactor && t.actorSources);
    assert.ok(Array.isArray(t.polygon) && t.polygon.length >= 4);
    assert.ok(Array.isArray(t.involvedNations) && t.involvedNations.length >= 2);
    for (const n of t.involvedNations) {
      assert.ok(validRoles.has(n.role), `Invalid role ${n.role} in ${t.id}`);
      assert.ok(n.detail && n.detail.length > 5);
    }
    assert.ok(Number.isFinite(t.lat) && Number.isFinite(t.lon));
  }
  const ua = CONFLICT_THEATERS.find((t) => t.id === "ukraine-russia");
  assert.ok(ua.involvedNations.length >= 40, "Ukraine-Russia should cover EU-27, NATO/G7, and Russia backers");
  assert.equal(ua.involvedNations.find((n) => n.iso === "616")?.role, "material_support");
  assert.equal(ua.involvedNations.find((n) => n.iso === "840")?.role, "material_support");
  assert.equal(ua.involvedNations.find((n) => n.iso === "156")?.role, "material_support"); // China dual-use to Russia
  assert.equal(ua.involvedNations.find((n) => n.iso === "156")?.side, "russia");
  assert.equal(ua.involvedNations.find((n) => n.iso === "364")?.side, "russia"); // Iran UAVs/missiles
  assert.equal(ua.involvedNations.find((n) => n.iso === "124")?.side, "ukraine"); // Canada
  assert.equal(ua.involvedNations.find((n) => n.iso === "392")?.side, "ukraine"); // Japan
  assert.equal(ua.involvedNations.find((n) => n.iso === "208")?.side, "ukraine"); // Denmark
  assert.equal(ua.involvedNations.find((n) => n.iso === "578")?.side, "ukraine"); // Norway
  assert.equal(ua.involvedNations.find((n) => n.iso === "036")?.side, "ukraine"); // Australia
  assert.equal(ua.involvedNations.find((n) => n.iso === "348")?.side, "ukraine"); // Hungary EU Facility nuance
  assert.equal(ua.involvedNations.find((n) => n.iso === "040")?.side, "ukraine"); // Austria neutral EU Facility
  const ht = CONFLICT_THEATERS.find((t) => t.id === "haiti-caribbean");
  assert.equal(ht.involvedNations.find((n) => n.iso === "222")?.role, "deployed"); // El Salvador
  assert.equal(ht.involvedNations.find((n) => n.iso === "320")?.role, "deployed"); // Guatemala
  assert.equal(ht.involvedNations.find((n) => n.iso === "404")?.role, "deployed"); // Kenya
  assert.equal(ht.involvedNations.find((n) => n.iso === "840")?.role, "material_support"); // US non-combat funding/logistics
  const nations = extractMentionedNations("Iran and Israel exchange strikes near Lebanon");
  assert.ok(nations.some((n) => n.iso === "364"));
  assert.ok(nations.some((n) => n.iso === "376"));
  assert.ok(nations.some((n) => n.iso === "422"));

  const { stat, readFile } = await import("node:fs/promises");
  const demStat = await stat("public/data/terrain/dem-global.png");
  assert.ok(demStat.size > 500_000);
  const imgStat = await stat("public/data/terrain/earth-imagery-global.webp");
  assert.ok(imgStat.size > 50_000);
  const hillStat = await stat("public/data/terrain/earth-hillshade-global.webp");
  assert.ok(hillStat.size > 10_000);
  const hydroAtlasStat = await stat("public/data/terrain/earth-hydro-global.png");
  assert.ok(hydroAtlasStat.size > 100_000);
  const rivers = JSON.parse(await readFile("public/data/terrain/rivers-10m.json", "utf8"));
  assert.equal(rivers.v, 2);
  assert.ok(rivers.count >= 8000);
  assert.ok(rivers.rivers.every((r) => Array.isArray(r.b) && r.b.length === 4 && r.w > 0));
  assert.ok(rivers.rivers.every((r) => !(r.r >= 9 && r.w > 0.35)), "No upstream strokeweig typos in minor streams");
  const lakes = JSON.parse(await readFile("public/data/terrain/lakes-10m.json", "utf8"));
  assert.equal(lakes.v, 2);
  assert.ok(lakes.count >= 3000);
  const totalLakeHoles = lakes.lakes.reduce(
    (sum, lk) => sum + (lk.p || []).reduce((acc, poly) => acc + Math.max(0, poly.length - 1), 0),
    0,
  );
  assert.ok(totalLakeHoles >= 200, "10m lakes must preserve real island holes (Superior, Baikal, Huron, etc.)");
  assert.ok(lakes.lakes.some((lk) => lk.n === "Lake Superior" && lk.p.some((poly) => poly.length > 5)));
  assert.ok(lakes.lakes.some((lk) => /eyre/i.test(lk.n || "") && lk.i === 1), "Ephemeral Outback salt pans flagged");
  const hydroLabels = JSON.parse(await readFile("public/data/terrain/hydro-labels.json", "utf8"));
  assert.ok(hydroLabels.count >= 500);
  assert.ok(hydroLabels.items.some((x) => x.k === "lake" && x.n === "Caspian Sea"));
  assert.ok(hydroLabels.items.some((x) => x.k === "lake" && x.n === "Lake Geneva"));
  assert.ok(hydroLabels.items.some((x) => x.k === "river" && /rhine/i.test(x.n)));
  const landforms = JSON.parse(await readFile("public/data/terrain/landforms.json", "utf8"));
  assert.ok(landforms.count >= 500);
  assert.ok(landforms.items.some((x) => x.k === "peak" && x.n === "Mount Everest"));
  assert.ok(landforms.items.some((x) => x.k === "range" && x.n === "Alps"));
  assert.ok(landforms.items.some((x) => x.k === "plain"));
});

test("globe loading skeleton and hover card placement stay accessible, clamped, and hysteresis-stable", () => {
  const html = globeLoadingSkeleton("Syncing feeds & <atlas>", 64);
  assert.match(html, /id="globe-loader"/);
  assert.match(html, /role="status"/);
  assert.match(html, /Syncing feeds &amp; &lt;atlas&gt;/);
  assert.match(html, /--gl-pct:64%/);
  assert.match(html, /globe-loader-svg/);

  // Side-flip hysteresis prevents oscillation when tracking near the viewport midpoint
  const rightPref = computeHoverPlacement(790, 420, 1440, 820, 320, {
    bottomClearance: 96,
    preferLeft: false,
  });
  assert.equal(rightPref.goLeft, false);
  assert.ok(rightPref.cardX + 352 <= 1440 - 18);

  const leftPref = computeHoverPlacement(790, 420, 1440, 820, 320, {
    bottomClearance: 96,
    preferLeft: true,
  });
  assert.equal(leftPref.goLeft, true);
  assert.ok(leftPref.cardX >= 18);

  // Near right edge with an open right-hand dossier, hover card flips left and never clips
  const withDossier = computeHoverPlacement(1020, 140, 1440, 820, 340, {
    bottomClearance: 186,
    rightClearance: 384,
    preferLeft: false,
  });
  assert.equal(withDossier.goLeft, true);
  assert.ok(withDossier.cardX >= 18);
  assert.ok(withDossier.cardX + 352 <= 1440 - 384);
  assert.ok(withDossier.cardY >= 20);
  assert.ok(withDossier.cardY + 340 <= 820 - 186);

  // Near top-left HUD brand rail, hover card clears the brand & stock chip strip
  const nearBrand = computeHoverPlacement(120, 50, 1440, 820, 260, {
    bottomClearance: 78,
  });
  assert.ok(nearBrand.cardY >= 118);
});

test("maritime vessel flags resolve from ISO/MMSI MID and render inline SVG in hover & dossier modals", () => {
  assert.deepEqual(resolveVesselFlag("PA", ""), { code: "PA", name: "Panama" });
  assert.deepEqual(resolveVesselFlag("gbr", ""), { code: "GB", name: "United Kingdom" });
  assert.deepEqual(resolveVesselFlag("", "538009876"), { code: "MH", name: "Marshall Islands" });
  assert.deepEqual(resolveVesselFlag("", "219012345"), { code: "DK", name: "Denmark" });
  assert.deepEqual(resolveVesselFlag("", "636019876"), { code: "LR", name: "Liberia" });
  assert.equal(resolveVesselFlag("", ""), null);

  const svg = renderMaritimeFlagSvg("PA", "Panama");
  assert.match(svg, /^<svg class="globe-vessel-flag" viewBox="0 0 21 15"/);
  assert.match(svg, /aria-label="Panama flag"/);

  const vesselMarker = {
    id: "ais:538009876",
    type: "vessel",
    intType: "LNG",
    name: "FLEX COURAGEOUS",
    subtitle: "LNG / Gas Carrier (MH) · 16.4 kt",
    lat: 26.2,
    lon: 56.3,
    data: {
      id: "ais:538009876",
      mmsi: "538009876",
      imo: "9825427",
      flag: "",
      callsign: "V7A2341",
      vesselClass: "lng",
      sog: 16.4,
      draught: 11.4,
      corridor: "Strait of Hormuz",
    },
  };
  const hoverHtml = renderHoverCardContent(vesselMarker);
  assert.match(hoverHtml, /<strong>Flag \/ Callsign<\/strong>/);
  assert.match(hoverHtml, /class="globe-vessel-flag"/);
  assert.match(hoverHtml, /aria-label="Marshall Islands flag"/);
  assert.match(hoverHtml, /Marshall Islands \(MH\)/);
  assert.match(hoverHtml, /V7A2341/);

  const modalHtml = renderDetailModal({
    selection: vesselMarker,
    entityDetail: { kind: "vessel", flag: "", callsign: "" },
    authenticated: false,
  });
  assert.match(modalHtml, /<strong>Flag \/ Callsign<\/strong>/);
  assert.match(modalHtml, /aria-label="Marshall Islands flag"/);
  assert.match(modalHtml, /Marshall Islands \(MH\)/);
  assert.match(modalHtml, /V7A2341/);
});

test("terrain relief blend, bilinear DEM sampling, and close-zoom horizon visibility keep surface-pinned nodes exact", () => {
  // Orbital view (>= 1.9) has zero 3D tile relief so pinned nodes stay flush with base Earth sphere
  assert.equal(computeTerrainReliefBlend(3.28), 0);
  assert.equal(computeTerrainReliefBlend(1.9), 0);
  // Smooth monotonic ramp between tile activation (1.90) and full 3D relief (1.52)
  const mid = computeTerrainReliefBlend(1.71);
  assert.ok(mid > 0.45 && mid < 0.55);
  assert.equal(computeTerrainReliefBlend(1.52), 1);
  assert.equal(computeTerrainReliefBlend(1.018), 1);

  // Terrarium RGB decoding (sea level = 128, 0, 0 -> 0m; 128 + 10 = 2560m)
  assert.equal(decodeTerrariumHeight(128, 0, 0), 0);
  assert.equal(decodeTerrariumHeight(138, 0, 0), 2560);
  assert.equal(decodeTerrariumHeight(128, 100, 128), 100.5);

  // Bilinear elevation sampling matches texel centers and interpolates smoothly between samples
  const grid = new Int16Array([
    100, 300,
    500, 900,
  ]);
  assert.equal(sampleElevationGridBilinear(grid, 2, 2, 0.25, 0.25, false), 100);
  assert.equal(sampleElevationGridBilinear(grid, 2, 2, 0.75, 0.25, false), 300);
  assert.equal(sampleElevationGridBilinear(grid, 2, 2, 0.5, 0.5, false), 450);

  // Horizon visibility stays 1.0 directly under camera at both orbital and ultra-close zoom on R = 1.0
  assert.equal(
    computeHorizonVisibility({ x: 1, y: 0, z: 0 }, { x: 3.28, y: 0, z: 0 }, 1),
    1,
  );
  assert.equal(
    computeHorizonVisibility({ x: 1, y: 0, z: 0 }, { x: 1.018, y: 0, z: 0 }, 1),
    1,
  );
  // Close-zoom slightly off-nadir point well inside viewport stays 1.0 (not prematurely faded!)
  const ang = 0.04;
  assert.equal(
    computeHorizonVisibility(
      { x: Math.cos(ang), y: Math.sin(ang), z: 0 },
      { x: 1.018, y: 0, z: 0 },
      1,
    ),
    1,
  );
  // Far-side points behind the horizon are strictly occluded at all zoom levels
  assert.equal(
    computeHorizonVisibility({ x: -1, y: 0, z: 0 }, { x: 3.28, y: 0, z: 0 }, 1),
    0,
  );
  assert.equal(
    computeHorizonVisibility({ x: 0, y: 1, z: 0 }, { x: 1.018, y: 0, z: 0 }, 1),
    0,
  );
});

test("globe sovereign macro HUD, ECB dossier formatting, FX precision, and official central bank calendars are accurate", async () => {
  const { renderDetailModal, renderInfrastructureDirectory, renderLeftHUD, renderFeedLedger } =
    await import("../src/features/globe/hud.js");

  // 1. Official 2026-2027 central bank schedule accuracy (Dec 11, 2026 -> FOMC next is Jan 27, 2027, ECB is Dec 17, 2026)
  const cats = buildUpcomingMacroCatalysts(Date.parse("2026-12-11T10:00:00Z"));
  const fomc = cats.find((c) => c.id === "cat-fomc");
  const ecb = cats.find((c) => c.id === "cat-ecb");
  const boe = cats.find((c) => c.id === "cat-boe");
  const boj = cats.find((c) => c.id === "cat-boj");
  assert.equal(new Date(fomc.scheduledAt).toISOString().slice(0, 10), "2027-01-27");
  assert.equal(new Date(ecb.scheduledAt).toISOString().slice(0, 10), "2026-12-17");
  assert.equal(new Date(boe.scheduledAt).toISOString().slice(0, 10), "2026-12-17");
  assert.equal(new Date(boj.scheduledAt).toISOString().slice(0, 10), "2026-12-18");

  // 2. Every symbol in HOTSPOT_MARKET_PROXIES and CONFLICT_THEATERS is covered by service BENCHMARK_SYMBOLS
  const { readFile } = await import("node:fs/promises");
  const svcSource = await readFile("server/globe/service.js", "utf8");
  const benchSyms = new Set([...svcSource.matchAll(/symbol:\s*"([^"]+)"/g)].map((m) => m[1]));
  for (const sym of Object.values(HOTSPOT_MARKET_PROXIES).flat()) {
    assert.ok(benchSyms.has(sym), `Missing hotspot proxy symbol ${sym} in BENCHMARK_SYMBOLS`);
  }
  for (const t of CONFLICT_THEATERS) {
    for (const sym of t.marketProxies || []) {
      assert.ok(benchSyms.has(sym), `Missing conflict proxy symbol ${sym} in BENCHMARK_SYMBOLS`);
    }
  }

  // 3. Frankfurt / ECB dossier renders exact 4-decimal FX (never "$1.1"), ECB real rate stance, and live primary ECB pills
  const sampleOverview = {
    macro: {
      brent: { value: 101.36, date: "2026-12-08", provider: "FRED", points: [98, 101.36] },
      fedFunds: { value: 3.89, date: "2026-12-09", provider: "NY Fed" },
      ecbRate: { value: 2.5, date: "2026-09-16", provider: "ECB Data Portal" },
      boeRate: { value: 4.0, date: "2026-12-10", provider: "Bank of England" },
      bojRate: { value: 1.25, date: "2026-12-08", provider: "BIS" },
      us10y: { value: 4.93, date: "2026-12-10", provider: "US Treasury" },
      eu10y: { value: 3.23, date: "2026-12-09", provider: "ECB Data Portal" },
      euCpi: { value: 3.7, date: "2026-11-01", provider: "ECB Data Portal" },
    },
    benchmarks: {
      brentFutures: { symbol: "BZ=F", label: "Brent Futures", value: 84.14, changePct: -1.4, unit: "USD" },
      eurusd: { symbol: "EURUSD=X", label: "EUR/USD", value: 1.081, changePct: 0.25, unit: "FX" },
      dax: { symbol: "^GDAXI", label: "DAX 40", value: 24938, changePct: -0.9, unit: "idx" },
      sap: { symbol: "SAP.DE", label: "SAP", value: 181.48, changePct: -1.1, unit: "EUR" },
      rhm: { symbol: "RHM.DE", label: "Rheinmetall", value: 806.7, changePct: 0.8, unit: "EUR" },
    },
    macroIndicators: [
      { id: "ECBDFR", label: "ECB deposit rate", group: "Rates", region: "Euro area", value: 2.5, unit: "%", date: "2026-09-16", provider: "ECB Data Portal", source: "https://data.ecb.europa.eu/data/datasets/FM/FM.B.U2.EUR.4F.KR.DFR.LEV", points: [2.0, 2.25, 2.5] },
      { id: "CP0000EZ19M086NEST", label: "Euro HICP inflation", group: "Prices", region: "Euro area", value: 3.7, unit: "% YoY", date: "2026-11-01", provider: "ECB Data Portal", source: "https://data.ecb.europa.eu/data/datasets/HICP/HICP.M.U2.N.000000.4D0.ANR", points: [2.1, 4.0, 3.7] },
    ],
    macroProviderHealth: {
      ecb: { status: "live", available: 13, total: 13 },
      bis: { status: "live", available: 22, total: 22 },
    },
    macroAnalytics: {
      ecbPulse: { dfr: 2.5, mrr: 2.65, mlf: 2.9, estr: 2.44, hicpHeadline: 3.7, hicpCore: 2.4, realPolicyRate: -1.2, yield10y: 3.23, gdpYoy: 1.3, balanceSheetEurTn: 5.89 },
      spreads: { fedEcbBps: 139, usEu10yBps: 170 },
      summary: { banksLive: 11, banksTracked: 11 },
      centralBankMatrix: [
        {
          id: "ecb", bank: "European Central Bank", shortName: "ECB", region: "Euro area", currency: "EUR", nodeId: "frankfurt-ecb",
          policyRate: 2.5, policyDate: "2026-09-16", policyProvider: "ECB Data Portal", lastMoveBps: 25, cycle: "Hiking",
          inflation: 3.7, inflationDate: "2026-11-01", inflationProvider: "ECB Data Portal", targetPct: 2.0, inflationGapBps: 170,
          realRate: -1.2, stance: "Accommodative", yield10y: 3.23, policySparkline: [2.0, 2.25, 2.5, 2.5],
        },
      ],
    },
    breakingSignals: [],
  };

  const leftHtml = renderLeftHUD({ overview: sampleOverview, viewMode: "global" });
  assert.match(leftHtml, /G11 Macro/);
  assert.match(leftHtml, /1\.0810/);
  assert.match(leftHtml, /Fed–ECB/);
  assert.match(leftHtml, /\+139 bp/);

  const frankfurtModal = renderDetailModal({
    selection: {
      id: "frankfurt-ecb",
      type: "node",
      intType: "FININT",
      name: "Frankfurt · Eurozone Core",
      subtitle: "ECB Policy, German Industry & XETRA",
      lat: 50.11,
      lon: 8.68,
      data: {
        id: "frankfurt-ecb",
        globalSharePct: 6.3,
        proxyQuotes: [
          sampleOverview.benchmarks.eurusd,
          sampleOverview.benchmarks.dax,
          sampleOverview.benchmarks.sap,
          sampleOverview.benchmarks.rhm,
        ],
        centralBankProfile: sampleOverview.macroAnalytics.centralBankMatrix[0],
        macroMetrics: sampleOverview.macroIndicators,
      },
    },
    overview: sampleOverview,
  });
  assert.match(frankfurtModal, /FININT · ECB &amp; Eurozone Sovereign Telemetry/);
  assert.match(frankfurtModal, /1\.0810/);
  assert.doesNotMatch(frankfurtModal, /\$1\.1\b/);
  assert.match(frankfurtModal, /€181\.48/);
  assert.match(frankfurtModal, /24,938/);
  assert.match(frankfurtModal, /2\.50–2\.90%/);
  assert.match(frankfurtModal, /-1\.20%/);
  assert.match(frankfurtModal, /ECB Data Portal/);

  const macroDir = renderInfrastructureDirectory({
    layer: "macro",
    subTab: "ecb",
    overview: sampleOverview,
  });
  assert.match(macroDir, /ECB Monetary Transmission &amp; Eurozone Corridor/);
  assert.match(macroDir, /€5\.89T/);

  const ledger = renderFeedLedger({
    feeds: { ecb: "live", bis: "live", usMacro: "live", fred: "live" },
    totalSignals: 42,
  });
  assert.match(ledger, />ECB</);
  assert.match(ledger, />BIS</);
  assert.match(ledger, />FRED</);
});

test("computeFlyToDistance preserves zoom on direct clicks and never jumps outward unless explicitly allowed", () => {
  // Direct node click (null/undefined requestedDistance): preserves exact current zoom at any altitude
  assert.equal(computeFlyToDistance(1.14, null), 1.14);
  assert.equal(computeFlyToDistance(1.85, undefined), 1.85);
  assert.equal(computeFlyToDistance(3.28, null), 3.28);

  // Focusing a node/vessel/search target while already zoomed in closer never jumps outward
  assert.equal(computeFlyToDistance(1.18, 2.42), 1.18);
  assert.equal(computeFlyToDistance(1.35, 1.72), 1.35);
  assert.equal(computeFlyToDistance(1.62, 2.75), 1.62);

  // Focusing a target from a zoomed-out global view still zooms in smoothly
  assert.equal(computeFlyToDistance(3.28, 1.72), 1.72);
  assert.equal(computeFlyToDistance(3.28, 2.42), 2.42);
  assert.equal(computeFlyToDistance(2.4, 1.12), 1.12);

  // Explicit resetView (allowZoomOut: true) zooms back out cleanly
  assert.equal(computeFlyToDistance(1.14, 3.28, { allowZoomOut: true }), 3.28);

  // Respects camera min/max bounds
  assert.equal(computeFlyToDistance(0.5, null), GLOBE_MIN_CAM_DIST);
  assert.equal(computeFlyToDistance(9.0, null), GLOBE_MAX_CAM_DIST);
  assert.equal(computeFlyToDistance(2.0, 0.2), GLOBE_MIN_CAM_DIST);
  assert.equal(computeFlyToDistance(2.0, 9.0, { allowZoomOut: true }), GLOBE_MAX_CAM_DIST);
});

test("isValidRealCoord and dual-signature haversineKm guard real geographic coordinates cleanly", () => {
  // Reject invalid types, NaN, out-of-range, AIS 91/181 sentinels, and Null Island (0, 0)
  assert.equal(isValidRealCoord(NaN, 10), false);
  assert.equal(isValidRealCoord(10, Infinity), false);
  assert.equal(isValidRealCoord("30.0", "32.0"), false);
  assert.equal(isValidRealCoord(null, null), false);
  assert.equal(isValidRealCoord(91, 181), false); // AIS default unavailable sentinel
  assert.equal(isValidRealCoord(-91, 0), false);
  assert.equal(isValidRealCoord(0, 180.5), false);
  assert.equal(isValidRealCoord(0, 0), false);
  assert.equal(isValidRealCoord(0.01, -0.01), false);

  // Accept real ports, narrow canals, equatorial hubs, and polar latitudes (unless maxLat caps them)
  assert.equal(isValidRealCoord(30.58521, 32.26539), true); // Suez Canal
  assert.equal(isValidRealCoord(9.11574, -79.71422), true); // Panama Canal / Gatun Lake
  assert.equal(isValidRealCoord(1.26441, 103.82213), true); // Singapore Strait
  assert.equal(isValidRealCoord(-0.18065, -78.46784), true); // Quito (equatorial, far from Null Island)
  assert.equal(isValidRealCoord(0, 0, { rejectNullIsland: false }), true);
  assert.equal(isValidRealCoord(86, 10, { maxLat: 85 }), false);

  // Dual-signature haversineKm returns identical great-circle distance for object & 4-number calls
  const objKm = haversineKm({ lat: 51.9225, lon: 4.47917 }, { lat: 1.2644, lon: 103.8221 });
  const numKm = haversineKm(51.9225, 4.47917, 1.2644, 103.8221);
  assert.ok(Number.isFinite(objKm) && objKm > 10000 && objKm < 10600);
  assert.ok(Math.abs(objKm - numKm) < 1e-9);
});

test("vessel dead-reckoning advances accurately along COG, wraps antimeridian, and detects stationary statuses", () => {
  // Moving due North at 18 knots for 3600s = 18 nautical miles = 0.30 deg latitude
  const north = advanceVesselSpherical(26.0, 56.0, 0, 18, 3600);
  assert.ok(Math.abs(north.lat - 26.3) < 0.005);
  assert.ok(Math.abs(north.lon - 56.0) < 0.001);

  // Crossing the antimeridian eastbound wraps cleanly to negative longitude
  const cross = advanceVesselSpherical(0, 179.9, 90, 20, 3600);
  assert.ok(cross.lon < -179.5 && cross.lon > -180.0);

  // Stationary / anchored / moored statuses prevent fake dead-reckoning drift
  assert.equal(isStationaryNavStatus("At anchor"), true);
  assert.equal(isStationaryNavStatus("Moored"), true);
  assert.equal(isStationaryNavStatus("Aground"), true);
  assert.equal(isStationaryNavStatus("Under way using engine"), false);
  assert.equal(isStationaryNavStatus(""), false);
});

test("intel feeds preserve exact real coordinates with zero synthetic jitter and filter sentinel fixes", async () => {
  const jsonResponse = (body) => ({
    ok: true,
    status: 200,
    async text() {
      return JSON.stringify(body);
    },
    async arrayBuffer() {
      return new TextEncoder().encode(JSON.stringify(body)).buffer;
    },
  });

  const mockFetcher = async (url) => {
    const u = String(url);
    if (u.includes("known_exploited_vulnerabilities.json")) {
      return jsonResponse({
        vulnerabilities: [
          {
            cveID: "CVE-2026-1001",
            vendorProject: "NVIDIA",
            product: "CUDA Driver",
            vulnerabilityName: "NVIDIA Driver Issue 1",
            shortDescription: "Test 1",
            dateAdded: "2026-12-10",
          },
          {
            cveID: "CVE-2026-1002",
            vendorProject: "NVIDIA",
            product: "CUDA Driver",
            vulnerabilityName: "NVIDIA Driver Issue 2",
            shortDescription: "Test 2",
            dateAdded: "2026-12-09",
          },
        ],
      });
    }
    if (u.includes("landing-point-geo.json")) {
      return jsonResponse({
        type: "FeatureCollection",
        features: [
          {
            properties: { id: "bude-uk", name: "Bude, United Kingdom" },
            geometry: { type: "Point", coordinates: [-4.54368, 50.82664] },
          },
          {
            properties: { id: "bad-null", name: "Null Island" },
            geometry: { type: "Point", coordinates: [0, 0] },
          },
        ],
      });
    }
    if (u.includes("peeringdb.com/api/fac")) {
      return jsonResponse({
        data: [
          {
            id: 1,
            name: "Equinix FR5",
            org_name: "Equinix",
            city: "Frankfurt",
            country: "DE",
            latitude: 50.11932,
            longitude: 8.73814,
            net_count: 850,
            ix_count: 5,
            carrier_count: 90,
          },
          {
            id: 2,
            name: "Broken Null Island DC",
            org_name: "Bad",
            city: "Nowhere",
            country: "XX",
            latitude: 0,
            longitude: 0,
            net_count: 20,
          },
        ],
      });
    }
    if (u.includes("PortWatch_chokepoints_database")) {
      return jsonResponse({
        features: [
          {
            attributes: {
              portid: "chokepoint1",
              portname: "Suez Canal",
              lat: 29.96683,
              lon: 32.54981,
              vessel_count_total: 22000,
              vessel_count_tanker: 5500,
              vessel_count_container: 6000,
              vessel_count_dry_bulk: 5000,
              vessel_count_general_cargo: 3500,
              vessel_count_RoRo: 2000,
            },
          },
        ],
      });
    }
    if (u.includes("ais.openwaters.io/v1/vessels")) {
      if (!u.includes("bbox=24,31,33,39")) return jsonResponse({ features: [] });
      return jsonResponse({
        features: [
          {
            id: "123456789",
            geometry: { type: "Point", coordinates: [32.35642, 30.58127] },
            properties: {
              mmsi: "123456789",
              name: "SUEZ LNG CARRIER",
              type: 84,
              sog: 12.4,
              cog: 174.6,
              heading: 511, // AIS unavailable heading sentinel -> must stay null while COG is preserved
              nav_status: 0,
              seen: new Date().toISOString(),
            },
          },
          {
            id: "999000111",
            geometry: { type: "Point", coordinates: [0, 0] },
            properties: { mmsi: "999000111", name: "NULL ISLAND TANKER", type: 80, sog: 10 },
          },
          {
            id: "999000222",
            geometry: { type: "Point", coordinates: [181, 91] },
            properties: { mmsi: "999000222", name: "SENTINEL TANKER", type: 80, sog: 10 },
          },
        ],
      });
    }
    if (u.includes("subsectors=oil-and-gas-refining")) {
      return jsonResponse({
        assets: [
          {
            Id: 777,
            Name: "Jamnagar Refinery",
            Country: "IND",
            Centroid: { Geometry: [69.86543, 22.34567] },
            EmissionsSummary: [{ Capacity: 1240000 }],
          },
          {
            Id: 778,
            Name: "Corrupt Refinery",
            Country: "IND",
            Centroid: { Geometry: [0, 0] },
          },
        ],
      });
    }
    throw new Error("Offline stub");
  };

  const harness = createIntelFeeds({ enabled: true, fetcher: mockFetcher });
  try {
    const data = await harness.collectAll({ force: true });

    // 1. CISA KEV events for the same vendor share exact real vendor coordinates (zero synthetic jitter!)
    assert.equal(data.cyberEvents.length, 2);
    assert.equal(data.cyberEvents[0].lat, 37.37);
    assert.equal(data.cyberEvents[0].lon, -122.04);
    assert.equal(data.cyberEvents[1].lat, 37.37);
    assert.equal(data.cyberEvents[1].lon, -122.04);

    // 2. TeleGeography landing points preserve 5-decimal real coordinates and drop Null Island
    assert.equal(data.subseaLandingPoints.length, 1);
    assert.equal(data.subseaLandingPoints[0].lat, 50.82664);
    assert.equal(data.subseaLandingPoints[0].lon, -4.54368);

    // 3. PeeringDB data centers preserve 5-decimal real coordinates and drop Null Island
    assert.equal(data.peering.dcFacilities.length, 1);
    assert.equal(data.peering.dcFacilities[0].lat, 50.11932);
    assert.equal(data.peering.dcFacilities[0].lon, 8.73814);

    // 4. IMF PortWatch forwards live authoritative chokepoint lat/lon
    assert.equal(data.chokepoints.byPortId.chokepoint1.lat, 29.96683);
    assert.equal(data.chokepoints.byPortId.chokepoint1.lon, 32.54981);

    // 5. AIS ships preserve exact 5-decimal GPS fix in narrow Suez Canal, keep COG distinct from 511 sentinel, and drop bad fixes
    assert.equal(data.vessels.length, 1);
    assert.equal(data.vessels[0].lat, 30.58127);
    assert.equal(data.vessels[0].lon, 32.35642);
    assert.equal(data.vessels[0].cog, 174.6);
    assert.equal(data.vessels[0].heading, null);

    // 6. Climate TRACE refineries preserve 5-decimal satellite-verified centroids and drop Null Island
    assert.equal(data.wikidataRefineries.length, 1);
    assert.equal(data.wikidataRefineries[0].lat, 22.34567);
    assert.equal(data.wikidataRefineries[0].lon, 69.86543);
  } finally {
    harness.stop();
  }
});
