// Generates real, high-fidelity global topography, hydrography, and landform assets
// from public-domain AWS Mapzen Terrarium DEM tiles + Natural Earth 10m/50m vector data.
// Run once (or to refresh): node scripts/build-terrain-assets.mjs

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const OUT_DIR = path.resolve("public/data/terrain");
await mkdir(OUT_DIR, { recursive: true });

const UA = "Reentry-Terrain-Builder/1.0";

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

// Douglas-Peucker line simplification in degrees
function simplifyLine(pts, tol) {
  if (pts.length <= 2) return pts;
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
    if (keep[i]) out.push([Number(pts[i][0].toFixed(2)), Number(pts[i][1].toFixed(2))]);
  }
  return out;
}

// 2. Build real Natural Earth 10m Rivers & Tributaries
async function buildRivers() {
  console.log("Fetching real Natural Earth 10m rivers...");
  const geo = await fetchJSON(
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_rivers_lake_centerlines.geojson",
  );
  const rivers = [];
  for (const feat of geo.features || []) {
    const p = feat.properties || {};
    const rank = Number(p.scalerank ?? p.strokeweig ?? 8);
    if (rank > 9) continue;
    const name = String(p.name_en || p.name || "").trim();
    const geom = feat.geometry;
    if (!geom) continue;
    const tol = rank <= 3 ? 0.035 : rank <= 6 ? 0.045 : 0.06;
    const lines =
      geom.type === "LineString"
        ? [geom.coordinates]
        : geom.type === "MultiLineString"
          ? geom.coordinates
          : [];
    const segs = [];
    for (const line of lines) {
      if (!Array.isArray(line) || line.length < 2) continue;
      const simp = simplifyLine(line, tol);
      if (simp.length >= 2) segs.push(simp);
    }
    if (!segs.length) continue;
    rivers.push({
      n: name || null,
      r: Math.max(1, Math.min(9, Math.round(rank))),
      s: segs,
    });
  }
  const outPath = path.join(OUT_DIR, "rivers-10m.json");
  await writeFile(outPath, JSON.stringify({ v: 1, count: rivers.length, rivers }));
  console.log(`Wrote ${rivers.length} real rivers -> ${outPath}`);
}

// 3. Build real Natural Earth 50m Lakes
async function buildLakes() {
  console.log("Fetching real Natural Earth 50m lakes...");
  const geo = await fetchJSON(
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_lakes.geojson",
  );
  const lakes = [];
  for (const feat of geo.features || []) {
    const p = feat.properties || {};
    const name = String(p.name_en || p.name || "").trim();
    const rank = Number(p.scalerank ?? 5);
    const geom = feat.geometry;
    if (!geom) continue;
    const polys =
      geom.type === "Polygon"
        ? [geom.coordinates[0]]
        : geom.type === "MultiPolygon"
          ? geom.coordinates.map((poly) => poly[0])
          : [];
    const rings = [];
    for (const ring of polys) {
      if (!Array.isArray(ring) || ring.length < 4) continue;
      const simp = simplifyLine(ring, 0.04);
      if (simp.length >= 4) rings.push(simp);
    }
    if (!rings.length) continue;
    lakes.push({ n: name || null, r: Math.round(rank), p: rings });
  }
  const outPath = path.join(OUT_DIR, "lakes-50m.json");
  await writeFile(outPath, JSON.stringify({ v: 1, count: lakes.length, lakes }));
  console.log(`Wrote ${lakes.length} real lakes -> ${outPath}`);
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
  buildRivers(),
  buildLakes(),
  buildLandforms(),
]);
console.log("All real terrain assets built successfully.");
