// Granular strategic node & conflict theater taxonomy for Journal drafts and editions.
// Mirrors journal-geography.js so articles link directly to specific /globe hubs & theaters.

import { GLOBE_NODES } from "./globe-catalog.js";
import { CONFLICT_THEATERS } from "./globe-conflicts-catalog.js";
import { buildStockGlobalProfile } from "./globe-simulation.js";
import { COUNTRY_COORDS, haversineKm } from "./globe-geography.js";

export const VALID_GLOBE_NODE_IDS = new Set(GLOBE_NODES.map((n) => n.id));
export const VALID_THEATER_IDS = new Set(CONFLICT_THEATERS.map((t) => t.id));
const NODE_BY_ID = new Map(GLOBE_NODES.map((n) => [n.id, n]));
const THEATER_BY_ID = new Map(CONFLICT_THEATERS.map((t) => [t.id, t]));

export function validateJournalGlobe(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw Error("Invalid globe coverage.");
  }
  const rawNodes = Array.isArray(value.nodes) ? value.nodes : [];
  const rawTheaters = Array.isArray(value.theaters) ? value.theaters : [];
  const nodes = [];
  const seenNodes = new Set();
  for (const id of rawNodes) {
    const clean = String(id || "").trim();
    if (!VALID_GLOBE_NODE_IDS.has(clean)) {
      throw Error(`Unknown globe node: ${clean}`);
    }
    if (!seenNodes.has(clean)) {
      seenNodes.add(clean);
      nodes.push(clean);
    }
  }
  const theaters = [];
  const seenTheaters = new Set();
  for (const id of rawTheaters) {
    const clean = String(id || "").trim();
    if (!VALID_THEATER_IDS.has(clean)) {
      throw Error(`Unknown conflict theater: ${clean}`);
    }
    if (!seenTheaters.has(clean)) {
      seenTheaters.add(clean);
      theaters.push(clean);
    }
  }
  if (nodes.length > 8) throw Error("Use at most eight globe nodes.");
  if (theaters.length > 4) throw Error("Use at most four conflict theaters.");
  if (!nodes.length && !theaters.length) return null;
  return { nodes, theaters };
}

export function inferJournalGlobe({
  title = "",
  body = "",
  symbol = "",
  assets = [],
  geography = null,
} = {}) {
  const hay = `${title}\n${String(body || "").slice(0, 6000)}`.toLowerCase();
  const nodeScores = new Map();
  const addNode = (id, score) => {
    if (!VALID_GLOBE_NODE_IDS.has(id)) return;
    nodeScores.set(id, (nodeScores.get(id) || 0) + score);
  };

  for (const n of GLOBE_NODES) {
    const nameLow = n.name.toLowerCase();
    if (nameLow.length >= 5 && hay.includes(nameLow)) addNode(n.id, 4);
    for (const kw of n.keywords || []) {
      const kwLow = String(kw || "").toLowerCase();
      if (kwLow.length >= 4 && hay.includes(kwLow)) addNode(n.id, 2);
    }
  }

  const primarySymbol = symbol || assets?.[0]?.symbol || "";
  if (primarySymbol) {
    const profile = buildStockGlobalProfile({
      symbol: primarySymbol,
      name: assets?.[0]?.name || primarySymbol,
    });
    for (const exp of (profile?.exposures || []).slice(0, 4)) {
      const nid = exp.nodeId || exp.id;
      if (VALID_GLOBE_NODE_IDS.has(nid)) addNode(nid, 3);
    }
  }

  if (geography?.countries?.length && nodeScores.size < 2) {
    for (const code of geography.countries.slice(0, 3)) {
      const c = COUNTRY_COORDS[String(code || "").toUpperCase()];
      if (!c) continue;
      const nearest = GLOBE_NODES.map((n) => ({
        id: n.id,
        d: haversineKm(c.lat, c.lon, n.lat, n.lon),
      }))
        .filter((x) => x.d <= 900)
        .sort((a, b) => a.d - b.d)[0];
      if (nearest) addNode(nearest.id, 1);
    }
  }

  const nodes = [...nodeScores.entries()]
    .filter(([, score]) => score >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([id]) => id);

  const theaters = [];
  for (const t of CONFLICT_THEATERS) {
    const nameLow = t.name.toLowerCase();
    const hits = (t.keywords || []).filter((kw) => {
      const k = String(kw || "").toLowerCase();
      return k.length >= 4 && hay.includes(k);
    }).length;
    if (hay.includes(nameLow) || hits >= 2) {
      theaters.push(t.id);
    }
    if (theaters.length >= 2) break;
  }

  return { nodes, theaters };
}

export function globeTagEntries(globe) {
  if (!globe) return [];
  const out = [];
  for (const id of globe.nodes || []) {
    const n = NODE_BY_ID.get(id);
    if (n) {
      out.push({
        kind: "node",
        id: n.id,
        label: n.shortName || n.name,
        lat: n.lat,
        lon: n.lon,
        href: `/#/globe?node=${encodeURIComponent(n.id)}`,
      });
    }
  }
  for (const id of globe.theaters || []) {
    const t = THEATER_BY_ID.get(id);
    if (t) {
      out.push({
        kind: "theater",
        id: t.id,
        label: t.shortName || t.name,
        lat: t.lat,
        lon: t.lon,
        href: `/#/globe?node=${encodeURIComponent(`conflict:${t.id}`)}`,
      });
    }
  }
  return out;
}

export function globeTagTerms(globe) {
  return globeTagEntries(globe)
    .map((e) => e.label)
    .join(" ");
}
