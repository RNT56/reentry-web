// Zero-dependency, bounds-checked Mapbox Vector Tile (MVT v2.1) hydrography extractor.
// Supports both OpenMapTiles (OpenFreeMap) and Shortbread (VersaTiles) tile schemas,
// stripping all non-hydro layers (roads, buildings, POIs, landuse) to produce a compact
// tile payload containing exact ocean polygons, lakes/reservoirs/wide river polygons with
// preserved island holes, linear river/canal networks, and deduplicated water labels.

import { gunzipSync, inflateSync } from "node:zlib";

const MAX_DECOMPRESSED_BYTES = 8 * 1024 * 1024;
const MAX_FEATURES_PER_LAYER = 2500;
const MAX_TOTAL_COORDS = 260_000;
const MAX_LABELS_PER_TILE = 48;

const HYDRO_LAYERS = new Set([
  // OpenMapTiles (OpenFreeMap)
  "water",
  "waterway",
  "water_name",
  // Shortbread (VersaTiles)
  "ocean",
  "water_polygons",
  "water_lines",
  "water_polygons_labels",
  "water_lines_labels",
]);

function maybeDecompress(rawBuf) {
  if (!Buffer.isBuffer(rawBuf) || rawBuf.length < 2) return Buffer.alloc(0);
  // GZIP magic header (1f 8b)
  if (rawBuf[0] === 0x1f && rawBuf[1] === 0x8b) {
    return gunzipSync(rawBuf, { maxOutputLength: MAX_DECOMPRESSED_BYTES });
  }
  // ZLIB header (78 01 / 78 5e / 78 9c / 78 da)
  if (
    rawBuf[0] === 0x78 &&
    (rawBuf[1] === 0x01 || rawBuf[1] === 0x5e || rawBuf[1] === 0x9c || rawBuf[1] === 0xda)
  ) {
    try {
      return inflateSync(rawBuf, { maxOutputLength: MAX_DECOMPRESSED_BYTES });
    } catch {
      // Fall through if raw protobuf happened to start with 0x78
    }
  }
  return rawBuf;
}

function readVarint(buf, state) {
  let val = 0;
  let shift = 0;
  const len = buf.length;
  for (let steps = 0; steps < 10 && state.i < len; steps++) {
    const b = buf[state.i++];
    if (shift < 28) {
      val += (b & 0x7f) * (1 << shift);
    } else {
      val += (b & 0x7f) * 2 ** shift;
    }
    if ((b & 0x80) === 0) return val;
    shift += 7;
  }
  return val;
}

function decodeZigZag(n) {
  // Handle full 32-bit unsigned integer zigzag cleanly
  const u = n >>> 0;
  return (u >>> 1) ^ -(u & 1);
}

function skipField(buf, state, wireType) {
  if (wireType === 0) {
    readVarint(buf, state);
  } else if (wireType === 1) {
    state.i = Math.min(buf.length, state.i + 8);
  } else if (wireType === 2) {
    const len = readVarint(buf, state);
    state.i = Math.min(buf.length, state.i + Math.max(0, len));
  } else if (wireType === 5) {
    state.i = Math.min(buf.length, state.i + 4);
  } else {
    // Unknown/corrupt wire type: abort reading remainder of this message safely
    state.i = buf.length;
  }
}

function parseValue(buf) {
  const st = { i: 0 };
  while (st.i < buf.length) {
    const tag = readVarint(buf, st);
    const fn = tag >>> 3;
    const wt = tag & 7;
    if (fn === 1 && wt === 2) {
      const len = readVarint(buf, st);
      const end = Math.min(buf.length, st.i + len);
      return buf.subarray(st.i, end).toString("utf8");
    }
    if (fn === 2 && wt === 5 && st.i + 4 <= buf.length) {
      return buf.readFloatLE(st.i);
    }
    if (fn === 3 && wt === 1 && st.i + 8 <= buf.length) {
      return buf.readDoubleLE(st.i);
    }
    if ((fn === 4 || fn === 5) && wt === 0) {
      return readVarint(buf, st);
    }
    if (fn === 6 && wt === 0) {
      return decodeZigZag(readVarint(buf, st));
    }
    if (fn === 7 && wt === 0) {
      return readVarint(buf, st) !== 0;
    }
    skipField(buf, st, wt);
  }
  return null;
}

