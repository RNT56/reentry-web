// Hardened Multi-Mirror Global Weather Ingestion, Texture Baking & Synoptic Intelligence Engine
// Primary Atmospheric Grids (Triple-Cloud Institutional Redundancy):
//   1) AWS Open Data (noaa-gfs-bdp-pds)  2) Google Cloud Public (global-forecast-system)
//   3) NOAA NOMADS Direct                4) ECMWF IFS 0.25° Open Data (CC-BY-4.0 via ecCodes in Docker)
// Native 0.25° 3-Layer Physical Clouds: NOAA GFS LCDC (Low) + MCDC (Mid) + HCDC (High) + ULWRF (TOA IR)
// Observed 2K Satellite Clouds (100% Watermark-Free Public Domain):
//   NASA GIBS 2K (GOES-West + GOES-East + Himawari-9 Band-13 Clean IR) + EUMETSAT 2K (Meteosat FES + IODC IR 10.8µm)
// Global Severe Weather & Tracks: UN/EC GDACS (w/ chained TC tracks) + NOAA NHC + JMA Typhoons + NOAA NWS + DWD Europe
// Durable Warm-Boot Persistence: SQLite globe_weather_blobs + globe_feed_snapshots (read_only rootfs safe!)

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { decodeGrib2Message, resampleEquirectangularGrid } from "./grib2.js";
import {
  WEATHER_BOUNDS,
  WEATHER_GRID_H,
  WEATHER_GRID_HD_H,
  WEATHER_GRID_HD_W,
  WEATHER_GRID_W,
  beaufortFromKnots,
  encodeByteLinear,
  encodePrecipByte,
  estimateWaveHeightM,
  msToKnots,
  samplePackedWeatherGrid,
} from "../../src/domain/globe-weather.js";
import {
  CLOUD_AI_REGIONS,
  ENERGY_LNG_TERMINALS,
  FAB_MINERAL_HUBS,
  GLOBAL_REFINERIES,
  MARITIME_CHOKEPOINT_PROFILES,
} from "../../src/domain/globe-catalog.js";
import { haversineKm } from "../../src/domain/globe-geography.js";

const execFileAsync = promisify(execFile);
const UA = "(Reentry-Global-Intelligence/4.0, ops@reentry.app)";

const GFS_MIRRORS = [
  { id: "aws", label: "AWS Open Data", base: "https://noaa-gfs-bdp-pds.s3.amazonaws.com" },
  { id: "gcs", label: "Google Cloud Public", base: "https://storage.googleapis.com/global-forecast-system" },
  { id: "nomads", label: "NOAA NOMADS", base: "https://nomads.ncep.noaa.gov/pub/data/nccf/com/gfs/prod" },
];
const ECMWF_S3_BASE = "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com";

// Zero-Watermark Public-Domain 5-Satellite 2K Geostationary IR Ring (NASA GIBS + EUMETSAT EUMETView)
const NASA_GIBS_EAST_HIMAWARI_2K =
  "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=GOES-East_ABI_Band13_Clean_Infrared,Himawari_AHI_Band13_Clean_Infrared&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=2048&HEIGHT=1024&FORMAT=image/png&TRANSPARENT=TRUE";
const NASA_GIBS_WEST_2K =
  "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=GOES-West_ABI_Band13_Clean_Infrared&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=2048&HEIGHT=1024&FORMAT=image/png&TRANSPARENT=TRUE";
const EUMETSAT_FES_2K =
  "https://view.eumetsat.int/geoserver/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=msg_fes:ir108&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=2048&HEIGHT=1024&FORMAT=image/png&TRANSPARENT=TRUE";
const EUMETSAT_IODC_1K =
  "https://view.eumetsat.int/geoserver/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=msg_iodc:ir108&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=1024&HEIGHT=512&FORMAT=image/png&TRANSPARENT=TRUE";
const SAT_IR_BLOB_KEY = "sat-ir:v2-pub";

// Primary 0.25° (28 km, 1-hour cadence) with seamless fallback to 0.50° (55 km, 3-hour cadence)
const GFS_TIERS = [
  {
    id: "0p25",
    product: "pgrb2.0p25",
    stepHours: 1,
    gridW: WEATHER_GRID_HD_W,
    gridH: WEATHER_GRID_HD_H,
    resolutionDeg: 0.25,
    providerLabel: "NOAA GFS 0.25°",
  },
  {
    id: "0p50",
    product: "pgrb2full.0p50",
    stepHours: 3,
    gridW: WEATHER_GRID_W,
    gridH: WEATHER_GRID_H,
    resolutionDeg: 0.5,
    providerLabel: "NOAA GFS 0.50°",
  },
];

// Full 72-hour synoptic horizon (6 frames = NOW, +6h, +12h, +24h, +48h, +72h)
const FORECAST_OFFSETS_H = [0, 6, 12, 24, 48, 72];

const GFS_FIELD_PATTERNS = [
  { key: "u10", match: (l) => l.includes(":UGRD:10 m above ground:") },
  { key: "v10", match: (l) => l.includes(":VGRD:10 m above ground:") },
  { key: "u250", match: (l) => l.includes(":UGRD:250 mb:") },
  { key: "v250", match: (l) => l.includes(":VGRD:250 mb:") },
  {
    key: "tcdc",
    match: (l) => l.includes(":TCDC:entire atmosphere:") && !l.includes("ave fcst"),
    fallback: (l) => l.includes(":TCDC:entire atmosphere:"),
  },
  {
    key: "lcdc",
    match: (l) => l.includes(":LCDC:low cloud layer:") && !l.includes("ave fcst"),
    fallback: (l) => l.includes(":LCDC:low cloud layer:"),
  },
  {
    key: "mcdc",
    match: (l) => l.includes(":MCDC:middle cloud layer:") && !l.includes("ave fcst"),
    fallback: (l) => l.includes(":MCDC:middle cloud layer:"),
  },
  {
    key: "hcdc",
    match: (l) => l.includes(":HCDC:high cloud layer:") && !l.includes("ave fcst"),
    fallback: (l) => l.includes(":HCDC:high cloud layer:"),
  },
  {
    key: "ulwrf",
    match: (l) => l.includes(":ULWRF:top of atmosphere:"),
  },
  {
    key: "prate",
    match: (l) => l.includes(":PRATE:surface:") && !l.includes("ave fcst"),
    fallback: (l) => l.includes(":PRATE:surface:"),
  },
  { key: "tmp2m", match: (l) => l.includes(":TMP:2 m above ground:") },
  { key: "prmsl", match: (l) => l.includes(":PRMSL:mean sea level:") },
  { key: "gust", match: (l) => l.includes(":GUST:surface:") },
  { key: "cape", match: (l) => l.includes(":CAPE:surface:") },
  { key: "rh2m", match: (l) => l.includes(":RH:2 m above ground:") },
];

// German federal-state centroids for mapping official DWD warnings to exact globe positions
const DWD_STATE_COORDS = {
  SH: { lat: 54.22, lon: 9.7, name: "Schleswig-Holstein" },
  HH: { lat: 53.55, lon: 9.99, name: "Hamburg" },
  NI: { lat: 52.64, lon: 9.85, name: "Lower Saxony" },
  HB: { lat: 53.08, lon: 8.8, name: "Bremen" },
  NW: { lat: 51.43, lon: 7.66, name: "North Rhine-Westphalia" },
  HE: { lat: 50.65, lon: 9.16, name: "Hesse" },
  RP: { lat: 49.91, lon: 7.45, name: "Rhineland-Palatinate" },
  BW: { lat: 48.66, lon: 9.35, name: "Baden-Württemberg" },
  BY: { lat: 48.79, lon: 11.49, name: "Bavaria" },
  SL: { lat: 49.4, lon: 7.03, name: "Saarland" },
  BE: { lat: 52.52, lon: 13.4, name: "Berlin" },
  BB: { lat: 52.41, lon: 12.53, name: "Brandenburg" },
  MV: { lat: 53.61, lon: 12.43, name: "Mecklenburg-Vorpommern" },
  SN: { lat: 51.1, lon: 13.2, name: "Saxony" },
  ST: { lat: 51.95, lon: 11.69, name: "Saxony-Anhalt" },
  TH: { lat: 50.98, lon: 11.03, name: "Thuringia" },
};

const DWD_TYPE_LABELS = {
  0: "Severe Thunderstorm",
  1: "Gale / Storm Wind",
  2: "Heavy Rain",
  3: "Heavy Snowfall",
  4: "Dense Fog",
  5: "Severe Frost",
  6: "Ice / Freezing Glaze",
  7: "Rapid Thaw / Flood",
  8: "Extreme Heat",
  9: "UV / Coastal Surge",
};

function pad2(n) {
  return String(n).padStart(2, "0");
}
function pad3(n) {
  return String(n).padStart(3, "0");
}

/**
 * Precision 42-basin global meteorological & maritime region classifier.
 */
export function classifyGlobalRegion(lat, lon) {
  if (lat > 72) return lon >= -60 && lon <= 10 ? "Greenland Sea / Arctic" : "High Arctic Basin";
  if (lat < -65) return "Antarctic / Southern Ocean";
  if (lat < -52) {
    if (lon >= -76 && lon <= -52) return "Drake Passage";
    if (lon >= 140 || lon <= -140) return "Ross / South Pacific";
    return "Southern Ocean";
  }

  // Northern Polar & Subpolar Maritime Basins
  if (lat >= 52 && lat <= 66 && (lon >= 162 || lon <= -158)) return "Bering Sea";
  if (lat >= 52 && lat <= 62 && lon > -158 && lon <= -130) return "Gulf of Alaska";
  if (lat >= 52 && lat <= 70 && lon >= -64 && lon <= -42) return "Labrador Sea";
  if (lat >= 60 && lat <= 72 && lon >= -32 && lon <= -8) return "Icelandic Basin";
  if (lat >= 62 && lat <= 72 && lon > -8 && lon <= 45) return "Norwegian / Barents Sea";
  if (lat >= 53 && lat <= 61.5 && lon >= 0.5 && lon <= 8.5) return "North Sea";
  if (lat >= 53 && lat <= 66 && lon >= 10 && lon <= 30) return "Baltic Sea / Nordics";

  // Strategic Regional Seas
  if (lat >= 43 && lat <= 49 && lon >= -10 && lon <= -1) return "Bay of Biscay";
  if (lat >= 30 && lat <= 45 && lon >= -6 && lon <= 36) return "Mediterranean Basin";
  if (lat >= 41 && lat <= 47 && lon >= 27 && lon <= 42) return "Black Sea";
  if (lat >= 12 && lat <= 30 && lon >= 32 && lon <= 44) return "Red Sea";
  if (lat >= 23 && lat <= 30 && lon >= 48 && lon <= 60) return "Persian Gulf / Hormuz";
  if (lat >= 8 && lat <= 24 && lon >= 52 && lon <= 76) return "Arabian Sea";
  if (lat >= 6 && lat <= 23 && lon >= 80 && lon <= 98) return "Bay of Bengal";
  if (lat >= 2 && lat <= 23 && lon >= 104 && lon <= 122) return "South China Sea";
  if (lat >= 23 && lat <= 34 && lon >= 120 && lon <= 130) return "East China Sea / Taiwan";
  if (lat >= 34 && lat <= 48 && lon >= 128 && lon <= 142) return "Sea of Japan / Korea";
  if (lat >= 8 && lat <= 26 && lon > 122 && lon <= 145) return "Philippine Sea";
  if (lat >= 18 && lat <= 30 && lon >= -98 && lon <= -81) return "Gulf of Mexico";
  if (lat >= 9 && lat <= 22 && lon >= -88 && lon <= -60) return "Caribbean Sea";
  if (lat >= -46 && lat <= -26 && lon >= 148 && lon <= 174) return "Tasman Sea";
  if (lat >= -26 && lat <= -10 && lon >= 142 && lon <= 166) return "Coral Sea";

  // Continental & Open-Ocean Basins
  if (lat >= 36 && lat <= 64 && lon >= -11 && lon <= 24) return "Western / Central Europe";
  if (lat >= 44 && lat <= 64 && lon > 24 && lon <= 56) return "Eastern Europe";
  if (lat >= 48 && lat <= 72 && lon > 56 && lon <= 162) return "Siberia";
  if (lat >= 35 && lat <= 52 && lon > 48 && lon <= 90) return "Central Asia";
  if (lat >= 14 && lat <= 38 && lon >= 35 && lon <= 64) return "Middle East";
  if (lat >= 6 && lat <= 36 && lon > 64 && lon <= 96) return "South Asia";
  if (lat >= 20 && lat <= 48 && lon > 96 && lon <= 146) return "East Asia";
  if (lat >= -10 && lat <= 20 && lon >= 94 && lon <= 142) return "Southeast Asia";
  if (lat >= -44 && lat <= -10 && lon >= 112 && lon <= 155) return "Australia";
  if (lat >= 24 && lat <= 70 && lon >= -142 && lon <= -52) return "North America";
  if (lat >= 7 && lat < 24 && lon >= -118 && lon <= -76) return "Central America / Mexico";
  if (lat >= -52 && lat <= 12 && lon >= -82 && lon <= -34) return "South America";
  if (lat >= 14 && lat <= 35 && lon >= -18 && lon <= 35) return "Sahara / North Africa";
  if (lat >= -36 && lat < 14 && lon >= -18 && lon <= 52) return "Sub-Saharan Africa";

  // Open Oceans
  if (lat >= 0 && lon > -65 && lon < -8) return "North Atlantic";
  if (lat < 0 && lon > -52 && lon < 20) return "South Atlantic";
  if (lat >= -52 && lat <= 20 && lon >= 20 && lon <= 115) {
    return lat >= -20 ? "Tropical Indian Ocean" : "Southern Indian Ocean";
  }
  if (lat >= 0) return "North Pacific";
  return "South Pacific";
}

