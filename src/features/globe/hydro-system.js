// World-Leading Surface-Integrated 3D Hydrography Engine (Topo & 3D Earth):
// - Shared physically-inspired GLSL water compositor (HYDRO_SHADING_GLSL) used 1:1 on both
//   the 4K Global Earth Sphere and z4..z9 GPU-displaced 3D Terrain Tiles
// - Exact mirror-normal Fresnel sky reflection & solar specular glint on lakes/wide rivers
// - Analytical shoreline meniscus rim, recessed valley bank AO, and island-aware littoral shelf
// - Carved valley bank micro-casing on rivers for razor legibility over snow peaks & deserts
// - Topographic contour suppression on water bodies & exact OSM ocean mask (fixes below-sea-level land!)
// - Zero-GC 512x512 padded (6px seamless bleed) RGBA DataTexture tile rasterizer with full
//   mipmap + 8x anisotropic filtering (zero oblique-tilt shimmering, zero tile edge seams!)
// - Dual-source fusion: Live OpenFreeMap / VersaTiles OSM vector hydrography + seamless
//   Natural Earth 10m scale-rank fallback (8,673 rivers, 3,143 lakes, 238 island holes)

import * as THREE from "three";

const DEG2RAD = Math.PI / 180;
const MAX_MERC_LAT = 85.05112878;

export const HYDRO_TILE_SIZE = 512;
export const HYDRO_TILE_PAD = 6;
export const HYDRO_TILE_INNER = HYDRO_TILE_SIZE - HYDRO_TILE_PAD * 2; // 500

