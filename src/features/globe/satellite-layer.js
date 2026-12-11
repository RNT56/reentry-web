// 10x Institutional 3D Orbital GEOINT & Live Satellite Visualization Layer for Three.js Globe:
// - Seamless 10-Min 5-Satellite Calibrated IR Volumetric Cloud Layer (zero seams, 2h GPU crossfade loop)
// - Seamless Single-Sensor 2K NASA VIIRS True Color (375m daily) & VIIRS Day/Night Band (gold night lights)
// - 60fps Client-Side SGP4 Constellation with Role Filters, Gradient-Fading 3D Orbit Ribbons & Volumetric Swath Cones
// - Pinpoint NASA FIRMS VIIRS 375m Thermal Embers with Category Filtering (Conflicts, Refineries, Mines, Wildfires)
// - 3D Copernicus STAC Scene Footprint Bounding Box for Inspected 10m Sentinel Optical / SAR Passes

import * as THREE from "three";
import { OVERLAY_DEM_LIFT_GLSL, OVERLAY_HORIZON_GLSL } from "./terrain-conflicts.js";
import { subsolarLatLon } from "../../domain/globe-weather.js";
import {
  ROLE_META,
  compileSatrec,
  computeFootprintRing,
  computeNextLightingTransition,
  computeOrbitTrack,
  predictNextPasses,
  propagateSatellite,
} from "../../domain/globe-satellites.js";
import { createStarlinkLayer } from "./starlink-layer.js";

function createBlankTexture(rgba = [0, 0, 0, 0]) {
  const data = new Uint8Array(rgba);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function loadTextureUrl(url, { srgb = true } = {}) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      const tex = new THREE.Texture(img);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.needsUpdate = true;
      resolve(tex);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function defaultOverlayUniforms() {
  return {
    uDemMap: { value: null },
    uHasDem: { value: 0.0 },
    uOverlayRelief: { value: 0.0 },
    uCloseZoom: { value: 0.0 },
  };
}

// 1. Volumetric 10-Min 5-Satellite Calibrated IR Cloud-Top Shader (ZERO seams, 100% transparent clear skies!)
function createIrCloudMaterial(blankTex, overlayUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uFrameA: { value: blankTex },
      uFrameB: { value: blankTex },
      uBlend: { value: 0.0 },
      uOpacity: { value: 0.0 },
      uHasFrames: { value: 0.0 },
      uShowTerminator: { value: 1.0 },
      uCloseZoom: { value: 0.0 },
      uRealSunDir: { value: new THREE.Vector3(0.0, 0.0, 1.0) },
      uSunDir: { value: new THREE.Vector3(0.42, 0.80, -0.42).normalize() },
      ...(overlayUniforms || defaultOverlayUniforms()),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      void main() {
        vUv = uv;
        vec3 lifted = mix(position, liftByTerrainDem(position), 0.65);
        vec4 wp = modelMatrix * vec4(lifted, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(wp.xyz);
        vViewDirWorld = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uFrameA;
      uniform sampler2D uFrameB;
      uniform float uBlend;
      uniform float uOpacity;
      uniform float uHasFrames;
      uniform float uShowTerminator;
      uniform float uCloseZoom;
      uniform vec3 uRealSunDir;
      uniform vec3 uSunDir;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;

      ${OVERLAY_HORIZON_GLSL}

      vec3 sampleIr(vec2 uv) {
        vec2 cUv = vec2(fract(uv.x), clamp(uv.y, 0.002, 0.998));
        vec3 a = texture2D(uFrameA, cUv).rgb;
        if (uBlend <= 0.001) return a;
        vec3 b = texture2D(uFrameB, cUv).rgb;
        return mix(a, b, uBlend);
      }

      void main() {
        if (uOpacity <= 0.005 || uHasFrames < 0.5) discard;
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.01) discard;

        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDirWorld);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        if (ndotv < 0.015) discard;

        vec3 c = sampleIr(vUv);
        float cov = smoothstep(0.08, 0.45, c.g);
        float density = smoothstep(0.22, 0.86, c.r) * cov;
        if (density < 0.03) discard;

        // Subtle cloud-top normal relief from spatial gradient for crisp 3D depth
        vec2 texel = vec2(1.0 / 2048.0, 1.0 / 1024.0);
        float dL = smoothstep(0.22, 0.86, sampleIr(vUv - vec2(texel.x, 0.0)).r);
        float dR = smoothstep(0.22, 0.86, sampleIr(vUv + vec2(texel.x, 0.0)).r);
        float dD = smoothstep(0.22, 0.86, sampleIr(vUv - vec2(0.0, texel.y)).r);
        float dU = smoothstep(0.22, 0.86, sampleIr(vUv + vec2(0.0, texel.y)).r);

        vec3 up = vec3(0.0, 1.0, 0.0);
        vec3 east = normalize(cross(up, N) + vec3(0.0001, 0.0, 0.0));
        vec3 north = normalize(cross(N, east));
        float anvil = clamp(max(c.b, smoothstep(0.68, 0.94, c.r)), 0.0, 1.0);
        vec3 cN = normalize(N - east * (dR - dL) * 2.6 - north * (dU - dD) * 2.6);

        vec3 S = normalize(uShowTerminator > 0.5 ? uRealSunDir : uSunDir);
        float sunLit = clamp(dot(cN, S) * 0.54 + 0.46, 0.0, 1.0);

        // Luminous pearl-silver cloud decks + crisp glacial-cyan deep storm anvils
        vec3 lowDeck = mix(vec3(0.42, 0.54, 0.70), vec3(0.86, 0.92, 0.98), sunLit);
        vec3 highDeck = mix(vec3(0.76, 0.86, 0.96), vec3(0.98, 0.99, 1.0), sunLit);
        vec3 stormAnvil = mix(vec3(0.46, 0.86, 1.0), vec3(0.86, 0.97, 1.0), sunLit);

        vec3 col = mix(lowDeck, highDeck, smoothstep(0.32, 0.78, c.r));
        col = mix(col, stormAnvil, anvil * 0.62);

        if (uShowTerminator > 0.5) {
          float sunDot = dot(N, normalize(uRealSunDir));
          float nightSide = (1.0 - smoothstep(-0.22, 0.06, sunDot));
          float dusk = exp(-abs((sunDot + 0.015) / 0.075) * abs((sunDot + 0.015) / 0.075));
          col = mix(col, col * vec3(0.46, 0.58, 0.82), nightSide * 0.58);
          col += vec3(1.0, 0.56, 0.24) * dusk * 0.34 * density;
        }

        float rim = pow(1.0 - ndotv, 3.6);
        col += vec3(0.24, 0.64, 0.96) * rim * 0.42;

        float zoomSoft = mix(1.0, 0.58, uCloseZoom);
        float limbFade = smoothstep(0.015, 0.16, ndotv);
        float alpha = pow(density, 1.06) * 0.86 * zoomSoft * limbFade * vis * uOpacity;
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), clamp(alpha, 0.0, 0.90));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
}

