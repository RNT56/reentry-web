// High-fidelity 2D SVG mini-map cutout renderer using the loaded Natural Earth
// GeoJSON polygons, used inside frosted-glass event, corridor, and stock modals.

import { esc } from "../../shared/format.js";

function projectPoint(lon, lat, bounds, width, height, pad = 14) {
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
    const [lon, lat] = ring[i];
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
    const [lon, lat] = ring[i];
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

export function renderMiniMapSVG({
  countriesGeo,
  centerLat = 26,
  centerLon = 56,
  spanLat = 16,
  spanLon = 28,
  waypoints = null,
  rerouteWaypoints = null,
  markers = [],
  accent = "#ff7849",
  width = 320,
  height = 146,
}) {
  let minLon = centerLon - spanLon / 2;
  let maxLon = centerLon + spanLon / 2;
  let minLat = Math.max(-80, centerLat - spanLat / 2);
  let maxLat = Math.min(82, centerLat + spanLat / 2);

  // Expand bounds to fit all route waypoints nicely when rendering a corridor
  const allPts = [
    ...(waypoints || []),
    ...(rerouteWaypoints || []),
    ...markers.map((m) => [m.lat, m.lon]),
  ];
  if (waypoints && waypoints.length >= 2) {
    const lons = allPts.map((p) => p[1]);
    const lats = allPts.map((p) => p[0]);
    const loMin = Math.min(...lons);
    const loMax = Math.max(...lons);
    // Only auto-fit if route doesn't cross the antimeridian
    if (loMax - loMin < 170) {
      const padLo = Math.max(8, (loMax - loMin) * 0.18);
      const padLa = Math.max(6, (Math.max(...lats) - Math.min(...lats)) * 0.22);
      minLon = loMin - padLo;
      maxLon = loMax + padLo;
      minLat = Math.max(-75, Math.min(...lats) - padLa);
      maxLat = Math.min(78, Math.max(...lats) + padLa);
    }
  }

  // Keep geographic aspect ratio natural inside width x height
  const cosLat = Math.max(0.35, Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180)));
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

  const bounds = { minLon, maxLon, minLat, maxLat };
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
      const [lat, lon] = pts[i];
      const jump = prevLon !== null && Math.abs(lon - prevLon) > 160;
      prevLon = lon;
      const [x, y] = projectPoint(lon, lat, bounds, width, height, 6);
      d += `${i === 0 || jump ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    }
    return d;
  };

  const primaryD = routePath(waypoints);
  const rerouteD = routePath(rerouteWaypoints);

  const markerMarkup = markers
    .map((m) => {
      const [x, y] = projectPoint(m.lon, m.lat, bounds, width, height, 6);
      const color = m.color || accent;
      return `
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="10" fill="${esc(color)}" opacity="0.16"/>
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${esc(color)}" opacity="0.38"/>
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="${esc(color)}"/>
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

  return `<svg class="globe-minimap-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Regional vector map">
    <defs>
      <radialGradient id="mm-glow" cx="50%" cy="50%" r="60%">
        <stop offset="0%" stop-color="${esc(accent)}" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#080a0f" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="#080a0f"/>
    <rect width="${width}" height="${height}" fill="url(#mm-glow)"/>
    ${gridLines.join("")}
    <g fill="#171b24" stroke="rgba(160,175,205,0.34)" stroke-width="0.75" stroke-linejoin="round">
      ${landPaths.map((d) => `<path d="${d}"/>`).join("")}
    </g>
    ${rerouteD ? `<path d="${rerouteD}" fill="none" stroke="rgba(245,248,255,0.88)" stroke-width="1.6" stroke-dasharray="4 3" stroke-linecap="round"/>` : ""}
    ${primaryD ? `<path d="${primaryD}" fill="none" stroke="${esc(accent)}" stroke-width="3.8" opacity="0.22" stroke-linecap="round" stroke-linejoin="round"/><path d="${primaryD}" fill="none" stroke="${esc(accent)}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>` : ""}
    ${markerMarkup}
  </svg>`;
}
