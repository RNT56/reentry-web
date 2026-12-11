// Generates real, high-fidelity global topography, hydrography, and landform assets
// from public-domain AWS Mapzen Terrarium DEM tiles + Natural Earth 10m/50m vector data.
// Run once (or to refresh): node scripts/build-terrain-assets.mjs

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const OUT_DIR = path.resolve("public/data/terrain");
await mkdir(OUT_DIR, { recursive: true });

const UA = "Reentry-Terrain-Builder/2.0";
const DEG2RAD = Math.PI / 180;
const HYDRO_ONLY = process.argv.includes("--hydro-only");

async function fetchBuf(url, retries = 3) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(20_000),
        headers: { "User-Agent": UA },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (i === retries - 1) throw err;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
}

async function fetchJSON(url) {
  const buf = await fetchBuf(url);
  return JSON.parse(buf.toString("utf8"));
}

// 1. Build 2048x1024 Equirectangular Global DEM (1-meter precision Terrarium RGB)
// from 64 real Mapzen Terrarium z=3 Web Mercator tiles (256x256 each = 2048x2048 Mercator)
async function buildGlobalDEM() {
  console.log("Fetching 64 real Mapzen Terrarium z=3 global elevation tiles...");
  const Z = 3;
  const N = 1 << Z; // 8
  const TILE = 256;
  const mercW = N * TILE; // 2048
  const mercH = N * TILE; // 2048
  const mercRGB = new Uint8Array(mercW * mercH * 3);

  const tasks = [];
  for (let ty = 0; ty < N; ty++) {
    for (let tx = 0; tx < N; tx++) {
      tasks.push({ tx, ty });
    }
  }

  // Fetch 8 tiles concurrently
  const CONC = 8;
  for (let i = 0; i < tasks.length; i += CONC) {
    const batch = tasks.slice(i, i + CONC);
    await Promise.all(
      batch.map(async ({ tx, ty }) => {
        const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx}/${ty}.png`;
        const png = await fetchBuf(url);
        const raw = await sharp(png).removeAlpha().raw().toBuffer();
        for (let py = 0; py < TILE; py++) {
          const dstRow = (ty * TILE + py) * mercW * 3 + tx * TILE * 3;
          const srcRow = py * TILE * 3;
          mercRGB.set(raw.subarray(srcRow, srcRow + TILE * 3), dstRow);
        }
      }),
    );
  }

  // Reproject Web Mercator (lat ±85.0511°) -> Equirectangular 2048x1024 (lat ±90°)
  const W = 2048;
  const H = 1024;
  const outRGB = new Uint8Array(W * H * 3);
  const MAX_LAT = 85.05112878;

  for (let y = 0; y < H; y++) {
    const lat = 90 - ((y + 0.5) / H) * 180;
    const clampedLat = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
    const latRad = (clampedLat * Math.PI) / 180;
    const mercNy = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) * 0.5;
    const my = Math.max(0, Math.min(mercH - 1, mercNy * (mercH - 1)));
    const my0 = Math.floor(my);
    const my1 = Math.min(mercH - 1, my0 + 1);
    const fy = my - my0;

    for (let x = 0; x < W; x++) {
      const mx = ((x + 0.5) / W) * mercW - 0.5;
      const mx0 = ((Math.floor(mx) % mercW) + mercW) % mercW;
      const mx1 = (mx0 + 1) % mercW;
      const fx = mx - Math.floor(mx);

      const decode = (px, py) => {
        const idx = (py * mercW + px) * 3;
        return mercRGB[idx] * 256 + mercRGB[idx + 1] + mercRGB[idx + 2] / 256 - 32768;
      };

      const h00 = decode(mx0, my0);
      const h10 = decode(mx1, my0);
      const h01 = decode(mx0, my1);
      const h11 = decode(mx1, my1);
      let h =
        (h00 * (1 - fx) + h10 * fx) * (1 - fy) +
        (h01 * (1 - fx) + h11 * fx) * fy;

      // Smooth polar caps beyond Mercator latitude limit
      if (lat > MAX_LAT) {
        h = Math.min(h, -1800); // Arctic Ocean
      } else if (lat < -MAX_LAT) {
        h = Math.max(h, 2400); // Antarctic Ice Sheet plateau
      }

      // Quantize to 2-meter steps in R/G (zero B) so PNG compresses ~3x smaller with zero visible banding
      const val = Math.max(0, Math.min(65535, Math.round((h + 32768) / 2) * 2));
      const r = (val >> 8) & 255;
      const g = val & 255;
      const outIdx = (y * W + x) * 3;
      outRGB[outIdx] = r;
      outRGB[outIdx + 1] = g;
      outRGB[outIdx + 2] = 0;
    }
  }

  const outPath = path.join(OUT_DIR, "dem-global.png");
  await sharp(outRGB, { raw: { width: W, height: H, channels: 3 } })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toFile(outPath);

  console.log("Wrote real global DEM:", outPath);
}

// 1b. Build 4096x2048 4K Equirectangular Global Satellite Imagery & Swiss Hillshade from 256 real Esri z=4 tiles
async function buildGlobalEsriMosaic({ name, urlForTile, outFile, z = 4, outW = 4096, outH = 2048, quality = 88 }) {
  const N = 1 << z;
  console.log(`Fetching ${N * N} real Esri ${name} z=${z} tiles (${outW}x${outH})...`);
  const TILE = 256;
  const mercW = N * TILE;
  const mercH = N * TILE;
  const mercRGB = new Uint8Array(mercW * mercH * 3);

  const tasks = [];
  for (let ty = 0; ty < N; ty++) {
    for (let tx = 0; tx < N; tx++) {
      tasks.push({ tx, ty });
    }
  }
  const CONC = 16;
  for (let i = 0; i < tasks.length; i += CONC) {
    const batch = tasks.slice(i, i + CONC);
    await Promise.all(
      batch.map(async ({ tx, ty }) => {
        const buf = await fetchBuf(urlForTile(z, tx, ty));
        const raw = await sharp(buf).resize(TILE, TILE).removeAlpha().raw().toBuffer();
        for (let py = 0; py < TILE; py++) {
          const dstRow = (ty * TILE + py) * mercW * 3 + tx * TILE * 3;
          const srcRow = py * TILE * 3;
          mercRGB.set(raw.subarray(srcRow, srcRow + TILE * 3), dstRow);
        }
      }),
    );
  }

  const W = outW;
  const H = outH;
  const outRGB = new Uint8Array(W * H * 3);
  const MAX_LAT = 85.05112878;

  for (let y = 0; y < H; y++) {
    const lat = 90 - ((y + 0.5) / H) * 180;
    const clampedLat = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
    const latRad = (clampedLat * Math.PI) / 180;
    const mercNy = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) * 0.5;
    const my = Math.max(0, Math.min(mercH - 1, mercNy * (mercH - 1)));
    const my0 = Math.floor(my);
    const my1 = Math.min(mercH - 1, my0 + 1);
    const fy = my - my0;

    for (let x = 0; x < W; x++) {
      const mx = ((x + 0.5) / W) * mercW - 0.5;
      const mx0 = ((Math.floor(mx) % mercW) + mercW) % mercW;
      const mx1 = (mx0 + 1) % mercW;
      const fx = mx - Math.floor(mx);

      const outIdx = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) {
        const v00 = mercRGB[(my0 * mercW + mx0) * 3 + c];
        const v10 = mercRGB[(my0 * mercW + mx1) * 3 + c];
        const v01 = mercRGB[(my1 * mercW + mx0) * 3 + c];
        const v11 = mercRGB[(my1 * mercW + mx1) * 3 + c];
        const v = (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
        outRGB[outIdx + c] = Math.max(0, Math.min(255, Math.round(v)));
      }
    }
  }

  const outPath = path.join(OUT_DIR, outFile);
  await sharp(outRGB, { raw: { width: W, height: H, channels: 3 } })
    .webp({ quality, effort: 5 })
    .toFile(outPath);
  console.log(`Wrote 4K global ${name}:`, outPath);
}

// Douglas-Peucker line simplification in degrees with configurable decimal precision
function simplifyLine(pts, tol, decimals = 3) {
  if (!Array.isArray(pts) || pts.length <= 2) {
    return (pts || []).map(([x, y]) => [Number(x.toFixed(decimals)), Number(y.toFixed(decimals))]);
  }
  const sqTol = tol * tol;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0;
    let idx = -1;
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
      t = Math.max(0, Math.min(1, t));
      const cx = ax + t * dx;
      const cy = ay + t * dy;
      const dSq = (px - cx) ** 2 + (py - cy) ** 2;
      if (dSq > maxD) {
        maxD = dSq;
        idx = i;
      }
    }
    if (maxD > sqTol && idx !== -1) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) out.push([Number(pts[i][0].toFixed(decimals)), Number(pts[i][1].toFixed(decimals))]);
  }
  return out;
}

// Unwrap antimeridian longitude jumps (> 180°) continuously so features crossing ±180° stay intact
function unwrapGeoCoords(pts) {
  if (!Array.isArray(pts) || !pts.length) return [];
  const out = [];
  let offset = 0;
  for (let i = 0; i < pts.length; i++) {
    const rawLon = pts[i][0];
    const lat = pts[i][1];
    if (i > 0) {
      const diff = rawLon + offset - out[i - 1][0];
      if (diff > 180) offset -= 360;
      else if (diff < -180) offset += 360;
    }
    out.push([rawLon + offset, lat]);
  }
  return out;
}

function computeBbox(coordLists) {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const pts of coordLists) {
    for (const [lon, lat] of pts) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
  return [
    Number(minLon.toFixed(3)),
    Number(minLat.toFixed(3)),
    Number(maxLon.toFixed(3)),
    Number(maxLat.toFixed(3)),
  ];
}

function flattenCoords(pts) {
  const flat = new Array(pts.length * 2);
  for (let i = 0; i < pts.length; i++) {
    flat[i * 2] = pts[i][0];
    flat[i * 2 + 1] = pts[i][1];
  }
  return flat;
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distSqPointToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

function signedDistanceToPolygon(lon, lat, rings) {
  const outer = rings[0];
  if (!pointInRing(lon, lat, outer)) return -1;
  for (let h = 1; h < rings.length; h++) {
    if (pointInRing(lon, lat, rings[h])) return -1;
  }
  let minD2 = Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length - 1; i++) {
      const d2 = distSqPointToSegment(
        lon,
        lat,
        ring[i][0],
        ring[i][1],
        ring[i + 1][0],
        ring[i + 1][1],
      );
      if (d2 < minD2) minD2 = d2;
    }
  }
  return Math.sqrt(minD2);
}

// Fast 2-pass Pole-of-Inaccessibility interior visual center so crescent/archipelago lake labels
// ALWAYS land dead-center over open water (never on dry land or inside an island hole!)
function computeLakeVisualCenter(rings) {
  const outer = rings[0];
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let sx = 0;
  let sy = 0;
  for (const [lon, lat] of outer) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    sx += lon;
    sy += lat;
  }
  let bestLon = sx / outer.length;
  let bestLat = sy / outer.length;
  let bestDist = signedDistanceToPolygon(bestLon, bestLat, rings);

  const w = maxLon - minLon;
  const h = maxLat - minLat;
  if (w > 0.005 && h > 0.005) {
    const N = 9;
    for (let gy = 0; gy < N; gy++) {
      const lat = minLat + ((gy + 0.5) / N) * h;
      for (let gx = 0; gx < N; gx++) {
        const lon = minLon + ((gx + 0.5) / N) * w;
        const d = signedDistanceToPolygon(lon, lat, rings);
        if (d > bestDist) {
          bestDist = d;
          bestLon = lon;
          bestLat = lat;
        }
      }
    }
    if (bestDist > 0) {
      const rw = w / N;
      const rh = h / N;
      for (let gy = -2; gy <= 2; gy++) {
        const lat = bestLat + (gy / 2.5) * rh;
        for (let gx = -2; gx <= 2; gx++) {
          const lon = bestLon + (gx / 2.5) * rw;
          const d = signedDistanceToPolygon(lon, lat, rings);
          if (d > bestDist) {
            bestDist = d;
            bestLon = lon;
            bestLat = lat;
          }
        }
      }
    }
  }
  // Wrap back into [-180, 180]
  while (bestLon > 180) bestLon -= 360;
  while (bestLon < -180) bestLon += 360;
  return [Number(bestLon.toFixed(3)), Number(bestLat.toFixed(3))];
}

function ringAreaAbs(ring) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return Math.abs(a) * 0.5;
}

function arcLengthMidpoint(pts) {
  if (!pts.length) return [0, 0];
  if (pts.length === 1) return pts[0];
  let total = 0;
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    segs.push(d);
    total += d;
  }
  if (total <= 1e-6) return pts[Math.floor(pts.length / 2)];
  const half = total * 0.5;
  let acc = 0;
  for (let i = 0; i < segs.length; i++) {
    if (acc + segs[i] >= half) {
      const t = segs[i] > 0 ? (half - acc) / segs[i] : 0;
      let lon = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t;
      const lat = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t;
      while (lon > 180) lon -= 360;
      while (lon < -180) lon += 360;
      return [Number(lon.toFixed(3)), Number(lat.toFixed(3))];
    }
    acc += segs[i];
  }
  return pts[Math.floor(pts.length / 2)];
}

function formatLakeDisplayName(rawName, featurecla = "") {
  const n = String(rawName || "").replace(/\s+/g, " ").trim();
  if (!n || /^_?untitled/i.test(n)) return "";
  if (
    /\b(lake|lakes|sea|reservoir|lagoon|laguna|lago|lagoa|salar|lough|loch|see|meer|ozero|nuur|dam|bay|gulf|sound|fjord|pond|marsh|basin|pool|water|broad|tarn|mere|etang|étang|lac|bahr|chott|shott|sabkhat|liman|khor|ijsselmeer|markermeer|wadden|great salt)\b/i.test(
      n,
    )
  ) {
    if (/^great salt$/i.test(n)) return "Great Salt Lake";
    return n;
  }
  if (/reservoir/i.test(featurecla)) return `${n} Reservoir`;
  return `Lake ${n}`;
}

function isEphemeralSaltPlaya(name, featurecla, bbox) {
  if (!/alkaline|playa|salt/i.test(featurecla || "")) return false;
  const n = String(name || "").toLowerCase();
  // Australian Outback dry salt pans (Lake Eyre, Torrens, Gairdner, Frome, Mackay, Amadeus, etc.)
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const inOutback = minLon >= 114 && maxLon <= 143 && minLat >= -35 && maxLat <= -17;
  if (inOutback) return true;
  if (/\b(eyre|torrens|gairdner|frome|mackay|amadeus|barlee|carnegie|everard|kumpupintil|salar|makgadikgadi|etosha|chott|shott)\b/i.test(n)) {
    return true;
  }
  return false;
}

// 2. Build Real Natural Earth 10m Scale-Rank Rivers + Europe & North America Supplements
//    (ZERO lake centerlines, true progressive strokeweig tapering, 100m coordinate precision!)
async function buildHydroData() {
  const NE_BASE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/";
  console.log("Fetching Natural Earth 10m scale-rank rivers + lakes (+ Europe & North America supplements)...");
  const [
    riversGlobal,
    riversEu,
    riversNa,
    lakesGlobal,
    lakesEu,
    lakesNa,
  ] = await Promise.all([
    fetchJSON(`${NE_BASE}ne_10m_rivers_lake_centerlines_scale_rank.geojson`),
    fetchJSON(`${NE_BASE}ne_10m_rivers_europe.geojson`),
    fetchJSON(`${NE_BASE}ne_10m_rivers_north_america.geojson`),
    fetchJSON(`${NE_BASE}ne_10m_lakes.geojson`),
    fetchJSON(`${NE_BASE}ne_10m_lakes_europe.geojson`),
    fetchJSON(`${NE_BASE}ne_10m_lakes_north_america.geojson`),
  ]);

  // ── A. Process Rivers (strip ALL Lake Centerlines!) ──
  const rivers = [];
  const riverLabelCandidates = new Map();

  const ingestRivers = (geo, isSupplement = false) => {
    for (const feat of geo.features || []) {
      const p = feat.properties || {};
      const cla = String(p.featurecla || "");
      // CRITICAL: Never draw fake river lines through the middle of lakes!
      if (/lake\s*centerline/i.test(cla)) continue;

      const rawRank = Number(p.scalerank ?? (isSupplement ? 10 : 7));
      const rank = Math.max(1, Math.min(12, Math.round(Number.isFinite(rawRank) ? rawRank : 8)));
      const rawWeight = Number(p.strokeweig);
      // Guard against upstream Natural Earth strokeweig typos (e.g. minor rank-10 creek tagged 1.5)
      const maxWForRank =
        rank <= 2 ? 2.2 : rank <= 4 ? 1.5 : rank <= 6 ? 0.65 : rank <= 8 ? 0.42 : 0.28;
      const weight = Number(
        Math.max(
          0.12,
          Math.min(
            maxWForRank,
            Number.isFinite(rawWeight) && rawWeight > 0
              ? rawWeight
              : Math.max(0.15, 0.9 - rank * 0.08),
          ),
        ).toFixed(2),
      );
      const intermittent = /intermittent/i.test(cla) ? 1 : 0;
      const kind = /canal/i.test(cla) ? 1 : 0;
      const name = String(p.name_en || p.name || "").replace(/\s+/g, " ").trim();
      const geom = feat.geometry;
      if (!geom) continue;

      const tol =
        rank <= 3 || weight >= 0.6
          ? 0.014
          : rank <= 6
            ? 0.020
            : rank <= 9
              ? 0.026
              : 0.032;

      const rawLines =
        geom.type === "LineString"
          ? [geom.coordinates]
          : geom.type === "MultiLineString"
            ? geom.coordinates
            : [];

      const unwrappedLines = [];
      for (const line of rawLines) {
        if (!Array.isArray(line) || line.length < 2) continue;
        const uw = unwrapGeoCoords(line);
        const simp = simplifyLine(uw, tol, 3);
        if (simp.length >= 2) unwrappedLines.push(simp);
      }
      if (!unwrappedLines.length) continue;

      const bbox = computeBbox(unwrappedLines);
      rivers.push({
        n: name || null,
        r: rank,
        w: weight,
        k: kind,
        i: intermittent,
        b: bbox,
        s: unwrappedLines.map(flattenCoords),
        _lines: unwrappedLines,
      });

      // Track highest-discharge / longest mainstem segment per named river for clean labeling
      if (name && !intermittent && rank <= 8 && !/^_?untitled/i.test(name)) {
        const key = name.toLowerCase();
        let bestSeg = unwrappedLines[0];
        let bestLen = 0;
        for (const seg of unwrappedLines) {
          let len = 0;
          for (let j = 0; j < seg.length - 1; j++) {
            len += Math.hypot(seg[j + 1][0] - seg[j][0], seg[j + 1][1] - seg[j][1]);
          }
          if (len > bestLen) {
            bestLen = len;
            bestSeg = seg;
          }
        }
        const score = weight * 12 + (13 - rank) * 2 + Math.min(20, bestLen);
        const prev = riverLabelCandidates.get(key);
        if (!prev || score > prev.score) {
          const [lon, lat] = arcLengthMidpoint(bestSeg);
          const minLabel = Number(p.min_label ?? rank);
          riverLabelCandidates.set(key, {
            n: name,
            k: "river",
            r: Math.max(1, Math.min(8, Math.round(Math.min(rank, Number.isFinite(minLabel) ? minLabel : rank)))),
            w: weight,
            lat,
            lon,
            score,
          });
        }
      }
    }
  };

  ingestRivers(riversGlobal, false);
  ingestRivers(riversEu, true);
  ingestRivers(riversNa, true);

  // ── B. Process 10m Lakes + Preserve ALL Island Holes! ──
  const lakes = [];
  const lakeLabelCandidates = new Map();

  const ingestLakes = (geo, isSupplement = false) => {
    for (const feat of geo.features || []) {
      const p = feat.properties || {};
      const cla = String(p.featurecla || "Lake");
      const rawRank = Number(p.scalerank ?? (isSupplement ? 10 : 6));
      const rank = Math.max(0, Math.min(12, Math.round(Number.isFinite(rawRank) ? rawRank : 6)));
      const rawName = String(p.name_en || p.name || "").replace(/\s+/g, " ").trim();
      const dispName = formatLakeDisplayName(rawName, cla);
      const geom = feat.geometry;
      if (!geom) continue;

      const rawPolys =
        geom.type === "Polygon"
          ? [geom.coordinates]
          : geom.type === "MultiPolygon"
            ? geom.coordinates
            : [];

      const tol = rank <= 2 ? 0.010 : rank <= 5 ? 0.015 : rank <= 8 ? 0.020 : 0.024;
      const cleanPolys = [];
      const allRingsForBbox = [];

      for (const poly of rawPolys) {
        if (!Array.isArray(poly) || !poly.length) continue;
        const outerRaw = poly[0];
        if (!Array.isArray(outerRaw) || outerRaw.length < 4) continue;
        const outerUw = unwrapGeoCoords(outerRaw);
        const outerSimp = simplifyLine(outerUw, tol, 3);
        if (outerSimp.length < 4) continue;
        // Close ring explicitly if simplification nudged endpoints
        const first = outerSimp[0];
        const last = outerSimp[outerSimp.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) outerSimp.push([first[0], first[1]]);

        const rings = [outerSimp];
        allRingsForBbox.push(outerSimp);

        // Preserve island holes (e.g. Manitoulin, Olkhon, Isle Royale, Ukerewe, Valaam!)
        for (let h = 1; h < poly.length; h++) {
          const holeRaw = poly[h];
          if (!Array.isArray(holeRaw) || holeRaw.length < 4) continue;
          const holeUw = unwrapGeoCoords(holeRaw);
          const holeSimp = simplifyLine(holeUw, Math.min(tol, 0.014), 3);
          if (holeSimp.length < 4) continue;
          const hf = holeSimp[0];
          const hl = holeSimp[holeSimp.length - 1];
          if (hf[0] !== hl[0] || hf[1] !== hl[1]) holeSimp.push([hf[0], hf[1]]);
          rings.push(holeSimp);
        }
        cleanPolys.push(rings);
      }
      if (!cleanPolys.length) continue;

      const bbox = computeBbox(allRingsForBbox);
      const ephemeral = isEphemeralSaltPlaya(rawName, cla, bbox) ? 1 : 0;
      const kind = /reservoir/i.test(cla) ? 1 : /alkaline/i.test(cla) ? 2 : 0;

      // Pick largest polygon ring for interior visual center label anchor
      let largestPoly = cleanPolys[0];
      let largestArea = ringAreaAbs(cleanPolys[0][0]);
      for (let idx = 1; idx < cleanPolys.length; idx++) {
        const a = ringAreaAbs(cleanPolys[idx][0]);
        if (a > largestArea) {
          largestArea = a;
          largestPoly = cleanPolys[idx];
        }
      }
      const [lx, ly] = computeLakeVisualCenter(largestPoly);

      lakes.push({
        n: dispName || null,
        r: rank,
        k: kind,
        i: ephemeral,
        b: bbox,
        c: [lx, ly],
        p: cleanPolys.map((poly) => poly.map(flattenCoords)),
        _polys: cleanPolys,
      });

      if (dispName && !ephemeral && rank <= 8) {
        const key = dispName.toLowerCase();
        const score = (12 - rank) * 10 + Math.min(60, largestArea * 8);
        const prev = lakeLabelCandidates.get(key);
        if (!prev || score > prev.score) {
          lakeLabelCandidates.set(key, {
            n: dispName,
            k: "lake",
            r: Math.max(1, Math.min(8, rank + 1)),
            lat: ly,
            lon: lx,
            score,
          });
        }
      }
    }
  };

  ingestLakes(lakesGlobal, false);
  ingestLakes(lakesEu, true);
  ingestLakes(lakesNa, true);

  // Add Caspian Sea label (rendered via ocean/sea marine mask rather than ne_10m_lakes)
  lakeLabelCandidates.set("caspian sea", {
    n: "Caspian Sea",
    k: "lake",
    r: 1,
    lat: 41.8,
    lon: 50.8,
    score: 999,
  });

  // ── C. Bake 4096×2048 Lossless Opaque RGB Global Hydrography Atlas (earth-hydro-global.png) ──
  // Channel R = Perennial 10m Lakes & Reservoirs (evenodd island holes!)
  // Channel G = Primary & Trunk Rivers (discharge-tapered strokeweig + exact spherical cos(lat) width!)
  // Channel B = Regional & Fine Tributary Rivers (progressive zoom reveal!)
  // Linear rivers (G & B) are strictly masked out inside lakes (R) so ZERO centerlines cross water bodies!
  console.log("Baking 4K (4096x2048) multi-channel global hydrography atlas...");
  const W = 4096;
  const H = 2048;
  const toX = (lon) => ((lon + 180) / 360) * W;
  const toY = (lat) => ((90 - lat) / 180) * H;

  const ringToSvgD = (ring, lonShift = 0) => {
    let d = "";
    for (let i = 0; i < ring.length; i++) {
      const x = toX(ring[i][0] + lonShift).toFixed(2);
      const y = toY(ring[i][1]).toFixed(2);
      d += i === 0 ? `M${x} ${y}` : `L${x} ${y}`;
    }
    return d + "Z";
  };

  // Build Lake SVG paths (Channel R — globally balanced 10m lakes r <= 9; supplements used in zoom-in tiles)
  const lakePathParts = [];
  for (const lk of lakes) {
    if (lk.i === 1 || lk.r > 9) continue; // Skip dry ephemeral Outback salt playas & regional-only micro-ponds
    const [minLon, , maxLon] = lk.b;
    const shifts = [0];
    if (maxLon > 180) shifts.push(-360);
    if (minLon < -180) shifts.push(360);
    for (const poly of lk._polys) {
      for (const sh of shifts) {
        let d = "";
        for (const ring of poly) {
          d += ringToSvgD(ring, sh);
        }
        lakePathParts.push(`<path d="${d}"/>`);
      }
    }
  }
  const lakesSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#000"/><g fill="#fff" fill-rule="evenodd">${lakePathParts.join("")}</g></svg>`;

  // Build Primary (G) and Secondary (B) River SVG paths with exact anisotropic spherical cos(lat) width!
  const primaryPaths = [];
  const secondaryPaths = [];

  for (const rv of rivers) {
    // Keep the 4K orbital atlas globally balanced across all continents (rank 1..9);
    // rank 10..12 Europe/NA regional supplements are preserved in rivers-10m.json for zoom-in tiles.
    if (rv.r > 9) continue;
    const isPrimary = rv.i === 0 && rv.r <= 5;
    const [minLon, minLat, maxLon, maxLat] = rv.b;
    const midLat = (minLat + maxLat) * 0.5;
    const cosLat = Math.max(0.28, Math.cos(midLat * DEG2RAD));

    // Estimate dominant orientation of river reach for exact spherical width compensation
    let sumDx = 0;
    let sumDy = 0;
    for (const seg of rv._lines) {
      for (let i = 0; i < seg.length - 1; i++) {
        sumDx += Math.abs(seg[i + 1][0] - seg[i][0]) * cosLat;
        sumDy += Math.abs(seg[i + 1][1] - seg[i][1]);
      }
    }
    const totalLen = Math.hypot(sumDx, sumDy) || 1;
    const cosTheta = sumDx / totalLen; // E-W component (normal is N-S -> unstretched)
    const sinTheta = sumDy / totalLen; // N-S component (normal is E-W -> stretched by 1/cosLat)
    const anisoFactor = 1 / Math.sqrt(cosTheta * cosTheta + sinTheta * sinTheta * cosLat * cosLat);

    // Base meridional width in 4K texels scaled cleanly by real discharge strokeweig
    const baseW = isPrimary
      ? Math.max(1.25, Math.min(4.2, 1.05 + Math.pow(rv.w, 0.76) * 1.90))
      : Math.max(0.92, Math.min(2.0, 0.85 + Math.pow(rv.w, 0.72) * 1.15));
    const strokeW = Math.min(5.8, baseW * Math.min(2.35, anisoFactor));

    // Subtle intensity scaling so headwaters & intermittent streams taper gracefully
    const alpha = isPrimary
      ? Math.max(0.76, Math.min(1.0, 0.72 + rv.w * 0.28))
      : rv.i === 1
        ? 0.42
        : Math.max(0.58, Math.min(0.94, 0.98 - (rv.r - 5) * 0.08));
    const lum = Math.round(alpha * 255);
    const hex = lum.toString(16).padStart(2, "0");
    const color = `#${hex}${hex}${hex}`;

    const shifts = [0];
    if (maxLon > 180) shifts.push(-360);
    if (minLon < -180) shifts.push(360);

    let d = "";
    for (const seg of rv._lines) {
      for (const sh of shifts) {
        for (let i = 0; i < seg.length; i++) {
          const x = toX(seg[i][0] + sh).toFixed(2);
          const y = toY(seg[i][1]).toFixed(2);
          d += i === 0 ? `M${x} ${y}` : `L${x} ${y}`;
        }
      }
    }
    const el = `<path d="${d}" stroke="${color}" stroke-width="${strokeW.toFixed(2)}"/>`;
    if (isPrimary) primaryPaths.push(el);
    else secondaryPaths.push(el);
  }

  const primarySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#000"/><g fill="none" stroke-linecap="round" stroke-linejoin="round">${primaryPaths.join("")}</g></svg>`;
  const secondarySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#000"/><g fill="none" stroke-linecap="round" stroke-linejoin="round">${secondaryPaths.join("")}</g></svg>`;

  const [rBuf, gBuf, bBuf] = await Promise.all([
    sharp(Buffer.from(lakesSvg), { limitInputPixels: false, unlimited: true }).grayscale().raw().toBuffer(),
    sharp(Buffer.from(primarySvg), { limitInputPixels: false, unlimited: true }).grayscale().raw().toBuffer(),
    sharp(Buffer.from(secondarySvg), { limitInputPixels: false, unlimited: true }).grayscale().raw().toBuffer(),
  ]);

  // Pack lossless opaque RGB8 and strictly mask linear rivers out of lake interiors!
  const rgb = Buffer.allocUnsafe(W * H * 3);
  for (let i = 0, p = 0; i < W * H; i++, p += 3) {
    const r = rBuf[i];
    let g = gBuf[i];
    let b = bBuf[i];
    if (r > 76) {
      // Smoothly attenuate linear river channels where lake coverage transitions 0.30 -> 0.80
      const t = Math.max(0, Math.min(1, (r / 255 - 0.30) / 0.50));
      const inv = 1 - t * t * (3 - 2 * t);
      g = Math.round(g * inv);
      b = Math.round(b * inv);
    }
    rgb[p] = r;
    rgb[p + 1] = g;
    rgb[p + 2] = b;
  }

  const atlasPath = path.join(OUT_DIR, "earth-hydro-global.png");
  await sharp(rgb, { raw: { width: W, height: H, channels: 3 } })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toFile(atlasPath);

  // Strip internal _lines / _polys before writing compact vector JSONs
  const cleanRivers = rivers.map(({ _lines: _unused, ...rest }) => rest);
  const cleanLakes = lakes.map(({ _polys: _unused, ...rest }) => rest);

  // Curated deduplicated river + lake label catalog (sorted by cartographic rank & prominence)
  const hydroLabels = [
    ...[...lakeLabelCandidates.values()].sort((a, b) => a.r - b.r || b.score - a.score).slice(0, 340),
    ...[...riverLabelCandidates.values()].sort((a, b) => a.r - b.r || b.score - a.score).slice(0, 480),
  ]
    .sort((a, b) => a.r - b.r || b.score - a.score)
    .map(({ score: _s, ...item }) => item);

  const riversPath = path.join(OUT_DIR, "rivers-10m.json");
  const lakesPath = path.join(OUT_DIR, "lakes-10m.json");
  const labelsPath = path.join(OUT_DIR, "hydro-labels.json");

  await Promise.all([
    writeFile(riversPath, JSON.stringify({ v: 2, count: cleanRivers.length, rivers: cleanRivers })),
    writeFile(lakesPath, JSON.stringify({ v: 2, count: cleanLakes.length, lakes: cleanLakes })),
    writeFile(
      labelsPath,
      JSON.stringify({
        v: 1,
        riverCount: cleanRivers.length,
        lakeCount: cleanLakes.length,
        count: hydroLabels.length,
        items: hydroLabels,
      }),
    ),
  ]);

  const totalHoles = cleanLakes.reduce(
    (sum, lk) => sum + lk.p.reduce((acc, poly) => acc + Math.max(0, poly.length - 1), 0),
    0,
  );
  console.log(
    `Wrote ${cleanRivers.length} clean 10m rivers (0 lake centerlines), ${cleanLakes.length} 10m lakes (${totalHoles} island holes), ${hydroLabels.length} hydro labels, and 4K atlas -> ${atlasPath}`,
  );
}

// 4. Build real Natural Earth Landforms (Mountain Ranges, Plains, Basins, Plateaus, Deserts) + Mountain Peaks
async function buildLandforms() {
  console.log("Fetching real Natural Earth physical regions & mountain peaks...");
  const [regionsGeo, peaksGeo] = await Promise.all([
    fetchJSON(
      "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_geography_regions_polys.geojson",
    ),
    fetchJSON(
      "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_geography_regions_elevation_points.geojson",
    ),
  ]);

  const items = [];
  const seen = new Set();

  const classify = (cla = "") => {
    const s = String(cla).toLowerCase();
    if (s.includes("range") || s.includes("mtn") || s.includes("mountain") || s.includes("cordillera")) return "range";
    if (s.includes("plain") || s.includes("lowland") || s.includes("tundra") || s.includes("steppe") || s.includes("delta") || s.includes("wetland")) return "plain";
    if (s.includes("basin") || s.includes("valley") || s.includes("gorge") || s.includes("depression")) return "basin";
    if (s.includes("plateau") || s.includes("upland") || s.includes("hill") || s.includes("foothill")) return "plateau";
    if (s.includes("desert")) return "desert";
    return null;
  };

  for (const feat of regionsGeo.features || []) {
    const p = feat.properties || {};
    const kind = classify(p.featurecla || p.FEATURECLA);
    if (!kind) continue;
    const name = String(p.name_en || p.NAME_EN || p.name || p.NAME || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!name || name.length > 34) continue;
    const rank = Number(p.scalerank ?? p.SCALERANK ?? 5);
    if (rank > 7) continue;

    const geom = feat.geometry;
    if (!geom) continue;
    let pts = [];
    if (geom.type === "Polygon") pts = geom.coordinates[0] || [];
    else if (geom.type === "MultiPolygon") {
      // pick largest ring
      for (const poly of geom.coordinates) {
        if ((poly[0]?.length || 0) > pts.length) pts = poly[0];
      }
    }
    if (!pts.length) continue;
    let sx = 0;
    let sy = 0;
    for (const [lon, lat] of pts) {
      sx += lon;
      sy += lat;
    }
    const lon = Number((sx / pts.length).toFixed(2));
    const lat = Number((sy / pts.length).toFixed(2));
    const key = `${kind}:${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ n: name, k: kind, r: Math.round(rank), lat, lon });
  }

  // Add real named mountain peaks with meter elevation
  for (const feat of peaksGeo.features || []) {
    const p = feat.properties || {};
    const name = String(p.name_en || p.name || "").replace(/\s+/g, " ").trim();
    const elev = Number(p.elevation);
    const rank = Number(p.scalerank ?? 7);
    if (!name || !Number.isFinite(elev) || elev < 1200 || rank > 8) continue;
    const coords = feat.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const lon = Number(coords[0].toFixed(2));
    const lat = Number(coords[1].toFixed(2));
    const key = `peak:${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      n: name,
      k: "peak",
      r: Math.round(rank),
      lat,
      lon,
      m: Math.round(elev),
    });
  }

  items.sort((a, b) => a.r - b.r || (b.m || 0) - (a.m || 0));
  const outPath = path.join(OUT_DIR, "landforms.json");
  await writeFile(outPath, JSON.stringify({ v: 1, count: items.length, items }));
  console.log(`Wrote ${items.length} real landforms & peaks -> ${outPath}`);
}

if (HYDRO_ONLY) {
  await buildHydroData();
  console.log("Hydrography assets built successfully.");
} else {
  await Promise.all([
    buildGlobalDEM(),
    buildGlobalEsriMosaic({
      name: "World Imagery",
      urlForTile: (z, tx, ty) =>
        `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`,
      outFile: "earth-imagery-global.webp",
      z: 4,
      outW: 4096,
      outH: 2048,
      quality: 88,
    }),
    buildGlobalEsriMosaic({
      name: "World Hillshade",
      urlForTile: (z, tx, ty) =>
        `https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/${z}/${ty}/${tx}`,
      outFile: "earth-hillshade-global.webp",
      z: 4,
      outW: 4096,
      outH: 2048,
      quality: 84,
    }),
    buildHydroData(),
    buildLandforms(),
  ]);
  console.log("All real terrain assets built successfully.");
}
