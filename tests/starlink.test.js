import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { openStore } from "../server/store.js";
import { createApp } from "../server/app.js";
import { createGlobeEventStore } from "../server/globe/event-store.js";
import { createStarlinkService } from "../server/globe/starlink-service.js";
import {
  STARLINK_FLAG_DTC,
  STARLINK_FLAG_OPERATIONAL,
  STARLINK_FLAG_RAISING,
  STARLINK_GATEWAYS,
  compileStarlinkTuple,
  computeMeanAltKm,
  computeOverheadStarlinks,
  computeStarlinkFootprintKm,
  createStarlink3leAccumulator,
  createStarlinkCsvAccumulator,
  findCoplanarAndTrainSiblings,
  findNearestStarlinkGateways,
  parseStarlinkManifest,
  propagateSingleStarlink,
  starlinkMatchesFilter,
} from "../src/domain/globe-starlink.js";
import {
  renderDetailModal,
  renderHoverCardContent,
  renderInfrastructureDirectory,
  renderLayerTelemetryDock,
} from "../src/features/globe/hud.js";

const SAMPLE_SUPGP_CSV = [
  "OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT,RMS,DATA_SOURCE",
  "STARLINK-38128,2026-160A,2026-12-11T10:24:41.999962,15.05500000,.0001800,53.1600,120.2000,90.0000,10.0000,0,C,100001,345,1,.64813E-3,.19115E-3,0,0.157,SpaceX-E",
  "STARLINK-38129,2026-160B,2026-12-11T10:24:41.999962,15.05520000,.0001850,53.1620,120.2500,90.5000,14.0000,0,C,100002,345,1,.64813E-3,.19115E-3,0,0.161,SpaceX-E",
  "STARLINK-31452 [DTC],2025-110C,2026-12-11T10:20:00.000000,15.72500000,.0001400,43.0010,210.4000,82.1000,180.0000,0,C,61452,345,1200,.11000E-2,.42000E-3,0,0.172,SpaceX-E",
  "STARLINK-40125,2026-256AB,2026-12-11T10:15:00.000000,15.85000000,.0001200,33.0020,336.2886,21.3007,338.7654,0,C,101383,345,12,.16116E-2,.32903E-2,0,0.184,SpaceX-E",
  "STARLINK-38086,2026-159Z,2026-12-11T10:00:42.000019,15.02000000,.0001778,97.6038,186.9790,79.9762,159.1935,0,C,69998,345,510,.13212E-2,.42537E-3,0,0.178,SpaceX-E",
].join("\n");

const SAMPLE_MANIFEST = [
  "MEME_100001_STARLINK-38128_3450244_Operational_1481251500_UNCLASSIFIED.txt",
  "MEME_100002_STARLINK-38129_3450245_Operational_1481251560_UNCLASSIFIED.txt",
  "MEME_61452_STARLINK-31452_3450250_Operational_1481251600_UNCLASSIFIED.txt",
  "MEME_101383_STARLINK-40125_3450260_NonOperational_1481251700_UNCLASSIFIED.txt",
].join("\n");

