// 100X AAA WebGL Three.js Global Intelligence Observatory Engine:
// - Analytical ray-sphere solar-eclipse atmosphere shader (zero banding, zero muddy fog)
// - 4K procedural obsidian Earth + ocean specular mask + orbital micro night-lights
// - Razor-sharp 50m Natural Earth 3D vector coastlines & country borders
// - Analytical GLSL SDF precision optical beacons (flush orbital optics, zero spikes into space)
// - Smoothly bent, globe-hugging geodesic corridors & elevated upper-atmosphere stock arcs

import * as THREE from "three";
import { feature as topoFeature, mesh as topoMesh } from "topojson-client";
import {
  buildConflicts3D,
  createNationHighlighter,
  createTerrainSystem,
  OVERLAY_DEM_LIFT_GLSL,
  OVERLAY_HORIZON_GLSL,
  TERRAIN_SHADING_GLSL,
} from "./terrain-conflicts.js";
import { createWeatherSystem } from "./weather-layer.js";

const DEG2RAD = Math.PI / 180;
const GLOBE_RADIUS = 1;
export const GLOBE_MIN_CAM_DIST = 1.018;
export const GLOBE_MAX_CAM_DIST = 3.7;

export function computeFlyToDistance(
  currentDistance,
  requestedDistance = null,
  {
    allowZoomOut = false,
    minDist = GLOBE_MIN_CAM_DIST,
    maxDist = GLOBE_MAX_CAM_DIST,
  } = {},
) {
  const safeCurrent = Number.isFinite(currentDistance)
    ? THREE.MathUtils.clamp(currentDistance, minDist, maxDist)
    : THREE.MathUtils.clamp(2.52, minDist, maxDist);
  if (requestedDistance == null || !Number.isFinite(requestedDistance)) {
    return safeCurrent;
  }
  const safeRequested = THREE.MathUtils.clamp(requestedDistance, minDist, maxDist);
  if (allowZoomOut) {
    return safeRequested;
  }
  return Math.min(safeCurrent, safeRequested);
}

export function latLonToVec3(lat, lon, radius = GLOBE_RADIUS) {
  const phi = (lon + 180) * DEG2RAD;
  const theta = (90 - lat) * DEG2RAD;
  return new THREE.Vector3(
    -radius * Math.cos(phi) * Math.sin(theta),
    radius * Math.cos(theta),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

export function colorForIntType(intType, severity = "normal") {
  if (intType === "ORIGIN") return 0xffffff;
  if (intType === "PORTFOLIO") return 0x4de8b4;
  if (severity === "critical") return 0xff493b;
  switch (intType) {
    case "CYBINT":
      return 0x5ce1ff;
    case "SUBSEA":
      return 0x38e4ff;
    case "IXP":
      return 0x2cf2d6;
    case "TECHINT":
    case "CLOUD":
      return 0x42d8ff;
    case "AI":
      return 0xa882ff;
    case "FABS":
      return 0xc696ff;
    case "ENERGY":
      return 0xffbe55;
    case "CHOKEPOINT":
      return 0xffa940;
    case "VESSEL":
      return 0x38e4ff;
    case "TANKER":
      return 0xff7d2e;
    case "LNG":
      return 0xff62c8;
    case "REF_OIL":
      return 0xff7d2e;
    case "REF_GAS":
      return 0xffd66b;
    case "REF_PETRO":
      return 0x38e4ff;
    case "REF_REE":
      return 0xe066ff;
    case "REF_METALS":
      return 0x4de8b4;
    case "MIN_BATTERY":
      return 0x4de8b4;
    case "MIN_REE_U":
      return 0xff62c8;
    case "MIN_COPPER":
      return 0xff8f3a;
    case "MIN_ORE":
      return 0xffd66b;
    case "CATALYST":
      return 0xffe17d;
    case "CONFLICT":
      return 0xff4236;
    case "WEATHER":
      return 0x38d9ff;
    case "GEOINT":
    case "MASINT":
      return 0xff7b42;
    case "HUMINT":
      return 0x4de8b4;
    case "FININT":
      return 0xf3cf74;
    case "SOCMINT":
      return 0xc696ff;
    case "OSINT":
    default:
      return 0xf5a352;
  }
}

function buildEarthTextures(countriesGeo) {
  const width = 4096;
  const height = 2048;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const maskW = 2048;
  const maskH = 1024;
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = maskW;
  maskCanvas.height = maskH;
  const mctx = maskCanvas.getContext("2d");
  mctx.fillStyle = "#ffffff";
  mctx.fillRect(0, 0, maskW, maskH);

  // Satin deep-space obsidian ocean
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, height);
  oceanGrad.addColorStop(0, "#04060b");
  oceanGrad.addColorStop(0.5, "#060a12");
  oceanGrad.addColorStop(1, "#04060b");
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, width, height);

  // Whisper-quiet precision graticule
  ctx.strokeStyle = "rgba(164, 186, 224, 0.025)";
  ctx.lineWidth = 1;
  for (let lon = -180; lon <= 180; lon += 15) {
    const x = ((lon + 180) / 360) * width;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 20) {
    const y = ((90 - lat) / 180) * height;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  const traceUnwrapped = (targetCtx, pts, w, h, lonShift = 0) => {
    for (let i = 0; i < pts.length; i++) {
      const x = ((pts[i][0] + lonShift + 180) / 360) * w;
      const y = ((90 - pts[i][1]) / 180) * h;
      if (i === 0) targetCtx.moveTo(x, y);
      else targetCtx.lineTo(x, y);
    }
    targetCtx.closePath();
  };

  // Antimeridian-safe ring rasterizer: unwraps Russia (Chukotka/Wrangel) & Fiji across ±180°
  // so Canvas2D never draws 360°-wide horizontal streaks across the Arctic or Pacific!
  const drawRing = (targetCtx, ring, w, h) => {
    if (!ring || ring.length < 3) return;
    let jumps = 0;
    let maxLat = -90;
    for (let i = 0; i < ring.length; i++) {
      if (ring[i][1] > maxLat) maxLat = ring[i][1];
      if (i > 0 && Math.abs(ring[i][0] - ring[i - 1][0]) > 180) jumps++;
    }
    if (jumps === 0) {
      traceUnwrapped(targetCtx, ring, w, h, 0);
      return;
    }
    if (jumps % 2 === 1 && maxLat < -50) {
      // South-polar cap (Antarctica): route the single ±180° seam cleanly along the South Pole edge
      const polarPts = [];
      for (let i = 0; i < ring.length; i++) {
        const cur = ring[i];
        if (i > 0) {
          const prev = ring[i - 1];
          const dLon = cur[0] - prev[0];
          if (dLon > 180) {
            polarPts.push([-180, prev[1]], [-180, -90], [180, -90], [180, cur[1]]);
          } else if (dLon < -180) {
            polarPts.push([180, prev[1]], [180, -90], [-180, -90], [-180, cur[1]]);
          }
        }
        polarPts.push(cur);
      }
      traceUnwrapped(targetCtx, polarPts, w, h, 0);
      return;
    }
    // Even antimeridian crossings (e.g. Chukotka Peninsula, Wrangel Island, Fiji):
    // unwrap continuously and stamp shifted copies so Canvas2D clips cleanly at x=0 and x=w
    const unwrapped = [];
    let offset = 0;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (let i = 0; i < ring.length; i++) {
      const [rawLon, lat] = ring[i];
      if (i > 0) {
        const diff = rawLon + offset - unwrapped[i - 1][0];
        if (diff > 180) offset -= 360;
        else if (diff < -180) offset += 360;
      }
      const lon = rawLon + offset;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      unwrapped.push([lon, lat]);
    }
    traceUnwrapped(targetCtx, unwrapped, w, h, 0);
    if (maxLon > 180) traceUnwrapped(targetCtx, unwrapped, w, h, -360);
    if (minLon < -180) traceUnwrapped(targetCtx, unwrapped, w, h, 360);
  };

  if (countriesGeo?.features) {
    ctx.save();
    ctx.fillStyle = "#131824";
    ctx.shadowColor = "rgba(105, 138, 198, 0.24)";
    ctx.shadowBlur = 12;
    ctx.strokeStyle = "rgba(164, 184, 222, 0.26)";
    ctx.lineWidth = 1.25;
    ctx.lineJoin = "round";

    mctx.fillStyle = "#000000";

    for (const feat of countriesGeo.features) {
      const geom = feat.geometry;
      if (!geom) continue;
      ctx.beginPath();
      mctx.beginPath();
      if (geom.type === "Polygon") {
        for (const ring of geom.coordinates) {
          drawRing(ctx, ring, width, height);
          drawRing(mctx, ring, maskW, maskH);
        }
      } else if (geom.type === "MultiPolygon") {
        for (const poly of geom.coordinates) {
          for (const ring of poly) {
            drawRing(ctx, ring, width, height);
            drawRing(mctx, ring, maskW, maskH);
          }
        }
      }
      ctx.fill();
      ctx.stroke();
      mctx.fill();
    }
    ctx.restore();
  }

  // Zero decorative city dots: every glowing point on Earth is a real, interactive data signal!

  const colorMap = new THREE.CanvasTexture(canvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.anisotropy = 8;
  colorMap.needsUpdate = true;

  const oceanMask = new THREE.CanvasTexture(maskCanvas);
  oceanMask.needsUpdate = true;

  // High-resolution ocean-mask sampler so vessels NEVER render on land (snaps coastal port ships seaward, drops inland river barges)
  const maskData = mctx.getImageData(0, 0, maskW, maskH).data;
  const isPureOceanPx = (px, py) => {
    if (py < 0 || py >= maskH) return false;
    const wx = ((px % maskW) + maskW) % maskW;
    return maskData[(py * maskW + wx) * 4] >= 190;
  };
  const resolveOceanPosition = (lat, lon) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (Math.abs(lat) < 0.05 && Math.abs(lon) < 0.05) return null; // Drop AIS null-island 0,0
    const gx = Math.round(((lon + 180) / 360) * (maskW - 1));
    const gy = Math.round(((90 - lat) / 180) * (maskH - 1));
    if (isPureOceanPx(gx, gy)) {
      return { lat, lon, snapped: false };
    }
    // Search up to 3 pixels (~0.45 deg) seaward for vessels moored at coastal berths or narrow straits
    for (let rad = 1; rad <= 3; rad++) {
      let best = null;
      let bestScore = -1;
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
          const nx = gx + dx;
          const ny = gy + dy;
          if (!isPureOceanPx(nx, ny)) continue;
          // Prefer pixels surrounded by open water so chevrons sit cleanly offshore
          let waterNeighbors = 0;
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              if (isPureOceanPx(nx + ox, ny + oy)) waterNeighbors++;
            }
          }
          const score = waterNeighbors * 10 - (dx * dx + dy * dy);
          if (score > bestScore) {
            bestScore = score;
            best = [nx, ny];
          }
        }
      }
      if (best) {
        const [bx, by] = best;
        const wx = ((bx % maskW) + maskW) % maskW;
        return {
          lat: Number((90 - (by / (maskH - 1)) * 180).toFixed(4)),
          lon: Number(((wx / (maskW - 1)) * 360 - 180).toFixed(4)),
          snapped: true,
        };
      }
    }
    return null; // Deep inland river/canal vessel — exclude from ocean shipping layer
  };

  return { colorMap, oceanMask, resolveOceanPosition };
}

