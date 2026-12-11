// 10X High-Fidelity 3D Terrain & Hydrography System:
// - Global 2K DEM + Real Esri World Imagery + Real Esri Multi-Directional Swiss Hillshade
// - 4K Global Multi-Channel Hydrography Atlas (8,673 10m rivers + 3,143 10m lakes w/ 238 island holes)
// - Zoom-In Spherical Quadtree Patches (LOD z4..z9, 56x56 GPU-displaced meshes)
//   fusing Terrarium 24-bit DEM + Esri World Imagery + Esri Hillshade + Live 512x512 Retina
//   OSM/Natural-Earth Surface Hydrography (exact ocean mask, lakes w/ island holes, wide rivers & streams)
// - Curated Global + Live OSM Zoom-In River, Lake & Landform Labels pinned to exact DEM relief
//
// Global Conflicts 3D Theater & Hover-to-Illuminate Sovereign Nation Highlighter:
// - Exact 50m sovereign country fills + glowing borders on hover/select of any conflict
// - Belligerent (crimson), Proxy/Arms (amber), and Coalition (cyan) visual hierarchy + capital arcs

import * as THREE from "three";
import {
  createHydroTileRasterizer,
  HYDRO_SHADING_GLSL,
  HYDRO_TILE_INNER,
  HYDRO_TILE_PAD,
  HYDRO_TILE_SIZE,
  normalizeWaterLabelKey,
} from "./hydro-system.js";

const DEG2RAD = Math.PI / 180;
const EARTH_RADIUS_KM = 6371;
const MAX_MERC_LAT = 85.05112878;
export const TERRAIN_RELIEF_SCALE = 0.00000058;
export const TILE_BASE_OFFSET = 0.00006;

export function computeTerrainReliefBlend(distance) {
  const t = Math.max(0, Math.min(1, (1.9 - distance) / 0.38));
  return t * t * (3 - 2 * t);
}

