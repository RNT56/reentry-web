// Global Public Live & Near-Real-Time Satellite Streams Service
// Tier 1A: 5-Satellite 2K (2048x1024) Live GeoColor Motion Ring (12-frame 2h rolling buffer)
//          GOES-19 East + GOES-18 West (NASA GIBS) + Meteosat-12 MTG-I1 + Meteosat-9 IODC (EUMETSAT)
//          + Himawari-9 True Color (JMA/NICT via pure-JS CGMS LUT, GIBS fallback)
// Tier 1B: 5-min MTG-I1 Space Lightning (mtg_fd:li_afa) + 1-min GOES-19/18 Mesoscale Sectors (NOAA STAR)
// Tier 2:  CelesTrak GP Ephemeris (6h cached) + Official NASA ISS Live Stream Metadata (Public Domain)
// Tier 3:  Streaming NASA FIRMS 24h VIIRS 375m Thermal Anomalies correlated to Global Hubs & Conflicts
// Tier 4:  On-Demand Element 84 Earth Search STAC (10m Sentinel-2 Optical + Sentinel-1 All-Weather SAR)

import crypto from "node:crypto";
import sharp from "sharp";
import { createRequestCache } from "../market/cache.js";
import { buildGeosToEquirectLut } from "./geos-lut.js";
import { classifyGlobalRegion, decodeBand13Ir } from "./weather-service.js";
import { subsolarLatLon } from "../../src/domain/globe-weather.js";
import { haversineKm } from "../../src/domain/globe-geography.js";
import {
  CURATED_BY_NORAD,
  CURATED_SATELLITES,
  NASA_ISS_STREAM,
  SAT_ATTRIBUTIONS,
  compileSatrec,
  predictNextPasses,
} from "../../src/domain/globe-satellites.js";
import {
  ENERGY_LNG_TERMINALS,
  FAB_MINERAL_HUBS,
  GLOBAL_REFINERIES,
  MARITIME_CHOKEPOINT_PROFILES,
} from "../../src/domain/globe-catalog.js";
import { CONFLICT_THEATERS } from "../../src/domain/globe-conflicts-catalog.js";

const UA = "(Reentry-Global-Intelligence/4.0, ops@reentry.app)";
const DEG2RAD = Math.PI / 180;
const RING_W = 2048;
const RING_H = 1024;
const MAX_RING_FRAMES = 12; // 2 hours @ 10-min cadence (~4.5 MB SQLite total)
const GEOCOLOR_KEY_PREFIX = "geocolor:";
const LIGHTNING_BLOB_KEY = "lightning:latest";

const STAC_ALLOWED_HOSTS = new Set([
  "sentinel-cogs.s3.us-west-2.amazonaws.com",
  "earth-search.aws.element84.com",
  "roda.sentinel-hub.com",
  "e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com",
]);

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatSlotId(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}Z`;
}

function formatIsoSlot(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:00Z`;
}

function diskWeight(latRad, lonDeg, satLonDeg) {
  let dLon = Math.abs(lonDeg - satLonDeg);
  if (dLon > 180) dLon = 360 - dLon;
  const cosAng = Math.cos(latRad) * Math.cos(dLon * DEG2RAD);
  const t = Math.max(0, Math.min(1, (cosAng - 0.24) / 0.34));
  return t * t * (3 - 2 * t);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Pure CSV line parser & spatial clusterer for NASA FIRMS VIIRS 375m 24h CSV.
 * Processes line-by-line without allocating an array of 100k+ raw rows.
 */
export function createFirmsAccumulator(correlateTargets = []) {
  const cells = new Map();
  let totalDetections = 0;
  let highConfCount = 0;

  // CSV columns: latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,confidence,version,bright_ti5,frp,daynight
  let headerIdx = null;

  function ingestLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (!headerIdx) {
      const cols = trimmed.split(",").map((c) => c.trim().toLowerCase());
      headerIdx = {
        lat: cols.indexOf("latitude"),
        lon: cols.indexOf("longitude"),
        date: cols.indexOf("acq_date"),
        time: cols.indexOf("acq_time"),
        conf: cols.indexOf("confidence"),
        frp: cols.indexOf("frp"),
        dn: cols.indexOf("daynight"),
      };
      return;
    }
    if (headerIdx.lat < 0 || headerIdx.lon < 0) return;
    const parts = trimmed.split(",");
    if (parts.length < 10) return;
    const lat = Number(parts[headerIdx.lat]);
    const lon = Number(parts[headerIdx.lon]);
    const frp = Number(parts[headerIdx.frp]) || 0;
    const confRaw = String(parts[headerIdx.conf] || "").trim().toLowerCase();
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return;
    }
    totalDetections += 1;
    // Skip low-confidence tiny noise to keep globe sharp & relevant
    const isHigh = confRaw === "high" || confRaw === "h" || Number(confRaw) >= 80;
    const isLow = confRaw === "low" || confRaw === "l" || (Number.isFinite(Number(confRaw)) && Number(confRaw) < 40);
    if (isLow && frp < 18) return;
    if (isHigh) highConfCount += 1;

    // Bin into 0.20° cells (~22 km at equator)
    const cx = Math.round((lon + 180) * 5);
    const cy = Math.round((lat + 90) * 5);
    const key = (cy << 12) | cx;
    const acqDate = headerIdx.date >= 0 ? parts[headerIdx.date] : "";
    const acqTime = headerIdx.time >= 0 ? String(parts[headerIdx.time] || "").padStart(4, "0") : "";
    const dn = headerIdx.dn >= 0 ? parts[headerIdx.dn] : "";

    let cell = cells.get(key);
    if (!cell) {
      cell = {
        latSum: lat,
        lonSum: lon,
        count: 1,
        maxFrp: frp,
        sumFrp: frp,
        highCount: isHigh ? 1 : 0,
        latestStamp: `${acqDate} ${acqTime}`,
        dayNight: dn,
      };
      cells.set(key, cell);
    } else {
      cell.latSum += lat;
      cell.lonSum += lon;
      cell.count += 1;
      cell.sumFrp += frp;
      if (frp > cell.maxFrp) cell.maxFrp = frp;
      if (isHigh) cell.highCount += 1;
      const stamp = `${acqDate} ${acqTime}`;
      if (stamp > cell.latestStamp) {
        cell.latestStamp = stamp;
        cell.dayNight = dn;
      }
    }
  }

  function finalize() {
    const clusters = [];
    const hubAlerts = [];

    for (const [key, c] of cells) {
      const lat = Number((c.latSum / c.count).toFixed(3));
      const lon = Number((c.lonSum / c.count).toFixed(3));
      const score = c.maxFrp + c.count * 2.4 + c.highCount * 4;

      let nearHub = null;
      let kind = "wildfire";
      for (const t of correlateTargets) {
        if (Math.abs(t.lat - lat) > t.degBound || Math.abs(t.lon - lon) > t.degBound * 1.4) continue;
        const km = haversineKm({ lat, lon }, t);
        if (km <= t.radiusKm) {
          nearHub = {
            id: t.id,
            name: t.name,
            category: t.category,
            km: Math.round(km),
            symbols: t.symbols || [],
          };
          kind = t.kind;
          break;
        }
      }

      if (!nearHub && score < 14 && c.count < 2) continue;

      const severity =
        (kind === "conflict-thermal" && (c.count >= 3 || c.maxFrp >= 25)) ||
        c.maxFrp >= 120 ||
        c.count >= 18
          ? "critical"
          : nearHub || c.maxFrp >= 45 || c.count >= 6
            ? "elevated"
            : "normal";

      const item = {
        id: `firms:${key}`,
        lat,
        lon,
        count: c.count,
        maxFrp: Number(c.maxFrp.toFixed(1)),
        totalFrp: Number(c.sumFrp.toFixed(1)),
        highConfCount: c.highCount,
        kind,
        severity,
        dayNight: c.dayNight || "D",
        latestUtc: c.latestStamp.trim(),
        region: classifyGlobalRegion(lat, lon),
        nearHub,
        score,
      };
      clusters.push(item);
      if (nearHub) hubAlerts.push(item);
    }

    clusters.sort((a, b) => {
      const aBoost = a.nearHub ? 200 : 0;
      const bBoost = b.nearHub ? 200 : 0;
      return b.score + bBoost - (a.score + aBoost);
    });
    hubAlerts.sort((a, b) => b.score - a.score);

    const trimmed = clusters.slice(0, 620).map((item) => {
      const copy = { ...item };
      delete copy.score;
      return copy;
    });
    const trimmedHubs = hubAlerts.slice(0, 28).map((item) => {
      const copy = { ...item };
      delete copy.score;
      return copy;
    });

    return {
      totalDetections,
      highConfCount,
      clusterCount: cells.size,
      thermalPoints: trimmed,
      thermalHubAlerts: trimmedHubs,
    };
  }

  return { ingestLine, finalize };
}

