// Resilient 4-Tier Starlink Constellation Data Service
// Tier 1 (Primary): CelesTrak Supplemental GP CSV (SpaceX onboard GNSS ephemeris fit, ~0.16km RMS)
// Tier 2 (Fallback #1): CelesTrak 18 SDS GP CSV (independent USSF tracking pipeline)
// Tier 3 (Optional Fallback #2): Space-Track.org GP OMM JSON (via SPACETRACK_IDENTITY / SPACETRACK_PASSWORD)
// Tier 4 (Continuity Floor): Pre-compressed Brotli blob in SQLite (globe_sat_blobs) — survives restarts & multi-day outages
// Optional Enrichment: SpaceX Public Ephemeris MANIFEST.txt (71 KB, ETag-cached) for Operational status tagging
//
// Hardened for 768 MB Docker containers & strict CelesTrak IP-ban prevention:
// - Streams CSV line-by-line with hard byte caps (zero giant double-string heap spikes)
// - Persists cooldowns & per-tier backoff windows in SQLite (restarts / ?refresh=1 cannot hammer upstreams)
// - Keeps < 0.6 MB compressed buffers in RAM (no 11k JS object array retained on server heap)

import crypto from "node:crypto";
import zlib from "node:zlib";
import {
  STARLINK_ATTRIBUTIONS,
  STARLINK_GATEWAYS,
  createStarlink3leAccumulator,
  createStarlinkCsvAccumulator,
  normalizeStarlinkOmmToTuple,
  parseStarlinkManifest,
  summarizeStarlinkTuples,
} from "../../src/domain/globe-starlink.js";

const UA = "(Reentry-Global-Intelligence/4.0, ops@reentry.app)";
const BLOB_KEY_BR = "starlink:latest:json.br";
const SYNC_SNAPSHOT_SLOT = "starlink_sync_state";

const URL_CELESTRAK_SUPGP =
  "https://celestrak.org/NORAD/elements/supplemental/sup-gp.php?FILE=starlink&FORMAT=csv";
const URL_CELESTRAK_GP =
  "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=csv";
const URL_SPACEX_MANIFEST =
  "https://www.starlink.com/public-files/ephemerides/MANIFEST.txt";
const URL_SPACETRACK_LOGIN = "https://www.space-track.org/ajaxauth/login";
const URL_SPACETRACK_LOGOUT = "https://www.space-track.org/ajaxauth/logout";
const URL_SPACETRACK_GP =
  "https://www.space-track.org/basicspacedata/query/class/gp/DECAY_DATE/null-val/OBJECT_NAME/STARLINK~/orderby/NORAD_CAT_ID%20asc/format/json";
const URL_HF_MIRROR_TLE =
  "https://huggingface.co/datasets/juliensimon/starlink-tle-latest/resolve/main/data/starlink.tle";

const MAX_CSV_BYTES = 10 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 3 * 1024 * 1024; // ~825 KB uncompressed (~72 KB brotli)
const MAX_SPACETRACK_BYTES = 28 * 1024 * 1024;
const MAX_MIRROR_BYTES = 8 * 1024 * 1024;

const DEFAULT_REFRESH_INTERVAL_MS = 6.5 * 3600_000; // ~3–4×/day matching CelesTrak/SpaceX update cadence
const DEFAULT_MIN_COOLDOWN_MS = 3 * 3600_000; // Hard floor preventing CelesTrak 2h IP blocks even on ?refresh=1
const BACKOFF_RATELIMIT_MS = 4 * 3600_000; // 4h cooldown on 403/429 or truncated anti-abuse text
const BACKOFF_TRANSIENT_MS = 35 * 60_000; // 35m cooldown on 5xx / timeout
const BACKOFF_SPACETRACK_MIN_MS = 65 * 60_000; // Respect Space-Track <= 1 GP query/hour rule
const STALE_AFTER_MS = 18 * 3600_000; // Mark chip as cached/stale if older than 18h
const MANIFEST_REFRESH_MS = 7 * 3600_000;