// Shared GLSL Hydrography & Physical Water Compositor
// Used identically by Global Earth Sphere (earthMaterial) and z4..z9 3D Terrain Tiles!
export const HYDRO_SHADING_GLSL = `
  vec3 applyHydrography(
    vec3 baseCol,
    float isOcean,
    vec3 N,
    vec3 V,
    vec3 S,
    float elevM,
    float analyticShade,
    float surfaceMode,
    float hasImagery,
    float detailZoom,
    float lakeCov,
    float lakeNearMin,
    float lakeWideAvg,
    float riverPri,
    float riverSec,
    float riverHalo
  ) {
    float isPhysical = smoothstep(1.3, 1.7, surfaceMode);
    float landGate = 1.0 - smoothstep(0.35, 0.85, isOcean);
    float lake = clamp(lakeCov, 0.0, 1.0) * landGate;
    float lakeSuppress = 1.0 - smoothstep(0.22, 0.76, lake);
    float rPri = clamp(riverPri, 0.0, 1.0) * landGate * lakeSuppress;
    float rSec = clamp(riverSec, 0.0, 1.0) * landGate * lakeSuppress;

    if (lake < 0.004 && rPri < 0.004 && rSec < 0.004 && lakeWideAvg < 0.01 && riverHalo < 0.01) {
      return baseCol;
    }

    vec3 col = baseCol;

    // Detect ultra-dark satellite imagery (e.g. VIIRS Night Lights) so water stays sleek & nocturnal
    float baseLuma = dot(baseCol, vec3(0.299, 0.587, 0.114));
    float nightDim = isPhysical * hasImagery * (1.0 - smoothstep(0.025, 0.095, baseLuma));

    // Physical water optics (level spherical normal N -> crisp Fresnel sky reflection & sun glint!)
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 3.0);
    vec3 H = normalize(S + V);
    float specTight = pow(max(0.0, dot(N, H)), 46.0);
    float specBroad = pow(max(0.0, dot(N, H)), 11.0);
    float alpineT = smoothstep(750.0, 3200.0, elevM);

    // 1. Subtle recessed valley bank shadow just outside lake shorelines
    float outerLakeBank = clamp(lakeWideAvg - lakeCov, 0.0, 1.0) * (1.0 - lake) * landGate;
    col *= 1.0 - outerLakeBank * mix(0.22, 0.14, isPhysical) * (1.0 - nightDim * 0.7);

    // 2. Hierarchical linear rivers & tributaries with carved valley bank micro-casing
    float priVis = mix(0.86, 1.0, detailZoom);
    float secVis = mix(mix(0.24, 0.16, isPhysical), 0.88, smoothstep(0.06, 0.66, detailZoom));
    float priAlpha = rPri * priVis;
    float secAlpha = rSec * secVis;
    float riverCov = max(priAlpha, secAlpha);

    // Dark canyon/bank micro-halo ensures rivers stay razor-sharp across snow peaks & deserts
    float haloOnly = clamp(riverHalo - max(rPri, rSec), 0.0, 1.0) * landGate * lakeSuppress;
    float haloStrength = mix(0.24, 0.16, isPhysical) * mix(0.75, 1.0, detailZoom) * (1.0 - nightDim * 0.75);
    col *= 1.0 - haloOnly * haloStrength;

    if (riverCov > 0.004) {
      // Topo rivers: refined Swiss cerulean-azure harmonized with lake/wide-river polygons
      // (ensures linear tributaries never visually overpower wide mainstem river polygons & reservoirs!)
      vec3 topoPriCol = mix(
        vec3(0.14, 0.50, 0.76),
        vec3(0.29, 0.74, 0.94),
        smoothstep(0.28, 0.94, rPri)
      );
      vec3 topoSecCol = mix(vec3(0.10, 0.40, 0.64), vec3(0.20, 0.58, 0.80), smoothstep(0.25, 0.90, rSec));
      vec3 topoRiverCol = mix(topoSecCol, topoPriCol, smoothstep(0.12, 0.55, priAlpha));
      topoRiverCol += vec3(0.26, 0.58, 0.82) * (specTight * 0.24 + fresnel * 0.12);

      // 3D Earth rivers: organic deep-cerulean satellite water with subtle solar sheen
      vec3 earthPriCol = mix(
        vec3(0.055, 0.255, 0.455),
        vec3(0.125, 0.445, 0.685),
        smoothstep(0.25, 0.92, rPri)
      );
      earthPriCol = mix(earthPriCol, vec3(0.11, 0.46, 0.66), alpineT * 0.35);
      vec3 earthSecCol = vec3(0.065, 0.28, 0.48);
      vec3 earthRiverCol = mix(earthSecCol, earthPriCol, smoothstep(0.12, 0.55, priAlpha));
      earthRiverCol += vec3(0.38, 0.64, 0.86) * (specTight * 0.32 + specBroad * 0.10 + fresnel * 0.18);
      earthRiverCol *= mix(0.84, 1.06, clamp(analyticShade, 0.0, 1.0));
      earthRiverCol = mix(earthRiverCol, vec3(0.035, 0.105, 0.215), nightDim * 0.85);

      vec3 riverCol = mix(topoRiverCol, earthRiverCol, isPhysical);
      float earthBlendScale = mix(0.78, 0.56, detailZoom) * (1.0 - nightDim * 0.45);
      float riverBlend = clamp(riverCov * mix(0.92, earthBlendScale, isPhysical), 0.0, 0.94);
      col = mix(col, riverCol, riverBlend);
    }

    // 3. Lakes, Reservoirs & Wide River Polygons (bathymetry, littoral shelf, meniscus rim & Fresnel sheen)
    if (lake > 0.004) {
      float deepness = smoothstep(0.30, 0.96, lakeWideAvg);
      float shoreRim = lake * (1.0 - smoothstep(0.16, 0.90, lakeNearMin));
      float valleyLight = mix(0.86, 1.06, clamp(analyticShade, 0.0, 1.0));

      // Topo lake: rich luminous Swiss sapphire center -> bright cerulean littoral shelf around shores & islands
      vec3 topoDeep = mix(vec3(0.052, 0.195, 0.355), vec3(0.065, 0.245, 0.405), alpineT);
      vec3 topoShallow = mix(vec3(0.105, 0.355, 0.525), vec3(0.135, 0.435, 0.575), alpineT);
      vec3 topoLake = mix(topoShallow, topoDeep, deepness) * valleyLight;
      topoLake += vec3(0.38, 0.82, 0.98) * shoreRim * 0.38;
      topoLake += vec3(0.18, 0.48, 0.72) * fresnel * 0.32;
      topoLake += vec3(0.58, 0.86, 1.00) * (specTight * 0.36 + specBroad * 0.09);

      // 3D Earth lake: physically-enhanced satellite water (preserves real glacial/river colors at close zoom!)
      vec3 earthDeep = mix(vec3(0.028, 0.145, 0.285), vec3(0.045, 0.220, 0.375), alpineT);
      vec3 earthShallow = mix(vec3(0.068, 0.285, 0.425), vec3(0.105, 0.380, 0.495), alpineT);
      vec3 earthWaterRef = mix(earthShallow, earthDeep, deepness) * mix(0.90, 1.05, clamp(analyticShade, 0.0, 1.0));
      earthWaterRef = mix(earthWaterRef, vec3(0.022, 0.068, 0.155), nightDim * 0.88);

      // Stronger color harmonization from orbit -> more transparent at close z7..z9 so real satellite detail shines!
      float satTintWeight = hasImagery > 0.5
        ? mix(0.58, 0.28, detailZoom) * (1.0 - nightDim * 0.35)
        : 0.96;
      vec3 earthLake = mix(col, earthWaterRef, satTintWeight);
      // Add authentic water Fresnel sky reflection, sun glint & delicate shoreline crispness
      earthLake += vec3(0.24, 0.48, 0.72) * fresnel * 0.28 * (1.0 - nightDim * 0.75);
      earthLake += vec3(0.68, 0.86, 1.00) * (specTight * 0.38 + specBroad * 0.08) * (1.0 - nightDim * 0.82);
      earthLake = mix(earthLake, earthShallow * 1.38, shoreRim * 0.18 * (1.0 - nightDim * 0.7));

      vec3 lakeCol = mix(topoLake, earthLake, isPhysical);
      col = mix(col, lakeCol, lake);
    }

    return col;
  }
`;

