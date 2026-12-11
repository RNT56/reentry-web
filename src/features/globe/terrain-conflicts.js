// 10X High-Fidelity 3D Terrain System:
// - Global 2K DEM + Real Esri World Imagery + Real Esri Multi-Directional Swiss Hillshade
// - Zoom-In Spherical Quadtree Patches (LOD z4..z9, 56x56 GPU-displaced meshes)
//   fusing Terrarium 24-bit DEM + Esri World Imagery + Esri Hillshade + Atmospheric Haze
// - 1,430 Real Natural Earth Rivers (DEM-draped!) + 405 Lakes + 619 Landforms & Peaks
//
// Global Conflicts 3D Theater & Hover-to-Illuminate Sovereign Nation Highlighter:
// - Exact 50m sovereign country fills + glowing borders on hover/select of any conflict
// - Belligerent (crimson), Proxy/Arms (amber), and Coalition (cyan) visual hierarchy + capital arcs

import * as THREE from "three";

const DEG2RAD = Math.PI / 180;
const EARTH_RADIUS_KM = 6371;
const MAX_MERC_LAT = 85.05112878;
export const TERRAIN_RELIEF_SCALE = 0.00000058;

// Shared GPU DEM elevation-draping helper for every overlay (nodes, lines, borders, arcs, zones)
export const OVERLAY_DEM_LIFT_GLSL = `
  uniform sampler2D uDemMap;
  uniform float uHasDem;
  uniform float uOverlayRelief;

  vec3 liftByTerrainDem(vec3 pos) {
    if (uHasDem < 0.5 || uOverlayRelief <= 0.0) return pos;
    vec3 d = normalize(pos);
    float u = fract(atan(d.z, -d.x) / 6.28318530718 + 1.0);
    float v = clamp(asin(clamp(d.y, -1.0, 1.0)) / 3.14159265359 + 0.5, 0.001, 0.999);
    vec3 rgb = texture2D(uDemMap, vec2(u, v)).rgb;
    float h = (rgb.r * 255.0 * 256.0 + rgb.g * 255.0 + rgb.b * 255.0 / 256.0) - 32768.0;
    return pos + d * (max(0.0, h) * uOverlayRelief + 0.0008);
  }
`;

