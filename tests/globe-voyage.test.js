import test from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../server/store.js";
import { migratePlatform } from "../server/platform/schema.js";
import { createGlobeEventStore } from "../server/globe/event-store.js";
import { createGlobeService } from "../server/globe/service.js";
import {
  detectDeparture,
  estimateRoute,
  matchLeg,
  normalizeTrack,
  portByName,
  resolveIntent,
  vesselEvidence,
} from "../server/globe/voyage-service.js";
import { miles, seaPath, water } from "../server/globe/sea-path.js";
import {
  aisNumber,
  isFix,
  mergeFleet,
  preferredReport,
  reportTime,
  vesselQuery,
  vesselResult,
  voyageAt,
  wrappedBounds,
} from "../src/domain/globe-voyage.js";
import { voyagePanel, voyageChart } from "../src/features/globe/voyage-panel.js";
import {
  resolveEntityProvenance,
  renderInfrastructureDirectoryList,
} from "../src/features/globe/hud.js";

const now = Math.floor((Date.now() - 86400000) / 1000) * 1000;
const id = "123456789";
const minute = 60000;
const point = (fields = {}) => ({
  id,
  properties: { mmsi: id, seen: now, heading: 511, sog: 4, destination: "FOR ORDERS", ...fields },
  geometry: { type: "Point", coordinates: [-0.059090909, 54.71109091] },
});
const track = (coords, extra = {}) => ({
  geometry: { type: "LineString", coordinates: coords },
  properties: {
    mmsi: id,
    times: coords.map((_, i) => now + (i - coords.length) * minute * 10),
    ...extra,
  },
});

test("AIS numeric parsing keeps legitimate zeros and never supplies a time or course", () => {
  for (const key of [null, undefined, "", false, 360, 511, -1]) assert.equal(aisNumber(key), null);
  assert.equal(aisNumber("0"), 0);
  assert.equal(aisNumber(102.3, 102.3), null);
  assert.ok(isFix({ lat: 0, lon: 20 }));
  assert.ok(isFix({ lat: 88, lon: 0 }));
  for (const p of [
    { lat: 0, lon: 0 },
    { lat: undefined, lon: -1 },
    { lat: 99, lon: 3 },
    { lat: 3, lon: 185 },
  ])
    assert.equal(isFix(p), false);
  assert.equal(reportTime(now / 1000, now), now);
  assert.equal(reportTime(now + 90000, now), null);
  assert.equal(reportTime(null, now), null);
});

test("typed vessel lookup validates IMO and preserves leading zeros", () => {
  assert.equal(vesselQuery("MMSI 012345678").id, "012345678");
  assert.equal(vesselQuery("IMO 9768382").type, "IMO");
  for (const input of ["IMO 9768381", "000000000", "NVDA", "123.4", "1234567890"])
    assert.equal(vesselQuery(input), null);
  assert.equal(vesselResult("9768382", [{ mmsi: id, imo: 9768382 }]).id, "ais:" + id);
  assert.equal(vesselResult(id, []).id, "ais:" + id);
});

test("fleet reconciliation rejects rewinds, conflicts, duplicates and null fixes", () => {
  const a = { mmsi: id, seenAt: now, lat: 50, lon: 2, imo: "9768382" };
  const old = { ...a, lat: 49, seenAt: now - 60000 };
  const b = { ...a, mmsi: "987654321" };
  assert.deepEqual(mergeFleet([a], [old, b, b, { ...b, mmsi: "0", lat: NaN }]), [a, b]);
  assert.match(preferredReport(a, { ...a, lat: 48 }).conflict, /Conflicting/);
  assert.match(preferredReport(a, { ...a, imo: "other" }).conflict, /Identity/);
  assert.equal(preferredReport({ ...a, lon: 180 }, { ...a, lon: -180 }).conflict, undefined);
});

test("a gap, missing timestamp or impossible jump can never contribute track miles", () => {
  const coords = [
    [1, 52],
    [1.01, 52],
    [1.04, 52],
    [1.05, 52],
    [10, 50],
  ];
  const v = normalizeTrack(track(coords, { breaks: [2], simplified: true }), null, now);
  assert.deepEqual(
    v.segments.map((s) => s.length),
    [2, 2, 1],
  );
  assert.equal(v.trackPointsCount, 5);
  assert.equal(v.segments[2][0].breakBefore, "Position jump");
  assert.ok(Math.abs(v.trackDistanceNm - 0.74) < 0.06);
  for (const extra of [{ times: [] }, { breaks: ["1"] }, { times: coords.map(() => null) }]) {
    assert.equal(normalizeTrack(track(coords, extra), null, now).trackDistanceNm, 0);
  }
  const rejected = normalizeTrack(track([[1, 52], null, [1.02, 52]]), null, now);
  assert.equal(rejected.rejected, 1);
  assert.equal(rejected.trackDistanceNm, 0);
});

