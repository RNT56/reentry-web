import { deflateRawSync } from "node:zlib";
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
  geocodeConflictSite,
} from "../src/domain/globe-conflicts-catalog.js";
import {
  CONFLICT_CLASSIFIER_VERSION,
  FLASHPOINT_INTENSITY_CAP,
  classifyConflictDispatch,
  clusterUnmatchedKineticEvents,
  evaluateGdeltRow,
  matchConflictTheater,
  mergeCorroboratedConflictEvents,
  normalizeConflictEvent,
  normalizeConflictTheater,
  parseReliefWebReportsPayload,
  parseUcdpEventsPayload,
  parseWikiOngoingConflicts,
} from "../src/domain/globe-conflict-classifier.js";
import { createConflictVerifier } from "../server/globe/conflict-verifier.js";
import { getConflictTheaterVisualSpec } from "../src/features/globe/terrain-conflicts.js";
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
  computeProjectionFrame,
  GLOBE_MAX_CAM_DIST,
  GLOBE_MIN_CAM_DIST,
  isStationaryNavStatus,
  projectNdcToOverlay,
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
  const validRoles = new Set(["belligerent", "standoff", "deployed", "material_support", "diplomatic", "mentioned"]);
  for (const t of CONFLICT_THEATERS) {
    assert.ok(t.id && t.name && t.terrainFactor && t.actorSources && t.category);
    assert.ok(Array.isArray(t.polygon) && t.polygon.length >= 4);
    assert.ok(Array.isArray(t.involvedNations) && t.involvedNations.length >= 2);
    for (const n of t.involvedNations) {
      assert.ok(validRoles.has(n.role), `Invalid role ${n.role} in ${t.id}`);
      assert.ok(n.detail && n.detail.length > 5);
      if (t.category === "flashpoint") {
        assert.notEqual(n.role, "belligerent", `Peacetime flashpoint ${t.id} must not label ${n.name} as belligerent`);
      }
    }
    assert.ok(Number.isFinite(t.lat) && Number.isFinite(t.lon));
  }
  // Holiday culinary "turkey" must never match the Republic of Turkey
  assert.deepEqual(extractMentionedNations("Where Soldiers Enjoyed Thanksgiving turkey"), []);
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
  assert.equal(nearBrand.anchorX, nearBrand.cardX);
  assert.equal(nearBrand.kneeY, nearBrand.anchorY);
  assert.ok(nearBrand.kneeX <= nearBrand.anchorX);

  // Left-side placement honors live measuredWidth so leaderEnd touches exact card right edge
  const customWidthLeft = computeHoverPlacement(1100, 400, 1440, 820, 280, {
    bottomClearance: 96,
    measuredWidth: 312,
  });
  assert.equal(customWidthLeft.goLeft, true);
  assert.equal(customWidthLeft.anchorX, customWidthLeft.cardX + 312);
  assert.equal(customWidthLeft.kneeY, customWidthLeft.anchorY);
  assert.ok(customWidthLeft.kneeX >= customWidthLeft.anchorX);
  assert.ok(
    customWidthLeft.anchorY >= customWidthLeft.cardY + 20 &&
      customWidthLeft.anchorY <= customWidthLeft.cardY + 280 - 22,
  );
});