function polygonCentroid(geom) {
  if (!geom) return null;
  if (geom.type === "Point" && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
    return { lon: Number(geom.coordinates[0]), lat: Number(geom.coordinates[1]) };
  }
  const ring =
    geom.type === "Polygon"
      ? geom.coordinates?.[0]
      : geom.type === "MultiPolygon"
        ? geom.coordinates?.[0]?.[0]
        : null;
  if (!Array.isArray(ring) || !ring.length) return null;
  let sumLon = 0;
  let sumLat = 0;
  let n = 0;
  for (const pt of ring) {
    if (Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
      sumLon += pt[0];
      sumLat += pt[1];
      n++;
    }
  }
  return n ? { lon: sumLon / n, lat: sumLat / n } : null;
}

/**
 * Chain unordered GeoJSON LineString segments (e.g. GDACS `Line_Line_*`) into a continuous
 * ordered `[lat, lon][]` tropical cyclone track polyline.
 */
export function chainGeoSegments(features = []) {
  const segs = [];
  for (const f of features) {
    if (f?.geometry?.type !== "LineString") continue;
    const coords = f.geometry.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const a = coords[0];
    const b = coords[coords.length - 1];
    if (
      Number.isFinite(a?.[0]) &&
      Number.isFinite(a?.[1]) &&
      Number.isFinite(b?.[0]) &&
      Number.isFinite(b?.[1])
    ) {
      segs.push({
        a: [Number(a[1].toFixed(3)), Number(a[0].toFixed(3))], // [lat, lon]
        b: [Number(b[1].toFixed(3)), Number(b[0].toFixed(3))],
      });
    }
  }
  if (!segs.length) return [];

  const key = (pt) => `${pt[0].toFixed(2)},${pt[1].toFixed(2)}`;
  const nextByStart = new Map();
  const inDegree = new Map();
  for (const s of segs) {
    const ka = key(s.a);
    const kb = key(s.b);
    if (!nextByStart.has(ka)) nextByStart.set(ka, []);
    nextByStart.get(ka).push(s);
    inDegree.set(kb, (inDegree.get(kb) || 0) + 1);
    if (!inDegree.has(ka)) inDegree.set(ka, 0);
  }

  // Pick a chain head with in-degree 0 (or fall back to first segment)
  const starts = segs.filter((s) => (inDegree.get(key(s.a)) || 0) === 0);
  const visited = new Set();
  let bestChain = [];

  for (const seed of starts.length ? starts : [segs[0]]) {
    const chain = [seed.a, seed.b];
    visited.add(seed);
    let curKey = key(seed.b);
    let guard = 0;
    while (guard++ < segs.length + 2) {
      const cands = (nextByStart.get(curKey) || []).filter((s) => !visited.has(s));
      if (!cands.length) break;
      const nxt = cands[0];
      visited.add(nxt);
      chain.push(nxt.b);
      curKey = key(nxt.b);
    }
    if (chain.length > bestChain.length) bestChain = chain;
  }

  // Downsample gently to <= 42 waypoints for clean 3D SLERP rendering
  if (bestChain.length > 42) {
    const step = bestChain.length / 40;
    const out = [];
    for (let i = 0; i < bestChain.length - 1; i += step) {
      out.push(bestChain[Math.floor(i)]);
    }
    out.push(bestChain.at(-1));
    return out;
  }
  return bestChain;
}

/**
 * Detect global High (H) and Low (L) synoptic sea-level pressure centers
 * from the live PRMSL grid (hPa) at any resolution (0.25° or 0.50°) with great-circle non-max suppression.
 */
export function detectPressureCenters(prmslHpa, windSpeedKt, ni = WEATHER_GRID_W, nj = WEATHER_GRID_H) {
  if (!prmslHpa || prmslHpa.length < ni * nj) return [];
  const degPerCell = 360 / ni;
  const block = Math.max(4, Math.round(3 / degPerCell)); // 3° coarse tile
  const rad = Math.max(8, Math.round(7 / degPerCell)); // ±7° confirmation window
  const checkStep = Math.max(2, Math.round(1 / degPerCell));
  const windRad = Math.max(6, Math.round(5 / degPerCell));
  const minRow = Math.round(((90 - 74) / 180) * (nj - 1));
  const maxRow = Math.round(((90 - -68) / 180) * (nj - 1));

  const lows = [];
  const highs = [];

  for (let by = minRow; by <= maxRow; by += block) {
    for (let bx = 0; bx < ni; bx += block) {
      let minV = Infinity;
      let minX = bx;
      let minY = by;
      let maxV = -Infinity;
      let maxX = bx;
      let maxY = by;
      const yEnd = Math.min(maxRow, by + block - 1);
      for (let y = by; y <= yEnd; y++) {
        const rowBase = y * ni;
        for (let dx = 0; dx < block; dx++) {
          const x = (bx + dx) % ni;
          const v = prmslHpa[rowBase + x];
          if (!Number.isFinite(v)) continue;
          if (v < minV) {
            minV = v;
            minX = x;
            minY = y;
          }
          if (v > maxV) {
            maxV = v;
            maxX = x;
            maxY = y;
          }
        }
      }

      const verify = (cx, cy, val, isLow) => {
        let maxLocalWind = 0;
        for (let dy = -rad; dy <= rad; dy += checkStep) {
          const ny = cy + dy;
          if (ny < 0 || ny >= nj) continue;
          const rowBase = ny * ni;
          for (let dx = -rad; dx <= rad; dx += checkStep) {
            if (dx === 0 && dy === 0) continue;
            const nx = (cx + dx + ni) % ni;
            const nv = prmslHpa[rowBase + nx];
            if (isLow && nv < val - 0.05) return null;
            if (!isLow && nv > val + 0.05) return null;
            if (windSpeedKt && Math.abs(dx) <= windRad && Math.abs(dy) <= windRad) {
              const w = windSpeedKt[rowBase + nx];
              if (w > maxLocalWind) maxLocalWind = w;
            }
          }
        }
        const lat = Number((90 - (cy / (nj - 1)) * 180).toFixed(2));
        const lon = Number(((cx / ni) * 360 - 180).toFixed(2));
        return {
          kind: isLow ? "L" : "H",
          hpa: Math.round(val),
          lat,
          lon,
          maxWindKt: Math.round(maxLocalWind),
          region: classifyGlobalRegion(lat, lon),
        };
      };

      if (minV <= 1002) {
        const item = verify(minX, minY, minV, true);
        if (item) lows.push(item);
      }
      if (maxV >= 1024) {
        const item = verify(maxX, maxY, maxV, false);
        if (item) highs.push(item);
      }
    }
  }

  const suppress = (arr, cmp, limit, minDistKm = 2100) => {
    arr.sort(cmp);
    const kept = [];
    for (const c of arr) {
      if (kept.some((k) => haversineKm(k, c) < minDistKm)) continue;
      kept.push(c);
      if (kept.length >= limit) break;
    }
    return kept;
  };

  const topLows = suppress(lows, (a, b) => a.hpa - b.hpa, 8);
  const topHighs = suppress(highs, (a, b) => b.hpa - a.hpa, 6);

  return [
    ...topLows.map((c, idx) => ({
      ...c,
      id: `wx-low-${idx + 1}`,
      name: `${c.region} Cyclone (${c.hpa} hPa)`,
      shortName: `L ${c.hpa}`,
      severity: c.hpa <= 974 || c.maxWindKt >= 48 ? "critical" : c.hpa <= 990 ? "elevated" : "normal",
    })),
    ...topHighs.map((c, idx) => ({
      ...c,
      id: `wx-high-${idx + 1}`,
      name: `${c.region} Anticyclone (${c.hpa} hPa)`,
      shortName: `H ${c.hpa}`,
      severity: c.hpa >= 1042 ? "elevated" : "normal",
    })),
  ];
}

/**
 * Compute global meteorological extremes from decoded Float32 grids.
 */
export function computeGlobalExtremes(fields, ni = WEATHER_GRID_W, nj = WEATHER_GRID_H) {
  let maxWind = { val: 0, lat: 0, lon: 0 };
  let maxJet = { val: 0, lat: 0, lon: 0 };
  let maxPrecip = { val: 0, lat: 0, lon: 0 };
  let maxTemp = { val: -99, lat: 0, lon: 0 };
  let minTemp = { val: 99, lat: 0, lon: 0 };
  let minPrmsl = { val: 1100, lat: 0, lon: 0 };
  let maxCape = { val: 0, lat: 0, lon: 0 };

  const minLatRow = Math.round(((90 - 75) / 180) * (nj - 1));
  const maxLatRow = Math.round(((90 - -68) / 180) * (nj - 1));

  for (let y = 0; y < nj; y += 2) {
    const lat = 90 - (y / (nj - 1)) * 180;
    const withinOper = y >= minLatRow && y <= maxLatRow;
    for (let x = 0; x < ni; x += 2) {
      const idx = y * ni + x;
      const lon = (x / ni) * 360 - 180;

      const tC = fields.tmp2m[idx] - 273.15;
      if (Number.isFinite(tC)) {
        if (tC > maxTemp.val) maxTemp = { val: tC, lat, lon };
        if (lat > -68 && tC < minTemp.val) minTemp = { val: tC, lat, lon };
      }

      if (!withinOper) continue;

      const wKt = msToKnots(Math.hypot(fields.u10[idx], fields.v10[idx]));
      if (wKt > maxWind.val) maxWind = { val: wKt, lat, lon };

      const jKt = msToKnots(Math.hypot(fields.u250[idx], fields.v250[idx]));
      if (jKt > maxJet.val) maxJet = { val: jKt, lat, lon };

      const prMmh = Math.max(0, fields.prate[idx] * 3600);
      if (prMmh > maxPrecip.val) maxPrecip = { val: prMmh, lat, lon };

      const pHpa = fields.prmsl[idx] / 100;
      if (pHpa > 850 && pHpa < minPrmsl.val) minPrmsl = { val: pHpa, lat, lon };

      const cp = fields.cape ? fields.cape[idx] : 0;
      if (cp > maxCape.val) maxCape = { val: cp, lat, lon };
    }
  }

  const fmt = (o, digits = 1) => ({
    value: Number(o.val.toFixed(digits)),
    lat: Number(o.lat.toFixed(2)),
    lon: Number(o.lon.toFixed(2)),
    region: classifyGlobalRegion(o.lat, o.lon),
  });

  return {
    peakWindKt: fmt(maxWind, 0),
    peakJetKt: fmt(maxJet, 0),
    peakPrecipMmh: fmt(maxPrecip, 1),
    hottestC: fmt(maxTemp, 1),
    coldestC: fmt(minTemp, 1),
    deepestLowHpa: fmt(minPrmsl, 0),
    peakCape: fmt(maxCape, 0),
  };
}

/**
 * Decode NASA GIBS ABI/AHI Band-13 Clean Infrared RGB palette into calibrated
 * monochrome cloud-top coldness (0..255) matching EUMETSAT IR 10.8µm grayscale.
 */
export function decodeBand13Ir(r, g, b, isOvershootingTop = false) {
  if (isOvershootingTop) return 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 16) {
    if (max >= 218) return Math.min(255, 248 + Math.round(((max - 218) / 37) * 7));
    if (max <= 112) return Math.max(0, Math.round(((max - 55) / 57) * 24));
    return Math.min(150, Math.round(24 + ((max - 112) / 106) * 126));
  }
  let h;
  if (max === r) h = 60 * (((g - b) / d) % 6);
  else if (max === g) h = 60 * ((b - r) / d + 2);
  else h = 60 * ((r - g) / d + 4);
  if (h < 0) h += 360;
  const hAdj = h > 300 ? 0 : Math.min(255, h);
  const chromaCold = 245 - (hAdj / 255) * 102;
  const satMix = Math.min(1, (d - 16) / 36);
  const grayVal = max <= 112 ? 24 : Math.min(150, 24 + ((max - 112) / 106) * 126);
  return Math.round(grayVal * (1 - satMix) + chromaCold * satMix);
}

/**
 * Pack decoded Float32 GFS fields into four GPU-ready RGBA buffers (0.25° 1440×721 or 0.50° 720×361):
 * - windRgba:   R=U10, G=V10, B=U250, A=V250
 * - atmosRgba:  R=TCDC, G=Precip(log1p), B=Temp2m, A=MSLP
 * - hazardRgba: R=Gust, G=CAPE, B=RH2m, A=255 (unpremultiplied safe)
 * - cloudsRgba: R=LCDC (Low), G=MCDC (Mid), B=HCDC (High), A=ULWRF TOA IR coldness (330..90 W/m²)
 */