// Compute 2x signed shoelace area in Y-down MVT screen coordinates:
// > 0 => clockwise exterior ring; < 0 => counter-clockwise interior hole (island)
export function computeRingSignedArea2(flatRing) {
  const n = flatRing.length;
  if (n < 6) return 0;
  let area2 = 0;
  for (let i = 0; i < n; i += 2) {
    const x1 = flatRing[i];
    const y1 = flatRing[i + 1];
    const j = i + 2 < n ? i + 2 : 0;
    const x2 = flatRing[j];
    const y2 = flatRing[j + 1];
    area2 += x1 * y2 - x2 * y1;
  }
  return area2;
}

export function decodeMvtGeometry(geomInts, geomType, coordBudget) {
  const parts = [];
  let cx = 0;
  let cy = 0;
  let cur = null;
  let i = 0;
  const len = geomInts.length;

  while (i < len && coordBudget.remaining > 0) {
    const cmdInt = geomInts[i++];
    const cmdId = cmdInt & 0x7;
    const count = cmdInt >>> 3;

    if (cmdId === 1) {
      // MoveTo
      for (let k = 0; k < count && i + 1 < len && coordBudget.remaining > 0; k++) {
        cx += decodeZigZag(geomInts[i++]);
        cy += decodeZigZag(geomInts[i++]);
        if (geomType === 1) {
          parts.push([cx, cy]);
        } else {
          if (cur && cur.length >= 4) parts.push(cur);
          cur = [cx, cy];
        }
        coordBudget.remaining--;
      }
    } else if (cmdId === 2) {
      // LineTo
      if (!cur) cur = [cx, cy];
      for (let k = 0; k < count && i + 1 < len && coordBudget.remaining > 0; k++) {
        cx += decodeZigZag(geomInts[i++]);
        cy += decodeZigZag(geomInts[i++]);
        cur.push(cx, cy);
        coordBudget.remaining--;
      }
    } else if (cmdId === 7) {
      // ClosePath
      if (cur && cur.length >= 6) {
        parts.push(cur);
      }
      cur = null;
    } else {
      break;
    }
  }
  if (cur && cur.length >= 4 && geomType !== 1) {
    parts.push(cur);
  }

  if (geomType !== 3) return parts;

  // Group exterior rings (area > 0) with immediately following interior holes (area < 0)
  const polygons = [];
  let activePoly = null;
  for (const ring of parts) {
    if (ring.length < 6) continue;
    const area2 = computeRingSignedArea2(ring);
    if (area2 === 0) continue;
    if (area2 > 0) {
      activePoly = [ring];
      polygons.push(activePoly);
    } else if (activePoly) {
      activePoly.push(ring);
    } else {
      // Fallback for non-standard winding where first ring has negative area
      activePoly = [ring];
      polygons.push(activePoly);
    }
  }
  return polygons;
}

function parseLayerBuffer(buf) {
  const st = { i: 0 };
  let name = "";
  let extent = 4096;
  const keys = [];
  const vals = [];
  const featureBufs = [];

  // Pass 1: quickly scan fields, keeping raw feature slices without decoding until layer name is confirmed
  while (st.i < buf.length) {
    const tag = readVarint(buf, st);
    const fn = tag >>> 3;
    const wt = tag & 7;
    if (fn === 1 && wt === 2) {
      const len = readVarint(buf, st);
      const end = Math.min(buf.length, st.i + len);
      name = buf.subarray(st.i, end).toString("utf8");
      st.i = end;
    } else if (fn === 2 && wt === 2) {
      const len = readVarint(buf, st);
      const end = Math.min(buf.length, st.i + len);
      if (featureBufs.length < MAX_FEATURES_PER_LAYER) {
        featureBufs.push(buf.subarray(st.i, end));
      }
      st.i = end;
    } else if (fn === 3 && wt === 2) {
      const len = readVarint(buf, st);
      const end = Math.min(buf.length, st.i + len);
      keys.push(buf.subarray(st.i, end).toString("utf8"));
      st.i = end;
    } else if (fn === 4 && wt === 2) {
      const len = readVarint(buf, st);
      const end = Math.min(buf.length, st.i + len);
      vals.push(buf.subarray(st.i, end));
      st.i = end;
    } else if (fn === 5 && wt === 0) {
      extent = readVarint(buf, st) || 4096;
    } else {
      skipField(buf, st, wt);
    }
  }

  if (!HYDRO_LAYERS.has(name)) return null;

  const decodedVals = vals.map(parseValue);
  const features = [];
  const coordBudget = { remaining: MAX_TOTAL_COORDS };

  for (const fb of featureBufs) {
    if (coordBudget.remaining <= 0) break;
    const fp = { i: 0 };
    const tags = [];
    const geomInts = [];
    let geomType = 0;

    while (fp.i < fb.length) {
      const tag = readVarint(fb, fp);
      const fn = tag >>> 3;
      const wt = tag & 7;
      if (fn === 2 && wt === 2) {
        const len = readVarint(fb, fp);
        const end = Math.min(fb.length, fp.i + len);
        while (fp.i < end) tags.push(readVarint(fb, fp));
      } else if (fn === 3 && wt === 0) {
        geomType = readVarint(fb, fp);
      } else if (fn === 4 && wt === 2) {
        const len = readVarint(fb, fp);
        const end = Math.min(fb.length, fp.i + len);
        while (fp.i < end) geomInts.push(readVarint(fb, fp));
      } else {
        skipField(fb, fp, wt);
      }
    }

    if (!geomInts.length || (geomType !== 1 && geomType !== 2 && geomType !== 3)) continue;

    const props = {};
    for (let t = 0; t + 1 < tags.length; t += 2) {
      const k = keys[tags[t]];
      if (k !== undefined) props[k] = decodedVals[tags[t + 1]];
    }

    const geometry = decodeMvtGeometry(geomInts, geomType, coordBudget);
    if (!geometry.length) continue;
    features.push({ geomType, props, geometry });
  }

  return { name, extent, features };
}

