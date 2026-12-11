// Pure-JS, zero-DOM 2D SVG vector mini-map & article map renderer using Natural Earth
// GeoJSON polygons. Shared between SSR (server/journal/public.js, asset-context) and client UI.

import { esc } from "../shared/format.js";
import { GLOBE_CORRIDORS, GLOBE_NODES } from "./globe-catalog.js";
import { CONFLICT_THEATERS } from "./globe-conflicts-catalog.js";

const NODE_BY_ID = new Map(GLOBE_NODES.map((n) => [n.id, n]));
const CORRIDOR_BY_ID = new Map(GLOBE_CORRIDORS.map((c) => [c.id, c]));
const THEATER_BY_ID = new Map(CONFLICT_THEATERS.map((t) => [t.id, t]));

function stableHash(input) {
  let h = 2166136261;
  const s = String(input || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function wrapNear(lon, bounds) {
  if (!bounds.wrap) return lon;
  const center = (bounds.minLon + bounds.maxLon) / 2;
  return center + ((lon - center + 540) % 360) - 180;
}

function projectPoint(lon, lat, bounds, width, height, pad = 14) {
  lon=wrapNear(lon,bounds);
  const spanLon = Math.max(0.5, bounds.maxLon - bounds.minLon);
  const spanLat = Math.max(0.5, bounds.maxLat - bounds.minLat);
  const x = pad + ((lon - bounds.minLon) / spanLon) * (width - pad * 2);
  const y = pad + ((bounds.maxLat - lat) / spanLat) * (height - pad * 2);
  return [x, y];
}

function ringToPath(ring, bounds, width, height, pad) {
  if (!ring || ring.length < 2) return "";
  let d = "";
  let prevLon = null;
  let started = false;
  for (let i = 0; i < ring.length; i++) {
    const [rawLon, lat] = ring[i];
    const lon=wrapNear(rawLon,bounds);
    if (prevLon !== null && Math.abs(lon - prevLon) > 180) {
      started = false;
    }
    prevLon = lon;
    const [x, y] = projectPoint(lon, lat, bounds, width, height, pad);
    d += `${started ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    started = true;
  }
  return d ? d + "Z" : "";
}

function intersectsBounds(ring, bounds) {
  for (let i = 0; i < ring.length; i++) {
    const [rawLon, lat] = ring[i];
    const lon=wrapNear(rawLon,bounds);
    if (
      lon >= bounds.minLon - 15 &&
      lon <= bounds.maxLon + 15 &&
      lat >= bounds.minLat - 12 &&
      lat <= bounds.maxLat + 12
    ) {
      return true;
    }
  }
  return false;
}

export function buildMapSpecFromGlobe({
  nodes = [],
  corridors = [],
  theaters = [],
  markers = [],
  centerLat = null,
  centerLon = null,
  spanLat = null,
  spanLon = null,
} = {}) {
  const resolvedMarkers = [];
  const seenMarker = new Set();
  const pushMarker = (m) => {
    if (
      !m ||
      !Number.isFinite(Number(m.lat)) ||
      !Number.isFinite(Number(m.lon))
    )
      return;
    const key = `${Number(m.lat).toFixed(2)}:${Number(m.lon).toFixed(2)}:${m.label || ""}`;
    if (seenMarker.has(key)) return;
    seenMarker.add(key);
    resolvedMarkers.push({
      lat: Number(m.lat),
      lon: Number(m.lon),
      label: m.label ? String(m.label).slice(0, 80) : "",
      color: m.color || undefined,
      kind: m.kind || "hub",
    });
  };

  for (const id of nodes || []) {
    const n = NODE_BY_ID.get(id);
    if (n) {
      pushMarker({
        lat: n.lat,
        lon: n.lon,
        label: n.shortName || n.name,
        color:
          n.status === "critical"
            ? "#ff4f5e"
            : n.status === "elevated"
              ? "#ff9f43"
              : undefined,
        kind: n.kind === "chokepoint" ? "alert" : "hub",
      });
    }
  }

  const routeLines = [];
  for (const id of corridors || []) {
    const c = CORRIDOR_BY_ID.get(id);
    if (c?.waypoints?.length >= 2) {
      routeLines.push({
        waypoints: c.waypoints,
        rerouteWaypoints: c.rerouteWaypoints || null,
        label: c.name,
      });
    }
  }

  const polygons = [];
  for (const id of theaters || []) {
    const t = THEATER_BY_ID.get(id);
    if (t) {
      if (Array.isArray(t.polygon) && t.polygon.length >= 3) {
        polygons.push({
          ring: t.polygon,
          color: t.baseStatus === "war" ? "#ff4f5e" : "#ff9f43",
          label: t.shortName || t.name,
        });
      }
      pushMarker({
        lat: t.lat,
        lon: t.lon,
        label: t.shortName || t.name,
        color: t.baseStatus === "war" ? "#ff4f5e" : "#ff9f43",
        kind: "alert",
      });
    }
  }

  for (const m of markers || []) pushMarker(m);

  const allCoords = [
    ...resolvedMarkers.map((m) => [m.lat, m.lon]),
    ...routeLines.flatMap((r) => r.waypoints || []),
    ...polygons.flatMap((p) => p.ring.map(([lon, lat]) => [lat, lon])),
  ];

  let cLat = (centerLat != null && Number.isFinite(Number(centerLat))) ? Number(centerLat) : 26;
  let cLon = (centerLon != null && Number.isFinite(Number(centerLon))) ? Number(centerLon) : 20;
  let sLat = (spanLat != null && Number.isFinite(Number(spanLat))) ? Number(spanLat) : 34;
  let sLon = (spanLon != null && Number.isFinite(Number(spanLon))) ? Number(spanLon) : 64;

  if (
    allCoords.length >= 1 &&
    !(centerLat != null && Number.isFinite(Number(centerLat))) &&
    !(centerLon != null && Number.isFinite(Number(centerLon)))
  ) {
    const lats = allCoords.map((p) => p[0]);
    const lons = allCoords.map((p) => p[1]);
    const minLa = Math.min(...lats);
    const maxLa = Math.max(...lats);
    const minLo = Math.min(...lons);
    const maxLo = Math.max(...lons);
    cLat = (minLa + maxLa) / 2;
    cLon = (minLo + maxLo) / 2;
    if (!(spanLat != null && Number.isFinite(Number(spanLat)))) {
      sLat = Math.min(125, Math.max(16, (maxLa - minLa) * 1.65 + 10));
    }
    if (!(spanLon != null && Number.isFinite(Number(spanLon)))) {
      sLon = Math.min(280, Math.max(28, (maxLo - minLo) * 1.55 + 16));
    }
  }

  return {
    centerLat: cLat,
    centerLon: cLon,
    spanLat: sLat,
    spanLon: sLon,
    markers: resolvedMarkers,
    routeLines,
    polygons,
  };
}

export function renderMiniMapSVG({
  countriesGeo,
  centerLat = 26,
  centerLon = 56,
  spanLat = 16,
  spanLon = 28,
  waypoints = null,
  rerouteWaypoints = null,
  routeLines = null,
  polygons = null,
  arcs = null,
  markers = [],
  accent = "#ff7849",
  width = 320,
  height = 146,
  wrap=false,
  showLabels = false,
  ariaLabel = "Regional vector map",
}) {
  let minLon = centerLon - spanLon / 2;
  let maxLon = centerLon + spanLon / 2;
  let minLat = Math.max(-80, centerLat - spanLat / 2);
  let maxLat = Math.min(82, centerLat + spanLat / 2);

  const allRoutes = [];
  if (waypoints && waypoints.length >= 2) {
    allRoutes.push({ waypoints, rerouteWaypoints });
  }
  if (Array.isArray(routeLines)) {
    for (const rl of routeLines) {
      if (rl?.waypoints?.length >= 2) allRoutes.push(rl);
    }
  }

  const allPts = [
    ...allRoutes.flatMap((r) => [
      ...(r.waypoints || []),
      ...(r.rerouteWaypoints || []),
    ]),
    ...markers.map((m) => [m.lat, m.lon]),
  ];
  if (waypoints && waypoints.length >= 2) {
    const lons = allPts.map((p) => p[1]);
    const lats = allPts.map((p) => p[0]);
    const loMin = Math.min(...lons);
    const loMax = Math.max(...lons);
    if (loMax - loMin < 170) {
      const padLo = Math.max(8, (loMax - loMin) * 0.18);
      const padLa = Math.max(6, (Math.max(...lats) - Math.min(...lats)) * 0.22);
      minLon = loMin - padLo;
      maxLon = loMax + padLo;
      minLat = Math.max(-75, Math.min(...lats) - padLa);
      maxLat = Math.min(78, Math.max(...lats) + padLa);
    }
  }

  const cosLat = Math.max(
    0.35,
    Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180)),
  );
  const targetRatio = width / height;
  const curRatio = ((maxLon - minLon) * cosLat) / Math.max(1, maxLat - minLat);
  if (curRatio < targetRatio) {
    const neededLon = ((maxLat - minLat) * targetRatio) / cosLat;
    const mid = (minLon + maxLon) / 2;
    minLon = mid - neededLon / 2;
    maxLon = mid + neededLon / 2;
  } else {
    const neededLat = ((maxLon - minLon) * cosLat) / targetRatio;
    const mid = (minLat + maxLat) / 2;
    minLat = Math.max(-82, mid - neededLat / 2);
    maxLat = Math.min(84, mid + neededLat / 2);
  }

  if(wrap){
    const half=Math.max(spanLat/2,(maxLon-minLon)*cosLat/(2*targetRatio));
    minLat=centerLat-half;maxLat=centerLat+half;
  }
  const bounds = { minLon, maxLon, minLat, maxLat,wrap };
  const landPaths = [];
  if (countriesGeo?.features) {
    for (const feat of countriesGeo.features) {
      const geom = feat.geometry;
      if (!geom) continue;
      if (geom.type === "Polygon") {
        if (intersectsBounds(geom.coordinates[0], bounds)) {
          const d = ringToPath(geom.coordinates[0], bounds, width, height, 6);
          if (d) landPaths.push(d);
        }
      } else if (geom.type === "MultiPolygon") {
        for (const poly of geom.coordinates) {
          if (intersectsBounds(poly[0], bounds)) {
            const d = ringToPath(poly[0], bounds, width, height, 6);
            if (d) landPaths.push(d);
          }
        }
      }
    }
  }

  const routePath = (pts) => {
    if (!pts || pts.length < 2) return "";
    let d = "";
    let prevLon = null;
    for (let i = 0; i < pts.length; i++) {
      const [lat, rawLon] = pts[i];
      const lon=wrapNear(rawLon,bounds);
      const jump = prevLon !== null && Math.abs(lon - prevLon) > 160;
      prevLon = lon;
      const [x, y] = projectPoint(lon, lat, bounds, width, height, 6);
      d += `${i === 0 || jump ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    }
    return d;
  };

  const routesMarkup = allRoutes
    .map((r) => {
      const primaryD = routePath(r.waypoints);
      if(r.estimated)return `<path d="${primaryD}" fill="none" stroke="#bccaff" stroke-width="1.8" stroke-dasharray="4 4" stroke-linecap="round"/>`;
      const rerouteD = routePath(r.rerouteWaypoints);
      return `${rerouteD ? `<path d="${rerouteD}" fill="none" stroke="rgba(245,248,255,0.88)" stroke-width="1.6" stroke-dasharray="4 3" stroke-linecap="round"/>` : ""}${primaryD ? `<path d="${primaryD}" fill="none" stroke="${esc(accent)}" stroke-width="3.8" opacity="0.22" stroke-linecap="round" stroke-linejoin="round"/><path d="${primaryD}" fill="none" stroke="${esc(accent)}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>` : ""}`;
    })
    .join("");

  const polygonsMarkup = Array.isArray(polygons)
    ? polygons
        .map((p) => {
          if (!Array.isArray(p?.ring) || p.ring.length < 3) return "";
          const d = ringToPath(p.ring, bounds, width, height, 6);
          if (!d) return "";
          const color = p.color || "#ff4f5e";
          return `<path d="${d}" fill="${esc(color)}" fill-opacity="0.18" stroke="${esc(color)}" stroke-width="1.2" stroke-opacity="0.72" stroke-linejoin="round"/>`;
        })
        .join("")
    : "";

  const arcsMarkup = Array.isArray(arcs)
    ? arcs
        .map((a) => {
          if (
            !Number.isFinite(a?.fromLat) ||
            !Number.isFinite(a?.fromLon) ||
            !Number.isFinite(a?.toLat) ||
            !Number.isFinite(a?.toLon)
          )
            return "";
          if (Math.abs(a.toLon - a.fromLon) > 170) return "";
          const [x1, y1] = projectPoint(a.fromLon, a.fromLat, bounds, width, height, 6);
          const [x2, y2] = projectPoint(a.toLon, a.toLat, bounds, width, height, 6);
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2 - Math.min(36, Math.hypot(x2 - x1, y2 - y1) * 0.18);
          const color = a.color || accent;
          return `<path d="M${x1.toFixed(1)},${y1.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}" fill="none" stroke="${esc(color)}" stroke-width="1.35" stroke-opacity="0.72" stroke-dasharray="3 2.5" stroke-linecap="round"/>`;
        })
        .join("")
    : "";

  const markerMarkup = markers
    .map((m) => {
      const [x, y] = projectPoint(m.lon, m.lat, bounds, width, height, 6);
      const color = m.color || accent;
      if (m.sample) return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2" fill="${esc(color)}" stroke="#031012" stroke-width="1"/>`;
      const labelEl =
        showLabels && m.label
          ? `<text x="${(x + 7).toFixed(1)}" y="${(y + 3.5).toFixed(1)}" fill="#e9eef7" font-size="10.5" font-family="system-ui,-apple-system,sans-serif" font-weight="600" paint-order="stroke" stroke="#080a0f" stroke-width="3">${esc(m.label)}</text>`
          : "";
      return `
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="10" fill="${esc(color)}" opacity="0.16"/>
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${esc(color)}" opacity="0.38"/>
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="${esc(color)}"/>
        ${labelEl}
      `;
    })
    .join("");

  const gridLines = [];
  for (let i = 1; i < 4; i++) {
    const gx = ((width / 4) * i).toFixed(1);
    const gy = ((height / 4) * i).toFixed(1);
    gridLines.push(
      `<line x1="${gx}" y1="0" x2="${gx}" y2="${height}" stroke="rgba(255,255,255,0.035)" stroke-width="1"/>`,
    );
    gridLines.push(
      `<line x1="0" y1="${gy}" x2="${width}" y2="${gy}" stroke="rgba(255,255,255,0.035)" stroke-width="1"/>`,
    );
  }

  const gradId = `mm-glow-${stableHash(
    `${accent}|${centerLat.toFixed(2)}|${centerLon.toFixed(2)}|${width}x${height}|${markers.length}|${markers[0]?.label || ""}`,
  )}`;

  return `<svg class="globe-minimap-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid ${wrap?"meet":"slice"}" role="img" aria-label="${esc(ariaLabel)}">
    <defs>
      <radialGradient id="${gradId}" cx="50%" cy="50%" r="60%">
        <stop offset="0%" stop-color="${esc(accent)}" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#080a0f" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="#080a0f"/>
    <rect width="${width}" height="${height}" fill="url(#${gradId})"/>
    ${gridLines.join("")}
    <g fill="#171b24" stroke="rgba(160,175,205,0.34)" stroke-width="0.75" stroke-linejoin="round">
      ${landPaths.map((d) => `<path d="${d}"/>`).join("")}
    </g>
    ${polygonsMarkup}
    ${arcsMarkup}
    ${routesMarkup}
    ${markerMarkup}
  </svg>`;
}
