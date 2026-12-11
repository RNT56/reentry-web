// A coarse open-water estimate only. No canal, depth, traffic, closure or ice model.
// Test *every* simplified chord against the coastline. Never use a fallback land chord.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { setImmediate as yieldTurn } from "node:timers/promises";
import geo from "geographiclib-geodesic";
import { isFix } from "../../src/domain/globe-voyage.js";
const WGS = geo.Geodesic.WGS84;
export const miles = (a, b) => WGS.Inverse(a.lat, a.lon, b.lat, b.lon).s12 / 1852;
const wrap = (x) => ((x + 540) % 360) - 180;
const width = 14400;
let coast;
function waterXY(x, y) {
  if (y < 0 || y >= 7200) return false;
  const i = y * width + ((x + width) % width);
  return !(coast[i >> 3] & (1 << (i & 7)));
}
export function water(p) {
  coast ??= gunzipSync(readFileSync(new URL("./data/coast-mask.gz", import.meta.url)));
  return isFix(p) && waterXY(Math.floor((p.lon + 180) * 40), Math.floor((90 - p.lat) * 40));
}
// Supercover traversal, including both cells at a diagonal corner.
function clear(a, b) {
  const x = (a.lon + 180) * 40,
    y = (90 - a.lat) * 40,
    dx = wrap(b.lon - a.lon) * 40,
    dy = (a.lat - b.lat) * 40;
  let i = Math.floor(x),
    j = Math.floor(y);
  const sx = Math.sign(dx),
    sy = Math.sign(dy),
    ex = Math.floor(x + dx),
    ey = Math.floor(y + dy);
  let u = dx ? (i + (dx > 0 ? 1 : 0) - x) / dx : Infinity,
    v = dy ? (j + (dy > 0 ? 1 : 0) - y) / dy : Infinity;
  for (let n = 0; n < Math.abs(dx) + Math.abs(dy) + 4; n++) {
    if (!waterXY(i, j)) return false;
    if (i === ex && j === ey) return true;
    if (Math.abs(u - v) < 1e-10 && (!waterXY(i + sx, j) || !waterXY(i, j + sy))) return false;
    if ((u < v && i !== ex) || j === ey) {
      i += sx;
      u += Math.abs(1 / dx);
    } else {
      j += sy;
      v += Math.abs(1 / dy);
    }
  }
  return false;
}
function estimate(a, b) {
  return (
    60 * Math.hypot(a.lat - b.lat, wrap(a.lon - b.lon) * Math.cos(((a.lat + b.lat) * Math.PI) / 360))
  );
}
function nearWater(port) {
  if (!port) return null;
  if (port.approach && water(port.approach)) return port.approach;
  if (water(port)) return { lat: port.lat, lon: port.lon };
  // WPI is a port reference point. Never draw the final terrestrial connector.
  let best = null,
    dist = 6;
  for (let i = -5; i <= 5; i++)
    for (let j = -9; j <= 9; j++) {
      const p = { lat: port.lat + i / 40, lon: wrap(port.lon + j / 40) };
      const d = estimate(port, p);
      if (d < dist && water(p)) {
        dist = d;
        best = p;
      }
    }
  return best;
}
function push(q, e) {
  let i = q.length;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (q[parent].f <= e.f) break;
    q[i] = q[parent];
    i = parent;
  }
  q[i] = e;
}
function pop(q) {
  const best = q[0],
    last = q.pop();
  if (q.length) {
    let i = 0;
    while (true) {
      let k = i * 2 + 1;
      if (k >= q.length) break;
      if (k + 1 < q.length && q[k + 1].f < q[k].f) k++;
      if (last.f <= q[k].f) break;
      q[i] = q[k];
      i = k;
    }
    q[i] = last;
  }
  return best;
}
export async function seaPath(start, port) {
  const end = nearWater(port);
  if (!end || !water(start) || Math.max(Math.abs(start.lat), Math.abs(end.lat)) > 78) return null;
  const direct = miles(start, end);
  if (direct < 1 || direct > 4500) return null;
  const scale = direct < 250 ? 20 : direct < 800 ? 10 : 5;
  const q = [],
    cost = new Map();
  function add(p, prev) {
    const key = p.i + ":" + p.j;
    const g = prev ? prev.g + estimate(prev, p) : 0;
    if (g > direct * 1.65 + 15 || (cost.get(key) ?? Infinity) <= g || (prev && !clear(prev, p))) return;
    cost.set(key, g);
    push(q, { ...p, prev, g, key, f: g + estimate(p, end) * 1.04 });
  }
  add(
    {
      lat: start.lat,
      lon: start.lon,
      i: Math.floor(start.lon * scale),
      j: Math.floor(start.lat * scale),
    },
    null,
  );
  for (let n = 0; q.length && n < 32000; n++) {
    if (n % 768 === 0) await yieldTurn();
    const a = pop(q);
    if (cost.get(a.key) < a.g) continue;
    if (estimate(a, end) < 100 / scale && clear(a, end)) {
      const path = [end];
      let tail = end;
      for (let p = a; p; p = p.prev) {
        if (p.prev && estimate(p.prev, tail) < 320 && clear(p.prev, tail)) continue;
        tail = { lat: p.lat, lon: p.lon };
        path.push(tail);
      }
      path.reverse();
      // Densify the exact tested chords for globe projection and WGS84 stationing.
      for (let i = path.length - 1; i > 0; i--) {
        const a = path[i - 1],
          b = path[i],
          n = Math.ceil(estimate(a, b) / 10);
        const mid = Array.from({ length: Math.max(0, n - 1) }, (_, k) => {
          const t = (k + 1) / n;
          return { lat: a.lat + (b.lat - a.lat) * t, lon: wrap(a.lon + wrap(b.lon - a.lon) * t) };
        });
        path.splice(i, 0, ...mid);
      }
      const lengthNm = path.reduce((sum, p, i) => (i ? sum + miles(path[i - 1], p) : 0), 0);
      if (lengthNm > direct * 1.65 + 15) return null;
      return { path, lengthNm, basis: "Open-water model", offsetNm: miles(end, port) };
    }
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const i = a.i + dx,
          j = a.j + dy,
          lat = (j + 0.5) / scale;
        if ((!dx && !dy) || Math.abs(lat) > 78) continue;
        add({ i, j, lon: wrap((i + 0.5) / scale), lat }, a);
      }
  }
  return null;
}