function pickCleanLabelName(props) {
  const candidates = [
    props.name_en,
    props["name:en"],
    props.name_int,
    props["name:latin"],
    props.name_latin,
    props.name,
  ];
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const clean = raw.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
    if (!clean || clean.length < 2 || clean.length > 42) continue;
    return clean;
  }
  return "";
}

function isFullTileQuad(poly, extent) {
  if (poly.length !== 1) return false;
  const ring = poly[0];
  if (ring.length < 8 || ring.length > 10) return false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    const x = ring[i];
    const y = ring[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    // All vertices must lie on or outside the tile boundary box
    const onEdge = x <= 0 || x >= extent || y <= 0 || y >= extent;
    if (!onEdge) return false;
  }
  return minX <= 0 && maxX >= extent && minY <= 0 && maxY >= extent;
}

function lineMidpointAndLength(flatLine) {
  let total = 0;
  for (let i = 0; i + 3 < flatLine.length; i += 2) {
    total += Math.hypot(flatLine[i + 2] - flatLine[i], flatLine[i + 3] - flatLine[i + 1]);
  }
  if (total <= 0) return { x: flatLine[0] || 0, y: flatLine[1] || 0, len: 0 };
  const half = total * 0.5;
  let acc = 0;
  for (let i = 0; i + 3 < flatLine.length; i += 2) {
    const seg = Math.hypot(flatLine[i + 2] - flatLine[i], flatLine[i + 3] - flatLine[i + 1]);
    if (acc + seg >= half) {
      const t = seg > 0 ? (half - acc) / seg : 0;
      return {
        x: Math.round(flatLine[i] + (flatLine[i + 2] - flatLine[i]) * t),
        y: Math.round(flatLine[i + 1] + (flatLine[i + 3] - flatLine[i + 1]) * t),
        len: total,
      };
    }
    acc += seg;
  }
  const midIdx = Math.floor(flatLine.length / 4) * 2;
  return { x: flatLine[midIdx] || 0, y: flatLine[midIdx + 1] || 0, len: total };
}

function isNamedInlandSea(name) {
  return /\b(caspian|dead sea|aral|salton|galilee|tiberias|azov|marmara)\b/i.test(name);
}

const TARGET_EXTENT = 1024;

function quantizeFlatCoords(flat, srcExtent, isRing) {
  const scale = TARGET_EXTENT / Math.max(1, srcExtent);
  const out = [];
  let prevX = NaN;
  let prevY = NaN;
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const qx = Math.round(flat[i] * scale);
    const qy = Math.round(flat[i + 1] * scale);
    if (qx === prevX && qy === prevY) continue;
    out.push(qx, qy);
    prevX = qx;
    prevY = qy;
  }
  if (isRing) {
    // Strip trailing point if identical to first point (Canvas2D closePath closes implicitly)
    if (out.length >= 4 && out[0] === out[out.length - 2] && out[1] === out[out.length - 1]) {
      out.length -= 2;
    }
    if (out.length < 6) return null;
    // Skip zero-area degenerate rings after quantization
    if (Math.abs(computeRingSignedArea2(out)) < 1) return null;
    return out;
  }
  return out.length >= 4 ? out : null;
}

