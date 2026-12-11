import rows from "./data/ports.json" with { type: "json" };
import {
  aisNumber,
  FRESH_MS,
  isFix,
  preferredReport,
  reportTime,
} from "../../src/domain/globe-voyage.js";
import { miles, seaPath } from "./sea-path.js";

const key = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
const index = new Map(),
  ports = [];
function register(port, aliases = []) {
  ports.push(port);
  for (const name of [port.code, port.name, ...aliases]) {
    const k = key(name);
    if (k.length < 4) continue;
    const matches = index.get(k) || new Set();
    matches.add(port);
    index.set(k, matches);
  }
}
for (const [wpi, code, name, other, country, lat, lon] of rows) {
  if (!isFix({ lat, lon })) continue;
  const port = { wpi, code, name, country, lat, lon };
  if (code === "NLRTM") port.approach = { lat: 52.008, lon: 3.966 };
  register(port, other.split(";"));
}
register(
  {
    name: "Port of Tyne",
    country: "United Kingdom",
    code: "GBTYN",
    lat: 55,
    lon: -1.4,
    approach: { lat: 55.012, lon: -1.4 },
  },
  ["Tyne"],
);
register({ name: "Singapore", country: "Singapore", code: "SGSIN", lat: 1.2667, lon: 103.8333 });
export function portByName(value) {
  const k = key(value);
  if (!k || /^(FORORDERS?|ORDERS?|UNKNOWN|NOTAVAILABLE|TBN|TBA|DRIFTING|ANCHOR(AGE)?|NONE)$/.test(k))
    return null;
  const matches = index.get(k);
  return matches?.size === 1 ? [...matches][0] : null;
}
export function resolveIntent(value) {
  const raw = String(value || "")
    .toUpperCase()
    .trim()
    .replace(/@+$/, "")
    .trim();
  const pair = raw.match(/^([A-Z]{2}\s?[A-Z0-9]{3})\s*(?:->|>|→)\s*([A-Z]{2}\s?[A-Z0-9]{3})$/);
  const a = pair && portByName(pair[1]);
  const b = portByName(pair ? pair[2] : raw);
  return {
    departure: a ? { ...a, status: "Declared" } : null,
    nextCall: b ? { ...b, status: "Declared" } : null,
  };
}
export function detectDeparture(segments) {
  // Conservative candidate. Proximity alone, anchorage or an isolated slow fix cannot open a leg.
  const s = segments.at(-1) || [];
  let stop = -1;
  for (let i = s.length - 1; i >= 0; i--) {
    const p = s[i];
    if (p.status !== 5 || p.sog == null || p.sog > 0.5 || !p.seenAt) {
      if (stop >= 0) break;
      continue;
    }
    if (stop < 0) stop = i;
    if (s[stop].seenAt - p.seenAt < 1800000) continue;
    const after = s.slice(stop + 1);
    if (after.length < 2 || miles(p, s[stop]) > 0.4) return null;
    const near = ports.filter(
      (x) => Math.abs(p.lat - x.lat) < 0.05 && Math.abs(p.lon - x.lon) < 0.25 && miles(p, x) < 2.5,
    );
    if (near.length !== 1 || !after.slice(-2).every((x) => miles(near[0], x) > 4)) return null;
    return { ...near[0], status: "Inferred", from: s[stop].seenAt, to: after[0].seenAt };
  }
  return null;
}
export function normalizeTrack(feature, report, now = Date.now()) {
  const prop = feature?.properties || {},
    geo = feature?.geometry;
  const raw =
    geo?.type === "Point" ? [geo.coordinates] : geo?.type === "LineString" ? geo.coordinates : [];
  const coords = Array.isArray(raw) ? raw : [];
  const aligned = Array.isArray(prop.times) && prop.times.length === coords.length;
  const validBreaks =
    prop.breaks == null ||
    (Array.isArray(prop.breaks) &&
      prop.breaks.every((i) => Number.isInteger(i) && i >= 0 && i < coords.length));
  const breaks = new Set(validBreaks ? prop.breaks : []);
  const field = (k, i) =>
    Array.isArray(prop[k]) && prop[k].length === coords.length ? prop[k][i] : null;
  const segments = [];
  let prev = null,
    total = 0,
    split = false,
    rejected = 0;
  function accept(p, reason) {
    if (!isFix(p)) {
      split = true;
      rejected++;
      return;
    }
    const dt = p.seenAt && prev?.seenAt ? p.seenAt - prev.seenAt : null;
    if (dt != null && dt <= 0) {
      if (dt === 0 && p.lat === prev.lat && p.lon === prev.lon) return;
      split = true;
      rejected++;
      return;
    }
    const distance = prev ? miles(prev, p) : 0;
    const gap =
      reason ||
      (split
        ? "Invalid fix"
        : !dt
          ? "Unknown time"
          : dt > 1800000
            ? "Reception gap"
            : distance > 0.12 + (dt / 3600000) * 65
              ? "Position jump"
              : null);
    if (!prev || gap) {
      segments.push([]);
      if (prev) p.breakBefore = gap;
    } else total += distance;
    p.totalNm = +total.toFixed(5);
    segments.at(-1).push(p);
    prev = p;
    split = false;
  }
  for (const [i, c] of coords.entries()) {
    if (!Array.isArray(c)) {
      split = true;
      rejected++;
      continue;
    }
    accept(
      {
        lat: c[1],
        lon: c[0],
        seenAt: aligned ? reportTime(prop.times[i], now) : null,
        sog: aisNumber(field("sog", i), 102.3),
        cog: aisNumber(field("cog", i)),
        heading: aisNumber(field("heading", i)),
        status: aisNumber(field("nav_status", i), 16),
        source: "Open Waters AIS",
      },
      !validBreaks ? "Invalid break metadata" : breaks.has(i) ? "Reception gap" : null,
    );
  }
  if (isFix(report) && report.seenAt && (!prev?.seenAt || report.seenAt > prev.seenAt)) {
    const { lat, lon, seenAt, sog, cog, heading, source } = report;
    accept({ lat, lon, seenAt, sog, cog, heading, source });
  }
  return {
    segments,
    track: segments.at(-1)?.map((p) => [p.lat, p.lon]) || [],
    trackPointsCount: segments.reduce((n, s) => n + s.length, 0),
    trackDistanceNm: +total.toFixed(1),
    rejected,
    simplified: !!prop.simplified,
    truncated: !!prop.truncated,
    historyAvailable: !!coords.length,
    incomplete: !validBreaks || !aligned || !!rejected || !!prop.truncated || segments.length > 1,
  };
}

