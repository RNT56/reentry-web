// Live 3D Orbital Satellite & Global GeoColor Stream Layer for Three.js Globe:
// - 2K 5-Satellite Live GeoColor Spherical Shell with GPU smooth crossfade across 2-hour 10m loops
// - Real-time astronomical Day/Night Solar Terminator + 5-min EUMETSAT MTG-I1 Space Lightning overlay
// - 60fps Client-Side SGP4 Orbital Constellation (ISS, Tiangong, GOES-19/18, MTG-I1, Meteosat-9,
//   Himawari-9, NOAA-21/20, Sentinel-2A/B/C, Sentinel-1A/C, Landsat-8/9, NISAR)
// - 3D Orbital Track Ribbons, Nadir Geostationary Beams, Sensor Swath / Camera FOV Cones
// - GPU-Pulsing NASA FIRMS VIIRS 375m Thermal & Fire Anomaly Cloud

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

// 2K Live Global GeoColor + Day/Night Terminator + 5-Min MTG Lightning Fragment Shader
function createGeoColorMaterial(blankTex, overlayUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uFrameA: { value: blankTex },
      uFrameB: { value: blankTex },
      uLightning: { value: blankTex },
      uBlend: { value: 0.0 },
      uOpacity: { value: 0.0 },
      uHasGeoColor: { value: 0.0 },
      uHasLightning: { value: 0.0 },
      uShowLightning: { value: 1.0 },
      uShowTerminator: { value: 1.0 },
      uTileDim: { value: 0.0 }, // dims GeoColor gently when high-res 375m VIIRS zoom tiles take over
      uRealSunDir: { value: new THREE.Vector3(0.0, 0.0, 1.0) },
      uTime: { value: 0.0 },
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
        vec3 lifted = mix(position, liftByTerrainDem(position), 0.35);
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
      uniform sampler2D uLightning;
      uniform float uBlend;
      uniform float uOpacity;
      uniform float uHasGeoColor;
      uniform float uHasLightning;
      uniform float uShowLightning;
      uniform float uShowTerminator;
      uniform float uTileDim;
      uniform vec3 uRealSunDir;
      uniform float uTime;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;

      ${OVERLAY_HORIZON_GLSL}

      void main() {
        if (uOpacity <= 0.005) discard;
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.01) discard;

        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDirWorld);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        if (ndotv < 0.01) discard;

        vec3 col = vec3(0.0);
        float alpha = 0.0;

        if (uHasGeoColor > 0.5) {
          vec3 a = texture2D(uFrameA, vUv).rgb;
          vec3 b = texture2D(uFrameB, vUv).rgb;
          col = uBlend > 0.001 ? mix(a, b, uBlend) : a;

          // Preserve crisp orbital curvature & subtle atmospheric limb refraction
          float volume = mix(0.84, 1.06, pow(ndotv, 0.42));
          col *= volume;

          if (uShowTerminator > 0.5) {
            float sunDot = dot(N, normalize(uRealSunDir));
            float duskBand = exp(-pow((sunDot + 0.01) / 0.065, 2.0));
            float nightTint = smoothstep(0.04, -0.22, sunDot);
            col = mix(col, col * vec3(0.76, 0.84, 1.08), nightTint * 0.35);
            col += vec3(1.0, 0.52, 0.20) * duskBand * 0.24;
          }

          // Grazing sapphire atmosphere rim
          float rim = pow(1.0 - ndotv, 4.4);
          col += vec3(0.18, 0.46, 0.88) * rim * 0.42;

          alpha = (1.0 - uTileDim * 0.78) * 0.94 * uOpacity * vis;
        }

        // Overlay 5-min EUMETSAT MTG-I1 Space Lightning flashes (strict alpha gate prevents white background leak!)
        if (uHasLightning > 0.5 && uShowLightning > 0.5) {
          vec4 lt = texture2D(uLightning, vUv);
          float flashStrength = lt.a;
          if (flashStrength > 0.18) {
            float shimmer = 0.72 + 0.28 * sin(uTime * 7.5 + vUv.x * 240.0 + vUv.y * 120.0);
            vec3 boltCol = mix(vec3(0.32, 0.88, 1.0), vec3(1.0, 0.96, 0.72), smoothstep(0.35, 0.88, flashStrength));
            float ltAlpha = clamp(flashStrength * shimmer * 0.92 * uOpacity * vis, 0.0, 0.95);
            col = mix(col, boltCol, ltAlpha);
            alpha = max(alpha, ltAlpha);
          }
        }

        if (alpha <= 0.008) discard;
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), clamp(alpha, 0.0, 0.96));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
}

