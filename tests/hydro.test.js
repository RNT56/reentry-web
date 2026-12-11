import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import {
  computeRingSignedArea2,
  decodeMvtGeometry,
  extractHydroFromMvt,
} from "../server/globe/mvt-hydro.js";
import { createGlobeService } from "../server/globe/service.js";
import { openStore } from "../server/store.js";
import {
  bboxIntersectsTile,
  geoToHydroTilePx,
  HYDRO_SHADING_GLSL,
  HYDRO_TILE_INNER,
  HYDRO_TILE_PAD,
  maskRiversInsideWaterBodies,
  normalizeWaterLabelKey,
  tileCoordToLatLon,
  tileGeoBounds,
} from "../src/features/globe/hydro-system.js";

// Minimal spec-exact MVT protobuf encoder for deterministic unit & failover tests
function encodeVarint(n) {
  const bytes = [];
  let v = n >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

function encodeZigZag(n) {
  return ((n << 1) ^ (n >> 31)) >>> 0;
}

function encodeField(fieldNum, wireType, payloadBuf) {
  const tag = encodeVarint((fieldNum << 3) | wireType);
  if (wireType === 2) {
    return Buffer.concat([tag, encodeVarint(payloadBuf.length), payloadBuf]);
  }
  return Buffer.concat([tag, payloadBuf]);
}

function encodePackedVarints(fieldNum, ints) {
  const inner = Buffer.concat(ints.map((v) => encodeVarint(v)));
  return encodeField(fieldNum, 2, inner);
}

function encodeMvtValue(val) {
  if (typeof val === "string") return encodeField(1, 2, Buffer.from(val, "utf8"));
  if (typeof val === "boolean") return encodeField(7, 0, encodeVarint(val ? 1 : 0));
  if (typeof val === "number") return encodeField(4, 0, encodeVarint(val));
  return Buffer.alloc(0);
}

function encodeMvtGeomRings(rings) {
  const ints = [];
  let cx = 0;
  let cy = 0;
  for (const ring of rings) {
    ints.push((1 << 3) | 1); // MoveTo(1)
    ints.push(encodeZigZag(ring[0][0] - cx), encodeZigZag(ring[0][1] - cy));
    cx = ring[0][0];
    cy = ring[0][1];
    ints.push(((ring.length - 1) << 3) | 2); // LineTo(n-1)
    for (let i = 1; i < ring.length; i++) {
      ints.push(encodeZigZag(ring[i][0] - cx), encodeZigZag(ring[i][1] - cy));
      cx = ring[i][0];
      cy = ring[i][1];
    }
    ints.push((1 << 3) | 7); // ClosePath(1)
  }
  return ints;
}

function encodeMvtGeomLine(pts) {
  const ints = [];
  let cx = 0;
  let cy = 0;
  ints.push((1 << 3) | 1);
  ints.push(encodeZigZag(pts[0][0] - cx), encodeZigZag(pts[0][1] - cy));
  cx = pts[0][0];
  cy = pts[0][1];
  ints.push(((pts.length - 1) << 3) | 2);
  for (let i = 1; i < pts.length; i++) {
    ints.push(encodeZigZag(pts[i][0] - cx), encodeZigZag(pts[i][1] - cy));
    cx = pts[i][0];
    cy = pts[i][1];
  }
  return ints;
}

function encodeMvtGeomPoint(x, y) {
  return [(1 << 3) | 1, encodeZigZag(x), encodeZigZag(y)];
}

function buildMvtTile(layersSpec) {
  const layerBufs = [];
  for (const layer of layersSpec) {
    const keys = [];
    const keyIdx = new Map();
    const vals = [];
    const valIdx = new Map();
    const getK = (k) => {
      if (!keyIdx.has(k)) {
        keyIdx.set(k, keys.length);
        keys.push(k);
      }
      return keyIdx.get(k);
    };
    const getV = (v) => {
      const sig = `${typeof v}:${v}`;
      if (!valIdx.has(sig)) {
        valIdx.set(sig, vals.length);
        vals.push(v);
      }
      return valIdx.get(sig);
    };

    const featBufs = [];
    for (const f of layer.features) {
      const tags = [];
      for (const [k, v] of Object.entries(f.props || {})) {
        tags.push(getK(k), getV(v));
      }
      const parts = [];
      if (tags.length) parts.push(encodePackedVarints(2, tags));
      parts.push(encodeField(3, 0, encodeVarint(f.geomType)));
      parts.push(encodePackedVarints(4, f.geom));
      featBufs.push(encodeField(2, 2, Buffer.concat(parts)));
    }

    const parts = [
      encodeField(1, 2, Buffer.from(layer.name, "utf8")),
      ...featBufs,
      ...keys.map((k) => encodeField(3, 2, Buffer.from(k, "utf8"))),
      ...vals.map((v) => encodeField(4, 2, encodeMvtValue(v))),
      encodeField(5, 0, encodeVarint(layer.extent || 4096)),
    ];
    layerBufs.push(encodeField(3, 2, Buffer.concat(parts)));
  }
  return Buffer.concat(layerBufs);
}

test("MVT hydro extractor decodes OpenMapTiles polygons with island holes, waterways, labels, and gzip", () => {
  // Clockwise outer lake ring in Y-down screen coords (positive shoelace area)
  const lakeOuter = [
    [400, 400],
    [2400, 400],
    [2400, 2400],
    [400, 2400],
  ];
  // Counter-clockwise island hole inside lake (negative shoelace area)
  const islandHole = [
    [1000, 1000],
    [1000, 1600],
    [1600, 1600],
    [1600, 1000],
  ];
  const fullOceanQuad = [
    [0, 0],
    [4096, 0],
    [4096, 4096],
    [0, 4096],
  ];

  assert.ok(computeRingSignedArea2(lakeOuter.flat()) > 0);
  assert.ok(computeRingSignedArea2(islandHole.flat()) < 0);

  const mvtRaw = buildMvtTile([
    {
      name: "roads", // non-hydro layer must be skipped completely
      features: [
        { geomType: 2, props: { class: "motorway" }, geom: encodeMvtGeomLine([[0, 0], [4096, 4096]]) },
      ],
    },
    {
      name: "water",
      features: [
        {
          geomType: 3,
          props: { class: "lake", intermittent: 0 },
          geom: encodeMvtGeomRings([lakeOuter, islandHole]),
        },
        {
          geomType: 3,
          props: { class: "river", intermittent: 0 },
          geom: encodeMvtGeomRings([[[2600, 400], [3400, 400], [3400, 3200], [2600, 3200]]]),
        },
        {
          geomType: 3,
          props: { class: "swimming_pool" },
          geom: encodeMvtGeomRings([[[100, 100], [200, 100], [200, 200], [100, 200]]]),
        },
        {
          geomType: 3,
          props: { class: "ocean" },
          geom: encodeMvtGeomRings([fullOceanQuad]),
        },
      ],
    },
    {
      name: "waterway",
      features: [
        {
          geomType: 2,
          props: { class: "river", name_en: "Rhine", intermittent: 0 },
          geom: encodeMvtGeomLine([[200, 200], [1200, 1800], [2800, 3600]]),
        },
        {
          geomType: 2,
          props: { class: "river", brunnel: "tunnel", name_en: "Underground Conduit" },
          geom: encodeMvtGeomLine([[500, 500], [900, 900]]),
        },
        {
          geomType: 2,
          props: { class: "canal", intermittent: 0 },
          geom: encodeMvtGeomLine([[3000, 600], [3800, 1200]]),
        },
      ],
    },
    {
      name: "water_name",
      features: [
        { geomType: 1, props: { class: "lake", name_en: "Lake Constance" }, geom: encodeMvtGeomPoint(1400, 1400) },
        { geomType: 1, props: { class: "ocean", name_en: "Atlantic Ocean" }, geom: encodeMvtGeomPoint(2000, 2000) },
        { geomType: 1, props: { class: "sea", name_en: "Caspian Sea" }, geom: encodeMvtGeomPoint(1800, 1800) },
      ],
    },
  ]);

  // Verify both raw and gzip-compressed buffers decode identically
  for (const input of [mvtRaw, gzipSync(mvtRaw)]) {
    const out = extractHydroFromMvt(input, { source: "openfreemap", z: 7 });
    assert.equal(out.v, 1);
    assert.equal(out.ext, 1024);
    assert.equal(out.hasOceanLayer, true);
    assert.equal(out.oceanFull, true);
    assert.equal(out.waterBodies.length, 2, "Swimming pool excluded; lake + wide river kept");
    assert.equal(out.waterBodies[0].k, 0);
    assert.equal(out.waterBodies[0].r.length, 2, "Island hole preserved inside lake polygon");
    assert.equal(out.waterBodies[1].k, 1, "Wide river polygon tagged k=1");
    assert.equal(out.waterways.length, 2, "Tunnel filtered out; river + canal kept");
    assert.equal(out.waterways[0].k, 0);
    assert.equal(out.waterways[1].k, 1);
    assert.ok(out.labels.some((l) => l.n === "Rhine" && l.k === "river"));
    assert.ok(out.labels.some((l) => l.n === "Lake Constance" && l.k === "lake"));
    assert.ok(out.labels.some((l) => l.n === "Caspian Sea" && l.k === "lake"));
    assert.ok(!out.labels.some((l) => l.n === "Atlantic Ocean"));
    assert.ok(!out.labels.some((l) => l.n === "Underground Conduit"));
  }
});

test("MVT hydro extractor decodes Shortbread (VersaTiles) schema and survives corrupt payloads safely", () => {
  const sbTile = buildMvtTile([
    {
      name: "water_polygons",
      features: [
        {
          geomType: 3,
          props: { kind: "water" },
          geom: encodeMvtGeomRings([[[400, 400], [1800, 400], [1800, 1800], [400, 1800]]]),
        },
        {
          geomType: 3,
          props: { kind: "glacier" },
          geom: encodeMvtGeomRings([[[2000, 2000], [2800, 2000], [2800, 2800], [2000, 2800]]]),
        },
      ],
    },
    {
      name: "water_polygons_labels",
      features: [
        { geomType: 1, props: { name_en: "Lake Zurich" }, geom: encodeMvtGeomPoint(1100, 1100) },
      ],
    },
  ]);

  const parsed = extractHydroFromMvt(sbTile, { source: "versatiles", z: 7 });
  assert.equal(parsed.src, "versatiles");
  assert.equal(parsed.waterBodies.length, 1, "Glacier polygons must not render as liquid lakes");
  assert.ok(parsed.labels.some((l) => l.n === "Lake Zurich" && l.k === "lake"));

  // Corrupt / empty / truncated buffers must never throw
  for (const bad of [
    Buffer.alloc(0),
    Buffer.from([0xff, 0xff, 0xff, 0xff, 0x07]),
    Buffer.from([0x1a, 0x7f, 0x00, 0x01]),
    Buffer.from("not-a-protobuf-at-all"),
  ]) {
    const safe = extractHydroFromMvt(bad, { source: "openfreemap", z: 6 });
    assert.equal(safe.v, 1);
    assert.ok(Array.isArray(safe.waterBodies));
  }

  // Degenerate geometry budget cap
  const budget = { remaining: 2 };
  const clipped = decodeMvtGeometry(encodeMvtGeomLine([[0, 0], [10, 10], [20, 20], [30, 30]]), 2, budget);
  assert.equal(clipped[0].length, 4);
});

test("globe service hydro tile proxy handles OpenFreeMap discovery, 404 snapshot refresh, and VersaTiles failover", async () => {
  const db = openStore(":memory:");
  const sampleMvt = buildMvtTile([
    {
      name: "water",
      features: [
        {
          geomType: 3,
          props: { class: "lake" },
          geom: encodeMvtGeomRings([[[400, 400], [2000, 400], [2000, 2000], [400, 2000]]]),
        },
      ],
    },
  ]);
  const sampleVt = buildMvtTile([
    {
      name: "water_polygons",
      features: [
        {
          geomType: 3,
          props: { kind: "water" },
          geom: encodeMvtGeomRings([[[500, 500], [1600, 500], [1600, 1600], [500, 1600]]]),
        },
      ],
    },
  ]);

  let planetCalls = 0;
  let failoverMode = false;
  const fakeFetcher = async (url) => {
    const u = String(url);
    if (u === "https://tiles.openfreemap.org/planet") {
      planetCalls++;
      const snap = planetCalls === 1 ? "20261101_old" : "20261210_new";
      return new Response(
        JSON.stringify({ tiles: [`https://tiles.openfreemap.org/planet/${snap}/{z}/{x}/{y}.pbf`] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (u.includes("20261101_old")) {
      return new Response("rotated", { status: 404 });
    }
    if (u.includes("20261210_new")) {
      if (failoverMode) return new Response("upstream down", { status: 503 });
      return new Response(sampleMvt, {
        status: 200,
        headers: { "content-type": "application/vnd.mapbox-vector-tile" },
      });
    }
    if (u.startsWith("https://tiles.versatiles.org/tiles/osm/")) {
      return new Response(sampleVt, {
        status: 200,
        headers: { "content-type": "application/vnd.mapbox-vector-tile" },
      });
    }
    return new Response("not found", { status: 404 });
  };

  const svc = createGlobeService({ db, fetcher: fakeFetcher, enableLiveFeeds: true });

  // 1. First tile hits stale snapshot 404 -> refreshes TileJSON once -> succeeds with OpenFreeMap!
  const res1 = await svc.terrainTile("hydro", 6, 33, 22);
  assert.equal(res1.contentType, "application/json; charset=utf-8");
  const json1 = JSON.parse(res1.buf.toString("utf8"));
  assert.equal(json1.src, "openfreemap");
  assert.equal(json1.waterBodies.length, 1);
  assert.equal(planetCalls, 2);

  // 2. When OpenFreeMap fails (503), seamlessly fails over to VersaTiles!
  failoverMode = true;
  const res2 = await svc.terrainTile("hydro", 6, 34, 22);
  const json2 = JSON.parse(res2.buf.toString("utf8"));
  assert.equal(json2.src, "versatiles");
  assert.equal(json2.waterBodies.length, 1);

  svc.stop();
});

test("client hydro projection, antimeridian bbox culling, and centerline-in-lake masking invariants hold", () => {
  assert.match(HYDRO_SHADING_GLSL, /vec3 applyHydrography\(/);

  // Tile bounds & tile-pixel round-trip accuracy
  const [lonW, latS, lonE, latN] = tileGeoBounds(6, 33, 22);
  assert.ok(lonW < lonE && latS < latN);
  const [pxNW, pyNW] = geoToHydroTilePx(lonW, latN, 6, 33, 22);
  const [pxSE, pySE] = geoToHydroTilePx(lonE, latS, 6, 33, 22);
  assert.ok(Math.abs(pxNW - HYDRO_TILE_PAD) < 1e-4);
  assert.ok(Math.abs(pyNW - HYDRO_TILE_PAD) < 1e-4);
  assert.ok(Math.abs(pxSE - (HYDRO_TILE_PAD + HYDRO_TILE_INNER)) < 1e-4);
  assert.ok(Math.abs(pySE - (HYDRO_TILE_PAD + HYDRO_TILE_INNER)) < 1e-4);

  const center = tileCoordToLatLon(6, 33, 22, 512, 512, 1024);
  assert.ok(center.lon > lonW && center.lon < lonE);
  assert.ok(center.lat > latS && center.lat < latN);

  // Antimeridian wrap bbox intersection (e.g. Chukotka unwrapped to [176, 64, 184, 68] against western tile [-180..-170])
  assert.equal(bboxIntersectsTile([176, 64, 184, 68], -180, 60, -170, 70), true);
  assert.equal(bboxIntersectsTile([-184, -20, -176, -15], 170, -25, 180, -10), true);
  assert.equal(bboxIntersectsTile([5, 45, 10, 48], 20, 45, 25, 48), false);

  // Centerline masking: linear river channels (G, B) MUST be zeroed inside solid lakes (R=255) & ocean (A=255),
  // while remaining 100% intact on dry land (R=0, A=0)!
  const rgba = new Uint8Array([
    255, 240, 180, 0, // pixel 0: inside lake with overlapping river centerline -> G & B zeroed!
    0, 240, 180, 255, // pixel 1: inside ocean with overlapping river centerline -> G & B zeroed!
    0, 240, 180, 0, // pixel 2: river on dry land -> G & B preserved!
  ]);
  maskRiversInsideWaterBodies(rgba);
  assert.equal(rgba[0], 255);
  assert.equal(rgba[1], 0);
  assert.equal(rgba[2], 0);
  assert.equal(rgba[5], 0);
  assert.equal(rgba[6], 0);
  assert.equal(rgba[9], 240);
  assert.equal(rgba[10], 180);

  // Deduplication canonicalization prevents "Nile" + "Nile River" or "Rhône" + "Rhone River" duplicates
  assert.equal(normalizeWaterLabelKey("Nile"), normalizeWaterLabelKey("Nile River"));
  assert.equal(normalizeWaterLabelKey("Dnieper"), normalizeWaterLabelKey("Dnieper River"));
  assert.equal(normalizeWaterLabelKey("Lake Geneva"), normalizeWaterLabelKey("Geneva"));
  assert.equal(normalizeWaterLabelKey("Rhône"), normalizeWaterLabelKey("Rhone River"));
});