export function packFieldsToRgba(fields, ni = WEATHER_GRID_W, nj = WEATHER_GRID_H) {
  const n = ni * nj;
  const windRgba = Buffer.allocUnsafe(n * 4);
  const atmosRgba = Buffer.allocUnsafe(n * 4);
  const hazardRgba = Buffer.allocUnsafe(n * 4);
  const cloudsRgba = Buffer.allocUnsafe(n * 4);
  const prmslHpa = new Float32Array(n);
  const windSpeedKt = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const u10 = fields.u10[i] || 0;
    const v10 = fields.v10[i] || 0;
    const u250 = fields.u250[i] || 0;
    const v250 = fields.v250[i] || 0;

    windRgba[o] = encodeByteLinear(u10, WEATHER_BOUNDS.u10);
    windRgba[o + 1] = encodeByteLinear(v10, WEATHER_BOUNDS.v10);
    windRgba[o + 2] = encodeByteLinear(u250, WEATHER_BOUNDS.u250);
    windRgba[o + 3] = encodeByteLinear(v250, WEATHER_BOUNDS.v250);

    const cloud = fields.tcdc ? fields.tcdc[i] : 0;
    const precipMmh = fields.prate ? Math.max(0, fields.prate[i] * 3600) : 0;
    const tempC = (fields.tmp2m[i] || 288.15) - 273.15;
    const mslp = (fields.prmsl[i] || 101325) / 100;
    prmslHpa[i] = mslp;

    atmosRgba[o] = encodeByteLinear(cloud, WEATHER_BOUNDS.cloud);
    atmosRgba[o + 1] = encodePrecipByte(precipMmh);
    atmosRgba[o + 2] = encodeByteLinear(tempC, WEATHER_BOUNDS.temp);
    atmosRgba[o + 3] = encodeByteLinear(mslp, WEATHER_BOUNDS.mslp);

    const lowCloud = fields.lcdc && Number.isFinite(fields.lcdc[i]) ? fields.lcdc[i] : cloud * 0.48;
    const midCloud = fields.mcdc && Number.isFinite(fields.mcdc[i]) ? fields.mcdc[i] : cloud * 0.44;
    const highCloud = fields.hcdc && Number.isFinite(fields.hcdc[i]) ? fields.hcdc[i] : cloud * 0.52;
    const ulwrfCold =
      fields.ulwrf && Number.isFinite(fields.ulwrf[i]) && fields.ulwrf[i] > 10
        ? 330 - fields.ulwrf[i] // 330 W/m² warm clear -> 0, 90 W/m² frigid cyclone anvil -> 240
        : cloud * 1.9;

    cloudsRgba[o] = encodeByteLinear(lowCloud, WEATHER_BOUNDS.cloud);
    cloudsRgba[o + 1] = encodeByteLinear(midCloud, WEATHER_BOUNDS.cloud);
    cloudsRgba[o + 2] = encodeByteLinear(highCloud, WEATHER_BOUNDS.cloud);
    cloudsRgba[o + 3] = encodeByteLinear(ulwrfCold, [0, 240]);

    const wMs = Math.hypot(u10, v10);
    const wKt = msToKnots(wMs);
    windSpeedKt[i] = wKt;
    const gustMs = fields.gust ? Math.max(wMs, fields.gust[i] || 0) : wMs * 1.25;
    const cape = fields.cape ? Math.max(0, fields.cape[i] || 0) : 0;
    const rh = fields.rh2m && Number.isFinite(fields.rh2m[i]) ? fields.rh2m[i] : 60;

    hazardRgba[o] = encodeByteLinear(gustMs, WEATHER_BOUNDS.gust);
    hazardRgba[o + 1] = encodeByteLinear(cape, WEATHER_BOUNDS.cape);
    hazardRgba[o + 2] = encodeByteLinear(rh, WEATHER_BOUNDS.rh);
    hazardRgba[o + 3] = 255;
  }

  return { windRgba, atmosRgba, hazardRgba, cloudsRgba, prmslHpa, windSpeedKt };
}

// Fast 2x downsample for keeping forecast frames (+6h..+72h) lean in server RAM while WebGL gets full 0.25° PNGs
function downsampleRgbaToHalf(rgba, srcW, srcH, dstW = WEATHER_GRID_W, dstH = WEATHER_GRID_H) {
  if (!rgba || (srcW === dstW && srcH === dstH)) return rgba;
  const out = Buffer.allocUnsafe(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.round((y / (dstH - 1)) * (srcH - 1)));
    const sRow = sy * srcW;
    const dRow = y * dstW;
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x / dstW) * srcW));
      const so = (sRow + sx) * 4;
      const d = (dRow + x) * 4;
      out[d] = rgba[so];
      out[d + 1] = rgba[so + 1];
      out[d + 2] = rgba[so + 2];
      out[d + 3] = rgba[so + 3];
    }
  }
  return out;
}

/**
 * Evaluate live & 72h peak weather stress across strategic infrastructure hubs
 * plus 6 Global Regional Macro-Weather Indices covering all major energy, tech, grain, mining & shipping corridors.
 */
