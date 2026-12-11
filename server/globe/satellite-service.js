// Seamless Institutional Orbital GEOINT & Satellite Data Service
// 1) 10-Min 5-Satellite Calibrated IR Cloud Motion Ring (12-frame 2h rolling loop, 0°–360° zero seams!)
//    GOES-19 East + GOES-18 West + Himawari-9 (NASA GIBS Band-13) + MTG-I1 (ir105_hrfi) + Meteosat-9 (ir108)
// 2) Unified Single-Sensor 2K Global Optical & Nocturnal Textures (NASA GIBS VIIRS NOAA-21 w/ NOAA-20 fallback)
//    - Daily True Color (375m zoom tiles + 2K global base, date-selectable)
//    - Night Lights Day/Night Band (2K global radiance + z4–z7 zoom tiles)
// 3) CelesTrak GP Ephemeris (6h cached SQLite) powering 60fps client SGP4 tracking of 19 EO/SAR/GEO/Station orbits
// 4) Streaming NASA FIRMS 24h VIIRS 375m Thermal & Fire Correlator (Conflicts, Refineries, LNG, Mines, Wildfires)
// 5) On-Demand Element 84 Earth Search STAC (10m Copernicus Sentinel-2 Optical + Sentinel-1 All-Weather SAR + 1024px Lightbox)

import crypto from "node:crypto";
import sharp from "sharp";
import { createRequestCache } from "../market/cache.js";
import { classifyGlobalRegion, decodeBand13Ir } from "./weather-service.js";
import { createStarlinkService } from "./starlink-service.js";
import { haversineKm } from "../../src/domain/globe-geography.js";
import {
  CURATED_BY_NORAD,
  CURATED_SATELLITES,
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
const MAX_RING_FRAMES = 12; // 2 hours @ 10-min cadence (~2.8 MB SQLite total)
const MAX_IMAGE_BYTES = 14 * 1024 * 1024; // Hard OOM guard for 768 MB Docker limit
const MAX_FIRMS_BYTES = 20 * 1024 * 1024;
const IR_KEY_PREFIX = "irring:";
const VIIRS_DAY_PREFIX = "viirs-day:";
const VIIRS_NIGHT_PREFIX = "viirs-night:";

// Keep libvips pixel cache strictly bounded inside 768 MB production containers
try {
  sharp.cache({ memory: 32, files: 0, items: 32 });
} catch {
  // Ignore if sharp cache tuning is unavailable
}

function normalizeViirsDate(rawDate = "", { strict = false } = {}) {
  const nowMs = Date.now();
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  const defaultIso = new Date(nowMs - 86_400_000).toISOString().slice(0, 10);
  const raw = String(rawDate || "").trim();
  if (!raw || raw === "latest") return defaultIso;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    if (strict) {
      throw Object.assign(new Error("Invalid satellite observation date"), { statusCode: 400 });
    }
    return defaultIso;
  }
  const parsed = Date.parse(`${raw}T00:00:00Z`);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== raw) {
    if (strict) {
      throw Object.assign(new Error("Invalid satellite observation date"), { statusCode: 400 });
    }
    return defaultIso;
  }
  const minMs = nowMs - 365 * 86_400_000;
  if (parsed > nowMs) return todayIso;
  if (parsed < minMs) {
    if (strict) {
      throw Object.assign(new Error("Satellite observation date outside 365-day window"), {
        statusCode: 400,
      });
    }
    return defaultIso;
  }
  return raw;
}