test("antimeridian tracks retain precision, cover a small window and render without a false chord", () => {
  const v = normalizeTrack(
    track([
      [179.97, 55],
      [-179.98, 55],
    ]),
    null,
    now,
  );
  assert.equal(v.segments.length, 1);
  const b = wrappedBounds(v.segments[0]);
  assert.ok(b.span < 0.06 && Math.abs(b.lon) > 179);
  assert.ok(v.trackDistanceNm < 2);
  assert.doesNotMatch(voyageChart(v, []), /NaN|Infinity/);
});

test("the newest fix wins independently of point and track arrival, even for one-point histories", async () => {
  const history = track([[2.01, 54.02]], { times: [now] });
  history.geometry = { type: "Point", coordinates: [2.01, 54.02] };
  const v = await vesselEvidence(id, point({ seen: now - minute }), history, null, now);
  assert.deepEqual([v.lat, v.lon, v.heading, v.sog], [54.02, 2.01, null, null]);
  assert.equal(v.nextCall, null);
  assert.equal(v.route, null);
  assert.equal(v.trackPointsCount, 1);
  assert.equal(await vesselEvidence("987654321", point(), history, null, now), null);
  const noFix = await vesselEvidence(id, null, track([[3, 54]], { mmsi: "111111111" }), null, now);
  assert.equal(noFix.lat, null);
  assert.equal(noFix.live, false);
  const unknown = await vesselEvidence(id, point({ seen: null }), null, null, now);
  assert.equal(unknown.seenAt, null);
  assert.equal(unknown.live, false);
});

test("declarations, mooring evidence and unknown intent remain distinct", () => {
  const { departure, nextCall } = resolveIntent("NL RTM > GB TYN@@");
  assert.equal(departure.code, "NLRTM");
  assert.equal(nextCall.status, "Declared");
  assert.equal(portByName("SG SIN").name, "Singapore");
  for (const text of ["FOR ORDERS", "Rotterdam Anchorage", "Portland", "TBA", "NLRTM / SGSIN", ""])
    assert.equal(resolveIntent(text).nextCall, null);
  const p = portByName("ISTHH");
  const reports = [0, 1, 2, 3, 4].map((i) => ({
    lat: p.lat + (i < 3 ? 0 : 0.1),
    lon: p.lon,
    seenAt: now + i * 15 * minute,
    sog: i < 3 ? 0.1 : 14,
    status: i < 3 ? 5 : 0,
  }));
  assert.equal(detectDeparture([reports])?.status, "Inferred");
  assert.equal(detectDeparture([reports.map((r) => ({ ...r, status: 1 }))]), null);
  assert.equal(detectDeparture([reports.slice(0, 3), reports.slice(3)]), null);
});

test("open-water model stays off land, leaves the reported fix untouched and gates progress", async () => {
  const { departure, nextCall } = resolveIntent("NLRTM > GBTYN");
  const leg = await seaPath(departure.approach, nextCall);
  assert.ok(leg.path.every(water));
  const fix = { ...leg.path.at(-6), seenAt: now, sog: 13, cog: 301 };
  const r = await estimateRoute(departure, nextCall, fix, now);
  assert.ok(r.percent > 0 && r.percent < 100);
  assert.equal(r.path[0].lon, fix.lon);
  assert.equal(r.path[0].lat, fix.lat);
  assert.ok(
    Math.abs(r.lengthNm - r.path.slice(1).reduce((n, p, i) => n + miles(r.path[i], p), 0)) < 1e-6,
  );
  assert.equal((await estimateRoute(null, nextCall, fix, now)).percent, null);
  assert.equal((await estimateRoute(departure, nextCall, { ...fix, cog: 120 }, now)).percent, null);
  assert.equal(await estimateRoute(departure, nextCall, fix, now + 16 * minute), null);
  assert.equal(await estimateRoute(departure, nextCall, { ...fix, conflict: "jump" }, now), null);
  assert.equal(await seaPath({ lat: 52, lon: 12 }, nextCall), null);
  assert.equal(matchLeg({ path: [...leg.path, ...[...leg.path].reverse()] }, fix), null);
});

test("replay clips later fixes and current intent, age and live state", () => {
  const v = {
    ...normalizeTrack(
      track([
        [3, 51],
        [3.1, 51],
        [3.2, 51],
      ]),
      null,
      now,
    ),
    nextCall: { name: "FUTURE" },
    destination: "FUTURE",
    route: { percent: 77 },
    live: true,
    draught: 14,
    heading: 201,
  };
  const past = voyageAt(v, 1);
  assert.equal(past.trackPointsCount, 2);
  assert.equal(past.segments[0].length, 2);
  assert.equal(past.heading, null);
  assert.equal(past.draught, null);
  assert.equal(resolveEntityProvenance("vessel", past).label, "REPLAY");
  assert.doesNotMatch(voyagePanel(past, false), /FUTURE|77%/);
  assert.doesNotMatch(voyagePanel({ ...past, attribution: { source: "<script>" } }, false), /<script>/);
});

