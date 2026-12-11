// Institutional 3D Starlink Megaconstellation Layer for Three.js Globe:
// - All ~11,150+ active Starlink satellites in 1 WebGL draw call (GPU keyframe-interpolated SGP4)
// - Time-sliced double-buffered JS SGP4 propagation (~0.4ms/frame amortized, zero WASM/CSP overhead)
// - Subtle GPU-computed velocity streaks in 1 draw call showing real orbital shell lattice motion
// - Click/hover deep tracing: full 3D orbital ribbon + nadir track, Falcon 9 launch-train & co-planar
//   sibling highlights, 25° service footprint cone, and Ka-band feeder links to nearest Starlink Gateways
// - Overhead ground beam tracer: click any Earth point or Gateway to project live >=25° elevation sightlines
// - Toggleable Curated/Open Global Starlink Gateway & Backbone PoP Ground Station Overlay

import * as THREE from "three";
import { gstime, jday, sgp4 } from "satellite.js";
import { OVERLAY_DEM_LIFT_GLSL, OVERLAY_HORIZON_GLSL } from "./terrain-conflicts.js";
import {
  STARLINK_GATEWAYS,
  STARLINK_GATEWAY_BY_ID,
  STARLINK_GATEWAY_HEX,
  STARLINK_POP_HEX,
  compileStarlinkTuple,
  computeOverheadStarlinks,
  findCoplanarAndTrainSiblings,
  propagateSingleStarlink,
  starlinkMatchesFilter,
} from "../../domain/globe-starlink.js";
import { computeFootprintRing, computeOrbitTrack } from "../../domain/globe-satellites.js";

const KEYFRAME_SPAN_MS = 3000; // 3s keyframe interval -> ~9m chord sagitta (1000x sub-pixel!)
const STAGE_BATCH_SIZE = 950; // ~0.45ms/frame background staging across ~12 frames
const EARTH_RADIUS_KM = 6371.0;

function defaultOverlayUniforms() {
  return {
    uDemMap: { value: null },
    uHasDem: { value: 0.0 },
    uOverlayRelief: { value: 0.0 },
    uCloseZoom: { value: 0.0 },
  };
}

function orbitalRadiusForAlt(GLOBE_RADIUS, altKm) {
  const clamped = Math.max(240, Math.min(1300, Number(altKm) || 540));
  return GLOBE_RADIUS + 0.036 + (clamped / EARTH_RADIUS_KM) * 0.56;
}

// 1. All-Constellation GPU Point Shader (11,158+ satellites in 1 draw call!)
function createStarlinkPointsMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uFrac: { value: 0.0 },
      uOpacity: { value: 0.0 },
      uTime: { value: 0.0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uZoom: { value: 0.0 },
      uShowTerminator: { value: 1.0 },
      uRealSunDir: { value: new THREE.Vector3(0.0, 0.0, 1.0) },
      uHasFocus: { value: 0.0 },
    },
    vertexShader: `
      attribute vec3 aPosA;
      attribute vec3 aPosB;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aMask;
      attribute float aHighlight;

      uniform float uFrac;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uZoom;
      uniform float uShowTerminator;
      uniform vec3 uRealSunDir;
      uniform float uHasFocus;

      varying vec3 vColor;
      varying vec3 vWorldPos;
      varying float vMask;
      varying float vHighlight;
      varying float vSunLit;

      void main() {
        vMask = aMask;
        vHighlight = aHighlight;
        vColor = aColor;

        if (aMask < 0.5) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vWorldPos = vec3(0.0);
          vSunLit = 1.0;
          return;
        }

        float rA = length(aPosA);
        float rB = length(aPosB);
        float r = mix(rA, rB, uFrac);
        vec3 interp = mix(aPosA, aPosB, uFrac);
        float lenI = max(0.0001, length(interp));
        vec3 orbPos = (interp / lenI) * r;

        vec4 wp = modelMatrix * vec4(orbPos, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;

        // Orbital eclipse check in GLSL (accounts for limb elevation above Earth shadow)
        vec3 dir = normalize(wp.xyz);
        float sunDot = dot(dir, normalize(uRealSunDir));
        float limbDip = -sqrt(max(0.0, 1.0 - min(1.0, 1.0 / max(1.01, r * r))));
        vSunLit = uShowTerminator > 0.5
          ? smoothstep(limbDip - 0.06, limbDip + 0.05, sunDot)
          : 1.0;

        float distScale = clamp(2.15 / max(0.45, -mv.z), 0.72, 2.05);
        float pulse = aHighlight > 0.75 ? (1.0 + 0.14 * sin(uTime * 4.2)) : 1.0;
        float hiBoost = aHighlight > 0.9 ? 2.85 : aHighlight > 0.7 ? 1.82 : aHighlight > 0.35 ? 1.42 : 1.0;
        float focusDim = uHasFocus > 0.5 && aHighlight < 0.1 ? 0.84 : 1.0;
        gl_PointSize = clamp(aSize * uPixelRatio * distScale * hiBoost * pulse * focusDim * (1.0 + uZoom * 0.25), 1.6, 26.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uHasFocus;

      varying vec3 vColor;
      varying vec3 vWorldPos;
      varying float vMask;
      varying float vHighlight;
      varying float vSunLit;

      ${OVERLAY_HORIZON_GLSL}

      void main() {
        if (vMask < 0.5 || uOpacity <= 0.005) discard;
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.02) discard;

        vec2 p = gl_PointCoord - vec2(0.5);
        float d = length(p);
        if (d > 0.5) discard;

        float core = exp(-d * d * 42.0);
        float halo = exp(-d * d * 11.5) * (vHighlight > 0.35 ? 0.58 : 0.26);
        float reticle = vHighlight > 0.9
          ? exp(-abs((d - 0.36) / 0.055) * abs((d - 0.36) / 0.055)) * 0.85
          : 0.0;

        vec3 litCol = mix(vColor * vec3(0.48, 0.58, 0.84), vColor, mix(0.42, 1.0, vSunLit));
        vec3 hiCol = vHighlight > 0.9
          ? vec3(1.0, 0.98, 0.92)
          : vHighlight > 0.7
            ? mix(vec3(0.28, 0.98, 0.78), vec3(1.0, 0.96, 0.78), core)
            : litCol;
        vec3 col = mix(hiCol, vec3(1.0), core * (vHighlight > 0.35 ? 0.82 : 0.55));

        float baseAlpha = vHighlight > 0.9
          ? 1.0
          : vHighlight > 0.7
            ? 0.96
            : vHighlight > 0.35
              ? 0.82
              : (uHasFocus > 0.5 ? 0.42 : 0.74) * mix(0.56, 1.0, vSunLit);
        float alpha = clamp((core + halo + reticle) * baseAlpha * uOpacity * vis, 0.0, 0.98);
        if (alpha <= 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}

// 2. Subtle GPU Velocity-Streak Shader (all visible Starlink satellites in 1 draw call, zero CPU rebuild!)
function createStarlinkStreaksMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uFrac: { value: 0.0 },
      uOpacity: { value: 0.0 },
      uStreakScale: { value: 7.5 }, // ~22.5s orbital streak length behind head
      uHasFocus: { value: 0.0 },
      uShowTerminator: { value: 1.0 },
      uRealSunDir: { value: new THREE.Vector3(0.0, 0.0, 1.0) },
    },
    vertexShader: `
      attribute vec3 aPosA;
      attribute vec3 aPosB;
      attribute vec3 aColor;
      attribute float aEnd; // 0.0 = satellite head, 1.0 = fading tail
      attribute float aMask;
      attribute float aHighlight;

      uniform float uFrac;
      uniform float uStreakScale;
      uniform float uShowTerminator;
      uniform vec3 uRealSunDir;

      varying vec3 vColor;
      varying vec3 vWorldPos;
      varying float vEnd;
      varying float vMask;
      varying float vHighlight;
      varying float vSunLit;

      void main() {
        vEnd = aEnd;
        vMask = aMask;
        vHighlight = aHighlight;
        vColor = aColor;

        if (aMask < 0.5) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vWorldPos = vec3(0.0);
          vSunLit = 1.0;
          return;
        }

        float rA = length(aPosA);
        float rB = length(aPosB);
        float r = mix(rA, rB, uFrac);
        vec3 headRaw = mix(aPosA, aPosB, uFrac);
        vec3 head = normalize(headRaw) * r;
        vec3 velStep = aPosB - aPosA;
        float mult = aHighlight > 0.7 ? uStreakScale * 1.9 : aHighlight > 0.35 ? uStreakScale * 1.4 : uStreakScale;
        vec3 tailRaw = head - velStep * mult;
        vec3 pos = aEnd > 0.5 ? normalize(tailRaw) * r : head;

        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;

        float sunDot = dot(normalize(wp.xyz), normalize(uRealSunDir));
        float limbDip = -sqrt(max(0.0, 1.0 - min(1.0, 1.0 / max(1.01, r * r))));
        vSunLit = uShowTerminator > 0.5
          ? smoothstep(limbDip - 0.06, limbDip + 0.05, sunDot)
          : 1.0;

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uHasFocus;

      varying vec3 vColor;
      varying vec3 vWorldPos;
      varying float vEnd;
      varying float vMask;
      varying float vHighlight;
      varying float vSunLit;

      ${OVERLAY_HORIZON_GLSL}

      void main() {
        if (vMask < 0.5 || uOpacity <= 0.005) discard;
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.02) discard;

        float fade = pow(max(0.0, 1.0 - vEnd), 1.45);
        float baseAlpha = vHighlight > 0.7
          ? 0.78
          : vHighlight > 0.35
            ? 0.50
            : (uHasFocus > 0.5 ? 0.14 : 0.28) * mix(0.45, 1.0, vSunLit);
        vec3 col = vHighlight > 0.7 ? vec3(0.32, 0.98, 0.80) : vColor;
        float alpha = fade * baseAlpha * uOpacity * vis;
        if (alpha <= 0.006) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}

