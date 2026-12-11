import { migrate } from "./db/migrations.js";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
export function openStore(filename) {
  if (filename !== ":memory:")
    mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  try {
    db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-16000;",
    );
    migrate(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

export function cachePathFor(filename) {
  if (!filename || filename === ":memory:") return ":memory:";
  const ext = path.extname(filename);
  const base = path.basename(filename, ext);
  return path.join(path.dirname(filename), `${base}-cache${ext || ".sqlite"}`);
}

export function openCacheStore(filename) {
  if (filename !== ":memory:")
    mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  try {
    db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=NORMAL;
      PRAGMA busy_timeout=5000;
      PRAGMA temp_store=MEMORY;
      PRAGMA cache_size=-16000;
      CREATE TABLE IF NOT EXISTS globe_events(
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        int_type TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        lat REAL,
        lon REAL,
        node_id TEXT,
        symbol TEXT,
        published_at INTEGER NOT NULL,
        seen_at INTEGER NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS globe_events_time ON globe_events(published_at DESC);
      CREATE INDEX IF NOT EXISTS globe_events_int ON globe_events(int_type, published_at DESC);
      CREATE INDEX IF NOT EXISTS globe_events_node ON globe_events(node_id, published_at DESC);
      CREATE INDEX IF NOT EXISTS globe_events_symbol ON globe_events(symbol, published_at DESC);
      CREATE TABLE IF NOT EXISTS globe_feed_snapshots(
        slot TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        fetched_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'live'
      );
      CREATE TABLE IF NOT EXISTS globe_weather_blobs(
        key TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        bytes BLOB NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS globe_sat_blobs(
        key TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        bytes BLOB NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS macro_series_cache(
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        fetched_at INTEGER NOT NULL
      );
    `);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}
export { emptyPortfolio } from "../src/domain/portfolio.js";
export { validatePortfolio } from "../src/domain/portfolio-validation.js";