async function readResponseBufferCapped(res, maxBytes) {
  const cl = Number(res.headers.get("content-length") || 0);
  if (cl > maxBytes) {
    await res.body?.cancel?.();
    throw new Error(`Upstream payload exceeds ${maxBytes} bytes`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) {
    throw new Error(`Upstream payload exceeds ${maxBytes} bytes`);
  }
  return buf;
}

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

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function diskWeight(latRad, lonDeg, satLonDeg) {
  let dLon = Math.abs(lonDeg - satLonDeg);
  if (dLon > 180) dLon = 360 - dLon;
  const cosAng = Math.cos(latRad) * Math.cos(dLon * DEG2RAD);
  return smoothstep(0.26, 0.58, cosAng);
}

/**
 * Pure CSV line parser & spatial clusterer for NASA FIRMS VIIRS 375m 24h CSV.
 */
export function createFirmsAccumulator(correlateTargets = []) {
  const cells = new Map();
  let totalDetections = 0;
  let highConfCount = 0;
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
    const isHigh = confRaw === "high" || confRaw === "h" || Number(confRaw) >= 80;
    const isLow =
      confRaw === "low" ||
      confRaw === "l" ||
      (Number.isFinite(Number(confRaw)) && Number(confRaw) < 40);
    if (isLow && frp < 18) return;
    if (isHigh) highConfCount += 1;

    const cx = Math.round((lon + 180) * 5);
    const cy = Math.round((lat + 90) * 5);
    const key = (cy << 12) | cx;
    const acqDate = headerIdx.date >= 0 ? parts[headerIdx.date] : "";
    const acqTime =
      headerIdx.time >= 0 ? String(parts[headerIdx.time] || "").padStart(4, "0") : "";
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
    const categoryCounts = {
      all: 0,
      conflict: 0,
      industrial: 0,
      mine: 0,
      wildfire: 0,
    };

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
      categoryCounts.all += 1;
      if (item.kind === "conflict-thermal") categoryCounts.conflict += 1;
      else if (item.kind === "industrial-flare") categoryCounts.industrial += 1;
      else if (item.kind === "mine-thermal") categoryCounts.mine += 1;
      else categoryCounts.wildfire += 1;
      const copy = { ...item };
      delete copy.score;
      return copy;
    });
    const trimmedHubs = hubAlerts.slice(0, 48).map((item) => {
      const copy = { ...item };
      delete copy.score;
      return copy;
    });

    return {
      totalDetections,
      highConfCount,
      clusterCount: cells.size,
      categoryCounts,
      thermalPoints: trimmed,
      thermalHubAlerts: trimmedHubs,
    };
  }

  return { ingestLine, finalize };
}

/**
 * Pure 5-Satellite Calibrated IR Cloud-Top Compositor (zero multi-agency color seams!).
 * Packs R = calibrated cloud-top coldness (0..255), G = smooth coverage mask (0..255), B = convective storm anvil (0..255).
 */