test("Starlink domain parses 6-digit NORAD OMM CSV, classifies shells/DTC/raising, traces launch trains & overhead beams", () => {
  const manifestMap = parseStarlinkManifest(SAMPLE_MANIFEST);
  assert.equal(manifestMap.get(100001), "Operational");
  assert.equal(manifestMap.get(101383), "NonOperational");

  const acc = createStarlinkCsvAccumulator(manifestMap);
  for (const line of SAMPLE_SUPGP_CSV.split("\n")) acc.ingestLine(line);
  const parsed = acc.finalize();

  assert.equal(parsed.tuples.length, 5);
  assert.equal(parsed.stats.total, 5);
  assert.equal(parsed.stats.sixDigitNorad, 3);
  assert.equal(parsed.stats.dtc, 1);
  assert.equal(parsed.stats.core53, 2);
  assert.equal(parsed.stats.gen43, 1);
  assert.equal(parsed.stats.polar97, 1);
  assert.equal(parsed.stats.low33, 1);
  assert.equal(parsed.dataSource, "SpaceX-E");
  assert.ok(parsed.meanRmsKm > 0.15 && parsed.meanRmsKm < 0.2);

  const compiled = parsed.tuples.map((t) => compileStarlinkTuple(t)).filter(Boolean);
  assert.equal(compiled.length, 5);

  const s1 = compiled.find((c) => c.noradId === 100001);
  const dtc = compiled.find((c) => c.noradId === 61452);
  const raising = compiled.find((c) => c.noradId === 101383);
  assert.ok(s1 && s1.id === "starlink:100001" && (s1.flags & STARLINK_FLAG_OPERATIONAL));
  assert.ok(dtc && dtc.isDtc && (dtc.flags & STARLINK_FLAG_DTC));
  assert.ok(raising && raising.isRaising && (raising.flags & STARLINK_FLAG_RAISING));
  assert.equal(starlinkMatchesFilter(dtc, "dtc"), true);
  assert.equal(starlinkMatchesFilter(s1, "core53"), true);
  assert.equal(starlinkMatchesFilter(raising, "raising"), true);

  // Propagate a 6-digit NORAD Starlink satellite cleanly
  const nowMs = Date.UTC(2026, 11, 11, 11, 0, 0);
  const live = propagateSingleStarlink(s1, nowMs);
  assert.ok(live);
  assert.equal(live.noradId, 100001);
  assert.ok(live.altKm > 490 && live.altKm < 620);
  assert.ok(live.velKms > 7.2 && live.velKms < 7.9);
  assert.ok(live.footprintRadiusKm > 850 && live.footprintRadiusKm < 1050);
  assert.ok(computeStarlinkFootprintKm(550, 25) > 900 && computeStarlinkFootprintKm(550, 25) < 980);
  assert.ok(computeStarlinkFootprintKm(350, 25) > 580 && computeStarlinkFootprintKm(350, 25) < 670);
  assert.ok(computeMeanAltKm(15.06) > 530 && computeMeanAltKm(15.06) < 570);

  // Launch train detection: 100001 and 100002 share launch group 2026-160
  const siblings = findCoplanarAndTrainSiblings(compiled, compiled.indexOf(s1));
  assert.equal(siblings.launchGroup, "2026-160");
  assert.equal(siblings.trainIndices.length, 1);
  assert.equal(compiled[siblings.trainIndices[0]].noradId, 100002);

  // Overhead ECF elevation solver: sat directly above (0°N, 0°E) at +6921 km X, oblique ~49° at (6840, 400, 0), and antipodal at -6921 km X
  const ecf = new Float32Array([
    6921, 0, 0, // directly overhead (90° elevation)
    6840, 400, 0, // elevated oblique (~49.5° elevation)
    6700, 1200, 0, // low elevation (~15.3°, below 25° mask -> rejected)
    -6921, 0, 0, // opposite side of Earth (rejected)
  ]);
  const cov = computeOverheadStarlinks(ecf, 4, 0, 0, { minElevDeg: 25, maxResults: 10 });
  assert.equal(cov.totalOverhead, 2);
  assert.equal(cov.links[0].idx, 0);
  assert.ok(cov.links[0].elevDeg >= 89.5);
  assert.equal(cov.links[1].idx, 1);

  // Gateway registry sanity & proximity search
  const gwIds = new Set(STARLINK_GATEWAYS.map((g) => g.id));
  assert.equal(gwIds.size, STARLINK_GATEWAYS.length);
  assert.ok(STARLINK_GATEWAYS.length >= 60);
  const nearFra = findNearestStarlinkGateways(50.1, 8.7, 500, 3);
  assert.ok(nearFra.some((g) => g.id === "gw-de-fra-pop"));
});

