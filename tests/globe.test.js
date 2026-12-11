import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore, emptyPortfolio } from "../server/store.js";
import { createApp } from "../server/app.js";
import {
  geocodeHeadlineText,
  inferListingLocation,
  coordinatesForGeography,
} from "../src/domain/globe-geography.js";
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
  computeFlyToDistance,
  GLOBE_MAX_CAM_DIST,
  GLOBE_MIN_CAM_DIST,
} from "../src/features/globe/engine.js";
import {
  computeHoverPlacement,
  renderDetailModal,
  renderHoverCardContent,
} from "../src/features/globe/hud.js";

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
  const rivers = JSON.parse(await readFile("public/data/terrain/rivers-10m.json", "utf8"));
  assert.ok(rivers.count >= 1000);
  const lakes = JSON.parse(await readFile("public/data/terrain/lakes-50m.json", "utf8"));
  assert.ok(lakes.count >= 300);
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
