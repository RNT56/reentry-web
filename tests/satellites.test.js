import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { openStore } from "../server/store.js";
import { createApp } from "../server/app.js";
import { buildGeosToEquirectLut, geoToFullDiskUv } from "../server/globe/geos-lut.js";
import {
  CURATED_SATELLITES,
  compileSatrec,
  computeFootprintRing,
  computeOrbitalSunlight,
  computeOrbitTrack,
  formatPassEta,
  predictNextPasses,
  propagateSatellite,
} from "../src/domain/globe-satellites.js";
import {
  compositeGlobalIrCloudRingRgba,
  createFirmsAccumulator,
  createSatelliteService,
} from "../server/globe/satellite-service.js";
import { createGlobeEventStore } from "../server/globe/event-store.js";
import {
  renderDetailModal,
  renderHoverCardContent,
  renderInfrastructureDirectory,
  renderLayerTelemetryDock,
  renderSatLightbox,
} from "../src/features/globe/hud.js";

const SAMPLE_ISS_OMM = {
  OBJECT_NAME: "ISS (ZARYA)",
  OBJECT_ID: "1998-067A",
  EPOCH: "2026-12-10T20:56:53.891808",
  MEAN_MOTION: 15.49825926,
  ECCENTRICITY: 0.0007214,
  INCLINATION: 51.6304,
  RA_OF_ASC_NODE: 145.6523,
  ARG_OF_PERICENTER: 116.1012,
  MEAN_ANOMALY: 244.072,
  EPHEMERIS_TYPE: 0,
  CLASSIFICATION_TYPE: "U",
  NORAD_CAT_ID: 25544,
  ELEMENT_SET_NO: 999,
  REV_AT_EPOCH: 59914,
  BSTAR: 0.00014332,
  MEAN_MOTION_DOT: 7.686e-5,
  MEAN_MOTION_DDOT: 0,
};

test("CGMS geostationary full-disk projection accurately maps Himawari-9 coordinates and rejects far side", () => {
  const nadir = geoToFullDiskUv(0, 140.7, 140.7);
  assert.ok(nadir);
  assert.ok(Math.abs(nadir.u - 0.5) < 1e-4);
  assert.ok(Math.abs(nadir.v - 0.5) < 1e-4);

  const tokyo = geoToFullDiskUv(35.68, 139.77, 140.7);
  assert.ok(tokyo && tokyo.v < 0.28 && tokyo.u < 0.5);

  const sydney = geoToFullDiskUv(-33.86, 151.21, 140.7);
  assert.ok(sydney && sydney.v > 0.7 && sydney.u > 0.54);

  // Antipodal point (Atlantic / South America) must be rejected as behind Earth's limb
  assert.equal(geoToFullDiskUv(0, -39.3, 140.7), null);

  const lut = buildGeosToEquirectLut({ outW: 128, outH: 64, srcW: 64, srcH: 64, subLonDeg: 140.7 });
  assert.ok(lut.colCount > 40 && lut.colCount < 128);
  const validPixels = lut.srcIndices.filter((v) => v >= 0).length;
  assert.ok(validPixels > 1000);
});