export function buildWeatherSupplyAnalytics(framesRaw) {
  const frame0 = framesRaw[0];
  if (!frame0?.windRgba || !frame0?.atmosRgba) {
    return { assetImpacts: [], regionalIndices: [] };
  }

  const hubs = [];
  for (const cp of MARITIME_CHOKEPOINT_PROFILES) {
    hubs.push({
      id: `chokepoint:${cp.id}`,
      name: cp.name,
      shortName: cp.shortName || cp.name,
      category: "Maritime Chokepoint",
      kind: "maritime",
      lat: cp.lat,
      lon: cp.lon,
      region: cp.region || classifyGlobalRegion(cp.lat, cp.lon),
      symbols: cp.symbols || ["MAERSK-B.CO", "FRO", "BZ=F"],
      context: cp.tradeShare || "Strategic maritime passage",
    });
  }
  for (const en of ENERGY_LNG_TERMINALS.slice(0, 28)) {
    hubs.push({
      id: `energy:${en.id}`,
      name: en.name,
      shortName: en.shortName || en.name,
      category: en.role === "nuclear" ? "Power / Nuclear" : "Energy / LNG Hub",
      kind: "energy",
      lat: en.lat,
      lon: en.lon,
      region: en.region || classifyGlobalRegion(en.lat, en.lon),
      symbols: en.symbols || ["TTF=F", "NG=F", "LNG", "XOM"],
      context: en.capacity || "Energy terminal",
    });
  }
  for (const fab of FAB_MINERAL_HUBS.slice(0, 22)) {
    hubs.push({
      id: `fab:${fab.id}`,
      name: fab.name,
      shortName: fab.shortName || fab.name,
      category: fab.category === "fab" ? "Semiconductor Fab" : "Critical Minerals",
      kind: "industrial",
      lat: fab.lat,
      lon: fab.lon,
      region: fab.region || classifyGlobalRegion(fab.lat, fab.lon),
      symbols: fab.symbols || ["TSM", "NVDA", "SOXX"],
      context: fab.nodeSpec || fab.capacity || "Industrial hub",
    });
  }
  for (const ref of GLOBAL_REFINERIES.filter((r) => r.flagship).slice(0, 24)) {
    hubs.push({
      id: `refinery:${ref.id}`,
      name: ref.name,
      shortName: ref.shortName || ref.name,
      category: "Flagship Refinery",
      kind: "energy",
      lat: ref.lat,
      lon: ref.lon,
      region: ref.region || classifyGlobalRegion(ref.lat, ref.lon),
      symbols: ref.symbols || ["XOM", "CVX", "BZ=F", "HO=F"],
      context: ref.capacity || "Refining complex",
    });
  }
  for (const cl of CLOUD_AI_REGIONS.slice(0, 18)) {
    hubs.push({
      id: `cloud:${cl.id}`,
      name: cl.name,
      shortName: cl.shortName || cl.name,
      category: cl.isAiSupercluster ? "AI Supercluster" : "Cloud Region",
      kind: "cloud",
      lat: cl.lat,
      lon: cl.lon,
      region: cl.region || classifyGlobalRegion(cl.lat, cl.lon),
      symbols: cl.symbols || ["NVDA", "MSFT", "AMZN"],
      context: cl.powerGw ? `${cl.powerGw} GW grid campus` : "Cloud cluster",
    });
  }

  const impacts = [];
  for (const h of hubs) {
    const nowWx = samplePackedWeatherGrid({
      windRgba: frame0.windRgba,
      atmosRgba: frame0.atmosRgba,
      hazardRgba: frame0.hazardRgba,
      width: frame0.width || WEATHER_GRID_W,
      height: frame0.height || WEATHER_GRID_H,
      lat: h.lat,
      lon: h.lon,
      kind: h.kind,
    });
    if (!nowWx) continue;

    let peakRisk = nowWx.riskScore;
    let peakWindKt = nowWx.windKt;
    let peakPrecip = nowWx.precipMmh;
    let peakOffsetH = 0;
    let peakReasons = nowWx.riskReasons;

    for (let f = 1; f < framesRaw.length; f++) {
      const fr = framesRaw[f];
      if (!fr?.windRgba || !fr?.atmosRgba) continue;
      const fw = samplePackedWeatherGrid({
        windRgba: fr.windRgba,
        atmosRgba: fr.atmosRgba,
        hazardRgba: fr.hazardRgba,
        width: fr.width || WEATHER_GRID_W,
        height: fr.height || WEATHER_GRID_H,
        lat: h.lat,
        lon: h.lon,
        kind: h.kind,
      });
      if (!fw) continue;
      if (fw.windKt > peakWindKt) peakWindKt = fw.windKt;
      if (fw.precipMmh > peakPrecip) peakPrecip = fw.precipMmh;
      if (fw.riskScore > peakRisk) {
        peakRisk = fw.riskScore;
        peakOffsetH = fr.offsetH || 0;
        peakReasons = fw.riskReasons;
      }
    }

    const combinedScore = Math.max(nowWx.riskScore, Math.round(peakRisk * 0.9));
    impacts.push({
      id: h.id,
      name: h.name,
      shortName: h.shortName,
      category: h.category,
      kind: h.kind,
      lat: h.lat,
      lon: h.lon,
      region: h.region,
      symbols: (h.symbols || []).slice(0, 4),
      context: h.context,
      riskScore: combinedScore,
      riskLevel:
        combinedScore >= 65
          ? "critical"
          : combinedScore >= 38
            ? "elevated"
            : combinedScore >= 18
              ? "advisory"
              : "nominal",
      now: {
        tempC: nowWx.tempC,
        windKt: nowWx.windKt,
        gustKt: nowWx.gustKt,
        windCompass: nowWx.windCompass,
        precipMmh: nowWx.precipMmh,
        precipPhase: nowWx.precipPhase,
        mslpHpa: nowWx.mslpHpa,
        waveHeightM: nowWx.waveHeightM,
        beaufortForce: nowWx.beaufortForce,
        beaufortLabel: nowWx.beaufortLabel,
      },
      peak48h: {
        riskScore: peakRisk,
        windKt: Number(peakWindKt.toFixed(1)),
        precipMmh: Number(peakPrecip.toFixed(1)),
        atOffsetH: peakOffsetH,
      },
      reasons: peakReasons.length ? peakReasons : ["Nominal atmospheric conditions"],
    });
  }

  impacts.sort((a, b) => b.riskScore - a.riskScore || b.peak48h.windKt - a.peak48h.windKt);

  const samplePoints = (pts, kind) =>
    pts
      .map(([lat, lon]) =>
        samplePackedWeatherGrid({
          windRgba: frame0.windRgba,
          atmosRgba: frame0.atmosRgba,
          hazardRgba: frame0.hazardRgba,
          width: frame0.width || WEATHER_GRID_W,
          height: frame0.height || WEATHER_GRID_H,
          lat,
          lon,
          kind,
        }),
      )
      .filter(Boolean);

  const avg = (arr, fn) => (arr.length ? arr.reduce((s, x) => s + fn(x), 0) / arr.length : 0);
  const maxOf = (arr, fn) => (arr.length ? Math.max(...arr.map(fn)) : 0);
  const minOf = (arr, fn) => (arr.length ? Math.min(...arr.map(fn)) : 0);

  // 1. NW Europe Gas & Offshore Wind
  const euCities = samplePoints(
    [
      [51.5, -0.1],
      [51.9, 4.5],
      [50.1, 8.7],
      [48.9, 2.3],
      [53.5, 10.0],
      [52.5, 13.4],
    ],
    "energy",
  );
  const northSea = samplePoints(
    [
      [56.0, 3.0],
      [54.5, 5.5],
      [57.5, 1.5],
      [55.0, 8.0],
    ],
    "energy",
  );
  const euAvgTemp = avg(euCities, (x) => x.tempC);
  const euHdd = Math.max(0, 18 - euAvgTemp);
  const nsWindMs = avg(northSea, (x) => x.windMs);
  const nsWindCf = Math.round(
    Math.min(98, Math.max(4, Math.pow(Math.min(1, Math.max(0, (nsWindMs - 2.5) / 10.5)), 2.2) * 96)),
  );
  const euRegime =
    euAvgTemp <= 1 && nsWindCf <= 25
      ? "Dunkelflaute / Gas Surge"
      : euAvgTemp <= 4
        ? "High Heating Demand"
        : nsWindCf >= 72
          ? "Strong Wind Oversupply"
          : "Balanced Demand";

  // 2. US Gulf Coast LNG & ERCOT Grid
  const usGulf = samplePoints(
    [
      [29.7, -95.3],
      [29.7, -93.9],
      [27.8, -97.4],
      [30.0, -90.1],
      [32.8, -96.8],
      [27.5, -90.0],
    ],
    "energy",
  );
  const gulfTemp = avg(usGulf, (x) => x.tempC);
  const gulfMaxGust = maxOf(usGulf, (x) => x.gustKt);
  const gulfMaxCape = maxOf(usGulf, (x) => x.cape);
  const gulfRegime =
    gulfMaxGust >= 42
      ? "Gulf Storm Disruption"
      : gulfTemp <= 2
        ? "Texas Freeze Risk"
        : gulfTemp >= 35
          ? "Peak ERCOT Cooling Load"
          : gulfMaxCape >= 1800
            ? "Convective Squall Watch"
            : "Nominal Operations";

  // 3. Taiwan & East Asia Fab Corridor
  const eastAsia = samplePoints(
    [
      [24.8, 121.0],
      [23.0, 120.2],
      [37.5, 127.0],
      [31.2, 121.5],
      [35.7, 139.7],
      [20.5, 121.5],
    ],
    "industrial",
  );
  const eaMaxWind = maxOf(eastAsia, (x) => x.windKt);
  const eaMaxRain = maxOf(eastAsia, (x) => x.precipMmh);
  const eaAvgTemp = avg(eastAsia, (x) => x.tempC);
  const eaRegime =
    eaMaxWind >= 40
      ? "Typhoon / Gale Warning"
      : eaMaxRain >= 8
        ? "Heavy Monsoon / Flood"
        : eaMaxWind >= 25
          ? "Strait Rough Seas"
          : "Clear Fab Corridor";

  // 4. Global Maritime Trunk Sea-State
  const seaLanes = samplePoints(
    [
      [48.0, -30.0],
      [49.8, -3.0],
      [26.6, 56.3],
      [12.6, 43.3],
      [2.5, 101.4],
      [-34.8, 18.4],
      [36.0, 145.0],
    ],
    "maritime",
  );
  const seaMaxWind = maxOf(seaLanes, (x) => x.windKt);
  const seaMaxMs = maxOf(seaLanes, (x) => x.windMs);
  const seaHsM = estimateWaveHeightM(seaMaxMs);
  const seaBeaufort = beaufortFromKnots(seaMaxWind);
  const seaRegime =
    seaMaxWind >= 44
      ? "Severe Ocean Gale Delays"
      : seaMaxWind >= 30
        ? "Rough Transit Seas"
        : "Smooth Global Routing";

  // 5. US Midwest & Black Sea Grain Belt
  const grainBelt = samplePoints(
    [
      [41.6, -93.6], // Iowa
      [38.5, -98.0], // Kansas
      [40.1, -89.4], // Illinois
      [48.5, 32.3], // Central Ukraine
      [46.5, 30.7], // Odesa Black Sea
      [47.2, 39.7], // Rostov / Azov
    ],
    "general",
  );
  const grainMinTemp = minOf(grainBelt, (x) => x.tempC);
  const grainMaxTemp = maxOf(grainBelt, (x) => x.tempC);
  const grainMaxPrecip = maxOf(grainBelt, (x) => x.precipMmh);
  const grainRegime =
    grainMinTemp <= -14
      ? "Winterkill Freeze Watch"
      : grainMaxTemp >= 36
        ? "Heat / Moisture Stress"
        : grainMaxPrecip >= 6
          ? "Heavy Rain / Field Delay"
          : "Benign Crop Weather";

  // 6. Australia Pilbara & Andes Critical Mining Belt
  const miningBelt = samplePoints(
    [
      [-20.3, 118.6], // Port Hedland iron ore
      [-20.7, 116.8], // Dampier Pilbara
      [-24.3, -69.1], // Escondida copper Chile
      [-23.5, -68.2], // Atacama lithium
      [-6.1, -50.2], // Carajás iron ore Brazil
    ],
    "industrial",
  );
  const mineMaxWind = maxOf(miningBelt, (x) => x.windKt);
  const mineMaxRain = maxOf(miningBelt, (x) => x.precipMmh);
  const mineMaxTemp = maxOf(miningBelt, (x) => x.tempC);
  const mineRegime =
    mineMaxWind >= 36
      ? "Pilbara Port Cyclone Risk"
      : mineMaxRain >= 7
        ? "Pit / Rail Washout Risk"
        : mineMaxTemp >= 40
          ? "Extreme Outback Heat"
          : "Nominal Extraction";

  const regionalIndices = [
    {
      id: "eu-energy",
      name: "NW Europe Gas & Wind",
      lat: 53.2,
      lon: 5.5,
      headlineMetric: `${euAvgTemp.toFixed(1)}°C · ${nsWindCf}% Wind CF`,
      regime: euRegime,
      severity: euAvgTemp <= 1 && nsWindCf <= 25 ? "critical" : euAvgTemp <= 4 ? "elevated" : "normal",
      detail: `Heating Degree Index ${euHdd.toFixed(1)} · North Sea offshore wind ${msToKnots(nsWindMs).toFixed(0)} kt (${nsWindCf}% est. output).`,
      symbols: ["TTF=F", "NG=F", "EQNR", "RWE.DE"],
    },
    {
      id: "us-gulf",
      name: "US Gulf LNG & ERCOT",
      lat: 29.5,
      lon: -94.8,
      headlineMetric: `${gulfTemp.toFixed(1)}°C · G${Math.round(gulfMaxGust)} kt`,
      regime: gulfRegime,
      severity:
        gulfMaxGust >= 42 || gulfTemp <= 2 || gulfTemp >= 36
          ? "critical"
          : gulfMaxCape >= 1800
            ? "elevated"
            : "normal",
      detail: `Max CAPE ${Math.round(gulfMaxCape)} J/kg across Houston–Sabine Pass–Corpus Christi export & refining belt.`,
      symbols: ["LNG", "NG=F", "CL=F", "XOM"],
    },
    {
      id: "east-asia-fabs",
      name: "Taiwan & APAC Fab Belt",
      lat: 25.0,
      lon: 121.5,
      headlineMetric: `${Math.round(eaMaxWind)} kt · ${eaMaxRain.toFixed(1)} mm/h`,
      regime: eaRegime,
      severity: eaMaxWind >= 40 ? "critical" : eaMaxWind >= 25 || eaMaxRain >= 8 ? "elevated" : "normal",
      detail: `Avg ${eaAvgTemp.toFixed(1)}°C across Hsinchu, Tainan, Seoul, Shanghai & Luzon Strait shipping approach.`,
      symbols: ["TSM", "NVDA", "SOXX", "1919.HK"],
    },
    {
      id: "global-shipping",
      name: "Global Sea-State Index",
      lat: 48.0,
      lon: -28.0,
      headlineMetric: `BF ${seaBeaufort.force} · ${seaHsM}m Hs`,
      regime: seaRegime,
      severity: seaMaxWind >= 44 ? "critical" : seaMaxWind >= 30 ? "elevated" : "normal",
      detail: `Peak ${Math.round(seaMaxWind)} kt (${seaBeaufort.label}, ~${seaHsM} m waves) across Atlantic, Cape, Suez & Pacific trunk lanes.`,
      symbols: ["MAERSK-B.CO", "FRO", "STNG", "BZ=F"],
    },
    {
      id: "global-grain",
      name: "Midwest & Black Sea Grain",
      lat: 47.0,
      lon: 32.0,
      headlineMetric: `${grainMinTemp.toFixed(0)}°..${grainMaxTemp.toFixed(0)}°C · ${grainMaxPrecip.toFixed(1)} mm/h`,
      regime: grainRegime,
      severity: grainMinTemp <= -14 || grainMaxTemp >= 36 ? "elevated" : "normal",
      detail: `Breadbasket temperature range across US Plains (IA/KS/IL) and Ukraine/Black Sea export corridor.`,
      symbols: ["ZW=F", "ZC=F", "ZS=F", "ADM"],
    },
    {
      id: "mining-belt",
      name: "Pilbara & Andes Mining",
      lat: -20.5,
      lon: 118.0,
      headlineMetric: `${Math.round(mineMaxWind)} kt · ${mineMaxTemp.toFixed(0)}°C`,
      regime: mineRegime,
      severity: mineMaxWind >= 36 ? "critical" : mineMaxRain >= 7 || mineMaxTemp >= 40 ? "elevated" : "normal",
      detail: `Western Australia iron-ore port corridor (Port Hedland/Dampier) & Chile/Brazil copper-lithium belt.`,
      symbols: ["BHP", "RIO", "VALE", "SCCO"],
    },
  ];

  return {
    assetImpacts: impacts.slice(0, 56),
    regionalIndices,
  };
}