function quantizePolygon(poly, srcExtent) {
  const outer = quantizeFlatCoords(poly[0], srcExtent, true);
  if (!outer) return null;
  const rings = [outer];
  for (let h = 1; h < poly.length; h++) {
    const hole = quantizeFlatCoords(poly[h], srcExtent, true);
    if (hole) rings.push(hole);
  }
  return rings;
}

function quantizeLines(lines, srcExtent) {
  const out = [];
  for (const line of lines) {
    const q = quantizeFlatCoords(line, srcExtent, false);
    if (q) out.push(q);
  }
  return out;
}

// Parse a raw MVT tile buffer into our normalized compact Hydro Tile JSON structure
export function extractHydroFromMvt(rawBuf, { source = "openfreemap", z = 6 } = {}) {
  const buf = maybeDecompress(rawBuf);
  const st = { i: 0 };
  const layersByName = new Map();

  while (st.i < buf.length) {
    const tag = readVarint(buf, st);
    const fn = tag >>> 3;
    const wt = tag & 7;
    if (fn === 3 && wt === 2) {
      const len = readVarint(buf, st);
      const end = Math.min(buf.length, st.i + len);
      const parsed = parseLayerBuffer(buf.subarray(st.i, end));
      if (parsed) layersByName.set(parsed.name, parsed);
      st.i = end;
    } else {
      skipField(buf, st, wt);
    }
  }

  let srcExtent = 4096;
  const ocean = [];
  let oceanFull = false;
  const waterBodies = [];
  const waterways = [];
  const labels = [];
  const seenLabels = new Set();

  const pushLabel = (name, kind, x, y, ext) => {
    if (!name || labels.length >= MAX_LABELS_PER_TILE) return;
    if (x < 0 || x > ext || y < 0 || y > ext) return;
    const key = `${kind}:${name.toLowerCase()}`;
    if (seenLabels.has(key)) return;
    seenLabels.add(key);
    const scale = TARGET_EXTENT / Math.max(1, ext);
    labels.push({ n: name, k: kind, x: Math.round(x * scale), y: Math.round(y * scale) });
  };

  // ── Schema A: OpenMapTiles (OpenFreeMap) ──
  const omtWater = layersByName.get("water");
  if (omtWater) {
    const ext = omtWater.extent || srcExtent;
    srcExtent = ext;
    for (const f of omtWater.features) {
      if (f.geomType !== 3) continue;
      const cls = String(f.props.class || "lake").toLowerCase();
      if (cls === "swimming_pool") continue;
      if (cls === "ocean") {
        for (const poly of f.geometry) {
          if (isFullTileQuad(poly, ext)) {
            oceanFull = true;
          } else {
            const qp = quantizePolygon(poly, ext);
            if (qp) ocean.push(qp);
          }
        }
        continue;
      }
      const intermittent = Number(f.props.intermittent) > 0 ? 1 : 0;
      const kind = cls === "river" || cls === "canal" ? 1 : 0; // 1 = wide river polygon, 0 = lake/reservoir/pond
      for (const poly of f.geometry) {
        const qp = quantizePolygon(poly, ext);
        if (qp) waterBodies.push({ k: kind, i: intermittent, r: qp });
      }
    }
  }

  const omtWaterway = layersByName.get("waterway");
  if (omtWaterway) {
    const ext = omtWaterway.extent || srcExtent;
    srcExtent = ext;
    for (const f of omtWaterway.features) {
      if (f.geomType !== 2) continue;
      const brunnel = String(f.props.brunnel || "").toLowerCase();
      if (brunnel === "tunnel") continue;
      const cls = String(f.props.class || "river").toLowerCase();
      if ((cls === "ditch" || cls === "drain") && z < 9) continue;
      const kind = cls === "river" ? 0 : cls === "canal" ? 1 : 2;
      const intermittent = Number(f.props.intermittent) > 0 ? 1 : 0;
      const qLines = quantizeLines(f.geometry, ext);
      if (!qLines.length) continue;
      waterways.push({ k: kind, i: intermittent, l: qLines });

      if (!intermittent && kind <= 1) {
        const name = pickCleanLabelName(f.props);
        if (name) {
          let best = { x: 0, y: 0, len: 0 };
          for (const line of f.geometry) {
            const m = lineMidpointAndLength(line);
            if (m.len > best.len) best = m;
          }
          if (best.len >= ext * 0.04) {
            pushLabel(name, "river", best.x, best.y, ext);
          }
        }
      }
    }
  }

  const omtWaterName = layersByName.get("water_name");
  if (omtWaterName) {
    const ext = omtWaterName.extent || srcExtent;
    for (const f of omtWaterName.features) {
      const cls = String(f.props.class || "").toLowerCase();
      const name = pickCleanLabelName(f.props);
      if (!name) continue;
      const isLakeLike =
        cls === "lake" ||
        cls === "reservoir" ||
        cls === "pond" ||
        cls === "lagoon" ||
        isNamedInlandSea(name);
      if (!isLakeLike) continue;
      if (f.geomType === 1 && f.geometry[0]) {
        pushLabel(name, "lake", f.geometry[0][0], f.geometry[0][1], ext);
      } else if (f.geomType === 2 && f.geometry[0]) {
        const m = lineMidpointAndLength(f.geometry[0]);
        pushLabel(name, "lake", m.x, m.y, ext);
      }
    }
  }

  // ── Schema B: Shortbread (VersaTiles failover) ──
  if (!omtWater) {
    const sbOcean = layersByName.get("ocean");
    if (sbOcean) {
      const ext = sbOcean.extent || srcExtent;
      srcExtent = ext;
      for (const f of sbOcean.features) {
        if (f.geomType !== 3) continue;
        for (const poly of f.geometry) {
          if (isFullTileQuad(poly, ext)) {
            oceanFull = true;
          } else {
            const qp = quantizePolygon(poly, ext);
            if (qp) ocean.push(qp);
          }
        }
      }
    }

    const sbPolys = layersByName.get("water_polygons");
    if (sbPolys) {
      const ext = sbPolys.extent || srcExtent;
      srcExtent = ext;
      for (const f of sbPolys.features) {
        if (f.geomType !== 3) continue;
        const rawKind = String(f.props.kind || "water").toLowerCase();
        if (rawKind === "glacier" || rawKind === "swimming_pool") continue;
        const kind = rawKind === "river" || rawKind === "canal" ? 1 : 0;
        for (const poly of f.geometry) {
          const qp = quantizePolygon(poly, ext);
          if (qp) waterBodies.push({ k: kind, i: 0, r: qp });
        }
      }
    }

    const sbLines = layersByName.get("water_lines");
    if (sbLines) {
      const ext = sbLines.extent || srcExtent;
      srcExtent = ext;
      for (const f of sbLines.features) {
        if (f.geomType !== 2) continue;
        if (f.props.tunnel === true) continue;
        const rawKind = String(f.props.kind || "river").toLowerCase();
        if ((rawKind === "ditch" || rawKind === "drain") && z < 9) continue;
        const kind = rawKind === "river" ? 0 : rawKind === "canal" ? 1 : 2;
        const qLines = quantizeLines(f.geometry, ext);
        if (qLines.length) waterways.push({ k: kind, i: 0, l: qLines });
      }
    }

    const sbPolyLabels = layersByName.get("water_polygons_labels");
    if (sbPolyLabels) {
      const ext = sbPolyLabels.extent || srcExtent;
      for (const f of sbPolyLabels.features) {
        const name = pickCleanLabelName(f.props);
        if (!name || f.geomType !== 1 || !f.geometry[0]) continue;
        pushLabel(name, "lake", f.geometry[0][0], f.geometry[0][1], ext);
      }
    }

    const sbLineLabels = layersByName.get("water_lines_labels");
    if (sbLineLabels) {
      const ext = sbLineLabels.extent || srcExtent;
      for (const f of sbLineLabels.features) {
        const name = pickCleanLabelName(f.props);
        if (!name) continue;
        if (f.geomType === 1 && f.geometry[0]) {
          pushLabel(name, "river", f.geometry[0][0], f.geometry[0][1], ext);
        } else if (f.geomType === 2 && f.geometry[0]) {
          const m = lineMidpointAndLength(f.geometry[0]);
          if (m.len > 0) pushLabel(name, "river", m.x, m.y, ext);
        }
      }
    }
  }

  return {
    v: 1,
    src: source,
    ext: TARGET_EXTENT,
    hasOceanLayer: Boolean(omtWater || layersByName.has("ocean")),
    oceanFull,
    ocean: oceanFull ? [] : ocean,
    waterBodies,
    waterways,
    labels,
  };
}