test("SGP4 orbital mechanics propagate ISS accurately, compute sunlight phase, tracks, footprints & next passes", () => {
  const issMeta = CURATED_SATELLITES.find((s) => s.noradId === 25544);
  assert.ok(issMeta && issMeta.role === "station");

  const rec = compileSatrec(SAMPLE_ISS_OMM);
  assert.ok(rec);

  const nowMs = Date.UTC(2026, 11, 11, 9, 45, 0);
  const pos = propagateSatellite(rec, issMeta, nowMs);
  assert.ok(pos);
  assert.ok(pos.altKm > 380 && pos.altKm < 460);
  assert.ok(pos.velKms > 7.4 && pos.velKms < 7.9);
  assert.ok(Math.abs(pos.lat) <= 52.5);
  assert.ok(Math.abs(pos.lon) <= 180);

  // Verify sunlit vs deep eclipse geometry
  const sunlit = computeOrbitalSunlight(-23.0, 0.0, 420, Date.UTC(2026, 11, 21, 12, 0, 0));
  assert.equal(sunlit.isGroundDaylit, true);
  assert.equal(sunlit.phase, "daylight");

  const eclipse = computeOrbitalSunlight(23.0, 180.0, 420, Date.UTC(2026, 11, 21, 12, 0, 0));
  assert.equal(eclipse.isGroundDaylit, false);
  assert.equal(eclipse.phase, "eclipse");

  const track = computeOrbitTrack(rec, nowMs, { periodMin: 93, steps: 32 });
  assert.equal(track.length, 33);
  assert.equal(track[0].length, 4);
  assert.equal(track[0][3], 0);
  assert.equal(track[32][3], 1);

  const ring = computeFootprintRing(pos.lat, pos.lon, 2000, 32);
  assert.equal(ring.length, 33);

  const passes = predictNextPasses([{ meta: issMeta, satrec: rec }], 48.0, 11.5, nowMs, {
    horizonHours: 24,
    maxPasses: 3,
  });
  assert.ok(passes.length >= 1);
  assert.ok(passes[0].etaMin > 0 && passes[0].maxElevDeg >= 5);
  assert.equal(formatPassEta(75), "1h 15m");
  assert.equal(formatPassEta(18), "18m");
});

test("NASA FIRMS 375m streaming accumulator clusters hotspots, drops noise, and correlates industrial/conflict hubs", () => {
  const acc = createFirmsAccumulator([
    {
      id: "ref-ras-tanura",
      name: "Ras Tanura Refinery",
      category: "Oil / Gas Refinery",
      kind: "industrial-flare",
      lat: 26.64,
      lon: 50.16,
      radiusKm: 45,
      degBound: 0.7,
      symbols: ["XOM", "BZ=F"],
    },
  ]);

  const rows = [
    "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,confidence,version,bright_ti5,frp,daynight",
    "26.65,50.17,345.1,0.4,0.4,2026-12-11,0815,N20,high,2.0NRT,295.0,62.5,D",
    "26.66,50.18,340.0,0.4,0.4,2026-12-11,0815,N20,nominal,2.0NRT,292.0,44.0,D",
    "10.00,10.00,300.0,0.4,0.4,2026-12-11,0815,N20,low,2.0NRT,280.0,2.1,D", // low-conf noise dropped
    "-25.00,135.00,360.0,0.4,0.4,2026-12-11,0820,N20,high,2.0NRT,301.0,155.4,D",
  ];
  for (const r of rows) acc.ingestLine(r);
  const res = acc.finalize();

  assert.equal(res.totalDetections, 4);
  assert.equal(res.highConfCount, 2);
  assert.equal(res.thermalHubAlerts.length, 1);
  assert.equal(res.thermalHubAlerts[0].nearHub.id, "ref-ras-tanura");
  assert.equal(res.thermalHubAlerts[0].kind, "industrial-flare");
  assert.equal(res.thermalHubAlerts[0].count, 2);
  assert.equal(res.thermalHubAlerts[0].maxFrp, 62.5);
  assert.equal(res.categoryCounts.industrial, 1);
  assert.equal(res.categoryCounts.wildfire, 1);
  assert.equal(res.categoryCounts.all, 2);
  assert.ok(res.thermalPoints.some((p) => p.severity === "critical" && p.maxFrp === 155.4));
});