// 3. Curated/Open Global Starlink Gateway & Backbone PoP Ground Station Shader
function createGatewayPointsMaterial(overlayUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uOpacity: { value: 0.0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      ...(overlayUniforms || defaultOverlayUniforms()),
    },
    vertexShader: `
      ${OVERLAY_DEM_LIFT_GLSL}
      attribute vec3 aColor;
      attribute float aKind; // 0 = Ka-band gateway, 1 = PNI Backbone PoP
      attribute float aSelected;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying vec3 vWorldPos;
      varying float vKind;
      varying float vSelected;
      varying float vPulse;

      void main() {
        vColor = aColor;
        vKind = aKind;
        vSelected = aSelected;
        vPulse = 0.84 + 0.16 * sin(uTime * 2.8 + position.x * 7.0 + position.z * 5.0);
        vec3 lifted = liftByTerrainDem(position);
        vec4 wp = modelMatrix * vec4(lifted, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        float distScale = clamp(1.65 / max(0.45, -mv.z), 0.70, 1.55);
        float baseSz = aKind > 0.5 ? 11.5 : 9.4;
        gl_PointSize = baseSz * uPixelRatio * distScale * (aSelected > 0.5 ? 1.55 : 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec3 vColor;
      varying vec3 vWorldPos;
      varying float vKind;
      varying float vSelected;
      varying float vPulse;
      ${OVERLAY_HORIZON_GLSL}

      void main() {
        if (uOpacity <= 0.01) discard;
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.03) discard;

        vec2 p = gl_PointCoord - vec2(0.5);
        float d = length(p);
        if (d > 0.5) discard;

        // Diamond dish beacon for Gateways, square-ring hub for PNI PoPs
        float shapeDist = vKind > 0.5
          ? max(abs(p.x), abs(p.y))
          : (abs(p.x) + abs(p.y));
        float ring = exp(-abs((shapeDist - 0.30) / 0.055) * abs((shapeDist - 0.30) / 0.055));
        float core = exp(-d * d * 48.0);
        float halo = exp(-d * d * 12.0) * (vSelected > 0.5 ? 0.58 : 0.28);

        vec3 col = mix(vColor, vec3(1.0, 0.99, 0.92), core * 0.78);
        float alpha = clamp((core + ring * 0.82 + halo) * vPulse * uOpacity * vis * 0.95, 0.0, 0.98);
        if (alpha <= 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}

function createHorizonLineMaterial(colorHex, opacity = 0.82, { vertexColors = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
    },
    vertexShader: `
      ${vertexColors ? "attribute vec3 color; varying vec3 vColor;" : ""}
      varying vec3 vWorldPos;
      void main() {
        ${vertexColors ? "vColor = color;" : ""}
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      ${vertexColors ? "varying vec3 vColor;" : ""}
      varying vec3 vWorldPos;
      ${OVERLAY_HORIZON_GLSL}
      void main() {
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.02) discard;
        gl_FragColor = vec4(${vertexColors ? "vColor" : "uColor"}, uOpacity * vis);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}

export function createStarlinkLayer({
  parentGroup,
  latLonToVec3,
  GLOBE_RADIUS = 1.0,
  reducedMotion = false,
  overlayUniforms = null,
}) {
  const rootGroup = new THREE.Group();
  rootGroup.visible = false;
  parentGroup.add(rootGroup);

  const constellationGroup = new THREE.Group();
  const traceGroup = new THREE.Group();
  const groundBeamGroup = new THREE.Group();
  const gatewayGroup = new THREE.Group();
  rootGroup.add(constellationGroup, traceGroup, groundBeamGroup, gatewayGroup);

  const pointsMat = createStarlinkPointsMaterial();
  const streaksMat = createStarlinkStreaksMaterial();
  const gatewayMat = createGatewayPointsMaterial(overlayUniforms);

  let pointsMesh = null;
  let streaksMesh = null;
  let gatewayMesh = null;

  let items = [];
  let itemIdxById = new Map();
  let count = 0;

  // Keyframe double-buffers
  let posA = null;
  let posB = null;
  let ecfKmA = null;
  let ecfKmB = null;
  let stagePos = null;
  let stageEcf = null;
  let maskAttr = null;
  let highlightAttr = null;
  let streakPosAAttr = null;
  let streakPosBAttr = null;
  let streakMaskAttr = null;
  let streakHighlightAttr = null;
  let visibleMaskU8 = null;

  let tA = 0;
  let tB = 0;
  let stageTargetMs = 0;
  let stageCursor = 0;
  let stageJday = 0;
  let stageCosG = 1;
  let stageSinG = 0;

  let payloadMeta = {
    status: "idle",
    source: null,
    sourceLabel: null,
    dataSource: null,
    meanRmsKm: null,
    updatedAt: 0,
    latestEpoch: null,
    manifestCount: 0,
    stats: null,
  };

  let config = {
    visible: false,
    filter: "all", // "all" | "dtc" | "core53" | "gen43" | "polar" | "low33" | "raising"
    showTrails: true,
    showTrain: true,
    showCone: true,
    showBeams: true,
    showGateways: false,
    showTerminator: true,
    selectedId: null,
    hoveredId: null,
    selectedGatewayId: null,
  };

  let currentOpacity = 0;
  let currentGatewayOpacity = 0;
  let activeCount = 0;
  let focusedTrainCount = 0;
  let focusedPlaneCount = 0;
  let focusedLaunchGroup = "";
  let focusedLiveState = null;
  let lastTraceBuildAt = 0;
  let lastTraceSig = "";

  // Ground terminal / Gateway overhead beam target
  let groundTarget = null; // { lat, lon, label, kind, gatewayId }
  let groundCoverage = null; // { lat, lon, totalOverhead, dtcOverhead, bestElevDeg, links: [...] }
  let lastBeamUpdateAt = 0;

  // Build static Gateway + PoP GPU point cloud once (66 real-world hubs!)
  const gatewayPositions = [];
  let gatewaySelectedAttr = null;
  function buildGatewayCloud() {
    const n = STARLINK_GATEWAYS.length;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const kind = new Float32Array(n);
    const sel = new Float32Array(n);
    const tmpCol = new THREE.Color();
    gatewayPositions.length = 0;

    for (let i = 0; i < n; i++) {
      const gw = STARLINK_GATEWAYS[i];
      const v = latLonToVec3(gw.lat, gw.lon, GLOBE_RADIUS * 1.0042);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
      tmpCol.setHex(gw.kind === "pop" ? STARLINK_POP_HEX : STARLINK_GATEWAY_HEX);
      col[i * 3] = tmpCol.r;
      col[i * 3 + 1] = tmpCol.g;
      col[i * 3 + 2] = tmpCol.b;
      kind[i] = gw.kind === "pop" ? 1.0 : 0.0;
      sel[i] = 0.0;
      gatewayPositions.push({ gw, pos: v });
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    geo.setAttribute("aKind", new THREE.BufferAttribute(kind, 1));
    gatewaySelectedAttr = new THREE.BufferAttribute(sel, 1);
    geo.setAttribute("aSelected", gatewaySelectedAttr);
    gatewayMesh = new THREE.Points(geo, gatewayMat);
    gatewayMesh.renderOrder = 11;
    gatewayMesh.frustumCulled = false;
    gatewayGroup.add(gatewayMesh);
  }
  buildGatewayCloud();

  function clearGroup(group) {
    while (group.children.length) {
      const ch = group.children.pop();
      ch.geometry?.dispose?.();
      ch.material?.dispose?.();
    }
  }

  function propagateRangeInto(startIdx, endIdx, targetMs, outPos, outEcf, precomputed = null) {
    let j, cosG, sinG;
    if (precomputed) {
      j = precomputed.j;
      cosG = precomputed.cosG;
      sinG = precomputed.sinG;
    } else {
      const dt = new Date(targetMs);
      j = jday(dt);
      const gmst = gstime(j);
      cosG = Math.cos(gmst);
      sinG = Math.sin(gmst);
    }

    const lim = Math.min(count, endIdx);
    for (let i = startIdx; i < lim; i++) {
      const rec = items[i].satrec;
      const mins = (j - rec.jdsatepoch) * 1440.0;
      const pv = sgp4(rec, mins);
      const o = i * 3;
      if (!pv || !pv.position) {
        outPos[o] = 0;
        outPos[o + 1] = 0;
        outPos[o + 2] = 0;
        outEcf[o] = 0;
        outEcf[o + 1] = 0;
        outEcf[o + 2] = 0;
        continue;
      }
      const px = pv.position.x;
      const py = pv.position.y;
      const pz = pv.position.z;
      const ex = px * cosG + py * sinG;
      const ey = -px * sinG + py * cosG;
      const ez = pz;
      outEcf[o] = ex;
      outEcf[o + 1] = ey;
      outEcf[o + 2] = ez;

      const rKm = Math.hypot(ex, ey, ez);
      if (!Number.isFinite(rKm) || rKm < 6400) {
        outPos[o] = 0;
        outPos[o + 1] = 0;
        outPos[o + 2] = 0;
        continue;
      }
      const orbR = orbitalRadiusForAlt(GLOBE_RADIUS, rKm - EARTH_RADIUS_KM);
      const scale = orbR / rKm;
      // Exact coordinate equivalence with engine.js latLonToVec3(): (ex, ez, -ey) * scale
      outPos[o] = ex * scale;
      outPos[o + 1] = ez * scale;
      outPos[o + 2] = -ey * scale;
    }
  }

  function syncStreakBuffersFromPos() {
    if (!streakPosAAttr || !streakPosBAttr || !posA || !posB) return;
    const sa = streakPosAAttr.array;
    const sb = streakPosBAttr.array;
    for (let i = 0; i < count; i++) {
      const s = i * 3;
      const d0 = i * 6;
      const d1 = d0 + 3;
      sa[d0] = posA[s];
      sa[d0 + 1] = posA[s + 1];
      sa[d0 + 2] = posA[s + 2];
      sa[d1] = posA[s];
      sa[d1 + 1] = posA[s + 1];
      sa[d1 + 2] = posA[s + 2];

      sb[d0] = posB[s];
      sb[d0 + 1] = posB[s + 1];
      sb[d0 + 2] = posB[s + 2];
      sb[d1] = posB[s];
      sb[d1 + 1] = posB[s + 1];
      sb[d1 + 2] = posB[s + 2];
    }
    streakPosAAttr.needsUpdate = true;
    streakPosBAttr.needsUpdate = true;
  }

  function applyFilterMask() {
    if (!count || !maskAttr || !streakMaskAttr || !visibleMaskU8) {
      activeCount = 0;
      return;
    }
    const mArr = maskAttr.array;
    const smArr = streakMaskAttr.array;
    let vis = 0;
    const focusId = config.hoveredId || config.selectedId;
    for (let i = 0; i < count; i++) {
      const ok = starlinkMatchesFilter(items[i], config.filter) || items[i].id === focusId;
      const v = ok ? 1.0 : 0.0;
      visibleMaskU8[i] = ok ? 1 : 0;
      mArr[i] = v;
      smArr[i * 2] = v;
      smArr[i * 2 + 1] = v;
      if (ok) vis += 1;
    }
    activeCount = vis;
    maskAttr.needsUpdate = true;
    streakMaskAttr.needsUpdate = true;
  }

  function applyHighlights() {
    if (!count || !highlightAttr || !streakHighlightAttr) return;
    const hArr = highlightAttr.array;
    const shArr = streakHighlightAttr.array;
    hArr.fill(0);
    shArr.fill(0);
    focusedTrainCount = 0;
    focusedPlaneCount = 0;
    focusedLaunchGroup = "";

    const focusId = config.hoveredId || config.selectedId;
    const targetIdx = focusId ? itemIdxById.get(focusId) : undefined;
    const hasFocus = Number.isInteger(targetIdx);
    pointsMat.uniforms.uHasFocus.value = hasFocus ? 1.0 : 0.0;
    streaksMat.uniforms.uHasFocus.value = hasFocus ? 1.0 : 0.0;

    if (hasFocus) {
      hArr[targetIdx] = 1.0;
      shArr[targetIdx * 2] = 1.0;
      shArr[targetIdx * 2 + 1] = 1.0;
      if (config.showTrain) {
        const { trainIndices, planeIndices, launchGroup } = findCoplanarAndTrainSiblings(
          items,
          targetIdx,
        );
        focusedTrainCount = trainIndices.length;
        focusedPlaneCount = planeIndices.length;
        focusedLaunchGroup = launchGroup;
        for (let i = 0; i < trainIndices.length; i++) {
          const idx = trainIndices[i];
          hArr[idx] = 0.85;
          shArr[idx * 2] = 0.85;
          shArr[idx * 2 + 1] = 0.85;
        }
        for (let i = 0; i < planeIndices.length; i++) {
          const idx = planeIndices[i];
          if (hArr[idx] < 0.5) {
            hArr[idx] = 0.5;
            shArr[idx * 2] = 0.5;
            shArr[idx * 2 + 1] = 0.5;
          }
        }
      }
    }

    // Highlight overhead satellites linked to the active ground probe / gateway
    if (config.showBeams && groundCoverage?.links?.length) {
      for (let i = 0; i < groundCoverage.links.length; i++) {
        const idx = groundCoverage.links[i].idx;
        if (idx >= 0 && idx < count && hArr[idx] < 0.78) {
          hArr[idx] = i === 0 ? 0.92 : 0.76;
          shArr[idx * 2] = hArr[idx];
          shArr[idx * 2 + 1] = hArr[idx];
        }
      }
    }

    highlightAttr.needsUpdate = true;
    streakHighlightAttr.needsUpdate = true;
  }

  function applyGatewaySelection() {
    if (!gatewaySelectedAttr) return;
    const arr = gatewaySelectedAttr.array;
    for (let i = 0; i < STARLINK_GATEWAYS.length; i++) {
      arr[i] = STARLINK_GATEWAYS[i].id === config.selectedGatewayId ? 1.0 : 0.0;
    }
    gatewaySelectedAttr.needsUpdate = true;
  }

  function beginStagingNextKeyframe(targetMs) {
    stageTargetMs = targetMs;
    stageCursor = 0;
    const dt = new Date(targetMs);
    stageJday = jday(dt);
    const gmst = gstime(stageJday);
    stageCosG = Math.cos(gmst);
    stageSinG = Math.sin(gmst);
  }

  function syncAllKeyframesNow(nowMs) {
    if (!count) return;
    tA = nowMs;
    tB = nowMs + KEYFRAME_SPAN_MS;
    propagateRangeInto(0, count, tA, posA, ecfKmA);
    propagateRangeInto(0, count, tB, posB, ecfKmB);
    pointsMesh.geometry.attributes.aPosA.needsUpdate = true;
    pointsMesh.geometry.attributes.aPosB.needsUpdate = true;
    syncStreakBuffersFromPos();
    beginStagingNextKeyframe(tB + KEYFRAME_SPAN_MS);
  }

  function setPayload(payload) {
    payloadMeta = {
      status: payload?.status || "idle",
      source: payload?.source || null,
      sourceLabel: payload?.sourceLabel || null,
      dataSource: payload?.dataSource || null,
      meanRmsKm: payload?.meanRmsKm ?? null,
      updatedAt: payload?.updatedAt || 0,
      latestEpoch: payload?.latestEpoch || null,
      manifestCount: payload?.manifestCount || 0,
      stats: payload?.stats || null,
    };

    const rawTuples = Array.isArray(payload?.tuples) ? payload.tuples : [];
    clearGroup(constellationGroup);
    clearGroup(traceGroup);
    pointsMesh = null;
    streaksMesh = null;
    items = [];
    itemIdxById.clear();

    for (let i = 0; i < rawTuples.length; i++) {
      const compiled = compileStarlinkTuple(rawTuples[i]);
      if (!compiled) continue;
      itemIdxById.set(compiled.id, items.length);
      items.push(compiled);
    }
    count = items.length;
    if (!count) {
      activeCount = 0;
      return;
    }

    posA = new Float32Array(count * 3);
    posB = new Float32Array(count * 3);
    ecfKmA = new Float32Array(count * 3);
    ecfKmB = new Float32Array(count * 3);
    stagePos = new Float32Array(count * 3);
    stageEcf = new Float32Array(count * 3);
    visibleMaskU8 = new Uint8Array(count);

    const dummyPos = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const masks = new Float32Array(count);
    const highs = new Float32Array(count);

    const sDummy = new Float32Array(count * 6);
    const sPosA = new Float32Array(count * 6);
    const sPosB = new Float32Array(count * 6);
    const sColors = new Float32Array(count * 6);
    const sEnds = new Float32Array(count * 2);
    const sMasks = new Float32Array(count * 2);
    const sHighs = new Float32Array(count * 2);

    const tmpCol = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const it = items[i];
      tmpCol.set(it.colorHex);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
      sizes[i] = it.isDtc ? 3.9 : it.isRaising ? 3.5 : 2.95;

      const c6 = i * 6;
      sColors[c6] = tmpCol.r;
      sColors[c6 + 1] = tmpCol.g;
      sColors[c6 + 2] = tmpCol.b;
      sColors[c6 + 3] = tmpCol.r;
      sColors[c6 + 4] = tmpCol.g;
      sColors[c6 + 5] = tmpCol.b;
      sEnds[i * 2] = 0.0;
      sEnds[i * 2 + 1] = 1.0;
    }

    const ptGeo = new THREE.BufferGeometry();
    ptGeo.setAttribute("position", new THREE.BufferAttribute(dummyPos, 3));
    ptGeo.setAttribute("aPosA", new THREE.BufferAttribute(posA, 3));
    ptGeo.setAttribute("aPosB", new THREE.BufferAttribute(posB, 3));
    ptGeo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    ptGeo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    maskAttr = new THREE.BufferAttribute(masks, 1);
    highlightAttr = new THREE.BufferAttribute(highs, 1);
    ptGeo.setAttribute("aMask", maskAttr);
    ptGeo.setAttribute("aHighlight", highlightAttr);

    pointsMesh = new THREE.Points(ptGeo, pointsMat);
    pointsMesh.renderOrder = 13;
    pointsMesh.frustumCulled = false;
    constellationGroup.add(pointsMesh);

    const stGeo = new THREE.BufferGeometry();
    stGeo.setAttribute("position", new THREE.BufferAttribute(sDummy, 3));
    streakPosAAttr = new THREE.BufferAttribute(sPosA, 3);
    streakPosBAttr = new THREE.BufferAttribute(sPosB, 3);
    streakMaskAttr = new THREE.BufferAttribute(sMasks, 1);
    streakHighlightAttr = new THREE.BufferAttribute(sHighs, 1);
    stGeo.setAttribute("aPosA", streakPosAAttr);
    stGeo.setAttribute("aPosB", streakPosBAttr);
    stGeo.setAttribute("aColor", new THREE.BufferAttribute(sColors, 3));
    stGeo.setAttribute("aEnd", new THREE.BufferAttribute(sEnds, 1));
    stGeo.setAttribute("aMask", streakMaskAttr);
    stGeo.setAttribute("aHighlight", streakHighlightAttr);

    streaksMesh = new THREE.LineSegments(stGeo, streaksMat);
    streaksMesh.renderOrder = 12;
    streaksMesh.frustumCulled = false;
    constellationGroup.add(streaksMesh);

    syncAllKeyframesNow(Date.now());
    applyFilterMask();
    applyHighlights();
    lastTraceBuildAt = 0;
  }

  function getInterpolatedWorldPos(idx, frac, out = new THREE.Vector3()) {
    if (!posA || !posB || idx < 0 || idx >= count) return null;
    const o = idx * 3;
    const ax = posA[o];
    const ay = posA[o + 1];
    const az = posA[o + 2];
    const bx = posB[o];
    const by = posB[o + 1];
    const bz = posB[o + 2];
    if (ax === 0 && ay === 0 && az === 0) return null;
    const rA = Math.hypot(ax, ay, az);
    const rB = Math.hypot(bx, by, bz);
    const r = rA + (rB - rA) * frac;
    const ix = ax + (bx - ax) * frac;
    const iy = ay + (by - ay) * frac;
    const iz = az + (bz - az) * frac;
    const len = Math.hypot(ix, iy, iz) || 1;
    return out.set((ix / len) * r, (iy / len) * r, (iz / len) * r);
  }

  function rebuildFocusedTrace(nowMs) {
    clearGroup(traceGroup);
    focusedLiveState = null;
    if (!count) return;

    const focusId = config.hoveredId || config.selectedId;
    const targetIdx = focusId ? itemIdxById.get(focusId) : undefined;
    if (!Number.isInteger(targetIdx)) return;

    const item = items[targetIdx];
    const live = propagateSingleStarlink(item, nowMs);
    if (!live) return;
    focusedLiveState = live;

    // 1. Full 3D Orbital Ribbon (bright leading 75%, fading 25% wake) + subtle nadir ground track
    const trackPts = computeOrbitTrack(item.satrec, nowMs, {
      periodMin: item.periodMin || 95.5,
      steps: 112,
    });
    const baseCol = new THREE.Color(item.colorHex);
    if (trackPts.length >= 2) {
      const vecs = [];
      const colArr = [];
      const gVecs = [];
      for (let i = 0; i < trackPts.length; i++) {
        const [la, lo, al, prog] = trackPts[i];
        vecs.push(latLonToVec3(la, lo, orbitalRadiusForAlt(GLOBE_RADIUS, al)));
        gVecs.push(latLonToVec3(la, lo, GLOBE_RADIUS * 1.0034));
        const w =
          prog < 0.25
            ? 0.16 + (prog / 0.25) * 0.56
            : Math.max(0.20, 1.0 - ((prog - 0.25) / 0.75) * 0.72);
        colArr.push(baseCol.r * w, baseCol.g * w, baseCol.b * w);
      }
      const geo = new THREE.BufferGeometry().setFromPoints(vecs);
      geo.setAttribute("color", new THREE.Float32BufferAttribute(colArr, 3));
      const mat = createHorizonLineMaterial(baseCol, 0.92, { vertexColors: true });
      const line = new THREE.Line(geo, mat);
      line.renderOrder = 14;
      traceGroup.add(line);

      const gGeo = new THREE.BufferGeometry().setFromPoints(gVecs);
      const gMat = createHorizonLineMaterial(baseCol, 0.28);
      const gLine = new THREE.Line(gGeo, gMat);
      gLine.renderOrder = 8;
      traceGroup.add(gLine);
    }

    const satWorld = latLonToVec3(
      live.lat,
      live.lon,
      orbitalRadiusForAlt(GLOBE_RADIUS, live.altKm),
    );

    // 2. 25° Phased-Array Service Footprint Cone
    if (config.showCone) {
      const ring = computeFootprintRing(live.lat, live.lon, live.footprintRadiusKm, 56);
      const rVecs = ring.map(([la, lo]) => latLonToVec3(la, lo, GLOBE_RADIUS * 1.004));
      const rGeo = new THREE.BufferGeometry().setFromPoints(rVecs);
      const rMat = createHorizonLineMaterial(baseCol, 0.72);
      const rLine = new THREE.Line(rGeo, rMat);
      rLine.renderOrder = 12;
      traceGroup.add(rLine);

      const fanVerts = [];
      for (let i = 0; i < rVecs.length - 1; i++) {
        fanVerts.push(
          satWorld.x,
          satWorld.y,
          satWorld.z,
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
        color: baseCol,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const fanMesh = new THREE.Mesh(fanGeo, fanMat);
      fanMesh.renderOrder = 9;
      traceGroup.add(fanMesh);

      const ribPts = [];
      for (let i = 0; i < rVecs.length - 1; i += 7) {
        ribPts.push(satWorld.clone(), rVecs[i]);
      }
      const ribGeo = new THREE.BufferGeometry().setFromPoints(ribPts);
      const ribMat = createHorizonLineMaterial(baseCol, 0.30);
      const ribLines = new THREE.LineSegments(ribGeo, ribMat);
      ribLines.renderOrder = 10;
      traceGroup.add(ribLines);
    }

    // 3. Nearest Operational Starlink Gateway Ka-Band Feeder Downlinks
    if (live.nearestGateways?.length && (config.showGateways || config.showBeams)) {
      const gwSegs = [];
      for (const gw of live.nearestGateways.slice(0, 2)) {
        const gPos = latLonToVec3(gw.lat, gw.lon, GLOBE_RADIUS * 1.0042);
        gwSegs.push(satWorld.clone(), gPos);
      }
      const gwGeo = new THREE.BufferGeometry().setFromPoints(gwSegs);
      const gwMat = createHorizonLineMaterial(STARLINK_GATEWAY_HEX, 0.74);
      const gwLines = new THREE.LineSegments(gwGeo, gwMat);
      gwLines.renderOrder = 14;
      traceGroup.add(gwLines);
    }

    // 4. Launch-Train Constellation Spine (connects nearest sibling satellites from the same Falcon 9 launch!)
    if (config.showTrain && item.launchGroup) {
      const { trainIndices } = findCoplanarAndTrainSiblings(items, targetIdx, {
        maxTrain: 48,
        maxPlane: 0,
      });
      if (trainIndices.length >= 2) {
        const frac = THREE.MathUtils.clamp((nowMs - tA) / KEYFRAME_SPAN_MS, 0, 1);
        const nodes = [targetIdx, ...trainIndices]
          .map((idx) => ({
            idx,
            pos: getInterpolatedWorldPos(idx, frac, new THREE.Vector3()),
          }))
          .filter((n) => n.pos);
        // Order train along orbital motion via greedy nearest-neighbor chain starting from target
        if (nodes.length >= 2) {
          const spinePts = [];
          const visited = new Set([0]);
          let cur = nodes[0];
          while (visited.size < nodes.length) {
            let bestI = -1;
            let bestD2 = Infinity;
            for (let i = 0; i < nodes.length; i++) {
              if (visited.has(i)) continue;
              const d2 = cur.pos.distanceToSquared(nodes[i].pos);
              if (d2 < bestD2) {
                bestD2 = d2;
                bestI = i;
              }
            }
            if (bestI < 0 || bestD2 > 0.22) break; // break across huge orbital gaps
            visited.add(bestI);
            spinePts.push(cur.pos, nodes[bestI].pos);
            cur = nodes[bestI];
          }
          if (spinePts.length >= 2) {
            const spGeo = new THREE.BufferGeometry().setFromPoints(spinePts);
            const spMat = createHorizonLineMaterial(0x34f5c5, 0.42);
            const spLines = new THREE.LineSegments(spGeo, spMat);
            spLines.renderOrder = 11;
            traceGroup.add(spLines);
          }
        }
      }
    }
  }

  function rebuildGroundBeams(nowMs) {
    clearGroup(groundBeamGroup);
    if (!config.visible || !config.showBeams || !groundTarget || !count || !ecfKmA) {
      groundCoverage = null;
      return;
    }

    const res = computeOverheadStarlinks(
      ecfKmA,
      count,
      groundTarget.lat,
      groundTarget.lon,
      {
        minElevDeg: 25,
        maxResults: 14,
        visibleMask: visibleMaskU8,
      },
    );

    const frac = THREE.MathUtils.clamp((nowMs - tA) / KEYFRAME_SPAN_MS, 0, 1);
    const groundVec = latLonToVec3(
      groundTarget.lat,
      groundTarget.lon,
      GLOBE_RADIUS * 1.0044,
    );

    let dtcOverhead = 0;
    const enrichedLinks = [];
    const segPositions = [];
    const segColors = [];
    const tmpCol = new THREE.Color();

    for (let i = 0; i < res.links.length; i++) {
      const lk = res.links[i];
      const it = items[lk.idx];
      if (!it) continue;
      if (it.isDtc) dtcOverhead += 1;
      const satPos = getInterpolatedWorldPos(lk.idx, frac, new THREE.Vector3());
      if (!satPos) continue;
      enrichedLinks.push({
        idx: lk.idx,
        id: it.id,
        noradId: it.noradId,
        name: it.name,
        shortName: it.shortName,
        shellLabel: it.shellLabel,
        isDtc: it.isDtc,
        elevDeg: lk.elevDeg,
        slantKm: lk.slantKm,
      });

      const hex = i === 0 ? 0xffffff : it.isDtc ? 0x34f5c5 : 0x52e0ff;
      tmpCol.setHex(hex);
      const strength = i === 0 ? 1.0 : Math.max(0.36, 0.88 - i * 0.05);
      segPositions.push(
        groundVec.x,
        groundVec.y,
        groundVec.z,
        satPos.x,
        satPos.y,
        satPos.z,
      );
      segColors.push(
        tmpCol.r * strength,
        tmpCol.g * strength,
        tmpCol.b * strength,
        tmpCol.r * strength * 0.72,
        tmpCol.g * strength * 0.72,
        tmpCol.b * strength * 0.72,
      );
    }

    if (segPositions.length >= 6) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(segPositions, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(segColors, 3));
      const mat = createHorizonLineMaterial(0x52e0ff, 0.85, { vertexColors: true });
      const lines = new THREE.LineSegments(geo, mat);
      lines.renderOrder = 15;
      groundBeamGroup.add(lines);
    }

    // Subtle ground coverage horizon ring (~650 km visual footprint indicator)
    const ring = computeFootprintRing(groundTarget.lat, groundTarget.lon, 620, 44);
    const rVecs = ring.map(([la, lo]) => latLonToVec3(la, lo, GLOBE_RADIUS * 1.004));
    const rGeo = new THREE.BufferGeometry().setFromPoints(rVecs);
    const rMat = createHorizonLineMaterial(
      groundTarget.gatewayId ? STARLINK_GATEWAY_HEX : 0x34f5c5,
      0.56,
    );
    const rLine = new THREE.Line(rGeo, rMat);
    rLine.renderOrder = 11;
    groundBeamGroup.add(rLine);

    groundCoverage = {
      lat: groundTarget.lat,
      lon: groundTarget.lon,
      label: groundTarget.label || "",
      gatewayId: groundTarget.gatewayId || null,
      totalOverhead: res.totalOverhead,
      dtcOverhead,
      bestElevDeg: enrichedLinks[0]?.elevDeg ?? null,
      links: enrichedLinks,
    };
  }

  function setGroundTarget(target = null) {
    if (!target || !Number.isFinite(target.lat) || !Number.isFinite(target.lon)) {
      groundTarget = null;
      groundCoverage = null;
      clearGroup(groundBeamGroup);
      applyHighlights();
      return null;
    }
    groundTarget = {
      lat: Number(target.lat),
      lon: Number(target.lon),
      label: target.label || "",
      gatewayId: target.gatewayId || null,
    };
    const nowMs = Date.now();
    rebuildGroundBeams(nowMs);
    applyHighlights();
    lastBeamUpdateAt = nowMs;
    return groundCoverage;
  }

  function setConfig(next = {}) {
    const prevFilter = config.filter;
    const prevSel = config.selectedId;
    const prevTrain = config.showTrain;
    const prevCone = config.showCone;
    const prevBeams = config.showBeams;
    const prevGw = config.showGateways;
    const prevSelGw = config.selectedGatewayId;

    config = { ...config, ...next };
    pointsMat.uniforms.uShowTerminator.value = config.showTerminator ? 1.0 : 0.0;
    streaksMat.uniforms.uShowTerminator.value = config.showTerminator ? 1.0 : 0.0;

    if (config.filter !== prevFilter) {
      applyFilterMask();
      lastBeamUpdateAt = 0;
    }
    if (
      config.selectedId !== prevSel ||
      config.showTrain !== prevTrain ||
      config.showBeams !== prevBeams
    ) {
      applyHighlights();
      lastTraceBuildAt = 0;
    }
    if (config.showCone !== prevCone || config.showGateways !== prevGw) {
      lastTraceBuildAt = 0;
    }
    if (config.selectedGatewayId !== prevSelGw) {
      applyGatewaySelection();
    }
    if (!config.showBeams) {
      clearGroup(groundBeamGroup);
    }
  }

  function setHoveredId(satId = null) {
    const next = satId && String(satId).startsWith("starlink:") ? satId : null;
    if (config.hoveredId === next) return;
    config.hoveredId = next;
    applyFilterMask();
    applyHighlights();
    lastTraceBuildAt = 0;
  }

  function update({ dt = 0.016, elapsed = 0, closeZoom = 0, sunVec = null, parentOpacity = 1.0 }) {
    const targetOp = config.visible ? parentOpacity : 0.0;
    const ease = 1 - Math.exp(-7.5 * dt);
    currentOpacity += (targetOp - currentOpacity) * ease;
    if (Math.abs(targetOp - currentOpacity) < 0.004) currentOpacity = targetOp;

    const targetGwOp = config.visible && config.showGateways ? parentOpacity : 0.0;
    currentGatewayOpacity += (targetGwOp - currentGatewayOpacity) * ease;
    if (Math.abs(targetGwOp - currentGatewayOpacity) < 0.004) currentGatewayOpacity = targetGwOp;

    rootGroup.visible = currentOpacity > 0.005 || currentGatewayOpacity > 0.005;
    if (!rootGroup.visible) return;

    const nowMs = Date.now();
    if (sunVec) {
      pointsMat.uniforms.uRealSunDir.value.copy(sunVec);
      streaksMat.uniforms.uRealSunDir.value.copy(sunVec);
    }

    if (count > 0 && pointsMesh) {
      // Handle tab-background sleep or clock jump cleanly
      if (nowMs > tB + KEYFRAME_SPAN_MS || nowMs < tA - 500) {
        syncAllKeyframesNow(nowMs);
      } else {
        // Time-sliced staging of next keyframe (tB + 3s) in the background (~0.45ms/frame)
        if (stageCursor < count) {
          const end = Math.min(count, stageCursor + STAGE_BATCH_SIZE);
          propagateRangeInto(stageCursor, end, stageTargetMs, stagePos, stageEcf, {
            j: stageJday,
            cosG: stageCosG,
            sinG: stageSinG,
          });
          stageCursor = end;
        }
        // Swap keyframe buffers smoothly when crossing tB
        if (nowMs >= tB) {
          if (stageCursor < count) {
            propagateRangeInto(stageCursor, count, stageTargetMs, stagePos, stageEcf, {
              j: stageJday,
              cosG: stageCosG,
              sinG: stageSinG,
            });
            stageCursor = count;
          }
          const oldA = posA;
          const oldEcfA = ecfKmA;
          posA = posB;
          ecfKmA = ecfKmB;
          posB = stagePos;
          ecfKmB = stageEcf;
          stagePos = oldA;
          stageEcf = oldEcfA;

          tA = tB;
          tB = stageTargetMs;

          pointsMesh.geometry.attributes.aPosA.array = posA;
          pointsMesh.geometry.attributes.aPosB.array = posB;
          pointsMesh.geometry.attributes.aPosA.needsUpdate = true;
          pointsMesh.geometry.attributes.aPosB.needsUpdate = true;
          syncStreakBuffersFromPos();
          beginStagingNextKeyframe(tB + KEYFRAME_SPAN_MS);
        }
      }

      const frac = THREE.MathUtils.clamp((nowMs - tA) / KEYFRAME_SPAN_MS, 0, 1);
      pointsMat.uniforms.uFrac.value = frac;
      pointsMat.uniforms.uOpacity.value = currentOpacity;
      pointsMat.uniforms.uZoom.value = closeZoom;
      if (!reducedMotion) pointsMat.uniforms.uTime.value = elapsed;

      if (streaksMesh) {
        streaksMesh.visible = config.showTrails && currentOpacity > 0.01;
        streaksMat.uniforms.uFrac.value = frac;
        streaksMat.uniforms.uOpacity.value = currentOpacity;
      }

      // Rebuild focused satellite trace & overhead ground beams periodically (1.2s–1.8s)
      const focusId = config.hoveredId || config.selectedId || "";
      const traceSig = `${focusId}|${config.showTrain}|${config.showCone}|${config.showGateways}|${config.showBeams}`;
      if (focusId && (nowMs - lastTraceBuildAt > 1600 || traceSig !== lastTraceSig)) {
        rebuildFocusedTrace(nowMs);
        lastTraceBuildAt = nowMs;
        lastTraceSig = traceSig;
      } else if (!focusId && traceGroup.children.length) {
        clearGroup(traceGroup);
        focusedLiveState = null;
        lastTraceSig = "";
      }

      if (groundTarget && config.showBeams && nowMs - lastBeamUpdateAt > 1200) {
        rebuildGroundBeams(nowMs);
        applyHighlights();
        lastBeamUpdateAt = nowMs;
      }
    }

    gatewayGroup.visible = currentGatewayOpacity > 0.01;
    gatewayMat.uniforms.uOpacity.value = currentGatewayOpacity;
    if (!reducedMotion) gatewayMat.uniforms.uTime.value = elapsed;
    traceGroup.visible = currentOpacity > 0.01;
    groundBeamGroup.visible = config.showBeams && currentOpacity > 0.01;
  }

  const tmpPickVec = new THREE.Vector3();
  function pickAtScreen(clientX, clientY, rect, projectToScreen) {
    if (!config.visible || currentOpacity < 0.25) return null;
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;

    // 1. Check Curated Starlink Gateways / PoPs first when Gateways overlay is visible
    if (config.showGateways && currentGatewayOpacity > 0.25) {
      let bestGw = null;
      let bestGwD = 16;
      for (let i = 0; i < gatewayPositions.length; i++) {
        const entry = gatewayPositions[i];
        const proj = projectToScreen(entry.pos, rect, { alreadyLifted: true });
        if (!proj || proj.facing < 0.10) continue;
        const d = Math.hypot(proj.screenX - lx, proj.screenY - ly);
        if (d < bestGwD) {
          bestGwD = d;
          bestGw = {
            kind: "starlink-gateway",
            id: entry.gw.id,
            type: "starlink-gateway",
            intType: "SATELLITE",
            severity: "normal",
            name: entry.gw.name,
            shortName: entry.gw.shortName,
            lat: entry.gw.lat,
            lon: entry.gw.lon,
            data: entry.gw,
            screenX: proj.screenX,
            screenY: proj.screenY,
          };
        }
      }
      if (bestGw) return bestGw;
    }

    // 2. Fast flat-array front-hemisphere picking across all ~11,158 Starlink satellites (< 0.5ms)
    if (!count || !posA || !posB || !visibleMaskU8) return null;
    const nowMs = Date.now();
    const frac = THREE.MathUtils.clamp((nowMs - tA) / KEYFRAME_SPAN_MS, 0, 1);
    let bestIdx = -1;
    let bestD = 14;
    let bestProj = null;

    for (let i = 0; i < count; i++) {
      if (!visibleMaskU8[i]) continue;
      const pos = getInterpolatedWorldPos(i, frac, tmpPickVec);
      if (!pos) continue;
      const proj = projectToScreen(pos, rect, { alreadyLifted: true });
      if (!proj || proj.facing < -0.10) continue;
      const dx = proj.screenX - lx;
      if (dx > bestD || dx < -bestD) continue;
      const dy = proj.screenY - ly;
      if (dy > bestD || dy < -bestD) continue;
      const d = Math.hypot(dx, dy);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
        bestProj = proj;
      }
    }

    if (bestIdx < 0) return null;
    const item = items[bestIdx];
    const st = propagateSingleStarlink(item, nowMs);
    if (!st) return null;
    return {
      kind: "satellite",
      id: item.id,
      type: "starlink",
      intType: "SATELLITE",
      severity: item.isDtc ? "elevated" : "normal",
      name: item.name,
      shortName: item.shortName,
      lat: st.lat,
      lon: st.lon,
      data: {
        ...st,
        trainSiblingsCount:
          item.launchGroup
            ? findCoplanarAndTrainSiblings(items, bestIdx, { maxTrain: 64, maxPlane: 0 })
                .trainIndices.length
            : 0,
      },
      screenX: bestProj.screenX,
      screenY: bestProj.screenY,
    };
  }

  function getProjectedLabels(rect, projectToScreen) {
    if (!config.visible || currentOpacity < 0.35) return [];
    const out = [];
    const nowMs = Date.now();
    const frac = THREE.MathUtils.clamp((nowMs - tA) / KEYFRAME_SPAN_MS, 0, 1);

    // Label focused / hovered Starlink satellite
    const focusIds = [...new Set([config.selectedId, config.hoveredId].filter(Boolean))];
    for (const fid of focusIds) {
      const idx = itemIdxById.get(fid);
      if (!Number.isInteger(idx)) continue;
      const pos = getInterpolatedWorldPos(idx, frac, tmpPickVec);
      if (!pos) continue;
      const proj = projectToScreen(pos, rect, { alreadyLifted: true });
      if (!proj || proj.facing < -0.05) continue;
      const it = items[idx];
      out.push({
        id: it.id,
        shortName: it.isDtc ? `SL-${it.shortName} DTC` : `SL-${it.shortName}`,
        role: "starlink",
        sunlight: "daylight",
        altKm: it.meanAltKm,
        screenX: proj.screenX,
        screenY: proj.screenY,
        isSelected: it.id === config.selectedId,
      });
    }

    // Label major Backbone PoPs / selected Gateway when Gateways overlay is active (capped to avoid clutter)
    if (config.showGateways && currentGatewayOpacity > 0.35) {
      let gwCount = 0;
      for (let i = 0; i < gatewayPositions.length; i++) {
        const { gw, pos } = gatewayPositions[i];
        const isSel = gw.id === config.selectedGatewayId;
        if (!isSel && gw.kind !== "pop") continue;
        const proj = projectToScreen(pos, rect, { alreadyLifted: true });
        if (!proj || proj.facing < 0.25) continue;
        out.push({
          id: gw.id,
          shortName: gw.shortName,
          role: "gateway",
          sunlight: "daylight",
          altKm: 0,
          screenX: proj.screenX,
          screenY: proj.screenY,
          isSelected: isSel,
        });
        gwCount += 1;
        if (gwCount >= 8) break;
      }
    }
    return out;
  }

  function getStarlinkPosition(satId) {
    if (!satId) return null;
    if (STARLINK_GATEWAY_BY_ID.has(satId)) {
      const gw = STARLINK_GATEWAY_BY_ID.get(satId);
      return {
        lat: gw.lat,
        lon: gw.lon,
        altKm: 0,
        worldPos: latLonToVec3(gw.lat, gw.lon, GLOBE_RADIUS * 1.0042),
      };
    }
    const idx = itemIdxById.get(satId);
    if (!Number.isInteger(idx)) return null;
    const nowMs = Date.now();
    const st = propagateSingleStarlink(items[idx], nowMs);
    if (!st) return null;
    return {
      lat: st.lat,
      lon: st.lon,
      altKm: st.altKm,
      worldPos: latLonToVec3(st.lat, st.lon, orbitalRadiusForAlt(GLOBE_RADIUS, st.altKm)),
      state: st,
    };
  }

  function searchStarlinks(query = "", { limit = 60, filter = "all" } = {}) {
    const ql = String(query || "").trim().toLowerCase();
    const out = [];
    for (let i = 0; i < count; i++) {
      const it = items[i];
      if (!starlinkMatchesFilter(it, filter)) continue;
      if (
        ql &&
        !`${it.name} ${it.noradId} ${it.objectId} ${it.shellLabel} ${it.isDtc ? "dtc direct to cell" : ""} ${it.isRaising ? "raising train" : ""}`
          .toLowerCase()
          .includes(ql)
      ) {
        continue;
      }
      out.push(it);
      if (out.length >= limit) break;
    }
    return out;
  }

  function getTelemetry() {
    return {
      status: payloadMeta.status,
      source: payloadMeta.source,
      sourceLabel: payloadMeta.sourceLabel,
      dataSource: payloadMeta.dataSource,
      meanRmsKm: payloadMeta.meanRmsKm,
      updatedAt: payloadMeta.updatedAt,
      latestEpoch: payloadMeta.latestEpoch,
      manifestCount: payloadMeta.manifestCount,
      totalCount: count,
      activeCount,
      stats: payloadMeta.stats,
      gatewaysCount: STARLINK_GATEWAYS.length,
      focused: focusedLiveState,
      focusedTrainCount,
      focusedPlaneCount,
      focusedLaunchGroup,
      groundCoverage,
    };
  }

  function destroy() {
    clearGroup(constellationGroup);
    clearGroup(traceGroup);
    clearGroup(groundBeamGroup);
    clearGroup(gatewayGroup);
    pointsMat.dispose();
    streaksMat.dispose();
    gatewayMat.dispose();
    parentGroup.remove(rootGroup);
  }

  return {
    setPayload,
    setConfig,
    setHoveredId,
    setGroundTarget,
    update,
    pickAtScreen,
    getProjectedLabels,
    getStarlinkPosition,
    searchStarlinks,
    getTelemetry,
    getCount: () => count,
    destroy,
  };
}