function buildVectorBorders(topology, overlayUniforms = null) {
  const meshGeo = topoMesh(topology, topology.objects.countries);
  const positions = [];
  const pushLine = (coords) => {
    for (let i = 0; i < coords.length - 1; i++) {
      const [lon1, lat1] = coords[i];
      const [lon2, lat2] = coords[i + 1];
      if (Math.abs(lon1 - lon2) > 120) continue;
      const a = latLonToVec3(lat1, lon1, GLOBE_RADIUS * 1.0014);
      const b = latLonToVec3(lat2, lon2, GLOBE_RADIUS * 1.0014);
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  };
  if (meshGeo.type === "MultiLineString") {
    for (const line of meshGeo.coordinates) pushLine(line);
  } else if (meshGeo.type === "LineString") {
    pushLine(meshGeo.coordinates);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.42, 0.80, -0.42).normalize() },
      // 0 = standard obsidian, 1 = quiet terrain ground display, 2 = crisp sovereign conflict borders
      uBorderMode: { value: 0.0 },
      ...(overlayUniforms || {
        uDemMap: { value: null },
        uHasDem: { value: 0.0 },
        uOverlayRelief: { value: 0.0 },
      }),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      void main() {
        vec4 worldPos = modelMatrix * vec4(liftByTerrainDem(position), 1.0);
        vWorldPos = worldPos.xyz;
        vNormalWorld = normalize(worldPos.xyz);
        vViewDirWorld = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform float uBorderMode;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      ${OVERLAY_HORIZON_GLSL}
      void main() {
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.01) discard;
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDirWorld);
        float ndotv = dot(N, V);
        if (ndotv < 0.02) discard;

        float limb = pow(1.0 - clamp(ndotv, 0.0, 1.0), 1.8);
        float sunAlign = clamp(dot(N, normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0);
        float warmKiss = pow(smoothstep(0.48, 0.99, sunAlign), 2.2) * limb;

        // Smooth interpolation across Obsidian (0) -> Quiet Terrain (1) -> Sovereign Conflict Borders (2)
        vec3 obsidianCol = mix(
          mix(vec3(0.40, 0.50, 0.68), vec3(0.58, 0.70, 0.92), limb),
          vec3(1.0, 0.78, 0.48),
          warmKiss * 0.72
        );
        float obsidianAlpha = clamp(
          mix(0.24, 0.52, limb) * smoothstep(0.02, 0.16, ndotv) + warmKiss * 0.24,
          0.0,
          0.78
        );

        vec3 terrainCol = vec3(0.78, 0.84, 0.92);
        float terrainAlpha = 0.14 * smoothstep(0.02, 0.18, ndotv);

        vec3 conflictCol = mix(vec3(0.76, 0.82, 0.92), vec3(0.95, 0.96, 1.0), limb * 0.6);
        float conflictAlpha = clamp(
          mix(0.54, 0.78, limb) * smoothstep(0.02, 0.14, ndotv),
          0.0,
          0.86
        );

        float t01 = clamp(uBorderMode, 0.0, 1.0);
        float t12 = clamp(uBorderMode - 1.0, 0.0, 1.0);
        vec3 col = mix(mix(obsidianCol, terrainCol, t01), conflictCol, t12);
        float alpha = mix(mix(obsidianAlpha, terrainAlpha, t01), conflictAlpha, t12) * vis;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const lines = new THREE.LineSegments(geometry, material);
  lines.renderOrder = 4;
  return lines;
}

function buildStarfield() {
  const count = 2600;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < count; i++) {
    const r = 14 + rand() * 30;
    const u = rand() * 2 - 1;
    const t = rand() * Math.PI * 2;
    const sq = Math.sqrt(1 - u * u);
    positions[i * 3] = r * sq * Math.cos(t);
    positions[i * 3 + 1] = r * u;
    positions[i * 3 + 2] = r * sq * Math.sin(t);

    const tint = rand();
    if (tint < 0.16) {
      colors[i * 3] = 1.0;
      colors[i * 3 + 1] = 0.86;
      colors[i * 3 + 2] = 0.7;
    } else if (tint < 0.38) {
      colors[i * 3] = 0.76;
      colors[i * 3 + 1] = 0.88;
      colors[i * 3 + 2] = 1.0;
    } else {
      colors[i * 3] = 0.93;
      colors[i * 3 + 1] = 0.95;
      colors[i * 3 + 2] = 0.99;
    }
    sizes[i] = 0.55 + Math.pow(rand(), 2.8) * 2.4;
    phases[i] = rand() * Math.PI * 2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aPhase;
      varying vec3 vColor;
      varying float vAlpha;
      uniform float uTime;
      uniform float uPixelRatio;
      void main() {
        vColor = color;
        vAlpha = 0.3 + 0.42 * sin(uTime * 0.7 + aPhase);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (18.0 / -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = exp(-d * d * 20.0);
        gl_FragColor = vec4(vColor, glow * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    blending: THREE.AdditiveBlending,
  });

  return new THREE.Points(geometry, material);
}

// Cinema-Grade Velvet-Obsidian Earth Shader in Solar-Eclipse Umbra:
// - Uses real land/ocean mask for crisp continent-vs-ocean material contrast (zero Arctic glare)
// - Subtle animated orbital night-light scintillation on metropolitan clusters
// - Razor-tight inner atmospheric grazing refraction matched 1:1 to the ACES corona
// - Interleaved Gradient Noise (IGN) dithering eliminates all 8-bit gradient banding
function createEarthMaterial(colorMap, oceanMask) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: colorMap },
      uOceanMask: { value: oceanMask },
      uDemMap: { value: colorMap },
      uHasDem: { value: 0.0 },
      uGlobalImagery: { value: colorMap },
      uHasGlobalImagery: { value: 0.0 },
      uGlobalHillshade: { value: colorMap },
      uHasGlobalHillshade: { value: 0.0 },
      uSurfaceMode: { value: 0.0 }, // 0 = obsidian, 1 = tactical terrain, 2 = physical 3D earth
      uZoomFactor: { value: 0.0 },
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.42, 0.80, -0.42).normalize() },
      uCoolFillDir: { value: new THREE.Vector3(-0.72, -0.42, 0.55).normalize() },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDirWorld = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform sampler2D uOceanMask;
      uniform sampler2D uDemMap;
      uniform float uHasDem;
      uniform sampler2D uGlobalImagery;
      uniform float uHasGlobalImagery;
      uniform sampler2D uGlobalHillshade;
      uniform float uHasGlobalHillshade;
      uniform float uSurfaceMode;
      uniform float uZoomFactor;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uCoolFillDir;
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;

      ${TERRAIN_SHADING_GLSL}

      vec3 acesFilm(vec3 x) {
        return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
      }

      float ign(vec2 p) {
        return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
      }

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 base = texture2D(uMap, vUv).rgb;
        float isOcean = texture2D(uOceanMask, vUv).r;
        float isLand = 1.0 - isOcean;

        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDirWorld);
        vec3 S = normalize(uSunDir);

        float ndotv = clamp(dot(N, V), 0.0, 1.0);

        vec3 col;
        if (uSurfaceMode > 0.5 && uHasDem > 0.5) {
          // 10X Global Earth Relief: Real DEM + Real Esri Satellite Imagery + Real Swiss Hillshade + Contours
          vec2 texel = vec2(1.0 / 2048.0, 1.0 / 1024.0);
          vec2 demSize = vec2(2048.0, 1024.0);
          float hC = sampleTerrariumBilinear(uDemMap, vUv, demSize, true);
          float hL = sampleTerrariumBilinear(uDemMap, vec2(fract(vUv.x - texel.x), vUv.y), demSize, true);
          float hR = sampleTerrariumBilinear(uDemMap, vec2(fract(vUv.x + texel.x), vUv.y), demSize, true);
          float hD = sampleTerrariumBilinear(uDemMap, vec2(vUv.x, clamp(vUv.y - texel.y, 0.001, 0.999)), demSize, true);
          float hU = sampleTerrariumBilinear(uDemMap, vec2(vUv.x, clamp(vUv.y + texel.y, 0.001, 0.999)), demSize, true);

          float cosLat = max(0.22, sin(vUv.y * 3.14159265));
          float dx = ((hR - hL) / (19500.0 * cosLat)) * 3.8;
          float dy = ((hU - hD) / 19500.0) * 3.8;
          vec3 up = vec3(0.0, 1.0, 0.0);
          vec3 east = normalize(cross(up, N) + vec3(0.0001, 0.0, 0.0));
          vec3 north = normalize(cross(N, east));
          vec3 pN = normalize(N - east * dx - north * dy);

          float slope = clamp(length(vec2(dx, dy)) * 1.45, 0.0, 1.0);
          vec3 sunNW = normalize(north * 0.58 - east * 0.54 + N * 0.61);
          vec3 fillW = normalize(-east * 0.72 - north * 0.25 + N * 0.65);
          float analyticShade = clamp(dot(pN, sunNW) * 0.74 + dot(pN, fillW) * 0.26, 0.0, 1.0);
          float valleyAo = 1.0 - clamp((hL + hR + hD + hU - 4.0 * hC) / 560.0, 0.0, 0.28);
          analyticShade *= valleyAo;
          float esriShade = uHasGlobalHillshade > 0.5 ? texture2D(uGlobalHillshade, vUv).r : 1.0;

          vec3 imgRgb = uHasGlobalImagery > 0.5 ? texture2D(uGlobalImagery, vUv).rgb : vec3(0.0);

          float stepM = mix(800.0, 350.0, uZoomFactor);
          float fCon = abs(fract(hC / stepM + 0.5) - 0.5) / max(0.0001, fwidth(hC / stepM));
          float contourMask = (1.0 - smoothstep(0.0, 1.4, fCon)) * isLand * smoothstep(60.0, 260.0, hC) * mix(0.42, 0.90, uZoomFactor);

          float fBathy = abs(fract(-hC / 1500.0 + 0.5) - 0.5) / max(0.0001, fwidth(-hC / 1500.0));
          float bathyContour = (1.0 - smoothstep(0.0, 1.45, fBathy)) * isOcean * smoothstep(-150.0, -700.0, hC);

          float oceanBlend = max(isOcean, smoothstep(5.0, -25.0, hC) * 0.75);
          col = composeTerrainColor(
            hC,
            slope,
            oceanBlend,
            analyticShade,
            esriShade,
            imgRgb,
            uHasGlobalImagery,
            uSurfaceMode,
            contourMask,
            bathyContour
          );
          // Subtle orbital volume shading so the globe retains dramatic 3D spherical curvature
          col *= mix(0.76, 1.08, pow(ndotv, 0.45));
        } else {
          // Sculpted deep-space umbra volume: velvety abyssal ocean vs slightly warmer tactile land
          float volume = mix(0.84 + 0.30 * pow(ndotv, 0.62), 0.66 + 0.34 * pow(ndotv, 0.78), isOcean);
          float microRelief = isLand * (hash21(floor(vUv * vec2(512.0, 256.0))) - 0.5) * 0.012;
          col = base * volume + vec3(0.008, 0.011, 0.018) * isLand * pow(ndotv, 1.1) + microRelief;

          // Subtle breathing urban night-light scintillation on warm city clusters
          float cityMask = smoothstep(0.16, 0.42, base.r - base.b * 0.55) * isLand;
          float twinkle = 0.92 + 0.14 * sin(uTime * 1.35 + vUv.x * 180.0 + vUv.y * 90.0);
          col += vec3(1.0, 0.68, 0.34) * cityMask * 0.24 * twinkle;
        }

        // Cool stratospheric sapphire earthshine on anti-solar western/southern limb
        float coolAlign = clamp(dot(N, normalize(uCoolFillDir)) * 0.5 + 0.5, 0.0, 1.0);
        float coolRim = pow(1.0 - ndotv, 4.2) * (0.36 + 0.64 * coolAlign);
        col += vec3(0.11, 0.24, 0.48) * coolRim * mix(0.62, 0.48, isOcean);

        // Solar eclipse limb alignment (strictly hugging the outer curved horizon)
        float sunAlign = clamp(dot(N, S) * 0.5 + 0.5, 0.0, 1.0);
        float solarArc = pow(smoothstep(0.26, 0.992, sunAlign), 1.85);
        float crest = pow(smoothstep(0.66, 1.0, sunAlign), 2.5);

        // Razor-tight inner atmospheric grazing refraction (zero broad glare blobs!)
        float grazingScatter = pow(1.0 - ndotv, 5.6);
        float razorRefraction = pow(1.0 - ndotv, 15.5);

        vec3 deepUmber = vec3(0.24, 0.05, 0.04);
        vec3 vermilion = vec3(0.96, 0.29, 0.11);
        vec3 champagne = vec3(1.0, 0.76, 0.44);
        vec3 diamond = vec3(1.0, 0.985, 0.94);

        vec3 limbCol = mix(deepUmber, vermilion, smoothstep(0.06, 0.46, solarArc));
        limbCol = mix(limbCol, champagne, smoothstep(0.40, 0.80, solarArc));
        limbCol = mix(limbCol, diamond, crest);

        vec3 hdr = col;
        hdr += limbCol * grazingScatter * (0.16 + 0.96 * solarArc);
        hdr += mix(champagne, diamond, crest) * razorRefraction * (0.28 + 2.05 * solarArc);

        vec3 toneMapped = mix(hdr, acesFilm(hdr * 1.14), smoothstep(0.22, 1.15, max(hdr.r, max(hdr.g, hdr.b))));
        // Sub-pixel IGN dithering eliminates 8-bit gradient banding on dark OLED screens
        toneMapped += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
        gl_FragColor = vec4(clamp(toneMapped, 0.0, 1.0), 1.0);
      }
    `,
  });
}

// IMAX-Grade Analytical Ray-Sphere ACES Solar-Eclipse Corona Shader:
// - Exact closest-approach ray altitude h = max(0, b - 1.0)
// - Multi-octave animated coronal plasma filaments along the ~1:30 diamond-ring crest
// - ACES filmic HDR tone-mapping + IGN dithering for zero concentric banding
function createAnalyticalCoronaMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.42, 0.80, -0.42).normalize() },
      uCoolFillDir: { value: new THREE.Vector3(-0.72, -0.42, 0.55).normalize() },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform vec3 uCoolFillDir;
      uniform float uTime;
      varying vec3 vWorldPos;

      vec3 acesFilm(vec3 x) {
        return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
      }

      float ign(vec2 p) {
        return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
      }

      void main() {
        vec3 ro = cameraPosition;
        vec3 rd = normalize(vWorldPos - ro);

        float tClosest = dot(-ro, rd);
        vec3 closest = ro + rd * tClosest;
        float b = length(closest);

        // Smooth sub-pixel clip at solid Earth silhouette (r = 1.0)
        float limbMask = smoothstep(0.994, 1.001, b);
        if (limbMask <= 0.001) discard;

        float h = max(0.0, b - 1.0);
        vec3 limbDir = normalize(closest);

        vec3 S = normalize(uSunDir);
        float sunAlign = clamp(dot(limbDir, S) * 0.5 + 0.5, 0.0, 1.0);
        float solarArc = pow(smoothstep(0.24, 0.995, sunAlign), 1.85);
        float diamondCrest = pow(smoothstep(0.68, 1.0, sunAlign), 3.0);

        // Multi-octave organic solar-corona streamer filaments breathing slowly
        float azimuth = atan(limbDir.y, limbDir.x) + limbDir.z * 1.4;
        float filament =
          0.91 +
          0.055 * sin(azimuth * 8.0 + uTime * 0.16) +
          0.032 * cos(azimuth * 15.0 - uTime * 0.11) +
          0.018 * sin(azimuth * 27.0 + uTime * 0.08);

        float coolAlign = clamp(dot(limbDir, normalize(uCoolFillDir)) * 0.5 + 0.5, 0.0, 1.0);

        float chromosphere = exp(-h * 88.0);
        float innerMie = exp(-h * 24.5);
        float midCorona = exp(-h * 10.2) * filament;
        float farVeil = exp(-h * 4.8) * diamondCrest * filament;

        vec3 sapphire = vec3(0.15, 0.36, 0.74);
        vec3 crimson = vec3(0.88, 0.20, 0.08);
        vec3 amber = vec3(1.0, 0.64, 0.28);
        vec3 pearl = vec3(1.0, 0.98, 0.93);

        vec3 warm = mix(crimson, amber, smoothstep(0.14, 0.70, solarArc));
        warm = mix(warm, pearl, diamondCrest);

        vec3 hdr = vec3(0.0);
        hdr += sapphire * (chromosphere * 0.62 + innerMie * 0.24) * (1.0 - solarArc * 0.88) * (0.35 + 0.65 * coolAlign);
        hdr += mix(amber, pearl, smoothstep(0.32, 0.95, solarArc)) * chromosphere * (0.26 + 2.55 * solarArc);
        hdr += warm * innerMie * (0.08 + 1.12 * solarArc);
        hdr += mix(crimson, amber, diamondCrest) * midCorona * (0.02 + 0.45 * solarArc);
        hdr += mix(amber, pearl, 0.48) * farVeil * 0.48;

        float outerFeather = smoothstep(0.355, 0.14, h) * limbMask;
        vec3 mapped = acesFilm(hdr * outerFeather);
        mapped += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
        float alpha = clamp(max(mapped.r, max(mapped.g, mapped.b)) * 1.18, 0.0, 1.0);
        gl_FragColor = vec4(clamp(mapped, 0.0, 1.0), alpha);
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
}

// Aerospace GLSL Optical Precision Beacon with 4 distinct geometric signatures:
// uStyle 0 = Circular Aerospace Reticle, 1 = Hexagonal AI Supercluster Dome,
// 2 = Diamond Subsea Landing Prism, 3 = Dual-Ring Thermal Energy Hub
function createBeaconMaterial({ color, pulsing = false, isOrigin = false, style = 0, overlayUniforms = null }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uTime: { value: 0 },
      uPhase: { value: Math.random() * 6.28 },
      uHighlight: { value: 0 },
      uPulsing: { value: pulsing ? 1.0 : 0.0 },
      uOrigin: { value: isOrigin ? 1.0 : 0.0 },
      uStyle: { value: style },
      ...(overlayUniforms || {
        uDemMap: { value: null },
        uHasDem: { value: 0.0 },
        uOverlayRelief: { value: 0.0 },
        uCloseZoom: { value: 0.0 },
      }),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      varying vec2 vUv;
      varying float vHorizonFade;
      void main() {
        vUv = uv;
        vec3 centerWorld = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 liftedCenter = liftByTerrainDem(centerWorld);
        vec3 liftDelta = liftedCenter - centerWorld;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        worldPos.xyz += liftDelta;
        vec3 N = normalize(liftedCenter);
        vec3 V = normalize(cameraPosition - liftedCenter);
        float camDist = max(1.004, length(cameraPosition));
        float horizonCos = min(0.992, 1.0 / camDist);
        float cosAng = dot(N, normalize(cameraPosition));
        float geomVis = smoothstep(horizonCos - 0.004, horizonCos + 0.04, cosAng);
        vHorizonFade = geomVis * smoothstep(0.02, 0.22, clamp(dot(N, V), 0.0, 1.0));
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uPhase;
      uniform float uHighlight;
      uniform float uPulsing;
      uniform float uOrigin;
      uniform float uStyle;
      uniform float uCloseZoom;
      varying vec2 vUv;
      varying float vHorizonFade;

      // Exact regular hexagon distance field for GW AI Superclusters
      float sdHex(vec2 p) {
        p = abs(p);
        return max(dot(p, normalize(vec2(1.0, 1.7320508))), p.x);
      }

      // Exact diamond distance field for Subsea Cable Landing Stations
      float sdDiamond(vec2 p) {
        p = abs(p);
        return (p.x + p.y) * 0.70710678;
      }

      void main() {
        if (vHorizonFade <= 0.005) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        float cz = clamp(uCloseZoom, 0.0, 1.0);

        // Select geometric metric based on infrastructure signature
        float shapeD = r;
        if (uStyle > 0.5 && uStyle < 1.5) {
          shapeD = sdHex(p);
        } else if (uStyle >= 1.5 && uStyle < 2.5) {
          shapeD = sdDiamond(p);
        }

        // 1. Razor-crisp core (orbital incandescent dot -> surgical pinpoint on close-in zoom)
        float coreR = mix(
          mix(0.13, 0.19, uHighlight + uOrigin * 0.45),
          mix(0.055, 0.078, uHighlight),
          cz
        );
        float core = 1.0 - smoothstep(coreR * 0.35, coreR, shapeD);
        float hotCenter = exp(-r * r * mix(115.0, 260.0, cz)) * mix(1.0, 0.28, cz);

        // 2. Optical bloom halo (rich orbital glow -> whisper-subtle precision rim on close-in zoom)
        float bloomDecay = mix(mix(11.0, 6.2, uHighlight), mix(24.0, 18.0, uHighlight), cz);
        float bloomAmp = mix(mix(0.58, 0.96, uHighlight), mix(0.10, 0.17, uHighlight), cz);
        float bloom = exp(-r * r * bloomDecay) * bloomAmp;

        // 3. Precision signature ring (hairline tactical ring when zoomed in)
        float strokeW = mix(0.025, 0.0135, cz);
        float ringR = mix(mix(0.30, 0.42, uHighlight), mix(0.28, 0.36, uHighlight), cz);
        float ring = exp(-pow((shapeD - ringR) / strokeW, 2.0)) * mix(
          mix(0.50, 0.98, uHighlight + uOrigin * 0.42),
          mix(0.45, 0.82, uHighlight),
          cz
        );

        float extraRing = 0.0;
        if (uStyle > 0.5 && uStyle < 1.5) {
          // Hexagonal AI Supercluster dual counter-rotating neural energy segments
          float neural = smoothstep(0.25, 0.78, cos(ang * 6.0 - uTime * 1.1 + uPhase));
          extraRing = exp(-pow((shapeD - 0.54) / mix(0.022, 0.013, cz), 2.0)) * (0.42 + 0.58 * neural) * mix(1.0, 0.65, cz);
        } else if (uStyle >= 2.5) {
          // Thermal Energy concentric pressure ring
          extraRing = exp(-pow((r - 0.48) / mix(0.020, 0.012, cz), 2.0)) * mix(0.52, 0.36, cz);
        }

        // Precision aerospace crosshair hairlines + micro targeting brackets on close-in zoom
        float ticks = 0.0;
        if (uHighlight > 0.05) {
          float rotSpd = mix(1.4, 0.55, cz);
          float arcSeg = smoothstep(mix(0.35, 0.52, cz), mix(0.72, 0.82, cz), cos(ang * 4.0 + uTime * rotSpd));
          float outerR = exp(-pow((r - mix(0.64, 0.54, cz)) / mix(0.022, 0.013, cz), 2.0));
          ticks = outerR * arcSeg * uHighlight * mix(0.88, 0.68, cz);

          if (cz > 0.02) {
            float axisLine = max(
              exp(-pow(p.x / 0.012, 2.0)) * smoothstep(0.14, 0.19, abs(p.y)) * smoothstep(0.47, 0.42, abs(p.y)),
              exp(-pow(p.y / 0.012, 2.0)) * smoothstep(0.14, 0.19, abs(p.x)) * smoothstep(0.47, 0.42, abs(p.x))
            );
            ticks += axisLine * uHighlight * cz * 0.58;
          }
        }

        // 4. Slow expanding radar ripple (delicate & understated up close)
        float wave = 0.0;
        if (uPulsing > 0.5 || uHighlight > 0.12) {
          float t = fract(uTime * mix(0.40, 0.28, cz) + uPhase);
          float wR = mix(0.24, 0.32, cz) + t * mix(0.72, 0.52, cz);
          float wRing = exp(-pow((shapeD - wR) / mix(0.023, 0.012, cz), 2.0));
          wave = wRing * pow(1.0 - t, 2.1) * mix(0.60, 0.95, uHighlight) * mix(1.0, 0.40, cz);
        }

        vec3 accentCol = uColor;
        if (uStyle > 0.5 && uStyle < 1.5) {
          // Subtle electric cyan-to-violet neural shimmer for GW AI Superclusters
          accentCol = mix(uColor, vec3(0.34, 0.88, 1.0), 0.35 + 0.25 * sin(uTime * 1.6 + uPhase));
        }

        vec3 coreTint = mix(accentCol, vec3(1.0), mix(0.82, 0.65, cz));
        vec3 col = accentCol * (bloom + ring + extraRing + ticks + wave) + coreTint * (core * mix(1.0, 0.86, cz) + hotCenter * 0.94);
        float alpha = clamp(core * mix(1.0, 0.88, cz) + bloom * 0.84 + ring * 0.88 + extraRing * 0.82 + ticks * 0.85 + wave * 0.78, 0.0, 1.0) * vHorizonFade;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

// True spherical SLERP between two unit vectors (never cuts through Earth or shoots out)
function slerpUnit(a, b, t) {
  const dot = THREE.MathUtils.clamp(a.dot(b), -1, 1);
  const omega = Math.acos(dot);
  if (omega < 0.0005) return a.clone().lerp(b, t).normalize();
  const sinO = Math.sin(omega);
  const wa = Math.sin((1 - t) * omega) / sinO;
  const wb = Math.sin(t * omega) / sinO;
  return new THREE.Vector3()
    .addScaledVector(a, wa)
    .addScaledVector(b, wb)
    .normalize();
}

// Ocean-hugging multi-waypoint corridor (tight spherical surface curve, r = 1.0035)
function interpolateWaypoints(waypoints) {
  const pts = [];
  const progress = [];
  if (!waypoints || waypoints.length < 2) return { pts, progress };

  const totalSegs = waypoints.length - 1;
  for (let s = 0; s < totalSegs; s++) {
    const a = latLonToVec3(waypoints[s][0], waypoints[s][1], 1).normalize();
    const b = latLonToVec3(waypoints[s + 1][0], waypoints[s + 1][1], 1).normalize();
    const angle = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1));
    const steps = Math.max(8, Math.round(22 * Math.max(0.45, angle * 3.0)));
    for (let i = 0; i < (s === totalSegs - 1 ? steps + 1 : steps); i++) {
      const t = i / steps;
      const v = slerpUnit(a, b, t);
      const globalT = (s + t) / totalSegs;
      // Tightly hugs Earth's curved ocean surface with zero space projection
      v.multiplyScalar(GLOBE_RADIUS + 0.0035);
      pts.push(v);
      progress.push(globalT);
    }
  }
  return { pts, progress };
}

// Smoothly bent great-circle arc hugging Earth's curvature (gentle upper-atmosphere lift <= 0.052)
function buildArcPoints(fromLat, fromLon, toLat, toLon, maxLift = 0.052, steps = 96) {
  const a = latLonToVec3(fromLat, fromLon, 1).normalize();
  const b = latLonToVec3(toLat, toLon, 1).normalize();
  const angle = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1));
  const lift = Math.min(maxLift, Math.max(0.014, angle * 0.028));
  const pts = [];
  const progress = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const v = slerpUnit(a, b, t);
    const arch = Math.pow(Math.sin(t * Math.PI), 0.9);
    const r = GLOBE_RADIUS + 0.004 + arch * lift;
    pts.push(v.multiplyScalar(r));
    progress.push(t);
  }
  return { pts, progress };
}

function createAnimatedLine(pts, progress, { color, opacity = 0.72, speed = 0.22, pulseColor = 0xffffff, overlayUniforms = null }) {
  const positions = new Float32Array(pts.length * 3);
  const aProgress = new Float32Array(pts.length);
  for (let i = 0; i < pts.length; i++) {
    positions[i * 3] = pts[i].x;
    positions[i * 3 + 1] = pts[i].y;
    positions[i * 3 + 2] = pts[i].z;
    aProgress[i] = progress[i];
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aProgress", new THREE.BufferAttribute(aProgress, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uPulseColor: { value: new THREE.Color(pulseColor) },
      uOpacity: { value: opacity },
      uSpeed: { value: speed },
      uPhase: { value: Math.random() },
      ...(overlayUniforms || {
        uDemMap: { value: null },
        uHasDem: { value: 0.0 },
        uOverlayRelief: { value: 0.0 },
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
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uPulseColor;
      uniform float uOpacity;
      uniform float uSpeed;
      uniform float uPhase;
      varying float vProgress;
      varying vec3 vWorldPos;
      ${OVERLAY_HORIZON_GLSL}
      void main() {
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.01) discard;
        float wave = fract(vProgress * 1.8 - uTime * uSpeed + uPhase);
        float head = smoothstep(0.86, 1.0, wave);
        float tail = smoothstep(0.42, 0.96, wave) * 0.34;
        float edgeFade = smoothstep(0.0, 0.05, vProgress) * smoothstep(1.0, 0.95, vProgress);
        vec3 col = mix(uColor, uPulseColor, head * 0.92 + tail);
        float alpha = uOpacity * vis * edgeFade * (0.50 + 0.50 * head + tail * 0.45);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const line = new THREE.Line(geometry, material);
  line.renderOrder = 6;
  return line;
}

// Single-draw-call GPU Batched Bi-Directional Photon-Packet Subsea Fiber Mesh (renders 140+ real cables @ 60fps!)
function createBatchedSubseaMesh(cables = [], opacity = 0.76, overlayUniforms = null) {
  const posList = [];
  const progList = [];
  const phaseList = [];
  const flagshipList = [];

  for (let cIdx = 0; cIdx < cables.length; cIdx++) {
    const cable = cables[cIdx];
    const phase = ((cIdx * 0.6180339) % 1) * 6.28318;
    const isFlagship = cable.flagship ? 1.0 : 0.0;
    const segments = Array.isArray(cable.segments)
      ? cable.segments
      : Array.isArray(cable.waypoints)
        ? [cable.waypoints]
        : [];
    for (const seg of segments) {
      if (!Array.isArray(seg) || seg.length < 2) continue;
      // Subdivide long ocean spans cleanly along great circle so every cable hugs Earth smoothly
      const pts = [];
      for (let i = 0; i < seg.length - 1; i++) {
        const a = latLonToVec3(seg[i][0], seg[i][1], 1).normalize();
        const b = latLonToVec3(seg[i + 1][0], seg[i + 1][1], 1).normalize();
        const angle = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1));
        const sub = Math.max(2, Math.min(10, Math.round(angle * 16)));
        for (let s = 0; s < sub; s++) {
          pts.push(slerpUnit(a, b, s / sub).multiplyScalar(GLOBE_RADIUS + 0.0032));
        }
      }
      pts.push(latLonToVec3(seg.at(-1)[0], seg.at(-1)[1], GLOBE_RADIUS + 0.0032));

      const total = Math.max(1, pts.length - 1);
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        posList.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
        progList.push(i / total, (i + 1) / total);
        phaseList.push(phase, phase);
        flagshipList.push(isFlagship, isFlagship);
      }
    }
  }

  if (!posList.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(posList, 3));
  geometry.setAttribute("aProgress", new THREE.Float32BufferAttribute(progList, 1));
  geometry.setAttribute("aPhase", new THREE.Float32BufferAttribute(phaseList, 1));
  geometry.setAttribute("aFlagship", new THREE.Float32BufferAttribute(flagshipList, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: opacity },
      ...(overlayUniforms || {
        uDemMap: { value: null },
        uHasDem: { value: 0.0 },
        uOverlayRelief: { value: 0.0 },
      }),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      attribute float aProgress;
      attribute float aPhase;
      attribute float aFlagship;
      varying float vProgress;
      varying float vPhase;
      varying float vFlagship;
      varying vec3 vWorldPos;
      void main() {
        vProgress = aProgress;
        vPhase = aPhase;
        vFlagship = aFlagship;
        vec4 worldPos = modelMatrix * vec4(liftByTerrainDem(position), 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      varying float vProgress;
      varying float vPhase;
      varying float vFlagship;
      varying vec3 vWorldPos;
      ${OVERLAY_HORIZON_GLSL}
      void main() {
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis <= 0.01) discard;
        // Bi-directional high-speed laser photon packets streaming along each submarine fiber
        float fwd = fract(vProgress * 2.4 - uTime * (0.34 + vFlagship * 0.16) + vPhase);
        float rev = fract(vProgress * 1.9 + uTime * 0.26 + vPhase * 1.7);
        float pFwd = smoothstep(0.90, 1.0, fwd);
        float pRev = smoothstep(0.93, 1.0, rev) * 0.72;
        float tail = smoothstep(0.55, 0.96, fwd) * 0.28;
        float pulse = clamp(pFwd + pRev + tail, 0.0, 1.0);

        vec3 baseCol = mix(vec3(0.16, 0.72, 0.96), vec3(0.30, 0.94, 1.0), vFlagship);
        vec3 col = mix(baseCol, vec3(0.96, 1.0, 1.0), pulse * 0.92);
        float baseAlpha = mix(0.36, 0.70, vFlagship);
        float alpha = uOpacity * vis * (baseAlpha + pulse * 0.74);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const mesh = new THREE.LineSegments(geometry, material);
  mesh.renderOrder = 6;
  return mesh;
}

// Single-draw-call GPU Point Constellation for 1,930 Subsea Landing Stations & 249 PeeringDB Data Centers
function createGeoPointCloud(
  points = [],
  { colorHex = 0x38e4ff, baseSize = 4.2, opacity = 0.72, dpr = 1, radius = GLOBE_RADIUS + 0.005, overlayUniforms = null } = {},
) {
  if (!points.length) return null;
  const positions = new Float32Array(points.length * 3);
  const sizes = new Float32Array(points.length);
  const phases = new Float32Array(points.length);
  let count = 0;

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const lat = Array.isArray(pt) ? pt[0] : pt?.lat;
    const lon = Array.isArray(pt) ? pt[1] : pt?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const v = latLonToVec3(lat, lon, radius);
    positions[count * 3] = v.x;
    positions[count * 3 + 1] = v.y;
    positions[count * 3 + 2] = v.z;
    const weight = Array.isArray(pt)
      ? 1.0
      : pt.nets
        ? Math.min(2.2, 0.85 + Math.log2(Math.max(1, pt.nets)) * 0.14)
        : 1.0;
    sizes[count] = baseSize * weight * dpr;
    phases[count] = ((i * 0.6180339) % 1) * 6.28318;
    count++;
  }
  if (!count) return null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(positions.subarray(0, count * 3), 3),
  );
  geometry.setAttribute(
    "aSize",
    new THREE.BufferAttribute(sizes.subarray(0, count), 1),
  );
  geometry.setAttribute(
    "aPhase",
    new THREE.BufferAttribute(phases.subarray(0, count), 1),
  );

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      ...(overlayUniforms || {
        uDemMap: { value: null },
        uHasDem: { value: 0.0 },
        uOverlayRelief: { value: 0.0 },
      }),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      ${OVERLAY_HORIZON_GLSL}
      attribute float aSize;
      attribute float aPhase;
      varying float vHorizon;
      varying float vPhase;
      void main() {
        vPhase = aPhase;
        vec4 worldPos = modelMatrix * vec4(liftByTerrainDem(position), 1.0);
        vHorizon = earthHorizonVisibility(worldPos.xyz);
        vec4 mvPos = viewMatrix * worldPos;
        gl_PointSize = aSize * (2.6 / max(1.0, -mvPos.z));
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vHorizon;
      varying float vPhase;
      void main() {
        if (vHorizon <= 0.01) discard;
        vec2 p = gl_PointCoord - 0.5;
        float r = length(p);
        if (r > 0.5) discard;
        float core = exp(-r * r * 26.0);
        float halo = exp(-r * r * 7.0) * 0.45;
        float pulse = 0.82 + 0.18 * sin(uTime * 1.9 + vPhase);
        vec3 col = mix(uColor, vec3(1.0), core * 0.72);
        float alpha = uOpacity * vHorizon * pulse * (core + halo);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const pts = new THREE.Points(geometry, material);
  pts.renderOrder = 7;
  return pts;
}

// Graceful 2D fallback if WebGL is unavailable
function createFallbackEngine(container, { onHover, onSelect, onFrame, onFirstRender }) {
  const canvas = document.createElement("canvas");
  canvas.className = "globe-canvas";
  container.append(canvas);
  const ctx = canvas.getContext("2d");
  let markers = [];
  let weatherSummary = null;
  let weatherCfg = { active: false, showCenters: true };
  let lonCenter = 32;
  let latCenter = 21;
  let zoom = 1;
  let raf = 0;
  let dataPopulated = false;
  let firstRenderFired = false;

  function resize() {
    const rect = container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function project(lat, lon, w, h) {
    const R = Math.min(w, h) * 0.37 * zoom;
    const cx = w / 2;
    const cy = h / 2;
    const la = lat * DEG2RAD;
    const lo = (lon - lonCenter) * DEG2RAD;
    const la0 = latCenter * DEG2RAD;
    const cosC = Math.sin(la0) * Math.sin(la) + Math.cos(la0) * Math.cos(la) * Math.cos(lo);
    const x = cx + R * Math.cos(la) * Math.sin(lo);
    const y = cy - R * (Math.cos(la0) * Math.sin(la) - Math.sin(la0) * Math.cos(la) * Math.cos(lo));
    return { x, y, visible: cosC > 0.04 };
  }

  function draw() {
    const rect = container.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    ctx.fillStyle = "#040508";
    ctx.fillRect(0, 0, w, h);
    const R = Math.min(w, h) * 0.37 * zoom;
    const cx = w / 2;
    const cy = h / 2;

    const halo = ctx.createRadialGradient(cx + R * 0.12, cy - R * 0.25, R * 0.88, cx, cy, R * 1.2);
    halo.addColorStop(0, "rgba(255, 224, 178, 0.36)");
    halo.addColorStop(0.5, "rgba(232, 82, 42, 0.16)");
    halo.addColorStop(1, "rgba(4, 5, 8, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.24, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#0b0e16";
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 168, 102, 0.55)";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    for (const m of markers) {
      const p = project(m.lat, m.lon, w, h);
      if (!p.visible) continue;
      const hex = "#" + colorForIntType(m.intType, m.severity).toString(16).padStart(6, "0");
      ctx.fillStyle = hex;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    const projectedWeatherCenters = [];
    if (weatherCfg.active && weatherSummary) {
      for (const tr of weatherSummary.cycloneTracks || []) {
        const pts = (tr.track || []).map(([la, lo]) => project(la, lo, w, h)).filter((p) => p.visible);
        if (pts.length >= 2) {
          ctx.strokeStyle = "rgba(255, 114, 92, 0.85)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
        }
      }
      if (weatherCfg.showCenters) {
        for (const c of weatherSummary.pressureCenters || []) {
          const p = project(c.lat, c.lon, w, h);
          if (!p.visible) continue;
          projectedWeatherCenters.push({ ...c, screenX: p.x, screenY: p.y });
        }
      }
    }

    onFrame?.({ labels: [], hoveredPos: null, weatherCenters: projectedWeatherCenters });
    if (dataPopulated && !firstRenderFired) {
      firstRenderFired = true;
      onFirstRender?.();
    }
    raf = requestAnimationFrame(draw);
  }

  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  raf = requestAnimationFrame(draw);

  canvas.addEventListener("click", (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best = null;
    let bestDist = 18;
    for (const m of markers) {
      const p = project(m.lat, m.lon, rect.width, rect.height);
      if (!p.visible) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    if (best) onSelect?.(best);
  });

  canvas.addEventListener("pointermove", (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best = null;
    let bestDist = 18;
    for (const m of markers) {
      const p = project(m.lat, m.lon, rect.width, rect.height);
      if (!p.visible) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = { ...m, screenX: p.x, screenY: p.y };
      }
    }
    onHover?.(best);
  });

  return {
    isFallback: true,
    setData({ markers: m = [] }) {
      markers = m;
      dataPopulated = true;
    },
    updateVesselsLive() {
      return { matchedCount: 0, movedCount: 0, totalCount: 0, rebuilt: false };
    },
    setVesselTrack() {},
    setPreviewArcs() {},
    flyTo(lat, lon) {
      latCenter = lat;
      lonCenter = lon;
    },
    zoomBy(delta) {
      zoom = Math.max(0.7, Math.min(2.2, zoom + delta));
    },
    resetView() {
      latCenter = 21;
      lonCenter = 32;
      zoom = 1;
    },
    setAutoOrbit() {},
    setExternalHover() {},
    setSurfaceMode() {},
    setBorderMode() {},
    setHighlightedNations() {},
    setTerrainTilt() {},
    setWeatherSummary(sum) {
      weatherSummary = sum || null;
    },
    setWeatherConfig(cfg = {}) {
      weatherCfg = { ...weatherCfg, ...cfg };
    },
    sampleWeatherAt() {
      return null;
    },
    destroy() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.remove();
    },
  };
}

export function createGlobeEngine(
  container,
  {
    topology,
    onHover,
    onSelect,
    onFrame,
    onSurfaceHover,
    onSurfaceClick,
    onFirstRender,
    onCanvasPointerDown,
    onEmptyClick,
  } = {},
) {
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
  } catch {
    return createFallbackEngine(container, { onHover, onSelect, onFrame, onFirstRender });
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x040508, 1);
  renderer.domElement.className = "globe-canvas";
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.04, 100);

  const camState = {
    lat: 22 * DEG2RAD,
    lon: 34 * DEG2RAD,
    distance: 3.28,
    velLat: 0,
    velLon: 0,
    targetLat: 22 * DEG2RAD,
    targetLon: 34 * DEG2RAD,
    targetDistance: 3.28,
    flying: false,
    autoOrbit: !reducedMotion,
  };

  const countriesGeo = topology
    ? topoFeature(topology, topology.objects.countries)
    : null;

  const stars = buildStarfield();
  scene.add(stars);

  const { colorMap, oceanMask, resolveOceanPosition } = buildEarthTextures(countriesGeo);
  const earthGeometry = new THREE.SphereGeometry(GLOBE_RADIUS, 128, 84);
  const earthMaterial = createEarthMaterial(colorMap, oceanMask);
  scene.add(new THREE.Mesh(earthGeometry, earthMaterial));

  const overlayTerrainUniforms = {
    uDemMap: { value: null },
    uHasDem: { value: 0.0 },
    uOverlayRelief: { value: 0.0 },
    uCloseZoom: { value: 0.0 },
  };
  const makeAnimatedLine = (pts, progress, opts = {}) =>
    createAnimatedLine(pts, progress, { ...opts, overlayUniforms: overlayTerrainUniforms });
  const makeBeaconMaterial = (opts = {}) =>
    createBeaconMaterial({ ...opts, overlayUniforms: overlayTerrainUniforms });
  const makeGeoPointCloud = (points, opts = {}) =>
    createGeoPointCloud(points, { ...opts, overlayUniforms: overlayTerrainUniforms });
  const makeBatchedSubseaMesh = (cables, opacity) =>
    createBatchedSubseaMesh(cables, opacity, overlayTerrainUniforms);

  const terrainSystem = createTerrainSystem({
    scene,
    earthMaterial,
    latLonToVec3,
    GLOBE_RADIUS,
    overlayUniforms: overlayTerrainUniforms,
  });

  const weatherSystem = createWeatherSystem({
    scene,
    latLonToVec3,
    GLOBE_RADIUS,
    reducedMotion,
    overlayUniforms: overlayTerrainUniforms,
  });

  const nationHighlighter = createNationHighlighter({
    countriesGeo,
    scene,
    latLonToVec3,
    GLOBE_RADIUS,
    createAnimatedLine: makeAnimatedLine,
    overlayUniforms: overlayTerrainUniforms,
  });

  let borderLines = null;
  if (topology) {
    borderLines = buildVectorBorders(topology, overlayTerrainUniforms);
    scene.add(borderLines);
  }

  // Analytical ray-sphere solar-eclipse corona bounding shell (r = 1.36)
  const coronaGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.36, 96, 64);
  const coronaMat = createAnalyticalCoronaMaterial();
  scene.add(new THREE.Mesh(coronaGeo, coronaMat));

  // Dynamic data layers (all flush/surface-hugging, zero protruding sticks!)
  const corridorsGroup = new THREE.Group();
  const subseaGroup = new THREE.Group();
  const pipelinesGroup = new THREE.Group();
  const refineriesGroup = new THREE.Group();
  const vesselsGroup = new THREE.Group();
  const vesselTrackGroup = new THREE.Group();
  const stormsGroup = new THREE.Group();
  const conflictsGroup = new THREE.Group();
  const stockArcsGroup = new THREE.Group();
  const previewArcsGroup = new THREE.Group();
  const markersGroup = new THREE.Group();
  scene.add(corridorsGroup);
  scene.add(subseaGroup);
  scene.add(pipelinesGroup);
  scene.add(refineriesGroup);
  scene.add(vesselsGroup);
  scene.add(vesselTrackGroup);
  scene.add(stormsGroup);
  scene.add(conflictsGroup);
  scene.add(stockArcsGroup);
  scene.add(previewArcsGroup);
  scene.add(markersGroup);

  const animatedLines = [];
  const previewAnimatedLines = [];
  const vesselTrackAnimatedLines = [];
  const beaconEntries = new Map();
  const interactivePoints = [];
  const interactivePipelines = [];
  const hoveredPosMap = new Map();
  let markerDataList = [];
  let hoveredId = null;
  let externalHoverId = null;
  let selectedId = null;

  const beaconPlaneGeo = new THREE.PlaneGeometry(1, 1);
  const hoverReticleMat = makeBeaconMaterial({
    color: 0x38e4ff,
    pulsing: true,
    isOrigin: false,
    style: 2,
  });
  hoverReticleMat.uniforms.uHighlight.value = 1.0;
  const hoverReticleMesh = new THREE.Mesh(beaconPlaneGeo, hoverReticleMat);
  hoverReticleMesh.renderOrder = 9;
  hoverReticleMesh.visible = false;
  scene.add(hoverReticleMesh);
  const hoveredColorMap = new Map();
  let liveFleetState = null;

  function advanceVesselSpherical(lat, lon, hdgDeg, sogKnots, dtSec) {
    if (!Number.isFinite(sogKnots) || sogKnots < 0.5 || !Number.isFinite(hdgDeg) || dtSec <= 0) {
      return { lat, lon };
    }
    const km = sogKnots * 1.852 * (dtSec / 3600);
    const ang = km / 6371.0088;
    const lat1 = lat * DEG2RAD;
    const lon1 = lon * DEG2RAD;
    const brng = hdgDeg * DEG2RAD;
    const sinLat1 = Math.sin(lat1);
    const cosLat1 = Math.cos(lat1);
    const sinAng = Math.sin(ang);
    const cosAng = Math.cos(ang);
    const lat2 = Math.asin(
      THREE.MathUtils.clamp(sinLat1 * cosAng + cosLat1 * sinAng * Math.cos(brng), -1, 1),
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(brng) * sinAng * cosLat1,
        cosAng - sinLat1 * Math.sin(lat2),
      );
    let nextLon = lon2 / DEG2RAD;
    if (nextLon > 180) nextLon -= 360;
    if (nextLon < -180) nextLon += 360;
    return {
      lat: THREE.MathUtils.clamp(lat2 / DEG2RAD, -84, 84),
      lon: nextLon,
    };
  }

  function vesselTangentDir(lat, lon, hdgDeg, R, outPos = null) {
    const pos = outPos || latLonToVec3(lat, lon, R);
    const north = latLonToVec3(Math.min(89.5, lat + 0.25), lon, R).sub(pos).normalize();
    const east = latLonToVec3(lat, lon + 0.25, R).sub(pos).normalize();
    const hdgRad = (hdgDeg * Math.PI) / 180;
    const dirVec = north
      .multiplyScalar(Math.cos(hdgRad))
      .addScaledVector(east, Math.sin(hdgRad))
      .normalize();
    return { pos, dirVec };
  }

  const MIN_CAM_DIST = GLOBE_MIN_CAM_DIST;
  const MAX_CAM_DIST = GLOBE_MAX_CAM_DIST;
  let terrainTiltEnabled = true;
  let lastSunDir = new THREE.Vector3(0.42, 0.80, -0.42).normalize();
  let lastCoolDir = new THREE.Vector3(-0.72, -0.42, 0.55).normalize();

  function applyCamera() {
    camState.lat = THREE.MathUtils.clamp(camState.lat, -1.35, 1.35);
    const targetNormal = latLonToVec3(camState.lat / DEG2RAD, camState.lon / DEG2RAD, 1.0).normalize();
    const alt = Math.max(0.018, camState.distance - GLOBE_RADIUS);

    // Dynamic near plane prevents surface clipping & depth Z-fighting all the way to ~115 km altitude
    const nextNear = Math.max(0.0014, Math.min(0.04, alt * 0.14));
    if (Math.abs(camera.near - nextNear) > 0.0003) {
      camera.near = nextNear;
      camera.updateProjectionMatrix();
    }

    // Target-centered oblique 3D camera (Google Earth style):
    // Keeps (camState.lat, camState.lon) DEAD CENTER while pulling the camera slightly south
    // at up to 34 deg oblique tilt so mountain ranges rise in dramatic 3D silhouette!
    const closeT =
      terrainTiltEnabled && terrainSystem.getMode() !== "obsidian"
        ? THREE.MathUtils.clamp((1.28 - camState.distance) / 0.24, 0, 1)
        : 0;

    const worldUp = new THREE.Vector3(0, 1, 0);
    const eastVec = new THREE.Vector3().crossVectors(worldUp, targetNormal).normalize();
    const northVec = new THREE.Vector3().crossVectors(targetNormal, eastVec).normalize();

    if (closeT > 0.005) {
      const tiltRad = Math.pow(closeT, 1.15) * (34 * DEG2RAD);
      const surfaceTarget = targetNormal.clone().multiplyScalar(GLOBE_RADIUS * 1.003);
      // Place camera at distance `alt` from surfaceTarget, tilted southward by `tiltRad`
      const camPos = surfaceTarget
        .clone()
        .addScaledVector(targetNormal, alt * Math.cos(tiltRad))
        .addScaledVector(northVec, -alt * Math.sin(tiltRad));
      camera.position.copy(camPos);
      camera.up.copy(targetNormal);
      camera.lookAt(surfaceTarget);
    } else {
      camera.position.copy(targetNormal.clone().multiplyScalar(camState.distance));
      camera.up.set(0, 1, 0);
      camera.lookAt(0, 0, 0);
    }

    // Position solar eclipse crown elegantly at upper-right limb relative to view
    const viewDir = targetNormal;
    const right = eastVec;
    const trueUp = northVec;

    const sunDir = trueUp
      .clone()
      .multiplyScalar(0.80)
      .addScaledVector(right, 0.46)
      .addScaledVector(viewDir, -0.38)
      .normalize();

    const coolDir = right
      .clone()
      .multiplyScalar(-0.76)
      .addScaledVector(trueUp, -0.46)
      .addScaledVector(viewDir, 0.45)
      .normalize();

    lastSunDir.copy(sunDir);
    lastCoolDir.copy(coolDir);
    earthMaterial.uniforms.uSunDir.value.copy(sunDir);
    earthMaterial.uniforms.uCoolFillDir.value.copy(coolDir);
    coronaMat.uniforms.uSunDir.value.copy(sunDir);
    coronaMat.uniforms.uCoolFillDir.value.copy(coolDir);
    if (borderLines?.material?.uniforms?.uSunDir) {
      borderLines.material.uniforms.uSunDir.value.copy(sunDir);
    }
  }

  function clearGroup(group) {
    while (group.children.length > 0) {
      const child = group.children.pop();
      if (child.geometry && child.geometry !== beaconPlaneGeo) {
        child.geometry.dispose();
      }
      if (child.material) {
        child.material.dispose();
      }
    }
  }

  function createVesselVectorLines(vessels = [], { opacity = 0.78 } = {}) {
    if (!vessels.length) return null;
    const count = vessels.length;
    const R = GLOBE_RADIUS + 0.0066;
    const positions = new Float32Array(count * 6);
    const colors = new Float32Array(count * 6);
    const progress = new Float32Array(count * 2);
    const speeds = new Float32Array(count * 2);
    const phases = new Float32Array(count * 2);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const v = vessels[i];
      const hdg = Number.isFinite(v.heading) ? v.heading : Number.isFinite(v.cog) ? v.cog : 0;
      const { pos, dirVec } = vesselTangentDir(v.lat, v.lon, hdg, R);
      const hex =
        v.vesselClass === "lng"
          ? 0xff62c8
          : v.vesselClass === "tanker"
            ? 0xff7d2e
            : v.vesselClass === "container"
              ? 0x38e4ff
              : 0xffd66b;
      tmpCol.setHex(hex);

      const rawSog = Number(v.sog) || 0;
      const moving = rawSog >= 1.2;
      const spd = moving ? Math.min(26, rawSog) : 0;
      const fwdLen = moving ? 0.0048 + spd * 0.00112 : 0;
      const bowTip = moving
        ? pos.clone().addScaledVector(dirVec, fwdLen).normalize().multiplyScalar(R)
        : pos;

      positions[i * 6] = pos.x;
      positions[i * 6 + 1] = pos.y;
      positions[i * 6 + 2] = pos.z;
      positions[i * 6 + 3] = bowTip.x;
      positions[i * 6 + 4] = bowTip.y;
      positions[i * 6 + 5] = bowTip.z;

      colors[i * 6] = tmpCol.r;
      colors[i * 6 + 1] = tmpCol.g;
      colors[i * 6 + 2] = tmpCol.b;
      colors[i * 6 + 3] = tmpCol.r;
      colors[i * 6 + 4] = tmpCol.g;
      colors[i * 6 + 5] = tmpCol.b;

      progress[i * 2] = 0.0;
      progress[i * 2 + 1] = 1.0;
      speeds[i * 2] = spd;
      speeds[i * 2 + 1] = spd;
      const ph = ((i * 0.6180339) % 1) * 6.28318;
      phases[i * 2] = ph;
      phases[i * 2 + 1] = ph;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute("aProgress", new THREE.BufferAttribute(progress, 1));
    geometry.setAttribute("aSpeed", new THREE.BufferAttribute(speeds, 1));
    geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: opacity },
        ...overlayTerrainUniforms,
      },
      vertexShader: `
        ${OVERLAY_DEM_LIFT_GLSL}
        attribute vec3 aColor;
        attribute float aProgress;
        attribute float aSpeed;
        attribute float aPhase;
        varying vec3 vColor;
        varying float vProgress;
        varying float vSpeed;
        varying float vPhase;
        varying vec3 vWorldPos;
        void main() {
          vColor = aColor;
          vProgress = aProgress;
          vSpeed = aSpeed;
          vPhase = aPhase;
          vec4 worldPos = modelMatrix * vec4(liftByTerrainDem(position), 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vProgress;
        varying float vSpeed;
        varying float vPhase;
        varying vec3 vWorldPos;
        ${OVERLAY_HORIZON_GLSL}
        void main() {
          float vis = earthHorizonVisibility(vWorldPos);
          if (vis <= 0.01 || vSpeed < 1.1) discard;
          // Speed-proportional luminous forward velocity packet along true ship heading
          float rate = 0.26 + clamp(vSpeed, 1.0, 26.0) * 0.034;
          float wave = fract(vProgress * 1.05 - uTime * rate + vPhase);
          float pulse = smoothstep(0.74, 1.0, wave);
          float taper = (1.0 - vProgress * 0.84) * smoothstep(0.0, 0.06, vProgress);
          vec3 col = mix(vColor, vec3(1.0), pulse * 0.72);
          float alpha = uOpacity * vis * (taper * 0.56 + pulse * (1.0 - vProgress * 0.45) * 0.78);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const segs = new THREE.LineSegments(geometry, material);
    segs.renderOrder = 6;
    return segs;
  }

  function createRefineryPointCloud(refineries = [], { opacity = 0.94, dpr = 1 } = {}) {
    if (!refineries.length) return null;
    const count = refineries.length;
    const R = GLOBE_RADIUS + 0.0062;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const r = refineries[i];
      const pos = latLonToVec3(r.lat, r.lon, R);
      positions[i * 3] = pos.x;
      positions[i * 3 + 1] = pos.y;
      positions[i * 3 + 2] = pos.z;

      const hex =
        r.category === "ree"
          ? 0xe066ff
          : r.category === "metals"
            ? 0x4de8b4
            : r.category === "petrochem"
              ? 0x38e4ff
              : r.category === "gas"
                ? 0xffd66b
                : 0xff7d2e;
      tmpCol.setHex(hex);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;

      sizes[i] = r.flagship ? (r.category === "ree" ? 9.8 : 8.8) : 5.6;
      phases[i] = (i * 1.13) % (Math.PI * 2);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: opacity },
        uPixelRatio: { value: dpr },
        ...overlayTerrainUniforms,
      },
      vertexShader: `
        ${OVERLAY_DEM_LIFT_GLSL}
        ${OVERLAY_HORIZON_GLSL}
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vFacing;
        varying float vPulse;

        void main() {
          vec3 lifted = liftByTerrainDem(position);
          vec3 worldPos = (modelMatrix * vec4(lifted, 1.0)).xyz;
          vFacing = earthHorizonVisibility(worldPos);
          vColor = aColor;
          vPulse = 0.82 + 0.18 * sin(uTime * 2.2 + aPhase);
          vec4 mv = modelViewMatrix * vec4(lifted, 1.0);
          gl_PointSize = aSize * uPixelRatio * clamp(3.0 / max(1.1, -mv.z), 0.72, 2.2);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vFacing;
        varying float vPulse;

        void main() {
          if (vFacing < 0.02) discard;
          vec2 p = gl_PointCoord - vec2(0.5);
          // Crisp faceted industrial diamond/hexagon SDF
          float hex = max(abs(p.x) * 0.866 + abs(p.y) * 0.5, abs(p.y));
          float core = smoothstep(0.28, 0.16, hex);
          float ring = smoothstep(0.39, 0.33, hex) * smoothstep(0.24, 0.30, hex);
          float halo = exp(-dot(p, p) * 20.0) * 0.28;
          float alpha = clamp((core * 0.95 + ring * 0.65 + halo) * vPulse * uOpacity * vFacing, 0.0, 0.96);
          if (alpha < 0.04) discard;
          vec3 col = mix(vColor, vec3(1.0), core * 0.42);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const refPts = new THREE.Points(geometry, material);
    refPts.renderOrder = 7;
    return refPts;
  }

  function createFabMineralPointCloud(items = [], { opacity = 0.94, dpr = 1 } = {}) {
    if (!items.length) return null;
    const count = items.length;
    const R = GLOBE_RADIUS + 0.0064;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const shapes = new Float32Array(count); // 1 = square chip (fab), 0 = crystal diamond (mine)
    const tmpCol = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const f = items[i];
      const pos = latLonToVec3(f.lat, f.lon, R);
      positions[i * 3] = pos.x;
      positions[i * 3 + 1] = pos.y;
      positions[i * 3 + 2] = pos.z;

      const isFab = f.category === "fab";
      const hex = isFab
        ? 0xb478ff
        : f.category === "battery"
          ? 0x4de8b4
          : f.category === "ree_uranium"
            ? 0xff62c8
            : f.category === "copper"
              ? 0xff8f3a
              : 0xffd66b;
      tmpCol.setHex(hex);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;

      sizes[i] = isFab ? 9.6 : f.flagship ? 8.6 : 5.4;
      phases[i] = (i * 1.37) % (Math.PI * 2);
      shapes[i] = isFab ? 1.0 : 0.0;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute("aShape", new THREE.BufferAttribute(shapes, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: opacity },
        uPixelRatio: { value: dpr },
        ...overlayTerrainUniforms,
      },
      vertexShader: `
        ${OVERLAY_DEM_LIFT_GLSL}
        ${OVERLAY_HORIZON_GLSL}
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        attribute float aShape;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vFacing;
        varying float vPulse;
        varying float vShape;

        void main() {
          vec3 lifted = liftByTerrainDem(position);
          vec3 worldPos = (modelMatrix * vec4(lifted, 1.0)).xyz;
          vFacing = earthHorizonVisibility(worldPos);
          vColor = aColor;
          vShape = aShape;
          vPulse = 0.84 + 0.16 * sin(uTime * 2.4 + aPhase);
          vec4 mv = modelViewMatrix * vec4(lifted, 1.0);
          gl_PointSize = aSize * uPixelRatio * clamp(3.0 / max(1.1, -mv.z), 0.72, 2.2);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vFacing;
        varying float vPulse;
        varying float vShape;

        void main() {
          if (vFacing < 0.02) discard;
          vec2 p = gl_PointCoord - vec2(0.5);
          // Silicon Die Square SDF for Fabs vs Faceted Crystal Diamond SDF for Critical Mines
          float sq = max(abs(p.x), abs(p.y));
          float dia = abs(p.x) + abs(p.y);
          float d = mix(dia * 0.78, sq, vShape);
          float core = smoothstep(0.25, 0.14, d);
          float ring = smoothstep(0.38, 0.31, d) * smoothstep(0.23, 0.29, d);
          float halo = exp(-dot(p, p) * 20.0) * 0.26;
          float alpha = clamp((core * 0.96 + ring * 0.68 + halo) * vPulse * uOpacity * vFacing, 0.0, 0.96);
          if (alpha < 0.04) discard;
          vec3 col = mix(vColor, vec3(1.0), core * 0.44);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const fabPts = new THREE.Points(geometry, material);
    fabPts.renderOrder = 7;
    return fabPts;
  }

  function createVesselFleetCloud(vessels = [], { opacity = 0.94, dpr = 1 } = {}) {
    if (!vessels.length) return null;
    const count = vessels.length;
    const R = GLOBE_RADIUS + 0.0068;
    const positions = new Float32Array(count * 3);
    const dirs = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const v = vessels[i];
      const pos = latLonToVec3(v.lat, v.lon, R);
      positions[i * 3] = pos.x;
      positions[i * 3 + 1] = pos.y;
      positions[i * 3 + 2] = pos.z;

      const north = latLonToVec3(Math.min(89.5, v.lat + 0.25), v.lon, R).sub(pos).normalize();
      const east = latLonToVec3(v.lat, v.lon + 0.25, R).sub(pos).normalize();
      const hdgRad = ((Number.isFinite(v.heading) ? v.heading : v.cog || 0) * Math.PI) / 180;
      const dirVec = north
        .multiplyScalar(Math.cos(hdgRad))
        .addScaledVector(east, Math.sin(hdgRad))
        .normalize();
      dirs[i * 3] = dirVec.x;
      dirs[i * 3 + 1] = dirVec.y;
      dirs[i * 3 + 2] = dirVec.z;

      const hex =
        v.vesselClass === "lng"
          ? 0xff62c8
          : v.vesselClass === "tanker"
            ? 0xff7d2e
            : v.vesselClass === "container"
              ? 0x38e4ff
              : 0xffd66b;
      tmpCol.setHex(hex);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;

      const isPriority = v.vesselClass === "lng" || v.vesselClass === "tanker";
      sizes[i] = (isPriority ? 8.2 : 6.8) + (v.draught >= 11 ? 1.6 : 0) + (v.sog >= 8 ? 0.9 : 0);
      speeds[i] = Number(v.sog) || 0;
      phases[i] = (i * 1.618) % (Math.PI * 2);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("aDir", new THREE.BufferAttribute(dirs, 3));
    geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute("aSpeed", new THREE.BufferAttribute(speeds, 1));
    geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: opacity },
        uPixelRatio: { value: dpr },
        uRadius: { value: R },
        ...overlayTerrainUniforms,
      },
      vertexShader: `
        ${OVERLAY_DEM_LIFT_GLSL}
        ${OVERLAY_HORIZON_GLSL}
        attribute vec3 aDir;
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aSpeed;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uRadius;
        varying vec3 vColor;
        varying float vFacing;
        varying float vAngle;
        varying float vMoving;
        varying float vPulse;

        void main() {
          vec3 livePos = liftByTerrainDem(position);
          vec3 worldPos = (modelMatrix * vec4(livePos, 1.0)).xyz;
          vFacing = earthHorizonVisibility(worldPos);
          vColor = aColor;
          vMoving = step(0.5, aSpeed);
          vPulse = 0.84 + 0.16 * sin(uTime * 2.8 + aPhase);

          vec4 clip0 = projectionMatrix * modelViewMatrix * vec4(livePos, 1.0);
          vec4 clip1 = projectionMatrix * modelViewMatrix * vec4(livePos + aDir * 0.015, 1.0);
          vec2 ndc0 = clip0.xy / max(0.0001, clip0.w);
          vec2 ndc1 = clip1.xy / max(0.0001, clip1.w);
          vec2 dScreen = ndc1 - ndc0;
          vAngle = atan(dScreen.y, dScreen.x);

          vec4 mv = modelViewMatrix * vec4(livePos, 1.0);
          gl_PointSize = aSize * uPixelRatio * clamp(3.1 / max(1.05, -mv.z), 0.78, 2.35);
          gl_Position = clip0;
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vFacing;
        varying float vAngle;
        varying float vMoving;
        varying float vPulse;

        void main() {
          if (vFacing < 0.02) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          // Flip Y so +Y is screen-up matching NDC atan()
          vec2 p = vec2(uv.x, -uv.y);
          float c = cos(-vAngle);
          float s = sin(-vAngle);
          vec2 r = vec2(p.x * c - p.y * s, p.x * s + p.y * c);

          float shape = 0.0;
          float wake = 0.0;
          if (vMoving > 0.5) {
            // Crisp nautical chevron / ship hull pointing along +X
            float tip = smoothstep(0.42, 0.34, r.x) * smoothstep(-0.28, -0.18, r.x);
            float halfW = mix(0.24, 0.02, clamp((r.x + 0.26) / 0.66, 0.0, 1.0));
            float wing = smoothstep(halfW + 0.05, halfW - 0.03, abs(r.y));
            float notch = smoothstep(-0.25, -0.08, r.x - abs(r.y) * 0.55);
            shape = tip * wing * notch;
            // Subtle luminous stern wake trailing behind -X
            float wLen = smoothstep(-0.48, -0.16, r.x) * smoothstep(-0.08, -0.22, r.x);
            float wWid = exp(-r.y * r.y * 90.0);
            wake = wLen * wWid * 0.55;
          } else {
            // Anchored / moored vessel diamond beacon
            float d = abs(r.x) + abs(r.y);
            shape = smoothstep(0.26, 0.14, d);
          }

          float halo = exp(-dot(p, p) * 26.0) * 0.22;
          float alpha = clamp((shape * 0.95 + wake * 0.72 + halo) * vPulse * uOpacity * vFacing, 0.0, 0.96);
          if (alpha < 0.04) discard;
          vec3 col = mix(vColor, vec3(1.0), shape * 0.28);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const vesselPts = new THREE.Points(geometry, material);
    vesselPts.renderOrder = 7;
    return vesselPts;
  }

  function setVesselTrack(trackCoords = [], accentHex = 0x38e4ff) {
    clearGroup(vesselTrackGroup);
    vesselTrackAnimatedLines.length = 0;
    if (!Array.isArray(trackCoords) || trackCoords.length < 2) return;
    const ptsData = interpolateWaypoints(trackCoords);
    if (ptsData.pts.length < 2) return;
    const line = makeAnimatedLine(ptsData.pts, ptsData.progress, {
      color: accentHex,
      pulseColor: 0xffffff,
      opacity: 0.96,
      speed: 0.44,
    });
    vesselTrackGroup.add(line);
    vesselTrackAnimatedLines.push(line.material);
  }

  function setPreviewArcs(arcs = []) {
    clearGroup(previewArcsGroup);
    previewAnimatedLines.length = 0;
    for (const arc of arcs) {
      const { pts, progress } = buildArcPoints(
        arc.fromLat,
        arc.fromLon,
        arc.toLat,
        arc.toLon,
        0.048,
        72,
      );
      let color = 0x4de8b4;
      if (arc.direction === "headwind" || arc.stressed) color = 0xff6b52;
      else if (arc.direction === "mixed") color = 0xf5b864;
      const line = makeAnimatedLine(pts, progress, {
        color,
        pulseColor: 0xffffff,
        opacity: 0.78,
        speed: 0.36,
      });
      previewArcsGroup.add(line);
      previewAnimatedLines.push(line.material);
    }
  }

  function setData({
    markers = [],
    corridors = [],
    subseaCables = [],
    subseaLandingPoints = [],
    dcFacilities = [],
    ixpPoints = [],
    energyFacilities = [],
    refineries = [],
    fabMinerals = [],
    vessels = [],
    pipelines = [],
    stormTracks = [],
    conflictTheaters = [],
    conflictEvents = [],
    conflictArcs = [],
    stockArcs = [],
    selectedMarkerId = null,
    dimCorridors = false,
  }) {
    selectedId = selectedMarkerId;
    markerDataList = markers;

    clearGroup(corridorsGroup);
    clearGroup(subseaGroup);
    clearGroup(pipelinesGroup);
    clearGroup(refineriesGroup);
    clearGroup(vesselsGroup);
    clearGroup(stormsGroup);
    clearGroup(conflictsGroup);
    clearGroup(stockArcsGroup);
    clearGroup(markersGroup);
    animatedLines.length = 0;
    beaconEntries.clear();
    interactivePoints.length = 0;
    interactivePipelines.length = 0;
    hoveredPosMap.clear();
    hoveredColorMap.clear();
    liveFleetState = null;
    dataPopulated = true;

    // 1. Tightly ocean-hugging trade & energy corridors
    for (const c of corridors) {
      const ptsData = interpolateWaypoints(c.waypoints);
      if (ptsData.pts.length < 2) continue;
      const touchesSelection =
        selectedId &&
        (c.from === selectedId ||
          c.to === selectedId ||
          c.chokepoints?.includes(selectedId));
      const line = makeAnimatedLine(ptsData.pts, ptsData.progress, {
        color: touchesSelection ? 0xffb366 : 0xcf8444,
        pulseColor: touchesSelection ? 0xffffff : 0xffe4bc,
        opacity: dimCorridors ? 0.1 : touchesSelection ? 0.88 : 0.34,
        speed: touchesSelection ? 0.32 : 0.14,
      });
      corridorsGroup.add(line);
      animatedLines.push(line.material);
    }

    // 1b. Batched GPU Photon-Packet Subsea Fiber Mesh (ALL 736 real TeleGeography cables in 1 draw call!)
    if (conflictTheaters.length || conflictEvents.length || conflictArcs.length) {
      buildConflicts3D({
        conflictsGroup,
        theaters: conflictTheaters,
        events: conflictEvents,
        arcs: conflictArcs,
        latLonToVec3,
        GLOBE_RADIUS,
        dpr,
        animatedLines,
        createAnimatedLine: makeAnimatedLine,
        createGeoPointCloud: makeGeoPointCloud,
        interactivePoints,
        hoveredPosMap,
        hoveredColorMap,
        overlayUniforms: overlayTerrainUniforms,
      });
    }

    if (subseaCables.length) {
      const subseaMesh = makeBatchedSubseaMesh(
        subseaCables,
        dimCorridors ? 0.48 : 0.84,
      );
      if (subseaMesh) {
        subseaGroup.add(subseaMesh);
        animatedLines.push(subseaMesh.material);
      }
    }
    // 1b-ii. Live 1,930-Point Global TeleGeography Landing Station Constellation (100% hoverable & clickable!)
    if (subseaLandingPoints.length) {
      const lpCloud = makeGeoPointCloud(subseaLandingPoints, {
        colorHex: 0x56f0ff,
        baseSize: 3.8,
        opacity: dimCorridors ? 0.34 : 0.72,
        dpr,
      });
      if (lpCloud) {
        subseaGroup.add(lpCloud);
        animatedLines.push(lpCloud.material);
      }
      for (const lp of subseaLandingPoints) {
        if (!lp || !Number.isFinite(lp.lat) || !Number.isFinite(lp.lon)) continue;
        const pos = latLonToVec3(lp.lat, lp.lon, GLOBE_RADIUS + 0.005);
        interactivePoints.push({
          id: `tg-lp:${lp.id}`,
          type: "tg-landing",
          intType: "SUBSEA",
          severity: "normal",
          name: lp.name || lp.id,
          shortName: (lp.name || lp.id).split(",")[0],
          subtitle: "TeleGeography Submarine Cable Landing Station",
          lat: lp.lat,
          lon: lp.lon,
          data: lp,
          pos,
          norm: pos.clone().normalize(),
          priority: 2,
        });
      }
    }
    // 1b-iii. Live 1,130-Facility PeeringDB Global Colocation Data Center Constellation (100% hoverable & clickable!)
    if (dcFacilities.length) {
      const dcCloud = makeGeoPointCloud(dcFacilities, {
        colorHex: 0x72b6ff,
        baseSize: 4.8,
        opacity: dimCorridors ? 0.38 : 0.82,
        dpr,
      });
      if (dcCloud) {
        subseaGroup.add(dcCloud);
        animatedLines.push(dcCloud.material);
      }
      for (const dc of dcFacilities) {
        if (!dc || !Number.isFinite(dc.lat) || !Number.isFinite(dc.lon)) continue;
        const pos = latLonToVec3(dc.lat, dc.lon, GLOBE_RADIUS + 0.005);
        interactivePoints.push({
          id: dc.id,
          type: "peering-dc",
          intType: "CLOUD",
          severity: "normal",
          name: dc.name,
          shortName: dc.city || dc.name,
          subtitle: `${dc.org || "Colocation DC"} · ${dc.city}, ${dc.country}`,
          lat: dc.lat,
          lon: dc.lon,
          data: dc,
          pos,
          norm: pos.clone().normalize(),
          priority: 2,
        });
      }
    }
    // 1b-iv. Live 634 Measured PCH Global Internet Exchange Constellation (100% hoverable & clickable!)
    if (ixpPoints.length) {
      const ixpCloud = makeGeoPointCloud(ixpPoints, {
        colorHex: 0x2cf2d6,
        baseSize: 5.4,
        opacity: dimCorridors ? 0.42 : 0.86,
        radius: GLOBE_RADIUS + 0.0055,
        dpr,
      });
      if (ixpCloud) {
        subseaGroup.add(ixpCloud);
        animatedLines.push(ixpCloud.material);
      }
      for (const ix of ixpPoints) {
        if (!ix || !Number.isFinite(ix.lat) || !Number.isFinite(ix.lon)) continue;
        const pos = latLonToVec3(ix.lat, ix.lon, GLOBE_RADIUS + 0.0055);
        const flowTxt =
          ix.peakTbps >= 1
            ? `${ix.peakTbps.toFixed(2)} Tbps`
            : `${Math.round(ix.peakTbps * 1000)} Gbps`;
        interactivePoints.push({
          id: ix.id,
          type: "ixp",
          intType: "IXP",
          severity: "normal",
          name: ix.name,
          shortName: ix.shortName || ix.name,
          subtitle: `${ix.city}, ${ix.country} · ${flowTxt} peak · ${ix.peers} ASNs`,
          lat: ix.lat,
          lon: ix.lon,
          data: ix,
          pos,
          norm: pos.clone().normalize(),
          priority: 1,
        });
      }
    }
    // 1b-v. Live 117 Individual GIE European LNG Terminals & Underground Gas Storage Facilities (100% hoverable & clickable!)
    if (energyFacilities.length) {
      const enCloud = makeGeoPointCloud(energyFacilities, {
        colorHex: 0xffd066,
        baseSize: 5.2,
        opacity: dimCorridors ? 0.42 : 0.84,
        radius: GLOBE_RADIUS + 0.0055,
        dpr,
      });
      if (enCloud) {
        pipelinesGroup.add(enCloud);
        animatedLines.push(enCloud.material);
      }
      for (const ef of energyFacilities) {
        if (!ef || !Number.isFinite(ef.lat) || !Number.isFinite(ef.lon)) continue;
        const pos = latLonToVec3(ef.lat, ef.lon, GLOBE_RADIUS + 0.0055);
        interactivePoints.push({
          id: ef.id,
          type: ef.facilityKind === "lng" ? "gie-lng" : "gie-storage",
          intType: "ENERGY",
          severity: "normal",
          name: ef.name,
          shortName: ef.name,
          subtitle:
            ef.facilityKind === "lng"
              ? `${ef.operator || "EU LNG Terminal"} (${ef.countryCode})`
              : `${ef.operator || "EU Gas Storage"} (${ef.countryCode})`,
          lat: ef.lat,
          lon: ef.lon,
          data: ef,
          pos,
          norm: pos.clone().normalize(),
          priority: 1,
        });
      }
    }

    // 1b-vi. Real-Time Global Live AIS Commercial Vessels — ocean-mask verified + live kinematics & animated velocity vectors!
    if (vessels.length) {
      const oceanVessels = [];
      for (const v of vessels) {
        if (!v || !Number.isFinite(v.lat) || !Number.isFinite(v.lon)) continue;
        const resolved = resolveOceanPosition(v.lat, v.lon);
        if (!resolved) continue; // Filter out deep inland river/canal barges or corrupt AIS fixes
        oceanVessels.push(
          resolved.snapped
            ? { ...v, lat: resolved.lat, lon: resolved.lon }
            : v,
        );
      }
      const fleetCloud = createVesselFleetCloud(oceanVessels, {
        opacity: dimCorridors ? 0.55 : 0.95,
        dpr,
      });
      if (fleetCloud) {
        vesselsGroup.add(fleetCloud);
        animatedLines.push(fleetCloud.material);
      }
      const vecLines = createVesselVectorLines(oceanVessels, {
        opacity: dimCorridors ? 0.42 : 0.84,
      });
      if (vecLines) {
        vesselsGroup.add(vecLines);
        animatedLines.push(vecLines.material);
      }
      const nowMs = Date.now();
      const fleetEntries = [];
      const fleetById = new Map();
      for (let i = 0; i < oceanVessels.length; i++) {
        const v = oceanVessels[i];
        const pos = latLonToVec3(v.lat, v.lon, GLOBE_RADIUS + 0.0068);
        const classLabel =
          v.vesselClass === "lng"
            ? "LNG / Gas Carrier"
            : v.vesselClass === "tanker"
              ? "Crude / Fuel Tanker"
              : v.vesselClass === "container"
                ? "Container Ship"
                : "Cargo / Bulk Carrier";
        const pt = {
          id: v.id,
          type: "vessel",
          intType:
            v.vesselClass === "lng"
              ? "LNG"
              : v.vesselClass === "tanker"
                ? "TANKER"
                : "VESSEL",
          severity: v.draught >= 12 ? "elevated" : "normal",
          name: v.name,
          shortName: v.name,
          subtitle: `${classLabel}${v.flag ? ` (${v.flag})` : ""}${v.sog ? ` · ${v.sog} kt` : ""}${v.destination ? ` -> ${v.destination}` : ""}`,
          lat: v.lat,
          lon: v.lon,
          data: v,
          pos,
          norm: pos.clone().normalize(),
          priority: v.vesselClass === "lng" || v.vesselClass === "tanker" ? 0 : 1,
        };
        interactivePoints.push(pt);
        const entry = {
          idx: i,
          id: v.id,
          data: v,
          baseLat: v.lat,
          baseLon: v.lon,
          curLat: v.lat,
          curLon: v.lon,
          startLat: v.lat,
          startLon: v.lon,
          targetLat: v.lat,
          targetLon: v.lon,
          glideStartMs: 0,
          glideDurationMs: 0,
          fixTimeMs: nowMs,
          sog: Number(v.sog) || 0,
          heading: Number.isFinite(v.heading) ? v.heading : Number.isFinite(v.cog) ? v.cog : null,
          interactivePt: pt,
          lastOceanCheckMs: nowMs,
        };
        fleetEntries.push(entry);
        fleetById.set(v.id, entry);
        if (v.id === selectedId) {
          hoveredPosMap.set(v.id, pos);
          hoveredColorMap.set(
            v.id,
            v.vesselClass === "lng"
              ? 0xff62c8
              : v.vesselClass === "tanker"
                ? 0xff7d2e
                : 0x38e4ff,
          );
        }
      }
      if (fleetCloud && vecLines && fleetEntries.length) {
        liveFleetState = {
          entries: fleetEntries,
          byId: fleetById,
          fleetCloud,
          vecLines,
          lastKinematicsMs: nowMs,
          glidingUntilMs: 0,
        };
      }
    }

    // 1b-vii. Exhaustive Global Refineries & Processing Complexes (Oil, Gas/LNG, Rare Earths, Critical Metals — 100% hoverable & clickable!)
    if (refineries.length) {
      const refCloud = createRefineryPointCloud(refineries, {
        opacity: dimCorridors ? 0.48 : 0.94,
        dpr,
      });
      if (refCloud) {
        refineriesGroup.add(refCloud);
        animatedLines.push(refCloud.material);
      }
      for (const r of refineries) {
        if (!r || !Number.isFinite(r.lat) || !Number.isFinite(r.lon)) continue;
        const pos = latLonToVec3(r.lat, r.lon, GLOBE_RADIUS + 0.0062);
        const intType =
          r.category === "ree"
            ? "REF_REE"
            : r.category === "metals"
              ? "REF_METALS"
              : r.category === "petrochem"
                ? "REF_PETRO"
                : r.category === "gas"
                  ? "REF_GAS"
                  : "REF_OIL";
        interactivePoints.push({
          id: r.id,
          type: "refinery",
          intType,
          severity: r.flagship && r.category === "ree" ? "elevated" : "normal",
          name: r.name,
          shortName: r.shortName || r.name,
          subtitle: `${r.operator || "Industrial Refinery"} · ${r.country || r.region || "Global"}${r.capacity ? ` · ${r.capacity}` : ""}`,
          lat: r.lat,
          lon: r.lon,
          data: r,
          pos,
          norm: pos.clone().normalize(),
          priority: r.flagship ? 0 : 2,
        });
        if (r.id === selectedId) {
          hoveredPosMap.set(r.id, pos);
          hoveredColorMap.set(r.id, colorForIntType(intType));
        }
      }
    }

    // 1b-viii. Exhaustive Global Semiconductor Fabs & Critical Mineral Mines (1,500+ sites — 100% hoverable & clickable!)
    if (fabMinerals.length) {
      const fabCloud = createFabMineralPointCloud(fabMinerals, {
        opacity: dimCorridors ? 0.48 : 0.94,
        dpr,
      });
      if (fabCloud) {
        refineriesGroup.add(fabCloud);
        animatedLines.push(fabCloud.material);
      }
      for (const f of fabMinerals) {
        if (!f || !Number.isFinite(f.lat) || !Number.isFinite(f.lon)) continue;
        const pos = latLonToVec3(f.lat, f.lon, GLOBE_RADIUS + 0.0064);
        const intType =
          f.category === "fab"
            ? "FABS"
            : f.category === "battery"
              ? "MIN_BATTERY"
              : f.category === "ree_uranium"
                ? "MIN_REE_U"
                : f.category === "copper"
                  ? "MIN_COPPER"
                  : "MIN_ORE";
        interactivePoints.push({
          id: f.id,
          type: "infra-fab",
          intType,
          severity: f.category === "fab" && f.flagship ? "elevated" : "normal",
          name: f.name,
          shortName: f.shortName || f.name,
          subtitle: `${f.operator || f.subType || "Semiconductor / Mineral Hub"} · ${f.country || f.region || "Global"}${f.capacity ? ` · ${f.capacity}` : ""}`,
          lat: f.lat,
          lon: f.lon,
          data: f,
          pos,
          norm: pos.clone().normalize(),
          priority: f.flagship ? 0 : 2,
        });
        if (f.id === selectedId) {
          hoveredPosMap.set(f.id, pos);
          hoveredColorMap.set(f.id, colorForIntType(intType));
        }
      }
    }

    // 1c. Triple-Channel Strategic Energy Corridors (Oil = Copper, Gas = Solar Gold, HVDC Power = Emerald Mint)
    for (const pipe of pipelines) {
      const ptsData = interpolateWaypoints(pipe.waypoints);
      if (ptsData.pts.length < 2) continue;
      const isOil = pipe.commodity === "oil";
      const isPower = pipe.commodity === "power";
      const line = makeAnimatedLine(ptsData.pts, ptsData.progress, {
        color: isPower ? 0x3dffb2 : isOil ? 0xff7d2e : 0xffd66b,
        pulseColor: isPower ? 0xe6fff6 : isOil ? 0xffdfb8 : 0xffffff,
        opacity: dimCorridors ? 0.44 : isPower ? 0.92 : isOil ? 0.82 : 0.86,
        speed: isPower ? 0.48 : isOil ? 0.24 : 0.36,
      });
      pipelinesGroup.add(line);
      animatedLines.push(line.material);

      // Register downsampled 3D vertices for 60fps polyline hover & click picking
      const pickStep = Math.max(1, Math.floor(ptsData.pts.length / 18));
      const samplePts = [];
      for (let i = 0; i < ptsData.pts.length; i += pickStep) {
        samplePts.push(ptsData.pts[i]);
      }
      if (samplePts.at(-1) !== ptsData.pts.at(-1)) {
        samplePts.push(ptsData.pts.at(-1));
      }
      interactivePipelines.push({
        pipe,
        pts: samplePts,
        norms: samplePts.map((v) => v.clone().normalize()),
      });
    }

    // 1d. Live Global Active Tropical Cyclone Tracks (NOAA NHC + UN/EC GDACS + JMA) + Eyewall Rings
    for (const storm of stormTracks) {
      if (!Array.isArray(storm.track) || storm.track.length < 2) continue;
      const ptsData = interpolateWaypoints(storm.track);
      if (ptsData.pts.length < 2) continue;
      const stormHex = storm.severity === "critical" ? 0xff493b : 0xff9f43;
      const line = makeAnimatedLine(ptsData.pts, ptsData.progress, {
        color: stormHex,
        pulseColor: 0xffffff,
        opacity: 0.94,
        speed: 0.52,
      });
      stormsGroup.add(line);
      animatedLines.push(line.material);

      // Luminous concentric cyclone wind-field ring around active storm eye
      if (Number.isFinite(storm.lat) && Number.isFinite(storm.lon)) {
        const ringPts = [];
        const ringProg = [];
        const segs = 40;
        const degR = storm.severity === "critical" ? 2.6 : 1.9;
        const cosLat = Math.max(0.25, Math.cos(storm.lat * DEG2RAD));
        for (let s = 0; s <= segs; s++) {
          const ang = (s / segs) * Math.PI * 2;
          const rLat = THREE.MathUtils.clamp(storm.lat + Math.sin(ang) * degR, -84, 84);
          const rLon = storm.lon + (Math.cos(ang) * degR) / cosLat;
          ringPts.push(latLonToVec3(rLat, rLon, GLOBE_RADIUS + 0.0052));
          ringProg.push(s / segs);
        }
        const eyeRing = makeAnimatedLine(ringPts, ringProg, {
          color: stormHex,
          pulseColor: 0x9ef0ff,
          opacity: 0.78,
          speed: 0.9,
        });
        stormsGroup.add(eyeRing);
        animatedLines.push(eyeRing.material);
      }
    }

    // 2. Smoothly curved upper-atmosphere Stock Exposure / Compare Arcs
    for (const arc of stockArcs) {
      const { pts, progress } = buildArcPoints(
        arc.fromLat,
        arc.fromLon,
        arc.toLat,
        arc.toLon,
        0.052,
        96,
      );
      let color = arc.colorHex || colorForIntType(arc.intType, arc.stressed ? "critical" : "normal");
      if (!arc.colorHex) {
        if (arc.direction === "tailwind") color = 0x4de8b4;
        else if (arc.stressed) color = 0xff493b;
      }
      const line = makeAnimatedLine(pts, progress, {
        color,
        pulseColor: 0xffffff,
        opacity: 0.9,
        speed: 0.3,
      });
      stockArcsGroup.add(line);
      animatedLines.push(line.material);
    }

    // 3. Flush Precision GLSL Optical Beacons (weighted for Portfolio holdings!)
    for (const m of markers) {
      const hexColor = m.colorHex || colorForIntType(m.intType, m.severity);
      const isOrigin = m.intType === "ORIGIN";
      const isPortfolio = m.intType === "PORTFOLIO";
      const isSelected = m.id === selectedId;
      const isHighSev =
        m.severity === "critical" || m.highlighted || isOrigin || isPortfolio;

      const weightBoost = isPortfolio
        ? THREE.MathUtils.clamp((m.weightPct || 10) / 100, 0, 0.5) * 0.045
        : m.powerGw
          ? THREE.MathUtils.clamp(Math.sqrt(m.powerGw) * 0.022, 0.008, 0.052)
          : 0;

      const style =
        m.intType === "AI"
          ? 1
          : m.intType === "SUBSEA" || m.intType === "IXP"
            ? 2
            : m.intType === "ENERGY" || m.intType === "CHOKEPOINT"
              ? 3
              : 0;

      const baseSize = isOrigin
        ? 0.072
        : isPortfolio
          ? 0.056 + weightBoost * 0.78
          : m.intType === "AI"
            ? 0.052 + weightBoost * 0.72
            : m.intType === "CLOUD"
              ? 0.042 + weightBoost * 0.5
              : isSelected
                ? 0.060
                : m.severity === "critical"
                  ? 0.052
                  : m.liveEvent
                    ? 0.040
                    : 0.044;

      const pos = latLonToVec3(m.lat, m.lon, GLOBE_RADIUS * 1.005);
      const normal = pos.clone().normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 0, 1),
        normal,
      );

      const mat = makeBeaconMaterial({
        color: hexColor,
        pulsing: isHighSev || isSelected || m.intType === "AI",
        isOrigin,
        style,
      });
      const mesh = new THREE.Mesh(beaconPlaneGeo, mat);
      mesh.renderOrder = 8;
      mesh.position.copy(pos);
      mesh.quaternion.copy(quat);
      mesh.scale.setScalar(baseSize);
      markersGroup.add(mesh);

      beaconEntries.set(m.id, {
        marker: m,
        mesh,
        material: mat,
        position: pos,
        normal,
        baseSize,
        colorHex: hexColor,
        isLarge: isOrigin || isPortfolio || m.intType === "AI",
        highlight: isSelected ? 1 : 0,
      });
    }
  }

  function syncLiveVesselEntry(entry, fleetPosAttr, fleetDirAttr, fleetSpdAttr, vecPosAttr, vecSpdAttr) {
    const R = GLOBE_RADIUS + 0.0068;
    const vecR = GLOBE_RADIUS + 0.0066;
    const hdg = Number.isFinite(entry.heading) ? entry.heading : 0;
    const { pos, dirVec } = vesselTangentDir(entry.curLat, entry.curLon, hdg, R);
    const i = entry.idx;

    fleetPosAttr.setXYZ(i, pos.x, pos.y, pos.z);
    fleetDirAttr.setXYZ(i, dirVec.x, dirVec.y, dirVec.z);
    fleetSpdAttr.setX(i, entry.sog);

    const vecBase = pos.clone().normalize().multiplyScalar(vecR);
    const moving = entry.sog >= 1.2;
    const spd = moving ? Math.min(26, entry.sog) : 0;
    const fwdLen = moving ? 0.0048 + spd * 0.00112 : 0;
    const bowTip = moving
      ? vecBase.clone().addScaledVector(dirVec, fwdLen).normalize().multiplyScalar(vecR)
      : vecBase;

    vecPosAttr.setXYZ(i * 2, vecBase.x, vecBase.y, vecBase.z);
    vecPosAttr.setXYZ(i * 2 + 1, bowTip.x, bowTip.y, bowTip.z);
    vecSpdAttr.setX(i * 2, spd);
    vecSpdAttr.setX(i * 2 + 1, spd);

    const pt = entry.interactivePt;
    pt.lat = Number(entry.curLat.toFixed(4));
    pt.lon = Number(entry.curLon.toFixed(4));
    pt.pos.copy(pos);
    pt.norm.copy(pos).normalize();
    if (pt.data) {
      pt.data = { ...pt.data, lat: pt.lat, lon: pt.lon };
    }
    if (entry.id === hoveredId || entry.id === externalHoverId || entry.id === selectedId) {
      hoveredPosMap.set(entry.id, pt.pos);
    }
  }

  function stepLiveFleetKinematics(nowMs) {
    if (!liveFleetState || reducedMotion) return;
    const isGliding = nowMs < liveFleetState.glidingUntilMs;
    const intervalMs = isGliding ? 50 : 250;
    if (nowMs - liveFleetState.lastKinematicsMs < intervalMs) return;
    liveFleetState.lastKinematicsMs = nowMs;

    const { entries, fleetCloud, vecLines } = liveFleetState;
    const fleetPosAttr = fleetCloud.geometry.getAttribute("position");
    const fleetDirAttr = fleetCloud.geometry.getAttribute("aDir");
    const fleetSpdAttr = fleetCloud.geometry.getAttribute("aSpeed");
    const vecPosAttr = vecLines.geometry.getAttribute("position");
    const vecSpdAttr = vecLines.geometry.getAttribute("aSpeed");
    let dirty = false;

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      let nextLat = e.curLat;
      let nextLon = e.curLon;

      if (e.glideDurationMs > 0 && nowMs < e.glideStartMs + e.glideDurationMs) {
        const t = THREE.MathUtils.clamp((nowMs - e.glideStartMs) / e.glideDurationMs, 0, 1);
        const ease = 1 - Math.pow(1 - t, 3);
        let dLon = e.targetLon - e.startLon;
        if (dLon > 180) dLon -= 360;
        if (dLon < -180) dLon += 360;
        nextLat = e.startLat + (e.targetLat - e.startLat) * ease;
        nextLon = e.startLon + dLon * ease;
        if (nextLon > 180) nextLon -= 360;
        if (nextLon < -180) nextLon += 360;
      } else {
        if (e.glideDurationMs > 0) {
          e.glideDurationMs = 0;
          e.baseLat = e.targetLat;
          e.baseLon = e.targetLon;
          e.curLat = e.targetLat;
          e.curLon = e.targetLon;
          e.fixTimeMs = nowMs;
        }
        // True 1x WGS-84 spherical dead-reckoning between live AIS fixes (capped at 12 min without fresh AIS)
        if (e.sog >= 0.5 && Number.isFinite(e.heading)) {
          const elapsedSec = Math.min(720, (nowMs - e.fixTimeMs) / 1000);
          if (elapsedSec > 0.2) {
            const dr = advanceVesselSpherical(e.baseLat, e.baseLon, e.heading, e.sog, elapsedSec);
            // Guard against drifting onto coastlines
            if (nowMs - e.lastOceanCheckMs >= 1500) {
              e.lastOceanCheckMs = nowMs;
              const safe = resolveOceanPosition(dr.lat, dr.lon);
              if (safe && !safe.snapped) {
                nextLat = dr.lat;
                nextLon = dr.lon;
              }
            } else {
              nextLat = dr.lat;
              nextLon = dr.lon;
            }
          }
        }
      }

      if (Math.abs(nextLat - e.curLat) > 1e-7 || Math.abs(nextLon - e.curLon) > 1e-7) {
        e.curLat = nextLat;
        e.curLon = nextLon;
        syncLiveVesselEntry(e, fleetPosAttr, fleetDirAttr, fleetSpdAttr, vecPosAttr, vecSpdAttr);
        dirty = true;
      }
    }

    if (dirty) {
      fleetPosAttr.needsUpdate = true;
      fleetDirAttr.needsUpdate = true;
      fleetSpdAttr.needsUpdate = true;
      vecPosAttr.needsUpdate = true;
      vecSpdAttr.needsUpdate = true;
    }
  }

  function updateVesselsLive(freshVessels = []) {
    if (!liveFleetState || !Array.isArray(freshVessels) || !freshVessels.length) {
      return { matchedCount: 0, movedCount: 0, totalCount: freshVessels.length, rebuilt: true };
    }
    const nowMs = Date.now();
    const { byId, fleetCloud, vecLines } = liveFleetState;
    const fleetPosAttr = fleetCloud.geometry.getAttribute("position");
    const fleetDirAttr = fleetCloud.geometry.getAttribute("aDir");
    const fleetSpdAttr = fleetCloud.geometry.getAttribute("aSpeed");
    const vecPosAttr = vecLines.geometry.getAttribute("position");
    const vecSpdAttr = vecLines.geometry.getAttribute("aSpeed");

    let matchedCount = 0;
    let movedCount = 0;
    let attrDirty = false;
    const GLIDE_MS = 2600;

    for (const v of freshVessels) {
      if (!v || !Number.isFinite(v.lat) || !Number.isFinite(v.lon)) continue;
      const entry = byId.get(v.id);
      if (!entry) continue;
      const resolved = resolveOceanPosition(v.lat, v.lon);
      if (!resolved) continue;
      matchedCount += 1;

      const tLat = resolved.lat;
      const tLon = resolved.lon;
      const dLat = Math.abs(tLat - entry.curLat);
      const dLon = Math.abs(tLon - entry.curLon);
      const nextSog = Number(v.sog) || 0;
      const nextHdg = Number.isFinite(v.heading) ? v.heading : Number.isFinite(v.cog) ? v.cog : entry.heading;

      entry.data = { ...v, lat: tLat, lon: tLon };
      entry.interactivePt.data = entry.data;
      const classLabel =
        v.vesselClass === "lng"
          ? "LNG / Gas Carrier"
          : v.vesselClass === "tanker"
            ? "Crude / Fuel Tanker"
            : v.vesselClass === "container"
              ? "Container Ship"
              : "Cargo / Bulk Carrier";
      entry.interactivePt.subtitle = `${classLabel}${v.flag ? ` (${v.flag})` : ""}${v.sog ? ` · ${v.sog} kt` : ""}${v.destination ? ` -> ${v.destination}` : ""}`;

      const kinematicsChanged =
        Math.abs(nextSog - entry.sog) >= 0.1 || nextHdg !== entry.heading;
      entry.sog = nextSog;
      entry.heading = nextHdg;

      if (dLat > 0.00008 || dLon > 0.00008) {
        movedCount += 1;
        entry.startLat = entry.curLat;
        entry.startLon = entry.curLon;
        entry.targetLat = tLat;
        entry.targetLon = tLon;
        entry.glideStartMs = nowMs;
        entry.glideDurationMs = GLIDE_MS;
        liveFleetState.glidingUntilMs = Math.max(liveFleetState.glidingUntilMs, nowMs + GLIDE_MS + 100);
      } else {
        entry.baseLat = tLat;
        entry.baseLon = tLon;
        entry.fixTimeMs = nowMs;
      }

      if (kinematicsChanged) {
        syncLiveVesselEntry(entry, fleetPosAttr, fleetDirAttr, fleetSpdAttr, vecPosAttr, vecSpdAttr);
        attrDirty = true;
      }
    }

    if (attrDirty) {
      fleetPosAttr.needsUpdate = true;
      fleetDirAttr.needsUpdate = true;
      fleetSpdAttr.needsUpdate = true;
      vecPosAttr.needsUpdate = true;
      vecSpdAttr.needsUpdate = true;
    }

    return { matchedCount, movedCount, totalCount: freshVessels.length, rebuilt: false };
  }

  function flyTo(lat, lon, distance = null, { allowZoomOut = false } = {}) {
    camState.targetLat = THREE.MathUtils.clamp(lat * DEG2RAD, -1.32, 1.32);
    const target = lon * DEG2RAD;
    const diff = ((target - camState.lon + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    camState.targetLon = camState.lon + diff;
    camState.targetDistance = computeFlyToDistance(camState.targetDistance, distance, {
      allowZoomOut,
      minDist: MIN_CAM_DIST,
      maxDist: MAX_CAM_DIST,
    });
    camState.flying = true;
    camState.velLat = 0;
    camState.velLon = 0;
  }

  function zoomBy(delta) {
    camState.flying = false;
    // Scale zoom step smoothly by altitude above globe surface so deep terrain zoom feels surgical
    const alt = Math.max(0.05, camState.distance - 1.0);
    const scaled = Math.sign(delta) * Math.min(Math.abs(delta), Math.max(0.035, alt * 0.42));
    camState.targetDistance = THREE.MathUtils.clamp(
      camState.distance + scaled,
      MIN_CAM_DIST,
      MAX_CAM_DIST,
    );
  }

  function setSurfaceMode(nextMode) {
    terrainSystem.setMode(nextMode);
  }

  let borderModeTarget = 0.0;

  function setBorderMode(nextBorderMode) {
    borderModeTarget =
      nextBorderMode === "conflicts"
        ? 2.0
        : nextBorderMode === "terrain"
          ? 1.0
          : 0.0;
    if (reducedMotion && borderLines?.material?.uniforms?.uBorderMode) {
      borderLines.material.uniforms.uBorderMode.value = borderModeTarget;
    }
  }

  function setHighlightedNations(nations = [], anchor = null) {
    nationHighlighter.setHighlighted(nations, anchor);
  }

  function setTerrainTilt(enabled) {
    terrainTiltEnabled = Boolean(enabled);
  }

  function resetView() {
    flyTo(22, 34, 3.28, { allowZoomOut: true });
  }

  function setAutoOrbit(enabled) {
    camState.autoOrbit = !!enabled && !reducedMotion;
  }

  function setExternalHover(id) {
    externalHoverId = id || null;
  }

  let dragging = false;
  let movedDist = 0;
  let lastX = 0;
  let lastY = 0;

  function projectToScreen(vec3, rect, { alreadyLifted = false } = {}) {
    const pos = alreadyLifted ? vec3 : terrainSystem.liftPosition(vec3);
    const camDist = camera.position.length();
    const camDir = camera.position.clone().normalize();
    const ptNorm = pos.clone().normalize();
    const cosAngle = ptNorm.dot(camDir);
    // Exact geometric spherical horizon cutoff from altitude camDist: cos(horizon) = R / camDist
    const horizonCos = Math.min(0.992, GLOBE_RADIUS / Math.max(1.005, camDist));
    const facing = (cosAngle - horizonCos) / Math.max(0.015, 1.0 - horizonCos);
    if (facing < 0.08) return null;
    const p = pos.clone().project(camera);
    if (p.z < -1 || p.z > 1) return null;
    return {
      screenX: ((p.x + 1) / 2) * rect.width,
      screenY: ((-p.y + 1) / 2) * rect.height,
      facing,
    };
  }

  function distToSegmentSq(px, py, ax, ay, bx, by) {
    const abx = bx - ax;
    const aby = by - ay;
    const lenSq = abx * abx + aby * aby;
    if (lenSq <= 0.0001) return { dSq: (px - ax) ** 2 + (py - ay) ** 2, t: 0 };
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
    const cx = ax + t * abx;
    const cy = ay + t * aby;
    return { dSq: (px - cx) ** 2 + (py - cy) ** 2, t };
  }

  function pickAt(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const camDir = camera.position.clone().normalize();
    const tmp = new THREE.Vector3();

    // Unified Precision Closest-Center Screen-Space Picking across ALL beacons & point clouds:
    // Smaller PoIs (refineries, vessels, IXPs, DCs, events, landings) are NEVER occluded by large neighboring PoIs!
    let best = null;
    let bestScore = Infinity;
    const nearbyCandidates = [];
    const stackRadiusSq = 24.0 * 24.0;

    // 1. Evaluate all GLSL Optical Beacons (hotspots, live events, cloud/energy hubs, chokepoints, portfolio)
    for (const [id, entry] of beaconEntries) {
      if (entry.normal.dot(camDir) < 0.10) continue;
      tmp.copy(terrainSystem.liftPosition(entry.position)).project(camera);
      const sx = ((tmp.x + 1) / 2) * rect.width;
      const sy = ((-tmp.y + 1) / 2) * rect.height;
      const dx = sx - px;
      const dy = sy - py;
      const dSq = dx * dx + dy * dy;
      const hitMaxSq = entry.isLarge ? 18.0 * 18.0 : 15.0 * 15.0;
      if (dSq <= stackRadiusSq) {
        const cand = {
          ...entry.marker,
          screenX: sx,
          screenY: sy,
          pos: entry.position,
          colorHex: entry.colorHex,
        };
        nearbyCandidates.push({ cand, dSq });
        if (dSq <= hitMaxSq) {
          // Pure closest-center wins; tiny tie-break only when two markers are literally stacked (< 5px apart)
          const stickyBonus = id === hoveredId && dSq <= 144 ? -14 : 0;
          const microTie = dSq < 25 ? (entry.isLarge ? 0 : 2) : 0;
          const score = dSq + stickyBonus + microTie;
          if (score < bestScore) {
            bestScore = score;
            best = cand;
          }
        }
      }
    }

    // 2. Evaluate all GPU Point Constellations (refineries, vessels, IXPs, PeeringDB DCs, landings, GIE sites)
    for (let i = 0; i < interactivePoints.length; i++) {
      const pt = interactivePoints[i];
      if (pt.norm.dot(camDir) < 0.08) continue;
      tmp.copy(terrainSystem.liftPosition(pt.pos)).project(camera);
      const sx = ((tmp.x + 1) / 2) * rect.width;
      const sy = ((-tmp.y + 1) / 2) * rect.height;
      const dx = sx - px;
      const dy = sy - py;
      const dSq = dx * dx + dy * dy;
      if (dSq <= stackRadiusSq) {
        const cand = {
          ...pt,
          screenX: sx,
          screenY: sy,
          colorHex: colorForIntType(pt.intType, pt.severity),
        };
        nearbyCandidates.push({ cand, dSq });
        if (dSq <= 16.0 * 16.0) {
          const stickyBonus = pt.id === hoveredId && dSq <= 144 ? -14 : 0;
          const microTie = dSq < 25 ? (pt.priority || 1) * 2 + 1 : 0;
          const score = dSq + stickyBonus + microTie;
          if (score < bestScore) {
            bestScore = score;
            best = cand;
          }
        }
      }
    }

    if (best) {
      if (nearbyCandidates.length > 1) {
        nearbyCandidates.sort((a, b) => a.dSq - b.dSq);
        const seenStack = new Set([best.id]);
        const stack = [];
        for (const item of nearbyCandidates) {
          const c = item.cand;
          if (!c?.id || seenStack.has(c.id)) continue;
          seenStack.add(c.id);
          stack.push(c);
          if (c.pos) {
            hoveredPosMap.set(c.id, c.pos);
            hoveredColorMap.set(c.id, c.colorHex || colorForIntType(c.intType, c.severity));
          }
          if (stack.length >= 6) break;
        }
        if (stack.length) {
          best.nearbyMarkers = stack;
        }
      }
      if (best.pos) {
        hoveredPosMap.set(best.id, best.pos);
        hoveredColorMap.set(best.id, best.colorHex || colorForIntType(best.intType, best.severity));
      }
      return best;
    }

    // Priority 3: Interactive 3D Pipeline & HVDC Interconnector Polyline Picking
    if (interactivePipelines.length) {
      let bestPipe = null;
      let bestDSq = 81; // 9px tolerance
      let bestScreenX = px;
      let bestScreenY = py;
      let bestVec3 = null;
      for (const entry of interactivePipelines) {
        let prevX = null;
        let prevY = null;
        let prevVis = false;
        for (let i = 0; i < entry.pts.length; i++) {
          const vis = entry.norms[i].dot(camDir) >= 0.08;
          if (!vis) {
            prevVis = false;
            continue;
          }
          tmp.copy(terrainSystem.liftPosition(entry.pts[i])).project(camera);
          const sx = ((tmp.x + 1) / 2) * rect.width;
          const sy = ((-tmp.y + 1) / 2) * rect.height;
          if (prevVis) {
            const { dSq, t } = distToSegmentSq(px, py, prevX, prevY, sx, sy);
            if (dSq < bestDSq) {
              bestDSq = dSq;
              bestPipe = entry.pipe;
              bestScreenX = prevX + t * (sx - prevX);
              bestScreenY = prevY + t * (sy - prevY);
              bestVec3 = entry.pts[i - 1].clone().lerp(entry.pts[i], t);
            }
          }
          prevX = sx;
          prevY = sy;
          prevVis = true;
        }
      }
      if (bestPipe) {
        const mid = bestPipe.waypoints[Math.floor(bestPipe.waypoints.length / 2)];
        const marker = {
          id: bestPipe.id,
          type: "pipeline",
          intType: "ENERGY",
          severity: bestPipe.status === "Elevated Risk" ? "elevated" : "normal",
          name: bestPipe.name,
          shortName: bestPipe.code,
          subtitle: `${bestPipe.capacity} · ${bestPipe.route || bestPipe.commodity.toUpperCase()}`,
          lat: mid[0],
          lon: mid[1],
          data: bestPipe,
          screenX: bestScreenX,
          screenY: bestScreenY,
        };
        if (bestVec3) hoveredPosMap.set(marker.id, bestVec3);
        return marker;
      }
    }

    return null;
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    dragging = true;
    movedDist = 0;
    lastX = e.clientX;
    lastY = e.clientY;
    camState.flying = false;
    camState.velLat = 0;
    camState.velLon = 0;
    renderer.domElement.setPointerCapture?.(e.pointerId);
    onCanvasPointerDown?.();
  }

  const raycaster = new THREE.Raycaster();
  const ndcVec = new THREE.Vector2();
  const pickSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), GLOBE_RADIUS * 1.003);
  const refinedPickSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), GLOBE_RADIUS * 1.003);
  const hitPt = new THREE.Vector3();

  function pickGlobeLatLon(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    ndcVec.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndcVec.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndcVec, camera);
    if (!raycaster.ray.intersectSphere(pickSphere, hitPt)) return null;
    // 2-pass DEM elevation refinement so tilted 3D Topo / 3D Earth mountain peaks probe the exact surface coordinate!
    if (terrainSystem.getMode() !== "obsidian") {
      const lifted = terrainSystem.liftPosition(hitPt);
      const localR = lifted.length();
      if (localR > GLOBE_RADIUS * 1.0032) {
        refinedPickSphere.radius = localR;
        raycaster.ray.intersectSphere(refinedPickSphere, hitPt);
      }
    }
    const n = hitPt.normalize();
    const lat = Math.asin(THREE.MathUtils.clamp(n.y, -1, 1)) / DEG2RAD;
    let lon = Math.atan2(n.z, -n.x) / DEG2RAD - 180;
    while (lon < -180) lon += 360;
    while (lon > 180) lon -= 360;
    return { lat, lon, screenX: clientX - rect.left, screenY: clientY - rect.top };
  }

  function onPointerMove(e) {
    if (dragging) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      movedDist += Math.hypot(dx, dy);
      lastX = e.clientX;
      lastY = e.clientY;
      const altScale = Math.max(0.06, camState.distance - 1.0);
      const sens = Math.min(0.0042, 0.0022 * altScale);
      camState.lon -= dx * sens;
      camState.lat += dy * sens;
      camState.velLon = -dx * sens * 0.45;
      camState.velLat = dy * sens * 0.45;
      camState.targetLon = camState.lon;
      camState.targetLat = camState.lat;
      if (hoveredId) {
        hoveredId = null;
        onHover?.(null, { immediate: true });
      }
      if (weatherSystem.isActive()) onSurfaceHover?.(null);
      return;
    }

    const hit = pickAt(e.clientX, e.clientY);
    const nextId = hit?.id || null;
    if (nextId !== hoveredId) {
      hoveredId = nextId;
      onHover?.(hit, { immediate: false });
    }
    if (!hit && weatherSystem.isActive()) {
      const surf = pickGlobeLatLon(e.clientX, e.clientY);
      if (surf) {
        renderer.domElement.style.cursor = "crosshair";
        onSurfaceHover?.({
          ...surf,
          weather: weatherSystem.sampleAt(surf.lat, surf.lon),
        });
      } else {
        renderer.domElement.style.cursor = "grab";
        onSurfaceHover?.(null);
      }
    } else {
      renderer.domElement.style.cursor = hit ? "pointer" : "grab";
      if (weatherSystem.isActive()) onSurfaceHover?.(null);
    }
  }

  function onPointerUp(e) {
    if (!dragging) return;
    dragging = false;
    renderer.domElement.releasePointerCapture?.(e.pointerId);
    if (movedDist < 6) {
      const hit = pickAt(e.clientX, e.clientY);
      if (hit) {
        onSelect?.(hit);
      } else if (weatherSystem.isActive()) {
        const surf = pickGlobeLatLon(e.clientX, e.clientY);
        if (surf) {
          onSurfaceClick?.({
            ...surf,
            weather: weatherSystem.sampleAt(surf.lat, surf.lon),
          });
        } else {
          onEmptyClick?.();
        }
      } else {
        onEmptyClick?.();
      }
    }
  }

  function onPointerLeave() {
    dragging = false;
    if (hoveredId) {
      hoveredId = null;
      onHover?.(null, { immediate: false });
    }
    if (weatherSystem.isActive()) onSurfaceHover?.(null);
  }

  function onWheel(e) {
    e.preventDefault();
    camState.flying = false;
    const alt = Math.max(0.045, camState.targetDistance - 1.0);
    const step = Math.sign(e.deltaY) * Math.min(0.16, Math.max(0.018, alt * 0.22));
    camState.targetDistance = THREE.MathUtils.clamp(
      camState.targetDistance + step,
      MIN_CAM_DIST,
      MAX_CAM_DIST,
    );
  }

  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointermove", onPointerMove);
  renderer.domElement.addEventListener("pointerup", onPointerUp);
  renderer.domElement.addEventListener("pointerleave", onPointerLeave);
  renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

  function resize() {
    const rect = container.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  resize();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);

  let rafId = 0;
  let hidden = document.hidden;
  let dataPopulated = false;
  let renderedFrames = 0;
  let firstRenderFired = false;
  const clock = new THREE.Clock();

  function onVisibility() {
    hidden = document.hidden;
    if (!hidden) clock.getDelta();
  }
  document.addEventListener("visibilitychange", onVisibility);

  function tick() {
    rafId = requestAnimationFrame(tick);
    if (hidden) return;

    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;
    const activeHoverId = hoveredId || externalHoverId;

    if (camState.flying) {
      const ease = 1 - Math.exp(-5.6 * dt);
      camState.lat += (camState.targetLat - camState.lat) * ease;
      camState.lon += (camState.targetLon - camState.lon) * ease;
      camState.distance += (camState.targetDistance - camState.distance) * ease;
      if (
        Math.abs(camState.targetLat - camState.lat) < 0.0008 &&
        Math.abs(camState.targetLon - camState.lon) < 0.0008 &&
        Math.abs(camState.targetDistance - camState.distance) < 0.0018
      ) {
        camState.flying = false;
      }
    } else {
      if (!dragging) {
        camState.lon += camState.velLon;
        camState.lat += camState.velLat;
        camState.velLon *= Math.pow(0.92, dt * 60);
        camState.velLat *= Math.pow(0.92, dt * 60);
        if (camState.autoOrbit && !activeHoverId) {
          camState.lon += dt * 0.036;
        }
      }
      camState.distance +=
        (camState.targetDistance - camState.distance) * (1 - Math.exp(-9 * dt));
    }

    applyCamera();

    terrainSystem.update({
      camLatDeg: camState.lat / DEG2RAD,
      camLonDeg: camState.lon / DEG2RAD,
      distance: camState.distance,
      dt,
      sunDir: lastSunDir,
    });

    if (borderLines?.material?.uniforms?.uBorderMode) {
      const curB = borderLines.material.uniforms.uBorderMode.value;
      if (Math.abs(borderModeTarget - curB) > 0.002) {
        borderLines.material.uniforms.uBorderMode.value =
          curB + (borderModeTarget - curB) * (1 - Math.exp(-8.5 * dt));
      } else {
        borderLines.material.uniforms.uBorderMode.value = borderModeTarget;
      }
    }

    nationHighlighter.update(elapsed, reducedMotion ? 1.0 : dt);
    stars.material.uniforms.uTime.value = elapsed;
    if (!reducedMotion) {
      earthMaterial.uniforms.uTime.value = elapsed;
      coronaMat.uniforms.uTime.value = elapsed;
      for (let i = 0; i < animatedLines.length; i++) {
        animatedLines[i].uniforms.uTime.value = elapsed;
      }
      for (let i = 0; i < previewAnimatedLines.length; i++) {
        previewAnimatedLines[i].uniforms.uTime.value = elapsed;
      }
      for (let i = 0; i < vesselTrackAnimatedLines.length; i++) {
        vesselTrackAnimatedLines[i].uniforms.uTime.value = elapsed;
      }
    }

    stepLiveFleetKinematics(Date.now());

    // Zoom-adaptive de-congestion: keeps orbital nodes iconic while refining close-in nodes
    // into crisp altitude-proportional precision tactical reticles (never giant blinding flares!)
    const camAlt = Math.max(0.018, camState.distance - GLOBE_RADIUS);
    const closeZoom = THREE.MathUtils.clamp((0.55 - camAlt) / 0.45, 0, 1);
    overlayTerrainUniforms.uCloseZoom.value = closeZoom;

    weatherSystem.update({
      dt,
      elapsed,
      sunDir: lastSunDir,
      coolDir: lastCoolDir,
      surfaceMode: terrainSystem.getMode(),
      closeZoom,
      camLatDeg: camState.lat / DEG2RAD,
      camLonDeg: camState.lon / DEG2RAD,
      camDist: camState.distance,
      viewportW: renderer.domElement.clientWidth || 1440,
      viewportH: renderer.domElement.clientHeight || 900,
    });
    const orbitalComp = THREE.MathUtils.clamp((camState.distance - 0.85) / 2.25, 0.31, 1.06);
    const closeComp = THREE.MathUtils.clamp(camAlt * 0.54, 0.014, 0.45);
    const zoomComp = Math.min(orbitalComp, closeComp);
    const highlightBoost = 0.42 - closeZoom * 0.24;

    for (const [id, entry] of beaconEntries) {
      if (!reducedMotion) entry.material.uniforms.uTime.value = elapsed;
      const targetH = id === activeHoverId || id === selectedId ? 1 : 0;
      entry.highlight += (targetH - entry.highlight) * (1 - Math.exp(-12 * dt));
      entry.material.uniforms.uHighlight.value = entry.highlight;
      const scale = entry.baseSize * zoomComp * (1 + entry.highlight * highlightBoost);
      entry.mesh.scale.setScalar(scale);
    }

    // Optical 3D lock-on reticle for hovered/selected point-cloud targets (vessels, refineries, fabs, DCs, IXPs, landings)
    const reticleId =
      (activeHoverId && !beaconEntries.has(activeHoverId) && hoveredPosMap.has(activeHoverId)
        ? activeHoverId
        : null) ||
      (selectedId && !beaconEntries.has(selectedId) && hoveredPosMap.has(selectedId)
        ? selectedId
        : null);
    if (reticleId) {
      const rPos = hoveredPosMap.get(reticleId);
      const rNormal = rPos.clone().normalize();
      hoverReticleMesh.position.copy(rPos);
      hoverReticleMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), rNormal);
      const reticleBase = 0.068 - closeZoom * 0.020;
      hoverReticleMesh.scale.setScalar(reticleBase * zoomComp);
      hoverReticleMat.uniforms.uColor.value.setHex(hoveredColorMap.get(reticleId) || 0x38e4ff);
      if (!reducedMotion) hoverReticleMat.uniforms.uTime.value = elapsed;
      hoverReticleMesh.visible = true;
    } else {
      hoverReticleMesh.visible = false;
    }

    renderer.render(scene, camera);

    if (dataPopulated && !firstRenderFired) {
      renderedFrames += 1;
      if (renderedFrames >= 2) {
        firstRenderFired = true;
        onFirstRender?.();
      }
    }

    if (onFrame) {
      const rect = renderer.domElement.getBoundingClientRect();
      const labels = [];
      for (const m of markerDataList) {
        if (!m.pinLabel && m.id !== selectedId && m.id !== activeHoverId) continue;
        const entry = beaconEntries.get(m.id);
        if (!entry) continue;
        const proj = projectToScreen(entry.position, rect);
        if (!proj || proj.facing < 0.24) continue;
        labels.push({
          id: m.id,
          shortName: m.shortName || m.name,
          intType: m.intType,
          severity: m.severity,
          screenX: proj.screenX,
          screenY: proj.screenY,
          isHovered: m.id === activeHoverId,
          isSelected: m.id === selectedId,
        });
      }

      let hoveredPos = null;
      if (activeHoverId) {
        const vec3 =
          beaconEntries.get(activeHoverId)?.position ||
          hoveredPosMap.get(activeHoverId) ||
          null;
        if (vec3) {
          const proj = projectToScreen(vec3, rect);
          if (proj) {
            hoveredPos = {
              id: activeHoverId,
              screenX: proj.screenX,
              screenY: proj.screenY,
            };
          }
        }
      }

      const landformLabels = terrainSystem.getVisibleLandformLabels(
        camState.distance,
        rect,
        (pos, r) => projectToScreen(pos, r, { alreadyLifted: true }),
      );
      const nationLabels = nationHighlighter.getProjectedLabels(rect, projectToScreen);
      const weatherCenters = weatherSystem.getProjectedPressureCenters(rect, projectToScreen);
      const terrainTelemetry = terrainSystem.getTelemetry(camState.distance);

      onFrame({ labels, hoveredPos, landformLabels, nationLabels, weatherCenters, terrainTelemetry });
    }
  }

  applyCamera();
  rafId = requestAnimationFrame(tick);

  return {
    isFallback: false,
    countriesGeo,
    setData,
    updateVesselsLive,
    setPreviewArcs,
    setVesselTrack,
    setSurfaceMode,
    setBorderMode,
    setHighlightedNations,
    setTerrainTilt,
    setWeatherSummary: (sum) => weatherSystem.setSummary(sum),
    setWeatherConfig: (cfg) => weatherSystem.setConfig(cfg),
    sampleWeatherAt: (lat, lon, kind) => weatherSystem.sampleAt(lat, lon, kind),
    flyTo,
    zoomBy,
    resetView,
    setAutoOrbit,
    setExternalHover,
    destroy() {
      cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVisibility);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
      renderer.domElement.removeEventListener("wheel", onWheel);
      clearGroup(corridorsGroup);
      clearGroup(subseaGroup);
      clearGroup(pipelinesGroup);
      clearGroup(refineriesGroup);
      clearGroup(vesselsGroup);
      clearGroup(vesselTrackGroup);
      clearGroup(stormsGroup);
      clearGroup(conflictsGroup);
      clearGroup(stockArcsGroup);
      clearGroup(previewArcsGroup);
      clearGroup(markersGroup);
      terrainSystem.dispose();
      weatherSystem.destroy();
      nationHighlighter.dispose();
      earthGeometry.dispose();
      earthMaterial.dispose();
      colorMap.dispose();
      oceanMask.dispose();
      coronaGeo.dispose();
      coronaMat.dispose();
      borderLines?.geometry.dispose();
      borderLines?.material.dispose();
      stars.geometry.dispose();
      stars.material.dispose();
      beaconPlaneGeo.dispose();
      hoverReticleMat.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