// GPU-Pulsing NASA FIRMS 375m Thermal & Fire Anomaly Cloud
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
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying vec3 vWorldPos;
      varying float vPulse;
      void main() {
        vColor = aColor;
        vPulse = 0.72 + 0.28 * sin(uTime * 3.4 + aPhase);
        vec3 lifted = liftByTerrainDem(position);
        vec4 wp = modelMatrix * vec4(lifted, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        float distScale = clamp(1.65 / max(0.42, -mv.z), 0.62, 1.38);
        gl_PointSize = aSize * uPixelRatio * distScale * (0.92 + 0.14 * vPulse);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec3 vColor;
      varying vec3 vWorldPos;
      varying float vPulse;
      ${OVERLAY_HORIZON_GLSL}
      void main() {
        if (uOpacity <= 0.01) discard;
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.02) discard;
        vec2 p = gl_PointCoord - vec2(0.5);
        float d = length(p);
        if (d > 0.5) discard;
        float core = exp(-d * d * 32.0);
        float halo = exp(-d * d * 9.5) * 0.44;
        vec3 col = mix(vColor, vec3(1.0, 0.95, 0.78), core * 0.65);
        float alpha = clamp((core + halo) * vPulse * uOpacity * vis * 0.88, 0.0, 0.92);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}

// Glowing 3D Spacecraft Sprite Texture (procedural crisp diamond/crosshair reticle)
function buildSpacecraftSpriteTexture(hexColor, isFlagship = false) {
  const size = 96;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  const cx = size / 2;
  const cy = size / 2;

  const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, cx * 0.92);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.22, hexColor);
  grad.addColorStop(0.55, `${hexColor}55`);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle solar-panel wings + orbital ring for instant spacecraft silhouette recognition
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = isFlagship ? 2.4 : 1.7;
  ctx.beginPath();
  ctx.arc(cx, cy, isFlagship ? 15 : 10, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = hexColor;
  ctx.lineWidth = isFlagship ? 3.2 : 2.2;
  ctx.beginPath();
  ctx.moveTo(cx - (isFlagship ? 30 : 20), cy);
  ctx.lineTo(cx - (isFlagship ? 16 : 11), cy);
  ctx.moveTo(cx + (isFlagship ? 16 : 11), cy);
  ctx.lineTo(cx + (isFlagship ? 30 : 20), cy);
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(cx, cy, isFlagship ? 4.8 : 3.4, 0, Math.PI * 2);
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

  // 1. Live GeoColor + Lightning 2K Spherical Shell
  const geoColorGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.0016, 96, 64);
  const geoColorMat = createGeoColorMaterial(blankTex, overlayUniforms);
  const geoColorMesh = new THREE.Mesh(geoColorGeo, geoColorMat);
  geoColorMesh.renderOrder = 2;
  satGroup.add(geoColorMesh);

  // 2. Dynamic Groups for 3D Orbits, Spacecraft, Swaths, GEO Nadir Beams, and FIRMS Thermal Cloud
  const spacecraftGroup = new THREE.Group();
  const orbitsLineGroup = new THREE.Group();
  const swathGroup = new THREE.Group();
  const firmsGroup = new THREE.Group();
  satGroup.add(orbitsLineGroup, swathGroup, firmsGroup, spacecraftGroup);

  // Sprite textures cached by role
  const roleTextures = {
    video: buildSpacecraftSpriteTexture(ROLE_META.video.color, true),
    geo: buildSpacecraftSpriteTexture(ROLE_META.geo.color, false),
    optical: buildSpacecraftSpriteTexture(ROLE_META.optical.color, false),
    sar: buildSpacecraftSpriteTexture(ROLE_META.sar.color, false),
  };

  let config = {
    enabled: false,
    mode: "geocolor", // "geocolor" | "viirs-day" | "thermal" | "viirs-night" | "orbits"
    showOrbits: true,
    showSwaths: true,
    showTerminator: true,
    showLightning: true,
    showThermal: true,
    framePos: 0, // 0..(frames.length-1) floating point for smooth GPU loop crossfade
    selectedSatId: "sat-iss",
    hoveredSatId: null,
  };

  let summary = null;
  let frameTextures = new Map(); // slotId -> THREE.Texture
  let loadingSlots = new Set();
  let lightningTex = null;
  let loadedLightningUrl = null;
  let currentOpacity = 0;
  let currentFirmsOpacity = 0;

  let compiledSats = []; // [{ meta, satrec, sprite, worldPos, lastState, nadirLine }]
  let lastTrackBuildAt = 0;
  let lastTrackSatId = null;
  let lastIssTransitionAt = 0;
  let cachedIssTransition = null;
  let lastTelemetry = {
    iss: null,
    satellites: [],
    activeCount: 0,
  };

  // FIRMS Thermal Cloud state
  let firmsMesh = null;
  let firmsMat = createFirmsPointMaterial(overlayUniforms);
  let firmsPointsData = []; // [{ ...pt, pos: THREE.Vector3 }]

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
    const clampedAlt = Math.max(280, Math.min(2400, Number(altKm) || 420));
    return GLOBE_RADIUS + 0.045 + (clampedAlt / 6371) * 0.58;
  }

  function ensureFrameTexture(frame) {
    if (!frame?.slotId || !frame?.url) return;
    if (frameTextures.has(frame.slotId) || loadingSlots.has(frame.slotId)) return;
    loadingSlots.add(frame.slotId);
    loadTextureUrl(frame.url, { srgb: true }).then((tex) => {
      loadingSlots.delete(frame.slotId);
      if (!tex) return;
      frameTextures.set(frame.slotId, tex);
      // Prune textures outside active summary window
      const validIds = new Set((summary?.frames || []).map((f) => f.slotId));
      for (const [k, oldTex] of frameTextures) {
        if (!validIds.has(k)) {
          oldTex.dispose();
          frameTextures.delete(k);
        }
      }
    });
  }

  function ensureLightningTexture(url) {
    if (!url || url === loadedLightningUrl) return;
    loadedLightningUrl = url;
    loadTextureUrl(url, { srgb: true }).then((tex) => {
      if (!tex) return;
      lightningTex?.dispose?.();
      lightningTex = tex;
      geoColorMat.uniforms.uLightning.value = tex;
      geoColorMat.uniforms.uHasLightning.value = 1.0;
    });
  }

  function rebuildFirmsCloud(points = []) {
    if (firmsMesh) {
      firmsGroup.remove(firmsMesh);
      firmsMesh.geometry.dispose();
      firmsMesh = null;
    }
    firmsPointsData = [];
    if (!Array.isArray(points) || !points.length) return;

    const count = points.length;
    const pos = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const p = points[i];
      const v = latLonToVec3(p.lat, p.lon, GLOBE_RADIUS * 1.0035);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;

      const isConflict = p.kind === "conflict-thermal";
      const isIndustrial = p.kind === "industrial-flare" || p.kind === "mine-thermal";
      tmpCol.setHex(
        isConflict ? 0xff3b2f : isIndustrial ? 0xffb84d : p.severity === "critical" ? 0xff5a26 : 0xff8a30,
      );
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;

      const baseSz = isConflict ? 7.8 : isIndustrial ? 6.2 : 4.8;
      sizes[i] = baseSz + Math.min(5.2, Math.log1p(p.maxFrp || 5) * 1.05);
      phases[i] = (i * 1.618) % 6.283;
      firmsPointsData.push({ ...p, pos: v });
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    firmsMesh = new THREE.Points(geo, firmsMat);
    firmsMesh.renderOrder = 8;
    firmsMesh.frustumCulled = false;
    firmsGroup.add(firmsMesh);
  }

  function setSummary(nextSummary) {
    summary = nextSummary || null;
    if (!summary) return;
    const frames = summary.frames || [];
    if (frames.length) {
      // Load newest + neighboring frames immediately, rest lazily
      const latestIdx = frames.length - 1;
      ensureFrameTexture(frames[latestIdx]);
      if (latestIdx > 0) ensureFrameTexture(frames[latestIdx - 1]);
      for (let i = 0; i < latestIdx - 1; i++) {
        ensureFrameTexture(frames[i]);
      }
    }
    if (summary.hasLightning && summary.lightningUrl) {
      ensureLightningTexture(summary.lightningUrl);
    }
    if (Array.isArray(summary.firms?.thermalPoints)) {
      rebuildFirmsCloud(summary.firms.thermalPoints);
    }
  }

  function setOrbits(orbitsPayload) {
    const entries = Array.isArray(orbitsPayload?.entries) ? orbitsPayload.entries : [];
    // Dispose previous sprites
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
      const baseScale = meta.hasLiveVideo ? 0.088 : meta.role === "geo" ? 0.068 : 0.056;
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
          opacity: 0.24,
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
      });
    }
    lastTrackBuildAt = 0;
  }

  function setConfig(next = {}) {
    config = { ...config, ...next };
    geoColorMat.uniforms.uShowTerminator.value = config.showTerminator ? 1.0 : 0.0;
    geoColorMat.uniforms.uShowLightning.value = config.showLightning ? 1.0 : 0.0;
  }

  function rebuildOrbitTrackAndSwath(nowMs) {
    clearGroup(orbitsLineGroup);
    clearGroup(swathGroup);
    if (!compiledSats.length) return;

    const focusId = config.hoveredSatId || config.selectedSatId || "sat-iss";
    const targets = [];
    const issItem = compiledSats.find((s) => s.meta.id === "sat-iss");
    if (issItem) targets.push({ item: issItem, isPrimary: focusId === "sat-iss" });
    const focused = compiledSats.find((s) => s.meta.id === focusId);
    if (focused && focused !== issItem) {
      targets.push({ item: focused, isPrimary: true });
    }

    for (const { item, isPrimary } of targets) {
      if (config.showOrbits && item.meta.role !== "geo") {
        const trackPts = computeOrbitTrack(item.satrec, nowMs, {
          periodMin: item.meta.periodMin || 95,
          steps: 108,
        });
        if (trackPts.length >= 2) {
          const vecs = trackPts.map(([la, lo, al]) =>
            latLonToVec3(la, lo, orbitalRadiusFor(item.meta, al)),
          );
          const geo = new THREE.BufferGeometry().setFromPoints(vecs);
          const col = new THREE.Color(item.meta.colorHex || "#4de8b4");
          const mat = new THREE.LineBasicMaterial({
            color: col,
            transparent: true,
            opacity: isPrimary ? 0.72 : 0.36,
            depthWrite: false,
          });
          const line = new THREE.Line(geo, mat);
          line.renderOrder = 9;
          orbitsLineGroup.add(line);

          // Subtle ground-track projection directly on Earth surface
          const gVecs = trackPts.map(([la, lo]) =>
            latLonToVec3(la, lo, GLOBE_RADIUS * 1.003),
          );
          const gGeo = new THREE.BufferGeometry().setFromPoints(gVecs);
          const gMat = new THREE.LineBasicMaterial({
            color: col,
            transparent: true,
            opacity: isPrimary ? 0.28 : 0.14,
            depthWrite: false,
          });
          const gLine = new THREE.Line(gGeo, gMat);
          gLine.renderOrder = 6;
          orbitsLineGroup.add(gLine);
        }
      }

      if (config.showSwaths && item.lastState) {
        const st = item.lastState;
        const ring = computeFootprintRing(st.lat, st.lon, st.footprintRadiusKm, 56);
        const rVecs = ring.map(([la, lo]) => latLonToVec3(la, lo, GLOBE_RADIUS * 1.0038));
        const col = new THREE.Color(item.meta.colorHex || "#4de8b4");

        // Ground footprint perimeter circle
        const rGeo = new THREE.BufferGeometry().setFromPoints(rVecs);
        const rMat = new THREE.LineBasicMaterial({
          color: col,
          transparent: true,
          opacity: isPrimary ? 0.68 : 0.34,
          depthWrite: false,
        });
        const rLine = new THREE.Line(rGeo, rMat);
        rLine.renderOrder = 10;
        swathGroup.add(rLine);

        // Translucent 3D sensor field-of-view cone ribs from spacecraft down to Earth footprint
        const conePts = [];
        for (let i = 0; i < rVecs.length - 1; i += 7) {
          conePts.push(item.worldPos.clone(), rVecs[i]);
        }
        const cGeo = new THREE.BufferGeometry().setFromPoints(conePts);
        const cMat = new THREE.LineBasicMaterial({
          color: col,
          transparent: true,
          opacity: isPrimary ? 0.24 : 0.12,
          depthWrite: false,
        });
        const coneLines = new THREE.LineSegments(cGeo, cMat);
        coneLines.renderOrder = 9;
        swathGroup.add(coneLines);
      }
    }
  }

  function update({ dt = 0.016, elapsed = 0, closeZoom = 0, camDist = 3.0 }) {
    const targetOp = config.enabled ? 1.0 : 0.0;
    const ease = 1 - Math.exp(-7.5 * dt);
    currentOpacity += (targetOp - currentOpacity) * ease;
    if (Math.abs(targetOp - currentOpacity) < 0.004) currentOpacity = targetOp;

    satGroup.visible = currentOpacity > 0.005;
    if (!satGroup.visible) return;

    // 1. Update Live GeoColor Frame Crossfade & Astronomical Sun
    const showGeoShell =
      config.mode === "geocolor" ||
      config.mode === "viirs-day" ||
      config.mode === "viirs-night" ||
      (config.showLightning && Boolean(lightningTex));
    geoColorMesh.visible = showGeoShell;

    const frames = summary?.frames || [];
    let hasGeo = false;
    let frameSlotMs = Date.now();
    if (config.mode === "geocolor" && frames.length) {
      const clampedPos = Math.max(0, Math.min(frames.length - 1, config.framePos ?? frames.length - 1));
      const idxA = Math.floor(clampedPos);
      const idxB = Math.min(frames.length - 1, idxA + 1);
      const frac = clampedPos - idxA;

      const fA = frames[idxA];
      const fB = frames[idxB];
      const tA = frameTextures.get(fA?.slotId) || null;
      const tB = frameTextures.get(fB?.slotId) || tA;
      if (tA) {
        geoColorMat.uniforms.uFrameA.value = tA;
        geoColorMat.uniforms.uFrameB.value = tB || tA;
        geoColorMat.uniforms.uBlend.value = tB && tB !== tA ? frac : 0.0;
        hasGeo = true;
      }
      if (fA?.validUtcIso) {
        const msA = Date.parse(fA.validUtcIso);
        const msB = fB?.validUtcIso ? Date.parse(fB.validUtcIso) : msA;
        if (Number.isFinite(msA)) {
          frameSlotMs = msA + (Number.isFinite(msB) ? (msB - msA) * frac : 0);
        }
      }
    }

    const sub = subsolarLatLon(frameSlotMs);
    const sunVec = latLonToVec3(sub.lat, sub.lon, 1.0).normalize();
    geoColorMat.uniforms.uRealSunDir.value.copy(sunVec);
    geoColorMat.uniforms.uHasGeoColor.value = hasGeo ? 1.0 : 0.0;
    geoColorMat.uniforms.uOpacity.value = currentOpacity;
    geoColorMat.uniforms.uTileDim.value =
      config.mode === "viirs-day" || config.mode === "viirs-night" ? 1.0 : closeZoom * 0.35;
    if (!reducedMotion) {
      geoColorMat.uniforms.uTime.value = elapsed;
    }

    // 2. Update FIRMS Thermal Pulse Cloud
    const wantThermal =
      config.enabled && (config.mode === "thermal" || config.showThermal);
    const targetFirmsOp = wantThermal ? (config.mode === "thermal" ? 1.0 : 0.72) : 0.0;
    currentFirmsOpacity += (targetFirmsOp - currentFirmsOpacity) * ease;
    firmsGroup.visible = currentFirmsOpacity > 0.01 && Boolean(firmsMesh);
    firmsMat.uniforms.uOpacity.value = currentFirmsOpacity * currentOpacity;
    if (!reducedMotion) firmsMat.uniforms.uTime.value = elapsed;

    // 3. Propagate all ~19 Curated Satellites live via SGP4 at 60fps
    const nowMs = Date.now();
    const showSpacecraft = config.showOrbits || config.mode === "orbits";
    spacecraftGroup.visible = showSpacecraft;
    orbitsLineGroup.visible = config.showOrbits;
    swathGroup.visible = config.showSwaths;

    const zoomScale = THREE.MathUtils.clamp((camDist - 0.85) / 2.2, 0.36, 1.18);
    const satStates = [];
    let issState = null;

    for (const item of compiledSats) {
      const st = propagateSatellite(item.satrec, item.meta, nowMs);
      if (!st) continue;
      item.lastState = st;
      const r = orbitalRadiusFor(item.meta, st.altKm);
      const pos = latLonToVec3(st.lat, st.lon, r);
      const surf = latLonToVec3(st.lat, st.lon, GLOBE_RADIUS * 1.002);
      item.worldPos.copy(pos);
      item.surfacePos.copy(surf);
      item.sprite.position.copy(pos);

      const isFocused = item.meta.id === config.selectedSatId || item.meta.id === config.hoveredSatId;
      const pulse = item.meta.hasLiveVideo && !reducedMotion ? 1.0 + 0.12 * Math.sin(elapsed * 3.2) : 1.0;
      item.sprite.scale.setScalar(item.baseScale * zoomScale * (isFocused ? 1.38 : 1.0) * pulse);
      item.sprite.material.opacity = currentOpacity * (isFocused ? 1.0 : 0.9);

      if (item.nadirLine) {
        const attr = item.nadirLine.geometry.attributes.position;
        attr.setXYZ(0, pos.x, pos.y, pos.z);
        attr.setXYZ(1, surf.x, surf.y, surf.z);
        attr.needsUpdate = true;
        item.nadirLine.material.opacity = currentOpacity * (isFocused ? 0.55 : 0.2);
      }

      if (item.meta.id === "sat-iss") {
        if (!cachedIssTransition || nowMs - lastIssTransitionAt > 30_000) {
          cachedIssTransition = computeNextLightingTransition(item.satrec, nowMs);
          lastIssTransitionAt = nowMs;
        }
        issState = { ...st, nextTransition: cachedIssTransition };
      }
      satStates.push(st);
    }

    // Refresh orbital track polyline & swath cone every 2.5s or when focused sat changes
    const focusId = config.hoveredSatId || config.selectedSatId || "sat-iss";
    if (
      compiledSats.length &&
      (nowMs - lastTrackBuildAt > 2500 || focusId !== lastTrackSatId)
    ) {
      rebuildOrbitTrackAndSwath(nowMs);
      lastTrackBuildAt = nowMs;
      lastTrackSatId = focusId;
    }

    lastTelemetry = {
      iss: issState,
      satellites: satStates,
      activeCount: satStates.length,
    };
  }

  // Screen-space pick for 3D satellites & FIRMS thermal hotspots
  function pickAtScreen(clientX, clientY, rect, projectToScreen) {
    if (!config.enabled || currentOpacity < 0.25) return null;
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    let best = null;
    let bestD = 22;

    if (config.showOrbits || config.mode === "orbits") {
      for (const item of compiledSats) {
        if (!item.lastState) continue;
        const proj = projectToScreen(item.worldPos, rect, { alreadyLifted: true });
        if (!proj || proj.facing < -0.15) continue;
        const d = Math.hypot(proj.screenX - lx, proj.screenY - ly);
        if (d < bestD) {
          bestD = d;
          best = {
            kind: "satellite",
            id: item.meta.id,
            type: "satellite",
            intType: item.meta.role === "sar" ? "MASINT" : "GEOINT",
            severity: item.meta.hasLiveVideo ? "elevated" : "normal",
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
    if (!config.enabled || currentOpacity < 0.3 || !spacecraftGroup.visible) return [];
    const out = [];
    for (const item of compiledSats) {
      if (!item.lastState) continue;
      const isKey =
        item.meta.hasLiveVideo ||
        item.meta.id === config.selectedSatId ||
        item.meta.id === config.hoveredSatId ||
        item.meta.role === "geo";
      if (!isKey) continue;
      const proj = projectToScreen(item.worldPos, rect, { alreadyLifted: true });
      if (!proj || proj.facing < 0.08) continue;
      out.push({
        id: item.meta.id,
        shortName: item.meta.shortName,
        role: item.meta.role,
        hasLiveVideo: Boolean(item.meta.hasLiveVideo),
        sunlight: item.lastState.sunlight?.phase || "daylight",
        altKm: Math.round(item.lastState.altKm),
        screenX: proj.screenX,
        screenY: proj.screenY,
        isSelected: item.meta.id === config.selectedSatId,
      });
    }
    return out;
  }

  function getSatPosition(satId) {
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
    lightningTex?.dispose?.();
    blankTex.dispose();
    for (const tex of Object.values(roleTextures)) tex.dispose();
    clearGroup(orbitsLineGroup);
    clearGroup(swathGroup);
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
    geoColorGeo.dispose();
    geoColorMat.dispose();
    scene.remove(satGroup);
  }

  return {
    setSummary,
    setOrbits,
    setConfig,
    update,
    pickAtScreen,
    getProjectedLabels,
    getSatPosition,
    getTelemetry: () => lastTelemetry,
    predictPassesAt,
    isActive: () => config.enabled,
    destroy,
  };
}