test("globe projection frame maps 3D NDC coordinates to overlay space accurately during and after CSS scale transforms", () => {
  // Simulate `.globe-shell.is-booting` where `.globe-stage` has transform: scale(0.968) inside 1440x900 overlay
  const overlayRect = { left: 0, top: 64, width: 1440, height: 900 };
  const bootingCanvasRect = {
    left: 23.04,
    top: 64 + 14.4,
    width: 1440 * 0.968,
    height: 900 * 0.968,
  };
  const bootFrame = computeProjectionFrame(bootingCanvasRect, overlayRect);
  // Center NDC (0, 0) stays dead-center at (720, 450) in overlay space even while scaled!
  const centerBoot = projectNdcToOverlay(0, 0, bootFrame);
  assert.ok(Math.abs(centerBoot.screenX - 720) < 0.01);
  assert.ok(Math.abs(centerBoot.screenY - 450) < 0.01);

  // Arbitrary point at NDC (0.5, -0.5) matches exact viewport position minus overlay origin
  const sampleBoot = projectNdcToOverlay(0.5, -0.5, bootFrame);
  const expectedViewportX = bootingCanvasRect.left + 0.75 * bootingCanvasRect.width;
  const expectedViewportY = bootingCanvasRect.top + 0.75 * bootingCanvasRect.height;
  assert.ok(Math.abs(sampleBoot.screenX - (expectedViewportX - overlayRect.left)) < 0.01);
  assert.ok(Math.abs(sampleBoot.screenY - (expectedViewportY - overlayRect.top)) < 0.01);
  // Picking pointer at that exact viewport pixel yields 0px delta against projected overlay coords
  assert.ok(Math.abs(sampleBoot.screenX - (expectedViewportX - bootFrame.left)) < 0.01);
  assert.ok(Math.abs(sampleBoot.screenY - (expectedViewportY - bootFrame.top)) < 0.01);

  // After `.is-ready` (scale(1)), canvasRect === overlayRect and offset is identically (0, 0)
  const readyFrame = computeProjectionFrame(overlayRect, overlayRect);
  assert.equal(readyFrame.offsetX, 0);
  assert.equal(readyFrame.offsetY, 0);
  const sampleReady = projectNdcToOverlay(0.5, -0.5, readyFrame);
  assert.equal(sampleReady.screenX, 1080);
  assert.equal(sampleReady.screenY, 675);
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

function buildSingleFileZip(filename, contentStr) {
  const nameBuf = Buffer.from(filename, "utf8");
  const raw = Buffer.from(contentStr, "utf8");
  const comp = deflateRawSync(raw);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0, 6);
  header.writeUInt16LE(8, 8); // deflate
  header.writeUInt32LE(comp.length, 18);
  header.writeUInt32LE(raw.length, 22);
  header.writeUInt16LE(nameBuf.length, 26);
  header.writeUInt16LE(0, 28);
  return Buffer.concat([header, nameBuf, comp]);
}

function makeGdeltCols(overrides = {}) {
  const c = new Array(61).fill("");
  c[0] = overrides.id || "100001";
  c[5] = overrides.actor1Code || "RUSMIL";
  c[6] = overrides.actor1 || "RUSSIAN MILITARY";
  c[12] = overrides.actor1Type || "MIL";
  c[15] = overrides.actor2Code || "UKRMIL";
  c[16] = overrides.actor2 || "UKRAINIAN MILITARY";
  c[22] = overrides.actor2Type || "MIL";
  c[25] = String(overrides.isRoot ?? 1);
  c[26] = overrides.eventCode || "195";
  c[27] = overrides.baseCode || "195";
  c[28] = overrides.rootCode || "19";
  c[29] = String(overrides.quadClass ?? 4);
  c[30] = String(overrides.goldstein ?? -10.0);
  c[31] = String(overrides.mentions ?? 8);
  c[32] = String(overrides.numSources ?? 3);
  c[52] = overrides.place || "Kyiv, Ukraine";
  c[53] = overrides.fips || "UP";
  c[56] = String(overrides.lat ?? 50.45);
  c[57] = String(overrides.lon ?? 30.52);
  c[60] = overrides.url ?? "https://www.reuters.com/world/europe/russian-missile-strike-hits-kyiv-2026-12-11/";
  return c;
}

test("conflict classifier strictly differentiates actual armed conflicts from civil unrest, political debates, crime, and KentOnline postal news", () => {
  // 1. User-reported live bug: KentOnline Royal Fail article must NEVER flag Czechia as combatant or conflict!
  const kentUrl =
    "https://www.kentonline.co.uk/medway/news/royal-fail-fury-as-delays-leave-kent-residents-without-post-348316/";
  assert.equal(
    classifyConflictDispatch({
      title: "Royal Fail fury as delays leave Kent residents without post",
      summary: "Residents angry at Czech-owned Royal Mail postal delays across Medway and Kent.",
      url: kentUrl,
      publisher: "KentOnline",
    }).verdict,
    "non_conflict",
  );
  for (const [eventCode, baseCode, rootCode, actor1Type, actor2Type] of [
    ["172", "172", "17", "BUS", "CVL"],
    ["180", "180", "18", "", ""],
    ["190", "190", "19", "MIL", "GOV"],
    ["195", "195", "19", "MIL", "MIL"],
  ]) {
    assert.equal(
      evaluateGdeltRow(
        makeGdeltCols({
          actor1Code: "CZE",
          actor1: "CZECH REPUBLIC",
          actor1Type,
          actor2Code: "GBR",
          actor2: "UNITED KINGDOM",
          actor2Type,
          eventCode,
          baseCode,
          rootCode,
          place: "Prague, Czech Republic",
          fips: "EZ",
          lat: 50.08,
          lon: 14.44,
          url: kentUrl,
        }),
      ),
      null,
      `GDELT CAMEO-${eventCode} for KentOnline postal article must be rejected`,
    );
  }

  // 2. Real-world GDELT false positives observed on live must ALL be rejected
  const gdeltGarbage = [
    makeGdeltCols({
      actor1: "BELGIAN",
      actor1Type: "",
      actor2: "",
      actor2Type: "",
      eventCode: "190",
      baseCode: "190",
      place: "Texas, United States",
      fips: "US",
      lat: 31.0,
      lon: -99.0,
      url: "https://collider.com/best-stephen-king-books-since-2000-ranked/",
    }),
    makeGdeltCols({
      actor1: "POLICE",
      actor1Type: "COP",
      actor2: "BUSINESS",
      actor2Type: "BUS",
      eventCode: "151",
      baseCode: "151",
      rootCode: "15",
      place: "Whatcom County, Washington, United States",
      fips: "US",
      lat: 48.8,
      lon: -122.4,
      url: "https://timesofindia.indiatimes.com/world/us/someone-stole-a-giant-green-dinosaur-from-a-washington-gas-station/articleshow/136642771.cms",
    }),
    makeGdeltCols({
      actor1: "UNITED STATES",
      actor1Type: "GOV",
      actor2: "SUPERIOR COURT",
      actor2Type: "JUD",
      eventCode: "172",
      baseCode: "172",
      rootCode: "17",
      place: "Clayton County, Georgia, United States",
      fips: "US",
      lat: 33.54,
      lon: -84.36,
      url: "https://www.news-daily.com/news/seven-months-later-georgia-supreme-court-affirms-judge-elect-s-election/",
    }),
    makeGdeltCols({
      actor1: "ISRAEL",
      actor1Type: "GOV",
      actor2: "ISRAEL",
      actor2Type: "LEG",
      eventCode: "190",
      baseCode: "190",
      place: "Jerusalem, Israel",
      fips: "IS",
      lat: 31.78,
      lon: 35.22,
      url: "https://www.reuters.com/world/middle-east/eisenkot-replaces-netanyahu-as-israels-prime-minister-after-knesset-vote/",
    }),
    makeGdeltCols({
      actor1: "CHICAGO",
      actor1Type: "",
      actor2: "",
      actor2Type: "",
      eventCode: "190",
      baseCode: "190",
      place: "Chicago, Illinois, United States",
      fips: "US",
      lat: 41.88,
      lon: -87.63,
      url: "https://pagesix.com/2026/12/10/celebrity-news/co-star-cancer-battle-before-death-at-48/",
    }),
    // Live Berlin coffee-roasting award falsely flagged as Germany combatant / Coercion
    makeGdeltCols({
      actor1: "EUROPEAN",
      actor1Type: "MIL",
      actor2: "BERLIN",
      actor2Type: "MIL",
      eventCode: "195",
      baseCode: "195",
      place: "Berlin, Berlin, Germany",
      fips: "GM",
      lat: 52.52,
      lon: 13.4,
      url: "https://retailtimes.co.uk/lavazza-named-europes-best-commercial-coffee-roaster-for-fourth-consecutive-year/",
    }),
    // UK bank cyber "war game" — bare "war" must never trigger kinetic combat!
    makeGdeltCols({
      actor1: "UNITED KINGDOM",
      actor1Type: "MIL",
      actor2: "BANKS",
      actor2Type: "MIL",
      eventCode: "190",
      baseCode: "190",
      place: "London, United Kingdom",
      fips: "UK",
      lat: 51.51,
      lon: -0.13,
      url: "https://www.cityam.com/healey-to-introduce-cyber-hack-war-game-for-uk-banks/",
    }),
    // Opaque numeric/hex GDELT URLs must never bypass positive kinetic URL verification!
    makeGdeltCols({
      actor1: "WEST BANK",
      actor1Type: "MIL",
      actor2: "ISRAEL",
      actor2Type: "MIL",
      eventCode: "190",
      baseCode: "190",
      place: "Hebron, West Bank",
      fips: "WE",
      lat: 31.53,
      lon: 35.1,
      url: "https://english.wafa.ps/Pages/Details/177744",
    }),
    makeGdeltCols({
      actor1: "TENNESSEE",
      actor1Type: "MIL",
      actor2: "PRODUCER",
      actor2Type: "MIL",
      eventCode: "195",
      baseCode: "195",
      place: "Nashville, Tennessee, United States",
      fips: "US",
      lat: 36.16,
      lon: -86.78,
      url: "https://wadk.com/national-news/e9c11270fe42781f3a289a390a584d66",
    }),
    makeGdeltCols({
      actor1: "TELUGU",
      actor1Type: "MIL",
      actor2: "ANDHRA PRADESH",
      actor2Type: "MIL",
      eventCode: "195",
      baseCode: "195",
      place: "Chennai, Tamil Nadu, India",
      fips: "IN",
      lat: 13.08,
      lon: 80.27,
      url: "https://www.thehindu.com/food/dining/madco-celebrates-second-anniversary-with-telugu-inspired-fundraiser-feast-for-rescued-dogs/article71799235.ece",
    }),
    makeGdeltCols({ url: "" }), // unverifiable null URL
  ];
  for (const row of gdeltGarbage) {
    assert.equal(evaluateGdeltRow(row), null);
  }

  // 3. Verified kinetic GDELT row inside active war passes and gets curated theater nations;
  //    GDELT quarantine drops unmatched global GDELT rows by default (and opt-in global mode NEVER assigns belligerent!)
  const verifiedKyiv = evaluateGdeltRow(makeGdeltCols());
  assert.ok(verifiedKyiv);
  assert.equal(verifiedKyiv.theater.id, "ukraine-russia");
  assert.equal(verifiedKyiv.classifierVersion, CONFLICT_CLASSIFIER_VERSION);

  const colGdeltRow = makeGdeltCols({
    id: "200002",
    actor1Code: "COLMIL",
    actor1: "COLOMBIAN ARMY",
    actor1Type: "MIL",
    actor2Code: "COLREB",
    actor2: "ELN REBELS",
    actor2Type: "REB",
    eventCode: "195",
    baseCode: "195",
    place: "Catatumbo, Colombia",
    fips: "CO",
    lat: 8.65,
    lon: -72.85,
    numSources: 3,
    mentions: 9,
    url: "https://www.reuters.com/world/americas/colombia-military-airstrike-targets-eln-rebels-catatumbo-2026-12-11/",
  });
  // Quarantined by default: GDELT outside curated active wars/insurgencies is rejected!
  assert.equal(evaluateGdeltRow(colGdeltRow), null);
  // Explicit non-quarantined mode still enforces "mentioned" role (never belligerent!)
  const verifiedUnmatched = evaluateGdeltRow(colGdeltRow, { curatedActiveOnly: false });
  assert.ok(verifiedUnmatched);
  assert.equal(verifiedUnmatched.theater, null);
  assert.ok(verifiedUnmatched.involvedNations.length >= 1);
  assert.ok(
    verifiedUnmatched.involvedNations.every((n) => n.role === "mentioned"),
    "Unmatched live GDELT events must never auto-assign belligerent/combatant",
  );

  // 4. Theater matching fixes substring & homonym traps (pla/plant, ttp/https, niger/nigeria, Georgia USA, ballistic missile)
  assert.equal(
    matchConflictTheater("Russia reports missile attack, electronics plant damaged in Oryol region")?.id,
    "ukraine-russia",
  );
  assert.equal(
    matchConflictTheater("Jet-powered Shahed drone hits Epicentr shopping centre in Kovel")?.id,
    "ukraine-russia",
  );
  assert.equal(
    matchConflictTheater("In Kiev, it flew over the Southern Bridge: the missile attack continues")?.id,
    "ukraine-russia",
  );
  assert.equal(
    matchConflictTheater("Drones attack Ust-Luga port in Russia's Leningrad Oblast, causing fire")?.id,
    "ukraine-russia",
  );
  assert.equal(
    matchConflictTheater("Nigeria Orders Military Offensive as Plateau Death Toll Rises to 98")?.id,
    "lake-chad-basin",
  );
  assert.equal(
    matchConflictTheater("Henry County, Georgia, United States", "attorneys file lawsuit", 33.45, -84.15, "US"),
    null,
  );

  // 5. Three-way RSS separation: Armed Conflict vs. Civil Unrest (Non-War) vs. Non-Conflict Noise
  const trueArmed = [
    ["Russian ballistic missiles rock Kyiv, damage critical water infrastructure", "ukraine-russia"],
    ["Myanmar junta airstrike kills two as Sagaing-Kachin border offensive intensifies", "myanmar-civil-war"],
    ["Houthi missile attack on Riyadh's Kingdom Tower in Saudi Arabia injures 13", "red-sea-yemen"],
    ["Saudi-led coalition, Yemeni government attack Houthis after Riyadh strike", "red-sea-yemen"],
    ["UN condemns drone strike on humanitarian guesthouse in Sudan", "sudan-civil-war"],
    ["Hamas military chief killed in overnight Gaza strike", "gaza-levant"],
    ["Nigeria Orders Military Offensive as Plateau Death Toll Rises to 98", "lake-chad-basin"],
  ];
  for (const [title, expectedTheater] of trueArmed) {
    const res = classifyConflictDispatch({ title, publisher: "Global Wire" });
    assert.equal(res.verdict, "armed_conflict", `Expected armed_conflict for: ${title}`);
    assert.equal(res.theater?.id, expectedTheater, `Wrong theater for: ${title}`);
  }

  const trueCivilUnrest = [
    "Netanyahu tells supporters to join save our country protest on Saturday, to coincide with pro-Eisenkot rally",
    "What led to Indonesian Papua's deadliest riots in more than a decade?",
    "Inside a West Bank church set on fire by Israeli extremists",
  ];
  for (const title of trueCivilUnrest) {
    const res = classifyConflictDispatch({ title, publisher: "BBC World" });
    assert.equal(res.verdict, "civil_unrest", `Expected civil_unrest (non-war) for: ${title}`);
    assert.ok(res.nations.every((n) => n.role === "mentioned"));
  }

  const nonConflicts = [
    { title: "How AfD's Ulrich Siegmund made history in Germany after election win", publisher: "BBC Europe" },
    { title: "US House demands end to Iran war in fresh, symbolic rebuke to Trump", publisher: "Times of Israel" },
    { title: "Senate Dems advocate for amendment to stop offensive military funding for Iran", publisher: "Global Wire" },
    { title: "UK police ruined my life, says Kenyan man wrongly convicted over attack on British couple", publisher: "BBC Africa" },
    { title: "Huge medieval church unearthed in Sudan after centuries", summary: "Built long before the Sudan war.", publisher: "France 24" },
    { title: "Where Soldiers Enjoyed Thanksgiving", summary: "Turkey dinners served to soldiers.", publisher: "War on the Rocks" },
    { title: "Rheinmetall unveils mock-up of Germany's future air defense missile vehicle", publisher: "Breaking Defense" },
    { title: "Does Congress Really Want Its War Powers Back?", publisher: "War on the Rocks" },
    { title: "What role did ChatGPT play in Canadian school shooting?", publisher: "DW World" },
    { title: "Militarised and fractured: 20 years of Mexico's drug war", publisher: "BBC Americas" },
    { title: "Startup Announces Bizarre Plan to Launch Military Attack Drones Into Lake Superior", publisher: "Global Wire" },
  ];
  for (const item of nonConflicts) {
    const res = classifyConflictDispatch(item);
    assert.equal(res.verdict, "non_conflict", `Expected non_conflict for: ${item.title}`);
  }
});

test("intel feeds purge legacy pre-v2 conflict cache on boot, isolate civil unrest, and harden HUD roles", async () => {
  const db = openStore(":memory:");
  // Initialize schema via minimal app boot
  const boot = await createApp({
    db,
    origin: "http://localhost:4173",
    logger: false,
    disableRateLimit: true,
    platform: { startWorker: false, workerEnabled: false, enableLiveFeeds: false },
  });
  await boot.close();

  const eventStore = createGlobeEventStore(db);
  // Seed poisoned legacy pre-v2 snapshot and archived KentOnline + non-conflict policy event
  eventStore.saveFeedSnapshot("conflicts", {
    status: "live",
    events: [{ id: "gdelt:legacy-kent", headline: "KentOnline Royal Fail", involvedNations: [{ iso: "203", name: "Czechia", role: "belligerent" }] }],
    meta: { gdeltCount: 1, totalEvents: 1 }, // missing schemaVersion: 2
  });
  eventStore.recordEvents([
    {
      id: "gdelt:legacy-kent",
      type: "conflict-event",
      intType: "CONFLICT",
      severity: "critical",
      name: "Prague, Czech Republic",
      lat: 50.08,
      lon: 14.44,
      publishedAt: Date.now() - 10_000,
    },
    {
      id: "policy:keep-me",
      type: "policy",
      intType: "FININT",
      severity: "normal",
      name: "Keep non-conflict event",
      lat: 50.85,
      lon: 4.35,
      publishedAt: Date.now() - 10_000,
    },
  ]);

  const gdeltTsv = [
    makeGdeltCols({
      id: "kent-bad-1",
      actor1Code: "CZE",
      actor1: "CZECH REPUBLIC",
      actor1Type: "BUS",
      actor2Code: "GBR",
      actor2: "UNITED KINGDOM",
      actor2Type: "CVL",
      eventCode: "172",
      baseCode: "172",
      rootCode: "17",
      place: "Prague, Czech Republic",
      fips: "EZ",
      lat: 50.08,
      lon: 14.44,
      url: "https://www.kentonline.co.uk/medway/news/royal-fail-fury-as-delays-leave-kent-residents-without-post-348316/",
    }).join("\t"),
    makeGdeltCols({ id: "kyiv-real-1" }).join("\t"),
  ].join("\n");
  const gdeltZip = buildSingleFileZip("20261211.export.CSV", gdeltTsv);

  const sampleRss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
    <item><title>Russian ballistic missiles rock Kyiv, damage critical water infrastructure</title><link>https://www.reuters.com/kyiv-strike</link><pubDate>${new Date().toUTCString()}</pubDate></item>
    <item><title>How AfD's Ulrich Siegmund made history in Germany after election win</title><link>https://www.bbc.co.uk/afd-election</link><pubDate>${new Date().toUTCString()}</pubDate></item>
    <item><title>What led to Indonesian Papua's deadliest riots in more than a decade?</title><link>https://www.bbc.co.uk/papua-riots</link><pubDate>${new Date().toUTCString()}</pubDate></item>
    <item><title>Colombian president says his helicopter was targeted in drone attack</title><link>https://www.bbc.co.uk/colombia-drone</link><pubDate>${new Date().toUTCString()}</pubDate></item>
    <item><title>Unverified lone drone attack reported in rural Ecuador</title><link>https://www.bbc.co.uk/ecuador-lone-wire</link><pubDate>${new Date().toUTCString()}</pubDate></item>
  </channel></rss>`;

  const sampleDwRss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
    <item><title>Drone attack targets Colombian president helicopter during regional visit</title><link>https://www.dw.com/en/colombia-president-helicopter-drone-attack/a-7001</link><pubDate>${new Date().toUTCString()}</pubDate></item>
  </channel></rss>`;

  const mockFetcher = async (url) => {
    const u = String(url);
    if (u.includes("lastupdate.txt")) {
      return { ok: true, status: 200, async text() { return "123 abc https://data.gdeltproject.org/gdeltv2/20261211.export.CSV.zip"; } };
    }
    if (u.endsWith(".export.CSV.zip")) {
      return { ok: true, status: 200, async arrayBuffer() { return gdeltZip.buffer.slice(gdeltZip.byteOffset, gdeltZip.byteOffset + gdeltZip.byteLength); } };
    }
    if (u.includes("feeds.bbci.co.uk/news/world/europe")) {
      return { ok: true, status: 200, async text() { return sampleRss; } };
    }
    if (u.includes("rss.dw.com/xml/rss-en-world")) {
      return { ok: true, status: 200, async text() { return sampleDwRss; } };
    }
    throw new Error("Offline stub");
  };

  const harness = createIntelFeeds({ enabled: true, fetcher: mockFetcher, eventStore });
  try {
    // Startup MUST NOT mutate SQLite durable tables (preserves production autodeploy canary check!),
    // while queryHistory() immediately filters legacy pre-v3 conflict events on read!
    const rawCountBeforeRefresh = db.prepare("SELECT COUNT(*) AS n FROM globe_events").get().n;
    assert.equal(rawCountBeforeRefresh, 2, "Startup must not mutate globe_events during canary preflight");
    const histAfterBoot = eventStore.queryHistory({ sinceMs: Date.now() - 86_400_000, limit: 50 });
    assert.ok(!histAfterBoot.events.some((e) => e.id === "gdelt:legacy-kent"));
    assert.ok(histAfterBoot.events.some((e) => e.id === "policy:keep-me"));

    const collected = await harness.collectAll({ force: true });
    // After live refresh executes, legacy unverified conflict rows are purged from SQLite while policy rows stay
    const legacyRowAfterRefresh = db
      .prepare("SELECT id FROM globe_events WHERE id = ?")
      .get("gdelt:legacy-kent");
    assert.equal(legacyRowAfterRefresh, undefined);
    const keptRowAfterRefresh = db
      .prepare("SELECT id FROM globe_events WHERE id = ?")
      .get("policy:keep-me");
    assert.ok(keptRowAfterRefresh);
    assert.equal(collected.conflictMeta.schemaVersion, CONFLICT_CLASSIFIER_VERSION);
    assert.equal(collected.conflictMeta.gdeltCount, 1);
    assert.ok(!collected.conflictEvents.some((e) => /kentonline|royal|afd|papua/i.test(`${e.headline} ${e.url}`)));
    assert.ok(collected.conflictEvents.some((e) => e.theaterId === "ukraine-russia"));
    assert.equal(collected.conflictEmergingTheaters.length, 0);
    // Multi-wire corroborated Colombia drone attack passes with role="mentioned" & verificationTier="multi_wire",
    // while lone single-wire unmatched report (Peru) is dropped by multi-wire quorum!
    const colEv = collected.conflictEvents.find((e) => /colombian president/i.test(e.headline));
    assert.ok(colEv);
    assert.equal(colEv.verificationTier, "multi_wire");
    assert.ok(colEv.involvedNations.every((n) => n.role === "mentioned"));
    assert.ok(!collected.conflictEvents.some((e) => /rural ecuador/i.test(e.headline)));
    assert.ok(collected.conflictMeta.uncorroboratedDroppedCount >= 1);
    // Papua riots cleanly separated into conflictUnrestEvents (Non-War)
    assert.equal(collected.conflictUnrestEvents.length, 1);
    assert.match(collected.conflictUnrestEvents[0].headline, /Papua's deadliest riots/i);

    // HUD rendering uses Standoff / Tension Index / Standoff Parties (never Combatant/Belligerents on flashpoints)
    const taiwanTheater = normalizeConflictTheater({
      ...CONFLICT_THEATERS.find((t) => t.id === "taiwan-strait"),
      status: "flashpoint",
      intensity: 91, // must be capped <= 68
    });
    assert.equal(taiwanTheater.intensity, FLASHPOINT_INTENSITY_CAP);
    assert.equal(taiwanTheater.actorsLabel, "Standoff Parties");
    assert.equal(taiwanTheater.indexLabel, "Tension Index");

    const twHover = renderHoverCardContent({
      id: "conflict:taiwan-strait",
      type: "conflict-theater",
      intType: "FLASHPOINT",
      name: taiwanTheater.name,
      lat: taiwanTheater.lat,
      lon: taiwanTheater.lon,
      data: taiwanTheater,
    });
    assert.match(twHover, /Standoff/);
    assert.match(twHover, /Tension Index/);
    assert.doesNotMatch(twHover, /Combatant/);

    const twModal = renderDetailModal({
      selection: {
        id: "conflict:taiwan-strait",
        type: "conflict-theater",
        intType: "FLASHPOINT",
        name: taiwanTheater.name,
        lat: taiwanTheater.lat,
        lon: taiwanTheater.lon,
        data: taiwanTheater,
      },
    });
    assert.match(twModal, /Standoff Parties/);
    assert.match(twModal, /Tension Index/);
    assert.doesNotMatch(twModal, /<strong>Belligerents<\/strong>/);

    const colModal = renderDetailModal({
      selection: {
        id: colEv.id,
        type: "conflict-event",
        intType: "CONFLICT",
        name: colEv.name,
        lat: colEv.lat,
        lon: colEv.lon,
        data: colEv,
      },
    });
    assert.match(colModal, /Reported Area/);
    assert.match(colModal, /CORROBORATED/);
    assert.doesNotMatch(colModal, /Combatant/);
    assert.doesNotMatch(colModal, /USGS\/GVP/);
  } finally {
    harness.stop();
    db.close();
  }
});

test("static catalog integrity, live macro calendar parsers, dynamic enrichments, and HUD provenance hold end-to-end", async () => {
  const {
    GLOBE_NODES,
    GLOBE_CORRIDORS,
    SUBSEA_LANDING_HUBS,
    STRATEGIC_PIPELINES,
    GLOBAL_REFINERIES,
    FAB_MINERAL_HUBS,
  } = await import("../src/domain/globe-catalog.js");
  const { CURATED_SATELLITES } = await import("../src/domain/globe-satellites.js");
  const {
    parseFomcCalendarHtml,
    parseBlsScheduleHtml,
    parseEcbCalendarHtml,
    parseBoeMpcHtml,
    parseBojScheduleHtml,
  } = await import("../server/globe/intel-feeds.js");
  const {
    renderLeftHUD,
    renderHoverCardContent,
    renderDetailModal,
    renderLayerTelemetryDock,
    renderInfrastructureDirectory,
    renderFeedLedger,
    resolveEntityProvenance,
  } = await import("../src/features/globe/hud.js");

  // 1. Zero duplicate IDs across all strategic catalogs
  const allCatalogs = [
    ["GLOBE_NODES", GLOBE_NODES],
    ["GLOBE_CORRIDORS", GLOBE_CORRIDORS],
    ["CLOUD_AI_REGIONS", CLOUD_AI_REGIONS],
    ["ENERGY_LNG_TERMINALS", ENERGY_LNG_TERMINALS],
    ["SUBSEA_LANDING_HUBS", SUBSEA_LANDING_HUBS],
    ["STRATEGIC_PIPELINES", STRATEGIC_PIPELINES],
    ["GLOBAL_REFINERIES", GLOBAL_REFINERIES],
    ["FAB_MINERAL_HUBS", FAB_MINERAL_HUBS],
    ["CONFLICT_THEATERS", CONFLICT_THEATERS],
    ["CURATED_SATELLITES", CURATED_SATELLITES],
  ];
  for (const [label, arr] of allCatalogs) {
    const ids = new Set();
    for (const item of arr) {
      assert.ok(item.id, `Missing id in ${label}`);
      assert.ok(!ids.has(item.id), `Duplicate id ${item.id} in ${label}`);
      ids.add(item.id);
    }
  }
  // No duplicate Shenzhen Dapeng LNG overlap
  const dapeng = ENERGY_LNG_TERMINALS.find((t) => t.id === "lng-dapeng-dahej");
  const ningbo = ENERGY_LNG_TERMINALS.find((t) => t.id === "lng-ningbo-shenzhen-china");
  assert.ok(Math.abs(dapeng.lat - ningbo.lat) > 5, "Dapeng and Ningbo LNG must have distinct real coordinates");

  // 2. Official live macro calendar HTML parsers & live-override provenance
  const fomcDates = parseFomcCalendarHtml(`
    <h4>2027 FOMC Meetings</h4>
    <div class="row">January 26-27</div>
    <div class="row">April/May 27-28</div>
    <div class="row">June 8-9*</div>
  `);
  assert.ok(fomcDates.includes("2027-01-27T19:00:00.000Z"));
  assert.ok(fomcDates.includes("2027-06-09T18:00:00.000Z"));

  const blsDates = parseBlsScheduleHtml(`
    <table>
      <tr><td>December 2026</td><td>Jan. 14, 2027</td><td>08:30 AM</td></tr>
      <tr><td>May 2027</td><td>June 10, 2027</td><td>08:30 AM</td></tr>
    </table>
  `);
  assert.ok(blsDates.includes("2027-01-14T13:30:00.000Z"));
  assert.ok(blsDates.includes("2027-06-10T12:30:00.000Z"));

  const ecbDates = parseEcbCalendarHtml(`
    <div>28 January 2027 Monetary policy meeting of the Governing Council</div>
    <div>10 June 2027 Monetary policy meeting of the Governing Council</div>
  `);
  assert.ok(ecbDates.includes("2027-01-28T13:15:00.000Z"));
  assert.ok(ecbDates.includes("2027-06-10T12:15:00.000Z"));

  const boeDates = parseBoeMpcHtml(`<li>4 February 2027</li><li>17 June 2027</li>`);
  assert.ok(boeDates.includes("2027-02-04T12:00:00.000Z"));
  assert.ok(boeDates.includes("2027-06-17T11:00:00.000Z"));

  const bojDates = parseBojScheduleHtml(`<p>January 21 and 22, 2027</p><p>March 17-18, 2027</p>`);
  assert.ok(bojDates.includes("2027-01-22T03:00:00.000Z"));
  assert.ok(bojDates.includes("2027-03-18T03:00:00.000Z"));

  const nowMs = Date.parse("2027-01-05T10:00:00Z");
  const liveCats = buildUpcomingMacroCatalysts(nowMs, {
    verifiedAt: nowMs,
    dates: { cpi: blsDates, fomc: fomcDates },
  });
  const liveCpi = liveCats.find((c) => c.id === "cat-us-cpi");
  assert.equal(liveCpi.scheduleSource, "live-official");
  assert.equal(new Date(liveCpi.scheduledAt).toISOString().slice(0, 10), "2027-01-14");
  const fallbackNfp = liveCats.find((c) => c.id === "cat-us-nfp");
  assert.equal(fallbackNfp.scheduleSource, "estimated-rule");
  const baselineEcb = liveCats.find((c) => c.id === "cat-ecb");
  assert.equal(baselineEcb.scheduleSource, "official-schedule");

  // 3. HUD provenance, anti-drift & dynamic rendering guards
  const loadingHtml = renderLeftHUD({
    overview: { wireCount: 28 },
    loadingStock: "NVDA",
  });
  assert.match(loadingHtml, /28 live wires/);
  assert.doesNotMatch(loadingHtml, /10 live wires/);

  const dockHtml = renderLayerTelemetryDock({
    layers: { cloud: true, subsea: true, satellites: true, refineries: true },
    overview: {
      cloudRegions: CLOUD_AI_REGIONS,
      providerHealth: { aws: "operational" },
      peeringMeta: { totalPeakTbps: 45, reportingIxpCount: 12, dcLive: false },
      topIxps: [],
      dcFacilities: [{ id: "dc:1", name: "Equinix DC1", nets: 100 }],
      subseaCables: [{ id: "cable-marea", name: "MAREA" }],
      subseaLandingPoints: [],
      subseaMeta: { renderedCount: 1, totalCatalogCount: 4, totalFlagshipTbps: 4200, live: false },
      refineries: GLOBAL_REFINERIES,
      refineriesMeta: {
        totalCount: GLOBAL_REFINERIES.length,
        flagshipCount: GLOBAL_REFINERIES.length,
        climateTraceCount: 0,
        inventoryYear: 2025,
        countriesCount: 40,
      },
      iodaOutages: [],
    },
    satSummary: { status: "live", orbitsCount: 17, frames: [], activeSatellites: [] },
    satConfig: { mode: "orbits", showOrbits: true },
    activeDockTab: "cloud",
  });
  assert.match(dockHtml, /AI superclusters/);
  assert.match(dockHtml, /GW est\./);
  assert.match(dockHtml, /DC FALLBACK/);
  assert.doesNotMatch(dockHtml, /hubs · \d+ GW/);

  const satDockHtml = renderLayerTelemetryDock({
    layers: { satellites: true },
    overview: {},
    satSummary: { status: "live", orbitsCount: 17, frames: [], activeSatellites: [] },
    satConfig: { mode: "orbits", showOrbits: true },
    activeDockTab: "satellites",
  });
  assert.match(satDockHtml, /All \(17\)/);
  assert.doesNotMatch(satDockHtml, /All \(19\)/);

  const dirSourcesHtml = renderInfrastructureDirectory({
    layer: "macro",
    subTab: "sources",
    overview: {
      macroIndicators: [],
      macroAnalytics: { centralBankMatrix: new Array(12).fill({}) },
      macroProviderHealth: { ecb: { status: "live", available: 10, total: 10 } },
    },
  });
  assert.doesNotMatch(dirSourcesHtml, /2026 HICP/);
  assert.match(dirSourcesHtml, /G12 central banks/);
  assert.match(dirSourcesHtml, /across 12 major economies/);

  const ledgerHtml = renderFeedLedger({
    feeds: { ecb: "live", macroCalendar: "live" },
    totalSignals: 42,
  });
  assert.match(ledgerHtml, />CAL</);

  const corridorProv = resolveEntityProvenance("corridor", { telemetrySource: "live-imf+intel" });
  assert.equal(corridorProv.kind, "hybrid");
  const corridorModal = renderDetailModal({
    selection: {
      id: "cor-test",
      type: "corridor",
      intType: "GEOINT",
      name: "Asia → Europe",
      lat: 20,
      lon: 55,
      data: {
        ...GLOBE_CORRIDORS[0],
        liveStatus: "disrupted",
        liveTransitShips7d: 142,
        worstDeltaPct: -34,
        activeDisruptions: [{ id: "bab-el-mandeb", name: "Bab el-Mandeb", reason: "IMF PortWatch -34%", severity: "critical" }],
        telemetrySource: "live-imf+intel",
      },
    },
  });
  assert.match(corridorModal, /ACTIVE ROUTE DISRUPTIONS/);
  assert.match(corridorModal, /LIVE IMF \+ REF/);
  // Summing multiple checkpoints can count the same ship more than once.
  assert.match(corridorModal, /142 transits\/day \(7d avg across checkpoints\)/);
  assert.doesNotMatch(corridorModal, /142 ships\/day/);

  const catHover = renderHoverCardContent({
    id: liveCpi.id,
    type: "catalyst",
    intType: "FININT",
    name: liveCpi.title,
    lat: liveCpi.lat,
    lon: liveCpi.lon,
    data: liveCpi,
  });
  assert.match(catHover, /OFFICIAL LIVE/);
});

test("conflict v4 institutional invariants: normalizers, registries, quorum, cached semantic verifier, 3D visual tiers, and dock filters", async () => {
  const { renderLayerTelemetryDock } = await import("../src/features/globe/hud.js");

  // 1. Canonical theater normalizer enforces hard invariants:
  //    - Flashpoints cannot be promoted to war/active, cannot have belligerent role, and are capped <= 68
  const poisonedFlashpoint = normalizeConflictTheater({
    id: "taiwan-strait",
    category: "flashpoint",
    conflictDomain: "military_flashpoint",
    status: "war",
    intensity: 95,
    involvedNations: [
      { iso: "156", name: "China", role: "belligerent" },
      { iso: "158", name: "Taiwan", role: "belligerent" },
    ],
  });
  assert.equal(poisonedFlashpoint.status, "flashpoint");
  assert.equal(poisonedFlashpoint.intensity, FLASHPOINT_INTENSITY_CAP);
  assert.equal(poisonedFlashpoint.actorsLabel, "Standoff Parties");
  assert.equal(poisonedFlashpoint.indexLabel, "Tension Index");
  assert.ok(poisonedFlashpoint.involvedNations.every((n) => n.role === "standoff"));

  //    - Emerging & unverified events NEVER get belligerent
  const poisonedEvent = normalizeConflictEvent({
    id: "cwire:test",
    headline: "Test strike",
    attributionSource: "live_osint",
    conflictDomain: "emerging_crisis",
    involvedNations: [{ iso: "170", name: "Colombia", role: "belligerent" }],
  });
  assert.ok(poisonedEvent.involvedNations.every((n) => n.role === "mentioned"));
  assert.equal(poisonedEvent.classifierVersion, CONFLICT_CLASSIFIER_VERSION);

  // 2. Offline city gazetteer resolves exact theater strikes instead of capitals
  const ukrTheater = CONFLICT_THEATERS.find((t) => t.id === "ukraine-russia");
  const kharkivSite = geocodeConflictSite("Russian drone barrage strikes Kharkiv power station", ukrTheater);
  assert.equal(kharkivSite?.place, "Kharkiv");
  assert.equal(kharkivSite?.geoPrecision, "exact_site");

  // 3. Wikipedia ongoing-conflicts parser builds global UCDP/ACLED ISO allowlist + theater stats
  const sampleWiki = `
===Major wars (10,000 or more combat-related deaths in current or previous year)===
! Start !! Conflict !! Continent !! Location !! Cumulative fatalities !! Fatalities in 2025 !! Fatalities in 2026
|-
| 2014
| [[Russo-Ukrainian War]]
| Europe
| {{flag|Ukraine}} {{flag|Russia}}
| {{nts|500000}}+
| {{nts|100000}}
| {{nts|45000}}
===Minor wars (1,000–9,999 combat-related deaths in current or previous year)===
|-
| 1964
| [[Colombian conflict]]
| Americas
| {{flag|Colombia}}
| {{nts|450000}}
| {{nts|1200}}
| {{nts|410}}
`;
  const wikiParsed = parseWikiOngoingConflicts(sampleWiki);
  assert.equal(wikiParsed.totalConflictsCount, 2);
  assert.equal(wikiParsed.wikiStatsByTheater["ukraine-russia"]?.recentFatalities, "45,000");
  assert.equal(wikiParsed.wikiRegistryByIso["170"]?.conflictTitle, "Colombian conflict");
  assert.equal(wikiParsed.wikiRegistryByIso["170"]?.severityTier, "war");

  // 4. UCDP GED & UN OCHA ReliefWeb registry payload parsers
  const ucdpEvents = parseUcdpEventsPayload({
    Result: [
      {
        id: 9001,
        conflict_name: "Ukraine: Government",
        side_a: "Government of Ukraine",
        side_b: "Government of Russia",
        country: "Ukraine",
        adm_1: "Donetsk",
        where_description: "Pokrovsk",
        where_prec: 2,
        latitude: 48.28,
        longitude: 37.18,
        best: 14,
        date_end: "2026-12-10",
      },
    ],
  });
  assert.equal(ucdpEvents.length, 1);
  assert.equal(ucdpEvents[0].verificationTier, "registry_verified");
  assert.equal(ucdpEvents[0].geoPrecision, "exact_site");
  assert.equal(ucdpEvents[0].theaterId, "ukraine-russia");

  const rwEvents = parseReliefWebReportsPayload({
    data: [
      {
        id: "rw-1",
        fields: {
          title: "UN condemns drone strike on humanitarian guesthouse in Sudan",
          url: "https://reliefweb.int/report/sudan/drone-strike",
          primary_country: { name: "Sudan" },
          date: { created: "2026-12-10T12:00:00Z" },
        },
      },
      {
        id: "rw-2",
        fields: {
          title: "Honduras Drought 2026 - Operational Update",
          url: "https://reliefweb.int/report/honduras/drought",
          primary_country: { name: "Honduras" },
          date: { created: "2026-12-10T12:00:00Z" },
        },
      },
    ],
  });
  assert.equal(rwEvents.length, 1);
  assert.equal(rwEvents[0].theaterId, "sudan-civil-war");
  assert.equal(rwEvents[0].verificationTier, "registry_verified");

  // 5. Multi-wire quorum clusters unmatched kinetic events & drops single-wire uncorroborated noise
  const { promoted, droppedSingleWireCount } = clusterUnmatchedKineticEvents(
    [
      {
        primaryNation: { iso: "484", name: "Mexico", code: "MX" },
        event: {
          id: "w1",
          headline: "Armed gunmen ambush military convoy in Sinaloa Mexico",
          url: "https://www.bbc.co.uk/news/mexico-1",
          provenance: "BBC",
          lat: 24.8,
          lon: -107.4,
          involvedNations: [{ iso: "484", name: "Mexico", role: "mentioned" }],
        },
      },
      {
        primaryNation: { iso: "484", name: "Mexico", code: "MX" },
        event: {
          id: "w2",
          headline: "Military convoy targeted in Sinaloa armed ambush Mexico",
          url: "https://www.france24.com/en/mexico-2",
          provenance: "France 24",
          lat: 24.8,
          lon: -107.4,
          involvedNations: [{ iso: "484", name: "Mexico", role: "mentioned" }],
        },
      },
      {
        primaryNation: { iso: "032", name: "Argentina", code: "AR" },
        event: {
          id: "w3",
          headline: "Single uncorroborated missile rumor in Argentina",
          url: "https://www.bbc.co.uk/news/arg-1",
          provenance: "BBC",
          lat: -34.6,
          lon: -58.4,
          involvedNations: [{ iso: "032", name: "Argentina", role: "mentioned" }],
        },
      },
    ],
    {},
  );
  assert.equal(promoted.length, 2);
  assert.equal(promoted[0].event.verificationTier, "multi_wire");
  assert.equal(droppedSingleWireCount, 1);

  // 6. Optional cached semantic verifier: pass, low-confidence fail-closed, civil_unrest reclassify, cache hit, error fallback
  let verifierCalls = 0;
  const verifier = createConflictVerifier({
    verifierFn: async (item) => {
      verifierCalls++;
      if (item.title.includes("Airstrike")) {
        return {
          isArmedConflict: true,
          conflictDomain: "armed_insurgency",
          isInternalUnrest: false,
          geoPrecision: "exact_site",
          confidence: 0.94,
        };
      }
      if (item.title.includes("Riot")) {
        return {
          isArmedConflict: false,
          conflictDomain: "civil_unrest",
          isInternalUnrest: true,
          geoPrecision: "country_centroid",
          confidence: 0.91,
        };
      }
      if (item.title.includes("Ambiguous")) {
        return {
          isArmedConflict: true,
          conflictDomain: "emerging_crisis",
          isInternalUnrest: false,
          geoPrecision: "country_centroid",
          confidence: 0.62, // below 0.80 -> fail-closed reject!
        };
      }
      throw new Error("Simulated timeout");
    },
  });
  assert.equal(verifier.isConfigured(), true);
  const vAccept1 = await verifier.verifyDispatch({ title: "Airstrike in northern corridor" }, "fp-airstrike");
  assert.equal(vAccept1.decision, "accept");
  assert.equal(vAccept1.cached, false);
  const vAccept2 = await verifier.verifyDispatch({ title: "Airstrike in northern corridor" }, "fp-airstrike");
  assert.equal(vAccept2.decision, "accept");
  assert.equal(vAccept2.cached, true);
  assert.equal(verifierCalls, 1, "Second call must hit LRU cache without re-invoking model");

  const vUnrest = await verifier.verifyDispatch({ title: "Riot police clash with demonstrators" }, "fp-riot");
  assert.equal(vUnrest.decision, "civil_unrest");

  const vLowConf = await verifier.verifyDispatch({ title: "Ambiguous border rumor" }, "fp-ambig");
  assert.equal(vLowConf.decision, "reject");
  assert.equal(vLowConf.reason, "semantic_verifier_low_confidence");

  const vErr = await verifier.verifyDispatch({ title: "Timeout case" }, "fp-err");
  assert.equal(vErr.decision, "passthrough");
  assert.equal(vErr.fallback, true);

  // 7. 3D Visual Tier Differentiation: Wars (hatched+solid+frontline) vs Insurgencies (stipple+dashed) vs Flashpoints (hollow dashed!)
  const warSpec = getConflictTheaterVisualSpec({ status: "war", conflictDomain: "interstate_war" });
  assert.equal(warSpec.fillMode, "hatched");
  assert.equal(warSpec.borderStyle, "solid");
  assert.equal(warSpec.drawFrontline, true);

  const insSpec = getConflictTheaterVisualSpec({ status: "active", conflictDomain: "armed_insurgency" });
  assert.equal(insSpec.fillMode, "stipple");
  assert.equal(insSpec.borderStyle, "dashed");
  assert.equal(insSpec.drawFrontline, false);

  const flashSpec = getConflictTheaterVisualSpec({
    status: "flashpoint",
    conflictDomain: "military_flashpoint",
    frontline: [[118.4, 22.6], [121.2, 25.9]],
  });
  assert.equal(flashSpec.fillMode, "none", "Flashpoints must render hollow dashed watch-boxes with ZERO red fill");
  assert.equal(flashSpec.borderStyle, "dashed");
  assert.equal(flashSpec.frontlineStyle, "demarcation");

  // 8. Conflicts Dock renders inline tier filter pills & opt-in Civil Unrest toggle (OFF by default)
  const conDockHtml = renderLayerTelemetryDock({
    layers: { conflicts: true },
    overview: {
      conflictTheaters: CONFLICT_THEATERS.map((t) => normalizeConflictTheater(t)),
      conflictEvents: [],
      conflictUnrestEvents: [{ id: "u1", headline: "Protest" }],
      conflictMeta: { activeWarsCount: 5, armedConflictsCount: 5, flashpointsCount: 6, updatedAt: Date.now() },
    },
    conflictConfig: { filter: "all", showUnrest: false },
    activeDockTab: "conflicts",
  });
  assert.match(conDockHtml, /data-conflict-filter="wars"/);
  assert.match(conDockHtml, /data-conflict-filter="insurgencies"/);
  assert.match(conDockHtml, /data-conflict-filter="flashpoints"/);
  assert.match(conDockHtml, /data-conflict-toggle="showUnrest"/);
  assert.match(conDockHtml, /\+ Show Civil Unrest \(1 · Non-War\)/);
  assert.match(conDockHtml, /Flashpoint · No War \(Dashed\)/);

  // 9. v5 polish: domestic election framing rejected before kinetic match, gazetteer sites exact,
  //    and multi-outlet incident deduplication collapses stacked pins into single corroborated dossiers!
  assert.equal(
    classifyConflictDispatch({
      title: "El Salvador's Bukele seeks third term as military offensive in Haiti draws scrutiny",
      publisher: "Global Wire",
    }).verdict,
    "non_conflict",
  );

  const yemenTheater = CONFLICT_THEATERS.find((t) => t.id === "red-sea-yemen");
  assert.equal(geocodeConflictSite("Damage seen at Saudi Arabia's Kingdom Tower after Houthi attack", yemenTheater)?.place, "Riyadh");
  assert.equal(geocodeConflictSite("Houthis carried out a missile attack on Jazan", yemenTheater)?.place, "Jazan");
  assert.equal(geocodeConflictSite("Shahed drone hits Epicentr shopping centre in Kovel", ukrTheater)?.place, "Kovel");
  assert.equal(geocodeConflictSite("What led to Indonesian Papua's deadliest riots?", null)?.place, "Papua");

  const { events: deduped, mergedDuplicateCount } = mergeCorroboratedConflictEvents([
    {
      id: "ev-1",
      eventCategory: "armed_conflict",
      theaterId: "red-sea-yemen",
      theaterName: "Red Sea / Yemen",
      headline: "Houthi missile attack on Riyadh's Kingdom Tower injures 13 - Al Jazeera",
      provenance: "Global Wire",
      url: "https://www.aljazeera.com/news/kingdom-tower-1",
      lat: 24.71,
      lon: 46.68,
      geoPrecision: "exact_site",
      verificationTier: "single_wire",
      corroboratingSources: 1,
      publishedAt: Date.now() - 1000,
    },
    {
      id: "ev-2",
      eventCategory: "armed_conflict",
      theaterId: "red-sea-yemen",
      theaterName: "Red Sea / Yemen",
      headline: "Saudi Kingdom Tower damaged, 13 wounded in latest Houthi attack - Reuters",
      provenance: "Reuters",
      url: "https://www.reuters.com/world/kingdom-tower-2",
      lat: 24.71,
      lon: 46.68,
      geoPrecision: "exact_site",
      verificationTier: "single_wire",
      corroboratingSources: 1,
      publishedAt: Date.now(),
    },
    {
      id: "ev-3",
      eventCategory: "armed_conflict",
      theaterId: "red-sea-yemen",
      theaterName: "Red Sea / Yemen",
      headline: "Houthis hit Saudi Arabia's Kingdom Tower in latest attack on Riyadh - The Guardian",
      provenance: "The Guardian",
      url: "https://www.theguardian.com/world/kingdom-tower-3",
      lat: 24.71,
      lon: 46.68,
      geoPrecision: "exact_site",
      verificationTier: "single_wire",
      corroboratingSources: 1,
      publishedAt: Date.now() - 2000,
    },
  ]);
  assert.equal(deduped.length, 1);
  assert.equal(mergedDuplicateCount, 2);
  assert.equal(deduped[0].verificationTier, "multi_wire");
  assert.equal(deduped[0].corroboratingSources, 3);
  assert.equal(deduped[0].relatedDispatches.length, 3);

  const mergedModal = renderDetailModal({
    selection: {
      id: deduped[0].id,
      type: "conflict-event",
      intType: "CONFLICT",
      name: "Riyadh · Air / Missile / Drone Strike",
      lat: deduped[0].lat,
      lon: deduped[0].lon,
      data: deduped[0],
    },
  });
  assert.match(mergedModal, /CORROBORATING DISPATCHES \(3 MERGED REPORTS\)/);
  assert.match(mergedModal, /Exact Site/);
  assert.match(mergedModal, /CORROBORATED · 3 WIRES/);
});