// Match only a unique nearby section. Keep the report at its actual position.
export function matchLeg(route, point) {
  const candidates = [];
  let along = 0;
  for (let i = 1; i < route.path.length; i++) {
    const a = route.path[i - 1],
      b = route.path[i];
    const edge = miles(a, b),
      ap = miles(a, point),
      bp = miles(b, point);
    if (edge < 0.001) continue;
    const t = Math.max(0, Math.min(edge, (ap * ap + edge * edge - bp * bp) / (2 * edge)));
    const cross = Math.sqrt(Math.max(0, ap * ap - t * t));
    if (cross < 3) candidates.push({ cross, station: along + t, i });
    along += edge;
  }
  const best = candidates.sort((a, b) => a.cross - b.cross)[0];
  if (!best || candidates.some((c) => Math.abs(c.station - best.station) > 8)) return null;
  return best;
}
export async function estimateRoute(departure, nextCall, fix, now) {
  if (!nextCall || !isFix(fix) || fix.conflict || !fix.seenAt || now - fix.seenAt > FRESH_MS)
    return null;
  const remaining = await seaPath(fix, nextCall);
  if (!remaining) return null;
  const route = { ...remaining, percent: null };
  if (departure && (fix.sog == null || fix.sog > 0.5)) {
    const full = await seaPath(departure.approach || departure, nextCall);
    const match = full && matchLeg(full, fix);
    if (match && fix.cog != null && fix.sog > 2) {
      const a = full.path[match.i - 1],
        b = full.path[match.i];
      const east = (((b.lon - a.lon + 540) % 360) - 180) * Math.cos((fix.lat * Math.PI) / 180);
      const course = (Math.atan2(east, b.lat - a.lat) * 180) / Math.PI;
      if (Math.abs(((fix.cog - course + 540) % 360) - 180) > 85) return route;
    }
    if (
      match &&
      full.lengthNm > 10 &&
      Math.abs(full.lengthNm - match.station - remaining.lengthNm) <
        Math.max(3, remaining.lengthNm * 0.06)
    ) {
      route.percent = Math.min(99, Math.round((100 * match.station) / full.lengthNm));
      route.totalNm = full.lengthNm;
      route.alongNm = match.station;
    }
  }
  return route;
}
export async function vesselEvidence(id, point, history, backup, now = Date.now(), fleet = null) {
  if (id.length === 9 && history?.properties?.mmsi && String(history.properties.mmsi) !== id)
    history = null;
  const p = point?.properties || {};
  if (point?.id && p.mmsi && String(point.id) !== String(p.mmsi)) return null;
  const source = point ? "Open Waters AIS" : backup?.provider || "AIS";
  const c = point?.geometry?.coordinates;
  const mmsi = String(
    p.mmsi ||
      point?.id ||
      backup?.mmsi ||
      backup?.MMSI ||
      history?.properties?.mmsi ||
      (id.length === 9 ? id : ""),
  );
  if (
    !/^\d{9}$/.test(mmsi) ||
    (id.length === 9 && mmsi !== id) ||
    (id.length === 7 && String(p.imo) !== id)
  )
    return null;
  if (history?.properties?.mmsi && String(history.properties.mmsi) !== mmsi) history = null;
  const coord = (n) => (typeof n === "number" || (typeof n === "string" && n.trim()) ? Number(n) : NaN);
  const incoming = {
    mmsi,
    imo: p.imo || backup?.imo || backup?.IMO,
    lat: c ? c[1] : coord(backup?.lat ?? backup?.LATITUDE),
    lon: c ? c[0] : coord(backup?.lon ?? backup?.LONGITUDE),
    seenAt: reportTime(p.seen || backup?.last_position_UTC || backup?.TIMESTAMP, now),
    sog: aisNumber(p.sog ?? backup?.speed ?? backup?.SPEED, 102.3),
    cog: aisNumber(p.cog ?? backup?.course ?? backup?.COURSE),
    heading: aisNumber(p.heading ?? backup?.heading ?? backup?.HEADING),
    source,
  };
  const candidate = fleet && String(fleet.mmsi) === mmsi ? fleet : null;
  const report = preferredReport(incoming, candidate);
  if (report?.conflict === "Identity conflict") return null;
  const trace = normalizeTrack(history, report, now);
  const last = trace.segments.at(-1)?.at(-1);
  const fix = preferredReport(report, last?.seenAt ? last : null);
  const valid = isFix(fix);
  const declaration =
    report === candidate && candidate
      ? candidate.destination
      : p.destination || backup?.destination || backup?.DESTINATION;
  const destination = String(declaration || "")
    .trim()
    .slice(0, 64);
  const intent = resolveIntent(destination);
  const observedDeparture = detectDeparture(trace.segments);
  const departure = observedDeparture || intent.departure;
  const departureConflict = !!(
    observedDeparture &&
    intent.departure &&
    miles(observedDeparture, intent.departure) > 6
  );
  const conflict =
    report?.conflict ||
    fix?.conflict ||
    (last?.breakBefore === "Position jump" ? "Position jump" : null);
  const samePort = departure && intent.nextCall && miles(departure, intent.nextCall) < 1;
  const route =
    conflict || departureConflict || samePort || !report?.seenAt || now - report.seenAt > FRESH_MS
      ? null
      : await estimateRoute(departure, intent.nextCall, fix, now).catch(() => null);
  const seenAt = valid ? fix.seenAt : null;
  return {
    ...trace,
    mmsi,
    source: valid ? fix.source : source,
    lat: valid ? fix.lat : null,
    lon: valid ? fix.lon : null,
    seenAt,
    seen: seenAt ? new Date(seenAt).toISOString() : null,
    live: !!seenAt && !conflict && now - seenAt <= FRESH_MS,
    sog: fix?.sog ?? null,
    cog: fix?.cog ?? null,
    heading: fix?.heading ?? null,
    destination,
    departure,
    nextCall: intent.nextCall,
    route,
    conflict,
    departureConflict,
    attribution: { ...(point?.attribution || {}), ...(history?.attribution || {}) },
  };
}