/**
 * Pure 5-satellite GeoColor + Night-IR compositor operating on raw RGBA buffers.
 * Exported for deterministic unit testing without live network calls.
 */
export function compositeGlobalGeoColorRgba({
  width = RING_W,
  height = RING_H,
  slotMs = Date.now(),
  goesEast = null,
  goesWest = null,
  mtgFes = null,
  iodcNat = null,
  iodcIr = null,
  himawariDisk = null,
  himawariLut = null,
  himawariIr = null,
}) {
  const rgbOut = Buffer.alloc(width * height * 3);
  const sub = subsolarLatLon(slotMs);
  const subLatRad = sub.lat * DEG2RAD;
  const subLonRad = sub.lon * DEG2RAD;

  // Build quick reverse lookup from outX -> himawari colIndex for O(1) inner loop
  let himaColLookup = null;
  if (himawariDisk && himawariLut && himawariLut.outW === width && himawariLut.outH === height) {
    himaColLookup = new Int32Array(width);
    himaColLookup.fill(-1);
    for (let ci = 0; ci < himawariLut.colCount; ci++) {
      himaColLookup[himawariLut.colToOutX[ci]] = ci;
    }
  }

  for (let y = 0; y < height; y++) {
    const latDeg = 90 - (y / (height - 1)) * 180;
    const latRad = latDeg * DEG2RAD;
    const sinLat = Math.sin(latRad);
    const cosLat = Math.cos(latRad);
    const himaRowBase = himawariLut ? y * himawariLut.colCount : 0;

    for (let x = 0; x < width; x++) {
      const lonDeg = (x / width) * 360 - 180;
      const o4 = (y * width + x) * 4;
      const o3 = (y * width + x) * 3;

      const sunDot =
        sinLat * Math.sin(subLatRad) +
        cosLat * Math.cos(subLatRad) * Math.cos(lonDeg * DEG2RAD - subLonRad);
      const dayBlend = smoothstep(-0.08, 0.16, sunDot);

      let accR = 0;
      let accG = 0;
      let accB = 0;
      let wSum = 0;

      // 1. GOES-East (GOES-19, -75.2°): Native Day+Night GeoColor
      if (goesEast && goesEast[o4 + 3] > 180) {
        const w = diskWeight(latRad, lonDeg, -75.2);
        if (w > 0.01) {
          accR += goesEast[o4] * w;
          accG += goesEast[o4 + 1] * w;
          accB += goesEast[o4 + 2] * w;
          wSum += w;
        }
      }

      // 2. GOES-West (GOES-18, -137.2°): Native Day+Night GeoColor
      if (goesWest && goesWest[o4 + 3] > 180) {
        const w = diskWeight(latRad, lonDeg, -137.2);
        if (w > 0.01) {
          accR += goesWest[o4] * w;
          accG += goesWest[o4 + 1] * w;
          accB += goesWest[o4 + 2] * w;
          wSum += w;
        }
      }

      // 3. Meteosat-12 MTG-I1 (0.0°): Native Day+Night True-Colour GeoColour (dominant across -65°..+68°)
      if (mtgFes && mtgFes[o4 + 3] > 180) {
        const w = diskWeight(latRad, lonDeg, 0.0) * 1.6;
        if (w > 0.01) {
          accR += mtgFes[o4] * w;
          accG += mtgFes[o4 + 1] * w;
          accB += mtgFes[o4 + 2] * w;
          wSum += w;
        }
      }

      // 4. Meteosat-9 IODC (+45.5°): Natural RGB + IR seam bridge strictly across Indian Ocean / India (+46°..+98°)
      if ((iodcNat || iodcIr) && lonDeg > 38 && lonDeg < 106) {
        const bridgeMask =
          smoothstep(38, 58, lonDeg) * (1.0 - smoothstep(78, 102, lonDeg));
        const w = diskWeight(latRad, lonDeg, 45.5) * bridgeMask * 0.85;
        if (w > 0.01) {
          const hasDay = iodcNat && iodcNat[o4 + 3] > 180;
          const hasIr = iodcIr && iodcIr[o4 + 3] > 180;
          if (hasDay || hasIr) {
            const irLum = hasIr ? iodcIr[o4] : 0;
            const irCloud = smoothstep(68, 228, irLum);
            const nightR = 7 + irCloud * 165;
            const nightG = 12 + irCloud * 184;
            const nightB = 22 + irCloud * 206;
            const dayR = hasDay ? iodcNat[o4] : nightR;
            const dayG = hasDay ? iodcNat[o4 + 1] : nightG;
            const dayB = hasDay ? iodcNat[o4 + 2] : nightB;
            const mixW = hasDay && dayR + dayG + dayB > 18 ? dayBlend : 0;
            accR += (nightR * (1 - mixW) + dayR * mixW) * w;
            accG += (nightG * (1 - mixW) + dayG * mixW) * w;
            accB += (nightB * (1 - mixW) + dayB * mixW) * w;
            wSum += w;
          }
        }
      }

      // 5. Himawari-9 (+140.7°): Day NICT True Color via CGMS LUT + Night GIBS Band-13 IR clouds
      if (himawariDisk && himaColLookup) {
        const ci = himaColLookup[x];
        if (ci >= 0) {
          const srcIdx = himawariLut.srcIndices[himaRowBase + ci];
          if (srcIdx >= 0) {
            const w = diskWeight(latRad, lonDeg, 140.7);
            if (w > 0.01) {
              const so = srcIdx * 4;
              const dr = himawariDisk[so];
              const dg = himawariDisk[so + 1];
              const db = himawariDisk[so + 2];
              const hasIr = himawariIr && himawariIr[o4 + 3] > 180;
              const irVal = hasIr
                ? decodeBand13Ir(himawariIr[o4], himawariIr[o4 + 1], himawariIr[o4 + 2])
                : 0;
              const irCloud = smoothstep(58, 225, irVal);
              const nightR = 6 + irCloud * 168;
              const nightG = 11 + irCloud * 186;
              const nightB = 21 + irCloud * 208;
              // Guard against black pre-dawn NICT pixels by gating day visibility on sunDot
              const mixW = dr + dg + db > 14 ? dayBlend : 0;
              accR += (nightR * (1 - mixW) + dr * mixW) * w;
              accG += (nightG * (1 - mixW) + dg * mixW) * w;
              accB += (nightB * (1 - mixW) + db * mixW) * w;
              wSum += w;
            }
          }
        }
      } else if (himawariIr && himawariIr[o4 + 3] > 180) {
        // Fallback when NICT is temporarily unavailable: GIBS Band-13 IR clouds over deep slate
        const w = diskWeight(latRad, lonDeg, 140.7);
        if (w > 0.01) {
          const irVal = decodeBand13Ir(himawariIr[o4], himawariIr[o4 + 1], himawariIr[o4 + 2]);
          const irCloud = smoothstep(58, 225, irVal);
          accR += (8 + irCloud * 172) * w;
          accG += (14 + irCloud * 188) * w;
          accB += (25 + irCloud * 208) * w;
          wSum += w;
        }
      }

      if (wSum > 0.01) {
        rgbOut[o3] = Math.max(0, Math.min(255, Math.round(accR / wSum)));
        rgbOut[o3 + 1] = Math.max(0, Math.min(255, Math.round(accG / wSum)));
        rgbOut[o3 + 2] = Math.max(0, Math.min(255, Math.round(accB / wSum)));
      } else {
        // Polar latitudes (>68°): clean deep-polar atmospheric fallback so zero harsh black band
        rgbOut[o3] = 9;
        rgbOut[o3 + 1] = 15;
        rgbOut[o3 + 2] = 26;
      }
    }
  }

  return rgbOut;
}