export function decodeTerrariumHeight(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

export function sampleElevationGridBilinear(grid, width, height, u, v, wrapX = false) {
  if (!grid || !width || !height) return 0;
  const px = u * width - 0.5;
  const py = v * height - 0.5;
  const x0Raw = Math.floor(px);
  const y0Raw = Math.floor(py);
  const fx = px - x0Raw;
  const fy = py - y0Raw;
  const x0 = wrapX
    ? ((x0Raw % width) + width) % width
    : Math.max(0, Math.min(width - 1, x0Raw));
  const x1 = wrapX
    ? (((x0Raw + 1) % width) + width) % width
    : Math.max(0, Math.min(width - 1, x0Raw + 1));
  const y0 = Math.max(0, Math.min(height - 1, y0Raw));
  const y1 = Math.max(0, Math.min(height - 1, y0Raw + 1));
  const h00 = grid[y0 * width + x0];
  const h10 = grid[y0 * width + x1];
  const h01 = grid[y1 * width + x0];
  const h11 = grid[y1 * width + x1];
  const top = h00 + (h10 - h00) * fx;
  const bot = h01 + (h11 - h01) * fx;
  return top + (bot - top) * fy;
}

export function computeHorizonVisibility(worldPos, cameraPosition, globeRadius = 1) {
  const camDist = Math.max(
    globeRadius * 1.004,
    Math.hypot(cameraPosition.x, cameraPosition.y, cameraPosition.z),
  );
  const ptR = Math.max(
    globeRadius,
    Math.hypot(worldPos.x, worldPos.y, worldPos.z),
  );
  const cosAng =
    (worldPos.x * cameraPosition.x +
      worldPos.y * cameraPosition.y +
      worldPos.z * cameraPosition.z) /
    (ptR * camDist);
  const cCam = globeRadius / camDist;
  const sCam = Math.sqrt(Math.max(0, 1 - cCam * cCam));
  const cPt = Math.min(1, globeRadius / ptR);
  const sPt = Math.sqrt(Math.max(0, 1 - cPt * cPt));
  const minCos = cCam * cPt - sCam * sPt;
  const sinHor = Math.sqrt(Math.max(0, 1 - minCos * minCos));
  const feather = Math.max(0.0008, sinHor * 0.022);
  const lo = minCos - feather * 0.15;
  const hi = minCos + feather;
  const t = Math.max(0, Math.min(1, (cosAng - lo) / Math.max(1e-6, hi - lo)));
  return t * t * (3 - 2 * t);
}

// Shared GPU DEM elevation-draping helper for continuous surface overlays (lines, borders, arcs, zones, weather)
export const OVERLAY_DEM_LIFT_GLSL = `
  uniform sampler2D uDemMap;
  uniform float uHasDem;
  uniform float uOverlayRelief;
  uniform float uSurfaceBaseOffset;

  float decodeOverlayDem(vec3 rgb) {
    return (rgb.r * 255.0 * 256.0 + rgb.g * 255.0 + rgb.b * 255.0 / 256.0) - 32768.0;
  }

  float sampleOverlayDemBilinear(vec2 uv) {
    vec2 texSize = vec2(2048.0, 1024.0);
    vec2 px = uv * texSize - 0.5;
    vec2 f = fract(px);
    vec2 i0 = floor(px);
    vec2 i1 = i0 + 1.0;
    float minY = 0.5 / texSize.y;
    float maxY = 1.0 - minY;
    vec2 uv00 = vec2(fract((i0.x + 0.5) / texSize.x), clamp((i0.y + 0.5) / texSize.y, minY, maxY));
    vec2 uv10 = vec2(fract((i1.x + 0.5) / texSize.x), clamp((i0.y + 0.5) / texSize.y, minY, maxY));
    vec2 uv01 = vec2(fract((i0.x + 0.5) / texSize.x), clamp((i1.y + 0.5) / texSize.y, minY, maxY));
    vec2 uv11 = vec2(fract((i1.x + 0.5) / texSize.x), clamp((i1.y + 0.5) / texSize.y, minY, maxY));
    float h00 = decodeOverlayDem(texture2D(uDemMap, uv00).rgb);
    float h10 = decodeOverlayDem(texture2D(uDemMap, uv10).rgb);
    float h01 = decodeOverlayDem(texture2D(uDemMap, uv01).rgb);
    float h11 = decodeOverlayDem(texture2D(uDemMap, uv11).rgb);
    return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
  }

  vec3 liftByTerrainDem(vec3 pos) {
    vec3 d = normalize(pos);
    float lift = uSurfaceBaseOffset;
    if (uHasDem > 0.5 && uOverlayRelief > 0.0) {
      float u = fract(atan(d.z, -d.x) / 6.28318530718 + 1.0);
      float v = clamp(asin(clamp(d.y, -1.0, 1.0)) / 3.14159265359 + 0.5, 0.001, 0.999);
      float h = sampleOverlayDemBilinear(vec2(u, v));
      lift += max(0.0, h) * uOverlayRelief;
    }
    return pos + d * lift;
  }
`;

// Exact geometric Earth-sphere horizon occlusion with altitude-scaled angular feathering
// (prevents far-side bleed-through while staying 100% crisp at close zoom & 34° oblique tilt)
export const OVERLAY_HORIZON_GLSL = `
  float earthHorizonVisibility(vec3 worldPos) {
    float camDist = max(1.004, length(cameraPosition));
    float ptR = max(1.0, length(worldPos));
    vec3 camDir = cameraPosition / camDist;
    vec3 ptDir = worldPos / ptR;
    float cosAng = dot(ptDir, camDir);
    float cCam = 1.0 / camDist;
    float sCam = sqrt(max(0.0, 1.0 - cCam * cCam));
    float cPt = min(1.0, 1.0 / ptR);
    float sPt = sqrt(max(0.0, 1.0 - cPt * cPt));
    float minCos = cCam * cPt - sCam * sPt;
    float sinHor = sqrt(max(0.0, 1.0 - minCos * minCos));
    float feather = max(0.0008, sinHor * 0.022);
    return smoothstep(minCos - feather * 0.15, minCos + feather, cosAng);
  }
`;

function lonToTileX(lon, z) {
  const n = 1 << z;
  return Math.floor((((lon + 180) / 360) * n % n + n) % n);
}

function latToTileY(lat, z) {
  const clamped = Math.max(-MAX_MERC_LAT, Math.min(MAX_MERC_LAT, lat));
  const rad = clamped * DEG2RAD;
  const n = 1 << z;
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return Math.max(0, Math.min(n - 1, Math.floor(y)));
}

function tileToLon(x, z) {
  return (x / (1 << z)) * 360 - 180;
}

function tileToLat(y, z) {
  const n = Math.PI - (2 * Math.PI * y) / (1 << z);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

// Shared GLSL terrain helpers (Exact post-decode Terrarium bilinear + Swiss Tactical & 3D Satellite-Physical)
export const TERRAIN_SHADING_GLSL = `
  float decodeTerrarium(vec3 rgb) {
    return (rgb.r * 255.0 * 256.0 + rgb.g * 255.0 + rgb.b * 255.0 / 256.0) - 32768.0;
  }

  float sampleTerrariumBilinear(sampler2D tex, vec2 uv, vec2 texSize, bool wrapX) {
    vec2 px = uv * texSize - 0.5;
    vec2 f = fract(px);
    vec2 i0 = floor(px);
    vec2 i1 = i0 + 1.0;
    vec2 uv00 = (i0 + 0.5) / texSize;
    vec2 uv10 = (vec2(i1.x, i0.y) + 0.5) / texSize;
    vec2 uv01 = (vec2(i0.x, i1.y) + 0.5) / texSize;
    vec2 uv11 = (i1 + 0.5) / texSize;
    if (wrapX) {
      uv00.x = fract(uv00.x); uv10.x = fract(uv10.x);
      uv01.x = fract(uv01.x); uv11.x = fract(uv11.x);
    } else {
      uv00.x = clamp(uv00.x, 0.5 / texSize.x, 1.0 - 0.5 / texSize.x);
      uv10.x = clamp(uv10.x, 0.5 / texSize.x, 1.0 - 0.5 / texSize.x);
      uv01.x = clamp(uv01.x, 0.5 / texSize.x, 1.0 - 0.5 / texSize.x);
      uv11.x = clamp(uv11.x, 0.5 / texSize.x, 1.0 - 0.5 / texSize.x);
    }
    uv00.y = clamp(uv00.y, 0.5 / texSize.y, 1.0 - 0.5 / texSize.y);
    uv10.y = clamp(uv10.y, 0.5 / texSize.y, 1.0 - 0.5 / texSize.y);
    uv01.y = clamp(uv01.y, 0.5 / texSize.y, 1.0 - 0.5 / texSize.y);
    uv11.y = clamp(uv11.y, 0.5 / texSize.y, 1.0 - 0.5 / texSize.y);
    float h00 = decodeTerrarium(texture2D(tex, uv00).rgb);
    float h10 = decodeTerrarium(texture2D(tex, uv10).rgb);
    float h01 = decodeTerrarium(texture2D(tex, uv01).rgb);
    float h11 = decodeTerrarium(texture2D(tex, uv11).rgb);
    return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
  }

  // Swiss-cartography Tactical Topo & 4K 3D Earth color composer
  // Note: esriShade is multiplicative (1.0 on flat ground, 0.35-0.85 on steep Swiss cliffs)
  // while analyticShade provides rich multi-directional 3D slope illumination!
  vec3 composeTerrainColor(
    float elevM,
    float slope,
    float isOcean,
    float analyticShade,
    float esriShade,
    vec3 imageryRgb,
    float hasImagery,
    float mode,
    float contourMask,
    float bathyContour
  ) {
    float isPhysical = smoothstep(1.3, 1.7, mode);

    // Multiplicative Swiss relief: macro 3D hills/valleys * micro cliff carving (zero washed-out flatness!)
    float swissMult = pow(clamp(esriShade, 0.25, 1.0), 1.35);
    float macroLight = mix(0.48, 1.38, pow(clamp(analyticShade, 0.0, 1.0), 1.05));
    float totalRelief = clamp(macroLight * swissMult, 0.28, 1.48);

    // Deep seamless ocean bathymetry (mid-ocean ridges, trenches, shelves — ZERO Esri Arctic ice-seam step!)
    float depthT = clamp(-elevM / 6200.0, 0.0, 1.0);
    float shelf = (1.0 - smoothstep(0.0, 0.11, depthT));
    float ridgeShade = mix(0.76, 1.24, clamp(analyticShade, 0.0, 1.0));

    vec3 tacOcean = mix(vec3(0.036, 0.088, 0.172), vec3(0.010, 0.022, 0.052), pow(depthT, 0.58));
    tacOcean += vec3(0.028, 0.135, 0.195) * shelf * 0.78;
    tacOcean *= ridgeShade;
    tacOcean = mix(tacOcean, vec3(0.24, 0.52, 0.74), bathyContour * 0.22);

    vec3 physOcean = mix(vec3(0.032, 0.165, 0.315), vec3(0.010, 0.044, 0.125), pow(depthT, 0.55));
    physOcean += vec3(0.045, 0.285, 0.355) * shelf * 0.82;
    physOcean *= mix(0.84, 1.18, clamp(analyticShade, 0.0, 1.0));

    // 10X Tactical Dark Topo Land (pure Swiss aerospace cartography — zero muddy brown bleed!)
    float eFlat = clamp(elevM / 260.0, 0.0, 1.0);
    float eHill = clamp((elevM - 200.0) / 950.0, 0.0, 1.0);
    float eMtn  = clamp((elevM - 1050.0) / 2300.0, 0.0, 1.0);
    float ePeak = clamp((elevM - 3250.0) / 2500.0, 0.0, 1.0);

    vec3 tacFlat = mix(vec3(0.072, 0.112, 0.128), vec3(0.118, 0.156, 0.166), eFlat);
    vec3 tacHill = mix(tacFlat, vec3(0.198, 0.205, 0.198), smoothstep(0.0, 1.0, eHill));
    vec3 tacMtn  = mix(tacHill, vec3(0.365, 0.310, 0.258), smoothstep(0.0, 1.0, eMtn));
    vec3 tacPeak = mix(tacMtn,  vec3(0.84,  0.89,  0.95),  smoothstep(0.0, 1.0, ePeak));

    vec3 tacLand = tacPeak * totalRelief;
    // Crisp windward granite/alpine ridge specular highlight
    float ridgeRim = smoothstep(0.16, 0.72, slope) * smoothstep(0.55, 0.96, analyticShade);
    tacLand += vec3(0.16, 0.145, 0.13) * ridgeRim * 0.55;
    // Razor-sharp glacial-cyan / silver topographic elevation contours
    tacLand = mix(tacLand, vec3(0.56, 0.78, 0.94), contourMask * 0.30);

    // 4K 3D Earth Land (Real Satellite Imagery * Multiplicative Swiss Hillshade!)
    vec3 physFallback = mix(vec3(0.14, 0.28, 0.19), vec3(0.26, 0.36, 0.22), eFlat);
    physFallback = mix(physFallback, vec3(0.45, 0.41, 0.27), smoothstep(0.0, 1.0, eHill));
    physFallback = mix(physFallback, vec3(0.52, 0.40, 0.31), smoothstep(0.0, 1.0, eMtn));
    physFallback = mix(physFallback, vec3(0.92, 0.94, 0.97), smoothstep(0.0, 1.0, ePeak));

    vec3 physBase = hasImagery > 0.5 ? imageryRgb : physFallback;
    // Gentle filmic vibrancy & contrast boost so orbital 3D Earth pops crisply
    float luma = dot(physBase, vec3(0.299, 0.587, 0.114));
    physBase = mix(vec3(luma), physBase, hasImagery > 0.5 ? 1.15 : 1.0);
    // Keep flat plains clean while carving dramatic shadow depth into mountains & canyons
    float physRelief = mix(0.58, 1.24, pow(clamp(analyticShade, 0.0, 1.0), 0.95)) * pow(clamp(esriShade, 0.30, 1.0), 1.18);
    vec3 physLand = physBase * physRelief;
    physLand += vec3(0.09, 0.10, 0.12) * ridgeRim * smoothstep(1300.0, 4200.0, elevM);
    physLand = mix(physLand, vec3(0.12, 0.12, 0.10), contourMask * 0.07);

    vec3 oceanCol = mix(tacOcean, physOcean, isPhysical);
    vec3 landCol = mix(tacLand, physLand, isPhysical);
    return mix(landCol, oceanCol, isOcean);
  }
`;

// Curved 56x56 spherical grid patch for high-res zoom-in DEM + Imagery + Hillshade tiles
function createTilePatchGeometry(z, x, y, latLonToVec3, baseRadius, segs = 56) {
  const lonW = tileToLon(x, z);
  const lonE = tileToLon(x + 1, z);
  const latN = tileToLat(y, z);
  const latS = tileToLat(y + 1, z);

  const vertCount = (segs + 1) * (segs + 1);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  let ptr = 0;
  let uvPtr = 0;
  for (let iy = 0; iy <= segs; iy++) {
    const ty = iy / segs;
    const lat = tileToLat(y + ty, z);
    for (let ix = 0; ix <= segs; ix++) {
      const tx = ix / segs;
      const lon = lonW + (lonE - lonW) * tx;
      const v = latLonToVec3(lat, lon, baseRadius);
      positions[ptr] = v.x;
      positions[ptr + 1] = v.y;
      positions[ptr + 2] = v.z;
      const len = v.length() || 1;
      normals[ptr] = v.x / len;
      normals[ptr + 1] = v.y / len;
      normals[ptr + 2] = v.z / len;
      ptr += 3;

      uvs[uvPtr] = tx;
      uvs[uvPtr + 1] = 1 - ty;
      uvPtr += 2;
    }
  }

  for (let iy = 0; iy < segs; iy++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iy * (segs + 1) + ix;
      const b = a + 1;
      const c = a + (segs + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();

  return { geo, centerLat: (latN + latS) * 0.5, centerLon: (lonW + lonE) * 0.5 };
}

function createTerrainTileMaterial(
  demTex,
  { mode = 1, tileZoom = 5, sunDir, reliefScale = TERRAIN_RELIEF_SCALE, globalOceanMask = null },
) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDemTile: { value: demTex },
      uImageryTile: { value: demTex },
      uHasImagery: { value: 0.0 },
      uHillshadeTile: { value: demTex },
      uHasHillshade: { value: 0.0 },
      uHydroTile: { value: demTex },
      uHasHydroTile: { value: 0.0 },
      uHasOceanMask: { value: 0.0 },
      uGlobalOceanMask: { value: globalOceanMask || demTex },
      uHasGlobalOceanMask: { value: globalOceanMask ? 1.0 : 0.0 },
      uSurfaceMode: { value: mode },
      uTileZoom: { value: tileZoom },
      uOpacity: { value: 0 },
      // Unified terrain relief scale matched 1:1 with pinned surface nodes across every LOD
      uReliefScale: { value: reliefScale },
      uSunDir: { value: sunDir.clone() },
      uSolar: {value:0},
    },
    vertexShader: `
      uniform sampler2D uDemTile;
      uniform float uReliefScale;
      varying vec2 vUv;
      varying vec3 vSphereDir;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      varying float vElev;
      varying float vCamDist;

      float decodeTerrariumV(vec3 rgb) {
        return (rgb.r * 255.0 * 256.0 + rgb.g * 255.0 + rgb.b * 255.0 / 256.0) - 32768.0;
      }

      float sampleTileDemBilinearV(sampler2D tex, vec2 uv) {
        vec2 texSize = vec2(256.0, 256.0);
        vec2 px = uv * texSize - 0.5;
        vec2 f = fract(px);
        vec2 i0 = floor(px);
        vec2 i1 = i0 + 1.0;
        vec2 lo = vec2(0.5) / texSize;
        vec2 hi = vec2(1.0) - lo;
        vec2 uv00 = clamp((i0 + 0.5) / texSize, lo, hi);
        vec2 uv10 = clamp((vec2(i1.x, i0.y) + 0.5) / texSize, lo, hi);
        vec2 uv01 = clamp((vec2(i0.x, i1.y) + 0.5) / texSize, lo, hi);
        vec2 uv11 = clamp((i1 + 0.5) / texSize, lo, hi);
        float h00 = decodeTerrariumV(texture2D(tex, uv00).rgb);
        float h10 = decodeTerrariumV(texture2D(tex, uv10).rgb);
        float h01 = decodeTerrariumV(texture2D(tex, uv01).rgb);
        float h11 = decodeTerrariumV(texture2D(tex, uv11).rgb);
        return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
      }

      void main() {
        vUv = uv;
        vSphereDir = normalize(position);
        float h = sampleTileDemBilinearV(uDemTile, uv);
        vElev = h;
        // True seamless radial 3D vertex displacement (shared tile borders sample identical DEM elevation -> zero seams!)
        float disp = max(0.0, h) * uReliefScale;
        vec3 displaced = position + normal * disp;
        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vec3 toCam = cameraPosition - worldPos.xyz;
        vCamDist = length(toCam);
        vViewDirWorld = normalize(toCam);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform sampler2D uDemTile;
      uniform sampler2D uImageryTile;
      uniform float uHasImagery;
      uniform sampler2D uHillshadeTile;
      uniform float uHasHillshade;
      uniform sampler2D uHydroTile;
      uniform float uHasHydroTile;
      uniform float uHasOceanMask;
      uniform sampler2D uGlobalOceanMask;
      uniform float uHasGlobalOceanMask;
      uniform float uSurfaceMode;
      uniform float uTileZoom;
      uniform float uOpacity;
      uniform vec3 uSunDir;
      uniform float uSolar;
      varying vec2 vUv;
      varying vec3 vSphereDir;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      varying float vElev;
      varying float vCamDist;

      ${TERRAIN_SHADING_GLSL}
      ${HYDRO_SHADING_GLSL}

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDirWorld);
        float ndotv = dot(N, V);
        if (ndotv < 0.02) discard;

        float texel = 1.0 / 256.0;
        vec2 tSize = vec2(256.0, 256.0);
        float hC = sampleTerrariumBilinear(uDemTile, vUv, tSize, false);
        float hL = sampleTerrariumBilinear(uDemTile, clamp(vUv - vec2(texel, 0.0), 0.002, 0.998), tSize, false);
        float hR = sampleTerrariumBilinear(uDemTile, clamp(vUv + vec2(texel, 0.0), 0.002, 0.998), tSize, false);
        float hD = sampleTerrariumBilinear(uDemTile, clamp(vUv - vec2(0.0, texel), 0.002, 0.998), tSize, false);
        float hU = sampleTerrariumBilinear(uDemTile, clamp(vUv + vec2(0.0, texel), 0.002, 0.998), tSize, false);

        float metersPerPx = 156543.0 / pow(2.0, uTileZoom);
        float reliefGain = mix(3.4, 2.1, clamp((uTileZoom - 4.0) / 5.0, 0.0, 1.0));
        float dx = ((hR - hL) / (2.0 * metersPerPx)) * reliefGain;
        float dy = ((hU - hD) / (2.0 * metersPerPx)) * reliefGain;

        vec3 up = vec3(0.0, 1.0, 0.0);
        vec3 east = normalize(cross(up, N) + vec3(0.0001, 0.0, 0.0));
        vec3 north = normalize(cross(N, east));
        vec3 perturbedN = normalize(N - east * dx - north * dy);

        float slope = clamp(length(vec2(dx, dy)) * 1.1, 0.0, 1.0);

        // Sample 512x512 padded (6px seamless bleed) multi-channel hydrography tile:
        // R = lakes/reservoirs/wide river polygons (w/ island holes), G = primary rivers,
        // B = secondary tributaries/canals, A = exact OSM vector ocean mask!
        vec4 hydroC = vec4(0.0);
        float lakeNearMin = 0.0;
        float lakeWideAvg = 0.0;
        float riverHalo = 0.0;
        if (uHasHydroTile > 0.5) {
          float hSize = ${HYDRO_TILE_SIZE.toFixed(1)};
          float hPad = ${HYDRO_TILE_PAD.toFixed(1)};
          float hInner = ${HYDRO_TILE_INNER.toFixed(1)};
          vec2 hUv = (vec2(hPad) + vUv * hInner) / hSize;
          hydroC = texture2D(uHydroTile, hUv);

          // 6px bleed border guarantees 100% seam-free shoreline & bank-casing neighborhoods across tiles!
          float d1 = 1.4 / hSize;
          float d2 = 3.5 / hSize;
          vec3 hL1 = texture2D(uHydroTile, hUv - vec2(d1, 0.0)).rgb;
          vec3 hR1 = texture2D(uHydroTile, hUv + vec2(d1, 0.0)).rgb;
          vec3 hD1 = texture2D(uHydroTile, hUv - vec2(0.0, d1)).rgb;
          vec3 hU1 = texture2D(uHydroTile, hUv + vec2(0.0, d1)).rgb;
          lakeNearMin = min(min(hL1.r, hR1.r), min(hD1.r, hU1.r));
          riverHalo = max(
            max(max(hL1.g, hR1.g), max(hD1.g, hU1.g)),
            max(max(hL1.b, hR1.b), max(hD1.b, hU1.b)) * 0.65
          );

          float wL = texture2D(uHydroTile, hUv - vec2(d2, 0.0)).r;
          float wR = texture2D(uHydroTile, hUv + vec2(d2, 0.0)).r;
          float wD = texture2D(uHydroTile, hUv - vec2(0.0, d2)).r;
          float wU = texture2D(uHydroTile, hUv + vec2(0.0, d2)).r;
          float d2d = d2 * 0.7071;
          float wNW = texture2D(uHydroTile, hUv + vec2(-d2d, d2d)).r;
          float wNE = texture2D(uHydroTile, hUv + vec2(d2d, d2d)).r;
          float wSW = texture2D(uHydroTile, hUv + vec2(-d2d, -d2d)).r;
          float wSE = texture2D(uHydroTile, hUv + vec2(d2d, -d2d)).r;
          lakeWideAvg = (wL + wR + wD + wU + wNW + wNE + wSW + wSE) * 0.125;
        }

        // Exact ocean classification:
        // 1. Live OSM ocean polygon mask (keeps Netherlands, Death Valley, Dead Sea & Caspian Depression dry!)
        // 2. Fallback to global 50m coastline ocean mask when offline
        // 3. Last-resort DEM sea-level threshold
        float isOcean;
        if (uHasHydroTile > 0.5 && uHasOceanMask > 0.5) {
          isOcean = hydroC.a;
        } else if (uHasGlobalOceanMask > 0.5) {
          vec3 sd = normalize(vSphereDir);
          float eqU = fract(atan(sd.z, -sd.x) / 6.28318530718 + 1.0);
          float eqV = clamp(asin(clamp(sd.y, -1.0, 1.0)) / 3.14159265359 + 0.5, 0.001, 0.999);
          float globOcean = texture2D(uGlobalOceanMask, vec2(eqU, eqV)).r;
          isOcean = globOcean * (1.0 - smoothstep(-2.0, 14.0, hC));
        } else {
          isOcean = (1.0 - smoothstep(-4.0, 2.0, hC));
        }

        // Multi-directional analytical hillshade + multiplicative Esri Swiss Hillshade for razor-sharp crags!
        vec3 sunNW = normalize(north * 0.58 - east * 0.54 + N * 0.61);
        vec3 fillW = normalize(-east * 0.72 - north * 0.25 + N * 0.65);
        float analyticShade = clamp(dot(perturbedN, sunNW) * 0.74 + dot(perturbedN, fillW) * 0.26, 0.0, 1.0);
        float esriShade = uHasHillshade > 0.5 ? texture2D(uHillshadeTile, vUv).r : 1.0;

        // Subtle valley crevice occlusion for crisp canyon & ridge depth
        float laplacian = (hL + hR + hD + hU - 4.0 * hC);
        float valleyAo = 1.0 - clamp(laplacian / (400.0 * mix(1.0, 0.45, clamp((uTileZoom - 5.0) / 4.0, 0.0, 1.0))), 0.0, 0.28);
        analyticShade *= valleyAo;

        vec3 imgRgb = uHasImagery > 0.5 ? texture2D(uImageryTile, vUv).rgb : vec3(0.0);

        // Analytical razor-sharp fwidth() topographic & bathymetric elevation contours
        float stepMinor = uTileZoom >= 8.0 ? 50.0 : uTileZoom >= 6.0 ? 150.0 : 300.0;
        float stepMajor = stepMinor * 4.0;
        float fMinor = abs(fract(hC / stepMinor + 0.5) - 0.5) / max(0.0001, fwidth(hC / stepMinor));
        float fMajor = abs(fract(hC / stepMajor + 0.5) - 0.5) / max(0.0001, fwidth(hC / stepMajor));
        float lineMinor = (1.0 - smoothstep(0.0, 1.3, fMinor)) * 0.42;
        float lineMajor = (1.0 - smoothstep(0.0, 1.5, fMajor)) * 0.88;
        float contourMask = max(lineMinor, lineMajor) * (1.0 - isOcean) * smoothstep(20.0, 120.0, hC);
        // Suppress elevation contour lines cleanly across lakes, reservoirs & wide river polygons!
        contourMask *= 1.0 - smoothstep(0.08, 0.48, hydroC.r);

        float fBathy = abs(fract(-hC / 1000.0 + 0.5) - 0.5) / max(0.0001, fwidth(-hC / 1000.0));
        float bathyContour = (1.0 - smoothstep(0.0, 1.4, fBathy)) * isOcean * (1.0 - smoothstep(-500.0, -120.0, hC));

        vec3 col = composeTerrainColor(
          hC,
          slope,
          isOcean,
          analyticShade,
          esriShade,
          imgRgb,
          uHasImagery,
          uSurfaceMode,
          contourMask,
          bathyContour
        );

        // Composite surface-integrated physical rivers, lakes, reservoirs & wide river polygons
        // BEFORE atmospheric haze so distant alpine lakes & rivers fade naturally into 3D mountain haze!
        if (uHasHydroTile > 0.5) {
          float detailZoom = clamp((uTileZoom - 3.0) / 6.0, 0.0, 1.0);
          col = applyHydrography(
            col,
            isOcean,
            N,
            V,
            normalize(uSunDir),
            hC,
            analyticShade,
            uSurfaceMode,
            uHasImagery,
            detailZoom,
            hydroC.r,
            lakeNearMin,
            lakeWideAvg,
            hydroC.g,
            hydroC.b,
            riverHalo
          );
        }

        // Atmospheric aerial-perspective depth haze on grazing oblique angles (gives true 3D mountain depth!)
        float horizonHaze = pow(1.0 - clamp(ndotv, 0.0, 1.0), 2.4) * (1.0 - smoothstep(0.05, 0.65, ndotv));
        vec3 hazeCol = uSurfaceMode > 1.5 ? vec3(0.46, 0.62, 0.82) : vec3(0.10, 0.19, 0.30);
        col = mix(col, hazeCol, horizonHaze * 0.36);

        if(uSolar > 0.5) {
          vec3 L=normalize(uSunDir);
          float mu=dot(N,L);
          float day=smoothstep(-0.10,0.16,mu);
          float dusk=(mu+0.015)/0.075;
          float shadow=clamp(dot(perturbedN,L)-mu,-0.5,0.5);
          col *= mix(vec3(0.24,0.30,0.44),mix(vec3(0.95,0.98,1.04),vec3(1.16,1.12,1.04),smoothstep(0.0,0.75,mu)),day);
          col *= 1.0+day*shadow*(1.0-isOcean)*0.34;
          col += vec3(1.0,0.44,0.16)*exp(-dusk*dusk)*mix(0.26,0.18,isOcean);
          float spec=clamp(dot(reflect(-L,N),V),0.0,1.0);
          col += vec3(1.0,0.92,0.78)*isOcean*day*(0.72*pow(spec,64.0)+0.28*pow(spec,12.0))*0.31;
        }

        // Seamless opaque tile blending (zero translucent edge gaps between neighboring tiles!)
        float alpha = uOpacity * smoothstep(0.02, 0.10, ndotv);

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), alpha);
      }
    `,
    transparent: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
}

export function createTerrainSystem({
  scene,
  earthMaterial,
  oceanMask = null,
  latLonToVec3,
  GLOBE_RADIUS,
  overlayUniforms = null,
}) {
  const terrainGroup = new THREE.Group();
  terrainGroup.visible = false;
  scene.add(terrainGroup);

  const tilesGroup = new THREE.Group();
  terrainGroup.add(tilesGroup);

  const hydroRasterizer = createHydroTileRasterizer();

  let mode = "obsidian"; // "obsidian" | "terrain" | "physical"
  let assetsPromise = null;
  let assetsLoaded = false;
  let demTexture = null;
  let demElevGrid = null;
  let demWidth = 0;
  let demHeight = 0;
  let globalImageryTex = null;
  let globalHillshadeTex = null;
  let globalHydroTex = null;
  let neRivers = null;
  let neLakes = null;
  let hydroRiverCount = 8673;
  let hydroLakeCount = 3143;
  let landformBaseCount = 619;
  let landforms = [];

  // Reusable 256x256 offscreen canvas for decoding loaded z4..z9 Terrarium DEM tiles
  let tileDecodeCanvas = null;
  let tileDecodeCtx = null;

  // Live Zoom-In Multi-Layer Tile Cache (DEM + Imagery + Hillshade + 512x512 Hydro, LRU max 110 GPU tiles)
  const tileCache = new Map();
  const inflightTiles = new Set();
  const retryAfter = new Map();
  const MAX_CACHED_TILES = 110;
  let lastTileUpdateMs = 0;
  let activeTileZoom = 3;
  let activeTilesCount = 0;
  let liveHydroTilesCount = 0;
  let activeReliefScale = 0;
  let activeTileBaseOffset = 0;
  let visibleZoomLevels = [];
  let visibleTilesSig = "";
  let demVersion = 0;

  function decodeImageToElevGrid(img) {
    if (!img || !img.width || !img.height) return null;
    try {
      const w = img.width;
      const h = img.height;
      let cx;
      if (w === 256 && h === 256) {
        if (!tileDecodeCanvas) {
          tileDecodeCanvas = document.createElement("canvas");
          tileDecodeCanvas.width = 256;
          tileDecodeCanvas.height = 256;
          tileDecodeCtx = tileDecodeCanvas.getContext("2d", { willReadFrequently: true });
        }
        cx = tileDecodeCtx;
      } else {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        cx = c.getContext("2d", { willReadFrequently: true });
      }
      if (!cx) return null;
      cx.drawImage(img, 0, 0);
      const data = cx.getImageData(0, 0, w, h).data;
      const grid = new Int16Array(w * h);
      for (let i = 0, p = 0; i < grid.length; i++, p += 4) {
        const meters = decodeTerrariumHeight(data[p], data[p + 1], data[p + 2]);
        grid[i] = Math.max(-32768, Math.min(32767, Math.round(meters)));
      }
      return { grid, width: w, height: h };
    } catch {
      return null;
    }
  }

  function sampleGlobalElevationMeters(lat, lon) {
    if (!demElevGrid || !demWidth || !demHeight) return 0;
    const u = ((((lon + 180) / 360) % 1) + 1) % 1;
    const v = Math.max(0, Math.min(1, (90 - lat) / 180));
    return sampleElevationGridBilinear(demElevGrid, demWidth, demHeight, u, v, true);
  }

  function sampleElevationAtLatLon(lat, lon) {
    if (mode === "obsidian" || !visibleZoomLevels.length || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      return { elevM: 0, baseOffset: 0, covered: false };
    }
    const clampedLat = Math.max(-MAX_MERC_LAT, Math.min(MAX_MERC_LAT, lat));
    const latRad = clampedLat * DEG2RAD;
    const mercNy = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) * 0.5;
    const normLon = ((((lon + 180) / 360) % 1) + 1) % 1;

    // Sample highest-resolution currently visible terrain tile matching what WebGL draws on top
    for (let i = 0; i < visibleZoomLevels.length; i++) {
      const z = visibleZoomLevels[i];
      const n = 1 << z;
      const gx = normLon * n;
      const gy = mercNy * n;
      const tx = Math.floor(gx) % n;
      const ty = Math.max(0, Math.min(n - 1, Math.floor(gy)));
      const entry =
        tileCache.get(`${imagerySource}:${imageryDate}:${z}/${tx}/${ty}`) ||
        tileCache.get(`${z}/${tx}/${ty}`);
      if (!entry || !entry.mesh.visible) continue;
      if (entry.mat.uniforms.uOpacity.value < 0.35 && i + 1 < visibleZoomLevels.length) {
        continue;
      }
      if (entry.elevGrid) {
        const u = gx - Math.floor(gx);
        const v = Math.max(0, Math.min(1, gy - ty));
        const elevM = Math.max(
          0,
          sampleElevationGridBilinear(entry.elevGrid, 256, 256, u, v, false),
        );
        return { elevM, baseOffset: TILE_BASE_OFFSET, covered: true };
      }
      // Fallback to global bilinear DEM if tile pixel decode was blocked
      const elevM = Math.max(0, sampleGlobalElevationMeters(lat, lon));
      return { elevM, baseOffset: TILE_BASE_OFFSET, covered: true };
    }
    return { elevM: 0, baseOffset: 0, covered: false };
  }

  function getSurfaceRadiusAtLatLon(lat, lon) {
    const s = sampleElevationAtLatLon(lat, lon);
    return GLOBE_RADIUS + s.baseOffset + s.elevM * activeReliefScale;
  }

  function getOceanSurfaceRadius() {
    return GLOBE_RADIUS + activeTileBaseOffset;
  }

  function pinToSurface(vec3) {
    if (!vec3) return vec3;
    const len = vec3.length();
    if (len < 0.0001) return vec3;
    const nx = vec3.x / len;
    const ny = Math.max(-1, Math.min(1, vec3.y / len));
    const nz = vec3.z / len;
    if (mode === "obsidian" || !visibleZoomLevels.length) {
      return new THREE.Vector3(nx * GLOBE_RADIUS, ny * GLOBE_RADIUS, nz * GLOBE_RADIUS);
    }
    const lat = Math.asin(ny) / DEG2RAD;
    let lon = Math.atan2(nz, -nx) / DEG2RAD - 180;
    if (lon < -180) lon += 360;
    if (lon > 180) lon -= 360;
    const r = getSurfaceRadiusAtLatLon(lat, lon);
    return new THREE.Vector3(nx * r, ny * r, nz * r);
  }

  function liftPosition(vec3) {
    return pinToSurface(vec3);
  }

  function loadImageTexture(url, { nearest = false, srgb = false, mipmaps = false } = {}) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const tex = new THREE.Texture(img);
        if (nearest) {
          tex.minFilter = THREE.NearestFilter;
          tex.magFilter = THREE.NearestFilter;
          tex.generateMipmaps = false;
        } else if (mipmaps) {
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.generateMipmaps = true;
          tex.anisotropy = 8;
        } else {
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.generateMipmaps = false;
        }
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        resolve(tex);
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  function fetchHydroTileJson(z, x, y) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 5500) : null;
    return fetch(`/api/globe/terrain-tile/hydro/${z}/${x}/${y}`, {
      credentials: "same-origin",
      signal: controller?.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .finally(() => {
        if (timer) clearTimeout(timer);
      });
  }

  function enrichCachedTilesWithNeHydro() {
    if (!neRivers && !neLakes) return;
    for (const entry of tileCache.values()) {
      if (!entry.needsNeEnrich) continue;
      const built = hydroRasterizer.rasterizeTile({
        z: entry.z,
        x: entry.x,
        y: entry.y,
        liveTile: entry.liveHydroTile || null,
        neRivers,
        neLakes,
      });
      if (!built?.tex) continue;
      entry.hydroTex?.dispose?.();
      entry.hydroTex = built.tex;
      entry.hydroLabels = built.labels || [];
      entry.needsNeEnrich = false;
      entry.mat.uniforms.uHydroTile.value = built.tex;
      entry.mat.uniforms.uHasHydroTile.value = 1.0;
      entry.mat.uniforms.uHasOceanMask.value = built.hasOceanMask ? 1.0 : 0.0;
    }
  }

  function loadGlobalTerrainAssets() {
    if (assetsPromise) return assetsPromise;
    assetsPromise = Promise.all([
      loadImageTexture("/data/terrain/dem-global.png", { nearest: true }),
      loadImageTexture("/data/terrain/earth-imagery-global.webp", { srgb: true, mipmaps: true }),
      loadImageTexture("/data/terrain/earth-hillshade-global.webp", { mipmaps: true }),
      loadImageTexture("/data/terrain/earth-hydro-global.png", { mipmaps: true }),
      fetch("/data/terrain/hydro-labels.json", { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch("/data/terrain/landforms.json", { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch("/data/terrain/rivers-10m.json", { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch("/data/terrain/lakes-10m.json", { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([dem, imagery, hillshade, globalHydro, hydroLabelsData, landformsData, riversData, lakesData]) => {
      if (dem) {
        dem.wrapS = THREE.RepeatWrapping;
        demTexture = dem;
        if (earthMaterial.uniforms.uDemMap) {
          earthMaterial.uniforms.uDemMap.value = dem;
          earthMaterial.uniforms.uHasDem.value = 1.0;
        }
        if (overlayUniforms) {
          overlayUniforms.uDemMap.value = dem;
          overlayUniforms.uHasDem.value = 1.0;
        }
        const decoded = decodeImageToElevGrid(dem.image);
        if (decoded) {
          demElevGrid = decoded.grid;
          demWidth = decoded.width;
          demHeight = decoded.height;
          demVersion++;
        }
      }
      if (imagery) {
        imagery.wrapS = THREE.RepeatWrapping;
        globalImageryTex = imagery;
        if (earthMaterial.uniforms.uGlobalImagery) {
          earthMaterial.uniforms.uGlobalImagery.value = imagery;
          earthMaterial.uniforms.uHasGlobalImagery.value = 1.0;
        }
      }
      if (hillshade) {
        hillshade.wrapS = THREE.RepeatWrapping;
        globalHillshadeTex = hillshade;
        if (earthMaterial.uniforms.uGlobalHillshade) {
          earthMaterial.uniforms.uGlobalHillshade.value = hillshade;
          earthMaterial.uniforms.uHasGlobalHillshade.value = 1.0;
        }
      }
      if (globalHydro) {
        globalHydro.wrapS = THREE.RepeatWrapping;
        globalHydro.premultiplyAlpha = false;
        globalHydroTex = globalHydro;
        if (earthMaterial.uniforms.uGlobalHydro) {
          earthMaterial.uniforms.uGlobalHydro.value = globalHydro;
          earthMaterial.uniforms.uHasGlobalHydro.value = 1.0;
        }
      }
      if (riversData?.rivers) {
        neRivers = riversData.rivers;
        hydroRiverCount = riversData.count || riversData.rivers.length;
      } else if (hydroLabelsData?.riverCount) {
        hydroRiverCount = hydroLabelsData.riverCount;
      }
      if (lakesData?.lakes) {
        neLakes = lakesData.lakes;
        hydroLakeCount = lakesData.count || lakesData.lakes.length;
      } else if (hydroLabelsData?.lakeCount) {
        hydroLakeCount = hydroLabelsData.lakeCount;
      }
      const baseLandforms = landformsData?.items || [];
      if (baseLandforms.length) landformBaseCount = baseLandforms.length;
      const curatedHydroLabels = hydroLabelsData?.items || [];
      landforms = [...baseLandforms, ...curatedHydroLabels].sort((a, b) => a.r - b.r);
      enrichCachedTilesWithNeHydro();
      assetsLoaded = true;
    });
    return assetsPromise;
  }

  function setMode(nextMode) {
    const clean =
      nextMode === "physical"
        ? "physical"
        : nextMode === "terrain"
          ? "terrain"
          : "obsidian";
    mode = clean;
    const modeNum = clean === "physical" ? 2.0 : clean === "terrain" ? 1.0 : 0.0;
    if (earthMaterial.uniforms.uSurfaceMode) {
      earthMaterial.uniforms.uSurfaceMode.value = modeNum;
    }
    if (overlayUniforms) {
      if (overlayUniforms.uSurfaceMode) {
        overlayUniforms.uSurfaceMode.value = modeNum;
      }
      if (clean === "obsidian") {
        overlayUniforms.uOverlayRelief.value = 0.0;
        if (overlayUniforms.uSurfaceBaseOffset) {
          overlayUniforms.uSurfaceBaseOffset.value = 0.0;
        }
      }
    }
    if (clean === "obsidian") {
      activeReliefScale = 0;
      activeTileBaseOffset = 0;
      visibleZoomLevels = [];
      visibleTilesSig = "";
    }
    demVersion++;
    terrainGroup.visible = clean !== "obsidian";
    for (const entry of tileCache.values()) {
      entry.mat.uniforms.uSurfaceMode.value = modeNum;
    }
    if (clean !== "obsidian" && !assetsLoaded) {
      loadGlobalTerrainAssets();
    }
  }

  function disposeTileEntry(entry) {
    tilesGroup.remove(entry.mesh);
    entry.geo.dispose();
    entry.mat.dispose();
    entry.demTex?.dispose?.();
    entry.imageryTex?.dispose?.();
    entry.hillshadeTex?.dispose?.();
    entry.hydroTex?.dispose?.();
  }

  function pruneTileCache() {
    if (tileCache.size <= MAX_CACHED_TILES) return;
    const sorted = [...tileCache.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    const excess = tileCache.size - MAX_CACHED_TILES;
    for (let i = 0; i < excess; i++) {
      const [key, entry] = sorted[i];
      if (entry.mesh.visible) continue;
      disposeTileEntry(entry);
      tileCache.delete(key);
    }
  }

  let imagerySource = "imagery"; // "imagery" | "viirs-day" | "viirs-night"
  let imageryDate = "";
  let sourceEpoch = 0;

  function setImagerySource(nextSource = "imagery", nextDate = "") {
    const clean = ["imagery", "viirs-day", "viirs-night"].includes(nextSource)
      ? nextSource
      : "imagery";
    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(nextDate || "")) ? String(nextDate) : "";
    if (clean === imagerySource && cleanDate === imageryDate) return;
    imagerySource = clean;
    imageryDate = cleanDate;
    sourceEpoch += 1;
    for (const entry of tileCache.values()) {
      disposeTileEntry(entry);
    }
    tileCache.clear();
    inflightTiles.clear();
    retryAfter.clear();
    visibleZoomLevels = [];
    visibleTilesSig = "";
    demVersion++;
  }

  function requestTile(z, x, y, sunDir) {
    const key = `${imagerySource}:${imageryDate}:${z}/${x}/${y}`;
    if (tileCache.has(key) || inflightTiles.has(key) || (retryAfter.get(key) || 0) > performance.now()) return;
    retryAfter.delete(key);
    inflightTiles.add(key);
    const reqEpoch = sourceEpoch;
    const backoff = () => {
      if (reqEpoch !== sourceEpoch) return;
      inflightTiles.delete(key);
      if (retryAfter.size >= 256) retryAfter.delete(retryAfter.keys().next().value);
      retryAfter.set(key, performance.now() + 15000);
    };

    const imgQs = imageryDate && (imagerySource === "viirs-day" || imagerySource === "viirs-night")
      ? `?date=${encodeURIComponent(imageryDate)}`
      : "";
    const imgUrl = `/api/globe/terrain-tile/${imagerySource}/${z}/${x}/${y}${imgQs}`;

    // Progressive Non-Blocking Tile Pipeline:
    // Start DEM, Imagery, Hillshade, and OSM Hydrography in parallel, but render the
    // 3D tile IMMEDIATELY once DEM + Imagery resolve; attach Hillshade & Hydro asynchronously
    // without blocking tile reveal or hitching pan/zoom frames!
    const hillshadePromise = loadImageTexture(`/api/globe/terrain-tile/hillshade/${z}/${x}/${y}`).catch(() => null);
    const hydroPromise = fetchHydroTileJson(z, x, y).catch(() => null);

    Promise.all([
      loadImageTexture(`/api/globe/terrain-tile/dem/${z}/${x}/${y}`, { nearest: true }),
      loadImageTexture(imgUrl, { srgb: true }),
    ])
      .then(([demTex, imageryTex]) => {
        if (reqEpoch === sourceEpoch) inflightTiles.delete(key);
        if (reqEpoch !== sourceEpoch || !demTex || (!imageryTex && mode === "physical")) {
          backoff();
          demTex?.dispose?.();
          imageryTex?.dispose?.();
          hillshadePromise.then((t) => t?.dispose?.());
          return;
        }
        const segs = z >= 7 ? 56 : z >= 5 ? 48 : 36;
        const { geo } = createTilePatchGeometry(
          z,
          x,
          y,
          latLonToVec3,
          GLOBE_RADIUS + TILE_BASE_OFFSET,
          segs,
        );
        const modeNum = mode === "physical" ? 2.0 : mode === "terrain" ? 1.0 : 0.0;
        const mat = createTerrainTileMaterial(demTex, {
          mode: modeNum,
          tileZoom: z,
          sunDir,
          reliefScale: activeReliefScale,
          globalOceanMask: oceanMask,
        });
        if (imageryTex) {
          mat.uniforms.uImageryTile.value = imageryTex;
          mat.uniforms.uHasImagery.value = 1.0;
        }

        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = 1;
        mesh.visible = false;
        tilesGroup.add(mesh);

        const decodedTile = decodeImageToElevGrid(demTex.image);
        const entry = {
          mesh,
          mat,
          geo,
          demTex,
          imageryTex,
          hillshadeTex: null,
          hydroTex: null,
          liveHydroTile: null,
          hasLiveHydro: false,
          hydroLabels: [],
          needsNeEnrich: false,
          elevGrid: decodedTile?.grid || null,
          z,
          x,
          y,
          lastUsed: performance.now(),
          targetOpacity: 0,
        };
        tileCache.set(key, entry);
        demVersion++;
        pruneTileCache();

        // Progressive upgrade #1: attach Swiss hillshade texture once ready
        hillshadePromise.then((hillshadeTex) => {
          if (!hillshadeTex) return;
          if (reqEpoch !== sourceEpoch || tileCache.get(key) !== entry) {
            hillshadeTex.dispose?.();
            return;
          }
          entry.hillshadeTex = hillshadeTex;
          mat.uniforms.uHillshadeTile.value = hillshadeTex;
          mat.uniforms.uHasHillshade.value = 1.0;
        });

        // Progressive upgrade #2: rasterize & attach live OSM hydrography off the hot pan/zoom frame
        hydroPromise.then((liveHydroTile) => {
          if (reqEpoch !== sourceEpoch || tileCache.get(key) !== entry) return;
          const scheduleHydro =
            typeof requestIdleCallback === "function"
              ? (fn) => requestIdleCallback(fn, { timeout: 120 })
              : (fn) => setTimeout(fn, 16);
          scheduleHydro(() => {
            if (reqEpoch !== sourceEpoch || tileCache.get(key) !== entry) return;
            const builtHydro = hydroRasterizer.rasterizeTile({
              z,
              x,
              y,
              liveTile: liveHydroTile,
              neRivers,
              neLakes,
            });
            const hydroTex = builtHydro?.tex || null;
            if (hydroTex) {
              entry.hydroTex = hydroTex;
              mat.uniforms.uHydroTile.value = hydroTex;
              mat.uniforms.uHasHydroTile.value = 1.0;
              mat.uniforms.uHasOceanMask.value = builtHydro.hasOceanMask ? 1.0 : 0.0;
            }
            const needsNeEnrich =
              (!neRivers || !neLakes) &&
              (!liveHydroTile || z <= 5 || (liveHydroTile.src === "versatiles" && z < 9));
            entry.liveHydroTile = needsNeEnrich ? liveHydroTile : null;
            entry.hasLiveHydro = Boolean(liveHydroTile);
            entry.hydroLabels = builtHydro?.labels || [];
            entry.needsNeEnrich = needsNeEnrich;
          });
        });
      })
      .catch(backoff);
  }

  function update({ camLatDeg, camLonDeg, distance, dt, sunDir,solar=false }) {
    const zoomFactor = THREE.MathUtils.clamp((2.6 - distance) / 1.58, 0, 1);
    if (earthMaterial.uniforms.uZoomFactor) {
      earthMaterial.uniforms.uZoomFactor.value = zoomFactor;
    }

    if (mode === "obsidian") {
      activeTileZoom = 3;
      activeTilesCount = 0;
      liveHydroTilesCount = 0;
      activeReliefScale = 0;
      activeTileBaseOffset = 0;
      if (overlayUniforms) {
        overlayUniforms.uOverlayRelief.value = 0.0;
        if (overlayUniforms.uSurfaceBaseOffset) {
          overlayUniforms.uSurfaceBaseOffset.value = 0.0;
        }
      }
      return;
    }

    const reliefBlend = computeTerrainReliefBlend(distance);
    activeReliefScale = TERRAIN_RELIEF_SCALE * reliefBlend;

    // Deep high-resolution LOD ladder (clamped to z7 for VIIRS Night, z9 for VIIRS Day / Esri)
    const maxZForSource = imagerySource === "viirs-night" ? 7 : 9;
    let targetZ = 0;
    if (distance < 1.028) targetZ = Math.min(9, maxZForSource);
    else if (distance < 1.055) targetZ = Math.min(8, maxZForSource);
    else if (distance < 1.115) targetZ = Math.min(7, maxZForSource);
    else if (distance < 1.24) targetZ = 6;
    else if (distance < 1.48) targetZ = 5;
    else if (distance < 1.9) targetZ = 4;

    activeTileZoom = targetZ || 3;
    const now = performance.now();

    const desiredKeys = new Set();
    if (targetZ >= 4) {
      const n = 1 << targetZ;
      const cx = lonToTileX(camLonDeg, targetZ);
      const cy = latToTileY(camLatDeg, targetZ);
      const rad = targetZ >= 6 ? 2 : 1;
      for (let dy = -rad; dy <= rad; dy++) {
        const ty = cy + dy;
        if (ty < 0 || ty >= n) continue;
        for (let dx = -rad; dx <= rad; dx++) {
          if (dx * dx + dy * dy > rad * rad + 1) continue;
          const tx = ((cx + dx) % n + n) % n;
          desiredKeys.add(`${imagerySource}:${imageryDate}:${targetZ}/${tx}/${ty}`);
        }
      }

      if (now - lastTileUpdateMs > 100) {
        lastTileUpdateMs = now;
        for (const key of desiredKeys) {
          if (!tileCache.has(key) && inflightTiles.size < 22) {
            const coordPart = key.slice(key.lastIndexOf(":") + 1);
            const [zs, xs, ys] = coordPart.split("/");
            requestTile(Number(zs), Number(xs), Number(ys), sunDir);
          }
        }
      }
    }

    // Keep parent/previous LOD tiles visible as fallback while higher-res tiles finish loading!
    const fallbacks = new Set();
    const prefix = imagerySource + ":" + imageryDate + ":";
    for (const key of desiredKeys) {
      const replacement = tileCache.get(key);
      if (replacement && replacement.mat.uniforms.uOpacity.value > 0.92) continue;
      const [z,x,y] = key.slice(prefix.length).split("/").map(Number);
      fallbacks.add(prefix + (z-1) + "/" + (x>>1) + "/" + (y>>1));
      for (let dx=0;dx<2;dx++) for (let dy=0;dy<2;dy++)
        fallbacks.add(prefix + (z+1) + "/" + (2*x+dx) + "/" + (2*y+dy));
    }

    let visibleCount = 0;
    let liveHydroVisible = 0;
    let maxVisibleOp = 0;
    const visZoomSet = new Set();
    const visKeys = [];
    const ease = 1 - Math.exp(-8.5 * dt);
    for (const [key, entry] of tileCache) {
      const want = desiredKeys.has(key);
      const keepFallback = !want && entry.mesh.visible && fallbacks.has(key);
      if (want || entry.mesh.visible) {
        entry.mat.uniforms.uSolar.value = solar ? 1 : 0;
        entry.mat.uniforms.uSunDir.value.copy(sunDir);
      }
      if (want) {
        entry.lastUsed = now;
        entry.targetOpacity = 1.0;
        visibleCount++;
        if (entry.hasLiveHydro) liveHydroVisible++;
      } else if (keepFallback) {
        entry.targetOpacity = 0.92;
      } else {
        entry.targetOpacity = 0.0;
      }
      const cur = entry.mat.uniforms.uOpacity.value;
      const next = cur + (entry.targetOpacity - cur) * ease;
      entry.mat.uniforms.uOpacity.value = next;
      entry.mat.uniforms.uReliefScale.value = activeReliefScale;
      entry.mesh.visible = next > 0.015;
      if (entry.mesh.visible) {
        if (next > maxVisibleOp) maxVisibleOp = next;
        visZoomSet.add(entry.z);
        visKeys.push(`${key}:${next >= 0.35 ? 1 : 0}`);
      }
    }
    activeTilesCount = visibleCount;
    liveHydroTilesCount = liveHydroVisible;
    activeTileBaseOffset = visKeys.length > 0 ? TILE_BASE_OFFSET * Math.min(1, maxVisibleOp) : 0;
    if (overlayUniforms) {
      overlayUniforms.uOverlayRelief.value = visKeys.length > 0 ? activeReliefScale : 0.0;
      if (overlayUniforms.uSurfaceBaseOffset) {
        overlayUniforms.uSurfaceBaseOffset.value = activeTileBaseOffset;
      }
    }
    const nextSig = visKeys.join("|");
    if (nextSig !== visibleTilesSig) {
      visibleTilesSig = nextSig;
      visibleZoomLevels = [...visZoomSet].sort((a, b) => b - a);
      demVersion++;
    }
  }

  function getVisibleLandformLabels(distance, rect, projectToScreen) {
    if (mode === "obsidian" || distance > 2.65) return [];

    const maxRank =
      distance < 1.12 ? 8 : distance < 1.38 ? 6 : distance < 1.8 ? 4 : 2;
    const maxLabels = distance < 1.2 ? 28 : distance < 1.6 ? 18 : 11;

    const out = [];
    const occupied = [];
    const seenNames = new Set();
    const minSepX = 96;
    const minSepY = 26;

    const tryPlace = (item) => {
      if (out.length >= maxLabels) return;
      if (item.r > maxRank) return;
      if (item.k === "peak" && distance > 1.75 && item.r > 1) return;
      if (item.k === "river" && distance > 2.05 && item.r > 2) return;
      if (item.k === "lake" && distance > 2.25 && item.r > 2) return;

      const normName =
        item.k === "river" || item.k === "lake"
          ? normalizeWaterLabelKey(item.n) || String(item.n || "").toLowerCase()
          : String(item.n || "").toLowerCase();
      if (!normName || seenNames.has(normName)) return;

      let surfaceR = getSurfaceRadiusAtLatLon(item.lat, item.lon);
      if (item.k === "peak" && item.m && activeReliefScale > 0 && visibleZoomLevels.length > 0) {
        const peakR = GLOBE_RADIUS + activeTileBaseOffset + item.m * activeReliefScale;
        if (peakR > surfaceR) surfaceR = peakR;
      }
      const pos = latLonToVec3(item.lat, item.lon, surfaceR);
      const proj = projectToScreen(pos, rect);
      if (!proj || proj.facing < 0.08) return;
      if (
        proj.screenX < 70 ||
        proj.screenX > rect.width - 70 ||
        proj.screenY < 60 ||
        proj.screenY > rect.height - 90
      ) {
        return;
      }

      for (let i = 0; i < occupied.length; i++) {
        if (
          Math.abs(occupied[i][0] - proj.screenX) < minSepX &&
          Math.abs(occupied[i][1] - proj.screenY) < minSepY
        ) {
          return;
        }
      }
      occupied.push([proj.screenX, proj.screenY]);
      seenNames.add(normName);

      out.push({
        id: `lf:${item.k}:${item.n}`,
        name: item.k === "peak" && item.m ? `${item.n} · ${item.m.toLocaleString("en-US")}m` : item.n,
        kind: item.k,
        screenX: proj.screenX,
        screenY: proj.screenY,
      });
    };

    for (let i = 0; i < landforms.length && out.length < maxLabels; i++) {
      tryPlace(landforms[i]);
    }

    // Append live zoom-in OSM river & lake labels from currently visible z6..z9 terrain tiles
    if (distance < 1.28 && out.length < maxLabels) {
      for (const entry of tileCache.values()) {
        if (!entry.mesh.visible || entry.z < 6 || !entry.hydroLabels?.length) continue;
        for (let i = 0; i < entry.hydroLabels.length && out.length < maxLabels; i++) {
          tryPlace(entry.hydroLabels[i]);
        }
      }
    }

    return out;
  }

  function getTelemetry(distance) {
    const altitudeKm = Math.max(15, Math.round((distance - 1.0) * EARTH_RADIUS_KM));
    const detailLabel =
      activeTileZoom >= 9
        ? "Ultra-HD Peaks, Gorges & Valleys (LOD z9)"
        : activeTileZoom === 8
          ? "High-Def Ridges, Hills & Rivers (LOD z8)"
          : activeTileZoom === 7
            ? "Local Ridges, Hills & Valleys (LOD z7)"
            : activeTileZoom === 6
              ? "Regional Ranges & River Basins (LOD z6)"
              : activeTileZoom === 5
                ? "Mountain Belts & Flatlands (LOD z5)"
                : activeTileZoom === 4
                  ? "Continental 3D Relief (LOD z4)"
                  : "Global 3D Relief & Bathymetry (LOD z3)";
    return {
      mode,
      altitudeKm,
      tileZoom: activeTileZoom,
      activeTiles: activeTilesCount,
      liveHydroTiles: liveHydroTilesCount,
      riverCount: hydroRiverCount,
      lakeCount: hydroLakeCount,
      landformCount: landformBaseCount,
      loadingTiles: inflightTiles.size,
      assetsLoaded,
      detailLabel,
    };
  }

  function dispose() {
    sourceEpoch++;
    retryAfter.clear();
    inflightTiles.clear();
    for (const entry of tileCache.values()) {
      disposeTileEntry(entry);
    }
    tileCache.clear();
    demTexture?.dispose?.();
    globalImageryTex?.dispose?.();
    globalHillshadeTex?.dispose?.();
    globalHydroTex?.dispose?.();
    scene.remove(terrainGroup);
  }

  return {
    setMode,
    getMode: () => mode,
    setImagerySource,
    getImagerySource: () => ({ source: imagerySource, date: imageryDate }),
    update,
    getVisibleLandformLabels,
    getTelemetry,
    sampleElevationAtLatLon,
    sampleGlobalElevationMeters,
    getSurfaceRadiusAtLatLon,
    getOceanSurfaceRadius,
    getDemVersion: () => demVersion,
    getActiveReliefScale: () => (visibleZoomLevels.length > 0 ? activeReliefScale : 0),
    pinToSurface,
    liftPosition,
    dispose,
  };
}

// ── Sovereign Involved-Nation 3D Highlighter (Hover/Select Conflict -> Light Up Nations!) ──

function createNationFillMaterial(colorHex, opacity = 0.26, overlayUniforms = null) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uFade: { value: 0.0 },
      uTime: { value: 0 },
      ...(overlayUniforms || {
        uDemMap: { value: null },
        uHasDem: { value: 0.0 },
        uOverlayRelief: { value: 0.0 },
        uSurfaceBaseOffset: { value: 0.0 },
      }),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(liftByTerrainDem(position), 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uFade;
      uniform float uTime;
      varying vec3 vWorldPos;
      ${OVERLAY_HORIZON_GLSL}
      void main() {
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.01) discard;
        float pulse = 0.90 + 0.10 * sin(uTime * 2.6);
        float alpha = uOpacity * uFade * pulse * vis;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function createNationBorderMaterial(colorHex, overlayUniforms = null) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: 0.0 },
      ...(overlayUniforms || {
        uDemMap: { value: null },
        uHasDem: { value: 0.0 },
        uOverlayRelief: { value: 0.0 },
        uSurfaceBaseOffset: { value: 0.0 },
      }),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(liftByTerrainDem(position), 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vWorldPos;
      ${OVERLAY_HORIZON_GLSL}
      void main() {
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.01) discard;
        gl_FragColor = vec4(uColor, uOpacity * vis);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

// Recursively subdivide triangles in 2D (lon, lat) space before projecting to the 3D sphere!
// Because ear-clipping guarantees triangles lie inside the polygon in (lon, lat), subdividing
// in (lon, lat) keeps 100% of huge countries (Russia, USA, Canada) strictly inside their true
// sovereign frontiers (zero great-circle bowing over Finland/Arctic) while hugging the sphere!
function pushSubdividedGeoTri(
  out,
  aLon,
  aLat,
  bLon,
  bLat,
  cLon,
  cLat,
  latLonToVec3,
  radius,
  maxEdgeDeg = 2.6,
  depth = 0,
) {
  const dab = Math.hypot(bLon - aLon, bLat - aLat);
  const dbc = Math.hypot(cLon - bLon, cLat - bLat);
  const dca = Math.hypot(aLon - cLon, aLat - cLat);
  if (depth >= 5 || Math.max(dab, dbc, dca) <= maxEdgeDeg) {
    const va = latLonToVec3(aLat, aLon, radius);
    const vb = latLonToVec3(bLat, bLon, radius);
    const vc = latLonToVec3(cLat, cLon, radius);
    out.push(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z);
    return;
  }
  const abLon = (aLon + bLon) * 0.5;
  const abLat = (aLat + bLat) * 0.5;
  const bcLon = (bLon + cLon) * 0.5;
  const bcLat = (bLat + cLat) * 0.5;
  const caLon = (cLon + aLon) * 0.5;
  const caLat = (cLat + aLat) * 0.5;
  pushSubdividedGeoTri(out, aLon, aLat, abLon, abLat, caLon, caLat, latLonToVec3, radius, maxEdgeDeg, depth + 1);
  pushSubdividedGeoTri(out, abLon, abLat, bLon, bLat, bcLon, bcLat, latLonToVec3, radius, maxEdgeDeg, depth + 1);
  pushSubdividedGeoTri(out, caLon, caLat, bcLon, bcLat, cLon, cLat, latLonToVec3, radius, maxEdgeDeg, depth + 1);
  pushSubdividedGeoTri(out, abLon, abLat, bcLon, bcLat, caLon, caLat, latLonToVec3, radius, maxEdgeDeg, depth + 1);
}

// Unwrap antimeridian-crossing polygon rings (Alaska, Russia Chukotka, Fiji) cleanly before triangulation
function unwrapRingLon(ring) {
  const out = [];
  let offset = 0;
  for (let i = 0; i < ring.length; i++) {
    const [rawLon, lat] = ring[i];
    if (i > 0) {
      const diff = rawLon + offset - out[i - 1][0];
      if (diff > 180) offset -= 360;
      else if (diff < -180) offset += 360;
    }
    out.push([rawLon + offset, lat]);
  }
  return out;
}

// Build complete, seamlessly curved spherical fill + crisp national frontier border for 1+ 50m country features
function buildCountryGeometry(feats, latLonToVec3, fillR, borderR) {
  const list = Array.isArray(feats) ? feats : feats ? [feats] : [];
  if (!list.length) return null;
  const polys = [];
  for (const feat of list) {
    const geom = feat?.geometry;
    if (!geom) continue;
    if (geom.type === "Polygon") polys.push(geom.coordinates);
    else if (geom.type === "MultiPolygon") polys.push(...geom.coordinates);
  }
  if (!polys.length) return null;

  const fillPositions = [];
  const borderPositions = [];

  for (const poly of polys) {
    const rawOuter = poly[0];
    if (!Array.isArray(rawOuter) || rawOuter.length < 4) continue;

    // Unwrap antimeridian jumps cleanly so Alaska & Chukotka render 100% intact!
    const outer = unwrapRingLon(rawOuter);

    // Crisp sovereign border outline (subdivide long border segments so frontiers hug sphere cleanly)
    for (let i = 0; i < outer.length - 1; i++) {
      const [lon1, lat1] = outer[i];
      const [lon2, lat2] = outer[i + 1];
      const segDeg = Math.hypot(lon2 - lon1, lat2 - lat1);
      const steps = Math.max(1, Math.ceil(segDeg / 2.5));
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const a = latLonToVec3(lat1 + (lat2 - lat1) * t0, lon1 + (lon2 - lon1) * t0, borderR);
        const b = latLonToVec3(lat1 + (lat2 - lat1) * t1, lon1 + (lon2 - lon1) * t1, borderR);
        borderPositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    }

    // Accurate 2D ear-clipping triangulation + deep recursive spherical subdivision
    const contour = [];
    for (let i = 0; i < outer.length - 1; i++) {
      contour.push(new THREE.Vector2(outer[i][0], outer[i][1]));
    }
    if (contour.length < 3) continue;
    const holes = [];
    for (let h = 1; h < poly.length; h++) {
      const hRing = poly[h];
      if (!Array.isArray(hRing) || hRing.length < 4) continue;
      const uHole = unwrapRingLon(hRing);
      holes.push(uHole.slice(0, -1).map(([lon, lat]) => new THREE.Vector2(lon, lat)));
    }

    const faces = THREE.ShapeUtils.triangulateShape(contour, holes);
    const allPts = [...contour, ...holes.flat()];

    for (const [ia, ib, ic] of faces) {
      const pa = allPts[ia];
      const pb = allPts[ib];
      const pc = allPts[ic];
      if (!pa || !pb || !pc) continue;
      pushSubdividedGeoTri(
        fillPositions,
        pa.x,
        pa.y,
        pb.x,
        pb.y,
        pc.x,
        pc.y,
        latLonToVec3,
        fillR,
        2.6,
        0,
      );
    }
  }

  const fillGeo = fillPositions.length ? new THREE.BufferGeometry() : null;
  if (fillGeo) fillGeo.setAttribute("position", new THREE.Float32BufferAttribute(fillPositions, 3));
  const borderGeo = borderPositions.length ? new THREE.BufferGeometry() : null;
  if (borderGeo) borderGeo.setAttribute("position", new THREE.Float32BufferAttribute(borderPositions, 3));
  return { fillGeo, borderGeo };
}

export function createNationHighlighter({
  countriesGeo,
  scene,
  latLonToVec3,
  GLOBE_RADIUS,
  createAnimatedLine,
  overlayUniforms = null,
}) {
  const group = new THREE.Group();
  scene.add(group);

  const featuresByIso = new Map();
  for (const f of countriesGeo?.features || []) {
    if (f.id != null) {
      const iso = String(f.id).padStart(3, "0");
      const arr = featuresByIso.get(iso) || [];
      arr.push(f);
      featuresByIso.set(iso, arr);
    }
  }

  const geoCache = new Map(); // iso -> { fillGeo, borderGeo }
  const activeMaterials = [];
  const activeBorders = [];
  let activeKey = "";
  let activeNations = [];
  let fadeProgress = 0;

  function getCountryGeo(iso) {
    const pad = String(iso || "").padStart(3, "0");
    if (geoCache.has(pad)) return geoCache.get(pad);
    const feats = featuresByIso.get(pad);
    if (!feats?.length) return null;
    const built = buildCountryGeometry(
      feats,
      latLonToVec3,
      GLOBE_RADIUS,
      GLOBE_RADIUS,
    );
    geoCache.set(pad, built);
    return built;
  }

  function clearActive() {
    while (group.children.length) {
      const child = group.children[0];
      group.remove(child);
      if (child.userData?.disposeGeo) child.geometry?.dispose?.();
      child.material?.dispose?.();
    }
    activeMaterials.length = 0;
    activeBorders.length = 0;
    activeNations = [];
    activeKey = "";
    fadeProgress = 0;
  }

  function setHighlighted(nations = [], anchor = null) {
    const clean = Array.isArray(nations) ? nations.filter((n) => n && n.iso) : [];
    const nextKey = clean.map((n) => `${n.iso}:${n.role}:${n.side || ""}`).join("|") + (anchor ? `@${anchor.lat.toFixed(1)},${anchor.lon.toFixed(1)}` : "");
    if (nextKey === activeKey) return;
    clearActive();
    activeKey = nextKey;
    activeNations = clean;
    if (!clean.length) return;
    const largeCoalition = clean.length > 14;

    for (const n of clean) {
      const geo = getCountryGeo(n.iso);
      // Never default an unknown or unverified role to "belligerent" (combatant)!
      const role = n.role || "mentioned";
      const isRussiaAid = role === "material_support" && n.side === "russia";
      const fillHex =
        role === "belligerent"
          ? 0xff3b30
          : role === "standoff"
            ? 0xff8c38
            : role === "deployed"
              ? 0xff9e38
              : isRussiaAid
                ? 0xff7043
                : role === "material_support"
                  ? 0x4ae0ff
                  : role === "mentioned"
                    ? 0x8fa8c8
                    : 0xb38cff;
      const borderHex =
        role === "belligerent"
          ? 0xff847b
          : role === "standoff"
            ? 0xffbd82
            : role === "deployed"
              ? 0xffc670
              : isRussiaAid
                ? 0xffa685
                : role === "material_support"
                  ? 0x8ef2ff
                  : role === "mentioned"
                    ? 0xc0d4ee
                    : 0xd4beff;
      const fillOp =
        role === "belligerent"
          ? 0.28
          : role === "standoff"
            ? 0.06
            : role === "deployed"
              ? 0.19
              : isRussiaAid
                ? 0.15
                : role === "material_support"
                  ? largeCoalition && !n.primary
                    ? 0.10
                    : 0.13
                  : role === "mentioned"
                    ? 0.0
                    : 0.09;

      // Never paint unverified "mentioned" nations with a solid conflict fill — outline-only!
      if (geo?.fillGeo && fillOp > 0) {
        const mat = createNationFillMaterial(fillHex, fillOp, overlayUniforms);
        const mesh = new THREE.Mesh(geo.fillGeo, mat);
        mesh.renderOrder = 5;
        group.add(mesh);
        activeMaterials.push(mat);
      }
      if (geo?.borderGeo) {
        const targetBorderOp =
          role === "belligerent"
            ? 0.96
            : role === "standoff" || role === "deployed"
              ? 0.84
              : role === "mentioned"
                ? 0.62
                : largeCoalition && !n.primary
                  ? 0.56
                  : 0.74;
        const bMat = createNationBorderMaterial(borderHex, overlayUniforms);
        const lines = new THREE.LineSegments(geo.borderGeo, bMat);
        lines.renderOrder = 6;
        group.add(lines);
        activeBorders.push({ mat: bMat, target: targetBorderOp });
      }

      // Animated geodesic involvement arc from capital to the hovered conflict zone
      // (only for verified combatant/standoff/deployed/aid links — never for unverified "mentioned" locations!)
      const drawArc =
        !largeCoalition || n.primary || role === "belligerent" || role === "deployed" || role === "standoff";
      if (
        drawArc &&
        anchor &&
        role !== "diplomatic" &&
        role !== "mentioned" &&
        Number.isFinite(n.lat) &&
        Number.isFinite(n.lon)
      ) {
        const a = latLonToVec3(n.lat, n.lon, GLOBE_RADIUS);
        const b = latLonToVec3(anchor.lat, anchor.lon, GLOBE_RADIUS);
        const dist = a.distanceTo(b);
        if (dist > 0.08) {
          const lift = Math.min(0.22, 0.035 + dist * 0.11);
          const pts = [];
          const prog = [];
          const steps = 34;
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const p = new THREE.Vector3().lerpVectors(a, b, t).normalize();
            pts.push(p.multiplyScalar(GLOBE_RADIUS + Math.sin(t * Math.PI) * lift));
            prog.push(t);
          }
          const arcLine = createAnimatedLine(pts, prog, {
            color: fillHex,
            pulseColor: 0xffffff,
            opacity: role === "belligerent" ? 0.85 : role === "deployed" ? 0.72 : 0.48,
            speed: role === "belligerent" ? 0.42 : 0.26,
          });
          arcLine.userData = { disposeGeo: true };
          arcLine.renderOrder = 6;
          group.add(arcLine);
          activeMaterials.push(arcLine.material);
        }
      }
    }
  }

  function update(elapsed, dt = 0.016) {
    if (activeNations.length && fadeProgress < 1) {
      fadeProgress = Math.min(1, fadeProgress + dt * 4.6);
    }
    const eased = 1 - Math.pow(1 - fadeProgress, 3);
    for (let i = 0; i < activeMaterials.length; i++) {
      if (activeMaterials[i].uniforms?.uTime) {
        activeMaterials[i].uniforms.uTime.value = elapsed;
      }
      if (activeMaterials[i].uniforms?.uFade) {
        activeMaterials[i].uniforms.uFade.value = eased;
      }
    }
    for (let i = 0; i < activeBorders.length; i++) {
      activeBorders[i].mat.uniforms.uOpacity.value = activeBorders[i].target * eased;
    }
  }

  function getProjectedLabels(rect, projectToScreen) {
    if (!activeNations.length) return [];
    const largeCoalition = activeNations.length > 14;
    const out = [];
    for (const n of activeNations) {
      if (largeCoalition && !n.primary && n.role !== "belligerent" && n.role !== "deployed") {
        continue;
      }
      if (!Number.isFinite(n.lat) || !Number.isFinite(n.lon)) continue;
      const pos = latLonToVec3(n.lat, n.lon, GLOBE_RADIUS);
      const proj = projectToScreen(pos, rect);
      if (!proj || proj.facing < 0.18) continue;
      const role = n.role || "mentioned";
      const isRussiaAid = role === "material_support" && n.side === "russia";
      const roleTag =
        role === "belligerent"
          ? "COMBATANT"
          : role === "standoff"
            ? "STANDOFF"
            : role === "deployed"
              ? "DEPLOYED"
              : isRussiaAid
                ? "RU · ARMS / DUAL-USE"
                : role === "material_support"
                  ? "AID · NON-COMBAT"
                  : role === "mentioned"
                    ? "REPORTED AREA"
                    : "DIPLOMATIC";
      out.push({
        id: `nat:${n.iso}`,
        name: `${n.name} · ${roleTag}`,
        role: isRussiaAid ? "material_support-ru" : role,
        screenX: proj.screenX,
        screenY: proj.screenY,
      });
    }
    return out;
  }

  function dispose() {
    clearActive();
    for (const g of geoCache.values()) {
      g?.fillGeo?.dispose?.();
      g?.borderGeo?.dispose?.();
    }
    geoCache.clear();
    scene.remove(group);
  }

  return { setHighlighted, update, getProjectedLabels, dispose };
}

// ── Global Conflicts 3D Layer Builder (Tier-Differentiated Cartography) ──────

export function getConflictTheaterVisualSpec(theater = {}) {
  const status = theater?.status || theater?.baseStatus || "flashpoint";
  const domain = theater?.conflictDomain || "";
  if (status === "war" || domain === "interstate_war" || domain === "civil_war" || domain === "maritime_hostility") {
    return {
      tier: "war",
      colorHex: 0xff3b30,
      fillMode: "hatched",
      borderStyle: "solid",
      borderOpacity: 0.9,
      drawFrontline: true,
      frontlineStyle: "combat",
      zoneSeverity: "critical",
    };
  }
  if (status === "active" || domain === "armed_insurgency") {
    return {
      tier: "insurgency",
      colorHex: 0xff6b35,
      fillMode: "stipple",
      borderStyle: "dashed",
      borderOpacity: 0.8,
      drawFrontline: false,
      frontlineStyle: "none",
      zoneSeverity: "elevated",
    };
  }
  if (status === "emerging" || theater?.isDynamic || domain === "emerging_crisis") {
    return {
      tier: "emerging",
      colorHex: 0xff9248,
      fillMode: "none",
      borderStyle: "dashed",
      borderOpacity: 0.78,
      drawFrontline: false,
      frontlineStyle: "none",
      zoneSeverity: "normal",
    };
  }
  // Military Flashpoint / Deterrence Standoff (No Open War) -> Hollow amber-gold dashed watch-box ONLY!
  return {
    tier: "flashpoint",
    colorHex: 0xf5b041,
    fillMode: "none",
    borderStyle: "dashed",
    borderOpacity: status === "escalated" ? 0.84 : 0.72,
    drawFrontline: Boolean(Array.isArray(theater?.frontline) && theater.frontline.length >= 2),
    frontlineStyle: "demarcation",
    zoneSeverity: "normal",
  };
}

function createHatchedZoneMaterial(colorHex, severity = "critical", overlayUniforms = null) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      uIntensity: { value: severity === "critical" ? 1.0 : 0.65 },
      ...(overlayUniforms || {
        uDemMap: { value: null },
        uHasDem: { value: 0.0 },
        uOverlayRelief: { value: 0.0 },
        uSurfaceBaseOffset: { value: 0.0 },
      }),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(liftByTerrainDem(position), 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uIntensity;
      varying vec3 vWorldPos;
      ${OVERLAY_HORIZON_GLSL}

      void main() {
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.01) discard;
        float diag = (vWorldPos.x * 115.0 + vWorldPos.y * 115.0 + vWorldPos.z * 75.0) - uTime * 1.1;
        float hatch = smoothstep(0.62, 0.92, sin(diag));
        float pulse = 0.85 + 0.15 * sin(uTime * 2.2);
        float alpha = (0.14 + hatch * 0.17) * uIntensity * pulse * vis;
        gl_FragColor = vec4(uColor * (0.95 + hatch * 0.45), alpha);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

// Sparse tactical dot-grid stipple shader for Armed Insurgencies (visually distinct from conventional War hatching!)
function createStippleZoneMaterial(colorHex, overlayUniforms = null) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      ...(overlayUniforms || {
        uDemMap: { value: null },
        uHasDem: { value: 0.0 },
        uOverlayRelief: { value: 0.0 },
        uSurfaceBaseOffset: { value: 0.0 },
      }),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(liftByTerrainDem(position), 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec3 vWorldPos;
      ${OVERLAY_HORIZON_GLSL}

      void main() {
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.01) discard;
        vec3 p = normalize(vWorldPos);
        float lon = atan(p.z, -p.x);
        float lat = asin(clamp(p.y, -1.0, 1.0));
        vec2 cell = fract(vec2(lon * 54.0, lat * 54.0)) - 0.5;
        float dotMask = 1.0 - smoothstep(0.14, 0.26, length(cell));
        float pulse = 0.86 + 0.14 * sin(uTime * 1.7);
        float alpha = (0.045 + dotMask * 0.22) * pulse * vis;
        gl_FragColor = vec4(uColor * (0.92 + dotMask * 0.42), alpha);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

// Crisp horizon-occluded, DEM-draped dashed perimeter / demarcation line for Flashpoints, Insurgencies & Uncertainties
function createDashedGeoLine(pts, { colorHex = 0xf5b041, opacity = 0.78, dashRepeat = 24, speed = 0.08, overlayUniforms = null } = {}) {
  const posArr = new Float32Array(pts.length * 3);
  const progArr = new Float32Array(pts.length);
  const denom = Math.max(1, pts.length - 1);
  for (let i = 0; i < pts.length; i++) {
    posArr[i * 3] = pts[i].x;
    posArr[i * 3 + 1] = pts[i].y;
    posArr[i * 3 + 2] = pts[i].z;
    progArr[i] = i / denom;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
  geo.setAttribute("aProgress", new THREE.BufferAttribute(progArr, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uDashRepeat: { value: dashRepeat },
      uTime: { value: 0 },
      uSpeed: { value: speed },
      ...(overlayUniforms || {
        uDemMap: { value: null },
        uHasDem: { value: 0.0 },
        uOverlayRelief: { value: 0.0 },
        uSurfaceBaseOffset: { value: 0.0 },
      }),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      attribute float aProgress;
      varying float vProgress;
      varying vec3 vWorldPos;
      void main() {
        vProgress = aProgress;
        vec4 wp = modelMatrix * vec4(liftByTerrainDem(position), 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uDashRepeat;
      uniform float uTime;
      uniform float uSpeed;
      varying float vProgress;
      varying vec3 vWorldPos;
      ${OVERLAY_HORIZON_GLSL}

      void main() {
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.01) discard;
        float phase = fract(vProgress * uDashRepeat - uTime * uSpeed);
        if (phase > 0.56) discard;
        gl_FragColor = vec4(uColor, uOpacity * vis);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  return new THREE.Line(geo, mat);
}

// Build a spherical surface ring around (lat, lon) with angular radius radiusDeg (for approx. geoPrecision uncertainty halos)
function buildGeoRingPoints(lat, lon, radiusDeg, latLonToVec3, globeRadius, segments = 28) {
  const pts = [];
  const cosLat = Math.max(0.25, Math.cos(lat * DEG2RAD));
  for (let i = 0; i <= segments; i++) {
    const ang = (i / segments) * Math.PI * 2;
    const dLat = Math.sin(ang) * radiusDeg;
    const dLon = (Math.cos(ang) * radiusDeg) / cosLat;
    pts.push(latLonToVec3(lat + dLat, lon + dLon, globeRadius));
  }
  return pts;
}

function pushSphericalTriangle(out, a, b, c, radius, depth = 1) {
  if (depth <= 0) {
    out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    return;
  }
  const ab = a.clone().add(b).normalize().multiplyScalar(radius);
  const bc = b.clone().add(c).normalize().multiplyScalar(radius);
  const ca = c.clone().add(a).normalize().multiplyScalar(radius);
  pushSphericalTriangle(out, a, ab, ca, radius, depth - 1);
  pushSphericalTriangle(out, ab, b, bc, radius, depth - 1);
  pushSphericalTriangle(out, ca, bc, c, radius, depth - 1);
  pushSphericalTriangle(out, ab, bc, ca, radius, depth - 1);
}

export function buildConflicts3D({
  conflictsGroup,
  theaters = [],
  events = [],
  unrestEvents = [],
  arcs = [],
  latLonToVec3,
  GLOBE_RADIUS,
  dpr = 1,
  animatedLines,
  createAnimatedLine,
  createGeoPointCloud,
  interactivePoints,
  hoveredPosMap,
  hoveredColorMap,
  overlayUniforms = null,
}) {
  if (!theaters.length && !events.length && !unrestEvents.length && !arcs.length) return;

  const zoneR = GLOBE_RADIUS;
  const borderR = GLOBE_RADIUS;
  const frontR = GLOBE_RADIUS;

  for (const t of theaters) {
    const spec = getConflictTheaterVisualSpec(t);
    const colorHex = spec.colorHex;

    if (Array.isArray(t.polygon) && t.polygon.length >= 3) {
      // Fill ONLY for active wars (hatched) & armed insurgencies (stipple) — NEVER for flashpoints or emerging!
      if (spec.fillMode === "hatched" || spec.fillMode === "stipple") {
        const center = latLonToVec3(t.lat, t.lon, zoneR);
        const verts = t.polygon.map(([lon, lat]) => latLonToVec3(lat, lon, zoneR));
        const triPos = [];
        for (let i = 0; i < verts.length; i++) {
          const a = verts[i];
          const b = verts[(i + 1) % verts.length];
          pushSphericalTriangle(triPos, center, a, b, zoneR, 1);
        }
        const fillGeo = new THREE.BufferGeometry();
        fillGeo.setAttribute("position", new THREE.Float32BufferAttribute(triPos, 3));
        const fillMat =
          spec.fillMode === "hatched"
            ? createHatchedZoneMaterial(colorHex, spec.zoneSeverity, overlayUniforms)
            : createStippleZoneMaterial(colorHex, overlayUniforms);
        const fillMesh = new THREE.Mesh(fillGeo, fillMat);
        fillMesh.renderOrder = 5;
        conflictsGroup.add(fillMesh);
        animatedLines.push(fillMat);
      }

      const ringPts = [];
      const ringProg = [];
      const closed = [...t.polygon, t.polygon[0]];
      const segSub = 6;
      const totalPts = Math.max(1, (closed.length - 1) * segSub);
      let rIdx = 0;
      for (let i = 0; i < closed.length - 1; i++) {
        const [lon1, lat1] = closed[i];
        const [lon2, lat2] = closed[i + 1];
        for (let s = 0; s < segSub; s++) {
          const u = s / segSub;
          ringPts.push(latLonToVec3(lat1 + (lat2 - lat1) * u, lon1 + (lon2 - lon1) * u, borderR));
          ringProg.push(rIdx++ / totalPts);
        }
      }
      const lastRing = closed[closed.length - 1];
      ringPts.push(latLonToVec3(lastRing[1], lastRing[0], borderR));
      ringProg.push(1);

      if (spec.borderStyle === "dashed") {
        const perim = createDashedGeoLine(ringPts, {
          colorHex,
          opacity: spec.borderOpacity,
          dashRepeat: spec.tier === "flashpoint" ? 28 : 22,
          speed: spec.tier === "flashpoint" ? 0.05 : 0.09,
          overlayUniforms,
        });
        perim.renderOrder = 5;
        conflictsGroup.add(perim);
        animatedLines.push(perim.material);
      } else {
        const perim = createAnimatedLine(ringPts, ringProg, {
          color: colorHex,
          pulseColor: 0xffe6d6,
          opacity: spec.borderOpacity,
          speed: 0.24,
        });
        perim.renderOrder = 5;
        conflictsGroup.add(perim);
        animatedLines.push(perim.material);
      }
    }

    if (spec.drawFrontline && Array.isArray(t.frontline) && t.frontline.length >= 2) {
      const fPts = [];
      const fProg = [];
      const stepsPerSeg = 6;
      const totalSegs = (t.frontline.length - 1) * stepsPerSeg;
      let idx = 0;
      for (let i = 0; i < t.frontline.length - 1; i++) {
        const [lon1, lat1] = t.frontline[i];
        const [lon2, lat2] = t.frontline[i + 1];
        for (let s = 0; s < stepsPerSeg; s++) {
          const u = s / stepsPerSeg;
          fPts.push(latLonToVec3(lat1 + (lat2 - lat1) * u, lon1 + (lon2 - lon1) * u, frontR));
          fProg.push(idx++ / Math.max(1, totalSegs));
        }
      }
      const last = t.frontline[t.frontline.length - 1];
      fPts.push(latLonToVec3(last[1], last[0], frontR));
      fProg.push(1);

      if (spec.frontlineStyle === "demarcation") {
        // Flashpoint demarcation / median line (amber dashed — never a crimson war frontline!)
        const demarcLine = createDashedGeoLine(fPts, {
          colorHex: 0xf5b041,
          opacity: 0.65,
          dashRepeat: 16,
          speed: 0.03,
          overlayUniforms,
        });
        demarcLine.renderOrder = 6;
        conflictsGroup.add(demarcLine);
        animatedLines.push(demarcLine.material);
      } else {
        const frontLine = createAnimatedLine(fPts, fProg, {
          color: 0xff2a20,
          pulseColor: 0xffffff,
          opacity: 0.96,
          speed: 0.48,
        });
        frontLine.renderOrder = 6;
        conflictsGroup.add(frontLine);
        animatedLines.push(frontLine.material);
      }
    }
  }

  for (const arc of arcs) {
    if (!arc.from || !arc.to) continue;
    const a = latLonToVec3(arc.from.lat, arc.from.lon, GLOBE_RADIUS);
    const b = latLonToVec3(arc.to.lat, arc.to.lon, GLOBE_RADIUS);
    const dist = a.distanceTo(b);
    const lift = Math.min(0.18, 0.03 + dist * 0.085);
    const pts = [];
    const prog = [];
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = new THREE.Vector3().lerpVectors(a, b, t).normalize();
      const h = GLOBE_RADIUS + Math.sin(t * Math.PI) * lift;
      pts.push(p.multiplyScalar(h));
      prog.push(t);
    }
    const arcCol =
      arc.kind === "proxy" || arc.kind === "spillover"
        ? 0xff5238
        : arc.kind === "arms"
          ? 0xff9f40
          : arc.kind === "flashpoint"
            ? 0xf5b041
            : 0x5ce1ff;
    const line = createAnimatedLine(pts, prog, {
      color: arcCol,
      pulseColor: 0xfff0e0,
      opacity: arc.kind === "flashpoint" ? 0.54 : 0.72,
      speed: arc.kind === "flashpoint" ? 0.16 : 0.28,
    });
    line.renderOrder = 5;
    conflictsGroup.add(line);
    animatedLines.push(line.material);
  }

  // Partition events into visually distinct point clouds + geoPrecision uncertainty halos
  const allRenderedEvents = [...events, ...unrestEvents].filter(
    (ev) => ev && Number.isFinite(ev.lat) && Number.isFinite(ev.lon),
  );
  if (allRenderedEvents.length) {
    const evRadius = GLOBE_RADIUS;
    const buckets = {
      kinetic: [],
      maritime: [],
      flashpoint: [],
      cyber: [],
      unrest: [],
    };
    for (const ev of allRenderedEvents) {
      if (ev.eventCategory === "civil_unrest" || ev.conflictKind === "civil_unrest") {
        buckets.unrest.push(ev);
      } else if (ev.eventCategory === "flashpoint_activity" || ev.conflictKind === "military_posture") {
        buckets.flashpoint.push(ev);
      } else if (ev.conflictKind === "maritime") {
        buckets.maritime.push(ev);
      } else if (ev.conflictKind === "cyber") {
        buckets.cyber.push(ev);
      } else {
        buckets.kinetic.push(ev);
      }
    }

    const cloudSpecs = [
      { list: buckets.kinetic, colorHex: 0xff4236, baseSize: 5.5, opacity: 0.94 },
      { list: buckets.maritime, colorHex: 0xff9f38, baseSize: 5.2, opacity: 0.9 },
      { list: buckets.flashpoint, colorHex: 0xf5b041, baseSize: 4.5, opacity: 0.84 },
      { list: buckets.cyber, colorHex: 0x5ce1ff, baseSize: 4.6, opacity: 0.86 },
      { list: buckets.unrest, colorHex: 0xb38cff, baseSize: 4.6, opacity: 0.82 },
    ];
    for (const cs of cloudSpecs) {
      if (!cs.list.length) continue;
      const cloud = createGeoPointCloud(cs.list, {
        colorHex: cs.colorHex,
        baseSize: cs.baseSize,
        opacity: cs.opacity,
        radius: evRadius,
        dpr,
      });
      if (cloud) {
        cloud.renderOrder = 7;
        conflictsGroup.add(cloud);
        animatedLines.push(cloud.material);
      }
    }

    // Draw subtle dashed uncertainty halo rings for non-exact geoPrecision events (country centroid / theater area) & civil unrest
    let haloCount = 0;
    for (const ev of allRenderedEvents) {
      const pos = latLonToVec3(ev.lat, ev.lon, evRadius);
      const isUnrest = ev.eventCategory === "civil_unrest" || ev.conflictKind === "civil_unrest";
      const isFlash = ev.eventCategory === "flashpoint_activity" || ev.conflictKind === "military_posture";
      const col = isUnrest
        ? 0xb38cff
        : isFlash
          ? 0xf5b041
          : ev.conflictKind === "maritime"
            ? 0xff9f38
            : ev.conflictKind === "cyber"
              ? 0x5ce1ff
              : 0xff4236;

      if (haloCount < 32 && (isUnrest || ev.geoPrecision === "country_centroid")) {
        const ringDeg = isUnrest ? 0.95 : 1.35;
        const ringPts = buildGeoRingPoints(ev.lat, ev.lon, ringDeg, latLonToVec3, evRadius, 24);
        const halo = createDashedGeoLine(ringPts, {
          colorHex: col,
          opacity: isUnrest ? 0.56 : 0.44,
          dashRepeat: 14,
          speed: 0.04,
          overlayUniforms,
        });
        halo.renderOrder = 6;
        conflictsGroup.add(halo);
        animatedLines.push(halo.material);
        haloCount++;
      }

      interactivePoints.push({
        id: ev.id,
        type: "conflict-event",
        intType: isUnrest ? "UNREST" : isFlash ? "FLASHPOINT" : "CONFLICT",
        severity: isUnrest ? "normal" : ev.severity || "critical",
        name: ev.name || ev.theaterName || (isUnrest ? "Civil Unrest" : "Conflict Event"),
        shortName: ev.shortName || (isUnrest ? "Unrest" : "Conflict"),
        subtitle: ev.subType || ev.provenance || "Live Security Wire",
        headline: ev.headline,
        lat: ev.lat,
        lon: ev.lon,
        pos,
        norm: pos.clone().normalize(),
        colorHex: col,
        data: ev,
      });
      hoveredPosMap.set(ev.id, pos);
      hoveredColorMap.set(ev.id, col);
    }
  }
}