const SOURCE_LABELS = {
  "celestrak-supgp": "CelesTrak SupGP (SpaceX-E)",
  "celestrak-gp": "CelesTrak 18 SDS GP",
  "spacetrack-gp": "USSPACECOM / Space-Track GP",
  "hf-starlink-mirror": "Daily Open Starlink Mirror",
};

function extractSessionCookie(res) {
  let raw = [];
  if (typeof res.headers?.getSetCookie === "function") {
    raw = res.headers.getSetCookie();
  } else {
    const single = res.headers?.get?.("set-cookie");
    if (single) raw = [single];
  }
  const pairs = [];
  for (const h of raw) {
    const first = String(h || "").split(";")[0]?.trim();
    if (first && first.includes("=")) pairs.push(first);
  }
  return pairs.join("; ");
}

async function streamTextLinesCapped(res, maxBytes, onLine) {
  const cl = Number(res.headers.get("content-length") || 0);
  if (cl > maxBytes) {
    await res.body?.cancel?.();
    throw new Error(`Upstream Starlink payload exceeds ${maxBytes} bytes`);
  }
  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let carry = "";
    let received = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      received += value?.byteLength || 0;
      if (received > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`Upstream Starlink stream exceeded ${maxBytes} bytes`);
      }
      carry += decoder.decode(value, { stream: true });
      const lines = carry.split(/\r?\n/);
      carry = lines.pop() || "";
      for (let i = 0; i < lines.length; i++) onLine(lines[i]);
    }
    carry += decoder.decode();
    if (carry) onLine(carry);
  } else {
    const text = await res.text();
    if (Buffer.byteLength(text) > maxBytes) {
      throw new Error(`Upstream Starlink text exceeded ${maxBytes} bytes`);
    }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) onLine(lines[i]);
  }
}