// Compute Web Mercator tile geographic bounds [lonW, latS, lonE, latN]
export function tileGeoBounds(z, x, y) {
  const n = 1 << z;
  const lonW = (x / n) * 360 - 180;
  const lonE = ((x + 1) / n) * 360 - 180;
  const latFromY = (ty) => {
    const m = Math.PI - (2 * Math.PI * ty) / n;
    return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(m) - Math.exp(-m)));
  };
  return [lonW, latFromY(y + 1), lonE, latFromY(y)];
}

// Convert tile-space coordinates (0..ext) back to WGS84 (lat, lon) for live OSM labels
export function tileCoordToLatLon(z, x, y, tx, ty, ext = 1024) {
  const n = 1 << z;
  const u = tx / Math.max(1, ext);
  const v = ty / Math.max(1, ext);
  const lon = ((x + u) / n) * 360 - 180;
  const m = Math.PI - (2 * Math.PI * (y + v)) / n;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(m) - Math.exp(-m)));
  return { lat, lon };
}

// Fast bbox intersection test with antimeridian wrap check (-360, 0, +360)
export function bboxIntersectsTile(bbox, lonW, latS, lonE, latN) {
  if (!bbox || bbox.length < 4) return false;
  if (bbox[3] < latS || bbox[1] > latN) return false;
  if (bbox[2] >= lonW && bbox[0] <= lonE) return true;
  if (bbox[2] - 360 >= lonW && bbox[0] - 360 <= lonE) return true;
  if (bbox[2] + 360 >= lonW && bbox[0] + 360 <= lonE) return true;
  return false;
}

// Project WGS84 (lon, lat) directly to padded 512x512 tile pixel coordinates
export function geoToHydroTilePx(lon, lat, z, x, y) {
  const n = 1 << z;
  const txNorm = ((lon + 180) / 360) * n - x;
  const clampedLat = Math.max(-MAX_MERC_LAT, Math.min(MAX_MERC_LAT, lat));
  const rad = clampedLat * DEG2RAD;
  const mercY = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) * 0.5;
  const tyNorm = mercY * n - y;
  return [
    HYDRO_TILE_PAD + txNorm * HYDRO_TILE_INNER,
    HYDRO_TILE_PAD + tyNorm * HYDRO_TILE_INNER,
  ];
}