export function createWeatherService({
  db = null,
  eventStore = null,
  fetcher = fetch,
  enabled = true,
} = {}) {
  let state = {
    status: enabled ? "initializing" : "disabled",
    provider: "NOAA GFS 0.25°",
    mirrorUsed: "AWS Open Data",
    gridResolutionDeg: 0.25,
    gridWidth: WEATHER_GRID_HD_W,
    gridHeight: WEATHER_GRID_HD_H,
    satelliteProvider: "NASA GIBS + EUMETSAT 2K IR",
    satelliteResolution: "2048×1024",
    cycleId: null,
    cycleUtcIso: null,
    satelliteTimeIso: null,
    hasSatelliteIr: false,
    updatedAt: 0,
    framesTotal: FORECAST_OFFSETS_H.length,
    framesReady: 0,
    frames: [],
    pressureCenters: [],
    extremes: null,
    alerts: [],
    cycloneTracks: [],
    assetImpacts: [],
    regionalIndices: [],
    stats: {
      elevatedHubs: 0,
      criticalHubs: 0,
      activeAlerts: 0,
      activeCyclones: 0,
      lowCenters: 0,
      highCenters: 0,
    },
  };

  let memoryFramesRaw = [];
  const blobMemCache = new Map();
  let inFlight = null;
  let satInFlight = null;
  let refreshTimer = null;
  let satTimer = null;
  let lastGfsAt = 0;
  let lastSatAt = 0;
  let lastAlertsAt = 0;
  let consecutiveFailures = 0;
  let nextAllowedAttemptAt = 0;
  let activeRunToken = 0;
  let stopped = false;

  function loadPersistedBlob(key) {
    if (blobMemCache.has(key)) {
      const hit = blobMemCache.get(key);
      // Refresh LRU insertion order
      blobMemCache.delete(key);
      blobMemCache.set(key, hit);
      return hit;
    }
    if (!db) return null;
    try {
      const row = db
        .prepare("SELECT mime, bytes, updated_at FROM globe_weather_blobs WHERE key = ?")
        .get(key);
      if (!row?.bytes) return null;
      const val = { mime: row.mime, buf: Buffer.from(row.bytes), updatedAt: row.updated_at };
      blobMemCache.set(key, val);
      while (blobMemCache.size > 18) {
        const oldest = blobMemCache.keys().next().value;
        if (!oldest) break;
        blobMemCache.delete(oldest);
      }
      return val;
    } catch {
      return null;
    }
  }

  function savePersistedBlob(key, mime, buf, updatedAt = Date.now()) {
    const val = { mime, buf, updatedAt };
    blobMemCache.set(key, val);
    // Keep in-memory blob cache bounded (~30 MB max for 0.25° PNGs); SQLite serves older frames in <2ms
    if (blobMemCache.size > 18) {
      const oldest = blobMemCache.keys().next().value;
      if (oldest) blobMemCache.delete(oldest);
    }
    if (!db) return;
    try {
      db.prepare(
        `INSERT INTO globe_weather_blobs(key, mime, bytes, updated_at)
         VALUES(?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           mime=excluded.mime,
           bytes=excluded.bytes,
           updated_at=excluded.updated_at`,
      ).run(key, mime, buf, updatedAt);
    } catch {
      // Non-fatal persistence miss
    }
  }

  function pruneOldBlobs(keepPrefix) {
    if (!db || !keepPrefix) return;
    try {
      db.prepare(
        "DELETE FROM globe_weather_blobs WHERE key NOT LIKE ? AND key != ?",
      ).run(`${keepPrefix}%`, SAT_IR_BLOB_KEY);
    } catch {
      // Ignore
    }
  }

  async function hydrateFromStore() {
    if (!enabled || !eventStore) return;
    try {
      // Permanently purge any legacy pre-2K SSEC RealEarth satellite blob on upgrade
      try {
        db?.prepare("DELETE FROM globe_weather_blobs WHERE key = 'sat-ir:latest'").run();
      } catch {
        // Non-fatal
      }
      const snaps = eventStore.loadFeedSnapshots();
      const saved = snaps.weather?.data;
      if (!saved?.cycleId || !Array.isArray(saved.frames) || !saved.frames.length) return;
      const satBlob = loadPersistedBlob(SAT_IR_BLOB_KEY);
      const hasV2Sat = Boolean(satBlob);
      state = {
        ...state,
        ...saved,
        hasSatelliteIr: hasV2Sat,
        satelliteTimeIso: hasV2Sat ? saved.satelliteTimeIso || saved.cycleUtcIso || null : null,
        satelliteProvider: hasV2Sat
          ? saved.satelliteProvider || "NASA GIBS + EUMETSAT 2K IR"
          : "NOAA GFS 0.25° 3-Layer Clouds",
        satelliteResolution: "2048×1024",
        satelliteUrl: hasV2Sat
          ? `/api/globe/weather/tex/${encodeURIComponent(saved.cycleId)}/0/sat-ir?t=${encodeURIComponent(saved.satelliteTimeIso || saved.cycleUtcIso || "live")}&v=2k-pub`
          : null,
      };
      lastGfsAt = snaps.weather.fetchedAt || saved.updatedAt || 0;
      lastSatAt = satBlob?.updatedAt || 0;
      const rawFrames = [];
      for (const fr of saved.frames) {
        const wBlob = loadPersistedBlob(`${saved.cycleId}:${fr.idx}:wind`);
        const aBlob = loadPersistedBlob(`${saved.cycleId}:${fr.idx}:atmos`);
        const hBlob = loadPersistedBlob(`${saved.cycleId}:${fr.idx}:hazard`);
        if (wBlob && aBlob) {
          const [wObj, aObj, hObj] = await Promise.all([
            sharp(wBlob.buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
            sharp(aBlob.buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
            hBlob
              ? sharp(hBlob.buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
              : Promise.resolve(null),
          ]);
          const w = wObj.info.width;
          const h = wObj.info.height;
          const keepFull = fr.idx === 0 || w <= WEATHER_GRID_W;
          rawFrames.push({
            idx: fr.idx,
            offsetH: fr.offsetH,
            validUtcIso: fr.validUtcIso,
            label: fr.label,
            width: keepFull ? w : WEATHER_GRID_W,
            height: keepFull ? h : WEATHER_GRID_H,
            windRgba: keepFull ? wObj.data : downsampleRgbaToHalf(wObj.data, w, h),
            atmosRgba: keepFull ? aObj.data : downsampleRgbaToHalf(aObj.data, w, h),
            hazardRgba: hObj
              ? keepFull
                ? hObj.data
                : downsampleRgbaToHalf(hObj.data, w, h)
              : null,
          });
        }
      }
      if (rawFrames.length) {
        memoryFramesRaw = rawFrames;
      }
    } catch {
      // Fresh fetch will populate cleanly
    }
  }

  async function fetchWithRetry(url, opts = {}, retries = 2) {
    let lastErr = null;
    for (let i = 0; i < retries; i++) {
      if (stopped) throw new Error("Weather service stopped");
      try {
        const res = await fetcher(url, {
          ...opts,
          headers: {
            "User-Agent": UA,
            ...(opts.headers || {}),
          },
          signal: AbortSignal.timeout(opts.timeoutMs || 14_000),
        });
        if (!res.ok) {
          await res.body?.cancel?.();
          throw new Error(`HTTP ${res.status} for ${url}`);
        }
        return res;
      } catch (err) {
        lastErr = err;
        if (i < retries - 1 && !stopped) {
          await new Promise((r) => setTimeout(r, 280 * (i + 1)));
        }
      }
    }
    throw lastErr;
  }

  // Fetch a GFS path across our triple-cloud mirror chain (preferred mirror first, automatic failover)
  async function fetchFromGfsMirrors(relPath, preferredMirrorId = "aws", opts = {}) {
    const ordered = [
      ...GFS_MIRRORS.filter((m) => m.id === preferredMirrorId),
      ...GFS_MIRRORS.filter((m) => m.id !== preferredMirrorId),
    ];
    let lastErr = null;
    for (const mirror of ordered) {
      try {
        const res = await fetchWithRetry(`${mirror.base}/${relPath}`, opts, 2);
        return { res, mirror };
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error(`All GFS mirrors failed for ${relPath}`);
  }

  // Auto-discover latest complete 72h NOAA GFS run: 0.25° HD (1-hour steps) first, 0.50° fallback across AWS -> GCS -> NOMADS
  // Verifies both baseHour (NOW) and baseHour+72h so we never switch mid-upload to a partial NOAA run
  async function discoverLatestGfsCycle() {
    const now = Date.now();
    const anchorMs = now - 3.5 * 3600_000;
    const latestSlotMs = Math.floor(anchorMs / (6 * 3600_000)) * (6 * 3600_000);
    const maxOffsetH = FORECAST_OFFSETS_H[FORECAST_OFFSETS_H.length - 1] || 72;
    let partialCandidate = null;

    for (const tier of GFS_TIERS) {
      for (let back = 0; back < 5; back++) {
        const cycleMs = latestSlotMs - back * 6 * 3600_000;
        const dt = new Date(cycleMs);
        const ymd = `${dt.getUTCFullYear()}${pad2(dt.getUTCMonth() + 1)}${pad2(dt.getUTCDate())}`;
        const hh = pad2(dt.getUTCHours());
        const stepH = tier.stepHours;
        const baseHour = Math.max(stepH, Math.round((now - cycleMs) / (stepH * 3600_000)) * stepH);
        const relIdx = `gfs.${ymd}/${hh}/atmos/gfs.t${hh}z.${tier.product}.f${pad3(baseHour)}.idx`;
        const relEndIdx = `gfs.${ymd}/${hh}/atmos/gfs.t${hh}z.${tier.product}.f${pad3(baseHour + maxOffsetH)}.idx`;
        for (const mirror of GFS_MIRRORS) {
          try {
            const res = await fetchWithRetry(`${mirror.base}/${relIdx}`, { timeoutMs: 7500 }, 1);
            const text = await res.text();
            if (text.includes(":UGRD:10 m above ground:") && text.includes(":PRMSL:mean sea level:")) {
              const candidate = {
                cycleId: `gfs-${tier.id}-${ymd}-${hh}z-f${pad3(baseHour)}`,
                cycleMs,
                cycleUtcIso: dt.toISOString(),
                ymd,
                hh,
                baseHour,
                product: tier.product,
                gridW: tier.gridW,
                gridH: tier.gridH,
                resolutionDeg: tier.resolutionDeg,
                providerLabel: tier.providerLabel,
                mirrorId: mirror.id,
                mirrorLabel: mirror.label,
                firstIdxText: text,
              };
              try {
                const endRes = await fetchWithRetry(
                  `${mirror.base}/${relEndIdx}`,
                  { method: "HEAD", timeoutMs: 4500 },
                  1,
                );
                await endRes.body?.cancel?.();
                return candidate;
              } catch {
                if (!partialCandidate) partialCandidate = candidate;
                break; // Cycle is still mid-upload on NOAA; try previous complete 6h cycle
              }
            }
          } catch {
            // Try next mirror
          }
        }
      }
    }
    if (partialCandidate) return partialCandidate;
    throw new Error("No recent NOAA GFS cycle available across AWS, GCS, or NOMADS");
  }

  function resolveIdxByteRanges(idxText) {
    const lines = idxText.trim().split("\n");
    const ranges = {};
    for (const spec of GFS_FIELD_PATTERNS) {
      let i = lines.findIndex(spec.match);
      if (i === -1 && spec.fallback) i = lines.findIndex(spec.fallback);
      if (i === -1) continue;
      const start = Number(lines[i].split(":")[1]);
      const end = i + 1 < lines.length ? Number(lines[i + 1].split(":")[1]) - 1 : "";
      if (Number.isFinite(start)) {
        ranges[spec.key] = `bytes=${start}-${end}`;
      }
    }
    return ranges;
  }

  async function fetchAndBakeGfsFrame({ cycle, frameIdx, offsetH, prefetchedIdx = null }) {
    const fHour = cycle.baseHour + offsetH;
    const product = cycle.product || "pgrb2.0p25";
    const gridW = cycle.gridW || WEATHER_GRID_HD_W;
    const gridH = cycle.gridH || WEATHER_GRID_HD_H;
    const relBase = `gfs.${cycle.ymd}/${cycle.hh}/atmos/gfs.t${cycle.hh}z.${product}.f${pad3(fHour)}`;
    let idxText = prefetchedIdx;
    if (!idxText) {
      const { res } = await fetchFromGfsMirrors(`${relBase}.idx`, cycle.mirrorId, { timeoutMs: 9000 });
      idxText = await res.text();
    }
    const ranges = resolveIdxByteRanges(idxText);

    const keys = Object.keys(ranges);
    const decoded = {};
    for (let i = 0; i < keys.length; i += 3) {
      if (stopped) throw new Error("Weather service stopped");
      const batch = keys.slice(i, i + 3);
      await Promise.all(
        batch.map(async (k) => {
          const { res } = await fetchFromGfsMirrors(relBase, cycle.mirrorId, {
            headers: { Range: ranges[k] },
            timeoutMs: 16_000,
          });
          const buf = Buffer.from(await res.arrayBuffer());
          const g = decodeGrib2Message(buf);
          decoded[k] = resampleEquirectangularGrid(g.data, g.ni, g.nj, gridW, gridH);
        }),
      );
    }

    if (!decoded.u10 || !decoded.v10 || !decoded.tmp2m || !decoded.prmsl) {
      throw new Error(`Incomplete GFS frame f${pad3(fHour)}`);
    }

    const packed = packFieldsToRgba(decoded, gridW, gridH);

    const [windPng, atmosPng, hazardPng, cloudsPng] = await Promise.all([
      sharp(packed.windRgba, {
        raw: { width: gridW, height: gridH, channels: 4 },
      })
        .png({ compressionLevel: 6 })
        .toBuffer(),
      sharp(packed.atmosRgba, {
        raw: { width: gridW, height: gridH, channels: 4 },
      })
        .png({ compressionLevel: 6 })
        .toBuffer(),
      sharp(packed.hazardRgba, {
        raw: { width: gridW, height: gridH, channels: 4 },
      })
        .png({ compressionLevel: 6 })
        .toBuffer(),
      sharp(packed.cloudsRgba, {
        raw: { width: gridW, height: gridH, channels: 4 },
      })
        .png({ compressionLevel: 6 })
        .toBuffer(),
    ]);

    const now = Date.now();
    savePersistedBlob(`${cycle.cycleId}:${frameIdx}:wind`, "image/png", windPng, now);
    savePersistedBlob(`${cycle.cycleId}:${frameIdx}:atmos`, "image/png", atmosPng, now);
    savePersistedBlob(`${cycle.cycleId}:${frameIdx}:hazard`, "image/png", hazardPng, now);
    savePersistedBlob(`${cycle.cycleId}:${frameIdx}:clouds`, "image/png", cloudsPng, now);

    const validMs = cycle.cycleMs + fHour * 3600_000;
    const label = offsetH === 0 ? "NOW" : `+${offsetH}h`;
    const meta = {
      idx: frameIdx,
      offsetH,
      forecastHour: fHour,
      label,
      width: gridW,
      height: gridH,
      validUtcIso: new Date(validMs).toISOString(),
      urls: {
        wind: `/api/globe/weather/tex/${encodeURIComponent(cycle.cycleId)}/${frameIdx}/wind`,
        atmos: `/api/globe/weather/tex/${encodeURIComponent(cycle.cycleId)}/${frameIdx}/atmos`,
        hazard: `/api/globe/weather/tex/${encodeURIComponent(cycle.cycleId)}/${frameIdx}/hazard`,
        clouds: `/api/globe/weather/tex/${encodeURIComponent(cycle.cycleId)}/${frameIdx}/clouds`,
      },
    };

    const keepFull = frameIdx === 0 || gridW <= WEATHER_GRID_W;
    return {
      meta,
      raw: {
        idx: frameIdx,
        offsetH,
        label,
        width: keepFull ? gridW : WEATHER_GRID_W,
        height: keepFull ? gridH : WEATHER_GRID_H,
        validUtcIso: meta.validUtcIso,
        windRgba: keepFull ? packed.windRgba : downsampleRgbaToHalf(packed.windRgba, gridW, gridH),
        atmosRgba: keepFull ? packed.atmosRgba : downsampleRgbaToHalf(packed.atmosRgba, gridW, gridH),
        hazardRgba: keepFull ? packed.hazardRgba : downsampleRgbaToHalf(packed.hazardRgba, gridW, gridH),
      },
      decoded,
      gridW,
      gridH,
      prmslHpa: packed.prmslHpa,
      windSpeedKt: packed.windSpeedKt,
    };
  }

  // Institutional Failover #4: ECMWF IFS 0.25° Open Data (CC-BY-4.0) via ecCodes in Docker
  async function tryEcmwfFallbackFrame() {
    try {
      await execFileAsync("grib_get_data", ["-V"], { timeout: 2000 });
    } catch {
      return null;
    }
    const anchorMs = Date.now() - 7 * 3600_000;
    const cycleMs = Math.floor(anchorMs / (6 * 3600_000)) * (6 * 3600_000);
    const dt = new Date(cycleMs);
    const ymd = `${dt.getUTCFullYear()}${pad2(dt.getUTCMonth() + 1)}${pad2(dt.getUTCDate())}`;
    const hh = pad2(dt.getUTCHours());
    const stepH = Math.max(3, Math.round((Date.now() - cycleMs) / (3 * 3600_000)) * 3);
    const base = `${ECMWF_S3_BASE}/${ymd}/${hh}z/ifs/0p25/oper/${ymd}${hh}0000-${stepH}h-oper-fc`;
    const idxRes = await fetchWithRetry(`${base}.index`, { timeoutMs: 8000 }, 1);
    const entries = (await idxRes.text())
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));

    const want = [
      { key: "u10", param: "10u", levtype: "sfc" },
      { key: "v10", param: "10v", levtype: "sfc" },
      { key: "u250", param: "u", levtype: "pl", levelist: "250" },
      { key: "v250", param: "v", levtype: "pl", levelist: "250" },
      { key: "tmp2m", param: "2t", levtype: "sfc" },
      { key: "prmsl", param: "msl", levtype: "sfc" },
      { key: "gust", param: "10fg", levtype: "sfc" },
      { key: "tcdc", param: "tcc", levtype: "sfc", scale: 100 },
    ];
    const decoded = {};
    for (const w of want) {
      const e = entries.find(
        (x) =>
          x.param === w.param &&
          x.levtype === w.levtype &&
          (!w.levelist || String(x.levelist) === w.levelist),
      );
      if (!e) continue;
      const r = await fetchWithRetry(
        `${base}.grib2`,
        { headers: { Range: `bytes=${e._offset}-${e._offset + e._length - 1}` }, timeoutMs: 12_000 },
        1,
      );
      // Stage on persistent volume directory when available so 32 MB /tmp tmpfs is never exhausted
      const stageDir = process.env.DATABASE_PATH
        ? path.dirname(path.resolve(process.env.DATABASE_PATH))
        : os.tmpdir();
      const tmpFile = path.join(stageDir, `.ecmwf-${w.key}-${Date.now()}.grib2`);
      await writeFile(tmpFile, Buffer.from(await r.arrayBuffer()));
      try {
        const { stdout } = await execFileAsync("grib_get_data", ["-F", "%.2f", tmpFile], {
          maxBuffer: 44 * 1024 * 1024,
          timeout: 15_000,
        });
        const grid = new Float32Array(WEATHER_GRID_W * WEATHER_GRID_H);
        const lines = stdout.split("\n");
        const mult = w.scale || 1;
        for (let i = 1; i < lines.length; i++) {
          const parts = lines[i].trim().split(/\s+/);
          if (parts.length < 3) continue;
          const lat = Number(parts[0]);
          const lon = Number(parts[1]);
          const val = Number(parts[2]);
          if (!Number.isFinite(val)) continue;
          const x =
            Math.round(((((lon + 180) % 360) + 360) % 360) / 360 * WEATHER_GRID_W) % WEATHER_GRID_W;
          const y = Math.max(
            0,
            Math.min(WEATHER_GRID_H - 1, Math.round(((90 - lat) / 180) * (WEATHER_GRID_H - 1))),
          );
          grid[y * WEATHER_GRID_W + x] = val * mult;
        }
        decoded[w.key] = grid;
      } finally {
        await unlink(tmpFile).catch(() => {});
      }
    }
    if (!decoded.u10 || !decoded.v10 || !decoded.tmp2m || !decoded.prmsl) return null;
    if (!decoded.u250) decoded.u250 = decoded.u10;
    if (!decoded.v250) decoded.v250 = decoded.v10;
    if (!decoded.tcdc) decoded.tcdc = new Float32Array(WEATHER_GRID_W * WEATHER_GRID_H);
    if (!decoded.prate) decoded.prate = new Float32Array(WEATHER_GRID_W * WEATHER_GRID_H);

    const cycleId = `ecmwf-${ymd}-${hh}z-f${pad3(stepH)}`;
    const packed = packFieldsToRgba(decoded, WEATHER_GRID_W, WEATHER_GRID_H);
    const [windPng, atmosPng, hazardPng, cloudsPng] = await Promise.all([
      sharp(packed.windRgba, { raw: { width: WEATHER_GRID_W, height: WEATHER_GRID_H, channels: 4 } })
        .png({ compressionLevel: 6 })
        .toBuffer(),
      sharp(packed.atmosRgba, { raw: { width: WEATHER_GRID_W, height: WEATHER_GRID_H, channels: 4 } })
        .png({ compressionLevel: 6 })
        .toBuffer(),
      sharp(packed.hazardRgba, { raw: { width: WEATHER_GRID_W, height: WEATHER_GRID_H, channels: 4 } })
        .png({ compressionLevel: 6 })
        .toBuffer(),
      sharp(packed.cloudsRgba, { raw: { width: WEATHER_GRID_W, height: WEATHER_GRID_H, channels: 4 } })
        .png({ compressionLevel: 6 })
        .toBuffer(),
    ]);
    const now = Date.now();
    savePersistedBlob(`${cycleId}:0:wind`, "image/png", windPng, now);
    savePersistedBlob(`${cycleId}:0:atmos`, "image/png", atmosPng, now);
    savePersistedBlob(`${cycleId}:0:hazard`, "image/png", hazardPng, now);
    savePersistedBlob(`${cycleId}:0:clouds`, "image/png", cloudsPng, now);
    return {
      cycleId,
      cycleUtcIso: dt.toISOString(),
      provider: "ECMWF IFS 0.25° Open Data",
      mirrorLabel: "ECMWF Open Data (CC-BY-4.0)",
      meta: {
        idx: 0,
        offsetH: 0,
        forecastHour: stepH,
        label: "NOW",
        validUtcIso: new Date(cycleMs + stepH * 3600_000).toISOString(),
        urls: {
          wind: `/api/globe/weather/tex/${encodeURIComponent(cycleId)}/0/wind`,
          atmos: `/api/globe/weather/tex/${encodeURIComponent(cycleId)}/0/atmos`,
          hazard: `/api/globe/weather/tex/${encodeURIComponent(cycleId)}/0/hazard`,
          clouds: `/api/globe/weather/tex/${encodeURIComponent(cycleId)}/0/clouds`,
        },
      },
      raw: {
        idx: 0,
        offsetH: 0,
        label: "NOW",
        validUtcIso: new Date(cycleMs + stepH * 3600_000).toISOString(),
        windRgba: packed.windRgba,
        atmosRgba: packed.atmosRgba,
        hazardRgba: packed.hazardRgba,
      },
      decoded,
      prmslHpa: packed.prmslHpa,
      windSpeedKt: packed.windSpeedKt,
    };
  }

  // 100% Watermark-Free Public-Domain 2K (2048x1024) 5-Satellite Geostationary IR Ring:
  // NASA GIBS (GOES-West -137.2°, GOES-East -75.2°, Himawari-9 +140.7°) + EUMETSAT (Meteosat FES 0°, IODC +45.5°)
  // Packs R = calibrated IR brightness (0..255), G = smooth feathered disk coverage mask, B = cold anvil boost
  async function refreshSatelliteIr() {
    if (!enabled || stopped) return false;
    if (satInFlight) return satInFlight;
    satInFlight = (async () => {
      try {
        const W = 2048;
        const H = 1024;
        const fetchRawRgba = async (url, timeoutMs = 13_000, resize = false) => {
          const res = await fetchWithRetry(url, { timeoutMs }, 1);
          const ct = res.headers.get("content-type") || "";
          if (!/image/i.test(ct)) throw new Error("WMS did not return image");
          const buf = Buffer.from(await res.arrayBuffer());
          let pipe = sharp(buf);
          if (resize) pipe = pipe.resize(W, H, { kernel: sharp.kernel.cubic });
          return pipe.ensureAlpha().raw().toBuffer();
        };

        const [ehRes, westRes, fesRes, iodcRes] = await Promise.allSettled([
          fetchRawRgba(NASA_GIBS_EAST_HIMAWARI_2K, 14_000, false),
          fetchRawRgba(NASA_GIBS_WEST_2K, 14_000, false),
          fetchRawRgba(EUMETSAT_FES_2K, 14_000, false),
          fetchRawRgba(EUMETSAT_IODC_1K, 12_000, true),
        ]);

        const eh = ehRes.status === "fulfilled" ? ehRes.value : null;
        const west = westRes.status === "fulfilled" ? westRes.value : null;
        const fes = fesRes.status === "fulfilled" ? fesRes.value : null;
        const iodc = iodcRes.status === "fulfilled" ? iodcRes.value : null;

        if (!eh && !west && !fes && !iodc) {
          throw new Error("All public-domain geostationary satellite IR feeds unavailable");
        }

        const deg2rad = Math.PI / 180;
        const diskWeight = (latRad, lonDeg, satLonDeg) => {
          let dLon = Math.abs(lonDeg - satLonDeg);
          if (dLon > 180) dLon = 360 - dLon;
          const cosAng = Math.cos(latRad) * Math.cos(dLon * deg2rad);
          const t = Math.max(0, Math.min(1, (cosAng - 0.36) / 0.28));
          return t * t * (3 - 2 * t);
        };
        const isBand13Overshoot = (buf, x, y) => {
          const o = (y * W + x) * 4;
          if (buf[o] > 48 || buf[o + 1] > 48 || buf[o + 2] > 48) return false;
          // Check 2px neighborhood for bright red/orange convective ring surrounding -85°C overshooting core
          for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) {
            const nx = (x + dx + W) % W;
            const ny = Math.max(0, Math.min(H - 1, y + dy));
            const no = (ny * W + nx) * 4;
            if (buf[no] > 175 && buf[no] - buf[no + 2] > 75) return true;
          }
          return false;
        };

        const rgbOut = Buffer.allocUnsafe(W * H * 3);
        for (let y = 0; y < H; y++) {
          const latDeg = 90 - (y / (H - 1)) * 180;
          const latRad = latDeg * deg2rad;
          for (let x = 0; x < W; x++) {
            const lonDeg = (x / W) * 360 - 180;
            const o4 = (y * W + x) * 4;
            let acc = 0;
            let wSum = 0;

            if (eh && eh[o4 + 3] > 200) {
              const wEh = Math.max(
                diskWeight(latRad, lonDeg, -75.2),
                diskWeight(latRad, lonDeg, 140.7),
              );
              if (wEh > 0.01) {
                const v = decodeBand13Ir(eh[o4], eh[o4 + 1], eh[o4 + 2], isBand13Overshoot(eh, x, y));
                acc += v * wEh;
                wSum += wEh;
              }
            }
            if (west && west[o4 + 3] > 200) {
              const wW = diskWeight(latRad, lonDeg, -137.2);
              if (wW > 0.01) {
                const v = decodeBand13Ir(west[o4], west[o4 + 1], west[o4 + 2], isBand13Overshoot(west, x, y));
                acc += v * wW;
                wSum += wW;
              }
            }
            if (fes && fes[o4 + 3] > 200) {
              const wF = diskWeight(latRad, lonDeg, 0.0);
              if (wF > 0.01) {
                acc += fes[o4] * wF;
                wSum += wF;
              }
            }
            if (iodc && iodc[o4 + 3] > 200 && lonDeg > 10) {
              // Feather western IODC flank across 10°E..26°E so zero 0° longitude seam over Europe/Africa
              const westFade = Math.min(1, (lonDeg - 10) / 16);
              const wI = diskWeight(latRad, lonDeg, 45.5) * westFade * westFade * (3 - 2 * westFade);
              if (wI > 0.01) {
                acc += iodc[o4] * wI;
                wSum += wI;
              }
            }

            const o3 = (y * W + x) * 3;
            const ir = wSum > 0.01 ? Math.max(0, Math.min(255, Math.round(acc / wSum))) : 0;
            const cov = Math.max(0, Math.min(255, Math.round(Math.min(1, wSum) * 255)));
            const anvil = ir > 165 ? Math.min(255, Math.round(((ir - 165) / 90) * 255)) : 0;
            rgbOut[o3] = ir;
            rgbOut[o3 + 1] = cov;
            rgbOut[o3 + 2] = anvil;
          }
        }

        const webpBuf = await sharp(rgbOut, { raw: { width: W, height: H, channels: 3 } })
          .webp({ quality: 88, effort: 4 })
          .toBuffer();

        const now = Date.now();
        // Round to 10-minute geostationary scan slot for clean timestamping
        const satIso = new Date(Math.floor(now / 600_000) * 600_000).toISOString();
        const activeCount = Number(Boolean(eh)) * 2 + Number(Boolean(west)) + Number(Boolean(fes)) + Number(Boolean(iodc));
        savePersistedBlob(SAT_IR_BLOB_KEY, "image/webp", webpBuf, now);
        state.hasSatelliteIr = true;
        state.satelliteTimeIso = satIso;
        state.satelliteProvider = activeCount >= 4 ? "NASA GIBS + EUMETSAT 2K IR" : "NASA/EUMETSAT + GFS 3-Layer";
        state.satelliteResolution = "2048×1024";
        if (state.cycleId) {
          state.satelliteUrl = `/api/globe/weather/tex/${encodeURIComponent(state.cycleId)}/0/sat-ir?t=${encodeURIComponent(satIso)}&v=2k-pub`;
        }
        lastSatAt = now;
        if (state.status === "live") persistSummarySnapshot();
        return true;
      } catch {
        if (loadPersistedBlob(SAT_IR_BLOB_KEY)) {
          state.hasSatelliteIr = true;
        }
        return false;
      } finally {
        satInFlight = null;
      }
    })();
    return satInFlight;
  }

  // Global 5-Agency Severe Weather & Cyclone Tracks:
  // NOAA NHC + UN/EC GDACS (w/ chained global TC tracks) + JMA Typhoons + NOAA NWS + DWD Europe
  async function fetchSevereWeatherAlerts() {
    if (!enabled || stopped) return { alerts: [], cycloneTracks: [] };
    const fromDate = new Date(Date.now() - 8 * 86_400_000).toISOString().slice(0, 10);
    const [gdacsRes, nhcRes, nwsRes, dwdRes, jmaRes] = await Promise.allSettled([
      fetchWithRetry(
        `https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC;FL;WF;DR&alertlevel=Green;Orange;Red&fromDate=${fromDate}`,
        { headers: { Accept: "application/json" }, timeoutMs: 9000 },
        1,
      ).then((r) => r.json()),
      fetchWithRetry("https://www.nhc.noaa.gov/CurrentStorms.json", { timeoutMs: 7000 }, 1).then((r) => r.json()),
      fetchWithRetry("https://api.weather.gov/alerts/active?status=actual&severity=Extreme,Severe", {
        headers: { Accept: "application/geo+json" },
        timeoutMs: 8000,
      }).then((r) => r.json()),
      fetchWithRetry("https://www.dwd.de/DWD/warnungen/warnapp/json/warnings.json", { timeoutMs: 6500 }, 1).then(
        (r) => r.text(),
      ),
      fetchWithRetry("https://www.jma.go.jp/bosai/typhoon/data/targetTc.json", { timeoutMs: 6000 }, 1).then((r) =>
        r.json(),
      ),
    ]);

    const alerts = [];
    const cycloneTracks = [];
    const seen = new Set();

    // 1. NOAA NHC Active Tropical Cyclones (Atlantic + East Pacific)
    if (nhcRes.status === "fulfilled" && Array.isArray(nhcRes.value?.activeStorms)) {
      for (const s of nhcRes.value.activeStorms.slice(0, 8)) {
        const lat = Number(s.latitudeNumeric);
        const lon = Number(s.longitudeNumeric);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const windKt = Number(s.intensity) || null;
        const heading = Number(s.movementDir) || 295;
        const speedKt = Number(s.movementSpeed) || 10;
        const rad = ((90 - heading) * Math.PI) / 180;
        const track = [[lat, lon]];
        for (let step = 1; step <= 5; step++) {
          const degDist = (speedKt * 14 * step) / 60;
          const nLat = Math.max(-60, Math.min(60, lat + Math.sin(rad) * degDist * 0.68));
          const nLon = lon + Math.cos(rad) * degDist * 0.78;
          track.push([Number(nLat.toFixed(2)), Number(nLon.toFixed(2))]);
        }
        const id = `wx-nhc:${s.id || s.name}`;
        seen.add(id);
        const item = {
          id,
          category: "Tropical Cyclone",
          code: "TC",
          name: `${s.classification || "Cyclone"} ${s.name || "Active"}`.trim(),
          shortName: `TC ${String(s.name || "NHC").toUpperCase().slice(0, 12)}`,
          headline: `${s.name || "Cyclone"} · ${windKt ? `${windKt} kt` : "Active"}${s.pressure ? ` · ${s.pressure} hPa` : ""}`,
          summary: `NOAA National Hurricane Center active tropical system moving ${speedKt} kt heading ${heading}°.`,
          lat,
          lon,
          windKt,
          pressureHpa: Number(s.pressure) || null,
          track,
          severity: (windKt || 0) >= 64 ? "critical" : "elevated",
          publishedAt: Date.parse(s.lastUpdate) || Date.now(),
          provenance: "NOAA NHC",
          url: s.publicAdvisory?.url || "https://www.nhc.noaa.gov/",
        };
        alerts.push(item);
        cycloneTracks.push({
          id,
          name: item.name,
          shortName: item.shortName,
          windKt,
          severity: item.severity,
          track,
          lat,
          lon,
          provenance: "NOAA NHC",
        });
      }
    }

    // 2. UN/EC GDACS Global Tropical Cyclones (with fetched official tracks!) + Floods + Wildfires + Droughts
    const gdacsTcGeomJobs = [];
    if (gdacsRes.status === "fulfilled" && Array.isArray(gdacsRes.value?.features)) {
      const typeLabel = {
        TC: "Tropical Cyclone",
        FL: "Major Flood",
        WF: "Wildfire Complex",
        DR: "Severe Drought",
      };
      const feats = [...gdacsRes.value.features].sort((a, b) => {
        const score = (f) => {
          const p = f.properties || {};
          const tS = p.eventtype === "TC" ? 44 : p.eventtype === "FL" ? 28 : p.eventtype === "WF" ? 20 : 8;
          const aS = p.alertlevel === "Red" ? 32 : p.alertlevel === "Orange" ? 18 : 6;
          return tS + aS;
        };
        return score(b) - score(a);
      });
      for (const f of feats) {
        const p = f.properties || {};
        const c = polygonCentroid(f.geometry);
        if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lon)) continue;
        const fromTs = Date.parse(p.fromdate) || Date.now();
        if (p.eventtype === "DR" && p.alertlevel === "Green") continue;
        const id = `wx-gdacs:${p.eventtype}:${p.eventid}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const cat = typeLabel[p.eventtype] || "Weather Hazard";
        const kmh = p.eventtype === "TC" && Number.isFinite(Number(p.severitydata?.severity)) ? Number(p.severitydata.severity) : null;
        const windKt = kmh && kmh > 30 ? Math.round(kmh / 1.852) : null;
        const sev =
          p.alertlevel === "Red" || (p.eventtype === "TC" && (windKt || 0) >= 64)
            ? "critical"
            : p.alertlevel === "Orange" || p.eventtype === "TC"
              ? "elevated"
              : "normal";
        const rawName = String(p.name || p.htmldescription || `${cat} (${p.country || "Global"})`)
          .replace(/<[^>]*>/g, "")
          .trim()
          .slice(0, 96);
        const cycMatch = p.eventtype === "TC" ? rawName.match(/cyclone\s+([a-z0-9-]+)/i) : null;
        const shortLoc = String(p.country || classifyGlobalRegion(c.lat, c.lon)).split(",")[0].trim();
        const shortName = cycMatch
          ? `TC ${cycMatch[1].toUpperCase().slice(0, 14)}`
          : p.eventname && p.eventtype === "TC"
            ? `TC ${String(p.eventname).toUpperCase().slice(0, 14)}`
            : `${p.eventtype || "WX"} · ${shortLoc.slice(0, 14)}`;
        const alertObj = {
          id,
          category: cat,
          code: p.eventtype || "WX",
          name: rawName,
          shortName,
          headline:
            p.eventtype === "TC" && windKt
              ? `${rawName} · ${windKt} kt (${Math.round(kmh)} km/h) · ${classifyGlobalRegion(c.lat, c.lon)}`
              : `${p.alertlevel || "Active"} ${cat} — ${rawName}`,
          summary: String(
            p.severitydata?.severitytext ||
              p.description ||
              `${p.alertlevel} alert in ${p.country || classifyGlobalRegion(c.lat, c.lon)}.`,
          ).slice(0, 220),
          lat: Number(c.lat.toFixed(3)),
          lon: Number(c.lon.toFixed(3)),
          windKt,
          country: String(p.country || "").slice(0, 80),
          alertLevel: p.alertlevel || "Green",
          severity: sev,
          publishedAt: Date.parse(p.datemodified || p.todate || p.fromdate) || fromTs,
          provenance: "UN / EC GDACS",
          url: p.url?.report || "https://www.gdacs.org/",
        };
        alerts.push(alertObj);

        if (p.eventtype === "TC" && p.url?.geometry && gdacsTcGeomJobs.length < 5) {
          gdacsTcGeomJobs.push({ alertObj, geomUrl: p.url.geometry });
        }
        if (alerts.length >= 22) break;
      }
    }

    // Hydrate official chained 3D tracks for active GDACS global tropical cyclones
    if (gdacsTcGeomJobs.length) {
      await Promise.allSettled(
        gdacsTcGeomJobs.map(async ({ alertObj, geomUrl }) => {
          try {
            const gj = await (await fetchWithRetry(geomUrl, { timeoutMs: 7000 }, 1)).json();
            const track = chainGeoSegments(gj?.features || []);
            if (track.length >= 2) {
              alertObj.track = track;
              cycloneTracks.push({
                id: alertObj.id,
                name: alertObj.name,
                shortName: alertObj.shortName,
                windKt: alertObj.windKt,
                severity: alertObj.severity,
                track,
                lat: alertObj.lat,
                lon: alertObj.lon,
                provenance: "UN / EC GDACS",
              });
            }
          } catch {
            // Optional geometry enrichment
          }
        }),
      );
    }

    // 3. JMA Japan Meteorological Agency Active West-Pacific Typhoons
    if (jmaRes.status === "fulfilled" && Array.isArray(jmaRes.value)) {
      for (const tc of jmaRes.value.slice(0, 4)) {
        const lat = Number(tc.center?.lat ?? tc.lat);
        const lon = Number(tc.center?.lon ?? tc.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const name = String(tc.name || tc.typhoonNumber || "Typhoon").trim();
        const id = `wx-jma:${tc.typhoonNumber || name}`;
        if (seen.has(id)) continue;
        seen.add(id);
        alerts.push({
          id,
          category: "West Pacific Typhoon",
          code: "TC",
          name: `Typhoon ${name}`,
          shortName: `TY ${name.toUpperCase().slice(0, 12)}`,
          headline: `JMA Active Typhoon ${name} (${classifyGlobalRegion(lat, lon)})`,
          summary: `Japan Meteorological Agency official West Pacific tropical cyclone advisory.`,
          lat,
          lon,
          severity: "critical",
          publishedAt: Date.now(),
          provenance: "JMA Japan",
          url: "https://www.jma.go.jp/bosai/map.html#contents=typhoon",
        });
      }
    }

    // 4. DWD Official German / Central Europe Weather Warnings (deduplicated per state)
    if (dwdRes.status === "fulfilled" && typeof dwdRes.value === "string") {
      try {
        const cleaned = dwdRes.value.replace(/^warnWetter\.loadWarnings\(/, "").replace(/\);\s*$/, "");
        const parsed = JSON.parse(cleaned);
        const byState = new Map();
        for (const list of Object.values(parsed?.warnings || {})) {
          if (!Array.isArray(list)) continue;
          for (const w of list) {
            const st = String(w?.stateShort || "").toUpperCase();
            if (!DWD_STATE_COORDS[st]) continue;
            const lvl = Number(w.level) || 0;
            if (lvl < 2) continue;
            const prev = byState.get(st);
            if (!prev || lvl > prev.level) byState.set(st, w);
          }
        }
        const topStates = [...byState.entries()]
          .sort((a, b) => (b[1].level || 0) - (a[1].level || 0))
          .slice(0, 5);
        for (const [st, w] of topStates) {
          const coord = DWD_STATE_COORDS[st];
          const typeLbl = DWD_TYPE_LABELS[w.type] || w.event || "Weather Warning";
          const id = `wx-dwd:${st}:${w.type || 0}`;
          if (seen.has(id)) continue;
          seen.add(id);
          alerts.push({
            id,
            category: typeLbl,
            code: "DWD",
            name: `${typeLbl} · ${coord.name}, DE`,
            shortName: `DE · ${typeLbl.split("/")[0].trim().slice(0, 12)}`,
            headline: String(w.headline || `${typeLbl} in ${coord.name}`).slice(0, 140),
            summary: String(w.description || w.instruction || `Official DWD Level ${w.level} advisory for ${coord.name}.`)
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 220),
            lat: coord.lat,
            lon: coord.lon,
            alertLevel: w.level >= 4 ? "Extreme" : w.level >= 3 ? "Severe" : "Advisory",
            severity: w.level >= 4 ? "critical" : w.level >= 3 ? "elevated" : "normal",
            publishedAt: Number(w.start) || Date.now(),
            provenance: "DWD Europe",
            url: "https://www.dwd.de/EN/weather/warnings/warnings_node.html",
          });
        }
      } catch {
        // Ignore malformed DWD payload
      }
    }

    // 5. NOAA NWS Active Extreme/Severe US Alerts (deduped geographically)
    if (nwsRes.status === "fulfilled" && Array.isArray(nwsRes.value?.features)) {
      const seenNws = new Set();
      for (const f of nwsRes.value.features) {
        const p = f.properties || {};
        const c = polygonCentroid(f.geometry);
        if (!c) continue;
        const bucket = `${p.event || "Alert"}:${Math.round(c.lat / 2)}:${Math.round(c.lon / 2)}`;
        if (seenNws.has(bucket)) continue;
        seenNws.add(bucket);
        const id = `wx-nws:${String(p.id || bucket).slice(-32)}`;
        alerts.push({
          id,
          category: p.event || "Severe Weather",
          code: "NWS",
          name: `${p.event || "Severe Warning"} · ${String(p.areaDesc || "US").split(";")[0].slice(0, 42)}`,
          shortName: String(p.event || "NWS").replace(/\s+Warning$/i, "").slice(0, 16),
          headline: String(p.headline || p.event || "NOAA NWS Severe Alert").slice(0, 150),
          summary: String(p.description || p.instruction || "").replace(/\s+/g, " ").trim().slice(0, 220),
          lat: Number(c.lat.toFixed(3)),
          lon: Number(c.lon.toFixed(3)),
          severity: p.severity === "Extreme" ? "critical" : "elevated",
          publishedAt: Date.parse(p.sent || p.effective) || Date.now(),
          provenance: "NOAA NWS",
          url: p["@id"] || "https://www.weather.gov/",
        });
        if (alerts.length >= 40) break;
      }
    }

    lastAlertsAt = Date.now();
    return { alerts, cycloneTracks };
  }

  function persistSummarySnapshot() {
    eventStore?.saveFeedSnapshot?.(
      "weather",
      state,
      state.status === "live" ? "live" : "stale",
      Date.now(),
    );
  }

  async function refreshAll({ force = false } = {}) {
    if (!enabled || stopped) return state;
    if (inFlight) return inFlight;

    const now = Date.now();
    if (!force && consecutiveFailures >= 2 && now < nextAllowedAttemptAt) {
      return state;
    }

    const hasClouds3L = Boolean(state.frames?.[0]?.urls?.clouds);
    const gfsFresh =
      !force &&
      state.status === "live" &&
      hasClouds3L &&
      now - lastGfsAt < 90 * 60_000 &&
      state.frames.length >= FORECAST_OFFSETS_H.length;

    if (gfsFresh) {
      if (!state.hasSatelliteIr || now - lastSatAt > 45 * 60_000) refreshSatelliteIr().catch(() => {});
      if (now - lastAlertsAt > 15 * 60_000) {
        fetchSevereWeatherAlerts()
          .then(({ alerts, cycloneTracks }) => {
            if (alerts.length || cycloneTracks.length) {
              state.alerts = alerts;
              state.cycloneTracks = cycloneTracks;
              state.stats.activeAlerts = alerts.length;
              state.stats.activeCyclones = cycloneTracks.length;
              persistSummarySnapshot();
            }
          })
          .catch(() => {});
      }
      return state;
    }

    const runToken = ++activeRunToken;

    inFlight = (async () => {
      try {
        const satPromise = refreshSatelliteIr();
        const alertsPromise = fetchSevereWeatherAlerts().catch(() => ({
          alerts: state.alerts || [],
          cycloneTracks: state.cycloneTracks || [],
        }));

        let primaryFrame = null;
        let cycle = null;
        let providerLabel = "NOAA GFS 0.25°";
        let mirrorLabel = "AWS Open Data";

        try {
          cycle = await discoverLatestGfsCycle();
          providerLabel = cycle.providerLabel || "NOAA GFS 0.25°";
          mirrorLabel = cycle.mirrorLabel || "AWS Open Data";
          primaryFrame = await fetchAndBakeGfsFrame({
            cycle,
            frameIdx: 0,
            offsetH: 0,
            prefetchedIdx: cycle.firstIdxText,
          });
        } catch {
          const ecmwf = await tryEcmwfFallbackFrame().catch(() => null);
          if (ecmwf) {
            primaryFrame = ecmwf;
            cycle = {
              cycleId: ecmwf.cycleId,
              cycleUtcIso: ecmwf.cycleUtcIso,
              gridW: WEATHER_GRID_W,
              gridH: WEATHER_GRID_H,
              resolutionDeg: 0.5,
              isFallback: true,
            };
            providerLabel = ecmwf.provider;
            mirrorLabel = ecmwf.mirrorLabel;
          } else {
            throw new Error("All upstream atmospheric grid providers unavailable");
          }
        }

        if (stopped || runToken !== activeRunToken) return state;

        const [satOk, alertPack] = await Promise.all([satPromise, alertsPromise]);
        const alerts = alertPack?.alerts || [];
        const cycloneTracks = alertPack?.cycloneTracks || [];
        const pW = primaryFrame.gridW || cycle.gridW || WEATHER_GRID_W;
        const pH = primaryFrame.gridH || cycle.gridH || WEATHER_GRID_H;
        const pressureCenters = detectPressureCenters(primaryFrame.prmslHpa, primaryFrame.windSpeedKt, pW, pH);
        const extremes = computeGlobalExtremes(primaryFrame.decoded, pW, pH);
        const framesMeta = [primaryFrame.meta];
        const rawFrames = [primaryFrame.raw];
        const analytics = buildWeatherSupplyAnalytics(rawFrames);

        memoryFramesRaw = rawFrames;
        lastGfsAt = Date.now();
        consecutiveFailures = 0;
        nextAllowedAttemptAt = 0;

        state = {
          status: "live",
          provider: providerLabel,
          mirrorUsed: mirrorLabel,
          gridResolutionDeg: cycle.resolutionDeg || (pW >= WEATHER_GRID_HD_W ? 0.25 : 0.5),
          gridWidth: pW,
          gridHeight: pH,
          satelliteProvider: satOk || state.hasSatelliteIr ? "NASA GIBS + EUMETSAT 2K IR" : "NOAA GFS 0.25° 3-Layer Clouds",
          satelliteResolution: state.satelliteResolution || "2048×1024",
          cycleId: cycle.cycleId,
          cycleUtcIso: cycle.cycleUtcIso,
          satelliteTimeIso: state.satelliteTimeIso || primaryFrame.meta.validUtcIso,
          hasSatelliteIr: Boolean(satOk || loadPersistedBlob(SAT_IR_BLOB_KEY)),
          satelliteUrl: `/api/globe/weather/tex/${encodeURIComponent(cycle.cycleId)}/0/sat-ir?t=${encodeURIComponent(state.satelliteTimeIso || primaryFrame.meta.validUtcIso)}&v=2k-pub`,
          updatedAt: lastGfsAt,
          framesTotal: cycle.isFallback ? 1 : FORECAST_OFFSETS_H.length,
          framesReady: 1,
          frames: framesMeta,
          pressureCenters,
          extremes,
          alerts,
          cycloneTracks,
          assetImpacts: analytics.assetImpacts,
          regionalIndices: analytics.regionalIndices,
          stats: {
            elevatedHubs: analytics.assetImpacts.filter(
              (x) => x.riskLevel === "elevated" || x.riskLevel === "critical",
            ).length,
            criticalHubs: analytics.assetImpacts.filter((x) => x.riskLevel === "critical").length,
            activeAlerts: alerts.length,
            activeCyclones: cycloneTracks.length,
            lowCenters: pressureCenters.filter((c) => c.kind === "L").length,
            highCenters: pressureCenters.filter((c) => c.kind === "H").length,
          },
        };
        persistSummarySnapshot();
        pruneOldBlobs(`${cycle.cycleId}:`);

        // Bake forecast frames (+6h, +12h, +24h, +48h, +72h) sequentially with abort guard
        if (!cycle.isFallback) {
          (async () => {
            for (let idx = 1; idx < FORECAST_OFFSETS_H.length; idx++) {
              if (stopped || runToken !== activeRunToken) break;
              const offsetH = FORECAST_OFFSETS_H[idx];
              try {
                const baked = await fetchAndBakeGfsFrame({ cycle, frameIdx: idx, offsetH });
                if (stopped || runToken !== activeRunToken || state.cycleId !== cycle.cycleId) break;
                framesMeta.push(baked.meta);
                rawFrames.push(baked.raw);
                const nextAnalytics = buildWeatherSupplyAnalytics(rawFrames);
                state = {
                  ...state,
                  framesReady: framesMeta.length,
                  frames: [...framesMeta],
                  assetImpacts: nextAnalytics.assetImpacts,
                  regionalIndices: nextAnalytics.regionalIndices,
                  stats: {
                    ...state.stats,
                    elevatedHubs: nextAnalytics.assetImpacts.filter(
                      (x) => x.riskLevel === "elevated" || x.riskLevel === "critical",
                    ).length,
                    criticalHubs: nextAnalytics.assetImpacts.filter((x) => x.riskLevel === "critical").length,
                  },
                };
                persistSummarySnapshot();
              } catch {
                // Skip individual forecast step if transiently unavailable
              }
            }
          })().catch(() => {});
        }

        return state;
      } catch {
        consecutiveFailures += 1;
        const backoffMs = Math.min(20 * 60_000, 20_000 * Math.pow(2, consecutiveFailures - 1));
        nextAllowedAttemptAt = Date.now() + backoffMs;
        if (state.status !== "live") {
          state = { ...state, status: enabled ? "offline" : "disabled" };
        }
        return state;
      } finally {
        inFlight = null;
      }
    })();

    return inFlight;
  }

  async function summary({ force = false } = {}) {
    if (!enabled) return state;
    if (state.status === "initializing" || force) {
      await Promise.race([
        refreshAll({ force }),
        new Promise((r) => setTimeout(r, force ? 14_000 : 7_500)),
      ]);
    } else if (Date.now() - lastGfsAt > 90 * 60_000) {
      refreshAll().catch(() => {});
    }
    const now = Date.now();
    return {
      ...state,
      modelAgeMin: state.cycleUtcIso ? Math.max(0, Math.round((now - Date.parse(state.cycleUtcIso)) / 60_000)) : null,
      satelliteAgeMin: state.satelliteTimeIso
        ? Math.max(0, Math.round((now - Date.parse(state.satelliteTimeIso)) / 60_000))
        : null,
    };
  }

  async function getTexture(cycleId, rawFrame, rawKind) {
    const kind = String(rawKind || "").toLowerCase();
    if (!["wind", "atmos", "hazard", "clouds", "sat-ir"].includes(kind)) {
      throw Object.assign(new Error("Invalid weather texture layer"), { statusCode: 400 });
    }
    if (kind === "sat-ir") {
      const sat = loadPersistedBlob(SAT_IR_BLOB_KEY);
      if (sat) return sat;
      if (enabled && !stopped) {
        await refreshSatelliteIr();
        const retry = loadPersistedBlob(SAT_IR_BLOB_KEY);
        if (retry) return retry;
      }
      throw Object.assign(new Error("Satellite IR layer unavailable"), { statusCode: 404 });
    }
    const frameIdx = Number(rawFrame);
    if (!Number.isInteger(frameIdx) || frameIdx < 0 || frameIdx >= FORECAST_OFFSETS_H.length) {
      throw Object.assign(new Error("Invalid weather frame index"), { statusCode: 400 });
    }
    const safeCycle = String(cycleId || "").replace(/[^a-z0-9._-]/gi, "");
    const hit = loadPersistedBlob(`${safeCycle}:${frameIdx}:${kind}`);
    if (hit) return hit;
    throw Object.assign(new Error("Weather texture frame not found"), { statusCode: 404 });
  }

  function samplePoint(rawLat, rawLon) {
    const lat = Number(rawLat);
    const lon = Number(rawLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw Object.assign(new Error("Invalid coordinates"), { statusCode: 400 });
    }
    if (!memoryFramesRaw.length) {
      return {
        live: false,
        lat: Number(lat.toFixed(3)),
        lon: Number(lon.toFixed(3)),
        region: classifyGlobalRegion(lat, lon),
        current: null,
        meteogram: [],
        nearbyAssets: [],
        nearbyAlerts: [],
      };
    }

    const meteogram = [];
    for (const fr of memoryFramesRaw) {
      const s = samplePackedWeatherGrid({
        windRgba: fr.windRgba,
        atmosRgba: fr.atmosRgba,
        hazardRgba: fr.hazardRgba,
        width: fr.width || WEATHER_GRID_W,
        height: fr.height || WEATHER_GRID_H,
        lat,
        lon,
      });
      if (!s) continue;
      meteogram.push({
        idx: fr.idx,
        offsetH: fr.offsetH,
        label: fr.label,
        validUtcIso: fr.validUtcIso,
        ...s,
      });
    }

    const current = meteogram[0] || null;
    const nearbyAssets = (state.assetImpacts || [])
      .map((a) => ({ ...a, distanceKm: Math.round(haversineKm({ lat, lon }, a)) }))
      .filter((a) => a.distanceKm <= 850)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 6);

    const nearbyAlerts = (state.alerts || [])
      .map((a) => ({ ...a, distanceKm: Math.round(haversineKm({ lat, lon }, a)) }))
      .filter((a) => a.distanceKm <= 1100)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 4);

    return {
      live: Boolean(current),
      cycleId: state.cycleId,
      provider: `${state.provider} (${state.mirrorUsed})`,
      lat: Number(lat.toFixed(3)),
      lon: Number(lon.toFixed(3)),
      region: classifyGlobalRegion(lat, lon),
      current,
      meteogram,
      nearbyAssets,
      nearbyAlerts,
    };
  }

  function start() {
    if (!enabled) return;
    stopped = false;
    hydrateFromStore()
      .then(() => {
        if (stopped) return;
        const hasClouds3L = Boolean(state.frames?.[0]?.urls?.clouds);
        if (
          state.status !== "live" ||
          !hasClouds3L ||
          Date.now() - lastGfsAt > 90 * 60_000 ||
          (state.frames?.length || 0) < FORECAST_OFFSETS_H.length
        ) {
          refreshAll({ force: !hasClouds3L }).catch(() => {});
        } else if (!state.hasSatelliteIr || Date.now() - lastSatAt > 45 * 60_000) {
          refreshSatelliteIr().catch(() => {});
        }
      })
      .catch(() => {});

    if (!refreshTimer) {
      refreshTimer = setInterval(() => {
        refreshAll().catch(() => {});
      }, 30 * 60_000);
      refreshTimer.unref?.();
    }
    if (!satTimer) {
      satTimer = setInterval(() => {
        refreshSatelliteIr().catch(() => {});
      }, 45 * 60_000);
      satTimer.unref?.();
    }
  }

  function stop() {
    stopped = true;
    activeRunToken += 1;
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
    if (satTimer) {
      clearInterval(satTimer);
      satTimer = null;
    }
  }

  return {
    summary,
    getTexture,
    samplePoint,
    refreshAll,
    peek: () => state,
    start,
    stop,
  };
}