export function compositeGlobalIrCloudRingRgba({
  width = RING_W,
  height = RING_H,
  eastHimawari = null,
  goesWest = null,
  mtgFes = null,
  iodcIr = null,
}) {
  const rgbOut = Buffer.alloc(width * height * 3);

  const isBand13Overshoot = (buf, x, y) => {
    const o = (y * width + x) * 4;
    if (buf[o] > 48 || buf[o + 1] > 48 || buf[o + 2] > 48) return false;
    for (const [dx, dy] of [
      [-2, 0],
      [2, 0],
      [0, -2],
      [0, 2],
    ]) {
      const nx = (x + dx + width) % width;
      const ny = Math.max(0, Math.min(height - 1, y + dy));
      const no = (ny * width + nx) * 4;
      if (buf[no] > 175 && buf[no] - buf[no + 2] > 75) return true;
    }
    return false;
  };

  for (let y = 0; y < height; y++) {
    const latDeg = 90 - (y / (height - 1)) * 180;
    const latRad = latDeg * DEG2RAD;
    for (let x = 0; x < width; x++) {
      const lonDeg = (x / width) * 360 - 180;
      const o4 = (y * width + x) * 4;
      const o3 = (y * width + x) * 3;
      let acc = 0;
      let wSum = 0;

      if (eastHimawari && eastHimawari[o4 + 3] > 190) {
        const w = Math.max(
          diskWeight(latRad, lonDeg, -75.2),
          diskWeight(latRad, lonDeg, 140.7),
        );
        if (w > 0.01) {
          const v = decodeBand13Ir(
            eastHimawari[o4],
            eastHimawari[o4 + 1],
            eastHimawari[o4 + 2],
            isBand13Overshoot(eastHimawari, x, y),
          );
          acc += v * w;
          wSum += w;
        }
      }

      if (goesWest && goesWest[o4 + 3] > 190) {
        const w = diskWeight(latRad, lonDeg, -137.2);
        if (w > 0.01) {
          const v = decodeBand13Ir(
            goesWest[o4],
            goesWest[o4 + 1],
            goesWest[o4 + 2],
            isBand13Overshoot(goesWest, x, y),
          );
          acc += v * w;
          wSum += w;
        }
      }

      if (mtgFes && mtgFes[o4 + 3] > 190) {
        const w = diskWeight(latRad, lonDeg, 0.0);
        if (w > 0.01) {
          acc += mtgFes[o4] * w;
          wSum += w;
        }
      }

      if (iodcIr && iodcIr[o4 + 3] > 190 && lonDeg > 10 && lonDeg < 118) {
        const westFade = smoothstep(10, 28, lonDeg);
        const w = diskWeight(latRad, lonDeg, 45.5) * westFade;
        if (w > 0.01) {
          acc += iodcIr[o4] * w;
          wSum += w;
        }
      }

      const ir = wSum > 0.01 ? Math.max(0, Math.min(255, Math.round(acc / wSum))) : 0;
      const cov = Math.max(0, Math.min(255, Math.round(Math.min(1, wSum) * 255)));
      const anvil = ir > 168 ? Math.min(255, Math.round(((ir - 168) / 87) * 255)) : 0;
      rgbOut[o3] = ir;
      rgbOut[o3 + 1] = cov;
      rgbOut[o3 + 2] = anvil;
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
  const correlateTargets = [
    ...CONFLICT_THEATERS.filter(
      (c) => c.category === "war" || c.category === "armed_conflict" || c.baseStatus === "war" || c.baseStatus === "active",
    ).map((c) => ({
      id: `conflict:${c.id}`,
      name: c.shortName || c.name,
      category: c.baseStatus === "war" ? "Active War Theater" : "Armed Conflict Zone",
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

  let state = {
    status: enabled ? "warming" : "disabled",
    updatedAt: 0,
    resolution: `${RING_W}×${RING_H}`,
    cadenceMin: 10,
    frames: [], // [{ slotId, validUtcIso, url, sources }] oldest -> newest (calibrated 5-sat IR clouds)
    activeSatellites: [],
    firms: {
      status: enabled ? "warming" : "disabled",
      updatedAt: 0,
      totalDetections: 0,
      highConfCount: 0,
      clusterCount: 0,
      categoryCounts: { all: 0, conflict: 0, industrial: 0, mine: 0, wildfire: 0 },
      thermalPoints: [],
      thermalHubAlerts: [],
    },
    orbitsCount: 0,
    orbitsUpdatedAt: 0,
    attributions: SAT_ATTRIBUTIONS,
  };

  let orbitsCache = [];
  let compiledCache = [];
  const blobMemCache = new Map();
  const passesCache = createRequestCache({ ttl: 6 * 3600_000, limit: 160 });
  const stacPreviewUrls = new Map(); // token -> { url, expiresAt }
  const stacPreviewBlobCache = createRequestCache({ ttl: 24 * 3600_000, limit: 48 });
  const globalOpticalInFlight = new Map();

  let ringInFlight = null;
  let backfillRunning = false;
  let orbitsInFlight = null;
  let orbitsBackoffUntil = 0;
  let firmsInFlight = null;
  let lastRingAt = 0;
  let lastOrbitsAt = 0;
  let lastFirmsAt = 0;
  let ringTimer = null;
  let orbitsTimer = null;
  let firmsTimer = null;
  let startRingTimer = null;
  let startFirmsTimer = null;
  let stopped = false;

  const starlinkService = createStarlinkService({
    db,
    eventStore,
    fetcher,
    enabled,
  });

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
      if (blobMemCache.size > 16) {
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
    if (blobMemCache.size > 16) {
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

  function pruneOldRingBlobs(keepSlotIds = []) {
    if (!db) return;
    try {
      const del = db.prepare("DELETE FROM globe_sat_blobs WHERE key = ?");
      if (keepSlotIds.length) {
        const keepKeys = new Set(keepSlotIds.map((id) => `${IR_KEY_PREFIX}${id}`));
        const rows = db
          .prepare("SELECT key FROM globe_sat_blobs WHERE key LIKE 'irring:%' OR key LIKE 'geocolor:%' OR key = 'lightning:latest'")
          .all();
        for (const r of rows) {
          if (!keepKeys.has(r.key)) {
            del.run(r.key);
            blobMemCache.delete(r.key);
          }
        }
      }
      // Keep at most 6 cached VIIRS global daily/night textures
      const optRows = db
        .prepare("SELECT key FROM globe_sat_blobs WHERE key LIKE 'viirs-%' ORDER BY updated_at DESC")
        .all();
      for (const r of optRows.slice(6)) {
        del.run(r.key);
        blobMemCache.delete(r.key);
      }
    } catch {
      // Ignore
    }
  }

  function persistStateSnapshot() {
    if (!eventStore) return;
    eventStore.saveFeedSnapshot(
      "satellites_ir_ring",
      {
        status: state.status,
        updatedAt: state.updatedAt,
        frames: state.frames,
        activeSatellites: state.activeSatellites,
      },
      state.status === "live" ? "live" : "ready",
      state.updatedAt || Date.now(),
    );
  }

  function hydrateFromStore() {
    if (!enabled || !eventStore) return;
    try {
      const snaps = eventStore.loadFeedSnapshots();
      const savedRing = snaps.satellites_ir_ring?.data;
      if (savedRing && Array.isArray(savedRing.frames)) {
        const validFrames = savedRing.frames.filter((fr) =>
          Boolean(loadBlob(`${IR_KEY_PREFIX}${fr.slotId}`)),
        );
        if (validFrames.length) {
          state.frames = validFrames.slice(-MAX_RING_FRAMES);
          state.status = "live";
          state.updatedAt = savedRing.updatedAt || snaps.satellites_ir_ring.fetchedAt || Date.now();
          state.activeSatellites = savedRing.activeSatellites || [];
          lastRingAt = state.updatedAt;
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
        const counts = {
          all: savedFirms.thermalPoints.length,
          conflict: 0,
          industrial: 0,
          mine: 0,
          wildfire: 0,
          ...(savedFirms.categoryCounts || {}),
        };
        if (!savedFirms.categoryCounts?.all && savedFirms.thermalPoints.length) {
          counts.all = savedFirms.thermalPoints.length;
          counts.conflict = savedFirms.thermalPoints.filter((p) => p.kind === "conflict-thermal").length;
          counts.industrial = savedFirms.thermalPoints.filter((p) => p.kind === "industrial-flare").length;
          counts.mine = savedFirms.thermalPoints.filter((p) => p.kind === "mine-thermal").length;
          counts.wildfire =
            counts.all - counts.conflict - counts.industrial - counts.mine;
        }
        state.firms = { ...savedFirms, categoryCounts: counts, status: "live" };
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
      await res.body?.cancel?.();
      throw new Error("Upstream did not return an image");
    }
    const buf = await readResponseBufferCapped(res, MAX_IMAGE_BYTES);
    let pipe = sharp(buf);
    if (resizeW && resizeH) {
      pipe = pipe.resize(resizeW, resizeH, { kernel: sharp.kernel.cubic });
    }
    return pipe.ensureAlpha().raw().toBuffer();
  }

  // Bake one 2K seamless 5-satellite calibrated IR cloud frame at targetSlotMs (null = latest live scan)
  async function bakeIrCloudSlot(targetSlotMs = null) {
    const effectiveMs =
      targetSlotMs ?? Math.floor((Date.now() - 25 * 60_000) / 600_000) * 600_000;
    const slotId = formatSlotId(effectiveMs);
    const isoTime = formatIsoSlot(effectiveMs);
    const iodcSlotMs = Math.floor(effectiveMs / 900_000) * 900_000;
    const gibsTimeParam = targetSlotMs ? `&TIME=${encodeURIComponent(isoTime)}` : "";
    const mtgTimeParam = targetSlotMs ? `&TIME=${encodeURIComponent(isoTime)}` : "";
    const iodcTimeParam = targetSlotMs ? `&TIME=${encodeURIComponent(formatIsoSlot(iodcSlotMs))}` : "";

    const urls = {
      eastHimawari: `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=GOES-East_ABI_Band13_Clean_Infrared,Himawari_AHI_Band13_Clean_Infrared&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=${RING_W}&HEIGHT=${RING_H}&FORMAT=image/png&TRANSPARENT=TRUE${gibsTimeParam}`,
      goesWest: `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=GOES-West_ABI_Band13_Clean_Infrared&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=${RING_W}&HEIGHT=${RING_H}&FORMAT=image/png&TRANSPARENT=TRUE${gibsTimeParam}`,
      mtgIr: `https://view.eumetsat.int/geoserver/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=mtg_fd:ir105_hrfi&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=1024&HEIGHT=512&FORMAT=image/png&TRANSPARENT=TRUE${mtgTimeParam}`,
      iodcIr: `https://view.eumetsat.int/geoserver/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=msg_iodc:ir108&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=1024&HEIGHT=512&FORMAT=image/png&TRANSPARENT=TRUE${iodcTimeParam}`,
    };

    const [ehRes, gwRes, mtgRes, iodcRes] = await Promise.allSettled([
      fetchRawRgba(urls.eastHimawari, { timeoutMs: 14_000 }),
      fetchRawRgba(urls.goesWest, { timeoutMs: 14_000 }),
      fetchRawRgba(urls.mtgIr, { timeoutMs: 14_000, resizeW: RING_W, resizeH: RING_H }),
      fetchRawRgba(urls.iodcIr, { timeoutMs: 14_000, resizeW: RING_W, resizeH: RING_H }),
    ]);

    const eastHimawari = ehRes.status === "fulfilled" ? ehRes.value : null;
    const goesWest = gwRes.status === "fulfilled" ? gwRes.value : null;
    const mtgFes = mtgRes.status === "fulfilled" ? mtgRes.value : null;
    const iodcIr = iodcRes.status === "fulfilled" ? iodcRes.value : null;

    const sources = [];
    if (eastHimawari) sources.push("GOES-19", "Himawari-9");
    if (goesWest) sources.push("GOES-18");
    if (mtgFes) sources.push("MTG-I1");
    if (iodcIr) sources.push("Meteosat-9");

    if (sources.length === 0) {
      throw new Error("All 5 geostationary IR cloud feeds unavailable");
    }

    const rgbOut = compositeGlobalIrCloudRingRgba({
      width: RING_W,
      height: RING_H,
      eastHimawari,
      goesWest,
      mtgFes,
      iodcIr,
    });

    const webpBuf = await sharp(rgbOut, { raw: { width: RING_W, height: RING_H, channels: 3 } })
      .webp({ quality: 86, effort: 3 })
      .toBuffer();

    const now = Date.now();
    saveBlob(`${IR_KEY_PREFIX}${slotId}`, "image/webp", webpBuf, now);
    return {
      slotId,
      validUtcIso: isoTime,
      bakedAt: now,
      sources,
      url: `/api/globe/sat/frame/${encodeURIComponent(slotId)}/ir-clouds`,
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

  async function backfillRecentFrames(latestMs) {
    if (!enabled || stopped || backfillRunning) return;
    backfillRunning = true;
    try {
      const offsetsMin = [100, 80, 60, 40, 20];
      for (const minsAgo of offsetsMin) {
        if (stopped) break;
        const slotMs = Math.floor((latestMs - minsAgo * 60_000) / 600_000) * 600_000;
        const slotId = formatSlotId(slotMs);
        if (
          state.frames.some((f) => f.slotId === slotId) &&
          loadBlob(`${IR_KEY_PREFIX}${slotId}`)
        ) {
          continue;
        }
        try {
          const fr = await bakeIrCloudSlot(slotMs);
          if (stopped) break;
          upsertFrameMeta(fr);
        } catch {
          // Skip individual dropped scan
        }
      }
    } finally {
      backfillRunning = false;
    }
  }

  async function refreshCloudRing({ force = false } = {}) {
    if (!enabled || stopped) return false;
    if (ringInFlight) return ringInFlight;
    if (!force && state.frames.length > 0 && Date.now() - lastRingAt < 8 * 60_000) {
      return true;
    }
    ringInFlight = (async () => {
      try {
        const frame = await bakeIrCloudSlot(null);
        lastRingAt = Date.now();
        upsertFrameMeta(frame);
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

  // Unified single-sensor 2K Global Optical (VIIRS NOAA-21 True Color) & Night Lights (VIIRS DNB) — ZERO seams!
  async function getGlobalOpticalTexture(rawKind, rawDate = "", { strictDate = false } = {}) {
    const kind = String(rawKind || "").toLowerCase();
    if (!["viirs-day", "viirs-night"].includes(kind)) {
      throw Object.assign(new Error("Invalid global satellite optical layer"), { statusCode: 400 });
    }
    const safeDate = normalizeViirsDate(rawDate, { strict: strictDate });
    const prefix = kind === "viirs-day" ? VIIRS_DAY_PREFIX : VIIRS_NIGHT_PREFIX;
    const blobKey = `${prefix}${safeDate}`;

    const cached = loadBlob(blobKey);
    const isToday = safeDate === new Date().toISOString().slice(0, 10);
    if (cached && (!isToday || Date.now() - cached.updatedAt < 45 * 60_000)) {
      return cached;
    }
    if (!enabled) {
      throw Object.assign(new Error("Global optical satellite imagery unavailable offline"), {
        statusCode: 503,
      });
    }
    if (globalOpticalInFlight.has(blobKey)) {
      return globalOpticalInFlight.get(blobKey);
    }

    const promise = (async () => {
      try {
        const layers =
          kind === "viirs-day"
            ? ["VIIRS_NOAA21_CorrectedReflectance_TrueColor", "VIIRS_NOAA20_CorrectedReflectance_TrueColor"]
            : ["VIIRS_NOAA21_DayNightBand", "VIIRS_NOAA20_DayNightBand"];
        const fmt = kind === "viirs-day" ? "image/jpeg" : "image/png";
        let buf = null;
        for (const layer of layers) {
          try {
            const url = `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=${RING_W}&HEIGHT=${RING_H}&FORMAT=${encodeURIComponent(fmt)}&TIME=${encodeURIComponent(safeDate)}`;
            const res = await fetchWithTimeout(url, { timeoutMs: 14_000 });
            const ct = res.headers.get("content-type") || "";
            if (!/image/i.test(ct)) {
              await res.body?.cancel?.();
              continue;
            }
            const raw = await readResponseBufferCapped(res, MAX_IMAGE_BYTES);
            buf = await sharp(raw).webp({ quality: kind === "viirs-day" ? 86 : 84, effort: 3 }).toBuffer();
            break;
          } catch {
            // Try partner spacecraft
          }
        }
        if (!buf) {
          throw Object.assign(new Error("Upstream VIIRS global texture unavailable"), { statusCode: 502 });
        }
        const now = Date.now();
        saveBlob(blobKey, "image/webp", buf, now);
        pruneOldRingBlobs();
        return { mime: "image/webp", buf, updatedAt: now };
      } finally {
        globalOpticalInFlight.delete(blobKey);
      }
    })();

    globalOpticalInFlight.set(blobKey, promise);
    return promise;
  }

  async function refreshOrbits({ force = false } = {}) {
    if (!enabled || stopped) return orbitsCache;
    if (orbitsInFlight) return orbitsInFlight;
    const nowMs = Date.now();
    // Hard anti-ban guard for CelesTrak: never re-query within 2.5h when orbits are already populated,
    // and respect rate-limit backoff windows across both curated & Starlink feeds.
    if (orbitsBackoffUntil > nowMs) return orbitsCache;
    if (orbitsCache.length > 0 && nowMs - lastOrbitsAt < 2.5 * 3600_000) {
      return orbitsCache;
    }
    if (!force && orbitsCache.length > 0 && nowMs - lastOrbitsAt < 5.5 * 3600_000) {
      return orbitsCache;
    }
    orbitsInFlight = (async () => {
      try {
        const groups = ["stations", "weather", "resource"];
        let hitRateLimit = false;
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
          if (r.status === "rejected" && /HTTP (403|429)\b/.test(String(r.reason?.message || ""))) {
            hitRateLimit = true;
            continue;
          }
          if (r.status !== "fulfilled" || !Array.isArray(r.value)) continue;
          for (const omm of r.value) {
            const id = Number(omm?.NORAD_CAT_ID);
            if (CURATED_BY_NORAD.has(id) && !byNorad.has(id)) {
              byNorad.set(id, omm);
            }
          }
        }
        if (hitRateLimit) {
          orbitsBackoffUntil = Date.now() + 2.5 * 3600_000;
        }

        const criticalIds = [25544, 60133, 54743, 60989, 62261, 65053];
        const missingCritical = criticalIds.filter((id) => !byNorad.has(id));
        if (!hitRateLimit && missingCritical.length > 0 && missingCritical.length <= 4) {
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
          eventStore?.saveFeedSnapshot("satellites_gp", { updatedAt: now, entries }, "live", now);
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
          let receivedBytes = 0;
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            receivedBytes += value?.byteLength || 0;
            if (receivedBytes > MAX_FIRMS_BYTES) {
              await reader.cancel().catch(() => {});
              break;
            }
            carry += decoder.decode(value, { stream: true });
            const lines = carry.split(/\r?\n/);
            carry = lines.pop() || "";
            for (const line of lines) acc.ingestLine(line);
          }
          if (carry) acc.ingestLine(carry);
        } else {
          const text = (await res.text()).slice(0, MAX_FIRMS_BYTES);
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

  async function summary({ force = false } = {}) {
    if (!enabled) return { ...state, starlink: starlinkService.peek() };
    if (!lastRingAt && !state.frames.length) hydrateFromStore();

    const tasks = [];
    if (force || state.frames.length === 0) {
      tasks.push(refreshCloudRing({ force }));
    } else if (Date.now() - lastRingAt > 10 * 60_000) {
      refreshCloudRing({ force: false }).catch(() => {});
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
      starlink: starlinkService.peek(),
    };
  }

  async function getStarlink(opts = {}) {
    return starlinkService.getConstellationPayload(opts);
  }

  async function refreshStarlink(opts = {}) {
    return starlinkService.refresh(opts);
  }

  async function getOrbits({ force = false } = {}) {
    if (!enabled) return { status: "disabled", updatedAt: 0, count: 0, entries: [] };
    if (!orbitsCache.length) hydrateFromStore();
    if (force || !orbitsCache.length) {
      await Promise.race([refreshOrbits({ force }), new Promise((r) => setTimeout(r, 7000))]);
    } else if (Date.now() - lastOrbitsAt > 6 * 3600_000) {
      refreshOrbits({ force: false }).catch(() => {});
    }
    return {
      status: orbitsCache.length ? "live" : "warming",
      updatedAt: state.orbitsUpdatedAt,
      count: orbitsCache.length,
      entries: orbitsCache,
    };
  }

  async function getFrameBlob(rawSlot, rawKind, opts = {}) {
    const kind = String(rawKind || "").toLowerCase();
    if (kind === "viirs-day" || kind === "viirs-night") {
      return getGlobalOpticalTexture(kind, opts.date || rawSlot, { strictDate: true });
    }
    if (kind !== "ir-clouds") {
      throw Object.assign(new Error("Invalid satellite frame kind"), { statusCode: 400 });
    }
    const slot = String(rawSlot || "").trim();
    if (slot === "latest") {
      const latest = state.frames.at(-1);
      if (latest) {
        const hit = loadBlob(`${IR_KEY_PREFIX}${latest.slotId}`);
        if (hit) return hit;
      }
      throw Object.assign(new Error("Latest IR cloud frame not ready"), { statusCode: 404 });
    }
    if (!/^\d{8}T\d{4}Z$/.test(slot)) {
      throw Object.assign(new Error("Invalid satellite slot id"), { statusCode: 400 });
    }
    const hit = loadBlob(`${IR_KEY_PREFIX}${slot}`);
    if (hit) return hit;
    throw Object.assign(new Error("Satellite IR cloud frame not found"), { statusCode: 404 });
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
      return {
        previewUrl: `/api/globe/sat/stac-preview/${token}`,
        fullPreviewUrl: `/api/globe/sat/stac-preview/${token}?size=full`,
      };
    } catch {
      return null;
    }
  }

  async function getStacPreview(rawToken, { size = "thumb" } = {}) {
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
    const isFull = size === "full";
    const maxDim = isFull ? 1080 : 480;
    return stacPreviewBlobCache(`${token}:${isFull ? "full" : "thumb"}`, async () => {
      const res = await fetchWithTimeout(entry.url, { timeoutMs: 11_000 });
      const ct = res.headers.get("content-type") || "image/jpeg";
      if (!/image/i.test(ct)) {
        await res.body?.cancel?.();
        throw Object.assign(new Error("Upstream preview is not an image"), { statusCode: 502 });
      }
      const raw = await readResponseBufferCapped(res, MAX_IMAGE_BYTES);
      const buf = await sharp(raw)
        .resize({ width: maxDim, height: maxDim, fit: "inside", withoutEnlargement: true })
        .webp({ quality: isFull ? 88 : 82 })
        .toBuffer();
      return { buf, mime: "image/webp" };
    });
  }

  async function getLocationPasses(rawLat, rawLon) {
    const lat = Number(rawLat);
    const lon = Number(rawLon);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      throw Object.assign(new Error("Invalid coordinates"), { statusCode: 400 });
    }
    const rLat = Number(lat.toFixed(2));
    const rLon = Number(lon.toFixed(2));
    const cellKey = `${Math.round(rLat * 5)}:${Math.round(rLon * 5)}`;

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

        const bestS2 =
          s2List.find((f) => Number(f.properties?.["eo:cloud_cover"]) <= 35) || s2List[0] || null;
        const bestS1 = s1List[0] || null;

        const formatScene = (f, kind) => {
          if (!f) return null;
          const p = f.properties || {};
          const previewHref =
            f.assets?.rendered_preview?.href ||
            f.assets?.thumbnail?.href ||
            f.assets?.overview?.href ||
            null;
          const tokens = registerStacPreviewToken(previewHref);
          const sceneBbox =
            Array.isArray(f.bbox) && f.bbox.length >= 4
              ? f.bbox.slice(0, 4).map((v) => Number(Number(v).toFixed(4)))
              : null;
          return {
            id: f.id,
            collection: f.collection,
            kind,
            platform: String(
              p.platform || (kind === "sar" ? "Sentinel-1" : "Sentinel-2"),
            ).toUpperCase(),
            datetime: p.datetime || null,
            cloudCoverPct: Number.isFinite(Number(p["eo:cloud_cover"]))
              ? Number(Number(p["eo:cloud_cover"]).toFixed(1))
              : null,
            sunElevationDeg: Number.isFinite(Number(p["view:sun_elevation"]))
              ? Number(Number(p["view:sun_elevation"]).toFixed(1))
              : null,
            mgrsTile: p["mgrs:utm_zone"]
              ? `${p["mgrs:utm_zone"]}${p["mgrs:latitude_band"] || ""}${p["mgrs:grid_square"] || ""}`
              : typeof p["grid:code"] === "string"
                ? p["grid:code"].replace(/^MGRS-/i, "")
                : null,
            orbitState: p["sat:orbit_state"] || null,
            relativeOrbit: p["sat:relative_orbit"] || null,
            polarizations: Array.isArray(p["sar:polarizations"]) ? p["sar:polarizations"] : null,
            instrumentMode: p["sar:instrument_mode"] || null,
            bbox: sceneBbox,
            resolution: kind === "sar" ? "10 m C-Band SAR" : "10 m Multispectral",
            previewUrl: tokens?.previewUrl || null,
            fullPreviewUrl: tokens?.fullPreviewUrl || null,
            _rawPreviewHref: tokens ? previewHref : null,
          };
        };

        return {
          optical: formatScene(bestS2, "optical"),
          sar: formatScene(bestS1, "sar"),
          opticalCount: s2List.length,
          sarCount: s1List.length,
          scannedScenes: feats.length,
        };
      } catch {
        return { optical: null, sar: null, opticalCount: 0, sarCount: 0, scannedScenes: 0 };
      }
    });

    // Re-touch STAC preview tokens on cache hits and strip internal href before sending to client
    const sanitizeScene = (sc) => {
      if (!sc) return null;
      if (sc._rawPreviewHref) registerStacPreviewToken(sc._rawPreviewHref);
      const out = { ...sc };
      delete out._rawPreviewHref;
      return out;
    };

    const optical = sanitizeScene(stacData.optical);
    const sar = sanitizeScene(stacData.sar);

    return {
      live: Boolean(optical || sar || nextOverpasses.length),
      lat: rLat,
      lon: rLon,
      region: classifyGlobalRegion(rLat, rLon),
      optical,
      sar,
      opticalCount: stacData.opticalCount || 0,
      sarCount: stacData.sarCount || 0,
      scannedScenes: stacData.scannedScenes || 0,
      nearbyThermal,
      nextOverpasses,
    };
  }

  function start() {
    if (!enabled) return;
    stopped = false;
    hydrateFromStore();

    if (!state.frames.length || Date.now() - lastRingAt > 10 * 60_000) {
      clearTimeout(startRingTimer);
      startRingTimer = setTimeout(() => {
        startRingTimer = null;
        if (!stopped) refreshCloudRing({ force: false }).catch(() => {});
      }, 2200);
      startRingTimer.unref?.();
    }
    if (!orbitsCache.length || Date.now() - lastOrbitsAt > 6 * 3600_000) {
      refreshOrbits({ force: false }).catch(() => {});
    }
    if (!state.firms.thermalPoints.length || Date.now() - lastFirmsAt > 45 * 60_000) {
      clearTimeout(startFirmsTimer);
      startFirmsTimer = setTimeout(() => {
        startFirmsTimer = null;
        if (!stopped) refreshFirms({ force: false }).catch(() => {});
      }, 3800);
      startFirmsTimer.unref?.();
    }

    if (!ringTimer) {
      ringTimer = setInterval(() => {
        refreshCloudRing({ force: false }).catch(() => {});
      }, 10 * 60_000);
      ringTimer.unref?.();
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
    starlinkService.start();
  }

  function stop() {
    stopped = true;
    starlinkService.stop();
    clearTimeout(startRingTimer);
    clearTimeout(startFirmsTimer);
    startRingTimer = null;
    startFirmsTimer = null;
    for (const t of [ringTimer, orbitsTimer, firmsTimer]) {
      if (t) clearInterval(t);
    }
    ringTimer = null;
    orbitsTimer = null;
    firmsTimer = null;
  }

  return {
    summary,
    getOrbits,
    getStarlink,
    refreshStarlink,
    getFrameBlob,
    getGlobalOpticalTexture,
    getLocationPasses,
    getStacPreview,
    refreshCloudRing,
    refreshOrbits,
    refreshFirms,
    peek: () => ({ ...state, starlink: starlinkService.peek() }),
    start,
    stop,
  };
}