test("Starlink 4-tier service enforces anti-ban cooldowns, cascades SupGP -> GP -> Space-Track -> SQLite cache", async () => {
  const db = openStore(":memory:");
  const bootApp = await createApp({
    db,
    origin: "http://localhost:4173",
    disableRateLimit: true,
    platform: { startWorker: false, enableLiveFeeds: false },
  });
  await bootApp.close();
  const eventStore = createGlobeEventStore(db);

  // 1) Tier 1 SupGP succeeds + SpaceX manifest enriches + anti-ban blocks premature refresh
  let supHits = 0;
  let clockMs = Date.UTC(2026, 11, 11, 12, 0, 0);
  const svc1 = createStarlinkService({
    db,
    eventStore,
    enabled: true,
    minValidCount: 3,
    now: () => clockMs,
    fetcher: async (url) => {
      const href = String(url);
      if (href.includes("MANIFEST.txt")) {
        return new Response(SAMPLE_MANIFEST, {
          status: 200,
          headers: { etag: '"m-etag-1"' },
        });
      }
      if (href.includes("sup-gp.php")) {
        supHits += 1;
        return new Response(SAMPLE_SUPGP_CSV, { status: 200 });
      }
      return new Response("unexpected", { status: 500 });
    },
  });

  const payloadBr = await svc1.getConstellationPayload({ acceptEncoding: "br" });
  assert.equal(payloadBr.encoding, "br");
  assert.ok(payloadBr.etag.startsWith('W/"sl-'));
  const decoded = JSON.parse(zlib.brotliDecompressSync(payloadBr.buf).toString("utf8"));
  assert.equal(decoded.source, "celestrak-supgp");
  assert.equal(decoded.tuples.length, 5);
  assert.equal(decoded.manifestCount, 4);
  assert.equal(supHits, 1);

  // Force refresh 5 minutes later MUST be blocked by 3h hard anti-ban cooldown (0 upstream hits!)
  clockMs += 5 * 60_000;
  await svc1.refresh({ force: true });
  assert.equal(supHits, 1);

  // Gzip negotiation works cleanly
  const payloadGz = await svc1.getConstellationPayload({ acceptEncoding: "gzip" });
  assert.equal(payloadGz.encoding, "gzip");
  const decodedGz = JSON.parse(zlib.gunzipSync(payloadGz.buf).toString("utf8"));
  assert.equal(decodedGz.tuples.length, 5);
  svc1.stop();

  // 2) Tier 4 Continuity Floor: simulate container restart with ALL upstreams down (503) & 24h elapsed
  clockMs += 24 * 3600_000;
  const svcRestart = createStarlinkService({
    db,
    eventStore,
    enabled: true,
    minValidCount: 3,
    now: () => clockMs,
    fetcher: async () => new Response("upstream down", { status: 503 }),
  });
  const cachedRes = await svcRestart.getConstellationPayload({ acceptEncoding: "" });
  assert.equal(cachedRes.encoding, null);
  assert.equal(cachedRes.meta.stale, true);
  assert.ok(cachedRes.meta.ageHours >= 23.9);
  assert.equal(JSON.parse(cachedRes.buf.toString("utf8")).tuples.length, 5);
  svcRestart.stop();

  // 3) Tier 1 (403 rate-limit) -> Tier 2 (truncated 144-byte block) -> Tier 3 (Space-Track cookie OMM JSON)
  const db2 = openStore(":memory:");
  const bootApp2 = await createApp({
    db: db2,
    origin: "http://localhost:4173",
    disableRateLimit: true,
    platform: { startWorker: false, enableLiveFeeds: false },
  });
  await bootApp2.close();

  const calls = [];
  const svcFallback = createStarlinkService({
    db: db2,
    eventStore: createGlobeEventStore(db2),
    enabled: true,
    minValidCount: 2,
    spacetrackIdentity: "ops@example.com",
    spacetrackPassword: "secret-password",
    fetcher: async (url, opts) => {
      const href = String(url);
      calls.push(href);
      if (href.includes("MANIFEST.txt")) return new Response("err", { status: 503 });
      if (href.includes("sup-gp.php")) return new Response("Rate limited", { status: 403 });
      if (href.includes("gp.php?GROUP=starlink")) {
        return new Response("Access denied for 2 hours due to excessive queries.", { status: 200 });
      }
      if (href.includes("ajaxauth/login")) {
        return new Response('""', {
          status: 200,
          headers: { "set-cookie": "chocolatechip=test-token; Path=/; HttpOnly" },
        });
      }
      if (href.includes("basicspacedata/query/class/gp")) {
        assert.equal(opts?.headers?.Cookie, "chocolatechip=test-token");
        return new Response(
          JSON.stringify([
            {
              OBJECT_NAME: "STARLINK-38128",
              OBJECT_ID: "2026-160A",
              EPOCH: "2026-12-11T10:00:00",
              MEAN_MOTION: 15.055,
              ECCENTRICITY: 0.00018,
              INCLINATION: 53.16,
              RA_OF_ASC_NODE: 120.2,
              ARG_OF_PERICENTER: 90.0,
              MEAN_ANOMALY: 10.0,
              NORAD_CAT_ID: 100001,
              BSTAR: 0.0006,
              MEAN_MOTION_DOT: 0.0002,
            },
            {
              OBJECT_NAME: "STARLINK-31452 [DTC]",
              OBJECT_ID: "2025-110C",
              EPOCH: "2026-12-11T10:00:00",
              MEAN_MOTION: 15.725,
              ECCENTRICITY: 0.00014,
              INCLINATION: 43.0,
              RA_OF_ASC_NODE: 210.4,
              ARG_OF_PERICENTER: 82.1,
              MEAN_ANOMALY: 180.0,
              NORAD_CAT_ID: 61452,
              BSTAR: 0.001,
              MEAN_MOTION_DOT: 0.0004,
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (href.includes("ajaxauth/logout")) return new Response("", { status: 200 });
      return new Response("404", { status: 404 });
    },
  });

  const stPayload = await svcFallback.getConstellationPayload({ acceptEncoding: "" });
  const stJson = JSON.parse(stPayload.buf.toString("utf8"));
  assert.equal(stJson.source, "spacetrack-gp");
  assert.equal(stJson.tuples.length, 2);
  assert.ok(calls.some((u) => u.includes("sup-gp.php")));
  assert.ok(calls.some((u) => u.includes("gp.php?GROUP=starlink")));
  assert.ok(calls.some((u) => u.includes("ajaxauth/login")));
  assert.ok(calls.some((u) => u.includes("basicspacedata/query/class/gp")));

  svcFallback.stop();

  // 4) Zero-key independent fallback: when CelesTrak is rate-limited & no Space-Track creds exist,
  // Tier 4 daily Hugging Face 3LE CDN mirror succeeds seamlessly (including Alpha-5 & 5-digit TLEs).
  const db3 = openStore(":memory:");
  const bootApp3 = await createApp({
    db: db3,
    origin: "http://localhost:4173",
    disableRateLimit: true,
    platform: { startWorker: false, enableLiveFeeds: false },
  });
  await bootApp3.close();

  const SAMPLE_3LE = [
    "STARLINK-1008",
    "1 44714U 19074B   26344.55591745  .00233840  00000+0  16395-2 0  9996",
    "2 44714  53.1445 287.9235 0004804  76.5889 283.5665 15.72975014391794",
    "STARLINK-31452 [DTC]",
    "1 61452U 25110C   26344.46024746  .00016136  00000+0  50072-3 0  9999",
    "2 61452  43.0010 186.0342 0001945 103.3837 256.7623 15.72500000 12007",
  ].join("\n");

  const acc3le = createStarlink3leAccumulator();
  for (const line of SAMPLE_3LE.split("\n")) acc3le.ingestLine(line);
  const parsed3le = acc3le.finalize();
  assert.equal(parsed3le.tuples.length, 2);
  assert.equal(parsed3le.stats.dtc, 1);

  const svcMirror = createStarlinkService({
    db: db3,
    eventStore: createGlobeEventStore(db3),
    enabled: true,
    minValidCount: 2,
    spacetrackIdentity: "",
    spacetrackPassword: "",
    fetcher: async (url) => {
      const href = String(url);
      if (href.includes("celestrak.org")) return new Response("Blocked", { status: 403 });
      if (href.includes("huggingface.co")) return new Response(SAMPLE_3LE, { status: 200 });
      if (href.includes("MANIFEST.txt")) return new Response(SAMPLE_MANIFEST, { status: 200 });
      return new Response("404", { status: 404 });
    },
  });
  const mirrorRes = await svcMirror.getConstellationPayload({ acceptEncoding: "" });
  const mirrorJson = JSON.parse(mirrorRes.buf.toString("utf8"));
  assert.equal(mirrorJson.source, "hf-starlink-mirror");
  assert.equal(mirrorJson.tuples.length, 2);
  svcMirror.stop();

  db.close();
  db2.close();
  db3.close();
});

test("Starlink HTTP endpoint serves ETag / 304 / Vary headers and integrates cleanly with sat summary", async () => {
  const db = openStore(":memory:");
  const app = await createApp({
    db,
    origin: "http://localhost:4173",
    disableRateLimit: true,
    platform: { startWorker: false, enableLiveFeeds: false },
  });

  const res = await app.inject({ method: "GET", url: "/api/globe/sat/starlink" });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers.vary, "Accept-Encoding");
  assert.equal(res.headers["cache-control"], "no-store");
  assert.ok(res.headers.etag);
  const json = res.json();
  assert.equal(json.status, "disabled");
  assert.deepEqual(json.tuples, []);

  const res304 = await app.inject({
    method: "GET",
    url: "/api/globe/sat/starlink",
    headers: { "if-none-match": res.headers.etag },
  });
  assert.equal(res304.statusCode, 304);

  const sumRes = await app.inject({ method: "GET", url: "/api/globe/sat/summary" });
  assert.equal(sumRes.statusCode, 200);
  assert.ok(sumRes.json().starlink);
  assert.equal(sumRes.json().starlink.gatewaysCount, STARLINK_GATEWAYS.length);

  await app.close();
  db.close();
});

test("Starlink HUD renderers produce Starlink mode dock, shell/trace controls, dossiers, overhead beams & gateway directory", () => {
  const dockHtml = renderLayerTelemetryDock({
    layers: { satellites: true },
    satSummary: {
      status: "live",
      frames: [],
      orbitsCount: 19,
      starlink: {
        status: "live",
        sourceLabel: "CelesTrak SupGP (SpaceX-E)",
        stats: { total: 11158, dtc: 636, core53: 5400, gen43: 3200, polar: 1200, low33: 900, raising: 458 },
      },
    },
    satConfig: {
      mode: "starlink",
      showOrbits: false,
      showSwaths: true,
      showTerminator: true,
      showThermal: false,
      showStarlink: false,
      starlinkFilter: "all",
      showStarlinkTrails: true,
      showStarlinkTrain: true,
      showStarlinkCone: true,
      showStarlinkBeams: true,
      showStarlinkGateways: true,
    },
    satTelemetry: {
      totalCount: 19,
      activeCount: 19,
      satellites: [],
      starlink: {
        totalCount: 11158,
        activeCount: 11158,
        sourceLabel: "CelesTrak SupGP (SpaceX-E)",
        meanRmsKm: 0.162,
        stats: { total: 11158, dtc: 636, core53: 5400, gen43: 3200, polar: 1200, low33: 900, raising: 458 },
      },
    },
  });
  assert.ok(dockHtml.includes('data-sat-mode="starlink"'));
  assert.ok(dockHtml.includes("11,158 Starlink Live"));
  assert.ok(dockHtml.includes('data-starlink-filter="dtc"'));
  assert.ok(dockHtml.includes('data-sat-toggle="showStarlinkGateways"'));
  assert.ok(dockHtml.includes('data-sat-toggle="showStarlinkTrails"'));
  assert.ok(dockHtml.includes('data-starlink-gateway="gw-de-fra-pop"'));

  const slHover = renderHoverCardContent({
    id: "starlink:100001",
    type: "starlink",
    intType: "SATELLITE",
    name: "STARLINK-38128",
    lat: 50.2,
    lon: 8.6,
    data: {
      id: "starlink:100001",
      noradId: 100001,
      objectId: "2026-160A",
      agency: "SpaceX Starlink",
      sensor: "Ku/Ka Phased Array + Optical Laser ISL",
      shellLabel: "53° Core",
      altKm: 548.4,
      velKmh: 27310,
      trainSiblingsCount: 22,
      sunlight: { label: "Daylight" },
    },
  });
  assert.ok(slHover.includes("100001"));
  assert.ok(slHover.includes("22 in train"));
  assert.ok(slHover.includes("Trace Orbit &amp; Train") || slHover.includes("Trace Orbit & Train"));

  const gwHover = renderHoverCardContent({
    id: "gw-de-fra-pop",
    type: "starlink-gateway",
    intType: "SATELLITE",
    name: "Frankfurt Backbone PoP (FRA)",
    lat: 50.121,
    lon: 8.732,
    data: STARLINK_GATEWAYS.find((g) => g.id === "gw-de-fra-pop"),
  });
  assert.ok(gwHover.includes("Backbone PoP"));
  assert.ok(gwHover.includes("Trace Overhead Beams"));

  const slModal = renderDetailModal({
    selection: {
      id: "starlink:100001",
      type: "starlink",
      intType: "SATELLITE",
      name: "STARLINK-38128",
      lat: 50.2,
      lon: 8.6,
      data: {
        id: "starlink:100001",
        noradId: 100001,
        objectId: "2026-160A",
        launchGroup: "2026-160",
        shortName: "38128",
        agency: "SpaceX Starlink",
        sensor: "Ku/Ka Phased Array + Optical Laser ISL",
        shellLabel: "53° Core",
        shellFullLabel: "53° Core Broadband Shell",
        incDeg: 53.16,
        periodMin: 95.6,
        altKm: 548.4,
        velKmh: 27310,
        footprintRadiusKm: 940,
        isOperational: true,
        sunlight: { label: "Daylight", solarElevDeg: 28.4 },
        nearestGateways: [{ id: "gw-de-fra-pop", shortName: "Frankfurt PoP", name: "Frankfurt Backbone PoP (FRA)", kind: "pop", authority: "Starlink PNI", distanceKm: 18 }],
      },
    },
    starlinkTelemetry: {
      sourceLabel: "CelesTrak SupGP (SpaceX-E)",
      focusedTrainCount: 22,
      focusedLaunchGroup: "2026-160",
    },
  });
  assert.ok(slModal.includes("STARLINK ORBITAL TELEMETRY"));
  assert.ok(slModal.includes("100001"));
  assert.ok(slModal.includes("22 launch siblings"));
  assert.ok(slModal.includes('data-starlink-gateway="gw-de-fra-pop"'));
  assert.ok(slModal.includes('data-sat-follow="starlink:100001"'));

  const gwModal = renderDetailModal({
    selection: {
      id: "gw-de-fra-pop",
      type: "starlink-gateway",
      intType: "SATELLITE",
      name: "Frankfurt Backbone PoP (FRA)",
      lat: 50.121,
      lon: 8.732,
      data: STARLINK_GATEWAYS.find((g) => g.id === "gw-de-fra-pop"),
    },
    starlinkCoverage: {
      lat: 50.121,
      lon: 8.732,
      totalOverhead: 18,
      dtcOverhead: 2,
      bestElevDeg: 78.4,
      links: [
        { id: "starlink:100001", name: "STARLINK-38128", shellLabel: "53° Core", isDtc: false, elevDeg: 78.4, slantKm: 562 },
      ],
    },
  });
  assert.ok(gwModal.includes("18 active beams"));
  assert.ok(gwModal.includes("2 Direct-to-Cell"));
  assert.ok(gwModal.includes('data-starlink-jump="starlink:100001"'));

  const dirHtml = renderInfrastructureDirectory({
    layer: "satellites",
    subTab: "gateways",
    overview: { macroIndicators: [] },
    satSummary: { orbitsCount: 19, firms: { thermalHubAlerts: [], thermalPoints: [] } },
    satTelemetry: { satellites: [], starlink: { totalCount: 11158 } },
  });
  assert.ok(dirHtml.includes('data-dir-tab="starlink"'));
  assert.ok(dirHtml.includes('data-dir-tab="gateways"'));
  assert.ok(dirHtml.includes('data-starlink-gateway="gw-de-fra-pop"'));
});
