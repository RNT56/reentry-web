// Durable SQLite 90-day Multi-INT Event Store, Feed Snapshot Warm-Boot Cache,
// and per-user "New Since Last Visit" tracking for the Global Intelligence Globe.

import { CONFLICT_CLASSIFIER_VERSION } from "../../src/domain/globe-conflict-classifier.js";

const RETENTION_MS = 90 * 86_400_000;

export function createGlobeEventStore(db, userDb = db) {
  if (!db) {
    return {
      loadFeedSnapshots: () => ({}),
      saveFeedSnapshot: () => {},
      recordEvents: () => {},
      purgeLegacyConflictEvents: () => 0,
      countHistory: () => 0,
      queryHistory: () => ({ events: [], buckets: [], total: 0 }),
      queryFiltered: () => ({ events: [], total: 0 }),
      touchUserVisit: () => ({ previousVisitAt: 0, now: Date.now() }),
      peekUserVisit: () => 0,
    };
  }

  let lastPruneAt = 0;
  let cachedSnapshots = null;

  function loadFeedSnapshots() {
    if (cachedSnapshots) return cachedSnapshots;
    try {
      const rows = db
        .prepare("SELECT slot, payload, fetched_at, status FROM globe_feed_snapshots")
        .all();
      const out = {};
      for (const row of rows) {
        try {
          out[row.slot] = {
            data: JSON.parse(row.payload),
            fetchedAt: row.fetched_at,
            status: row.status,
          };
        } catch {
          // Skip malformed cached slot
        }
      }
      cachedSnapshots = out;
      return out;
    } catch {
      return {};
    }
  }

  function saveFeedSnapshot(slot, data, status = "live", fetchedAt = Date.now()) {
    if (cachedSnapshots) {
      cachedSnapshots[slot] = { data, fetchedAt, status };
    }
    try {
      const payload = JSON.stringify(data);
      db.prepare(
        `INSERT INTO globe_feed_snapshots(slot, payload, fetched_at, status)
         VALUES(?, ?, ?, ?)
         ON CONFLICT(slot) DO UPDATE SET
           payload=excluded.payload,
           fetched_at=excluded.fetched_at,
           status=excluded.status`,
      ).run(slot, payload, fetchedAt, status);
    } catch {
      // Non-fatal persistence miss
    }
  }

  function compactEventPayload(ev) {
    if (!ev || typeof ev !== "object") return "{}";
    if (!("involvedNations" in ev) && !("belligerents" in ev) && !("corridorWaypoints" in ev)) {
      return JSON.stringify(ev);
    }
    const copy = { ...ev };
    delete copy.involvedNations;
    delete copy.belligerents;
    delete copy.corridorWaypoints;
    return JSON.stringify(copy);
  }

  function recordEvents(events = []) {
    if (!Array.isArray(events) || !events.length) return;
    const now = Date.now();
    let inTx = false;
    try {
      const stmt = db.prepare(
        `INSERT INTO globe_events(id, kind, int_type, severity, title, lat, lon, node_id, symbol, published_at, seen_at, payload)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           severity=excluded.severity,
           title=excluded.title,
           symbol=COALESCE(excluded.symbol, globe_events.symbol),
           node_id=COALESCE(excluded.node_id, globe_events.node_id),
           seen_at=excluded.seen_at,
           payload=excluded.payload`,
      );
      db.exec("BEGIN IMMEDIATE");
      inTx = true;
      for (const ev of events) {
        const lat = Number(ev?.lat);
        const lon = Number(ev?.lon);
        if (
          !ev?.id ||
          !Number.isFinite(lat) ||
          !Number.isFinite(lon) ||
          Math.abs(lat) > 90 ||
          Math.abs(lon) > 180
        )
          continue;
        stmt.run(
          String(ev.id).slice(0, 140),
          String(ev.type || ev.kind || "signal").slice(0, 40),
          String(ev.intType || "OSINT").slice(0, 24),
          String(ev.severity || "normal").slice(0, 24),
          String(ev.name || ev.headline || "Signal").slice(0, 240),
          lat,
          lon,
          ev.nodeId ? String(ev.nodeId).slice(0, 64) : null,
          ev.symbol ? String(ev.symbol).trim().toUpperCase().slice(0, 40) : null,
          Number.isFinite(ev.publishedAt) ? ev.publishedAt : now,
          now,
          compactEventPayload(ev),
        );
      }
      if (now - lastPruneAt > 3_600_000) {
        lastPruneAt = now;
        db.prepare("DELETE FROM globe_events WHERE published_at < ?").run(
          now - RETENTION_MS,
        );
      }
      db.exec("COMMIT");
      inTx = false;
    } catch {
      if (inTx) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // Ignore rollback failure
        }
      }
      // Keep live ingestion resilient even if SQLite is busy
    }
  }

  function countHistory() {
    try {
      return db.prepare("SELECT COUNT(*) AS n FROM globe_events").get()?.n || 0;
    } catch {
      return 0;
    }
  }

  function queryHistory({ sinceMs, untilMs = Date.now(), limit = 240 } = {}) {
    const start = Number.isFinite(sinceMs)
      ? sinceMs
      : Date.now() - 30 * 86_400_000;
    const end = Number.isFinite(untilMs) ? untilMs : Date.now();
    try {
      // Apply the same coverage and classifier rules before both aggregation and pagination.
      const windowFilter = `published_at >= ? AND published_at <= ? AND (
        kind != 'conflict-event' OR CASE WHEN json_valid(payload)
        THEN CAST(json_extract(payload, '$.classifierVersion') AS INTEGER) >= ? ELSE 0 END)`;
      const params = [start, end, CONFLICT_CLASSIFIER_VERSION];
      const rows = db.prepare(
        `SELECT id, kind, int_type, severity, title, lat, lon, node_id, symbol, published_at, payload
         FROM globe_events WHERE ${windowFilter}
         ORDER BY published_at DESC, id LIMIT ?`,
      ).all(...params, Math.min(500, Math.max(10, Math.trunc(limit))));
      const counts = db.prepare(
        `SELECT CAST(published_at / 86400000 AS INTEGER) AS day, COUNT(*) AS count,
          SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) AS critical
         FROM globe_events WHERE ${windowFilter} GROUP BY day`,
      ).all(...params);
      const byDay = new Map(counts.map(row => [row.day, row]));
      const buckets = [];
      const lastDay = Math.floor(end / 86400000);
      for (let day = Math.max(lastDay - 90, Math.floor(start / 86400000)); day <= lastDay; day++) {
        const ts = (day + 0.5) * 86400000;
        const { count = 0, critical = 0 } = byDay.get(day) || {};
        buckets.push({ date: new Date(ts).toISOString().slice(0, 10), ts, count, critical });
      }
      const events = [];
      for (const r of rows) {
        let parsed = null;
        try {
          parsed = JSON.parse(r.payload);
        } catch {
          parsed = {
            id: r.id,
            type: r.kind,
            intType: r.int_type,
            severity: r.severity,
            name: r.title,
            lat: r.lat,
            lon: r.lon,
            nodeId: r.node_id,
            symbol: r.symbol,
            publishedAt: r.published_at,
          };
        }
        // Never serve legacy unverified conflict events prior to the hardened classifier version
        if (
          r.kind === "conflict-event" &&
          (Number(parsed?.classifierVersion) || 0) < CONFLICT_CLASSIFIER_VERSION
        ) {
          continue;
        }
        events.push(parsed);
      }
      return { events, buckets, total: counts.reduce((n, row) => n + row.count, 0) };
    } catch {
      return { events: [], buckets: [], total: 0 };
    }
  }

  function queryFiltered({
    sinceMs,
    untilMs = Date.now(),
    intType = "",
    nodeIds = [],
    symbol = "",
    kinds = [],
    limit = 60,
  } = {}) {
    const start = Number.isFinite(sinceMs)
      ? sinceMs
      : Date.now() - 30 * 86_400_000;
    const end = Number.isFinite(untilMs) ? untilMs : Date.now();
    const maxRows = Math.min(300, Math.max(1, Number(limit) || 60));
    const where = ["published_at >= ?", "published_at <= ?"];
    const args = [start, end];

    const cleanInt = String(intType || "").trim().toUpperCase();
    if (cleanInt && cleanInt !== "ALL") {
      where.push("UPPER(int_type) = ?");
      args.push(cleanInt);
    }

    const cleanNodes = Array.isArray(nodeIds)
      ? nodeIds.map((n) => String(n || "").trim()).filter(Boolean).slice(0, 24)
      : [];
    const cleanSymbol = String(symbol || "").trim().toUpperCase();
    if (cleanNodes.length && cleanSymbol) {
      where.push(
        `(symbol = ? OR node_id IN (${cleanNodes.map(() => "?").join(",")}))`,
      );
      args.push(cleanSymbol, ...cleanNodes);
    } else if (cleanNodes.length) {
      where.push(`node_id IN (${cleanNodes.map(() => "?").join(",")})`);
      args.push(...cleanNodes);
    } else if (cleanSymbol) {
      where.push("symbol = ?");
      args.push(cleanSymbol);
    }

    const cleanKinds = Array.isArray(kinds)
      ? kinds.map((k) => String(k || "").trim()).filter(Boolean).slice(0, 12)
      : [];
    if (cleanKinds.length) {
      where.push(`kind IN (${cleanKinds.map(() => "?").join(",")})`);
      args.push(...cleanKinds);
    }

    try {
      const rows = db
        .prepare(
          `SELECT id, kind, int_type, severity, title, lat, lon, node_id, symbol, published_at, payload
           FROM globe_events
           WHERE ${where.join(" AND ")}
           ORDER BY published_at DESC
           LIMIT ?`,
        )
        .all(...args, maxRows);

      const events = [];
      for (const r of rows) {
        let parsed = null;
        try {
          parsed = JSON.parse(r.payload);
        } catch {
          parsed = {
            id: r.id,
            type: r.kind,
            intType: r.int_type,
            severity: r.severity,
            name: r.title,
            lat: r.lat,
            lon: r.lon,
            nodeId: r.node_id,
            symbol: r.symbol,
            publishedAt: r.published_at,
          };
        }
        if (
          r.kind === "conflict-event" &&
          (Number(parsed?.classifierVersion) || 0) < CONFLICT_CLASSIFIER_VERSION
        ) {
          continue;
        }
        events.push({
          ...parsed,
          id: parsed?.id || r.id,
          type: parsed?.type || r.kind,
          intType: parsed?.intType || r.int_type,
          severity: parsed?.severity || r.severity,
          name: parsed?.name || parsed?.headline || r.title,
          lat: Number.isFinite(parsed?.lat) ? parsed.lat : r.lat,
          lon: Number.isFinite(parsed?.lon) ? parsed.lon : r.lon,
          nodeId: parsed?.nodeId ?? r.node_id,
          symbol: parsed?.symbol ?? r.symbol,
          publishedAt: Number.isFinite(parsed?.publishedAt)
            ? parsed.publishedAt
            : r.published_at,
        });
      }
      return { events, total: events.length };
    } catch {
      return { events: [], total: 0 };
    }
  }

  function peekUserVisit(userId) {
    if (!userId || !userDb) return 0;
    try {
      return (
        userDb
          .prepare("SELECT last_visit_at FROM globe_user_state WHERE user_id = ?")
          .get(userId)?.last_visit_at || 0
      );
    } catch {
      return 0;
    }
  }

  function touchUserVisit(userId) {
    const now = Date.now();
    if (!userId || !userDb) return { previousVisitAt: 0, now };
    try {
      const existing = userDb
        .prepare("SELECT last_visit_at FROM globe_user_state WHERE user_id = ?")
        .get(userId);
      const previousVisitAt = existing?.last_visit_at || 0;
      // Only advance last_visit_at if > 5 minutes since last touch so refreshes inside one session preserve "new" badges
      if (!existing || now - previousVisitAt > 5 * 60_000) {
        userDb.prepare(
          `INSERT INTO globe_user_state(user_id, last_visit_at)
           VALUES(?, ?)
           ON CONFLICT(user_id) DO UPDATE SET last_visit_at = excluded.last_visit_at`,
        ).run(userId, now);
      }
      return { previousVisitAt, now };
    } catch {
      return { previousVisitAt: 0, now };
    }
  }

  function purgeLegacyConflictEvents(minClassifierVersion = CONFLICT_CLASSIFIER_VERSION) {
    try {
      const rows = db
        .prepare("SELECT id, payload FROM globe_events WHERE kind = 'conflict-event'")
        .all();
      const staleIds = [];
      for (const r of rows) {
        let ver = 0;
        try {
          const parsed = JSON.parse(r.payload);
          ver = Number(parsed?.classifierVersion) || 0;
        } catch {
          ver = 0;
        }
        if (ver < minClassifierVersion) staleIds.push(r.id);
      }
      if (!staleIds.length) return 0;
      const del = db.prepare("DELETE FROM globe_events WHERE id = ?");
      for (const id of staleIds) del.run(id);
      return staleIds.length;
    } catch {
      return 0;
    }
  }

  return {
    loadFeedSnapshots,
    saveFeedSnapshot,
    recordEvents,
    purgeLegacyConflictEvents,
    countHistory,
    queryHistory,
    queryFiltered,
    touchUserVisit,
    peekUserVisit,
  };
}