// Exact geometric Earth-sphere horizon occlusion (prevents far-side bleed-through while
// letting front-facing overlays bypass 3D mountain Z-buffer slicing completely!)
export const OVERLAY_HORIZON_GLSL = `
  float earthHorizonVisibility(vec3 worldPos) {
    float camDist = max(1.004, length(cameraPosition));
    float ptR = max(1.0001, length(worldPos));
    vec3 camDir = cameraPosition / camDist;
    vec3 ptDir = worldPos / ptR;
    float cosAng = dot(ptDir, camDir);
    float cCam = 1.0 / camDist;
    float sCam = sqrt(max(0.0, 1.0 - cCam * cCam));
    float cPt = min(1.0, 1.0 / ptR);
    float sPt = sqrt(max(0.0, 1.0 - cPt * cPt));
    float minCos = cCam * cPt - sCam * sPt;
    return smoothstep(minCos - 0.003, minCos + 0.022, cosAng);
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
    float shelf = smoothstep(0.11, 0.0, depthT);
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

function createTerrainTileMaterial(demTex, { mode = 1, tileZoom = 5, sunDir, reliefExag = 1.0 }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDemTile: { value: demTex },
      uImageryTile: { value: demTex },
      uHasImagery: { value: 0.0 },
      uHillshadeTile: { value: demTex },
      uHasHillshade: { value: 0.0 },
      uSurfaceMode: { value: mode },
      uTileZoom: { value: tileZoom },
      uOpacity: { value: 0 },
      // Natural ~3.7x vertical exaggeration: crisp 3D ridges, valleys & alpine peaks with zero spiky stretching!
      uReliefScale: { value: 0.00000058 * reliefExag },
      uSunDir: { value: sunDir.clone() },
    },
    vertexShader: `
      uniform sampler2D uDemTile;
      uniform float uReliefScale;
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      varying float vElev;
      varying float vCamDist;

      float decodeTerrariumV(vec3 rgb) {
        return (rgb.r * 255.0 * 256.0 + rgb.g * 255.0 + rgb.b * 255.0 / 256.0) - 32768.0;
      }

      void main() {
        vUv = uv;
        float h = decodeTerrariumV(texture2D(uDemTile, uv).rgb);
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
      uniform float uSurfaceMode;
      uniform float uTileZoom;
      uniform float uOpacity;
      uniform vec3 uSunDir;
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      varying float vElev;
      varying float vCamDist;

      ${TERRAIN_SHADING_GLSL}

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
        float isOcean = smoothstep(2.0, -4.0, hC);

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

        float fBathy = abs(fract(-hC / 1000.0 + 0.5) - 0.5) / max(0.0001, fwidth(-hC / 1000.0));
        float bathyContour = (1.0 - smoothstep(0.0, 1.4, fBathy)) * isOcean * smoothstep(-120.0, -500.0, hC);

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

        // Atmospheric aerial-perspective depth haze on grazing oblique angles (gives true 3D mountain depth!)
        float horizonHaze = pow(1.0 - clamp(ndotv, 0.0, 1.0), 2.4) * smoothstep(0.65, 0.05, ndotv);
        vec3 hazeCol = uSurfaceMode > 1.5 ? vec3(0.46, 0.62, 0.82) : vec3(0.10, 0.19, 0.30);
        col = mix(col, hazeCol, horizonHaze * 0.36);

        // Seamless opaque tile blending (zero translucent edge gaps between neighboring tiles!)
        float alpha = uOpacity * smoothstep(0.02, 0.10, ndotv);

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), alpha);
      }
    `,
    transparent: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 4,
  });
}

// Build DEM-draped tiered 3D vector rivers from Natural Earth 10m JSON
function buildRiverTiers(riversData, latLonToVec3, GLOBE_RADIUS) {
  const tiers = [
    { name: "major", maxRank: 3, radius: GLOBE_RADIUS * 1.0024, positions: [], uvs: [] },
    { name: "regional", maxRank: 6, radius: GLOBE_RADIUS * 1.0025, positions: [], uvs: [] },
    { name: "fine", maxRank: 9, radius: GLOBE_RADIUS * 1.0026, positions: [], uvs: [] },
  ];

  const riverLabels = [];
  const seenLabels = new Set();

  for (const r of riversData?.rivers || []) {
    const tier = r.r <= 3 ? tiers[0] : r.r <= 6 ? tiers[1] : tiers[2];
    let longestSeg = null;
    for (const seg of r.s || []) {
      if (!longestSeg || seg.length > longestSeg.length) longestSeg = seg;
      for (let i = 0; i < seg.length - 1; i++) {
        const [lon1, lat1] = seg[i];
        const [lon2, lat2] = seg[i + 1];
        if (Math.abs(lon1 - lon2) > 90) continue;
        const a = latLonToVec3(lat1, lon1, tier.radius);
        const b = latLonToVec3(lat2, lon2, tier.radius);
        tier.positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
        tier.uvs.push((lon1 + 180) / 360, 1 - (90 - lat1) / 180, (lon2 + 180) / 360, 1 - (90 - lat2) / 180);
      }
    }
    if (r.n && r.r <= 5 && longestSeg && longestSeg.length >= 2) {
      const key = r.n.toLowerCase();
      if (!seenLabels.has(key)) {
        seenLabels.add(key);
        const mid = longestSeg[Math.floor(longestSeg.length / 2)];
        riverLabels.push({ n: r.n, k: "river", r: r.r, lon: mid[0], lat: mid[1] });
      }
    }
  }

  const meshes = tiers.map((t, idx) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(t.positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(t.uvs, 2));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(idx === 0 ? 0x56dcff : idx === 1 ? 0x3ec0f2 : 0x2ba4dc) },
        uOpacity: { value: idx === 0 ? 0.65 : 0.0 },
        uDemMap: { value: null },
        uHasDem: { value: 0.0 },
        uReliefScale: { value: 0.00000058 },
      },
      vertexShader: `
        uniform sampler2D uDemMap;
        uniform float uHasDem;
        uniform float uReliefScale;
        varying float vFacing;
        void main() {
          vec3 pos = position;
          if (uHasDem > 0.5) {
            vec3 rgb = texture2D(uDemMap, uv).rgb;
            float h = (rgb.r * 255.0 * 256.0 + rgb.g * 255.0 + rgb.b * 255.0 / 256.0) - 32768.0;
            pos += normalize(pos) * (max(0.0, h) * uReliefScale + 0.0009);
          }
          vec4 worldPos = modelMatrix * vec4(pos, 1.0);
          vec3 N = normalize(worldPos.xyz);
          vec3 V = normalize(cameraPosition - worldPos.xyz);
          vFacing = dot(N, V);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vFacing;
        void main() {
          if (vFacing < 0.03 || uOpacity < 0.01) discard;
          float fade = smoothstep(0.03, 0.22, vFacing);
          gl_FragColor = vec4(uColor, uOpacity * fade);
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    const line = new THREE.LineSegments(geo, mat);
    line.renderOrder = 3;
    return line;
  });

  return { meshes, riverLabels };
}