// Canonical key for deduplicating overlapping global & live OSM river/lake labels
// (e.g., "Nile" == "Nile River", "Dnieper" == "Dnieper River", "Lake Geneva" == "Geneva")
export function normalizeWaterLabelKey(name) {
  return String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(river|lake|reservoir|lac|lago|see|rio|riviere|fleuve|fluss|ozero)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Mask linear river channels (G & B) cleanly out of lakes/wide rivers (R) and ocean (A)
export function maskRiversInsideWaterBodies(rgba) {
  const len = rgba.length;
  for (let p = 0; p < len; p += 4) {
    const water = rgba[p] > rgba[p + 3] ? rgba[p] : rgba[p + 3];
    if (water > 76) {
      const t = Math.max(0, Math.min(1, (water / 255 - 0.30) / 0.50));
      const inv = 1 - t * t * (3 - 2 * t);
      rgba[p + 1] = Math.round(rgba[p + 1] * inv);
      rgba[p + 2] = Math.round(rgba[p + 2] * inv);
    }
  }
  return rgba;
}

function getLonShiftsForBbox(bbox, lonW, lonE) {
  const shifts = [];
  if (bbox[2] >= lonW && bbox[0] <= lonE) shifts.push(0);
  if (bbox[2] - 360 >= lonW && bbox[0] - 360 <= lonE) shifts.push(-360);
  if (bbox[2] + 360 >= lonW && bbox[0] + 360 <= lonE) shifts.push(360);
  return shifts;
}

// Creates a reusable zero-GC 512x512 multi-channel hydrography tile rasterizer
export function createHydroTileRasterizer() {
  let canvas = null;
  let ctx = null;

  function ensureCanvas() {
    if (ctx) return ctx;
    if (typeof document === "undefined") return null;
    canvas = document.createElement("canvas");
    canvas.width = HYDRO_TILE_SIZE;
    canvas.height = HYDRO_TILE_SIZE;
    ctx = canvas.getContext("2d", { willReadFrequently: true });
    return ctx;
  }

  function traceTileRing(c, flatRing, scale) {
    if (!flatRing || flatRing.length < 6) return;
    c.moveTo(HYDRO_TILE_PAD + flatRing[0] * scale, HYDRO_TILE_PAD + flatRing[1] * scale);
    for (let i = 2; i + 1 < flatRing.length; i += 2) {
      c.lineTo(HYDRO_TILE_PAD + flatRing[i] * scale, HYDRO_TILE_PAD + flatRing[i + 1] * scale);
    }
    c.closePath();
  }

  function traceGeoRing(c, flatRing, z, x, y, lonShift) {
    if (!flatRing || flatRing.length < 6) return;
    const [x0, y0] = geoToHydroTilePx(flatRing[0] + lonShift, flatRing[1], z, x, y);
    c.moveTo(x0, y0);
    for (let i = 2; i + 1 < flatRing.length; i += 2) {
      const [px, py] = geoToHydroTilePx(flatRing[i] + lonShift, flatRing[i + 1], z, x, y);
      c.lineTo(px, py);
    }
    c.closePath();
  }

  function traceTileLine(c, flatLine, scale) {
    if (!flatLine || flatLine.length < 4) return;
    c.moveTo(HYDRO_TILE_PAD + flatLine[0] * scale, HYDRO_TILE_PAD + flatLine[1] * scale);
    for (let i = 2; i + 1 < flatLine.length; i += 2) {
      c.lineTo(HYDRO_TILE_PAD + flatLine[i] * scale, HYDRO_TILE_PAD + flatLine[i + 1] * scale);
    }
  }

  function traceGeoLine(c, flatLine, z, x, y, lonShift) {
    if (!flatLine || flatLine.length < 4) return;
    const [x0, y0] = geoToHydroTilePx(flatLine[0] + lonShift, flatLine[1], z, x, y);
    c.moveTo(x0, y0);
    for (let i = 2; i + 1 < flatLine.length; i += 2) {
      const [px, py] = geoToHydroTilePx(flatLine[i] + lonShift, flatLine[i + 1], z, x, y);
      c.lineTo(px, py);
    }
  }

  function copyChannel(c, dstRgba, channelIdx) {
    const data = c.getImageData(0, 0, HYDRO_TILE_SIZE, HYDRO_TILE_SIZE).data;
    for (let i = 0; i < dstRgba.length; i += 4) {
      dstRgba[i + channelIdx] = data[i];
    }
  }

  // Rasterize a 512x512 (6px bleed-padded) RGBA DataTexture for terrain tile (z, x, y).
  // Seamlessly fuses live OSM vector hydro tiles with local Natural Earth 10m datasets.
  function rasterizeTile({ z, x, y, liveTile = null, neRivers = null, neLakes = null }) {
    const c = ensureCanvas();
    if (!c) return null;

    const rgba = new Uint8Array(HYDRO_TILE_SIZE * HYDRO_TILE_SIZE * 4);
    const [rawLonW, rawLatS, rawLonE, rawLatN] = tileGeoBounds(z, x, y);
    const padLon = (rawLonE - rawLonW) * 0.06;
    const padLat = (rawLatN - rawLatS) * 0.06;
    const lonW = rawLonW - padLon;
    const lonE = rawLonE + padLon;
    const latS = Math.max(-MAX_MERC_LAT, rawLatS - padLat);
    const latN = Math.min(MAX_MERC_LAT, rawLatN + padLat);

    const hasLive = Boolean(liveTile && liveTile.v === 1);
    const ext = hasLive ? Math.max(1, liveTile.ext || 1024) : 1024;
    const tileScale = HYDRO_TILE_INNER / ext;

    // ── Pass 1: Channel A = Exact Vector Ocean Mask ──
    let hasOceanMask = false;
    if (hasLive && liveTile.hasOceanLayer) {
      hasOceanMask = true;
      if (liveTile.oceanFull) {
        for (let p = 3; p < rgba.length; p += 4) rgba[p] = 255;
      } else if (liveTile.ocean?.length) {
        c.clearRect(0, 0, HYDRO_TILE_SIZE, HYDRO_TILE_SIZE);
        c.fillStyle = "#ffffff";
        for (const poly of liveTile.ocean) {
          c.beginPath();
          for (const ring of poly) traceTileRing(c, ring, tileScale);
          c.fill("evenodd");
        }
        copyChannel(c, rgba, 3);
      }
      // If hasOceanLayer && !oceanFull && ocean.length === 0 => 100% inland tile (A stays 0!)
    }

    // Fast path: Pure open ocean tile with no inland water bodies or waterways
    if (
      hasOceanMask &&
      liveTile.oceanFull &&
      !liveTile.waterBodies?.length &&
      !liveTile.waterways?.length
    ) {
      const tex = new THREE.DataTexture(rgba, HYDRO_TILE_SIZE, HYDRO_TILE_SIZE, THREE.RGBAFormat);
      tex.premultiplyAlpha = false;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 8;
      tex.flipY = true;
      tex.needsUpdate = true;
      return { tex, hasOceanMask, labels: [] };
    }

    // ── Pass 2: Channel R = Inland Lakes, Reservoirs & Wide River Polygons (evenodd holes!) ──
    c.clearRect(0, 0, HYDRO_TILE_SIZE, HYDRO_TILE_SIZE);
    c.fillStyle = "#ffffff";
    let drewLakes = false;

    if (hasLive && liveTile.waterBodies?.length) {
      for (const wb of liveTile.waterBodies) {
        // Keep perennial lakes/reservoirs/wide rivers full-crisp; skip dry ephemeral salt flats
        if (wb.i === 1) continue;
        c.beginPath();
        for (const ring of wb.r || []) traceTileRing(c, ring, tileScale);
        c.fill("evenodd");
        drewLakes = true;
      }
    }
    // Offline fallback OR z4..z5 supplement: union crisp Natural Earth 10m lakes (with preserved holes!)
    if ((!hasLive || z <= 5) && neLakes?.length) {
      for (let idx = 0; idx < neLakes.length; idx++) {
        const lk = neLakes[idx];
        if (lk.i === 1) continue;
        if (z <= 4 && lk.r > 9) continue;
        if (!bboxIntersectsTile(lk.b, lonW, latS, lonE, latN)) continue;
        const shifts = getLonShiftsForBbox(lk.b, lonW, lonE);
        for (const sh of shifts) {
          for (const poly of lk.p || []) {
            c.beginPath();
            for (const ring of poly) traceGeoRing(c, ring, z, x, y, sh);
            c.fill("evenodd");
            drewLakes = true;
          }
        }
      }
    }
    if (drewLakes) {
      copyChannel(c, rgba, 0);
    }

    // Decide whether to render primary/secondary rivers from live OSM, Natural Earth 10m, or both
    const useOsmWaterways = hasLive && z >= 6 && (liveTile.waterways?.length > 0 || liveTile.src === "openfreemap");
    const useNeRivers = !useOsmWaterways;

    // ── Pass 3: Channel G = Primary / Trunk Rivers ──
    c.clearRect(0, 0, HYDRO_TILE_SIZE, HYDRO_TILE_SIZE);
    c.lineCap = "round";
    c.lineJoin = "round";
    let drewPrimary = false;

    if (useOsmWaterways && liveTile.waterways?.length) {
      // Crisp retina stroke widths (~1.0..1.25 CSS px) so tributaries look surgical next to wide river polygons
      const riverW = z >= 9 ? 2.45 : z === 8 ? 2.25 : z === 7 ? 2.05 : 1.85;
      c.strokeStyle = "#ffffff";
      c.lineWidth = riverW;
      c.beginPath();
      for (const ww of liveTile.waterways) {
        if (ww.k !== 0 || ww.i === 1) continue;
        for (const line of ww.l || []) {
          traceTileLine(c, line, tileScale);
          drewPrimary = true;
        }
      }
      if (drewPrimary) c.stroke();
    } else if (useNeRivers && neRivers?.length) {
      // Discharge-tapered Natural Earth 10m trunks (matches 4K global sphere seamlessly at z4..z5!)
      const zoomBoost = z >= 7 ? 1.25 : z === 6 ? 1.12 : z === 5 ? 1.0 : 0.92;
      for (let idx = 0; idx < neRivers.length; idx++) {
        const rv = neRivers[idx];
        if (rv.i === 1 || rv.r > 5) continue;
        if (!bboxIntersectsTile(rv.b, lonW, latS, lonE, latN)) continue;
        const shifts = getLonShiftsForBbox(rv.b, lonW, lonE);
        const w = Math.max(1.45, Math.min(5.2, (1.2 + Math.pow(rv.w || 0.25, 0.76) * 2.3) * zoomBoost));
        const lum = Math.round(Math.max(0.78, Math.min(1.0, 0.74 + (rv.w || 0.25) * 0.26)) * 255);
        c.strokeStyle = `rgb(${lum},${lum},${lum})`;
        c.lineWidth = w;
        c.beginPath();
        for (const sh of shifts) {
          for (const seg of rv.s || []) traceGeoLine(c, seg, z, x, y, sh);
        }
        c.stroke();
        drewPrimary = true;
      }
    }
    if (drewPrimary) {
      copyChannel(c, rgba, 1);
    }

    // ── Pass 4: Channel B = Secondary Tributaries, Canals & Streams ──
    c.clearRect(0, 0, HYDRO_TILE_SIZE, HYDRO_TILE_SIZE);
    c.lineCap = "round";
    c.lineJoin = "round";
    let drewSecondary = false;

    if (useOsmWaterways && liveTile.waterways?.length) {
      // Canals & streams (perennial)
      const canalW = z >= 8 ? 2.15 : 1.85;
      c.strokeStyle = "rgb(218,218,218)";
      c.lineWidth = canalW;
      c.beginPath();
      let hasCanals = false;
      for (const ww of liveTile.waterways) {
        if (ww.i === 1 || ww.k === 0) continue;
        for (const line of ww.l || []) {
          traceTileLine(c, line, tileScale);
          hasCanals = true;
        }
      }
      if (hasCanals) {
        c.stroke();
        drewSecondary = true;
      }

      // Intermittent rivers/wadis (soft muted intensity)
      c.strokeStyle = "rgb(112,112,112)";
      c.lineWidth = 1.65;
      c.beginPath();
      let hasInt = false;
      for (const ww of liveTile.waterways) {
        if (ww.i !== 1) continue;
        for (const line of ww.l || []) {
          traceTileLine(c, line, tileScale);
          hasInt = true;
        }
      }
      if (hasInt) {
        c.stroke();
        drewSecondary = true;
      }
    }

    // Also include regional NE10m tributaries at z4..z5 (and full fallback if offline / VersaTiles < z9)
    if (useNeRivers && neRivers?.length) {
      const maxRank = z >= 6 ? 12 : z === 5 ? 10 : 8;
      const zoomBoost = z >= 7 ? 1.18 : z === 5 ? 1.0 : 0.9;
      for (let idx = 0; idx < neRivers.length; idx++) {
        const rv = neRivers[idx];
        if (rv.r <= 5 && rv.i === 0) continue;
        if (rv.r > maxRank) continue;
        if (!bboxIntersectsTile(rv.b, lonW, latS, lonE, latN)) continue;
        const shifts = getLonShiftsForBbox(rv.b, lonW, lonE);
        const w = Math.max(1.15, Math.min(2.6, (1.05 + Math.pow(rv.w || 0.2, 0.72) * 1.25) * zoomBoost));
        const alpha = rv.i === 1 ? 0.42 : Math.max(0.56, Math.min(0.92, 0.96 - (rv.r - 5) * 0.055));
        const lum = Math.round(alpha * 255);
        c.strokeStyle = `rgb(${lum},${lum},${lum})`;
        c.lineWidth = w;
        c.beginPath();
        for (const sh of shifts) {
          for (const seg of rv.s || []) traceGeoLine(c, seg, z, x, y, sh);
        }
        c.stroke();
        drewSecondary = true;
      }
    }
    // At z4..z5, subtly enrich OSM waterways into secondary channel too when available
    if (hasLive && z <= 5 && liveTile.waterways?.length) {
      c.strokeStyle = "rgb(180,180,180)";
      c.lineWidth = 1.65;
      c.beginPath();
      let hasOsmSub = false;
      for (const ww of liveTile.waterways) {
        if (ww.i === 1) continue;
        for (const line of ww.l || []) {
          traceTileLine(c, line, tileScale);
          hasOsmSub = true;
        }
      }
      if (hasOsmSub) {
        c.stroke();
        drewSecondary = true;
      }
    }
    if (drewSecondary) {
      copyChannel(c, rgba, 2);
    }

    // ── Pass 5: Strictly mask linear river centerlines out of lakes, wide rivers & ocean! ──
    maskRiversInsideWaterBodies(rgba);

    // Upload as unpremultiplied RGBA8 DataTexture with full mipmaps & 8x anisotropic filtering
    const tex = new THREE.DataTexture(rgba, HYDRO_TILE_SIZE, HYDRO_TILE_SIZE, THREE.RGBAFormat);
    tex.premultiplyAlpha = false;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 8;
    // Flip Y so UV (0, 0) is south-west and UV (1, 1) is north-east matching createTilePatchGeometry!
    tex.flipY = true;
    tex.needsUpdate = true;

    // Project live tile water labels to WGS84 (lat, lon)
    const labels = [];
    if (hasLive && Array.isArray(liveTile.labels) && z >= 6) {
      const rank = z >= 8 ? 7 : 6;
      for (const lb of liveTile.labels) {
        if (!lb?.n) continue;
        const { lat, lon } = tileCoordToLatLon(z, x, y, lb.x, lb.y, ext);
        labels.push({ n: lb.n, k: lb.k === "lake" ? "lake" : "river", r: rank, lat, lon });
      }
    }

    return { tex, hasOceanMask, labels };
  }

  return { rasterizeTile };
}
