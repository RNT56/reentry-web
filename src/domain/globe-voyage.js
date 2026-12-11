// Canonical coordinates are named degrees. GeoJSON enters at the server adapter only.
export const FRESH_MS = 15 * 60_000;
export function isFix(p) {
  return (
    Number.isFinite(p?.lat) &&
    Math.abs(p.lat) <= 90 &&
    Number.isFinite(p.lon) &&
    Math.abs(p.lon) <= 180 &&
    (p.lat !== 0 || p.lon !== 0)
  );
}

export function reportTime(value, now = Date.now()) {
  if (value == null || value === "") return null;
  let t = typeof value === "number" || /^\d{10,13}$/.test(value) ? Number(value) : Date.parse(value);
  if (t < 1e11) t *= 1000;
  return Number.isFinite(t) && t >= Date.UTC(1990, 0, 1) && t <= now + 60_000 ? t : null;
}
export function aisNumber(value, max = 360) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n < max ? n : null;
}
export function vesselQuery(value) {
  const q = String(value || "")
    .trim()
    .toUpperCase();
  const m = /^(?:MMSI[ :]*|AIS:|VESSEL:)?(\d{9})$/.exec(q);
  if (m && m[1] !== "000000000") return { type: "MMSI", id: m[1] };
  const imo = /^(?:IMO[ :]*|AIS:)?(\d{7})$/.exec(q)?.[1];
  if (
    imo &&
    imo[0] !== "0" &&
    [...imo.slice(0, 6)].reduce((s, c, i) => s + (7 - i) * Number(c), 0) % 10 === Number(imo[6])
  )
    return { type: "IMO", id: imo };
  return null;
}
export function vesselResult(query, vessels = []) {
  const key = vesselQuery(query);
  if (!key) return null;
  const hits = vessels.filter((v) => String(v[key.type.toLowerCase()]) === key.id);
  if (hits.length > 1) return null;
  const v = hits[0];
  return {
    id: "ais:" + (v?.mmsi || key.id),
    title: v?.name || "Look up " + key.type + " " + key.id,
    intType: "VESSEL",
    type: "node",
    status: "open",
    subtitle: v
      ? "MMSI " + v.mmsi + (v.imo ? " · IMO " + v.imo : "")
      : "AIS · Check available coverage",
  };
}

// Never promote an earlier observation by receipt time. Keep a conflict visible.
export function preferredReport(old, next) {
  if (!isFix(old)) return next;
  if (!isFix(next)) return old;
  if (old.mmsi && next.mmsi && String(old.mmsi) !== String(next.mmsi)) return old;
  if (old.imo && next.imo && String(old.imo) !== String(next.imo))
    return { ...old, conflict: "Identity conflict" };
  const dt = (next.seenAt || 0) - (old.seenAt || 0);
  if (dt < 0) return old;
  if (dt === 0) {
    if (
      Math.abs(old.lat - next.lat) > 0.0001 ||
      Math.abs(((old.lon - next.lon + 540) % 360) - 180) > 0.0001
    )
      return { ...old, conflict: "Conflicting reports" };
    return old;
  }
  return next;
}
export function mergeFleet(previous = [], incoming = []) {
  const known = new Map(previous.map((v) => [v.mmsi, v])),
    result = new Map();
  for (const v of incoming) {
    if (!isFix(v) || !v.mmsi) continue;
    result.set(v.mmsi, preferredReport(result.get(v.mmsi) || known.get(v.mmsi), v));
  }
  return [...result.values()];
}

export function ageLabel(t, now = Date.now()) {
  if (!Number.isFinite(t) || t <= 0) return "Time unknown";
  const seconds = Math.max(0, Math.floor((now - t) / 1000));
  return (
    (seconds < 60
      ? seconds + "s"
      : seconds < 3600
        ? Math.floor(seconds / 60) + "m"
        : seconds < 86400
          ? Math.floor(seconds / 3600) + "h"
          : Math.floor(seconds / 86400) + "d") + " ago"
  );
}

export function wrappedBounds(points) {
  const coords = points.filter(isFix);
  if (!coords.length) return null;
  const lons = coords.map((p) => p.lon).sort((a, b) => a - b);
  let largest = -1,
    west = 0,
    south = 90,
    north = -90;
  for (let i = 0; i < lons.length; i++) {
    const end = lons[i + 1] ?? lons[0] + 360;
    if (end - lons[i] > largest) {
      largest = end - lons[i];
      west = end;
    }
    south = Math.min(south, coords[i].lat);
    north = Math.max(north, coords[i].lat);
  }
  const span = 360 - largest;
  return { lat: (north + south) / 2, lon: ((west + span / 2 + 540) % 360) - 180, span, south, north };
}

export function voyageAt(v, index) {
  if (!v?.segments?.length || index == null) return v;
  const fixes = v.segments.flat();
  const fix = fixes[index];
  if (!fix) return v;
  const segments = [];
  let left = index + 1;
  for (const s of v.segments) {
    if (left <= 0) break;
    segments.push(s.slice(0, left));
    left -= s.length;
  }
  // The current declaration is not evidence of intent at an earlier time.
  return {
    ...v,
    ...fix,
    segments,
    live: false,
    replay: index,
    track: [],
    trackPointsCount: index + 1,
    trackDistanceNm: fix.totalNm,
    route: null,
    departure: null,
    nextCall: null,
    destination: "",
    eta: "",
    heading: fix.heading ?? null,
    cog: fix.cog ?? null,
    sog: fix.sog ?? null,
    draught: null,
    conflict: null,
    departureConflict: false,
    corridor: "",
    loadState: "",
    region: "",
    nearestTerminal: null,
    nearestChokepoint: null,
    navStatus: "",
    seen: fix.seenAt ? new Date(fix.seenAt).toISOString() : null,
  };
}