async function readTextCapped(res, maxBytes) {
  const cl = Number(res.headers.get("content-length") || 0);
  if (cl > maxBytes) {
    await res.body?.cancel?.();
    throw new Error(`Upstream payload exceeds ${maxBytes} bytes`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) {
    throw new Error(`Upstream payload exceeds ${maxBytes} bytes`);
  }
  return buf.toString("utf8");
}

export function createStarlinkService({
  db = null,
  eventStore = null,
  fetcher = fetch,
  enabled = true,
  spacetrackIdentity = process.env.SPACETRACK_IDENTITY || "",
  spacetrackPassword = process.env.SPACETRACK_PASSWORD || "",
  minValidCount = 500,
  minUpstreamCooldownMs = DEFAULT_MIN_COOLDOWN_MS,
  refreshIntervalMs = DEFAULT_REFRESH_INTERVAL_MS,
  now = Date.now,
} = {}) {
  let syncState = {
    status: enabled ? "idle" : "disabled",
    source: null,
    sourceLabel: null,
    dataSource: null,
    meanRmsKm: null,
    updatedAt: 0,
    lastAttemptAt: 0,
    latestEpoch: null,
    etag: null,
    manifestCount: 0,
    manifestUpdatedAt: 0,
    manifestEtag: null,
    stats: {
      total: 0,
      dtc: 0,
      operational: 0,
      raising: 0,
      sixDigitNorad: 0,
      core53: 0,
      gen43: 0,
      high70: 0,
      polar97: 0,
      polar: 0,
      low33: 0,
      other: 0,
      latestEpoch: null,
    },
    tierBackoffUntil: {
      "celestrak-supgp": 0,
      "celestrak-gp": 0,
      "spacetrack-gp": 0,
      "hf-starlink-mirror": 0,
    },
    lastError: null,
  };

  let cachedBr = null;
  let cachedGz = null;
  let hydrated = false;
  let inFlight = null;
  let timer = null;
  let stopped = false;

  function persistSyncState() {
    if (!eventStore) return;
    eventStore.saveFeedSnapshot(
      SYNC_SNAPSHOT_SLOT,
      syncState,
      syncState.updatedAt > 0 ? "live" : "warming",
      syncState.updatedAt || now(),
    );
  }

  function loadBrBlob() {
    if (cachedBr) return cachedBr;
    if (!db) return null;
    try {
      const row = db
        .prepare("SELECT bytes, updated_at FROM globe_sat_blobs WHERE key = ?")
        .get(BLOB_KEY_BR);
      if (!row?.bytes) return null;
      cachedBr = Buffer.from(row.bytes);
      return cachedBr;
    } catch {
      return null;
    }
  }

  function saveBrBlob(brBuf, ts) {
    cachedBr = brBuf;
    cachedGz = null; // lazily rebuilt only when a gzip-only client asks
    if (!db) return;
    try {
      db.prepare(
        `INSERT INTO globe_sat_blobs(key, mime, bytes, updated_at)
         VALUES(?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           mime=excluded.mime,
           bytes=excluded.bytes,
           updated_at=excluded.updated_at`,
      ).run(BLOB_KEY_BR, "application/json", brBuf, ts);
    } catch {
      // Non-fatal SQLite persistence miss
    }
  }

  function hydrateFromStore() {
    if (hydrated) return;
    hydrated = true;
    if (!enabled) return;
    try {
      const snaps = eventStore?.loadFeedSnapshots?.() || {};
      const saved = snaps[SYNC_SNAPSHOT_SLOT]?.data;
      if (saved && typeof saved === "object") {
        syncState = {
          ...syncState,
          ...saved,
          stats: { ...syncState.stats, ...(saved.stats || {}) },
          tierBackoffUntil: {
            ...syncState.tierBackoffUntil,
            ...(saved.tierBackoffUntil || {}),
          },
        };
      }
      const br = loadBrBlob();
      if (br && syncState.stats.total > 0) {
        syncState.status = "live";
      } else if (!br && syncState.updatedAt > 0) {
        // Metadata existed without blob -> reset updatedAt so next load fetches cleanly
        syncState.updatedAt = 0;
        syncState.status = "idle";
      }
    } catch {
      // Fresh fetch will hydrate cleanly
    }
  }

  function buildMetaSummary() {
    const t = now();
    const hasData = Boolean(loadBrBlob()) && (syncState.stats?.total || 0) > 0;
    const ageMs = syncState.updatedAt > 0 ? Math.max(0, t - syncState.updatedAt) : null;
    const stale = hasData && ageMs !== null && ageMs > STALE_AFTER_MS;
    return {
      status: !enabled ? "disabled" : hasData ? (stale ? "stale" : "live") : syncState.status,
      source: syncState.source,
      sourceLabel: syncState.sourceLabel,
      dataSource: syncState.dataSource,
      meanRmsKm: syncState.meanRmsKm,
      updatedAt: syncState.updatedAt,
      ageHours: ageMs !== null ? Number((ageMs / 3600_000).toFixed(1)) : null,
      stale,
      latestEpoch: syncState.latestEpoch,
      etag: syncState.etag,
      manifestCount: syncState.manifestCount,
      gatewaysCount: STARLINK_GATEWAYS.length,
      spacetrackConfigured: Boolean(spacetrackIdentity && spacetrackPassword),
      stats: syncState.stats,
      attributions: STARLINK_ATTRIBUTIONS,
    };
  }

  async function fetchSpaceXManifest() {
    const t = now();
    if (syncState.manifestCount > 0 && t - syncState.manifestUpdatedAt < MANIFEST_REFRESH_MS) {
      return null; // Keep last status optional; fresh manifest only needed when ingesting
    }
    try {
      const headers = { "User-Agent": UA };
      if (syncState.manifestEtag) headers["If-None-Match"] = syncState.manifestEtag;
      const res = await fetcher(URL_SPACEX_MANIFEST, {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 304) {
        await res.body?.cancel?.();
        syncState.manifestUpdatedAt = t;
        return null;
      }
      if (!res.ok) {
        await res.body?.cancel?.();
        return null;
      }
      const text = await readTextCapped(res, MAX_MANIFEST_BYTES);
      const map = parseStarlinkManifest(text);
      if (map.size > 0) {
        syncState.manifestCount = map.size;
        syncState.manifestUpdatedAt = t;
        syncState.manifestEtag = res.headers.get("etag") || syncState.manifestEtag;
        return map;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function fetchCelesTrakTier(tierId, url, manifestMap) {
    const res = await fetcher(url, {
      headers: {
        "User-Agent": UA,
        Accept: "text/csv, text/plain;q=0.9, */*;q=0.5",
      },
      signal: AbortSignal.timeout(18_000),
    });
    if (res.status === 403 || res.status === 429) {
      await res.body?.cancel?.();
      throw Object.assign(new Error(`${tierId} rate-limited (HTTP ${res.status})`), {
        rateLimited: true,
        status: res.status,
      });
    }
    if (!res.ok) {
      await res.body?.cancel?.();
      throw Object.assign(new Error(`${tierId} HTTP ${res.status}`), { status: res.status });
    }
    const acc = createStarlinkCsvAccumulator(manifestMap);
    await streamTextLinesCapped(res, MAX_CSV_BYTES, (line) => acc.ingestLine(line));
    const parsed = acc.finalize();
    if (parsed.tuples.length < minValidCount) {
      // CelesTrak sometimes serves a short 200 plain-text block/throttle notice
      throw Object.assign(
        new Error(`${tierId} returned only ${parsed.tuples.length} valid Starlink rows`),
        { rateLimited: parsed.tuples.length === 0 },
      );
    }
    return parsed;
  }

  async function fetchSpaceTrackTier(manifestMap) {
    if (!spacetrackIdentity || !spacetrackPassword) {
      throw new Error("Space-Track credentials not configured");
    }
    const body = new URLSearchParams({
      identity: spacetrackIdentity,
      password: spacetrackPassword,
    });
    const loginRes = await fetcher(URL_SPACETRACK_LOGIN, {
      method: "POST",
      headers: {
        "User-Agent": UA,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      signal: AbortSignal.timeout(14_000),
    });
    if (!loginRes.ok) {
      await loginRes.body?.cancel?.();
      throw Object.assign(new Error(`Space-Track login failed (HTTP ${loginRes.status})`), {
        rateLimited: loginRes.status === 429 || loginRes.status === 403,
      });
    }
    const cookie = extractSessionCookie(loginRes);
    await loginRes.body?.cancel?.();
    if (!cookie) {
      throw new Error("Space-Track login did not return a session cookie");
    }

    try {
      const gpRes = await fetcher(URL_SPACETRACK_GP, {
        headers: {
          "User-Agent": UA,
          Cookie: cookie,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(24_000),
      });
      if (gpRes.status === 429 || gpRes.status === 403) {
        await gpRes.body?.cancel?.();
        throw Object.assign(new Error(`Space-Track rate-limited (HTTP ${gpRes.status})`), {
          rateLimited: true,
        });
      }
      if (!gpRes.ok) {
        await gpRes.body?.cancel?.();
        throw new Error(`Space-Track GP HTTP ${gpRes.status}`);
      }
      const rawText = await readTextCapped(gpRes, MAX_SPACETRACK_BYTES);
      const arr = JSON.parse(rawText);
      if (!Array.isArray(arr)) throw new Error("Space-Track GP payload is not a JSON array");
      const byNorad = new Map();
      for (let i = 0; i < arr.length; i++) {
        const tuple = normalizeStarlinkOmmToTuple(arr[i], manifestMap);
        if (tuple && !byNorad.has(tuple[0])) byNorad.set(tuple[0], tuple);
      }
      const tuples = [...byNorad.values()];
      if (tuples.length < minValidCount) {
        throw new Error(`Space-Track GP returned only ${tuples.length} valid Starlink rows`);
      }
      return {
        tuples,
        totalRows: arr.length,
        stats: summarizeStarlinkTuples(tuples),
        dataSource: "18-SDS-SPACETRACK",
        meanRmsKm: null,
      };
    } finally {
      fetcher(URL_SPACETRACK_LOGOUT, {
        headers: { "User-Agent": UA, Cookie: cookie },
        signal: AbortSignal.timeout(4000),
      })
        .then((r) => r.body?.cancel?.())
        .catch(() => {});
    }
  }

  async function fetchHfMirrorTier(manifestMap) {
    const res = await fetcher(URL_HF_MIRROR_TLE, {
      headers: {
        "User-Agent": UA,
        Accept: "text/plain, */*;q=0.5",
      },
      signal: AbortSignal.timeout(18_000),
    });
    if (!res.ok) {
      await res.body?.cancel?.();
      throw Object.assign(new Error(`hf-starlink-mirror HTTP ${res.status}`), {
        rateLimited: res.status === 429,
        status: res.status,
      });
    }
    const acc = createStarlink3leAccumulator(manifestMap);
    await streamTextLinesCapped(res, MAX_MIRROR_BYTES, (line) => acc.ingestLine(line));
    const parsed = acc.finalize();
    if (parsed.tuples.length < minValidCount) {
      throw new Error(`hf-starlink-mirror returned only ${parsed.tuples.length} valid Starlink rows`);
    }
    return parsed;
  }

  function commitIngestedPayload(tierId, parsed) {
    const t = now();
    const payloadObj = {
      status: "live",
      source: tierId,
      sourceLabel: SOURCE_LABELS[tierId] || tierId,
      dataSource: parsed.dataSource || (tierId === "celestrak-supgp" ? "SpaceX-E" : "18-SDS"),
      meanRmsKm: parsed.meanRmsKm ?? null,
      updatedAt: t,
      latestEpoch: parsed.stats.latestEpoch || null,
      manifestCount: syncState.manifestCount || 0,
      stats: parsed.stats,
      tuples: parsed.tuples,
    };
    const jsonBuf = Buffer.from(JSON.stringify(payloadObj));
    const brBuf = zlib.brotliCompressSync(jsonBuf, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 },
    });
    const etag = `W/"sl-${crypto.createHash("sha256").update(brBuf).digest("hex").slice(0, 14)}"`;

    saveBrBlob(brBuf, t);
    syncState = {
      ...syncState,
      status: "live",
      source: tierId,
      sourceLabel: payloadObj.sourceLabel,
      dataSource: payloadObj.dataSource,
      meanRmsKm: payloadObj.meanRmsKm,
      updatedAt: t,
      lastAttemptAt: t,
      latestEpoch: payloadObj.latestEpoch,
      etag,
      stats: parsed.stats,
      lastError: null,
    };
    if (tierId === "spacetrack-gp") {
      syncState.tierBackoffUntil["spacetrack-gp"] = Math.max(
        syncState.tierBackoffUntil["spacetrack-gp"] || 0,
        t + BACKOFF_SPACETRACK_MIN_MS,
      );
    }
    persistSyncState();
    return true;
  }

  async function refresh({ force = false } = {}) {
    if (!enabled || stopped) return false;
    hydrateFromStore();
    if (inFlight) return inFlight;

    const t = now();
    const hasBlob = Boolean(loadBrBlob()) && (syncState.stats?.total || 0) > 0;

    // Hard anti-ban guard: NEVER re-query upstreams within minUpstreamCooldownMs if we already have data
    if (hasBlob && syncState.updatedAt > 0) {
      const elapsed = t - syncState.updatedAt;
      if (elapsed < minUpstreamCooldownMs) return true;
      if (!force && elapsed < refreshIntervalMs) return true;
    } else if (syncState.lastAttemptAt > 0 && t - syncState.lastAttemptAt < 15_000) {
      return hasBlob;
    }

    inFlight = (async () => {
      syncState.lastAttemptAt = now();
      if (!hasBlob) syncState.status = "warming";
      try {
        // Optional SpaceX manifest enrichment (71 KB, ETag-cached, non-fatal)
        const manifestMap = await fetchSpaceXManifest();

        const tiers = [
          {
            id: "celestrak-supgp",
            run: () => fetchCelesTrakTier("celestrak-supgp", URL_CELESTRAK_SUPGP, manifestMap),
          },
          {
            id: "celestrak-gp",
            run: () => fetchCelesTrakTier("celestrak-gp", URL_CELESTRAK_GP, manifestMap),
          },
        ];
        if (spacetrackIdentity && spacetrackPassword) {
          tiers.push({
            id: "spacetrack-gp",
            run: () => fetchSpaceTrackTier(manifestMap),
          });
        }
        tiers.push({
          id: "hf-starlink-mirror",
          run: () => fetchHfMirrorTier(manifestMap),
        });

        let lastErr = null;
        for (const tier of tiers) {
          if (stopped) break;
          const nowMs = now();
          if ((syncState.tierBackoffUntil[tier.id] || 0) > nowMs) {
            continue;
          }
          try {
            const parsed = await tier.run();
            if (stopped) return false;
            return commitIngestedPayload(tier.id, parsed);
          } catch (err) {
            lastErr = err;
            const penalty = err?.rateLimited
              ? BACKOFF_RATELIMIT_MS
              : tier.id === "spacetrack-gp"
                ? BACKOFF_SPACETRACK_MIN_MS
                : BACKOFF_TRANSIENT_MS;
            syncState.tierBackoffUntil[tier.id] = now() + penalty;
          }
        }

        syncState.lastError = lastErr?.message || "All Starlink upstream tiers unavailable or in cooldown";
        if (!hasBlob) {
          syncState.status = "offline";
        }
        persistSyncState();
        return hasBlob;
      } finally {
        inFlight = null;
      }
    })();

    return inFlight;
  }

  async function getConstellationPayload({ force = false, acceptEncoding = "" } = {}) {
    if (!enabled) {
      const body = Buffer.from(
        JSON.stringify({
          status: "disabled",
          source: null,
          sourceLabel: null,
          updatedAt: 0,
          stats: syncState.stats,
          tuples: [],
          attributions: STARLINK_ATTRIBUTIONS,
        }),
      );
      return { buf: body, encoding: null, etag: 'W/"sl-disabled"', meta: buildMetaSummary() };
    }

    hydrateFromStore();
    let brBuf = loadBrBlob();

    if (!brBuf) {
      await Promise.race([
        refresh({ force: true }),
        new Promise((r) => setTimeout(r, 14_000)),
      ]);
      brBuf = loadBrBlob();
    } else if (force || now() - syncState.updatedAt > refreshIntervalMs) {
      refresh({ force }).catch(() => {});
    }

    const meta = buildMetaSummary();
    if (!brBuf) {
      const body = Buffer.from(
        JSON.stringify({
          ...meta,
          tuples: [],
        }),
      );
      return { buf: body, encoding: null, etag: 'W/"sl-warming"', meta };
    }

    const ae = String(acceptEncoding || "").toLowerCase();
    const etag = syncState.etag || `W/"sl-${syncState.updatedAt}"`;
    if (ae.includes("br")) {
      return { buf: brBuf, encoding: "br", etag, meta };
    }
    if (ae.includes("gzip")) {
      if (!cachedGz) {
        const plain = zlib.brotliDecompressSync(brBuf);
        cachedGz = zlib.gzipSync(plain, { level: 6 });
      }
      return { buf: cachedGz, encoding: "gzip", etag, meta };
    }
    return {
      buf: zlib.brotliDecompressSync(brBuf),
      encoding: null,
      etag,
      meta,
    };
  }

  function start() {
    if (!enabled) return;
    stopped = false;
    hydrateFromStore();
    // Do NOT eagerly fetch Starlink on server boot unless already persisted & due for scheduled refresh,
    // keeping startup lightweight and zero-hit for deployments where Starlink mode hasn't been opened yet.
    const scheduleNext = () => {
      if (stopped) return;
      const jitterMs = Math.floor(Math.random() * 12 * 60_000);
      timer = setTimeout(() => {
        timer = null;
        if (stopped) return;
        if (loadBrBlob() && now() - syncState.updatedAt >= refreshIntervalMs) {
          refresh({ force: false }).catch(() => {});
        }
        scheduleNext();
      }, refreshIntervalMs + jitterMs);
      timer.unref?.();
    };
    scheduleNext();
  }

  function stop() {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  return {
    refresh,
    getConstellationPayload,
    peek: () => {
      hydrateFromStore();
      return buildMetaSummary();
    },
    start,
    stop,
  };
}
