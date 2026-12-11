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
  compositeGlobalGeoColorRgba,
  createFirmsAccumulator,
  createSatelliteService,
} from "../server/globe/satellite-service.js";
import { createGlobeEventStore } from "../server/globe/event-store.js";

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
  assert.ok(issMeta && issMeta.hasLiveVideo);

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
  assert.ok(res.thermalPoints.some((p) => p.severity === "critical" && p.maxFrp === 155.4));
});

test("5-satellite GeoColor compositor blends GOES, MTG-I1, IODC, and Himawari LUT cleanly across hemispheres", () => {
  const W = 64;
  const H = 32;
  const fillRgba = (r, g, b, a = 255) => {
    const buf = Buffer.alloc(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      buf[i * 4] = r;
      buf[i * 4 + 1] = g;
      buf[i * 4 + 2] = b;
      buf[i * 4 + 3] = a;
    }
    return buf;
  };
  const himaDisk = Buffer.alloc(32 * 32 * 4);
  for (let i = 0; i < 32 * 32; i++) {
    himaDisk[i * 4] = 40;
    himaDisk[i * 4 + 1] = 190;
    himaDisk[i * 4 + 2] = 120;
    himaDisk[i * 4 + 3] = 255;
  }
  const himaLut = buildGeosToEquirectLut({ outW: W, outH: H, srcW: 32, srcH: 32, subLonDeg: 140.7 });

  // Midday UTC over Europe/Africa (subsolar ~0° lon)
  const out = compositeGlobalGeoColorRgba({
    width: W,
    height: H,
    slotMs: Date.UTC(2026, 5, 21, 12, 0, 0),
    goesEast: fillRgba(200, 120, 40),
    mtgFes: fillRgba(50, 110, 220),
    iodcNat: fillRgba(210, 190, 90),
    himawariDisk: himaDisk,
    himawariLut: himaLut,
  });

  assert.equal(out.length, W * H * 3);
  // Check equator at 0° lon (x = W/2, y = H/2) reflects MTG-I1 blue dominance
  const eqMid = ((H / 2) * W + W / 2) * 3;
  assert.ok(out[eqMid + 2] > out[eqMid]);
  // Check equator at -75° lon (x ≈ 19, y = H/2) reflects GOES-East warm channel dominance
  const eqAmericas = ((H / 2) * W + 19) * 3;
  assert.ok(out[eqAmericas] > out[eqAmericas + 2]);
  // Check pole fallback (y = 0) is non-zero clean dark slate
  assert.equal(out[0], 9);
  assert.equal(out[1], 15);
  assert.equal(out[2], 26);
});

test("satellite HTTP routes enforce strict validation, serve persisted SQLite frames, and proxy STAC safely", async () => {
  const db = openStore(":memory:");
  const app = await createApp({
    db,
    origin: "http://localhost:4173",
    disableRateLimit: true,
    platform: { startWorker: false, enableLiveFeeds: false },
  });

  // Verify migration v17 created globe_sat_blobs and serves persisted GeoColor & lightning frames
  const tinyWebp = await sharp({
    create: { width: 16, height: 8, channels: 3, background: { r: 30, g: 120, b: 190 } },
  })
    .webp()
    .toBuffer();

  db.prepare("INSERT INTO globe_sat_blobs(key, mime, bytes, updated_at) VALUES(?, ?, ?, ?)").run(
    "geocolor:20261211T0920Z",
    "image/webp",
    tinyWebp,
    Date.now(),
  );
  db.prepare("INSERT INTO globe_sat_blobs(key, mime, bytes, updated_at) VALUES(?, ?, ?, ?)").run(
    "lightning:latest",
    "image/webp",
    tinyWebp,
    Date.now(),
  );

  const summaryRes = await app.inject({ method: "GET", url: "/api/globe/sat/summary" });
  assert.equal(summaryRes.statusCode, 200);
  const sumJson = summaryRes.json();
  assert.equal(sumJson.status, "disabled");
  assert.ok(sumJson.issStream?.embedUrl.includes("youtube-nocookie.com"));
  assert.ok(Array.isArray(sumJson.mesoSectors) && sumJson.mesoSectors.length === 4);

  const orbRes = await app.inject({ method: "GET", url: "/api/globe/sat/orbits" });
  assert.equal(orbRes.statusCode, 200);
  assert.equal(orbRes.json().status, "disabled");

  const frameRes = await app.inject({
    method: "GET",
    url: "/api/globe/sat/frame/20261211T0920Z/geocolor",
  });
  assert.equal(frameRes.statusCode, 200);
  assert.equal(frameRes.headers["content-type"], "image/webp");
  assert.ok(frameRes.rawPayload.length > 10);

  const ltRes = await app.inject({
    method: "GET",
    url: "/api/globe/sat/frame/latest/lightning",
  });
  assert.equal(ltRes.statusCode, 200);
  assert.equal(ltRes.headers["content-type"], "image/webp");

  // Strict input validation & SSRF guards
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/sat/frame/bad-slot/geocolor" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/sat/frame/latest/unknown" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/sat/meso/goes99/m1" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/globe/sat/meso/goes19/m1" })).statusCode, 503);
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
              properties: { datetime: "2026-12-10T07:15:00Z", platform: "sentinel-2c", "eo:cloud_cover": 4.2 },
              assets: {
                thumbnail: {
                  href: "https://sentinel-cogs.s3.us-west-2.amazonaws.com/test/thumb.jpg",
                },
              },
            },
            {
              id: "S1C_EVIL_HOST_SCENE",
              collection: "sentinel-1-grd",
              properties: { datetime: "2026-12-11T02:10:00Z", platform: "sentinel-1c", "sar:polarizations": ["VV", "VH"] },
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
  assert.ok(passes.optical.previewUrl.startsWith("/api/globe/sat/stac-preview/"));
  // SSRF guard: non-allowlisted thumbnail host MUST be stripped to null!
  assert.equal(passes.sar.previewUrl, null);
  assert.ok(passes.nearbyThermal.length >= 1);
  assert.ok(passes.nextOverpasses.length >= 1);

  const token = passes.optical.previewUrl.split("/").pop();
  const previewBlob = await satSvc.getStacPreview(token);
  assert.equal(previewBlob.mime, "image/webp");
  assert.ok(previewBlob.buf.length > 20);

  satSvc.stop();
  db.close();
});