// 2. Unified Single-Sensor 2K NASA VIIRS Optical (True Color) & Night Lights (DNB Gold Radiance) Shader
function createViirsGlobalMaterial(blankTex, overlayUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: blankTex },
      uOpacity: { value: 0.0 },
      uHasMap: { value: 0.0 },
      uIsNightDnb: { value: 0.0 },
      uShowTerminator: { value: 1.0 },
      uTileDim: { value: 0.0 },
      uRealSunDir: { value: new THREE.Vector3(0.0, 0.0, 1.0) },
      ...(overlayUniforms || defaultOverlayUniforms()),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      void main() {
        vUv = uv;
        vec3 lifted = liftByTerrainDem(position);
        vec4 wp = modelMatrix * vec4(lifted, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(wp.xyz);
        vViewDirWorld = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uOpacity;
      uniform float uHasMap;
      uniform float uIsNightDnb;
      uniform float uShowTerminator;
      uniform float uTileDim;
      uniform vec3 uRealSunDir;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;

      ${OVERLAY_HORIZON_GLSL}

      void main() {
        if (uOpacity <= 0.005 || uHasMap < 0.5) discard;
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.01) discard;

        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDirWorld);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        if (ndotv < 0.01) discard;

        vec4 tex = texture2D(uMap, vUv);

        if (uIsNightDnb > 0.5) {
          // VIIRS Day/Night Band: dramatic nocturnal midnight veil + molten-gold city grids & flaring
          float lum = max(tex.r, max(tex.g, tex.b)) * tex.a;
          float cityGlow = smoothstep(0.20, 0.88, lum);
          float softBg = smoothstep(0.06, 0.38, lum) * 0.28;
          vec3 midnightVeil = vec3(0.014, 0.025, 0.056);
          vec3 goldCore = mix(vec3(0.96, 0.56, 0.14), vec3(1.0, 0.94, 0.74), pow(cityGlow, 1.2));
          vec3 moonTint = vec3(0.14, 0.24, 0.46) * softBg;
          vec3 col = midnightVeil + moonTint + goldCore * pow(cityGlow, 1.05) * 1.38;
          float rimN = pow(1.0 - ndotv, 4.2);
          col += vec3(0.10, 0.26, 0.58) * rimN * 0.42;
          float baseVeil = mix(0.72, 0.28, uTileDim);
          float alpha = clamp(max(baseVeil, softBg * 0.75 + cityGlow * 0.96) * uOpacity * vis, 0.0, 0.96);
          if (alpha <= 0.01) discard;
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), alpha);
          return;
        }

        // Single-sensor NASA VIIRS NOAA-21 True Color (zero multi-agency color seams!)
        float lumSum = tex.r + tex.g + tex.b;
        // Skip unpassed black swaths on "Today NRT" gracefully so base 3D Earth shows seamlessly underneath!
        float validSwath = smoothstep(0.02, 0.08, lumSum);
        if (validSwath < 0.02) discard;

        vec3 col = tex.rgb * mix(0.84, 1.06, pow(ndotv, 0.42));
        if (uShowTerminator > 0.5) {
          float sunDot = dot(N, normalize(uRealSunDir));
          float duskBand = exp(-abs((sunDot + 0.01) / 0.065) * abs((sunDot + 0.01) / 0.065));
          float nightTint = (1.0 - smoothstep(-0.22, 0.04, sunDot));
          col = mix(col, col * vec3(0.55, 0.65, 0.88), nightTint * 0.48);
          col += vec3(1.0, 0.52, 0.20) * duskBand * 0.22;
        }
        float rim = pow(1.0 - ndotv, 4.4);
        col += vec3(0.18, 0.48, 0.88) * rim * 0.36;

        float alpha = validSwath * (1.0 - uTileDim * 0.88) * 0.95 * uOpacity * vis;
        if (alpha <= 0.008) discard;
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), clamp(alpha, 0.0, 0.95));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
}