export function createSatelliteService({
  db = null,
  eventStore = null,
  fetcher = fetch,
  enabled = true,
} = {}) {
  // Precompute correlation targets once (fast spatial filtering for FIRMS 375m)
  const correlateTargets = [
    ...CONFLICT_THEATERS.map((c) => ({
      id: `conflict:${c.id}`,
      name: c.shortName || c.name,
      category: "Conflict Theater",
      kind: "conflict-thermal",
      lat: c.lat,
      lon: c.lon,
      radiusKm: Math.max(120, Math.min(340, c.radiusKm || 180)),
      degBound: 3.4,
      symbols: c.symbols || [],
    })),
    ...GLOBAL_REFINERIES.filter((r) => r.flagship).slice(0, 90).map((r) => ({
      id: r.id,
      name: r.shortName || r.name,
      category: "Oil / Gas Refinery",
      kind: "industrial-flare",
      lat: r.lat,
      lon: r.lon,
      radiusKm: 42,
      degBound: 0.6,
      symbols: r.symbols || [],
    })),
    ...ENERGY_LNG_TERMINALS.slice(0, 50).map((e) => ({
      id: e.id,
      name: e.shortName || e.name,
      category: "Energy / LNG Hub",
      kind: "industrial-flare",
      lat: e.lat,
      lon: e.lon,
      radiusKm: 42,
      degBound: 0.6,
      symbols: e.symbols || [],
    })),
    ...FAB_MINERAL_HUBS.slice(0, 45).map((f) => ({
      id: f.id,
      name: f.shortName || f.name,
      category: f.category === "fab" ? "Semiconductor Fab" : "Critical Mine",
      kind: "mine-thermal",
      lat: f.lat,
      lon: f.lon,
      radiusKm: 55,
      degBound: 0.7,
      symbols: f.symbols || [],
    })),
    ...MARITIME_CHOKEPOINT_PROFILES.slice(0, 16).map((cp) => ({
      id: cp.canonicalNodeId || cp.id,
      name: cp.shortName || cp.name,
      category: "Maritime Chokepoint",
      kind: "industrial-flare",
      lat: cp.lat,
      lon: cp.lon,
      radiusKm: 55,
      degBound: 0.7,
      symbols: cp.symbols || [],
    })),
  ];

  // Lazy-built CGMS LUT for Himawari-9 2d (1100x1100) -> 2048x1024 (~2.5 MB)
  let himawariLut = null;
  function getHimawariLut() {
    if (!himawariLut) {
      himawariLut = buildGeosToEquirectLut({
        outW: RING_W,
        outH: RING_H,
        srcW: 1100,
        srcH: 1100,
        subLonDeg: 140.7,
      });
    }
    return himawariLut;
  }

  let state = {
    status: enabled ? "initializing" : "disabled",
    updatedAt: 0,
    resolution: `${RING_W}×${RING_H}`,
    cadenceMin: 10,
    frames: [], // [{ slotId, validUtcIso, url, sources }] oldest -> newest
    activeSatellites: [],
    hasLightning: false,
    lightningTimeIso: null,
    lightningUrl: null,
    firms: {
      status: enabled ? "initializing" : "disabled",
      updatedAt: 0,
      totalDetections: 0,
      highConfCount: 0,
      clusterCount: 0,
      thermalPoints: [],
      thermalHubAlerts: [],
    },
    orbitsCount: 0,
    orbitsUpdatedAt: 0,
    issStream: {
      channelId: NASA_ISS_STREAM.channelId,
      videoId: process.env.ISS_YOUTUBE_VIDEO_ID || "1NnJYU17ulc",
      altVideoId: "zY-ep8L9KGQ",
      streams: [
        {
          id: "hd-earth",
          label: "HD Earth Views",
          videoId: process.env.ISS_YOUTUBE_VIDEO_ID || "1NnJYU17ulc",
          embedUrl: `${NASA_ISS_STREAM.embedBase}/${encodeURIComponent(process.env.ISS_YOUTUBE_VIDEO_ID || "1NnJYU17ulc")}?autoplay=1&mute=1&playsinline=1&rel=0`,
        },
        {
          id: "iss-live",
          label: "ISS Ops + Earth",
          videoId: "zY-ep8L9KGQ",
          embedUrl: `${NASA_ISS_STREAM.embedBase}/zY-ep8L9KGQ?autoplay=1&mute=1&playsinline=1&rel=0`,
        },
      ],
      embedUrl: `${NASA_ISS_STREAM.embedBase}/${encodeURIComponent(process.env.ISS_YOUTUBE_VIDEO_ID || "1NnJYU17ulc")}?autoplay=1&mute=1&playsinline=1&rel=0`,
      watchUrl: NASA_ISS_STREAM.channelLiveUrl,
      nasaPlusUrl: NASA_ISS_STREAM.nasaPlusUrl,
      provider: NASA_ISS_STREAM.provider,
    },
    mesoSectors: [
      { id: "goes19:m1", sat: "goes19", sector: "m1", label: "GOES-19 Meso 1 (East · 1m)", url: "/api/globe/sat/meso/goes19/m1" },
      { id: "goes19:m2", sat: "goes19", sector: "m2", label: "GOES-19 Meso 2 (East · 1m)", url: "/api/globe/sat/meso/goes19/m2" },
      { id: "goes18:m1", sat: "goes18", sector: "m1", label: "GOES-18 Meso 1 (West · 1m)", url: "/api/globe/sat/meso/goes18/m1" },
      { id: "goes18:m2", sat: "goes18", sector: "m2", label: "GOES-18 Meso 2 (West · 1m)", url: "/api/globe/sat/meso/goes18/m2" },
    ],
    attributions: SAT_ATTRIBUTIONS,
  };

  let orbitsCache = []; // [{ meta, omm }]
  let compiledCache = []; // [{ meta, satrec }]
  const blobMemCache = new Map(); // Bounded LRU (max 14 entries ~5.5 MB)
  const mesoCache = createRequestCache({ ttl: 45_000, limit: 8 });
  const passesCache = createRequestCache({ ttl: 6 * 3600_000, limit: 160 });
  const stacPreviewUrls = new Map(); // token -> { url, expiresAt }
  const stacPreviewBlobCache = createRequestCache({ ttl: 24 * 3600_000, limit: 48 });

  let ringInFlight = null;
  let backfillRunning = false;
  let orbitsInFlight = null;
  let firmsInFlight = null;
  let lightningInFlight = null;
  let lastRingAt = 0;
  let lastOrbitsAt = 0;
  let lastFirmsAt = 0;
  let lastLightningAt = 0;
  let lastIssResolveAt = 0;
  let issResolveInFlight = null;
  let ringTimer = null;
  let orbitsTimer = null;
  let firmsTimer = null;
  let lightningTimer = null;
  let stopped = false;

  function loadBlob(key) {
    if (blobMemCache.has(key)) return blobMemCache.get(key);
    if (!db) return null;
    try {
      const row = db
        .prepare("SELECT mime, bytes, updated_at FROM globe_sat_blobs WHERE key = ?")
        .get(key);
      if (!row?.bytes) return null;
      const val = { mime: row.mime, buf: Buffer.from(row.bytes), updatedAt: row.updated_at };
      blobMemCache.set(key, val);
      if (blobMemCache.size > 14) {
        const oldest = blobMemCache.keys().next().value;
        if (oldest) blobMemCache.delete(oldest);
      }
      return val;
    } catch {
      return null;
    }
  }

  function saveBlob(key, mime, buf, updatedAt = Date.now()) {
    const val = { mime, buf, updatedAt };
    blobMemCache.set(key, val);
    if (blobMemCache.size > 14) {
      const oldest = blobMemCache.keys().next().value;
      if (oldest) blobMemCache.delete(oldest);
    }
    if (!db) return;
    try {
      db.prepare(
        `INSERT INTO globe_sat_blobs(key, mime, bytes, updated_at)
         VALUES(?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           mime=excluded.mime,
           bytes=excluded.bytes,
           updated_at=excluded.updated_at`,
      ).run(key, mime, buf, updatedAt);
    } catch {
      // Non-fatal SQLite miss
    }
  }

  function pruneOldRingBlobs(keepSlotIds) {
    if (!db || !keepSlotIds.length) return;
    const keepKeys = new Set(keepSlotIds.map((id) => `${GEOCOLOR_KEY_PREFIX}${id}`));
    keepKeys.add(LIGHTNING_BLOB_KEY);
    try {
      const rows = db
        .prepare("SELECT key FROM globe_sat_blobs WHERE key LIKE 'geocolor:%'")
        .all();
      const del = db.prepare("DELETE FROM globe_sat_blobs WHERE key = ?");
      for (const r of rows) {
        if (!keepKeys.has(r.key)) {
          del.run(r.key);
          blobMemCache.delete(r.key);
        }
      }
    } catch {
      // Ignore
    }
  }

  function persistStateSnapshot() {
    if (!eventStore) return;
    eventStore.saveFeedSnapshot(
      "satellites_ring",
      {
        status: state.status,
        updatedAt: state.updatedAt,
        frames: state.frames,
        activeSatellites: state.activeSatellites,
        hasLightning: state.hasLightning,
        lightningTimeIso: state.lightningTimeIso,
        lightningUrl: state.lightningUrl,
      },
      state.status === "live" ? "live" : "ready",
      state.updatedAt || Date.now(),
    );
  }

  function hydrateFromStore() {
    if (!enabled || !eventStore) return;
    try {
      const snaps = eventStore.loadFeedSnapshots();
      const savedRing = snaps.satellites_ring?.data;
      if (savedRing && Array.isArray(savedRing.frames)) {
        const validFrames = savedRing.frames.filter((fr) => Boolean(loadBlob(`${GEOCOLOR_KEY_PREFIX}${fr.slotId}`)));
        if (validFrames.length) {
          state.frames = validFrames.slice(-MAX_RING_FRAMES);
          state.status = "live";
          state.updatedAt = savedRing.updatedAt || snaps.satellites_ring.fetchedAt || Date.now();
          state.activeSatellites = savedRing.activeSatellites || [];
          lastRingAt = state.updatedAt;
        }
        const ltBlob = loadBlob(LIGHTNING_BLOB_KEY);
        if (ltBlob) {
          state.hasLightning = true;
          state.lightningTimeIso = savedRing.lightningTimeIso || new Date(ltBlob.updatedAt).toISOString();
          state.lightningUrl = `/api/globe/sat/frame/latest/lightning?t=${encodeURIComponent(state.lightningTimeIso)}`;
          lastLightningAt = ltBlob.updatedAt;
        }
      }

      const savedOrbits = snaps.satellites_gp?.data;
      if (Array.isArray(savedOrbits?.entries) && savedOrbits.entries.length) {
        orbitsCache = savedOrbits.entries;
        compiledCache = orbitsCache
          .map((e) => ({ meta: e.meta, satrec: compileSatrec(e.omm) }))
          .filter((x) => x.satrec);
        state.orbitsCount = orbitsCache.length;
        state.orbitsUpdatedAt = savedOrbits.updatedAt || snaps.satellites_gp.fetchedAt || 0;
        lastOrbitsAt = state.orbitsUpdatedAt;
      }

      const savedFirms = snaps.satellites_firms?.data;
      if (savedFirms && Array.isArray(savedFirms.thermalPoints)) {
        state.firms = { ...savedFirms, status: "live" };
        lastFirmsAt = savedFirms.updatedAt || snaps.satellites_firms.fetchedAt || 0;
      }
    } catch {
      // Fresh fetch will hydrate cleanly
    }
  }

  async function fetchWithTimeout(url, opts = {}) {
    if (stopped) throw new Error("Satellite service stopped");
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
  }

  async function fetchRawRgba(url, { timeoutMs = 14_000, resizeW = null, resizeH = null } = {}) {
    const res = await fetchWithTimeout(url, { timeoutMs });
    const ct = res.headers.get("content-type") || "";
    if (!/image/i.test(ct)) {
      throw new Error("Upstream did not return an image");
    }
    const buf = Buffer.from(await res.arrayBuffer());
    let pipe = sharp(buf);
    if (resizeW && resizeH) {
      pipe = pipe.resize(resizeW, resizeH, { kernel: sharp.kernel.cubic });
    }
    return pipe.ensureAlpha().raw().toBuffer();
  }

  // Fetch JMA/NICT Himawari-9 2d (1100x1100) True-Color disk across 4 tiny 550x550 PNG tiles
  async function fetchHimawariNictDisk(slotMs = null) {
    let dtStr;
    if (slotMs) {
      const d = new Date(slotMs);
      dtStr = `${d.getUTCFullYear()}/${pad2(d.getUTCMonth() + 1)}/${pad2(d.getUTCDate())}/${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}00`;
    } else {
      const res = await fetchWithTimeout(
        "https://himawari8-dl.nict.go.jp/himawari.asia/img/D531106/latest.json",
        { timeoutMs: 8000 },
      );
      const j = await res.json();
      const m = String(j?.date || "").match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
      if (!m) throw new Error("Unexpected NICT Himawari latest.json format");
      dtStr = `${m[1]}/${m[2]}/${m[3]}/${m[4]}${m[5]}${m[6]}`;
    }

    const base = `https://himawari8-dl.nict.go.jp/himawari.asia/img/D531106/2d/550/${dtStr}`;
    const coords = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ];
    const tiles = await Promise.all(
      coords.map(async ([cx, cy]) => {
        const r = await fetchWithTimeout(`${base}_${cx}_${cy}.png`, { timeoutMs: 9000 });
        return Buffer.from(await r.arrayBuffer());
      }),
    );

    return sharp({
      create: { width: 1100, height: 1100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } },
    })
      .composite([
        { input: tiles[0], left: 0, top: 0 },
        { input: tiles[1], left: 550, top: 0 },
        { input: tiles[2], left: 0, top: 550 },
        { input: tiles[3], left: 550, top: 550 },
      ])
      .ensureAlpha()
      .raw()
      .toBuffer();
  }

  // Bake one 2K global GeoColor frame at targetSlotMs (null = latest live scan)
  async function bakeGeoColorSlot(targetSlotMs = null) {
    // Round to 10-min geostationary cadence (offset 30m behind wall clock so all 5 agencies have published!)
    const effectiveMs =
      targetSlotMs ?? Math.floor((Date.now() - 30 * 60_000) / 600_000) * 600_000;
    const slotId = formatSlotId(effectiveMs);
    const isoTime = formatIsoSlot(effectiveMs);
    // EUMETSAT IODC updates every 15 min -> snap to 15-min slot when querying explicit time
    const iodcSlotMs = Math.floor(effectiveMs / 900_000) * 900_000;
    const iodcTimeParam = targetSlotMs ? `&TIME=${encodeURIComponent(formatIsoSlot(iodcSlotMs))}` : "";
    const gibsTimeParam = targetSlotMs ? `&TIME=${encodeURIComponent(isoTime)}` : "";
    const mtgTimeParam = targetSlotMs ? `&TIME=${encodeURIComponent(isoTime)}` : "";

    const urls = {
      goesEast: `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=GOES-East_ABI_GeoColor&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=${RING_W}&HEIGHT=${RING_H}&FORMAT=image/png&TRANSPARENT=TRUE${gibsTimeParam}`,
      goesWest: `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=GOES-West_ABI_GeoColor&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=${RING_W}&HEIGHT=${RING_H}&FORMAT=image/png&TRANSPARENT=TRUE${gibsTimeParam}`,
      mtgFes: `https://view.eumetsat.int/geoserver/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=mtg_fd:rgb_geocolour&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=1024&HEIGHT=512&FORMAT=image/png&TRANSPARENT=TRUE${mtgTimeParam}`,
      iodcNat: `https://view.eumetsat.int/geoserver/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=msg_iodc:rgb_natural&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=1024&HEIGHT=512&FORMAT=image/png&TRANSPARENT=TRUE${iodcTimeParam}`,
      iodcIr: `https://view.eumetsat.int/geoserver/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=msg_iodc:ir108&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=1024&HEIGHT=512&FORMAT=image/png&TRANSPARENT=TRUE${iodcTimeParam}`,
      himawariIr: `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=Himawari_AHI_Band13_Clean_Infrared&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=1024&HEIGHT=512&FORMAT=image/png&TRANSPARENT=TRUE${gibsTimeParam}`,
    };

    const [geRes, gwRes, mtgRes, iodcNatRes, iodcIrRes, himaDiskRes, himaIrRes] =
      await Promise.allSettled([
        fetchRawRgba(urls.goesEast, { timeoutMs: 16_000 }),
        fetchRawRgba(urls.goesWest, { timeoutMs: 16_000 }),
        fetchRawRgba(urls.mtgFes, { timeoutMs: 22_000, resizeW: RING_W, resizeH: RING_H }),
        fetchRawRgba(urls.iodcNat, { timeoutMs: 16_000, resizeW: RING_W, resizeH: RING_H }),
        fetchRawRgba(urls.iodcIr, { timeoutMs: 14_000, resizeW: RING_W, resizeH: RING_H }),
        fetchHimawariNictDisk(targetSlotMs),
        fetchRawRgba(urls.himawariIr, { timeoutMs: 14_000, resizeW: RING_W, resizeH: RING_H }),
      ]);

    const goesEast = geRes.status === "fulfilled" ? geRes.value : null;
    const goesWest = gwRes.status === "fulfilled" ? gwRes.value : null;
    const mtgFes = mtgRes.status === "fulfilled" ? mtgRes.value : null;
    const iodcNat = iodcNatRes.status === "fulfilled" ? iodcNatRes.value : null;
    const iodcIr = iodcIrRes.status === "fulfilled" ? iodcIrRes.value : null;
    const himawariDisk = himaDiskRes.status === "fulfilled" ? himaDiskRes.value : null;
    const himawariIr = himaIrRes.status === "fulfilled" ? himaIrRes.value : null;

    const sources = [];
    if (goesEast) sources.push("GOES-19");
    if (goesWest) sources.push("GOES-18");
    if (mtgFes) sources.push("MTG-I1");
    if (iodcNat || iodcIr) sources.push("Meteosat-9");
    if (himawariDisk || himawariIr) sources.push("Himawari-9");

    if (sources.length === 0) {
      throw new Error("All 5 geostationary GeoColor feeds unavailable");
    }

    const rgbOut = compositeGlobalGeoColorRgba({
      width: RING_W,
      height: RING_H,
      slotMs: effectiveMs,
      goesEast,
      goesWest,
      mtgFes,
      iodcNat,
      iodcIr,
      himawariDisk,
      himawariLut: himawariDisk ? getHimawariLut() : null,
      himawariIr,
    });

    const webpBuf = await sharp(rgbOut, { raw: { width: RING_W, height: RING_H, channels: 3 } })
      .webp({ quality: 86, effort: 3 })
      .toBuffer();

    const now = Date.now();
    saveBlob(`${GEOCOLOR_KEY_PREFIX}${slotId}`, "image/webp", webpBuf, now);
    return {
      slotId,
      validUtcIso: isoTime,
      bakedAt: now,
      sources,
      url: `/api/globe/sat/frame/${encodeURIComponent(slotId)}/geocolor`,
    };
  }

  function upsertFrameMeta(frameMeta) {
    const byId = new Map(state.frames.map((f) => [f.slotId, f]));
    byId.set(frameMeta.slotId, frameMeta);
    const sorted = [...byId.values()]
      .sort((a, b) => a.slotId.localeCompare(b.slotId))
      .slice(-MAX_RING_FRAMES);
    state.frames = sorted;
    state.status = "live";
    state.updatedAt = Date.now();
    state.activeSatellites = frameMeta.sources || state.activeSatellites;
    pruneOldRingBlobs(sorted.map((f) => f.slotId));
    persistStateSnapshot();
  }

  // Sequentially backfill up to 5 recent historical frames (-100m..-20m) on cold start so 2h loop plays immediately
  async function backfillRecentFrames(latestMs) {
    if (!enabled || stopped || backfillRunning) return;
    backfillRunning = true;
    try {
      const offsetsMin = [100, 80, 60, 40, 20];
      for (const minsAgo of offsetsMin) {
        if (stopped) break;
        const slotMs = Math.floor((latestMs - minsAgo * 60_000) / 600_000) * 600_000;
        const slotId = formatSlotId(slotMs);
        if (state.frames.some((f) => f.slotId === slotId) && loadBlob(`${GEOCOLOR_KEY_PREFIX}${slotId}`)) {
          continue;
        }
        try {
          const fr = await bakeGeoColorSlot(slotMs);
          if (stopped) break;
          upsertFrameMeta(fr);
        } catch {
          // Skip individual historical slot if agency dropped one scan
        }
      }
    } finally {
      backfillRunning = false;
    }
  }

  async function refreshGeoColorRing({ force = false } = {}) {
    if (!enabled || stopped) return false;
    if (ringInFlight) return ringInFlight;
    if (!force && state.frames.length > 0 && Date.now() - lastRingAt < 8 * 60_000) {
      return true;
    }
    ringInFlight = (async () => {
      try {
        const frame = await bakeGeoColorSlot(null);
        lastRingAt = Date.now();
        upsertFrameMeta(frame);
        // Kick off lazy non-blocking backfill if we have fewer than 6 frames in our rolling loop
        if (state.frames.length < 6) {
          backfillRecentFrames(Date.parse(frame.validUtcIso)).catch(() => {});
        }
        return true;
      } catch {
        if (state.frames.length === 0) state.status = "offline";
        return false;
      } finally {
        ringInFlight = null;
      }
    })();
    return ringInFlight;
  }

  async function refreshLightning({ force = false } = {}) {
    if (!enabled || stopped) return false;
    if (lightningInFlight) return lightningInFlight;
    if (!force && state.hasLightning && Date.now() - lastLightningAt < 4 * 60_000) return true;
    lightningInFlight = (async () => {
      try {
        const url =
          "https://view.eumetsat.int/geoserver/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=mtg_fd:li_afa&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=1024&HEIGHT=512&FORMAT=image/png&TRANSPARENT=TRUE";
        const res = await fetchWithTimeout(url, { timeoutMs: 11_000 });
        const ct = res.headers.get("content-type") || "";
        if (!/image/i.test(ct)) throw new Error("Lightning WMS non-image");
        const buf = Buffer.from(await res.arrayBuffer());
        const webp = await sharp(buf).webp({ quality: 82, alphaQuality: 85 }).toBuffer();
        const now = Date.now();
        const iso = new Date(Math.floor(now / 300_000) * 300_000).toISOString();
        saveBlob(LIGHTNING_BLOB_KEY, "image/webp", webp, now);
        state.hasLightning = true;
        state.lightningTimeIso = iso;
        state.lightningUrl = `/api/globe/sat/frame/latest/lightning?t=${encodeURIComponent(iso)}`;
        lastLightningAt = now;
        persistStateSnapshot();
        return true;
      } catch {
        return false;
      } finally {
        lightningInFlight = null;
      }
    })();
    return lightningInFlight;
  }

  async function refreshOrbits({ force = false } = {}) {
    if (!enabled || stopped) return orbitsCache;
    if (orbitsInFlight) return orbitsInFlight;
    if (!force && orbitsCache.length > 0 && Date.now() - lastOrbitsAt < 5.5 * 3600_000) {
      return orbitsCache;
    }
    orbitsInFlight = (async () => {
      try {
        const groups = ["stations", "weather", "resource"];
        const settled = await Promise.allSettled(
          groups.map(async (grp) => {
            const res = await fetchWithTimeout(
              `https://celestrak.org/NORAD/elements/gp.php?GROUP=${grp}&FORMAT=json`,
              { timeoutMs: 11_000, headers: { Accept: "application/json" } },
            );
            return res.json();
          }),
        );

        const byNorad = new Map();
        for (const r of settled) {
          if (r.status !== "fulfilled" || !Array.isArray(r.value)) continue;
          for (const omm of r.value) {
            const id = Number(omm?.NORAD_CAT_ID);
            if (CURATED_BY_NORAD.has(id) && !byNorad.has(id)) {
              byNorad.set(id, omm);
            }
          }
        }

        // Targeted CATNR fallback ONLY for critical missing spacecraft (e.g. ISS, NISAR, GOES-19)
        const criticalIds = [25544, 60133, 54743, 60989, 62261, 65053];
        const missingCritical = criticalIds.filter((id) => !byNorad.has(id));
        if (missingCritical.length > 0 && missingCritical.length <= 4) {
          const extras = await Promise.allSettled(
            missingCritical.map(async (catnr) => {
              const r = await fetchWithTimeout(
                `https://celestrak.org/NORAD/elements/gp.php?CATNR=${catnr}&FORMAT=json`,
                { timeoutMs: 8000, headers: { Accept: "application/json" } },
              );
              const arr = await r.json();
              return Array.isArray(arr) ? arr[0] : null;
            }),
          );
          for (const ex of extras) {
            if (ex.status === "fulfilled" && ex.value?.NORAD_CAT_ID) {
              byNorad.set(Number(ex.value.NORAD_CAT_ID), ex.value);
            }
          }
        }

        const entries = [];
        for (const meta of CURATED_SATELLITES) {
          const omm = byNorad.get(meta.noradId);
          if (!omm) continue;
          const rec = compileSatrec(omm);
          if (!rec) continue;
          entries.push({ meta, omm });
        }

        if (entries.length > 0) {
          const now = Date.now();
          orbitsCache = entries;
          compiledCache = entries.map((e) => ({ meta: e.meta, satrec: compileSatrec(e.omm) }));
          state.orbitsCount = entries.length;
          state.orbitsUpdatedAt = now;
          lastOrbitsAt = now;
          eventStore?.saveFeedSnapshot(
            "satellites_gp",
            { updatedAt: now, entries },
            "live",
            now,
          );
        }
        return orbitsCache;
      } catch {
        return orbitsCache;
      } finally {
        orbitsInFlight = null;
      }
    })();
    return orbitsInFlight;
  }

  async function refreshFirms({ force = false } = {}) {
    if (!enabled || stopped) return state.firms;
    if (firmsInFlight) return firmsInFlight;
    if (!force && state.firms.thermalPoints.length > 0 && Date.now() - lastFirmsAt < 40 * 60_000) {
      return state.firms;
    }
    firmsInFlight = (async () => {
      try {
        const res = await fetchWithTimeout(
          "https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_24h.csv",
          { timeoutMs: 18_000 },
        );
        const acc = createFirmsAccumulator(correlateTargets);
        if (res.body && typeof res.body.getReader === "function") {
          const reader = res.body.getReader();
          const decoder = new TextDecoder("utf-8");
          let carry = "";
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            carry += decoder.decode(value, { stream: true });
            const lines = carry.split(/\r?\n/);
            carry = lines.pop() || "";
            for (const line of lines) acc.ingestLine(line);
          }
          if (carry) acc.ingestLine(carry);
        } else {
          const text = await res.text();
          for (const line of text.split(/\r?\n/)) acc.ingestLine(line);
        }

        const result = acc.finalize();
        const now = Date.now();
        state.firms = {
          status: "live",
          updatedAt: now,
          source: "NASA FIRMS NOAA-20 VIIRS 375m (24h)",
          ...result,
        };
        lastFirmsAt = now;
        eventStore?.saveFeedSnapshot("satellites_firms", state.firms, "live", now);
        return state.firms;
      } catch {
        if (!state.firms.thermalPoints.length) {
          state.firms = { ...state.firms, status: "offline" };
        }
        return state.firms;
      } finally {
        firmsInFlight = null;
      }
    })();
    return firmsInFlight;
  }

  // Auto-discover active official NASA ISS live video IDs from @NASA's public Atom RSS feed (zero API key!)
  async function refreshIssStream({ force = false } = {}) {
    if (!enabled || stopped || process.env.ISS_YOUTUBE_VIDEO_ID) return state.issStream;
    if (issResolveInFlight) return issResolveInFlight;
    if (!force && Date.now() - lastIssResolveAt < 30 * 60_000) return state.issStream;
    issResolveInFlight = (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://www.youtube.com/feeds/videos.xml?channel_id=${NASA_ISS_STREAM.channelId}`,
          { timeoutMs: 7000 },
        );
        const xml = await res.text();
        const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => {
          const b = m[1];
          return {
            videoId: (b.match(/<yt:videoId>([A-Za-z0-9_-]{11})<\/yt:videoId>/) || [])[1] || null,
            title: (b.match(/<title>([^<]+)<\/title>/) || [])[1] || "",
          };
        });
        const hdViews = entries.find(
          (e) => e.videoId && /live\s+high-definition\s+views.*international\s+space\s+station/i.test(e.title),
        );
        const liveVid = entries.find(
          (e) => e.videoId && /live\s+video.*international\s+space\s+station/i.test(e.title),
        );
        const primaryId = hdViews?.videoId || liveVid?.videoId || state.issStream.videoId;
        const secondaryId =
          liveVid?.videoId && liveVid.videoId !== primaryId
            ? liveVid.videoId
            : hdViews?.videoId && hdViews.videoId !== primaryId
              ? hdViews.videoId
              : state.issStream.altVideoId;

        if (primaryId) {
          const streams = [
            {
              id: "hd-earth",
              label: hdViews ? "HD Earth Views" : "ISS Live",
              videoId: primaryId,
              embedUrl: `${NASA_ISS_STREAM.embedBase}/${encodeURIComponent(primaryId)}?autoplay=1&mute=1&playsinline=1&rel=0`,
            },
          ];
          if (secondaryId && secondaryId !== primaryId) {
            streams.push({
              id: "iss-live",
              label: "ISS Ops + Earth",
              videoId: secondaryId,
              embedUrl: `${NASA_ISS_STREAM.embedBase}/${encodeURIComponent(secondaryId)}?autoplay=1&mute=1&playsinline=1&rel=0`,
            });
          }
          state.issStream = {
            ...state.issStream,
            videoId: primaryId,
            altVideoId: secondaryId,
            streams,
            embedUrl: streams[0].embedUrl,
          };
          lastIssResolveAt = Date.now();
        }
        return state.issStream;
      } catch {
        return state.issStream;
      } finally {
        issResolveInFlight = null;
      }
    })();
    return issResolveInFlight;
  }

  async function summary({ force = false } = {}) {
    if (!enabled) return state;
    if (!lastRingAt && !state.frames.length) hydrateFromStore();
    refreshIssStream({ force }).catch(() => {});

    const tasks = [];
    if (force || state.frames.length === 0) {
      tasks.push(refreshGeoColorRing({ force }));
    } else if (Date.now() - lastRingAt > 10 * 60_000) {
      refreshGeoColorRing({ force: false }).catch(() => {});
    }
    if (force || orbitsCache.length === 0) {
      tasks.push(refreshOrbits({ force }));
    } else if (Date.now() - lastOrbitsAt > 6 * 3600_000) {
      refreshOrbits({ force: false }).catch(() => {});
    }
    if (force || state.firms.thermalPoints.length === 0) {
      tasks.push(refreshFirms({ force }));
    } else if (Date.now() - lastFirmsAt > 45 * 60_000) {
      refreshFirms({ force: false }).catch(() => {});
    }
    if (force || !state.hasLightning) {
      refreshLightning({ force }).catch(() => {});
    } else if (Date.now() - lastLightningAt > 5 * 60_000) {
      refreshLightning({ force: false }).catch(() => {});
    }

    if (tasks.length) {
      await Promise.race([
        Promise.allSettled(tasks),
        new Promise((r) => setTimeout(r, force ? 14_000 : 7_000)),
      ]);
    }

    const latestFrame = state.frames.at(-1) || null;
    const now = Date.now();
    return {
      ...state,
      latestSlotIso: latestFrame?.validUtcIso || null,
      ringAgeMin: latestFrame?.validUtcIso
        ? Math.max(0, Math.round((now - Date.parse(latestFrame.validUtcIso)) / 60_000))
        : null,
      framesReady: state.frames.length,
    };
  }

  async function getOrbits({ force = false } = {}) {
    if (!enabled) return { status: "disabled", updatedAt: 0, entries: [], issStream: state.issStream };
    if (!orbitsCache.length) hydrateFromStore();
    if (force || !orbitsCache.length) {
      await Promise.race([
        refreshOrbits({ force }),
        new Promise((r) => setTimeout(r, 7000)),
      ]);
    } else if (Date.now() - lastOrbitsAt > 6 * 3600_000) {
      refreshOrbits({ force: false }).catch(() => {});
    }
    return {
      status: orbitsCache.length ? "live" : "warming",
      updatedAt: state.orbitsUpdatedAt,
      count: orbitsCache.length,
      entries: orbitsCache,
      issStream: state.issStream,
    };
  }

  async function getFrameBlob(rawSlot, rawKind) {
    const kind = String(rawKind || "").toLowerCase();
    if (!["geocolor", "lightning"].includes(kind)) {
      throw Object.assign(new Error("Invalid satellite frame kind"), { statusCode: 400 });
    }
    if (kind === "lightning") {
      const hit = loadBlob(LIGHTNING_BLOB_KEY);
      if (hit) return hit;
      if (enabled && !stopped) {
        await refreshLightning({ force: true });
        const retry = loadBlob(LIGHTNING_BLOB_KEY);
        if (retry) return retry;
      }
      throw Object.assign(new Error("Lightning texture unavailable"), { statusCode: 404 });
    }
    const slot = String(rawSlot || "").trim();
    if (slot === "latest") {
      const latest = state.frames.at(-1);
      if (latest) {
        const hit = loadBlob(`${GEOCOLOR_KEY_PREFIX}${latest.slotId}`);
        if (hit) return hit;
      }
      throw Object.assign(new Error("Latest GeoColor frame not ready"), { statusCode: 404 });
    }
    if (!/^\d{8}T\d{4}Z$/.test(slot)) {
      throw Object.assign(new Error("Invalid satellite slot id"), { statusCode: 400 });
    }
    const hit = loadBlob(`${GEOCOLOR_KEY_PREFIX}${slot}`);
    if (hit) return hit;
    throw Object.assign(new Error("Satellite GeoColor frame not found"), { statusCode: 404 });
  }

  async function getMesoSector(rawSat, rawSector) {
    const sat = String(rawSat || "").toLowerCase();
    const sector = String(rawSector || "").toLowerCase();
    if (!["goes19", "goes18"].includes(sat) || !["m1", "m2"].includes(sector)) {
      throw Object.assign(new Error("Invalid GOES mesoscale sector"), { statusCode: 400 });
    }
    if (!enabled) {
      throw Object.assign(new Error("Satellite mesoscale feed unavailable offline"), { statusCode: 503 });
    }
    return mesoCache(`${sat}:${sector}`, async () => {
      const satPath = sat === "goes19" ? "GOES19" : "GOES18";
      const secPath = sector === "m1" ? "M1" : "M2";
      const url = `https://cdn.star.nesdis.noaa.gov/${satPath}/ABI/MESO/${secPath}/GEOCOLOR/latest.jpg`;
      const res = await fetchWithTimeout(url, { timeoutMs: 9000 });
      const buf = Buffer.from(await res.arrayBuffer());
      const lastModified = res.headers.get("last-modified") || new Date().toUTCString();
      return { buf, mime: "image/jpeg", lastModified };
    });
  }

  function registerStacPreviewToken(rawUrl) {
    if (!rawUrl) return null;
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== "https:" || !STAC_ALLOWED_HOSTS.has(u.hostname)) return null;
      const token = crypto.createHash("sha256").update(u.href).digest("hex").slice(0, 20);
      stacPreviewUrls.set(token, { url: u.href, expiresAt: Date.now() + 24 * 3600_000 });
      if (stacPreviewUrls.size > 300) {
        const oldest = stacPreviewUrls.keys().next().value;
        if (oldest) stacPreviewUrls.delete(oldest);
      }
      return `/api/globe/sat/stac-preview/${token}`;
    } catch {
      return null;
    }
  }

  async function getStacPreview(rawToken) {
    const token = String(rawToken || "").trim();
    if (!/^[a-f0-9]{20}$/i.test(token)) {
      throw Object.assign(new Error("Invalid preview token"), { statusCode: 400 });
    }
    const entry = stacPreviewUrls.get(token);
    if (!entry || entry.expiresAt < Date.now()) {
      throw Object.assign(new Error("Satellite preview expired"), { statusCode: 404 });
    }
    if (!enabled) {
      throw Object.assign(new Error("Satellite preview unavailable offline"), { statusCode: 503 });
    }
    return stacPreviewBlobCache(token, async () => {
      const res = await fetchWithTimeout(entry.url, { timeoutMs: 10_000 });
      const ct = res.headers.get("content-type") || "image/jpeg";
      if (!/image/i.test(ct)) {
        throw Object.assign(new Error("Upstream preview is not an image"), { statusCode: 502 });
      }
      const raw = Buffer.from(await res.arrayBuffer());
      // Clamp & transcode to crisp compact WebP (< 90 KB) so dossiers load fast on mobile
      const buf = await sharp(raw)
        .resize({ width: 520, height: 520, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      return { buf, mime: "image/webp" };
    });
  }

  async function getLocationPasses(rawLat, rawLon) {
    const lat = Number(rawLat);
    const lon = Number(rawLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw Object.assign(new Error("Invalid coordinates"), { statusCode: 400 });
    }
    const rLat = Number(lat.toFixed(2));
    const rLon = Number(lon.toFixed(2));
    const cellKey = `${Math.round(rLat * 5)}:${Math.round(rLon * 5)}`;

    // Ensure orbits are warmed for next-pass prediction
    if (!compiledCache.length && enabled) {
      hydrateFromStore();
      if (!compiledCache.length) {
        await Promise.race([refreshOrbits(), new Promise((r) => setTimeout(r, 3500))]);
      }
    }

    const nextOverpasses = predictNextPasses(compiledCache, rLat, rLon, Date.now(), {
      horizonHours: 16,
      maxPasses: 5,
    });

    const nearbyThermal = (state.firms.thermalPoints || [])
      .map((p) => ({ ...p, distanceKm: Math.round(haversineKm({ lat: rLat, lon: rLon }, p)) }))
      .filter((p) => p.distanceKm <= 85)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 6);

    if (!enabled) {
      return {
        live: false,
        lat: rLat,
        lon: rLon,
        region: classifyGlobalRegion(rLat, rLon),
        optical: null,
        sar: null,
        nearbyThermal,
        nextOverpasses,
      };
    }

    const stacData = await passesCache(cellKey, async () => {
      const pad = 0.08;
      const bbox = [
        Math.max(-180, rLon - pad),
        Math.max(-85, rLat - pad),
        Math.min(180, rLon + pad),
        Math.min(85, rLat + pad),
      ];
      const endIso = new Date().toISOString();
      const startIso = new Date(Date.now() - 24 * 86_400_000).toISOString();

      try {
        const res = await fetchWithTimeout("https://earth-search.aws.element84.com/v1/search", {
          method: "POST",
          timeoutMs: 9000,
          headers: { "Content-Type": "application/json", Accept: "application/geo+json" },
          body: JSON.stringify({
            collections: ["sentinel-2-l2a", "sentinel-1-grd"],
            bbox,
            datetime: `${startIso}/${endIso}`,
            limit: 20,
            sortby: [{ field: "properties.datetime", direction: "desc" }],
          }),
        });
        const json = await res.json();
        const feats = Array.isArray(json?.features) ? json.features : [];

        const s2List = feats.filter((f) => f.collection === "sentinel-2-l2a");
        const s1List = feats.filter((f) => f.collection === "sentinel-1-grd");

        // Prefer clear optical scene (< 35% clouds), else newest
        const bestS2 =
          s2List.find((f) => Number(f.properties?.["eo:cloud_cover"]) <= 35) || s2List[0] || null;
        const bestS1 = s1List[0] || null;

        const formatScene = (f, kind) => {
          if (!f) return null;
          const p = f.properties || {};
          const previewHref =
            f.assets?.thumbnail?.href || f.assets?.rendered_preview?.href || null;
          return {
            id: f.id,
            collection: f.collection,
            kind,
            platform: String(p.platform || (kind === "sar" ? "Sentinel-1" : "Sentinel-2")).toUpperCase(),
            datetime: p.datetime || null,
            cloudCoverPct: Number.isFinite(Number(p["eo:cloud_cover"]))
              ? Number(Number(p["eo:cloud_cover"]).toFixed(1))
              : null,
            orbitState: p["sat:orbit_state"] || null,
            polarizations: Array.isArray(p["sar:polarizations"]) ? p["sar:polarizations"] : null,
            resolution: kind === "sar" ? "10 m C-Band SAR" : "10 m Multispectral",
            previewUrl: registerStacPreviewToken(previewHref),
          };
        };

        return {
          optical: formatScene(bestS2, "optical"),
          sar: formatScene(bestS1, "sar"),
          scannedScenes: feats.length,
        };
      } catch {
        return { optical: null, sar: null, scannedScenes: 0 };
      }
    });

    return {
      live: Boolean(stacData.optical || stacData.sar || nextOverpasses.length),
      lat: rLat,
      lon: rLon,
      region: classifyGlobalRegion(rLat, rLon),
      ...stacData,
      nearbyThermal,
      nextOverpasses,
    };
  }

  function start() {
    if (!enabled) return;
    stopped = false;
    hydrateFromStore();

    // Offset initial GeoColor bake slightly from cold boot GFS heavy work to keep 768m RSS flat
    if (!state.frames.length || Date.now() - lastRingAt > 10 * 60_000) {
      setTimeout(() => {
        if (!stopped) refreshGeoColorRing({ force: false }).catch(() => {});
      }, 2500).unref?.();
    }
    if (!orbitsCache.length || Date.now() - lastOrbitsAt > 6 * 3600_000) {
      refreshOrbits({ force: false }).catch(() => {});
    }
    if (!state.firms.thermalPoints.length || Date.now() - lastFirmsAt > 45 * 60_000) {
      setTimeout(() => {
        if (!stopped) refreshFirms({ force: false }).catch(() => {});
      }, 4500).unref?.();
    }
    if (!state.hasLightning || Date.now() - lastLightningAt > 5 * 60_000) {
      setTimeout(() => {
        if (!stopped) refreshLightning({ force: false }).catch(() => {});
      }, 3500).unref?.();
    }

    if (!ringTimer) {
      ringTimer = setInterval(() => {
        refreshGeoColorRing({ force: false }).catch(() => {});
      }, 10 * 60_000);
      ringTimer.unref?.();
    }
    if (!lightningTimer) {
      lightningTimer = setInterval(() => {
        refreshLightning({ force: false }).catch(() => {});
      }, 5 * 60_000);
      lightningTimer.unref?.();
    }
    if (!orbitsTimer) {
      orbitsTimer = setInterval(() => {
        refreshOrbits({ force: false }).catch(() => {});
      }, 6 * 3600_000);
      orbitsTimer.unref?.();
    }
    if (!firmsTimer) {
      firmsTimer = setInterval(() => {
        refreshFirms({ force: false }).catch(() => {});
      }, 45 * 60_000);
      firmsTimer.unref?.();
    }
  }

  function stop() {
    stopped = true;
    for (const t of [ringTimer, lightningTimer, orbitsTimer, firmsTimer]) {
      if (t) clearInterval(t);
    }
    ringTimer = null;
    lightningTimer = null;
    orbitsTimer = null;
    firmsTimer = null;
  }

  return {
    summary,
    getOrbits,
    getFrameBlob,
    getMesoSector,
    getLocationPasses,
    getStacPreview,
    refreshGeoColorRing,
    refreshOrbits,
    refreshFirms,
    refreshLightning,
    peek: () => state,
    start,
    stop,
  };
}