test("5-satellite calibrated IR cloud ring compositor blends smoothly with zero clear-sky tint and detects convective anvils", () => {
  const W = 64;
  const H = 32;
  const fillRgba = (lum, a = 255) => {
    const buf = Buffer.alloc(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      buf[i * 4] = lum;
      buf[i * 4 + 1] = lum;
      buf[i * 4 + 2] = lum;
      buf[i * 4 + 3] = a;
    }
    return buf;
  };

  // Bright cold convective storm deck (240) over Europe/Africa (MTG) & warm clear sky (40) over Americas (GOES-East)
  const out = compositeGlobalIrCloudRingRgba({
    width: W,
    height: H,
    eastHimawari: fillRgba(40),
    goesWest: fillRgba(40),
    mtgFes: fillRgba(240),
    iodcIr: fillRgba(175),
  });

  assert.equal(out.length, W * H * 3);
  // Equator at 0° lon (x = W/2, y = H/2) has cold storm clouds (high R, high G, positive B convective anvil)
  const eqMtg = ((H / 2) * W + W / 2) * 3;
  assert.ok(out[eqMtg] > 180, `Expected high cloud coldness R, got ${out[eqMtg]}`);
  assert.ok(out[eqMtg + 2] > 100, `Expected strong convective anvil B, got ${out[eqMtg + 2]}`);
  // Equator at -75° lon (x ≈ 19, y = H/2) is clear warm surface -> R near 0 (100% transparent in 3D shader)
  const eqAmericas = ((H / 2) * W + 19) * 3;
  assert.ok(out[eqAmericas] < 20, `Expected near-zero clear sky R over Americas, got ${out[eqAmericas]}`);
  // Polar boundary (y = 0) smoothly fades to 0
  assert.equal(out[0], 0);
});

test("satellite HTTP routes enforce strict validation, serve persisted SQLite frames, and keep CSP free of video embeds", async () => {
  const db = openStore(":memory:");
  const app = await createApp({
    db,
    origin: "http://localhost:4173",
    disableRateLimit: true,
    platform: { startWorker: false, enableLiveFeeds: false },
  });

  // Verify migration v17 created globe_sat_blobs and serves persisted IR cloud & VIIRS global textures
  const tinyWebp = await sharp({
    create: { width: 16, height: 8, channels: 3, background: { r: 30, g: 120, b: 190 } },
  })
    .webp()
    .toBuffer();

  db.prepare("INSERT INTO globe_sat_blobs(key, mime, bytes, updated_at) VALUES(?, ?, ?, ?)").run(
    "irring:20261211T0920Z",
    "image/webp",
    tinyWebp,
    Date.now(),
  );
  db.prepare("INSERT INTO globe_sat_blobs(key, mime, bytes, updated_at) VALUES(?, ?, ?, ?)").run(
    "viirs-day:2026-12-10",
    "image/webp",
    tinyWebp,
    Date.now(),
  );

  const summaryRes = await app.inject({ method: "GET", url: "/api/globe/sat/summary" });
  assert.equal(summaryRes.statusCode, 200);
  const sumJson = summaryRes.json();
  assert.equal(sumJson.status, "disabled");
  assert.equal(sumJson.issStream, undefined);
  assert.equal(sumJson.mesoSectors, undefined);
  assert.ok(!String(summaryRes.headers["content-security-policy"] || "").includes("youtube"));

  const orbRes = await app.inject({ method: "GET", url: "/api/globe/sat/orbits" });
  assert.equal(orbRes.statusCode, 200);
  assert.equal(orbRes.json().status, "disabled");

  const frameRes = await app.inject({
    method: "GET",
    url: "/api/globe/sat/frame/20261211T0920Z/ir-clouds",
  });
  assert.equal(frameRes.statusCode, 200);
  assert.equal(frameRes.headers["content-type"], "image/webp");
  assert.ok(frameRes.rawPayload.length > 10);

  const viirsRes = await app.inject({
    method: "GET",
    url: "/api/globe/sat/frame/latest/viirs-day?date=2026-12-10",
  });
  assert.equal(viirsRes.statusCode, 200);
  assert.equal(viirsRes.headers["content-type"], "image/webp");

  // Strict input validation, removed Meso route (404), date bounds, & SSRF guards
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/sat/frame/bad-slot/ir-clouds" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/sat/frame/not-a-date/viirs-day" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/sat/frame/2026-02-30/viirs-day" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/sat/frame/2020-01-01/viirs-night" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/sat/frame/latest/unknown" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/sat/meso/goes19/m1" })).statusCode, 404);
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/sat/passes?lat=999&lon=10" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/sat/stac-preview/not-a-valid-hex" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/terrain-tile/viirs-night/9/10/10" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/terrain-tile/viirs-day/5/10/10" })).statusCode, 503);

  const offlinePasses = await app.inject({ method: "GET", url: "/api/globe/sat/passes?lat=26.5&lon=56.2" });
  assert.equal(offlinePasses.statusCode, 200);
  assert.equal(offlinePasses.json().live, false);

  await app.close();
  db.close();
});