test("point and track provider failures are isolated at the service boundary", async (t) => {
  const db = openStore(":memory:");
  migratePlatform(db);
  t.after(() => db.close());
  for (const missing of ["point", "history"]) {
    const service = createGlobeService({
      db,
      fetcher: async (url) => {
        const history = String(url).includes("/track");
        if (history === (missing === "history")) throw Error("offline");
        return Response.json(
          history
            ? track([
                [1, 52],
                [1.01, 52],
              ])
            : point(),
        );
      },
    });
    const result = await service.entityDetail("vessel", id);
    assert.ok(isFix(result));
    assert.equal(result.trackPointsCount, missing === "history" ? 1 : 2);
    assert.equal(result.seenAt, missing === "history" ? now : now - 10 * minute);
    await assert.rejects(service.entityDetail("vessel", "bad"), /MMSI/);
  }
});

test("archive totals and day buckets cover the requested window even when rows are capped", (t) => {
  const db = openStore(":memory:");
  migratePlatform(db);
  t.after(() => db.close());
  const store = createGlobeEventStore(db);
  const end = Date.now(),
    day = 86400000;
  const rows = Array.from({ length: 34 }, (_, i) => ({
    id: "case-" + i,
    type: "policy",
    lat: 49,
    lon: 2,
    publishedAt: end - 60000 - i * 5000,
    severity: i === 0 ? "critical" : "normal",
  }));
  store.recordEvents([
    ...rows,
    { ...rows[0], id: "earlier", publishedAt: end - 5 * day },
    { ...rows[0], id: "legacy", type: "conflict-event", classifierVersion: 0 },
  ]);
  const data = store.queryHistory({ sinceMs: end - 3 * day, untilMs: end, limit: 10 });
  assert.equal(data.total, 34);
  assert.equal(data.events.length, 10);
  assert.equal(data.buckets.length, 4);
  assert.equal(
    data.buckets.reduce((n, b) => n + b.count, 0),
    34,
  );
  assert.equal(
    data.buckets.reduce((n, b) => n + b.critical, 0),
    1,
  );
  assert.equal(store.queryHistory({ sinceMs: end - 6 * day, untilMs: end - day }).total, 1);
});

test("the directory exposes the full fleet across pages", () => {
  const vessels = Array.from({ length: 125 }, (_, i) => ({
    id: "ais:" + (123456000 + i),
    mmsi: String(123456000 + i),
    name: "Ship " + i,
    vesselClass: "cargo",
    lat: 1,
    lon: 2,
  }));
  const params = { overview: { vessels }, layer: "vessels" };
  assert.match(renderInfrastructureDirectoryList(params), /data-dir-more/);
  assert.doesNotMatch(renderInfrastructureDirectoryList({ ...params, pageSize: 240 }), /data-dir-more/);
});

test("a fresh report outside the draw sample beats an older point without attaching stale intent", async () => {
  const fleet = {
    mmsi: id,
    seenAt: now,
    lat: 56.543219,
    lon: 1.123456,
    source: "Digitraffic",
    destination: "FOR ORDERS",
  };
  const v = await vesselEvidence(
    id,
    point({ seen: now - 60000, destination: "NL RTM > GB TYN" }),
    null,
    null,
    now,
    fleet,
  );
  assert.deepEqual([v.lat, v.lon, v.source], [fleet.lat, fleet.lon, fleet.source]);
  assert.equal(v.departure, null);
  assert.equal(v.nextCall, null);
  assert.equal(v.route, null);
  assert.equal(
    await vesselEvidence(id, point({ imo: 9768382 }), null, null, now, { ...fleet, imo: "1111111" }),
    null,
  );
});

test("incompatible positions with identical times cannot qualify for route progress", async () => {
  const v = await vesselEvidence(
    id,
    point({ destination: "NLRTM>GBTYN" }),
    track([[1, 52]], { times: [now] }),
    null,
    now,
  );
  assert.match(v.conflict, /Conflicting/);
  assert.equal(v.live, false);
  assert.equal(v.route, null);
});

test("unknown speed stays unreported in search and unstamped positions stay non-live", () => {
  const html = renderInfrastructureDirectoryList({
    layer: "vessels",
    overview: {
      vessels: [{ id: "ais:" + id, mmsi: id, name: "Test vessel", lat: 2, lon: 3, sog: null }],
    },
  });
  assert.doesNotMatch(html, /Moored|null kt/);
  assert.match(html, /Time unknown/);
});