// 3. Crisp Pinpoint NASA FIRMS 375m Thermal & Fire Anomaly Cloud Shader
function createFirmsPointMaterial(overlayUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uOpacity: { value: 0.0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      ...(overlayUniforms || defaultOverlayUniforms()),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      attribute float aSize;
      attribute float aPhase;
      attribute float aRing;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying vec3 vWorldPos;
      varying float vPulse;
      varying float vRing;
      void main() {
        vColor = aColor;
        vRing = aRing;
        vPulse = 0.78 + 0.22 * sin(uTime * 3.2 + aPhase);
        vec3 lifted = liftByTerrainDem(position);
        vec4 wp = modelMatrix * vec4(lifted, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        float distScale = clamp(1.55 / max(0.45, -mv.z), 0.58, 1.32);
        gl_PointSize = aSize * uPixelRatio * distScale * (0.94 + 0.10 * vPulse);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec3 vColor;
      varying vec3 vWorldPos;
      varying float vPulse;
      varying float vRing;
      ${OVERLAY_HORIZON_GLSL}
      void main() {
        if (uOpacity <= 0.01) discard;
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.02) discard;
        vec2 p = gl_PointCoord - vec2(0.5);
        float d = length(p);
        if (d > 0.5) discard;
        float core = exp(-d * d * 42.0);
        float halo = exp(-d * d * 12.0) * 0.36;
        float shockRing = vRing * exp(-abs((d - 0.36) / 0.055) * abs((d - 0.36) / 0.055)) * 0.55;
        vec3 col = mix(vColor, vec3(1.0, 0.96, 0.84), core * 0.72);
        float alpha = clamp((core + halo + shockRing) * vPulse * uOpacity * vis * 0.92, 0.0, 0.94);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}

// Precision Mission-Control Spacecraft Reticle Sprite (crisp diamond core + solar wings)
function buildSpacecraftSpriteTexture(hexColor, isFlagship = false) {
  const size = 96;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  const cx = size / 2;
  const cy = size / 2;

  const grad = ctx.createRadialGradient(cx, cy, 1.5, cx, cy, cx * 0.72);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.24, hexColor);
  grad.addColorStop(0.52, `${hexColor}44`);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Sleek diamond spacecraft chassis
  const r = isFlagship ? 10 : 7.5;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = isFlagship ? 2.1 : 1.6;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.stroke();

  // Dual solar array wings
  ctx.strokeStyle = hexColor;
  ctx.lineWidth = isFlagship ? 2.8 : 2.1;
  ctx.beginPath();
  ctx.moveTo(cx - (isFlagship ? 28 : 21), cy);
  ctx.lineTo(cx - r - 2, cy);
  ctx.moveTo(cx + r + 2, cy);
  ctx.lineTo(cx + (isFlagship ? 28 : 21), cy);
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(cx, cy, isFlagship ? 3.5 : 2.6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createSatelliteSystem({
  scene,
  latLonToVec3,
  GLOBE_RADIUS = 1.0,
  reducedMotion = false,
  overlayUniforms = null,
}) {
  const satGroup = new THREE.Group();
  satGroup.visible = false;
  scene.add(satGroup);

  const blankTex = createBlankTexture([0, 0, 0, 0]);

  // 1. Live 10m Calibrated IR Volumetric Cloud Shell (floats above Earth at R=1.0032!)
  const irCloudGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.0032, 96, 64);
  const irCloudMat = createIrCloudMaterial(blankTex, overlayUniforms);
  const irCloudMesh = new THREE.Mesh(irCloudGeo, irCloudMat);
  irCloudMesh.renderOrder = 4;
  satGroup.add(irCloudMesh);

  // 2. Unified Single-Sensor 2K VIIRS Optical / Night DNB Shell (draped cleanly at R=1.0014!)
  const viirsGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.0014, 96, 64);
  const viirsMat = createViirsGlobalMaterial(blankTex, overlayUniforms);
  const viirsMesh = new THREE.Mesh(viirsGeo, viirsMat);
  viirsMesh.renderOrder = 2;
  satGroup.add(viirsMesh);

  // 3. Dynamic 3D Groups
  const spacecraftGroup = new THREE.Group();
  const orbitsLineGroup = new THREE.Group();
  const swathGroup = new THREE.Group();
  const stacFootprintGroup = new THREE.Group();
  const firmsGroup = new THREE.Group();
  satGroup.add(orbitsLineGroup, swathGroup, stacFootprintGroup, firmsGroup, spacecraftGroup);

  const starlinkLayer = createStarlinkLayer({
    parentGroup: satGroup,
    latLonToVec3,
    GLOBE_RADIUS,
    reducedMotion,
    overlayUniforms,
  });

  const roleTextures = {
    optical: buildSpacecraftSpriteTexture(ROLE_META.optical.color, false),
    sar: buildSpacecraftSpriteTexture(ROLE_META.sar.color, false),
    geo: buildSpacecraftSpriteTexture(ROLE_META.geo.color, false),
    station: buildSpacecraftSpriteTexture(ROLE_META.station.color, true),
  };

  let config = {
    enabled: false,
    mode: "clouds", // "clouds" | "viirs-day" | "thermal" | "viirs-night" | "orbits" | "starlink"
    roleFilter: "all", // "all" | "optical" | "sar" | "geo" | "station"
    thermalFilter: "all", // "all" | "conflict-thermal" | "industrial-flare" | "mine-thermal" | "wildfire"
    showOrbits: true,
    showSwaths: true,
    showTerminator: true,
    showThermal: true,
    showStarlink: false,
    starlinkFilter: "all", // "all" | "dtc" | "core53" | "gen43" | "polar" | "low33" | "raising"
    showStarlinkTrails: true,
    showStarlinkTrain: true,
    showStarlinkCone: true,
    showStarlinkBeams: true,
    showStarlinkGateways: false,
    framePos: 0,
    viirsDate: "",
    selectedSatId: "sat-s2c",
    selectedStarlinkId: null,
    selectedGatewayId: null,
    hoveredSatId: null,
  };

  let summary = null;
  let frameTextures = new Map();
  let loadingSlots = new Set();
  let viirsTexCache = new Map(); // "viirs-day:YYYY-MM-DD" -> THREE.Texture
  let viirsLoadingKeys = new Set();
  let currentOpacity = 0;
  let currentFirmsOpacity = 0;

  let compiledSats = [];
  let lastTrackBuildAt = 0;
  let lastTrackSig = "";
  let lastTelemetry = {
    satellites: [],
    activeCount: 0,
  };

  let firmsMesh = null;
  let firmsMat = createFirmsPointMaterial(overlayUniforms);
  let allFirmsPoints = [];
  let firmsPointsData = [];

  function clearGroup(group) {
    while (group.children.length) {
      const child = group.children.pop();
      child.geometry?.dispose?.();
      if (child.material && !Object.values(roleTextures).includes(child.material.map)) {
        child.material.dispose?.();
      } else if (child.material && child.type !== "Sprite") {
        child.material.dispose?.();
      }
    }
  }

  function orbitalRadiusFor(meta, altKm) {
    if (meta.role === "geo") return GLOBE_RADIUS * 1.54;
    const clampedAlt = Math.max(280, Math.min(2400, Number(altKm) || 550));
    return GLOBE_RADIUS + 0.045 + (clampedAlt / 6371) * 0.56;
  }

  function ensureFrameTexture(frame) {
    if (!frame?.slotId || !frame?.url) return;
    if (frameTextures.has(frame.slotId) || loadingSlots.has(frame.slotId)) return;
    loadingSlots.add(frame.slotId);
    loadTextureUrl(frame.url, { srgb: false }).then((tex) => {
      loadingSlots.delete(frame.slotId);
      if (!tex) return;
      frameTextures.set(frame.slotId, tex);
      const validIds = new Set((summary?.frames || []).map((f) => f.slotId));
      for (const [k, oldTex] of frameTextures) {
        if (!validIds.has(k)) {
          oldTex.dispose();
          frameTextures.delete(k);
        }
      }
    });
  }

  function ensureViirsTexture(kind, dateStr) {
    const safeDate =
      /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ""))
        ? dateStr
        : new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const key = `${kind}:${safeDate}`;
    if (viirsTexCache.has(key) || viirsLoadingKeys.has(key)) return viirsTexCache.get(key) || null;
    viirsLoadingKeys.add(key);
    const url = `/api/globe/sat/frame/${encodeURIComponent(safeDate)}/${encodeURIComponent(kind)}`;
    loadTextureUrl(url, { srgb: true }).then((tex) => {
      viirsLoadingKeys.delete(key);
      if (!tex) return;
      viirsTexCache.set(key, tex);
      if (viirsTexCache.size > 6) {
        const oldest = viirsTexCache.keys().next().value;
        if (oldest) {
          viirsTexCache.get(oldest)?.dispose?.();
          viirsTexCache.delete(oldest);
        }
      }
    });
    return null;
  }

  function normalizeThermalFilter(raw = "all") {
    const k = String(raw || "all").toLowerCase();
    if (k === "conflict" || k === "conflict-thermal") return "conflict-thermal";
    if (k === "industrial" || k === "industrial-flare") return "industrial-flare";
    if (k === "mine" || k === "mine-thermal") return "mine-thermal";
    if (k === "wildfire") return "wildfire";
    return "all";
  }

  function rebuildFirmsCloud() {
    if (firmsMesh) {
      firmsGroup.remove(firmsMesh);
      firmsMesh.geometry.dispose();
      firmsMesh = null;
    }
    firmsPointsData = [];
    const targetKind = normalizeThermalFilter(config.thermalFilter);
    const filtered =
      targetKind === "all"
        ? allFirmsPoints
        : allFirmsPoints.filter((p) => p.kind === targetKind);
    if (!filtered.length) return;

    const count = filtered.length;
    const pos = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const rings = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const p = filtered[i];
      const v = latLonToVec3(p.lat, p.lon, GLOBE_RADIUS * 1.0036);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;

      const isConflict = p.kind === "conflict-thermal";
      const isIndustrial = p.kind === "industrial-flare";
      const isMine = p.kind === "mine-thermal";
      tmpCol.setHex(
        isConflict
          ? 0xff3b2f
          : isIndustrial
            ? 0xffc452
            : isMine
              ? 0xd67aff
              : p.severity === "critical"
                ? 0xff5a26
                : 0xff8a30,
      );
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;

      const baseSz = isConflict ? 7.8 : isIndustrial || isMine ? 6.4 : 4.8;
      sizes[i] = baseSz + Math.min(5.0, Math.log1p(p.maxFrp || 5) * 1.0);
      phases[i] = (i * 1.618) % 6.283;
      rings[i] = p.nearHub && p.severity !== "normal" ? 1.0 : 0.0;
      firmsPointsData.push({ ...p, pos: v });
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
    geo.setAttribute("aRing", new THREE.BufferAttribute(rings, 1));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    firmsMesh = new THREE.Points(geo, firmsMat);
    firmsMesh.renderOrder = 8;
    firmsMesh.frustumCulled = false;
    firmsGroup.add(firmsMesh);
  }

  // Draw horizon-culled, antimeridian-safe 3D bounding polygon(s) for inspected Copernicus Optical & SAR passes
  function makeFootprintShaderMaterial(colHex, opacity = 0.9) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colHex) },
        uOpacity: { value: opacity },
        ...(overlayUniforms || defaultOverlayUniforms()),
      },
      vertexShader: `
        ${OVERLAY_DEM_LIFT_GLSL}
        varying vec3 vWorldPos;
        void main() {
          vec3 lifted = liftByTerrainDem(position);
          vec4 wp = modelMatrix * vec4(lifted, 1.0);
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
          if (vis < 0.04) discard;
          gl_FragColor = vec4(uColor, uOpacity * vis);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    });
  }

  function addSingleStacFootprint(bbox, kind = "optical") {
    if (!Array.isArray(bbox) || bbox.length < 4) return;
    const [rawWest, south, rawEast, north] = bbox.map(Number);
    if (![rawWest, south, rawEast, north].every(Number.isFinite)) return;
    // Antimeridian-safe longitude span unwrapping
    const west = rawWest;
    const east = rawEast < rawWest ? rawEast + 360 : rawEast;
    const wrapLon = (lo) => (lo > 180 ? lo - 360 : lo < -180 ? lo + 360 : lo);
    const steps = 16;
    const r = GLOBE_RADIUS * 1.0044;
    const pts = [];
    const pushEdge = (la0, lo0, la1, lo1) => {
      for (let i = 0; i < steps; i++) {
        const t = i / steps;
        pts.push(latLonToVec3(la0 + (la1 - la0) * t, wrapLon(lo0 + (lo1 - lo0) * t), r));
      }
    };
    pushEdge(north, west, north, east);
    pushEdge(north, east, south, east);
    pushEdge(south, east, south, west);
    pushEdge(south, west, north, west);
    pts.push(pts[0].clone());

    const colHex = kind === "sar" ? 0xff9d42 : 0x4de8b4;
    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const lineMat = makeFootprintShaderMaterial(colHex, kind === "sar" ? 0.76 : 0.94);
    const line = new THREE.Line(lineGeo, lineMat);
    line.renderOrder = kind === "sar" ? 11 : 12;
    stacFootprintGroup.add(line);

    // Subtle translucent interior swath fill (4x4 spherical patch so it curves cleanly over Earth!)
    const seg = 4;
    const fillVerts = [];
    for (let iy = 0; iy < seg; iy++) {
      const la0 = south + ((north - south) * iy) / seg;
      const la1 = south + ((north - south) * (iy + 1)) / seg;
      for (let ix = 0; ix < seg; ix++) {
        const lo0 = wrapLon(west + ((east - west) * ix) / seg);
        const lo1 = wrapLon(west + ((east - west) * (ix + 1)) / seg);
        const p00 = latLonToVec3(la0, lo0, r);
        const p10 = latLonToVec3(la0, lo1, r);
        const p01 = latLonToVec3(la1, lo0, r);
        const p11 = latLonToVec3(la1, lo1, r);
        fillVerts.push(
          p00.x, p00.y, p00.z, p10.x, p10.y, p10.z, p11.x, p11.y, p11.z,
          p00.x, p00.y, p00.z, p11.x, p11.y, p11.z, p01.x, p01.y, p01.z,
        );
      }
    }
    const fillGeo = new THREE.BufferGeometry();
    fillGeo.setAttribute("position", new THREE.Float32BufferAttribute(fillVerts, 3));
    const fillMat = makeFootprintShaderMaterial(colHex, kind === "sar" ? 0.06 : 0.11);
    const fillMesh = new THREE.Mesh(fillGeo, fillMat);
    fillMesh.renderOrder = 10;
    stacFootprintGroup.add(fillMesh);
  }

  function setStacFootprint(arg = null, kind = "optical") {
    clearGroup(stacFootprintGroup);
    if (!arg) return;
    if (Array.isArray(arg)) {
      addSingleStacFootprint(arg, kind);
    } else if (typeof arg === "object") {
      if (arg.sar) addSingleStacFootprint(arg.sar, "sar");
      if (arg.optical) addSingleStacFootprint(arg.optical, "optical");
    }
  }

  function setSummary(nextSummary) {
    summary = nextSummary || null;
    if (!summary) return;
    const frames = summary.frames || [];
    if (frames.length) {
      const latestIdx = frames.length - 1;
      ensureFrameTexture(frames[latestIdx]);
      if (latestIdx > 0) ensureFrameTexture(frames[latestIdx - 1]);
      for (let i = 0; i < latestIdx - 1; i++) ensureFrameTexture(frames[i]);
    }
    if (Array.isArray(summary.firms?.thermalPoints)) {
      allFirmsPoints = summary.firms.thermalPoints;
      rebuildFirmsCloud();
    }
  }

  function setOrbits(orbitsPayload) {
    const entries = Array.isArray(orbitsPayload?.entries) ? orbitsPayload.entries : [];
    while (spacecraftGroup.children.length) {
      const ch = spacecraftGroup.children.pop();
      if (ch.type === "Sprite") ch.material?.dispose?.();
      else {
        ch.geometry?.dispose?.();
        ch.material?.dispose?.();
      }
    }
    compiledSats = [];

    for (const entry of entries) {
      const rec = compileSatrec(entry.omm);
      if (!rec) continue;
      const meta = entry.meta;
      const tex = roleTextures[meta.role] || roleTextures.optical;
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(mat);
      const baseScale = meta.role === "station" ? 0.072 : meta.role === "geo" ? 0.062 : 0.056;
      sprite.scale.setScalar(baseScale);
      sprite.renderOrder = 14;
      sprite.userData = { satId: meta.id, noradId: meta.noradId };
      spacecraftGroup.add(sprite);

      let nadirLine = null;
      if (meta.role === "geo") {
        const lGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, 0, 0),
        ]);
        const lMat = new THREE.LineBasicMaterial({
          color: 0x9e7cff,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
        });
        nadirLine = new THREE.Line(lGeo, lMat);
        nadirLine.renderOrder = 7;
        spacecraftGroup.add(nadirLine);
      }

      compiledSats.push({
        meta,
        satrec: rec,
        sprite,
        baseScale,
        nadirLine,
        worldPos: new THREE.Vector3(),
        surfacePos: new THREE.Vector3(),
        lastState: null,
        transitionCacheAt: 0,
        transitionCache: null,
      });
    }
    lastTrackBuildAt = 0;
  }

  function setHoveredSatId(satId = null) {
    const next = satId || null;
    if (config.hoveredSatId === next) return;
    config.hoveredSatId = next;
    starlinkLayer.setHoveredId(
      typeof next === "string" && next.startsWith("starlink:") ? next : null,
    );
    lastTrackBuildAt = 0;
  }

  function setConfig(next = {}) {
    const prevThermalFilter = config.thermalFilter;
    const prevRoleFilter = config.roleFilter;
    config = { ...config, ...next };
    irCloudMat.uniforms.uShowTerminator.value = config.showTerminator ? 1.0 : 0.0;
    viirsMat.uniforms.uShowTerminator.value = config.showTerminator ? 1.0 : 0.0;
    starlinkLayer.setConfig({
      visible: Boolean(config.enabled && (config.mode === "starlink" || config.showStarlink)),
      filter: config.starlinkFilter || "all",
      showTrails: config.showStarlinkTrails !== false,
      showTrain: config.showStarlinkTrain !== false,
      showCone: config.showStarlinkCone !== false,
      showBeams: config.showStarlinkBeams !== false,
      showGateways: Boolean(config.showStarlinkGateways),
      showTerminator: config.showTerminator !== false,
      selectedId: config.selectedStarlinkId || null,
      selectedGatewayId: config.selectedGatewayId || null,
    });
    if (config.thermalFilter !== prevThermalFilter) {
      rebuildFirmsCloud();
    }
    if (config.roleFilter !== prevRoleFilter) {
      lastTrackBuildAt = 0;
    }
    if (config.enabled && (config.mode === "viirs-day" || config.mode === "viirs-night")) {
      ensureViirsTexture(config.mode, config.viirsDate);
    }
  }

  function roleMatches(meta) {
    return config.roleFilter === "all" || meta.role === config.roleFilter;
  }

  function rebuildOrbitTrackAndSwath(nowMs) {
    clearGroup(orbitsLineGroup);
    clearGroup(swathGroup);
    if (!compiledSats.length) return;

    const focusId = config.hoveredSatId || config.selectedSatId || "sat-s2c";
    const visibleLeo = compiledSats.filter((s) => s.meta.role !== "geo" && roleMatches(s.meta));
    const focused =
      compiledSats.find((s) => s.meta.id === focusId && roleMatches(s.meta)) ||
      visibleLeo[0] ||
      null;

    // Show gradient-fading 3D trajectory for focused satellite + up to 2 companion LEO sentinels in Orbits mode
    const targets = [];
    if (focused) targets.push({ item: focused, isPrimary: true });
    if (config.mode === "orbits" || config.roleFilter !== "all") {
      for (const s of visibleLeo) {
        if (s === focused) continue;
        targets.push({ item: s, isPrimary: false });
        if (targets.length >= 4) break;
      }
    } else {
      const partner = visibleLeo.find((s) => s !== focused && s.meta.role === "sar");
      if (partner) targets.push({ item: partner, isPrimary: false });
    }

    for (const { item, isPrimary } of targets) {
      if (config.showOrbits && item.meta.role !== "geo") {
        const trackPts = computeOrbitTrack(item.satrec, nowMs, {
          periodMin: item.meta.periodMin || 98,
          steps: 108,
        });
        if (trackPts.length >= 2) {
          const baseCol = new THREE.Color(item.meta.colorHex || "#38d9ff");
          const vecs = [];
          const colArr = [];
          for (let i = 0; i < trackPts.length; i++) {
            const [la, lo, al, prog] = trackPts[i];
            vecs.push(latLonToVec3(la, lo, orbitalRadiusFor(item.meta, al)));
            // Bright leading orbital arc ahead of spacecraft (prog >= 0.25), soft fading trail behind
            const weight =
              prog < 0.25
                ? 0.14 + (prog / 0.25) * 0.58
                : Math.max(0.18, 1.0 - ((prog - 0.25) / 0.75) * 0.72);
            const mult = isPrimary ? weight : weight * 0.45;
            colArr.push(baseCol.r * mult, baseCol.g * mult, baseCol.b * mult);
          }
          const geo = new THREE.BufferGeometry().setFromPoints(vecs);
          geo.setAttribute("color", new THREE.Float32BufferAttribute(colArr, 3));
          const mat = new THREE.LineBasicMaterial({
            vertexColors: true,
            transparent: true,
            opacity: isPrimary ? 0.88 : 0.44,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          });
          const line = new THREE.Line(geo, mat);
          line.renderOrder = 9;
          orbitsLineGroup.add(line);

          if (isPrimary) {
            const gVecs = trackPts.map(([la, lo]) =>
              latLonToVec3(la, lo, GLOBE_RADIUS * 1.0032),
            );
            const gGeo = new THREE.BufferGeometry().setFromPoints(gVecs);
            const gMat = new THREE.LineBasicMaterial({
              color: baseCol,
              transparent: true,
              opacity: 0.26,
              depthWrite: false,
            });
            const gLine = new THREE.Line(gGeo, gMat);
            gLine.renderOrder = 6;
            orbitsLineGroup.add(gLine);
          }
        }
      }

      if (config.showSwaths && item.lastState) {
        const st = item.lastState;
        const ring = computeFootprintRing(st.lat, st.lon, st.footprintRadiusKm, 56);
        const rVecs = ring.map(([la, lo]) => latLonToVec3(la, lo, GLOBE_RADIUS * 1.0038));
        const col = new THREE.Color(item.meta.colorHex || "#38d9ff");

        const rGeo = new THREE.BufferGeometry().setFromPoints(rVecs);
        const rMat = new THREE.LineBasicMaterial({
          color: col,
          transparent: true,
          opacity: isPrimary ? 0.78 : 0.34,
          depthWrite: false,
        });
        const rLine = new THREE.Line(rGeo, rMat);
        rLine.renderOrder = 10;
        swathGroup.add(rLine);

        if (isPrimary) {
          // Translucent volumetric sensor scan cone connecting spacecraft to Earth footprint
          const fanVerts = [];
          for (let i = 0; i < rVecs.length - 1; i++) {
            fanVerts.push(
              item.worldPos.x,
              item.worldPos.y,
              item.worldPos.z,
              rVecs[i].x,
              rVecs[i].y,
              rVecs[i].z,
              rVecs[i + 1].x,
              rVecs[i + 1].y,
              rVecs[i + 1].z,
            );
          }
          const fanGeo = new THREE.BufferGeometry();
          fanGeo.setAttribute("position", new THREE.Float32BufferAttribute(fanVerts, 3));
          const fanMat = new THREE.MeshBasicMaterial({
            color: col,
            transparent: true,
            opacity: 0.08,
            side: THREE.DoubleSide,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          });
          const fanMesh = new THREE.Mesh(fanGeo, fanMat);
          fanMesh.renderOrder = 8;
          swathGroup.add(fanMesh);

          // Crisp scan-cone wireframe ribs
          const conePts = [];
          for (let i = 0; i < rVecs.length - 1; i += 7) {
            conePts.push(item.worldPos.clone(), rVecs[i]);
          }
          const cGeo = new THREE.BufferGeometry().setFromPoints(conePts);
          const cMat = new THREE.LineBasicMaterial({
            color: col,
            transparent: true,
            opacity: 0.28,
            depthWrite: false,
          });
          const coneLines = new THREE.LineSegments(cGeo, cMat);
          coneLines.renderOrder = 9;
          swathGroup.add(coneLines);
        }
      }
    }
  }

  function displayTime() {
    if (!config.enabled || config.mode !== "clouds") return null;
    const frames = summary?.frames;
    if (!frames?.length) return null;
    const pos = Math.max(0, Math.min(frames.length-1, config.framePos ?? frames.length-1));
    const a=frames[Math.floor(pos)], b=frames[Math.ceil(pos)];
    if (!frameTextures.has(a.slotId)) return null;
    const msA=Date.parse(a.validUtcIso), msB=Date.parse(b.validUtcIso);
    if (!Number.isFinite(msA)) return null;
    return frameTextures.has(b.slotId) && Number.isFinite(msB)
      ? msA + (msB-msA)*(pos-Math.floor(pos)) : msA;
  }

  function update({ dt = 0.016, elapsed = 0, closeZoom = 0, camDist = 3.0 }) {
    const targetOp = config.enabled ? 1.0 : 0.0;
    const ease = 1 - Math.exp(-7.5 * dt);
    currentOpacity += (targetOp - currentOpacity) * ease;
    if (Math.abs(targetOp - currentOpacity) < 0.004) currentOpacity = targetOp;

    satGroup.visible = currentOpacity > 0.005 || stacFootprintGroup.children.length > 0;
    if (!satGroup.visible) return;

    // 1. Live 10m Calibrated IR Cloud Motion Shell
    const wantClouds = config.enabled && config.mode === "clouds";
    irCloudMesh.visible = wantClouds && currentOpacity > 0.005;
    let hasIrFrames = false;
    const frameSlotMs = displayTime();
    if (wantClouds) {
      const frames = summary?.frames || [];
      if (frames.length) {
        const clampedPos = Math.max(0, Math.min(frames.length - 1, config.framePos ?? frames.length - 1));
        const idxA = Math.floor(clampedPos);
        const idxB = Math.min(frames.length - 1, idxA + 1);
        const frac = clampedPos - idxA;
        const fA = frames[idxA];
        const fB = frames[idxB];
        const tA = frameTextures.get(fA?.slotId) || null;
        const tB = frameTextures.get(fB?.slotId) || tA;
        if (tA) {
          irCloudMat.uniforms.uFrameA.value = tA;
          irCloudMat.uniforms.uFrameB.value = tB || tA;
          irCloudMat.uniforms.uBlend.value = tB && tB !== tA ? frac : 0.0;
          hasIrFrames = true;
        }
      }
    }
    const sub = subsolarLatLon(frameSlotMs ?? Date.now());
    const sunVec = latLonToVec3(sub.lat, sub.lon, 1.0).normalize();
    irCloudMat.uniforms.uRealSunDir.value.copy(sunVec);
    irCloudMat.uniforms.uHasFrames.value = hasIrFrames ? 1.0 : 0.0;
    irCloudMat.uniforms.uOpacity.value = currentOpacity;
    irCloudMat.uniforms.uCloseZoom.value = closeZoom;

    // 2. Unified Single-Sensor 2K VIIRS Daily True Color / Night Lights DNB Shell
    const wantViirs =
      config.enabled && (config.mode === "viirs-day" || config.mode === "viirs-night");
    viirsMesh.visible = wantViirs && currentOpacity > 0.005;
    if (wantViirs) {
      const tex = ensureViirsTexture(config.mode, config.viirsDate);
      if (tex) {
        viirsMat.uniforms.uMap.value = tex;
        viirsMat.uniforms.uHasMap.value = 1.0;
      } else {
        viirsMat.uniforms.uHasMap.value = 0.0;
      }
      viirsMat.uniforms.uIsNightDnb.value = config.mode === "viirs-night" ? 1.0 : 0.0;
      viirsMat.uniforms.uOpacity.value = currentOpacity;
      viirsMat.uniforms.uTileDim.value = closeZoom;
      viirsMat.uniforms.uRealSunDir.value.copy(sunVec);
    }

    // 3. FIRMS 375m Thermal Pulse Cloud
    const wantThermal = config.enabled && (config.mode === "thermal" || config.showThermal);
    const targetFirmsOp = wantThermal ? (config.mode === "thermal" ? 1.0 : 0.68) : 0.0;
    currentFirmsOpacity += (targetFirmsOp - currentFirmsOpacity) * ease;
    firmsGroup.visible = currentFirmsOpacity > 0.01 && Boolean(firmsMesh);
    firmsMat.uniforms.uOpacity.value = currentFirmsOpacity * currentOpacity;
    if (!reducedMotion) firmsMat.uniforms.uTime.value = elapsed;

    // 4. 60fps SGP4 Curated Constellation Propagation
    const nowMs = Date.now();
    const showSpacecraft = config.enabled && (config.showOrbits || config.mode === "orbits");
    spacecraftGroup.visible = showSpacecraft && currentOpacity > 0.01;
    orbitsLineGroup.visible = config.enabled && config.showOrbits && currentOpacity > 0.01;
    swathGroup.visible =
      config.enabled && config.showSwaths && showSpacecraft && currentOpacity > 0.01;

    // 4b. GPU-Batched 60fps Starlink Constellation, Trails, Traces, Overhead Beams & Gateways
    starlinkLayer.update({
      dt,
      elapsed,
      closeZoom,
      sunVec,
      parentOpacity: currentOpacity,
    });

    const zoomScale = THREE.MathUtils.clamp((camDist - 0.85) / 2.2, 0.34, 1.12);
    const satStates = [];

    for (const item of compiledSats) {
      const visibleRole = roleMatches(item.meta);
      const st = propagateSatellite(item.satrec, item.meta, nowMs);
      if (!st) continue;
      if (!item.transitionCache || nowMs - item.transitionCacheAt > 45_000) {
        item.transitionCache =
          item.meta.role !== "geo" ? computeNextLightingTransition(item.satrec, nowMs) : null;
        item.transitionCacheAt = nowMs;
      }
      const enriched = { ...st, nextTransition: item.transitionCache };
      item.lastState = enriched;
      satStates.push(enriched);

      item.sprite.visible = visibleRole;
      if (item.nadirLine) item.nadirLine.visible = visibleRole;
      if (!visibleRole) continue;

      const r = orbitalRadiusFor(item.meta, st.altKm);
      const pos = latLonToVec3(st.lat, st.lon, r);
      const surf = latLonToVec3(st.lat, st.lon, GLOBE_RADIUS * 1.002);
      item.worldPos.copy(pos);
      item.surfacePos.copy(surf);
      item.sprite.position.copy(pos);

      const isFocused = item.meta.id === config.selectedSatId || item.meta.id === config.hoveredSatId;
      const pulse = isFocused && !reducedMotion ? 1.0 + 0.1 * Math.sin(elapsed * 3.4) : 1.0;
      item.sprite.scale.setScalar(item.baseScale * zoomScale * (isFocused ? 1.38 : 1.0) * pulse);
      item.sprite.material.opacity = currentOpacity * (isFocused ? 1.0 : 0.88);

      if (item.nadirLine) {
        const attr = item.nadirLine.geometry.attributes.position;
        attr.setXYZ(0, pos.x, pos.y, pos.z);
        attr.setXYZ(1, surf.x, surf.y, surf.z);
        attr.needsUpdate = true;
        item.nadirLine.material.opacity = currentOpacity * (isFocused ? 0.54 : 0.18);
      }
    }

    const focusId = config.hoveredSatId || config.selectedSatId || "sat-s2c";
    const trackSig = `${focusId}|${config.roleFilter}|${config.mode}|${config.showOrbits}|${config.showSwaths}`;
    if (compiledSats.length && (nowMs - lastTrackBuildAt > 2500 || trackSig !== lastTrackSig)) {
      rebuildOrbitTrackAndSwath(nowMs);
      lastTrackBuildAt = nowMs;
      lastTrackSig = trackSig;
    }

    lastTelemetry = {
      satellites: satStates,
      activeCount: satStates.filter((s) => roleMatches(s)).length,
      totalCount: satStates.length,
      starlink: starlinkLayer.getTelemetry(),
    };
  }

  function pickAtScreen(clientX, clientY, rect, projectToScreen) {
    if (!config.enabled || currentOpacity < 0.25) return null;
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    let best = null;
    let bestD = 22;

    if (config.showOrbits || config.mode === "orbits") {
      for (const item of compiledSats) {
        if (!item.lastState || !roleMatches(item.meta)) continue;
        const proj = projectToScreen(item.worldPos, rect, { alreadyLifted: true });
        if (!proj || proj.facing < -0.15) continue;
        const d = Math.hypot(proj.screenX - lx, proj.screenY - ly);
        if (d < bestD) {
          bestD = d;
          best = {
            kind: "satellite",
            id: item.meta.id,
            type: "satellite",
            intType: item.meta.role === "sar" ? "MASINT" : "SATELLITE",
            severity: item.meta.role === "sar" ? "elevated" : "normal",
            name: item.meta.name,
            shortName: item.meta.shortName,
            lat: item.lastState.lat,
            lon: item.lastState.lon,
            data: item.lastState,
            screenX: proj.screenX,
            screenY: proj.screenY,
          };
        }
      }
    }

    if (!best && (config.mode === "starlink" || config.showStarlink)) {
      best = starlinkLayer.pickAtScreen(clientX, clientY, rect, projectToScreen);
    }

    if (!best && firmsGroup.visible && firmsPointsData.length) {
      let bestThermalD = 14;
      for (const p of firmsPointsData) {
        const proj = projectToScreen(p.pos, rect, { alreadyLifted: true });
        if (!proj || proj.facing < 0.12) continue;
        const d = Math.hypot(proj.screenX - lx, proj.screenY - ly);
        if (d < bestThermalD) {
          bestThermalD = d;
          best = {
            kind: "thermal",
            id: p.id,
            type: "firms-thermal",
            intType: "GEOINT",
            severity: p.severity,
            name: p.nearHub
              ? `Thermal Anomaly · ${p.nearHub.name}`
              : `VIIRS 375m Thermal · ${p.region}`,
            shortName: p.nearHub ? `${p.nearHub.name} · ${p.maxFrp}MW` : `${p.maxFrp}MW`,
            lat: p.lat,
            lon: p.lon,
            data: p,
            screenX: proj.screenX,
            screenY: proj.screenY,
          };
        }
      }
    }

    return best;
  }

  function getProjectedLabels(rect, projectToScreen) {
    if (!config.enabled || currentOpacity < 0.3) return [];
    const out = [];
    if (spacecraftGroup.visible) {
      for (const item of compiledSats) {
        if (!item.lastState || !roleMatches(item.meta)) continue;
        const isKey =
          item.meta.id === config.selectedSatId ||
          item.meta.id === config.hoveredSatId ||
          config.roleFilter !== "all" ||
          config.mode === "orbits" ||
          item.meta.role === "sar" ||
          item.meta.id === "sat-s2c" ||
          item.meta.id === "sat-noaa21" ||
          item.meta.id === "sat-iss";
        if (!isKey) continue;
        const proj = projectToScreen(item.worldPos, rect, { alreadyLifted: true });
        if (!proj || proj.facing < 0.12) continue;
        out.push({
          id: item.meta.id,
          shortName: item.meta.shortName,
          role: item.meta.role,
          sunlight: item.lastState.sunlight?.phase || "daylight",
          altKm: Math.round(item.lastState.altKm),
          screenX: proj.screenX,
          screenY: proj.screenY,
          isSelected: item.meta.id === config.selectedSatId,
        });
        if (out.length >= 9) break;
      }
    }
    if (config.mode === "starlink" || config.showStarlink) {
      out.push(...starlinkLayer.getProjectedLabels(rect, projectToScreen));
    }
    return out;
  }

  function getSatPosition(satId) {
    if (typeof satId === "string" && (satId.startsWith("starlink:") || satId.startsWith("gw-"))) {
      return starlinkLayer.getStarlinkPosition(satId);
    }
    const item = compiledSats.find((s) => s.meta.id === satId);
    if (!item?.lastState) return null;
    return {
      lat: item.lastState.lat,
      lon: item.lastState.lon,
      altKm: item.lastState.altKm,
      worldPos: item.worldPos,
    };
  }

  function predictPassesAt(lat, lon) {
    return predictNextPasses(compiledSats, lat, lon, Date.now(), {
      horizonHours: 16,
      maxPasses: 5,
    });
  }

  function destroy() {
    for (const tex of frameTextures.values()) tex.dispose();
    frameTextures.clear();
    for (const tex of viirsTexCache.values()) tex.dispose();
    viirsTexCache.clear();
    blankTex.dispose();
    for (const tex of Object.values(roleTextures)) tex.dispose();
    clearGroup(orbitsLineGroup);
    clearGroup(swathGroup);
    clearGroup(stacFootprintGroup);
    if (firmsMesh) {
      firmsGroup.remove(firmsMesh);
      firmsMesh.geometry.dispose();
      firmsMesh = null;
    }
    firmsMat.dispose();
    while (spacecraftGroup.children.length) {
      const ch = spacecraftGroup.children.pop();
      ch.geometry?.dispose?.();
      ch.material?.dispose?.();
    }
    irCloudGeo.dispose();
    irCloudMat.dispose();
    viirsGeo.dispose();
    viirsMat.dispose();
    starlinkLayer.destroy();
    scene.remove(satGroup);
  }

  return {
    setSummary,
    setOrbits,
    setStarlinkPayload: (payload) => starlinkLayer.setPayload(payload),
    setStarlinkGroundTarget: (target) => starlinkLayer.setGroundTarget(target),
    searchStarlinks: (q, opts) => starlinkLayer.searchStarlinks(q, opts),
    getStarlinkTelemetry: () => starlinkLayer.getTelemetry(),
    setConfig,
    setHoveredSatId,
    setStacFootprint,
    update,
    pickAtScreen,
    getProjectedLabels,
    getSatPosition,
    displayTime,
    getTelemetry: () => lastTelemetry,
    predictPassesAt,
    isActive: () => config.enabled,
    destroy,
  };
}