// Build DEM-draped 3D lake outlines + fills from Natural Earth 50m Lakes
function buildLakesMesh(lakesData, latLonToVec3, GLOBE_RADIUS, overlayUniforms) {
  const outlinePos = [];
  const fillPos = [];
  const R = GLOBE_RADIUS * 1.0022;

  for (const lake of lakesData?.lakes || []) {
    for (const ring of lake.p || []) {
      if (ring.length < 4) continue;
      for (let i = 0; i < ring.length - 1; i++) {
        const [lon1, lat1] = ring[i];
        const [lon2, lat2] = ring[i + 1];
        if (Math.abs(lon1 - lon2) > 60) continue;
        const a = latLonToVec3(lat1, lon1, R);
        const b = latLonToVec3(lat2, lon2, R);
        outlinePos.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
      let cx = 0;
      let cy = 0;
      for (const [lon, lat] of ring) {
        cx += lon;
        cy += lat;
      }
      const center = latLonToVec3(cy / ring.length, cx / ring.length, R * 0.9999);
      for (let i = 0; i < ring.length - 1; i++) {
        const [lon1, lat1] = ring[i];
        const [lon2, lat2] = ring[i + 1];
        if (Math.abs(lon1 - lon2) > 40) continue;
        const a = latLonToVec3(lat1, lon1, R * 0.9999);
        const b = latLonToVec3(lat2, lon2, R * 0.9999);
        fillPos.push(center.x, center.y, center.z, a.x, a.y, a.z, b.x, b.y, b.z);
      }
    }
  }

  const makeLakeMat = (colorHex, opacity) =>
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uOpacity: { value: opacity },
        ...(overlayUniforms || {
          uDemMap: { value: null },
          uHasDem: { value: 0.0 },
          uOverlayRelief: { value: TERRAIN_RELIEF_SCALE },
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
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });

  const group = new THREE.Group();
  if (fillPos.length) {
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute("position", new THREE.Float32BufferAttribute(fillPos, 3));
    const fMesh = new THREE.Mesh(fGeo, makeLakeMat(0x16527c, 0.48));
    fMesh.renderOrder = 2;
    group.add(fMesh);
  }
  if (outlinePos.length) {
    const oGeo = new THREE.BufferGeometry();
    oGeo.setAttribute("position", new THREE.Float32BufferAttribute(outlinePos, 3));
    const oLines = new THREE.LineSegments(oGeo, makeLakeMat(0x62dcff, 0.42));
    oLines.renderOrder = 3;
    group.add(oLines);
  }
  return group;
}

export function createTerrainSystem({
  scene,
  earthMaterial,
  latLonToVec3,
  GLOBE_RADIUS,
  overlayUniforms = null,
}) {
  const terrainGroup = new THREE.Group();
  terrainGroup.visible = false;
  scene.add(terrainGroup);

  const tilesGroup = new THREE.Group();
  terrainGroup.add(tilesGroup);

  const hydroGroup = new THREE.Group();
  terrainGroup.add(hydroGroup);

  let mode = "obsidian"; // "obsidian" | "terrain" | "physical"
  let assetsPromise = null;
  let assetsLoaded = false;
  let demTexture = null;
  let demPixels = null;
  let demWidth = 0;
  let demHeight = 0;
  let globalImageryTex = null;
  let globalHillshadeTex = null;
  let riverMeshes = [];
  let lakesObj = null;
  let landforms = [];

  function sampleElevationMetersAtVec3(vec3) {
    if (!demPixels || !demWidth || !demHeight || !vec3) return 0;
    const len = vec3.length();
    if (len < 0.0001) return 0;
    const dx = vec3.x / len;
    const dy = Math.max(-1, Math.min(1, vec3.y / len));
    const dz = vec3.z / len;
    let u = Math.atan2(dz, -dx) / (Math.PI * 2);
    if (u < 0) u += 1;
    const v = Math.max(0, Math.min(1, Math.asin(dy) / Math.PI + 0.5));
    const px = Math.min(demWidth - 1, Math.max(0, Math.floor(u * demWidth)));
    // Canvas row 0 is top (+90N, v=1), row height-1 is bottom (-90S, v=0)
    const py = Math.min(demHeight - 1, Math.max(0, Math.floor((1 - v) * demHeight)));
    const idx = (py * demWidth + px) * 4;
    const r = demPixels[idx];
    const g = demPixels[idx + 1];
    const b = demPixels[idx + 2];
    return r * 256 + g + b / 256 - 32768;
  }

  function liftPosition(vec3) {
    if (!vec3 || mode === "obsidian" || !demPixels) return vec3;
    const h = sampleElevationMetersAtVec3(vec3);
    const lift = Math.max(0, h) * TERRAIN_RELIEF_SCALE + 0.0008;
    const len = vec3.length();
    if (len < 0.0001) return vec3;
    return vec3.clone().multiplyScalar((len + lift) / len);
  }

  // Live Zoom-In Multi-Layer Tile Cache (DEM + Imagery + Hillshade, LRU max 110 GPU tiles)
  const tileCache = new Map();
  const inflightTiles = new Set();
  const MAX_CACHED_TILES = 110;
  let lastTileUpdateMs = 0;
  let activeTileZoom = 3;
  let activeTilesCount = 0;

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

  function loadGlobalTerrainAssets() {
    if (assetsPromise) return assetsPromise;
    assetsPromise = Promise.all([
      loadImageTexture("/data/terrain/dem-global.png", { nearest: true }),
      loadImageTexture("/data/terrain/earth-imagery-global.webp", { srgb: true, mipmaps: true }),
      loadImageTexture("/data/terrain/earth-hillshade-global.webp", { mipmaps: true }),
      fetch("/data/terrain/rivers-10m.json", { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch("/data/terrain/lakes-50m.json", { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch("/data/terrain/landforms.json", { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([dem, imagery, hillshade, riversData, lakesData, landformsData]) => {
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
        try {
          const img = dem.image;
          if (img && img.width && img.height) {
            const c = document.createElement("canvas");
            c.width = img.width;
            c.height = img.height;
            const cx = c.getContext("2d", { willReadFrequently: true });
            if (cx) {
              cx.drawImage(img, 0, 0);
              demPixels = cx.getImageData(0, 0, img.width, img.height).data;
              demWidth = img.width;
              demHeight = img.height;
            }
          }
        } catch {
          // Canvas pixel read optional; GPU DEM draping still works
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
      if (riversData) {
        const { meshes, riverLabels } = buildRiverTiers(riversData, latLonToVec3, GLOBE_RADIUS);
        riverMeshes = meshes;
        for (const m of meshes) {
          if (dem) {
            m.material.uniforms.uDemMap.value = dem;
            m.material.uniforms.uHasDem.value = 1.0;
          }
          hydroGroup.add(m);
        }
        landforms = [...(landformsData?.items || []), ...riverLabels];
      } else if (landformsData?.items) {
        landforms = landformsData.items;
      }
      if (lakesData) {
        lakesObj = buildLakesMesh(lakesData, latLonToVec3, GLOBE_RADIUS, overlayUniforms);
        hydroGroup.add(lakesObj);
      }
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
      overlayUniforms.uOverlayRelief.value = clean === "obsidian" ? 0.0 : TERRAIN_RELIEF_SCALE;
    }
    terrainGroup.visible = clean !== "obsidian";
    for (const entry of tileCache.values()) {
      entry.mat.uniforms.uSurfaceMode.value = modeNum;
    }
    if (riverMeshes.length === 3) {
      const cols =
        clean === "physical"
          ? [0x58d4ff, 0x3db5eb, 0x2a97cf]
          : [0x60e2ff, 0x42c8f5, 0x2ba8dc];
      riverMeshes.forEach((m, i) => m.material.uniforms.uColor.value.setHex(cols[i]));
    }
    if (clean !== "obsidian" && !assetsLoaded) {
      loadGlobalTerrainAssets();
    }
  }

  function pruneTileCache() {
    if (tileCache.size <= MAX_CACHED_TILES) return;
    const sorted = [...tileCache.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    const excess = tileCache.size - MAX_CACHED_TILES;
    for (let i = 0; i < excess; i++) {
      const [key, entry] = sorted[i];
      if (entry.mesh.visible) continue;
      tilesGroup.remove(entry.mesh);
      entry.geo.dispose();
      entry.mat.dispose();
      entry.demTex?.dispose?.();
      entry.imageryTex?.dispose?.();
      entry.hillshadeTex?.dispose?.();
      tileCache.delete(key);
    }
  }

  function requestTile(z, x, y, sunDir) {
    const key = `${z}/${x}/${y}`;
    if (tileCache.has(key) || inflightTiles.has(key)) return;
    inflightTiles.add(key);

    // Fetch real DEM + Swiss Hillshade + Satellite Imagery concurrently for 10X terrain fidelity
    Promise.all([
      loadImageTexture(`/api/globe/terrain-tile/dem/${z}/${x}/${y}`, { nearest: true }),
      loadImageTexture(`/api/globe/terrain-tile/hillshade/${z}/${x}/${y}`),
      loadImageTexture(`/api/globe/terrain-tile/imagery/${z}/${x}/${y}`, { srgb: true }),
    ])
      .then(([demTex, hillshadeTex, imageryTex]) => {
        inflightTiles.delete(key);
        if (!demTex) {
          hillshadeTex?.dispose?.();
          imageryTex?.dispose?.();
          return;
        }
        const segs = z >= 7 ? 56 : z >= 5 ? 48 : 36;
        const { geo } = createTilePatchGeometry(
          z,
          x,
          y,
          latLonToVec3,
          GLOBE_RADIUS * 1.0005,
          segs,
        );
        const modeNum = mode === "physical" ? 2.0 : mode === "terrain" ? 1.0 : 0.0;
        const mat = createTerrainTileMaterial(demTex, {
          mode: modeNum,
          tileZoom: z,
          sunDir,
          reliefExag: z >= 7 ? 1.15 : 1.0,
        });
        if (hillshadeTex) {
          mat.uniforms.uHillshadeTile.value = hillshadeTex;
          mat.uniforms.uHasHillshade.value = 1.0;
        }
        if (imageryTex) {
          mat.uniforms.uImageryTile.value = imageryTex;
          mat.uniforms.uHasImagery.value = 1.0;
        }
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = 1;
        mesh.visible = false;
        tilesGroup.add(mesh);

        tileCache.set(key, {
          mesh,
          mat,
          geo,
          demTex,
          imageryTex,
          hillshadeTex,
          z,
          x,
          y,
          lastUsed: performance.now(),
          targetOpacity: 0,
        });
        pruneTileCache();
      })
      .catch(() => {
        inflightTiles.delete(key);
      });
  }

  function update({ camLatDeg, camLonDeg, distance, dt, sunDir }) {
    const zoomFactor = THREE.MathUtils.clamp((2.6 - distance) / 1.58, 0, 1);
    if (earthMaterial.uniforms.uZoomFactor) {
      earthMaterial.uniforms.uZoomFactor.value = zoomFactor;
    }

    if (mode === "obsidian") {
      activeTileZoom = 3;
      activeTilesCount = 0;
      return;
    }

    // Progressive Zoom-Adaptive DEM-Draped River Opacity
    if (riverMeshes.length === 3) {
      const physicalDim = mode === "physical" ? 0.72 : 1.0;
      const majorOp = THREE.MathUtils.clamp(0.45 + zoomFactor * 0.42, 0.36, 0.88) * physicalDim;
      const regOp = THREE.MathUtils.smoothstep(2.15 - distance, 0.0, 0.72) * 0.72 * physicalDim;
      const fineOp = THREE.MathUtils.smoothstep(1.45 - distance, 0.0, 0.34) * 0.65 * physicalDim;
      riverMeshes[0].material.uniforms.uOpacity.value = majorOp;
      riverMeshes[1].material.uniforms.uOpacity.value = regOp;
      riverMeshes[2].material.uniforms.uOpacity.value = fineOp;
    }

    // Deep high-resolution LOD ladder up to z=9 (~300m/px!)
    let targetZ = 0;
    if (distance < 1.028) targetZ = 9;
    else if (distance < 1.055) targetZ = 8;
    else if (distance < 1.115) targetZ = 7;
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
          desiredKeys.add(`${targetZ}/${tx}/${ty}`);
        }
      }

      if (now - lastTileUpdateMs > 100) {
        lastTileUpdateMs = now;
        for (const key of desiredKeys) {
          if (!tileCache.has(key) && inflightTiles.size < 12) {
            const [zs, xs, ys] = key.split("/");
            requestTile(Number(zs), Number(xs), Number(ys), sunDir);
          }
        }
      }
    }

    // Keep parent/previous LOD tiles visible as fallback while higher-res tiles finish loading!
    let desiredLoaded = 0;
    for (const k of desiredKeys) {
      if (tileCache.has(k)) desiredLoaded++;
    }
    const desiredReadyRatio = desiredKeys.size > 0 ? desiredLoaded / desiredKeys.size : 1;

    let visibleCount = 0;
    const ease = 1 - Math.exp(-8.5 * dt);
    for (const [key, entry] of tileCache) {
      const want = desiredKeys.has(key);
      const keepFallback = !want && desiredReadyRatio < 0.75 && Math.abs(entry.z - targetZ) === 1 && entry.mesh.visible;
      if (want) {
        entry.lastUsed = now;
        entry.targetOpacity = 1.0;
        entry.mat.uniforms.uSunDir.value.copy(sunDir);
        visibleCount++;
      } else if (keepFallback) {
        entry.targetOpacity = 0.92;
      } else {
        entry.targetOpacity = 0.0;
      }
      const cur = entry.mat.uniforms.uOpacity.value;
      const next = cur + (entry.targetOpacity - cur) * ease;
      entry.mat.uniforms.uOpacity.value = next;
      entry.mesh.visible = next > 0.015;
    }
    activeTilesCount = visibleCount;
  }

  function getVisibleLandformLabels(distance, rect, projectToScreen) {
    if (mode === "obsidian" || !landforms.length || distance > 2.65) return [];

    const maxRank =
      distance < 1.12 ? 8 : distance < 1.38 ? 6 : distance < 1.8 ? 4 : 2;
    const maxLabels = distance < 1.2 ? 26 : distance < 1.6 ? 16 : 10;

    const out = [];
    const occupied = [];
    const minSepX = 96;
    const minSepY = 26;

    for (const item of landforms) {
      if (item.r > maxRank) continue;
      if (item.k === "peak" && distance > 1.75 && item.r > 1) continue;
      if (item.k === "river" && distance > 1.95 && item.r > 2) continue;

      const elevLift = item.k === "peak" && item.m ? item.m * 0.00000062 + 0.0018 : 0.0022;
      const pos = latLonToVec3(item.lat, item.lon, GLOBE_RADIUS * (1.0 + elevLift));
      const proj = projectToScreen(pos, rect);
      if (!proj || proj.facing < 0.08) continue;
      if (
        proj.screenX < 70 ||
        proj.screenX > rect.width - 70 ||
        proj.screenY < 60 ||
        proj.screenY > rect.height - 90
      ) {
        continue;
      }

      let collides = false;
      for (let i = 0; i < occupied.length; i++) {
        if (
          Math.abs(occupied[i][0] - proj.screenX) < minSepX &&
          Math.abs(occupied[i][1] - proj.screenY) < minSepY
        ) {
          collides = true;
          break;
        }
      }
      if (collides) continue;
      occupied.push([proj.screenX, proj.screenY]);

      out.push({
        id: `lf:${item.k}:${item.n}`,
        name: item.k === "peak" && item.m ? `${item.n} · ${item.m.toLocaleString("en-US")}m` : item.n,
        kind: item.k,
        screenX: proj.screenX,
        screenY: proj.screenY,
      });
      if (out.length >= maxLabels) break;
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
      loadingTiles: inflightTiles.size,
      assetsLoaded,
      detailLabel,
    };
  }

  function dispose() {
    for (const entry of tileCache.values()) {
      tilesGroup.remove(entry.mesh);
      entry.geo.dispose();
      entry.mat.dispose();
      entry.demTex?.dispose?.();
      entry.imageryTex?.dispose?.();
      entry.hillshadeTex?.dispose?.();
    }
    tileCache.clear();
    for (const m of riverMeshes) {
      hydroGroup.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
    if (lakesObj) {
      lakesObj.traverse((c) => {
        c.geometry?.dispose?.();
        c.material?.dispose?.();
      });
      hydroGroup.remove(lakesObj);
    }
    demTexture?.dispose?.();
    globalImageryTex?.dispose?.();
    globalHillshadeTex?.dispose?.();
    scene.remove(terrainGroup);
  }

  return {
    setMode,
    getMode: () => mode,
    update,
    getVisibleLandformLabels,
    getTelemetry,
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
      GLOBE_RADIUS * 1.0036,
      GLOBE_RADIUS * 1.0049,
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
      const role = n.role || "belligerent";
      const isRussiaAid = role === "material_support" && n.side === "russia";
      const fillHex =
        role === "belligerent"
          ? 0xff3b30
          : role === "deployed"
            ? 0xff9e38
            : isRussiaAid
              ? 0xff7043
              : role === "material_support"
                ? 0x4ae0ff
                : 0xb38cff;
      const borderHex =
        role === "belligerent"
          ? 0xff847b
          : role === "deployed"
            ? 0xffc670
            : isRussiaAid
              ? 0xffa685
              : role === "material_support"
                ? 0x8ef2ff
                : 0xd4beff;
      const fillOp =
        role === "belligerent"
          ? 0.28
          : role === "deployed"
            ? 0.21
            : isRussiaAid
              ? 0.16
              : role === "material_support"
                ? largeCoalition && !n.primary
                  ? 0.11
                  : 0.14
                : 0.10;

      if (geo?.fillGeo) {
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
            : role === "deployed"
              ? 0.86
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
      // (for large global coalitions like Ukraine-Russia, draw arcs for primary hubs to prevent visual clutter)
      const drawArc = !largeCoalition || n.primary || role === "belligerent" || role === "deployed";
      if (drawArc && anchor && role !== "diplomatic" && Number.isFinite(n.lat) && Number.isFinite(n.lon)) {
        const a = latLonToVec3(n.lat, n.lon, GLOBE_RADIUS * 1.005);
        const b = latLonToVec3(anchor.lat, anchor.lon, GLOBE_RADIUS * 1.005);
        const dist = a.distanceTo(b);
        if (dist > 0.08) {
          const lift = Math.min(0.22, 0.035 + dist * 0.11);
          const pts = [];
          const prog = [];
          const steps = 34;
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const p = new THREE.Vector3().lerpVectors(a, b, t).normalize();
            pts.push(p.multiplyScalar(GLOBE_RADIUS * 1.005 + Math.sin(t * Math.PI) * lift));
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
      const pos = latLonToVec3(n.lat, n.lon, GLOBE_RADIUS * 1.008);
      const proj = projectToScreen(pos, rect);
      if (!proj || proj.facing < 0.18) continue;
      const isRussiaAid = n.role === "material_support" && n.side === "russia";
      const roleTag =
        n.role === "belligerent"
          ? "COMBATANT"
          : n.role === "deployed"
            ? "DEPLOYED"
            : isRussiaAid
              ? "RU · ARMS / DUAL-USE"
              : n.role === "material_support"
                ? "AID · NON-COMBAT"
                : "DIPLOMATIC";
      out.push({
        id: `nat:${n.iso}`,
        name: `${n.name} · ${roleTag}`,
        role: isRussiaAid ? "material_support-ru" : n.role,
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

// ── Global Conflicts 3D Layer Builder ─────────────────────────────────────────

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
  if (!theaters.length && !events.length && !arcs.length) return;

  const zoneR = GLOBE_RADIUS * 1.0032;
  const borderR = GLOBE_RADIUS * 1.0044;
  const frontR = GLOBE_RADIUS * 1.0054;

  for (const t of theaters) {
    const colorHex =
      t.status === "war"
        ? 0xff3b30
        : t.status === "active" || t.status === "emerging"
          ? 0xff6238
          : 0xff9f2e;

    if (Array.isArray(t.polygon) && t.polygon.length >= 3) {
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
      const fillMat = createHatchedZoneMaterial(colorHex, t.severity, overlayUniforms);
      const fillMesh = new THREE.Mesh(fillGeo, fillMat);
      fillMesh.renderOrder = 5;
      conflictsGroup.add(fillMesh);
      animatedLines.push(fillMat);

      const ringPts = [];
      const ringProg = [];
      const closed = [...t.polygon, t.polygon[0]];
      const segSub = 5;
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
      const perim = createAnimatedLine(ringPts, ringProg, {
        color: colorHex,
        pulseColor: 0xffe6d6,
        opacity: t.status === "war" ? 0.88 : 0.65,
        speed: t.status === "war" ? 0.24 : 0.14,
      });
      perim.renderOrder = 5;
      conflictsGroup.add(perim);
      animatedLines.push(perim.material);
    }

    if (Array.isArray(t.frontline) && t.frontline.length >= 2) {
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

  for (const arc of arcs) {
    if (!arc.from || !arc.to) continue;
    const a = latLonToVec3(arc.from.lat, arc.from.lon, GLOBE_RADIUS * 1.005);
    const b = latLonToVec3(arc.to.lat, arc.to.lon, GLOBE_RADIUS * 1.005);
    const dist = a.distanceTo(b);
    const lift = Math.min(0.18, 0.03 + dist * 0.085);
    const pts = [];
    const prog = [];
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = new THREE.Vector3().lerpVectors(a, b, t).normalize();
      const h = GLOBE_RADIUS * 1.005 + Math.sin(t * Math.PI) * lift;
      pts.push(p.multiplyScalar(h));
      prog.push(t);
    }
    const arcCol =
      arc.kind === "proxy" || arc.kind === "spillover"
        ? 0xff5238
        : arc.kind === "arms"
          ? 0xff9f40
          : 0x5ce1ff;
    const line = createAnimatedLine(pts, prog, {
      color: arcCol,
      pulseColor: 0xfff0e0,
      opacity: 0.72,
      speed: 0.28,
    });
    line.renderOrder = 5;
    conflictsGroup.add(line);
    animatedLines.push(line.material);
  }

  if (events.length) {
    const evRadius = GLOBE_RADIUS + 0.006;
    const cloud = createGeoPointCloud(events, {
      colorHex: 0xff553d,
      baseSize: 6.2,
      opacity: 0.92,
      radius: evRadius,
      dpr,
    });
    if (cloud) {
      cloud.renderOrder = 7;
      conflictsGroup.add(cloud);
      animatedLines.push(cloud.material);
    }
    for (const ev of events) {
      if (!Number.isFinite(ev.lat) || !Number.isFinite(ev.lon)) continue;
      const pos = latLonToVec3(ev.lat, ev.lon, evRadius);
      const col =
        ev.conflictKind === "maritime"
          ? 0xffa940
          : ev.conflictKind === "cyber"
            ? 0x5ce1ff
            : 0xff493b;
      interactivePoints.push({
        id: ev.id,
        type: "conflict-event",
        intType: "CONFLICT",
        severity: ev.severity || "critical",
        name: ev.name || ev.theaterName || "Conflict Event",
        shortName: ev.shortName || "Conflict",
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