test("satelliteService ingests mocked CelesTrak, FIRMS, and Element 84 STAC previews with allowlist enforcement", async () => {
  const db = openStore(":memory:");
  // Apply migrations via minimal app init
  const bootApp = await createApp({
    db,
    origin: "http://localhost:4173",
    disableRateLimit: true,
    platform: { startWorker: false, enableLiveFeeds: false },
  });
  await bootApp.close();

  const sampleJpg = await sharp({
    create: { width: 32, height: 32, channels: 3, background: { r: 60, g: 150, b: 200 } },
  })
    .jpeg()
    .toBuffer();

  const mockFetcher = async (url) => {
    const href = String(url);
    if (href.includes("celestrak.org")) {
      return new Response(JSON.stringify([SAMPLE_ISS_OMM]), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (href.includes("firms.modaps.eosdis.nasa.gov")) {
      const csv = [
        "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,confidence,version,bright_ti5,frp,daynight",
        "26.56,56.25,350.0,0.4,0.4,2026-12-11,0900,N20,high,2.0NRT,300.0,88.2,D",
      ].join("\n");
      return new Response(csv, { status: 200, headers: { "content-type": "text/csv" } });
    }
    if (href.includes("earth-search.aws.element84.com/v1/search")) {
      return new Response(
        JSON.stringify({
          features: [
            {
              id: "S2C_TEST_SCENE",
              collection: "sentinel-2-l2a",
              bbox: [55.8, 26.1, 56.9, 27.0],
              properties: {
                datetime: "2026-12-10T07:15:00Z",
                platform: "sentinel-2c",
                "eo:cloud_cover": 4.2,
                "view:sun_elevation": 41.3,
                "grid:code": "MGRS-40RCN",
              },
              assets: {
                thumbnail: {
                  href: "https://sentinel-cogs.s3.us-west-2.amazonaws.com/test/thumb.jpg",
                },
              },
            },
            {
              id: "S1C_EVIL_HOST_SCENE",
              collection: "sentinel-1-grd",
              bbox: [55.4, 25.9, 57.1, 27.3],
              properties: {
                datetime: "2026-12-11T02:10:00Z",
                platform: "sentinel-1c",
                "sar:polarizations": ["VV", "VH"],
                "sar:instrument_mode": "IW",
                "sat:orbit_state": "descending",
                "sat:relative_orbit": 130,
              },
              assets: {
                thumbnail: {
                  href: "https://evil.example.com/ssrf.jpg",
                },
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/geo+json" } },
      );
    }
    if (href.startsWith("https://sentinel-cogs.s3.us-west-2.amazonaws.com/")) {
      return new Response(sampleJpg, { status: 200, headers: { "content-type": "image/jpeg" } });
    }
    return new Response("not found", { status: 404 });
  };

  const satSvc = createSatelliteService({
    db,
    eventStore: createGlobeEventStore(db),
    fetcher: mockFetcher,
    enabled: true,
  });

  const orbits = await satSvc.getOrbits({ force: true });
  assert.equal(orbits.count, 1);
  assert.equal(orbits.entries[0].meta.noradId, 25544);

  await satSvc.refreshFirms({ force: true });
  const passes = await satSvc.getLocationPasses(26.56, 56.25);
  assert.equal(passes.live, true);
  assert.equal(passes.optical.platform, "SENTINEL-2C");
  assert.equal(passes.optical.cloudCoverPct, 4.2);
  assert.equal(passes.optical.mgrsTile, "40RCN");
  assert.equal(passes.optical.sunElevationDeg, 41.3);
  assert.deepEqual(passes.optical.bbox, [55.8, 26.1, 56.9, 27.0]);
  assert.ok(passes.optical.previewUrl.startsWith("/api/globe/sat/stac-preview/"));
  assert.ok(passes.optical.fullPreviewUrl.endsWith("?size=full"));
  // SSRF guard: non-allowlisted thumbnail host MUST be stripped to null while preserving radar telemetry!
  assert.equal(passes.sar.previewUrl, null);
  assert.equal(passes.sar.orbitState, "descending");
  assert.equal(passes.sar.instrumentMode, "IW");
  assert.equal(passes.sar.relativeOrbit, 130);
  assert.ok(passes.nearbyThermal.length >= 1);
  assert.ok(passes.nextOverpasses.length >= 1);

  const token = passes.optical.previewUrl.split("/").pop();
  const previewBlob = await satSvc.getStacPreview(token);
  assert.equal(previewBlob.mime, "image/webp");
  assert.ok(previewBlob.buf.length > 20);
  const fullBlob = await satSvc.getStacPreview(token, { size: "full" });
  assert.equal(fullBlob.mime, "image/webp");
  assert.ok(fullBlob.buf.length > 20);

  // Cached passes hit must never expose internal _rawPreviewHref and must keep preview tokens alive
  const cachedPasses = await satSvc.getLocationPasses(26.56, 56.25);
  assert.equal(cachedPasses.optical._rawPreviewHref, undefined);
  assert.equal(cachedPasses.opticalCount, 1);
  assert.equal(cachedPasses.sarCount, 1);

  satSvc.stop();
  db.close();
});

test("satellite HUD renderers produce hover cards, SAR radar card, Orbital Intel drawer, follow pill, and 1080px lightbox", () => {
  const satHover = renderHoverCardContent({
    id: "sat-s2c",
    type: "satellite",
    intType: "SATELLITE",
    name: "Sentinel-2C",
    lat: 48.2,
    lon: 11.5,
    data: {
      id: "sat-s2c",
      noradId: 60989,
      agency: "ESA Copernicus",
      sensor: "MSI 10m Multispectral",
      resolution: "10 m",
      altKm: 798.4,
      velKmh: 26850,
      sunlight: { label: "Daylight" },
      nextTransition: { label: "Eclipse in 24m" },
    },
  });
  assert.ok(satHover.includes("798.4 km"));
  assert.ok(satHover.includes("26,850 km/h"));
  assert.ok(satHover.includes("Orbital Dossier"));
  assert.ok(satHover.includes("Eclipse in 24m"));

  const thermalHover = renderHoverCardContent({
    id: "firms:123",
    type: "firms-thermal",
    intType: "GEOINT",
    severity: "critical",
    name: "Thermal Anomaly · Ras Tanura",
    lat: 26.64,
    lon: 50.16,
    data: {
      maxFrp: 142.8,
      totalFrp: 412.0,
      count: 19,
      highConfCount: 8,
      region: "Middle East",
      latestUtc: "2026-12-11 0815",
      nearHub: { name: "Ras Tanura", category: "Oil / Gas Refinery", km: 6, symbols: ["XOM"] },
    },
  });
  assert.ok(thermalHover.includes("142.8 MW"));
  assert.ok(thermalHover.includes("19 VIIRS 375m"));
  assert.ok(thermalHover.includes("Inspect 10m Pass"));
  assert.ok(thermalHover.includes('data-select-stock="XOM"'));

  const modalHtml = renderDetailModal({
    selection: {
      id: "sat-probe:26.50:56.20",
      type: "sat-probe",
      intType: "SATELLITE",
      name: "Orbital Recon · 26.50°N, 56.20°E",
      lat: 26.5,
      lon: 56.2,
      data: { subType: "On-Demand Reconnaissance Probe" },
    },
    satPassesDetail: {
      optical: {
        platform: "SENTINEL-2C",
        kind: "optical",
        datetime: "2026-12-10T07:15:00Z",
        cloudCoverPct: 4.2,
        mgrsTile: "40RCN",
        sunElevationDeg: 41.3,
        bbox: [55.8, 26.1, 56.9, 27.0],
        previewUrl: "/api/globe/sat/stac-preview/0123456789abcdef0123",
        fullPreviewUrl: "/api/globe/sat/stac-preview/0123456789abcdef0123?size=full",
      },
      sar: {
        platform: "SENTINEL-1C",
        kind: "sar",
        datetime: "2026-12-11T02:10:00Z",
        orbitState: "ascending",
        relativeOrbit: 88,
        instrumentMode: "IW",
        polarizations: ["VV", "VH"],
        bbox: [55.4, 25.9, 57.1, 27.3],
        previewUrl: null,
      },
      nextOverpasses: [{ shortName: "Sentinel-2C", resolution: "10 m", isDaylight: true, maxElevDeg: 64, etaMin: 22 }],
      nearbyThermal: [{ id: "firms:77", maxFrp: 88.2, count: 5, distanceKm: 12, latestUtc: "2026-12-11 0900", severity: "elevated" }],
    },
  });
  assert.ok(modalHtml.includes("Optical + SAR Swaths"));
  assert.ok(modalHtml.includes("1080px ⤢"));
  assert.ok(modalHtml.includes("<em>ASC</em>"));
  assert.ok(modalHtml.includes('data-sat-open-thermal="firms:77"'));
  assert.ok(!modalHtml.includes("youtube"));

  const dockHtml = renderLayerTelemetryDock({
    layers: { satellites: true },
    satSummary: { status: "live", frames: [{ slotId: "20261211T1030Z", validUtcIso: "2026-12-11T10:30:00Z" }], orbitsCount: 19, firms: { thermalPoints: [], thermalHubAlerts: [], categoryCounts: { all: 0, conflict: 0, industrial: 0, mine: 0, wildfire: 0 } } },
    satConfig: { mode: "clouds", showOrbits: true, showSwaths: true, showTerminator: true, showThermal: true, roleFilter: "all", thermalFilter: "all", framePos: 0, viirsDateOffset: 1 },
    satTelemetry: { totalCount: 19, activeCount: 19, satellites: [{ id: "sat-s2c", name: "Sentinel-2C", shortName: "Sentinel-2C" }] },
    followSatId: "sat-s2c",
  });
  assert.ok(dockHtml.includes("Locked: Sentinel-2C ×"));
  assert.ok(dockHtml.includes('data-open-directory="satellites"'));

  const dirHtml = renderInfrastructureDirectory({
    layer: "satellites",
    subTab: "orbits",
    overview: { macroIndicators: [] },
    satSummary: { orbitsCount: 1, firms: { thermalHubAlerts: [], thermalPoints: [] } },
    satTelemetry: {
      satellites: [
        { id: "sat-s1c", name: "Sentinel-1C", shortName: "Sentinel-1C", role: "sar", agency: "ESA", sensor: "C-SAR", resolution: "10 m", altKm: 699, velKmh: 27034, lat: 12, lon: 44, sunlight: { label: "Daylight" } },
      ],
    },
  });
  assert.ok(dirHtml.includes('data-hover-marker="sat-s1c"'));
  assert.ok(dirHtml.includes("SAR RADAR"));

  const lbHtml = renderSatLightbox({
    url: "/api/globe/sat/stac-preview/0123456789abcdef0123?size=full",
    title: "SENTINEL-2C · 10m Optical",
    subtitle: "2026-12-10 07:15Z · MGRS 40RCN",
  });
  assert.ok(lbHtml.includes("?size=full"));
  assert.ok(lbHtml.includes("MGRS 40RCN"));
});
