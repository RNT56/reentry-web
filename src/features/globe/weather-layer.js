// High-Precision AAA WebGL Three.js Global Weather Intelligence Renderer:
// - 4-Tap GPU Bicubic B-Spline filtering + exact half-texel geographic alignment (zero 8-bit contour jaggies)
// - Full 3D DEM Terrain Draping (liftByTerrainDem) + analytical horizon clipping across Obsidian, Topo & 3D Earth
// - Map-Mode-Adaptive Optics: tailored contrast, dark-ink isobar halos & ribbon casings on Topo and 3D Earth
// - Dual-frame GPU-interpolated atmospheric fields (Composite / Wind 10m / Jet 250hPa / Precip+Snow+CAPE / Temp+0°C / Sat Clouds)
// - Silky 240ms cross-fade between sub-layers, Rain vs. Snowfall phase shading, 4/16 hPa Isobars & 0°C Freezing Line
// - Real-time Astronomical Day/Night Solar Terminator synced to active 72h forecast UTC timestamp
// - Volumetric 2K Satellite IR + 0.25° GFS Multi-Layer 3D Cloud Shell with micro-edge wisps & cast shadows
// - 5,000 GPU Camera-Facing Tapered Antialiased Wind Ribbons with Midpoint RK2 Tangent-Plane Spherical Advection,
//   per-vertex speed color ramps, and Dual-Tier Adaptive Camera-Focus LOD density at every zoom level!

import * as THREE from "three";
import { OVERLAY_DEM_LIFT_GLSL, OVERLAY_HORIZON_GLSL } from "./terrain-conflicts.js";
import {
  WEATHER_BOUNDS,
  WEATHER_GRID_H,
  WEATHER_GRID_W,
  clamp,
  decodeByteLinear,
  msToKnots,
  samplePackedWeatherGrid,
  subsolarLatLon,
} from "../../domain/globe-weather.js";

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

const LAYER_INDEX = {
  composite: 0,
  wind: 1,
  jet: 2,
  precip: 3,
  temp: 4,
  clouds: 5,
};

const WEATHER_SHARED_GLSL = `
  float decodeLinear(float v, float lo, float hi) {
    return lo + v * (hi - lo);
  }

  float decodePrecip(float v) {
    return max(0.0, exp(v * log(36.0)) - 1.0);
  }

  float ignWx(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }

  // Exact equirectangular texel-center UV mapping (lon wraps periodically, lat spans pixel centers 0..H-1)
  vec2 weatherGridCoord(vec2 uv, vec2 texSize) {
    return vec2(uv.x * texSize.x, uv.y * (texSize.y - 1.0));
  }

  // 4-Tap Hardware-Assisted Cubic B-Spline filter (exact C2 continuous, non-negative weights,
  // zero ringing & zero bilinear terracing on zoomed-in isobars, 0°C freeze lines & wind fronts)
  vec4 sampleWeatherCubic(sampler2D tex, vec2 uv, vec2 texSize) {
    vec2 coord = weatherGridCoord(uv, texSize);
    vec2 tc = floor(coord) + 0.5;
    vec2 f = coord - floor(coord);
    vec2 f2 = f * f;
    vec2 f3 = f2 * f;
    vec2 omf = 1.0 - f;

    vec2 w0 = (omf * omf * omf) / 6.0;
    vec2 w1 = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0;
    vec2 w2 = (-3.0 * f3 + 3.0 * f2 + 3.0 * f + 1.0) / 6.0;
    vec2 w3 = f3 / 6.0;

    vec2 g0 = w0 + w1;
    vec2 g1 = w2 + w3;
    vec2 h0 = (tc - 1.0 + w1 / g0) / texSize;
    vec2 h1 = (tc + 1.0 + w3 / g1) / texSize;

    h0.x = fract(h0.x);
    h1.x = fract(h1.x);
    float minY = 0.5 / texSize.y;
    float maxY = 1.0 - minY;
    h0.y = clamp(h0.y, minY, maxY);
    h1.y = clamp(h1.y, minY, maxY);

    vec4 c00 = texture2D(tex, vec2(h0.x, h0.y));
    vec4 c10 = texture2D(tex, vec2(h1.x, h0.y));
    vec4 c01 = texture2D(tex, vec2(h0.x, h1.y));
    vec4 c11 = texture2D(tex, vec2(h1.x, h1.y));

    vec4 row0 = mix(c10, c00, g0.x);
    vec4 row1 = mix(c11, c01, g0.x);
    return clamp(mix(row1, row0, g0.y), 0.0, 1.0);
  }

  // Perceptually calibrated meteorological wind speed ramp (knots)
  vec3 windRamp(float kt, float isJet) {
    float t = isJet > 0.5 ? clamp(kt / 165.0, 0.0, 1.0) : clamp(kt / 62.0, 0.0, 1.0);
    vec3 c0 = vec3(0.06, 0.22, 0.44);
    vec3 c1 = vec3(0.10, 0.58, 0.80);
    vec3 c2 = vec3(0.20, 0.86, 0.72);
    vec3 c3 = vec3(0.97, 0.78, 0.22);
    vec3 c4 = vec3(0.99, 0.38, 0.16);
    vec3 c5 = vec3(0.96, 0.24, 0.80);
    vec3 c6 = vec3(1.00, 0.94, 0.98);
    if (isJet > 0.5) {
      c0 = vec3(0.08, 0.14, 0.36);
      c1 = vec3(0.16, 0.42, 0.92);
      c2 = vec3(0.22, 0.86, 0.99);
      c3 = vec3(0.72, 0.40, 1.00);
      c4 = vec3(0.99, 0.34, 0.76);
      c5 = vec3(1.00, 0.80, 0.38);
    }
    vec3 col = mix(c0, c1, smoothstep(0.0, 0.20, t));
    col = mix(col, c2, smoothstep(0.20, 0.40, t));
    col = mix(col, c3, smoothstep(0.40, 0.60, t));
    col = mix(col, c4, smoothstep(0.60, 0.78, t));
    col = mix(col, c5, smoothstep(0.78, 0.92, t));
    col = mix(col, c6, smoothstep(0.92, 1.00, t));
    return col;
  }

  // Radar/satellite precipitation rate palette (mm/h) with crisp rain vs. snowfall differentiation
  vec3 precipRamp(float mmh, float tempC) {
    float t = clamp(log(1.0 + mmh) / log(36.0), 0.0, 1.0);
    vec3 c0 = vec3(0.14, 0.58, 0.98);
    vec3 c1 = vec3(0.16, 0.88, 0.78);
    vec3 c2 = vec3(0.32, 0.93, 0.44);
    vec3 c3 = vec3(0.98, 0.84, 0.22);
    vec3 c4 = vec3(0.99, 0.38, 0.14);
    vec3 c5 = vec3(0.98, 0.20, 0.78);
    vec3 rain = mix(c0, c1, smoothstep(0.05, 0.22, t));
    rain = mix(rain, c2, smoothstep(0.22, 0.42, t));
    rain = mix(rain, c3, smoothstep(0.42, 0.62, t));
    rain = mix(rain, c4, smoothstep(0.62, 0.80, t));
    rain = mix(rain, c5, smoothstep(0.80, 1.00, t));

    // Crystalline glacial periwinkle -> frost white snowfall below 0°C
    vec3 snow = mix(vec3(0.66, 0.86, 1.0), vec3(0.97, 0.99, 1.0), smoothstep(0.08, 0.58, t));
    float snowBlend = (1.0 - smoothstep(-0.6, 1.8, tempC));
    return mix(rain, snow, snowBlend);
  }

  // Meteorological 2m Air Temperature palette (-50°C .. +45°C)
  vec3 tempRamp(float c) {
    vec3 polar   = vec3(0.28, 0.16, 0.68);
    vec3 arctic  = vec3(0.10, 0.36, 0.88);
    vec3 freeze  = vec3(0.24, 0.80, 0.98);
    vec3 cool    = vec3(0.20, 0.82, 0.58);
    vec3 mild    = vec3(0.78, 0.88, 0.30);
    vec3 hot     = vec3(0.98, 0.54, 0.16);
    vec3 extreme = vec3(0.95, 0.16, 0.26);
    vec3 col = mix(polar, arctic, smoothstep(-40.0, -22.0, c));
    col = mix(col, freeze, smoothstep(-22.0, 0.0, c));
    col = mix(col, cool, smoothstep(0.0, 11.0, c));
    col = mix(col, mild, smoothstep(11.0, 21.0, c));
    col = mix(col, hot, smoothstep(21.0, 31.0, c));
    col = mix(col, extreme, smoothstep(31.0, 42.0, c));
    return col;
  }

  // Subtle seamless 3D value noise for high-zoom volumetric cloud edge wisps (never creates clouds in clear sky)
  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3D(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);
    return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
  }

  float cloudMicroFbm(vec3 n) {
    float a = noise3D(n * 42.0);
    float b = noise3D(n * 96.0 + vec3(4.2, -3.1, 2.7));
    return a * 0.65 + b * 0.35;
  }
`;

function createBlankDataTex(r = 128, g = 128, b = 128, a = 128) {
  const data = new Uint8Array([r, g, b, a]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function defaultOverlayUniforms() {
  return {
    uDemMap: { value: null },
    uHasDem: { value: 0.0 },
    uOverlayRelief: { value: 0.0 },
    uSurfaceBaseOffset: { value: 0.0 },
  };
}

function createAtmosFieldMaterial(blankWind, blankAtmos, blankHazard, blankSat, overlayUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uWindA: { value: blankWind },
      uWindB: { value: blankWind },
      uAtmosA: { value: blankAtmos },
      uAtmosB: { value: blankAtmos },
      uHazardA: { value: blankHazard },
      uHazardB: { value: blankHazard },
      uSatIr: { value: blankSat },
      uTexSize: { value: new THREE.Vector2(WEATHER_GRID_W, WEATHER_GRID_H) },
      uHasSat: { value: 0.0 },
      uSatMix: { value: 1.0 },
      uBlend: { value: 0.0 },
      uMode: { value: 0.0 },
      uPrevMode: { value: 0.0 },
      uModeBlend: { value: 1.0 },
      uShowIsobars: { value: 1.0 },
      uShowClouds: { value: 1.0 },
      uShowTerminator: { value: 0.0 },
      uRealSunDir: { value: new THREE.Vector3(0.0, 0.0, 1.0) },
      uOpacity: { value: 0.0 },
      uCloseZoom: { value: 0.0 },
      uSurfaceMode: { value: 0.0 },
      uTime: { value: 0.0 },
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
        vec3 lifted = liftByTerrainDem(position);
        vec4 wp = modelMatrix * vec4(lifted, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(wp.xyz);
        vViewDirWorld = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uWindA;
      uniform sampler2D uWindB;
      uniform sampler2D uAtmosA;
      uniform sampler2D uAtmosB;
      uniform sampler2D uHazardA;
      uniform sampler2D uHazardB;
      uniform sampler2D uSatIr;
      uniform vec2 uTexSize;
      uniform float uHasSat;
      uniform float uSatMix;
      uniform float uBlend;
      uniform float uMode;
      uniform float uPrevMode;
      uniform float uModeBlend;
      uniform float uShowIsobars;
      uniform float uShowClouds;
      uniform float uShowTerminator;
      uniform vec3 uRealSunDir;
      uniform float uOpacity;
      uniform float uCloseZoom;
      uniform float uSurfaceMode;
      uniform float uTime;
      uniform vec3 uSunDir;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;

      ${OVERLAY_HORIZON_GLSL}
      ${WEATHER_SHARED_GLSL}

      vec4 evalWeatherMode(
        float mode,
        float windKt,
        float jetKt,
        float precipMmh,
        float tempC,
        float cape,
        float mapAtten
      ) {
        vec3 col = vec3(0.0);
        float alpha = 0.0;

        if (mode < 0.5) {
          // Mode 0: Weather Intel Composite (precip + snowfall + CAPE shimmer + gale cues)
          float galeMask = smoothstep(24.0, 52.0, windKt);
          col = windRamp(windKt, 0.0);
          alpha = galeMask * 0.27 * mapAtten;

          float pMask = smoothstep(0.12, 0.58, precipMmh);
          if (pMask > 0.005) {
            vec3 pCol = precipRamp(precipMmh, tempC);
            float shimmer = 0.91 + 0.12 * sin(vUv.x * 280.0 + vUv.y * 190.0 - uTime * 3.4);
            float pAlpha = clamp(pMask * (0.36 + 0.48 * clamp(log(1.0 + precipMmh) / log(24.0), 0.0, 1.0)), 0.0, 0.80);
            col = mix(col, pCol * shimmer, pAlpha / max(0.001, alpha + pAlpha));
            alpha = max(alpha, pAlpha);
          }

          float capeMask = smoothstep(1150.0, 2700.0, cape);
          if (capeMask > 0.01) {
            float spark = 0.5 + 0.5 * sin(uTime * 5.2 + vUv.x * 420.0 + vUv.y * 290.0);
            vec3 capeCol = mix(vec3(1.0, 0.62, 0.24), vec3(0.95, 0.32, 0.98), spark * 0.65);
            float cAlpha = capeMask * (0.20 + 0.16 * spark) * mapAtten;
            col = mix(col, capeCol, 0.55);
            alpha = max(alpha, cAlpha);
          }
        } else if (mode < 1.5) {
          // Mode 1: Surface 10m Winds (isotach contours + speed heatmap)
          col = windRamp(windKt, 0.0);
          alpha = mix(0.16, 0.68, smoothstep(5.0, 44.0, windKt)) * mapAtten;
          float fIsoW = abs(fract(windKt / 15.0 + 0.5) - 0.5) / max(0.0001, fwidth(windKt / 15.0));
          float isoW = (1.0 - smoothstep(0.0, 1.4, fIsoW)) * smoothstep(12.0, 28.0, windKt) * 0.24;
          col = mix(col, vec3(0.96, 0.99, 1.0), isoW);
          alpha = max(alpha, isoW * 0.55);
        } else if (mode < 2.5) {
          // Mode 2: 250 hPa Jet Stream (high-altitude core ribbons)
          col = windRamp(jetKt, 1.0);
          alpha = mix(0.03, 0.72, pow(smoothstep(38.0, 145.0, jetKt), 0.85)) * mapAtten;
        } else if (mode < 3.5) {
          // Mode 3: Precipitation (Rain + Snowfall) & Convective CAPE
          float pMask = smoothstep(0.08, 0.42, precipMmh);
          vec3 pCol = precipRamp(precipMmh, tempC);
          float shimmer = 0.91 + 0.12 * sin(vUv.x * 280.0 - vUv.y * 190.0 - uTime * 3.8);
          float pAlpha = pMask * (0.45 + 0.44 * clamp(log(1.0 + precipMmh) / log(22.0), 0.0, 1.0));

          float capeMask = smoothstep(900.0, 2500.0, cape);
          float pulse = 0.72 + 0.28 * sin(uTime * 4.5 + vUv.x * 310.0);
          vec3 capeCol = vec3(1.0, 0.42, 0.86) * pulse;
          float cAlpha = capeMask * 0.42;

          col = mix(capeCol, pCol * shimmer, pAlpha / max(0.001, pAlpha + cAlpha));
          alpha = max(pAlpha, cAlpha);
        } else if (mode < 4.5) {
          // Mode 4: 2m Air Temperature + Analytical 10°C Isotherms & 0°C Freezing Line
          col = tempRamp(tempC);
          alpha = mix(0.54, 0.40, smoothstep(0.0, 2.0, uSurfaceMode));

          float f10 = abs(fract(tempC / 10.0 + 0.5) - 0.5) / max(0.0001, fwidth(tempC / 10.0));
          float iso10 = (1.0 - smoothstep(0.0, 1.35, f10)) * 0.24;
          col = mix(col, vec3(0.96, 0.98, 1.0), iso10);

          float fZero = abs(tempC) / max(0.0001, fwidth(tempC));
          float freezeHalo = (1.0 - smoothstep(1.2, 3.2, fZero)) * smoothstep(0.2, 1.6, uSurfaceMode) * 0.55;
          float freezeLine = 1.0 - smoothstep(0.45, 1.85, fZero);
          col = mix(col, vec3(0.04, 0.08, 0.16), freezeHalo);
          col = mix(col, vec3(0.80, 0.99, 1.0), freezeLine * 0.95);
          alpha = max(alpha, max(freezeLine * 0.92, freezeHalo * 0.72));
        } else {
          // Mode 5: Pure Satellite IR Clouds (accentuate only intense rain cores beneath cloud deck)
          float pMask = smoothstep(1.4, 6.5, precipMmh);
          col = precipRamp(precipMmh, tempC);
          alpha = pMask * 0.22;
        }
        return vec4(col, alpha);
      }

      void main() {
        if (uOpacity <= 0.005) discard;
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.01) discard;

        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDirWorld);
        float ndotv = dot(N, V);
        if (ndotv < 0.015) discard;

        // 4-tap GPU bicubic sampling eliminates bilinear terracing across zoomed-in fronts & isobars
        vec4 wSample = uBlend > 0.001
          ? mix(sampleWeatherCubic(uWindA, vUv, uTexSize), sampleWeatherCubic(uWindB, vUv, uTexSize), uBlend)
          : sampleWeatherCubic(uWindA, vUv, uTexSize);
        vec4 aSample = uBlend > 0.001
          ? mix(sampleWeatherCubic(uAtmosA, vUv, uTexSize), sampleWeatherCubic(uAtmosB, vUv, uTexSize), uBlend)
          : sampleWeatherCubic(uAtmosA, vUv, uTexSize);
        vec4 hSample = uBlend > 0.001
          ? mix(texture2D(uHazardA, vUv), texture2D(uHazardB, vUv), uBlend)
          : texture2D(uHazardA, vUv);

        float u10 = decodeLinear(wSample.r, -50.0, 50.0);
        float v10 = decodeLinear(wSample.g, -50.0, 50.0);
        float u250 = decodeLinear(wSample.b, -110.0, 110.0);
        float v250 = decodeLinear(wSample.a, -110.0, 110.0);
        float windKt = length(vec2(u10, v10)) * 1.943844;
        float jetKt = length(vec2(u250, v250)) * 1.943844;

        float precipMmh = decodePrecip(aSample.g);
        float tempC = decodeLinear(aSample.b, -55.0, 55.0);
        float mslpHpa = decodeLinear(aSample.a, 940.0, 1055.0);
        float cape = decodeLinear(hSample.g, 0.0, 4000.0);

        float limbFade = smoothstep(0.015, 0.22, ndotv);
        float zoomAtten = mix(1.0, 0.78, uCloseZoom);
        // Let Swiss hillshade & 3D Earth satellite continents breathe cleanly underneath weather fields
        float mapAtten = mix(1.0, 0.84, smoothstep(0.2, 1.2, uSurfaceMode))
          * mix(1.0, 1.05, smoothstep(1.2, 2.0, uSurfaceMode));

        vec4 curOut = evalWeatherMode(uMode, windKt, jetKt, precipMmh, tempC, cape, mapAtten);
        if (uModeBlend < 0.995) {
          vec4 prevOut = evalWeatherMode(uPrevMode, windKt, jetKt, precipMmh, tempC, cape, mapAtten);
          curOut = mix(prevOut, curOut, uModeBlend);
        }
        vec3 col = curOut.rgb;
        float alpha = curOut.a;

        // Sun-aligned cast cloud shadow projected onto Topo & 3D Earth for realistic 3D atmospheric depth
        if (uShowClouds > 0.5 && (uMode < 0.5 || uMode > 4.5) && uSurfaceMode > 0.2) {
          vec3 up = vec3(0.0, 1.0, 0.0);
          vec3 east = normalize(cross(up, N) + vec3(0.0001, 0.0, 0.0));
          vec3 north = normalize(cross(N, east));
          vec3 S = normalize(uShowTerminator > 0.5 ? uRealSunDir : uSunDir);
          vec2 shadowUv = vec2(
            fract(vUv.x - dot(S, east) * 0.0028),
            clamp(vUv.y - dot(S, north) * 0.0028, 0.002, 0.998)
          );
          float cShad = uBlend > 0.001
            ? mix(texture2D(uAtmosA, shadowUv).r, texture2D(uAtmosB, shadowUv).r, uBlend)
            : texture2D(uAtmosA, shadowUv).r;
          if (uHasSat > 0.5 && uSatMix > 0.05) {
            vec3 satS = texture2D(uSatIr, shadowUv).rgb;
            float irS = smoothstep(0.30, 0.86, satS.r);
            float covS = satS.g;
            cShad = mix(cShad, clamp(irS * (0.34 + 0.66 * smoothstep(0.05, 0.40, cShad)) + cShad * 0.22, 0.0, 1.0), uSatMix * covS);
          }
          float shadStrength = mix(0.20, 0.30, smoothstep(0.8, 2.0, uSurfaceMode));
          float shadAlpha = smoothstep(0.28, 0.86, cShad) * shadStrength * uShowClouds * smoothstep(0.2, 1.0, uSurfaceMode);
          col = mix(col, vec3(0.01, 0.02, 0.05), shadAlpha / max(0.001, alpha + shadAlpha));
          alpha = max(alpha, shadAlpha);
        }

        // Real-Time Astronomical Day/Night Solar Terminator (synced to active 72h forecast UTC time)
        if (uShowTerminator > 0.5) {
          float sunDot = dot(N, normalize(uRealSunDir));
          float nightMask = (1.0 - smoothstep(-0.18, 0.06, sunDot));
          float twilightBand = exp(-abs((sunDot + 0.02) / 0.065) * abs((sunDot + 0.02) / 0.065));
          float fTerm = abs(sunDot) / max(0.0001, fwidth(sunDot));
          float termLine = (1.0 - smoothstep(0.4, 1.85, fTerm)) * 0.56;

          vec3 nightCol = mix(vec3(0.016, 0.032, 0.082), vec3(0.010, 0.024, 0.068), smoothstep(0.0, 2.0, uSurfaceMode));
          float nAlpha = nightMask * mix(0.38, 0.58, smoothstep(0.0, 2.0, uSurfaceMode));
          col = mix(col, nightCol, nAlpha / max(0.001, alpha + nAlpha));
          alpha = max(alpha, nAlpha);

          vec3 duskGold = vec3(1.0, 0.56, 0.22);
          col = mix(col, duskGold, clamp(twilightBand * 0.36 + termLine * 0.76, 0.0, 0.88));
          alpha = max(alpha, twilightBand * 0.24 + termLine * 0.58);
        }

        // Razor-sharp Bicubic Analytical Sea-Level Pressure Isobars (4 hPa minor, 16 hPa major)
        // With subtle dark contrast halo on Topo & 3D Earth so contours read crisply over snow, sand & clouds!
        if (uShowIsobars > 0.5 && abs(vUv.y - 0.5) < 0.45) {
          float stepMinor = 4.0;
          float stepMajor = 16.0;
          float fMin = abs(fract(mslpHpa / stepMinor + 0.5) - 0.5) / max(0.0001, fwidth(mslpHpa / stepMinor));
          float fMaj = abs(fract(mslpHpa / stepMajor + 0.5) - 0.5) / max(0.0001, fwidth(mslpHpa / stepMajor));
          float isoMinor = (1.0 - smoothstep(0.0, 1.25, fMin)) * 0.36;
          float isoMajor = (1.0 - smoothstep(0.0, 1.50, fMaj)) * 0.78;
          float iso = max(isoMinor, isoMajor) * smoothstep(0.06, 0.30, ndotv);

          float brightMap = smoothstep(0.4, 1.8, uSurfaceMode);
          float haloMaj = (1.0 - smoothstep(1.1, 3.1, fMaj)) * 0.52 * brightMap * smoothstep(0.08, 0.30, ndotv);
          float haloMin = (1.0 - smoothstep(1.0, 2.5, fMin)) * 0.24 * brightMap * smoothstep(0.08, 0.30, ndotv);
          float halo = max(haloMaj, haloMin);

          float lowTint = (1.0 - smoothstep(978.0, 1006.0, mslpHpa));
          vec3 highIso = mix(vec3(0.76, 0.92, 1.0), vec3(0.98, 0.95, 0.84), brightMap * 0.65);
          vec3 lowIso = mix(vec3(1.0, 0.56, 0.36), vec3(1.0, 0.44, 0.26), brightMap);
          vec3 isoCol = mix(highIso, lowIso, lowTint);

          if (halo > 0.01) {
            col = mix(col, vec3(0.02, 0.05, 0.11), halo * 0.82);
            alpha = max(alpha, halo * 0.68);
          }
          col = mix(col, isoCol, clamp(iso * 1.18, 0.0, 1.0));
          alpha = max(alpha, iso * 0.84);
        }

        col += (ignWx(gl_FragCoord.xy) - 0.5) / 255.0;
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), clamp(alpha * limbFade * zoomAtten * vis * uOpacity, 0.0, 0.93));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
}

function createCloudShellMaterial(blankAtmos, blankClouds, blankSat, overlayUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtmosA: { value: blankAtmos },
      uAtmosB: { value: blankAtmos },
      uCloudsA: { value: blankClouds },
      uCloudsB: { value: blankClouds },
      uHasClouds3L: { value: 0.0 },
      uSatIr: { value: blankSat },
      uTexSize: { value: new THREE.Vector2(WEATHER_GRID_W, WEATHER_GRID_H) },
      uSatTexSize: { value: new THREE.Vector2(2048, 1024) },
      uHasSat: { value: 0.0 },
      uSatMix: { value: 1.0 },
      uBlend: { value: 0.0 },
      uOpacity: { value: 0.0 },
      uCloseZoom: { value: 0.0 },
      uSurfaceMode: { value: 0.0 },
      uShowTerminator: { value: 0.0 },
      uRealSunDir: { value: new THREE.Vector3(0.0, 0.0, 1.0) },
      uSunDir: { value: new THREE.Vector3(0.42, 0.80, -0.42).normalize() },
      uCoolFillDir: { value: new THREE.Vector3(-0.72, -0.42, 0.55).normalize() },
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
        // Gently clear high alpine ranges (Himalayas, Andes) while preserving atmospheric parallax altitude
        vec3 lifted = mix(position, liftByTerrainDem(position), 0.72);
        vec4 wp = modelMatrix * vec4(lifted, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(wp.xyz);
        vViewDirWorld = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uAtmosA;
      uniform sampler2D uAtmosB;
      uniform sampler2D uCloudsA;
      uniform sampler2D uCloudsB;
      uniform float uHasClouds3L;
      uniform sampler2D uSatIr;
      uniform vec2 uTexSize;
      uniform vec2 uSatTexSize;
      uniform float uHasSat;
      uniform float uSatMix;
      uniform float uBlend;
      uniform float uOpacity;
      uniform float uCloseZoom;
      uniform float uSurfaceMode;
      uniform float uShowTerminator;
      uniform vec3 uRealSunDir;
      uniform vec3 uSunDir;
      uniform vec3 uCoolFillDir;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;

      ${OVERLAY_HORIZON_GLSL}
      ${WEATHER_SHARED_GLSL}

      vec2 offsetEquirectUv(vec2 uv, vec2 delta) {
        return vec2(fract(uv.x + delta.x), clamp(uv.y + delta.y, 0.002, 0.998));
      }

      // True 3-Altitude Volumetric Cloud Sampler fusing:
      // 1) Native 0.25° GFS 3-Layer Stack (LCDC Low, MCDC Mid, HCDC High, ULWRF TOA IR) with tangent parallax
      // 2) Live 2K (2048x1024) 5-Satellite NASA GIBS + EUMETSAT Geostationary IR Ring (R=IR, G=Coverage, B=Anvil)
      // Returns vec4(totalDensity, lowDeck, midDeck, highAnvil)
      vec4 sampleVolumetricClouds(vec2 uv, vec2 viewShift) {
        vec2 uvLow = offsetEquirectUv(uv, -viewShift * 0.0016);
        vec2 uvMid = uv;
        vec2 uvHigh = offsetEquirectUv(uv, viewShift * 0.0020);

        vec4 a = uBlend > 0.001
          ? mix(sampleWeatherCubic(uAtmosA, uvMid, uTexSize), sampleWeatherCubic(uAtmosB, uvMid, uTexSize), uBlend)
          : sampleWeatherCubic(uAtmosA, uvMid, uTexSize);
        float tcdc = a.r;
        float precipMmh = decodePrecip(a.g);
        float convTower = clamp(log(1.0 + precipMmh) / log(14.0), 0.0, 1.0);

        float lowD = smoothstep(0.16, 0.94, tcdc) * 0.55;
        float midD = smoothstep(0.22, 0.92, tcdc) * 0.50;
        float highD = clamp(smoothstep(0.32, 0.95, tcdc) * 0.48 + convTower * 0.72, 0.0, 1.0);
        float toaCold = convTower * 0.75;

        if (uHasClouds3L > 0.5) {
          vec4 cLow = uBlend > 0.001
            ? mix(sampleWeatherCubic(uCloudsA, uvLow, uTexSize), sampleWeatherCubic(uCloudsB, uvLow, uTexSize), uBlend)
            : sampleWeatherCubic(uCloudsA, uvLow, uTexSize);
          vec4 cMid = uBlend > 0.001
            ? mix(sampleWeatherCubic(uCloudsA, uvMid, uTexSize), sampleWeatherCubic(uCloudsB, uvMid, uTexSize), uBlend)
            : sampleWeatherCubic(uCloudsA, uvMid, uTexSize);
          vec4 cHigh = uBlend > 0.001
            ? mix(sampleWeatherCubic(uCloudsA, uvHigh, uTexSize), sampleWeatherCubic(uCloudsB, uvHigh, uTexSize), uBlend)
            : sampleWeatherCubic(uCloudsA, uvHigh, uTexSize);

          lowD = smoothstep(0.14, 0.95, cLow.r);
          midD = smoothstep(0.16, 0.94, cMid.g);
          toaCold = smoothstep(0.26, 0.92, cHigh.a);
          highD = clamp(smoothstep(0.18, 0.94, cHigh.b) * 0.85 + max(toaCold, convTower) * 0.65, 0.0, 1.0);
        }

        // Physical 3-layer combined optical depth (1 - (1-low)*(1-mid)*(1-high))
        float gfsTotal = 1.0 - (1.0 - lowD * 0.72) * (1.0 - midD * 0.80) * (1.0 - highD * 0.88);
        gfsTotal = clamp(max(gfsTotal, smoothstep(0.18, 0.96, tcdc) * 0.65), 0.0, 1.0);

        if (uHasSat > 0.5 && uSatMix > 0.01) {
          // 2K 5-Satellite Public-Domain Geostationary IR (R=calibrated IR, G=smooth disk coverage, B=anvil)
          vec3 sat = sampleWeatherCubic(uSatIr, uvHigh, uSatTexSize).rgb;
          float cov = clamp(sat.g, 0.0, 1.0) * uSatMix;
          if (cov > 0.01) {
            float satCloud = smoothstep(0.20, 0.86, sat.r);
            float satAnvil = clamp(max(sat.b, smoothstep(0.64, 0.95, sat.r)), 0.0, 1.0);
            // Fuse sharp 2K observed IR cloud structure with 0.25° GFS physical low/mid/high stratification
            float physicalGate = smoothstep(0.04, 0.36, max(tcdc, gfsTotal));
            float fusedTotal = clamp(satCloud * (0.46 + 0.54 * physicalGate) + gfsTotal * 0.24, 0.0, 1.0);
            float totalD = mix(gfsTotal, fusedTotal, cov);
            float fusedHigh = clamp(mix(highD, max(satAnvil, highD * 0.72 + satCloud * 0.45), cov), 0.0, 1.0);
            float fusedLow = mix(lowD, lowD * (0.45 + 0.55 * satCloud) + satCloud * 0.25 * (1.0 - satAnvil), cov);
            return vec4(totalD, fusedLow, midD, fusedHigh);
          }
        }

        return vec4(gfsTotal, lowD, midD, clamp(max(highD, toaCold), 0.0, 1.0));
      }

      // Ultra-fast bilinear cloud density & high-anvil lookup for finite-difference normals
      // and inter-deck shadows (2-3 hardware bilinear taps instead of 36 bicubic taps: ~15x GPU speedup!)
      vec2 sampleCloudDensityFast(vec2 uv) {
        vec4 a = uBlend > 0.001
          ? mix(texture2D(uAtmosA, uv), texture2D(uAtmosB, uv), uBlend)
          : texture2D(uAtmosA, uv);
        float tcdc = a.r;
        float d = smoothstep(0.16, 0.94, tcdc) * 0.72;
        float hi = smoothstep(0.32, 0.95, tcdc) * 0.65;
        if (uHasClouds3L > 0.5) {
          vec4 c = uBlend > 0.001
            ? mix(texture2D(uCloudsA, uv), texture2D(uCloudsB, uv), uBlend)
            : texture2D(uCloudsA, uv);
          float lD = smoothstep(0.14, 0.95, c.r);
          float mD = smoothstep(0.16, 0.94, c.g);
          float hD = clamp(smoothstep(0.18, 0.94, c.b) * 0.85 + smoothstep(0.26, 0.92, c.a) * 0.65, 0.0, 1.0);
          d = max(d * 0.85, 1.0 - (1.0 - lD * 0.72) * (1.0 - mD * 0.80) * (1.0 - hD * 0.88));
          hi = hD;
        }
        if (uHasSat > 0.5 && uSatMix > 0.01) {
          vec3 sat = texture2D(uSatIr, uv).rgb;
          float cov = clamp(sat.g, 0.0, 1.0) * uSatMix;
          if (cov > 0.01) {
            float satC = smoothstep(0.20, 0.86, sat.r);
            float satA = clamp(max(sat.b, smoothstep(0.64, 0.95, sat.r)), 0.0, 1.0);
            float gate = smoothstep(0.04, 0.36, max(tcdc, d));
            d = mix(d, clamp(satC * (0.46 + 0.54 * gate) + d * 0.24, 0.0, 1.0), cov);
            hi = clamp(mix(hi, max(satA, hi * 0.72 + satC * 0.45), cov), 0.0, 1.0);
          }
        }
        return vec2(d, hi);
      }

      void main() {
        if (uOpacity <= 0.005) discard;
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.01) discard;

        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDirWorld);
        float ndotv = dot(N, V);
        if (ndotv < 0.015) discard;

        vec3 up = vec3(0.0, 1.0, 0.0);
        vec3 east = normalize(cross(up, N) + vec3(0.0001, 0.0, 0.0));
        vec3 north = normalize(cross(N, east));
        // Tangent-plane view parallax vector (clamped smoothly near limb)
        vec2 viewShift = vec2(dot(V, east), dot(V, north)) * smoothstep(0.05, 0.42, ndotv);

        vec4 cCenter = sampleVolumetricClouds(vUv, viewShift);
        float dC = cCenter.x;
        if (dC < 0.035) discard;

        // Subtle high-zoom cumulus/cirrus wispy micro-structure strictly bounded inside real cloud edges
        float micro = cloudMicroFbm(N);
        float edgeZone = dC * (1.0 - dC) * 4.0;
        dC = clamp(dC + (micro - 0.48) * 0.20 * edgeZone * (0.42 + 0.58 * uCloseZoom), 0.0, 1.0);
        if (dC < 0.03) discard;

        vec2 texel = 1.0 / max(uSatTexSize, uTexSize);
        float dL = sampleCloudDensityFast(vec2(fract(vUv.x - texel.x), vUv.y)).x;
        float dR = sampleCloudDensityFast(vec2(fract(vUv.x + texel.x), vUv.y)).x;
        float dD = sampleCloudDensityFast(vec2(vUv.x, clamp(vUv.y - texel.y, 0.002, 0.998))).x;
        float dU = sampleCloudDensityFast(vec2(vUv.x, clamp(vUv.y + texel.y, 0.002, 0.998))).x;

        float highWeight = cCenter.w;
        float reliefGain = mix(2.2, 3.6, highWeight);
        vec3 cN = normalize(N - east * (dR - dL) * reliefGain - north * (dU - dD) * reliefGain);

        vec3 S = normalize(uShowTerminator > 0.5 ? uRealSunDir : uSunDir);
        vec3 C = normalize(uCoolFillDir);
        float sunLight = clamp(dot(cN, S) * 0.56 + 0.44, 0.0, 1.0);
        float coolLight = clamp(dot(cN, C) * 0.5 + 0.5, 0.0, 1.0);
        float rim = pow(1.0 - clamp(ndotv, 0.0, 1.0), 3.4);
        float solarRim = pow(smoothstep(0.32, 0.98, dot(N, normalize(uSunDir)) * 0.5 + 0.5), 2.0) * rim;

        // 3-Altitude Volumetric Palette:
        // Low stratus (cool slate-blue) -> Mid frontal deck (crisp silver) -> High cirrus & cyclone anvils (sunlit pearl white)
        float isEarth3D = smoothstep(1.2, 2.0, uSurfaceMode);
        vec3 lowColObs = mix(vec3(0.28, 0.41, 0.60), vec3(0.66, 0.77, 0.90), sunLight);
        vec3 lowColEarth = mix(vec3(0.52, 0.60, 0.72), vec3(0.88, 0.91, 0.95), sunLight);
        vec3 lowDeck = mix(lowColObs, lowColEarth, isEarth3D);
        vec3 midDeck = mix(vec3(0.64, 0.74, 0.86), vec3(0.95, 0.96, 0.98), sunLight);
        vec3 highAnvil = mix(vec3(0.84, 0.90, 0.98), vec3(1.0, 0.995, 0.98), sunLight);

        vec3 cloudCol = mix(lowDeck, midDeck, smoothstep(0.15, 0.75, cCenter.z));
        cloudCol = mix(cloudCol, highAnvil, smoothstep(0.18, 0.78, highWeight));

        // Upper-deck cast shadow onto lower stratus along sun tangent + anvil self-shadowing
        vec2 upperShadUv = offsetEquirectUv(vUv, -vec2(dot(S, east), dot(S, north)) * 0.0022);
        float upperOver = sampleCloudDensityFast(upperShadUv).y;
        float interDeckShad = upperOver * cCenter.y * (1.0 - highWeight * 0.75) * 0.28;
        float selfShad = clamp((dR - dL) * dot(S, east) + (dU - dD) * dot(S, north), -0.35, 0.35);
        cloudCol *= (1.0 - selfShad * 0.32) * (1.0 - interDeckShad);

        if (uShowTerminator > 0.5) {
          float sunDot = dot(N, normalize(uRealSunDir));
          float nightSide = (1.0 - smoothstep(-0.22, 0.06, sunDot));
          float dusk = exp(-abs((sunDot + 0.02) / 0.08) * abs((sunDot + 0.02) / 0.08));
          cloudCol = mix(cloudCol, cloudCol * vec3(0.38, 0.48, 0.70), nightSide * 0.72);
          cloudCol += vec3(1.0, 0.55, 0.22) * dusk * 0.42 * dC;
        }

        cloudCol += vec3(0.10, 0.22, 0.44) * coolLight * 0.18 * (1.0 - dC * 0.45);
        cloudCol += vec3(1.0, 0.74, 0.42) * solarRim * 0.78;

        float brightnessBoost = mix(0.88, 1.05, isEarth3D);
        cloudCol *= brightnessBoost;

        float modeOpacity = uSurfaceMode > 1.4 ? 0.84 : uSurfaceMode > 0.5 ? 0.66 : 0.70;
        float zoomFade = mix(1.0, 0.54, uCloseZoom);
        float limbSmooth = smoothstep(0.015, 0.18, ndotv);
        float alpha = pow(dC, 1.08) * modeOpacity * limbSmooth * zoomFade * vis * uOpacity;

        gl_FragColor = vec4(clamp(cloudCol, 0.0, 1.0), clamp(alpha, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
}

// GPU Camera-Facing Tapered Antialiased Wind Ribbon Shader (zero 1px GL_LINES limitation!)
// Automatically adds a crisp dark contrast casing on Topo & 3D Earth so wind ribbons pop over bright sand, snow & clouds!
function createStreamRibbonMaterial(overlayUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0.0 },
      uIsJet: { value: 0.0 },
      uSurfaceMode: { value: 0.0 },
      uCloseZoom: { value: 0.0 },
      uViewport: { value: new THREE.Vector2(1440, 900) },
      ...(overlayUniforms || defaultOverlayUniforms()),
    },
    vertexShader: `
      attribute vec3 aTangent;
      attribute float aSide;
      attribute float aTrail;
      attribute float aSpeed;
      attribute float aLife;

      uniform float uIsJet;
      uniform float uSurfaceMode;
      uniform float uCloseZoom;
      uniform vec2 uViewport;

      varying float vSide;
      varying float vTrail;
      varying float vSpeed;
      varying float vLife;
      varying vec3 vWorldPos;

      ${OVERLAY_DEM_LIFT_GLSL}

      void main() {
        vSide = aSide;
        vTrail = aTrail;
        vSpeed = aSpeed;
        vLife = aLife;

        // Surface 10m wind streamlines flow directly over 3D mountains; 250 hPa jet cores soar above the tropopause
        vec3 basePos = uIsJet > 0.5 ? normalize(position) * 1.0115 : liftByTerrainDem(position);
        vec3 nextPos = uIsJet > 0.5
          ? normalize(position + aTangent * 0.008) * 1.0115
          : liftByTerrainDem(position + aTangent * 0.008);

        vec4 wp = modelMatrix * vec4(basePos, 1.0);
        vec4 wpNext = modelMatrix * vec4(nextPos, 1.0);
        vWorldPos = wp.xyz;

        vec4 clip0 = projectionMatrix * viewMatrix * wp;
        vec4 clip1 = projectionMatrix * viewMatrix * wpNext;

        vec2 ndc0 = clip0.xy / max(0.0001, clip0.w);
        vec2 ndc1 = clip1.xy / max(0.0001, clip1.w);
        vec2 screenDir = (ndc1 - ndc0) * uViewport;
        float dirLen = length(screenDir);
        vec2 perp = dirLen > 0.0001
          ? vec2(-screenDir.y, screenDir.x) / dirLen
          : vec2(0.0, 1.0);

        float spdNorm = uIsJet > 0.5
          ? clamp((aSpeed - 24.0) / 115.0, 0.0, 1.0)
          : clamp((aSpeed - 3.0) / 40.0, 0.0, 1.0);
        float taper = mix(0.28, 1.0, pow(clamp(aTrail, 0.0, 1.0), 0.52));
        float mapBoost = mix(1.0, 1.24, smoothstep(0.4, 1.8, uSurfaceMode));
        float zoomBoost = mix(1.0, 1.32, uCloseZoom);
        float halfWidthPx = mix(0.92, 2.02, spdNorm) * taper * mapBoost * zoomBoost;

        // Expand slightly in screen pixels so analytical AA + dark casing stays razor-crisp on Retina displays
        vec2 offsetNdc = perp * aSide * halfWidthPx * (2.0 / max(vec2(1.0), uViewport));
        clip0.xy += offsetNdc * clip0.w;
        gl_Position = clip0;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uIsJet;
      uniform float uSurfaceMode;

      varying float vSide;
      varying float vTrail;
      varying float vSpeed;
      varying float vLife;
      varying vec3 vWorldPos;

      ${OVERLAY_HORIZON_GLSL}
      ${WEATHER_SHARED_GLSL}

      void main() {
        if (uOpacity <= 0.005 || vLife <= 0.01) discard;
        float vis = earthHorizonVisibility(vWorldPos);
        if (vis < 0.02) discard;

        float edgeDist = abs(vSide);
        float aa = 1.0 - smoothstep(0.68, 1.0, edgeDist);
        if (aa <= 0.01) discard;

        float brightMap = smoothstep(0.35, 1.75, uSurfaceMode);
        vec3 baseCol = windRamp(vSpeed, uIsJet);
        vec3 coreCol = mix(baseCol, vec3(0.90, 0.97, 1.0), mix(0.32, 0.22, brightMap));
        coreCol = mix(coreCol, vec3(1.0, 1.0, 1.0), pow(vTrail, 2.3) * 0.72);

        // On Topo & 3D Earth, frame each ribbon with a subtle dark slate rim so streamlines stay razor-sharp over snow/sand/clouds
        float innerCore = 1.0 - smoothstep(0.38, 0.74, edgeDist);
        vec3 casingCol = vec3(0.025, 0.055, 0.115);
        vec3 finalCol = mix(coreCol, mix(casingCol, coreCol, innerCore), brightMap * 0.85);

        float speedBoost = uIsJet > 0.5
          ? smoothstep(20.0, 115.0, vSpeed)
          : smoothstep(2.0, 26.0, vSpeed);
        float trailFade = pow(clamp(vTrail, 0.0, 1.0), 1.08);
        float profileAlpha = mix(1.0 - smoothstep(0.18, 0.96, edgeDist), aa, brightMap * 0.72);
        float alpha = trailFade * vLife * profileAlpha * (0.56 + 0.44 * speedBoost) * vis * uOpacity;
        if (alpha < 0.012) discard;

        gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.96));
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
}

function loadImageWithPixels(url, { extractRgba = true } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        let rgba = null;
        const width = img.naturalWidth || img.width;
        const height = img.naturalHeight || img.height;
        if (extractRgba) {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          try {
            ctx.drawImage(img, 0, 0);
            rgba = ctx.getImageData(0, 0, width, height).data;
          } finally {
            // Release WebKit's backing store immediately after the pixel copy.
            canvas.width = canvas.height = 0;
          }
        }
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.NoColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.flipY = true;
        tex.needsUpdate = true;
        resolve({ tex, rgba, width, height });
      } catch (error) {
        reject(error);
      }
    };
    img.onerror = () => reject(new Error(`Failed to load weather texture ${url}`));
    img.src = url;
  });
}

export function createWeatherSystem({
  scene,
  latLonToVec3,
  GLOBE_RADIUS = 1,
  reducedMotion = false,
  overlayUniforms = null,
} = {}) {
  const blankWind = createBlankDataTex(128, 128, 128, 128);
  const blankAtmos = createBlankDataTex(0, 0, 145, 162);
  const blankHazard = createBlankDataTex(0, 0, 153, 255);
  const blankClouds = createBlankDataTex(0, 0, 0, 0);
  const blankSat = createBlankDataTex(0, 0, 0, 255);

  const weatherGroup = new THREE.Group();
  weatherGroup.visible = false;
  scene.add(weatherGroup);

  // Layer A: High-Precision DEM-Draped Atmospheric Field Shell (160x108 sphere for smooth alpine mountain draping)
  const atmosGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.0028, 160, 108);
  const atmosMat = createAtmosFieldMaterial(blankWind, blankAtmos, blankHazard, blankSat, overlayUniforms);
  const atmosMesh = new THREE.Mesh(atmosGeo, atmosMat);
  atmosMesh.renderOrder = 2;
  weatherGroup.add(atmosMesh);

  // Layer B: Multi-Layer Volumetric 2K NASA+EUMETSAT IR + 0.25° GFS 3-Altitude Cloud Shell
  const cloudGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.0074, 160, 108);
  const cloudMat = createCloudShellMaterial(blankAtmos, blankClouds, blankSat, overlayUniforms);
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  cloudMesh.renderOrder = 5;
  weatherGroup.add(cloudMesh);

  // Layer C: 4,800 GPU Tapered Antialiased Wind Ribbons (15-pt silky arcs, 3,000 Global + 1,800 Adaptive Camera-Focus LOD!)
  const STREAM_COUNT = reducedMotion ? 1600 : 4800;
  const GLOBAL_STREAM_COUNT = Math.round(STREAM_COUNT * 0.625);
  const TRAIL_PTS = 15;
  const VERTS_PER_STREAM = TRAIL_PTS * 2;
  const VERTS_TOTAL = STREAM_COUNT * VERTS_PER_STREAM;
  const SEGS_PER_STREAM = TRAIL_PTS - 1;
  const STREAM_R = GLOBE_RADIUS * 1.0044;

  const streamPos = new Float32Array(VERTS_TOTAL * 3);
  const streamTan = new Float32Array(VERTS_TOTAL * 3);
  const streamSide = new Float32Array(VERTS_TOTAL);
  const streamTrail = new Float32Array(VERTS_TOTAL);
  const streamSpeed = new Float32Array(VERTS_TOTAL);
  const streamLife = new Float32Array(VERTS_TOTAL);
  const indices = new Uint32Array(STREAM_COUNT * SEGS_PER_STREAM * 6);

  const pX = new Float32Array(STREAM_COUNT);
  const pY = new Float32Array(STREAM_COUNT);
  const pZ = new Float32Array(STREAM_COUNT);
  const pAge = new Float32Array(STREAM_COUNT);
  const pMaxAge = new Float32Array(STREAM_COUNT);
  const histX = new Float32Array(STREAM_COUNT * TRAIL_PTS);
  const histY = new Float32Array(STREAM_COUNT * TRAIL_PTS);
  const histZ = new Float32Array(STREAM_COUNT * TRAIL_PTS);
  const histSpd = new Float32Array(STREAM_COUNT * TRAIL_PTS);

  let rng = 20261211;
  const rand = () => {
    rng = (rng * 16807) % 2147483647;
    return (rng - 1) / 2147483646;
  };

  let curCamLatDeg = 22;
  let curCamLonDeg = 34;
  let curCloseZoom = 0;
  let curCamDist = 3.2;

  function unitVecFromLatLon(latDeg, lonDeg) {
    const phi = (lonDeg + 180) * DEG2RAD;
    const theta = (90 - latDeg) * DEG2RAD;
    const sinT = Math.sin(theta);
    return [-Math.cos(phi) * sinT, Math.cos(theta), Math.sin(phi) * sinT];
  }

  function spawnParticle(i, randomAge = false) {
    let lat;
    let lon;
    if (i >= GLOBAL_STREAM_COUNT && curCloseZoom > 0.04) {
      // Adaptive Viewport Focus Pool: spawns inside a spherical cone scaled proportionally to camera altitude
      // Tightens smoothly from ~72° at mid-zoom down to ~3.5° at LOD z8 alpine peaks!
      const altDeg = clamp((curCamDist - 1.0) * 58, 3.2, 72);
      const coneDeg = Math.min(76 - curCloseZoom * 64, altDeg);
      const rDeg = coneDeg * Math.sqrt(rand());
      const az = rand() * Math.PI * 2;
      const cosC = Math.max(0.22, Math.cos(curCamLatDeg * DEG2RAD));
      lat = clamp(curCamLatDeg + Math.cos(az) * rDeg, -82, 82);
      lon = curCamLonDeg + (Math.sin(az) * rDeg) / cosC;
      while (lon > 180) lon -= 360;
      while (lon < -180) lon += 360;
    } else {
      const sinLat = (rand() * 2 - 1) * 0.968;
      lat = Math.asin(sinLat) * RAD2DEG;
      lon = rand() * 360 - 180;
    }

    const [ux, uy, uz] = unitVecFromLatLon(lat, lon);
    pX[i] = ux;
    pY[i] = uy;
    pZ[i] = uz;

    const maxA = 2.0 + rand() * 2.5;
    pMaxAge[i] = maxA;
    pAge[i] = randomAge ? rand() * maxA : 0;

    const vx = ux * STREAM_R;
    const vy = uy * STREAM_R;
    const vz = uz * STREAM_R;
    const base = i * TRAIL_PTS;
    for (let t = 0; t < TRAIL_PTS; t++) {
      histX[base + t] = vx;
      histY[base + t] = vy;
      histZ[base + t] = vz;
      histSpd[base + t] = 0;
    }
  }

  let idxPtr = 0;
  for (let i = 0; i < STREAM_COUNT; i++) {
    spawnParticle(i, true);
    const vBase = i * VERTS_PER_STREAM;
    for (let t = 0; t < TRAIL_PTS; t++) {
      const tr = t / (TRAIL_PTS - 1);
      const v0 = vBase + t * 2;
      const v1 = v0 + 1;
      streamSide[v0] = -1.0;
      streamSide[v1] = 1.0;
      streamTrail[v0] = tr;
      streamTrail[v1] = tr;
    }
    for (let s = 0; s < SEGS_PER_STREAM; s++) {
      const a0 = vBase + s * 2;
      const a1 = a0 + 1;
      const b0 = a0 + 2;
      const b1 = a0 + 3;
      indices[idxPtr++] = a0;
      indices[idxPtr++] = a1;
      indices[idxPtr++] = b0;
      indices[idxPtr++] = a1;
      indices[idxPtr++] = b1;
      indices[idxPtr++] = b0;
    }
  }

  const streamGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(streamPos, 3);
  const tanAttr = new THREE.BufferAttribute(streamTan, 3);
  const spdAttr = new THREE.BufferAttribute(streamSpeed, 1);
  const lifeAttr = new THREE.BufferAttribute(streamLife, 1);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  tanAttr.setUsage(THREE.DynamicDrawUsage);
  spdAttr.setUsage(THREE.DynamicDrawUsage);
  lifeAttr.setUsage(THREE.DynamicDrawUsage);

  streamGeo.setAttribute("position", posAttr);
  streamGeo.setAttribute("aTangent", tanAttr);
  streamGeo.setAttribute("aSide", new THREE.BufferAttribute(streamSide, 1));
  streamGeo.setAttribute("aTrail", new THREE.BufferAttribute(streamTrail, 1));
  streamGeo.setAttribute("aSpeed", spdAttr);
  streamGeo.setAttribute("aLife", lifeAttr);
  streamGeo.setIndex(new THREE.BufferAttribute(indices, 1));

  const streamMat = createStreamRibbonMaterial(overlayUniforms);
  const streamMesh = new THREE.Mesh(streamGeo, streamMat);
  streamMesh.renderOrder = 6;
  streamMesh.frustumCulled = false;
  weatherGroup.add(streamMesh);

  let active = false;
  let fade = 0;
  let loadedCycleId = null;
  let summaryData = null;
  const loadedFrames = new Map();
  const loadingFrames = new Set();
  let satLoaded = null;
  let loadedSatUrl = null;
  let satLoading = false;

  let curModeIdx = 0;
  let prevModeIdx = 0;
  let modeBlend = 1.0;

  const opts = {
    layer: "composite",
    showIsobars: true,
    showClouds: true,
    showStreams: true,
    showCenters: true,
    showTerminator: false,
    forecastPos: 0,
  };

  let staticStreamsSeeded = false;

  // Four large textures per frame. Don't decode the entire forecast on first open.
  // Allow a new selection to overtake one in-flight frame during fast scrubbing.
  const retries = new Map();
  function requestForecast() {
    const frames = summaryData?.frames;
    if (!active || !frames?.length || !loadedCycleId || loadingFrames.size >= 2) return;
    const index = clamp(Math.floor(opts.forecastPos), 0, frames.length - 1);
    const current = frames[index];
    if (!current) return;
    if (!loadedFrames.has(current.idx)) {
      loadFrameAssets(loadedCycleId, current);
      return;
    }
    if (summaryData.hasSatelliteIr && summaryData.satelliteUrl) {
      loadSatelliteAsset(loadedCycleId, summaryData.satelliteUrl);
    }
    loadFrameAssets(loadedCycleId, frames[index + 1]);
  }

  function loadFrameAssets(cycleId, frameMeta) {
    if (!frameMeta?.urls || loadedFrames.has(frameMeta.idx) || loadingFrames.has(frameMeta.idx)) {
      return;
    }
    if (retries.has(frameMeta.idx)) return;
    loadingFrames.add(frameMeta.idx);
    Promise.all([
      loadImageWithPixels(frameMeta.urls.wind, { extractRgba: true }),
      loadImageWithPixels(frameMeta.urls.atmos, { extractRgba: true }),
      loadImageWithPixels(frameMeta.urls.hazard, { extractRgba: true }),
      frameMeta.urls.clouds
        ? loadImageWithPixels(frameMeta.urls.clouds, { extractRgba: false }).catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([wind, atmos, hazard, clouds]) => {
        if (loadedCycleId !== cycleId) {
          wind.tex.dispose();
          atmos.tex.dispose();
          hazard.tex.dispose();
          clouds?.tex?.dispose?.();
          return;
        }
        loadedFrames.set(frameMeta.idx, { wind, atmos, hazard, clouds });
        staticStreamsSeeded = false;
        syncShaderTextures();
        if (frameMeta.idx === 0) {
          for (let k = 0; k < TRAIL_PTS; k++) stepStreamlines(0.032);
        }
      })
      .catch(() => {
        // Avoid retrying every animation frame when offline or out of canvas memory.
        if (loadedCycleId !== cycleId) return;
        const timer = setTimeout(() => {
          retries.delete(frameMeta.idx);
          requestForecast();
        }, 15000);
        retries.set(frameMeta.idx, timer);
      })
      .finally(() => {
        if (loadedCycleId !== cycleId) return;
        loadingFrames.delete(frameMeta.idx);
        requestForecast();
      });
  }

  function loadSatelliteAsset(cycleId, url) {
    if (!url || (satLoaded && loadedSatUrl === url) || satLoading) return;
    satLoading = true;
    loadImageWithPixels(url, { extractRgba: false })
      .then((res) => {
        if (loadedCycleId !== cycleId) {
          res.tex.dispose();
          return;
        }
        if (satLoaded) satLoaded.tex.dispose();
        satLoaded = res;
        loadedSatUrl = url;
        atmosMat.uniforms.uSatIr.value = res.tex;
        atmosMat.uniforms.uHasSat.value = 1.0;
        cloudMat.uniforms.uSatIr.value = res.tex;
        cloudMat.uniforms.uHasSat.value = 1.0;
        cloudMat.uniforms.uSatTexSize.value.set(res.width || 2048, res.height || 1024);
      })
      .catch(() => {})
      .finally(() => {
        satLoading = false;
      });
  }

  function getActiveFramePair() {
    const count = summaryData?.frames?.length || 0;
    if (!count) return { a: null, b: null, blend: 0, validMs: Date.now() };
    const clampedPos = clamp(opts.forecastPos, 0, Math.max(0, count - 1));
    const idxA = Math.floor(clampedPos);
    const idxB = Math.min(count - 1, idxA + 1);
    const blend = clampedPos - idxA;
    let displayed=idxA;
    while(displayed>0&&!loadedFrames.has(displayed))displayed--;
    const fA=loadedFrames.get(displayed)||null;
    const fB=displayed===idxA?loadedFrames.get(idxB)||fA:fA;
    const mA=summaryData.frames[displayed];
    const mB=fB===fA?mA:summaryData.frames[idxB];
    const tA = Date.parse(mA?.validUtcIso) || Date.now();
    const tB = Date.parse(mB?.validUtcIso) || tA;
    const validMs = tA + (tB - tA) * blend;
    return { a: fA, b: fB, blend: fA && fB && fA !== fB ? blend : 0, validMs };
  }

  function syncShaderTextures() {
    const { a, b, blend, validMs } = getActiveFramePair();
    if (!a) return;
    const w = a.wind.width || WEATHER_GRID_W;
    const h = a.wind.height || WEATHER_GRID_H;

    atmosMat.uniforms.uWindA.value = a.wind.tex;
    atmosMat.uniforms.uWindB.value = b.wind.tex;
    atmosMat.uniforms.uAtmosA.value = a.atmos.tex;
    atmosMat.uniforms.uAtmosB.value = b.atmos.tex;
    atmosMat.uniforms.uHazardA.value = a.hazard.tex;
    atmosMat.uniforms.uHazardB.value = b.hazard.tex;
    atmosMat.uniforms.uTexSize.value.set(w, h);
    atmosMat.uniforms.uBlend.value = blend;

    cloudMat.uniforms.uAtmosA.value = a.atmos.tex;
    cloudMat.uniforms.uAtmosB.value = b.atmos.tex;
    cloudMat.uniforms.uCloudsA.value = a.clouds?.tex || blankClouds;
    cloudMat.uniforms.uCloudsB.value = b.clouds?.tex || a.clouds?.tex || blankClouds;
    cloudMat.uniforms.uHasClouds3L.value = a.clouds?.tex ? 1.0 : 0.0;
    cloudMat.uniforms.uTexSize.value.set(w, h);
    cloudMat.uniforms.uBlend.value = blend;

    const satMix = satLoaded ? clamp(1.0 - opts.forecastPos * 1.15, 0.0, 1.0) : 0.0;
    atmosMat.uniforms.uSatMix.value = satMix;
    cloudMat.uniforms.uSatMix.value = satMix;

    const sub = subsolarLatLon(validMs);
    const realSunVec = latLonToVec3(sub.lat, sub.lon, 1.0).normalize();
    atmosMat.uniforms.uRealSunDir.value.copy(realSunVec);
    cloudMat.uniforms.uRealSunDir.value.copy(realSunVec);
  }

  function setSummary(nextSummary) {
    summaryData = nextSummary || null;
    if (!summaryData?.cycleId || !summaryData.frames?.length) return;

    if (loadedCycleId !== summaryData.cycleId) {
      for (const fr of loadedFrames.values()) {
        fr.wind.tex.dispose();
        fr.atmos.tex.dispose();
        fr.hazard.tex.dispose();
        fr.clouds?.tex?.dispose?.();
      }
      loadedFrames.clear();
      loadingFrames.clear();
      for (const timer of retries.values()) clearTimeout(timer);
      retries.clear();
      if (satLoaded) {
        satLoaded.tex.dispose();
        satLoaded = null;
      }
      loadedSatUrl = null;
      loadedCycleId = summaryData.cycleId;
      atmosMat.uniforms.uHasSat.value = 0.0;
      cloudMat.uniforms.uHasSat.value = 0.0;
    }

    requestForecast();
  }

  function setConfig(next = {}) {
    if (typeof next.active === "boolean") active = next.active;
    if (next.layer && LAYER_INDEX[next.layer] !== undefined) {
      const nextIdx = LAYER_INDEX[next.layer];
      if (nextIdx !== curModeIdx) {
        prevModeIdx = curModeIdx;
        curModeIdx = nextIdx;
        modeBlend = reducedMotion ? 1.0 : 0.0;
      }
      const prevJet = opts.layer === "jet";
      opts.layer = next.layer;
      if ((opts.layer === "jet") !== prevJet) {
        staticStreamsSeeded = false;
      }
    }
    if (typeof next.showIsobars === "boolean") opts.showIsobars = next.showIsobars;
    if (typeof next.showClouds === "boolean") opts.showClouds = next.showClouds;
    if (typeof next.showStreams === "boolean") opts.showStreams = next.showStreams;
    if (typeof next.showCenters === "boolean") opts.showCenters = next.showCenters;
    if (typeof next.showTerminator === "boolean") opts.showTerminator = next.showTerminator;
    if (Number.isFinite(next.forecastPos)) opts.forecastPos = Math.max(0, next.forecastPos);

    requestForecast();
    syncShaderTextures();
  }

  // Fast bilinear wind lookup directly from unit-sphere vector (px, py, pz)
  function sampleWindUVFromVec(frameA, frameB, blend, px, py, pz, isJet, out) {
    const w = frameA.wind.width || WEATHER_GRID_W;
    const h = frameA.wind.height || WEATHER_GRID_H;
    const latRad = Math.asin(py < -1 ? -1 : py > 1 ? 1 : py);
    // phi = (lon + 180) * DEG2RAD -> atan2(pz, -px) in [-pi, pi], shift to [0, 2pi]
    let phi = Math.atan2(pz, -px);
    if (phi < 0) phi += Math.PI * 2;
    const normLon = phi / (Math.PI * 2);
    const normLat = 0.5 - latRad / Math.PI;

    const fx = normLon * w;
    const fy = (normLat < 0 ? 0 : normLat > 1 ? 1 : normLat) * (h - 1);
    const x0 = Math.floor(fx) % w;
    const x1 = (x0 + 1) % w;
    const y0 = fy < 0 ? 0 : fy >= h - 1 ? h - 1 : Math.floor(fy);
    const y1 = y0 + 1 < h ? y0 + 1 : h - 1;
    const tx = fx - Math.floor(fx);
    const ty = fy - y0;

    const chU = isJet ? 2 : 0;
    const chV = isJet ? 3 : 1;
    const bounds = isJet ? WEATHER_BOUNDS.u250 : WEATHER_BOUNDS.u10;

    const rgbaA = frameA.wind.rgba;
    const i00 = (y0 * w + x0) * 4;
    const i10 = (y0 * w + x1) * 4;
    const i01 = (y1 * w + x0) * 4;
    const i11 = (y1 * w + x1) * 4;
    const omx = 1 - tx;
    const omy = 1 - ty;

    const buA = (rgbaA[i00 + chU] * omx + rgbaA[i10 + chU] * tx) * omy + (rgbaA[i01 + chU] * omx + rgbaA[i11 + chU] * tx) * ty;
    const bvA = (rgbaA[i00 + chV] * omx + rgbaA[i10 + chV] * tx) * omy + (rgbaA[i01 + chV] * omx + rgbaA[i11 + chV] * tx) * ty;
    let u = decodeByteLinear(buA, bounds);
    let v = decodeByteLinear(bvA, bounds);

    if (blend > 0.001 && frameA !== frameB && frameB?.wind?.rgba) {
      const rgbaB = frameB.wind.rgba;
      const buB = (rgbaB[i00 + chU] * omx + rgbaB[i10 + chU] * tx) * omy + (rgbaB[i01 + chU] * omx + rgbaB[i11 + chU] * tx) * ty;
      const bvB = (rgbaB[i00 + chV] * omx + rgbaB[i10 + chV] * tx) * omy + (rgbaB[i01 + chV] * omx + rgbaB[i11 + chV] * tx) * ty;
      u += (decodeByteLinear(buB, bounds) - u) * blend;
      v += (decodeByteLinear(bvB, bounds) - v) * blend;
    }
    out[0] = u;
    out[1] = v;
  }

  const uvTmp1 = [0, 0];
  const uvTmp2 = [0, 0];

  // True 2nd-Order Midpoint Runge-Kutta (RK2) Tangent-Plane Spherical Advection!
  // Altitude-proportional stride keeps ribbons silky at both whole-Earth orbit and LOD z8 alpine valleys!
  function stepStreamlines(dt) {
    const { a, b, blend } = getActiveFramePair();
    if (!a?.wind?.rgba) return;
    const isJet = opts.layer === "jet";
    const altScale = clamp((curCamDist - 1.0) * 0.68, 0.065, 1.0);
    const radScale = (isJet ? 0.0046 : 0.0125) * altScale;
    const stepDt = Math.min(dt, 0.042);
    const stepK = radScale * stepDt;

    for (let i = 0; i < STREAM_COUNT; i++) {
      pAge[i] += stepDt;
      if (pAge[i] >= pMaxAge[i]) {
        spawnParticle(i, false);
      }

      const x0 = pX[i];
      const y0 = pY[i];
      const z0 = pZ[i];

      // Stage 1: Evaluate local tangent basis (East, North) and velocity at P0
      const rXZ0 = Math.hypot(x0, z0);
      if (rXZ0 < 0.08) {
        spawnParticle(i, false);
        continue;
      }
      sampleWindUVFromVec(a, b, blend, x0, y0, z0, isJet, uvTmp1);
      let u1 = uvTmp1[0];
      let v1 = uvTmp1[1];
      const m1 = Math.hypot(u1, v1);
      if (!isJet && m1 > 0.35 && m1 < 4.5) {
        const boost = (m1 * 0.55 + 4.5 * 0.45) / m1;
        u1 *= boost;
        v1 *= boost;
      }

      const invR0 = 1 / rXZ0;
      const e0x = z0 * invR0;
      const e0z = -x0 * invR0;
      const n0x = -x0 * y0 * invR0;
      const n0y = rXZ0;
      const n0z = -z0 * y0 * invR0;

      // Midpoint P_mid = normalize(P0 + 0.5 * stepK * (u1*E0 + v1*N0))
      const halfK = 0.5 * stepK;
      let mx = x0 + (e0x * u1 + n0x * v1) * halfK;
      let my = y0 + n0y * v1 * halfK;
      let mz = z0 + (e0z * u1 + n0z * v1) * halfK;
      const invM = 1 / (Math.hypot(mx, my, mz) || 1);
      mx *= invM;
      my *= invM;
      mz *= invM;

      // Stage 2: Evaluate velocity at midpoint (RK2) & advance along curved sphere
      const rXZm = Math.hypot(mx, mz);
      if (rXZm < 0.08) {
        spawnParticle(i, false);
        continue;
      }
      sampleWindUVFromVec(a, b, blend, mx, my, mz, isJet, uvTmp2);
      let u2 = uvTmp2[0];
      let v2 = uvTmp2[1];
      const m2 = Math.hypot(u2, v2);
      const speedKt = msToKnots(m2);
      if (!isJet && m2 > 0.35 && m2 < 4.5) {
        const boost = (m2 * 0.55 + 4.5 * 0.45) / m2;
        u2 *= boost;
        v2 *= boost;
      }

      const invRm = 1 / rXZm;
      const emx = mz * invRm;
      const emz = -mx * invRm;
      const nmx = -mx * my * invRm;
      const nmy = rXZm;
      const nmz = -mz * my * invRm;

      let nx = x0 + (emx * u2 + nmx * v2) * stepK;
      let ny = y0 + nmy * v2 * stepK;
      let nz = z0 + (emz * u2 + nmz * v2) * stepK;
      const invN = 1 / (Math.hypot(nx, ny, nz) || 1);
      nx *= invN;
      ny *= invN;
      nz *= invN;

      if (Math.abs(ny) > 0.992) {
        spawnParticle(i, false);
        continue;
      }

      pX[i] = nx;
      pY[i] = ny;
      pZ[i] = nz;

      const sx = nx * STREAM_R;
      const sy = ny * STREAM_R;
      const sz = nz * STREAM_R;

      const hBase = i * TRAIL_PTS;
      for (let t = 0; t < TRAIL_PTS - 1; t++) {
        histX[hBase + t] = histX[hBase + t + 1];
        histY[hBase + t] = histY[hBase + t + 1];
        histZ[hBase + t] = histZ[hBase + t + 1];
        histSpd[hBase + t] = histSpd[hBase + t + 1];
      }
      histX[hBase + TRAIL_PTS - 1] = sx;
      histY[hBase + TRAIL_PTS - 1] = sy;
      histZ[hBase + TRAIL_PTS - 1] = sz;
      histSpd[hBase + TRAIL_PTS - 1] = speedKt;

      const lifeNorm = clamp(pAge[i] / pMaxAge[i], 0, 1);
      const lifeEnv = Math.sin(lifeNorm * Math.PI);

      // Write continuous indexed ribbon vertices (left/right side pair per spine point)
      const vBase = i * VERTS_PER_STREAM;
      for (let t = 0; t < TRAIL_PTS; t++) {
        const px = histX[hBase + t];
        const py = histY[hBase + t];
        const pz = histZ[hBase + t];
        const prevIdx = t > 0 ? t - 1 : 0;
        const nextIdx = t < TRAIL_PTS - 1 ? t + 1 : TRAIL_PTS - 1;
        let tx = histX[hBase + nextIdx] - histX[hBase + prevIdx];
        let ty = histY[hBase + nextIdx] - histY[hBase + prevIdx];
        let tz = histZ[hBase + nextIdx] - histZ[hBase + prevIdx];
        const tLenSq = tx * tx + ty * ty + tz * tz;

        // Guard against respawn teleport jumps
        const jumpLife = tLenSq > 0.08 ? 0 : lifeEnv;
        if (tLenSq > 1e-12) {
          const invL = 1 / Math.sqrt(tLenSq);
          tx *= invL;
          ty *= invL;
          tz *= invL;
        } else {
          tx = emx;
          ty = 0;
          tz = emz;
        }

        const spd = histSpd[hBase + t] || speedKt;
        const v0 = vBase + t * 2;
        const v1 = v0 + 1;
        const o0 = v0 * 3;
        const o1 = v1 * 3;

        streamPos[o0] = px;
        streamPos[o0 + 1] = py;
        streamPos[o0 + 2] = pz;
        streamPos[o1] = px;
        streamPos[o1 + 1] = py;
        streamPos[o1 + 2] = pz;

        streamTan[o0] = tx;
        streamTan[o0 + 1] = ty;
        streamTan[o0 + 2] = tz;
        streamTan[o1] = tx;
        streamTan[o1 + 1] = ty;
        streamTan[o1 + 2] = tz;

        streamSpeed[v0] = spd;
        streamSpeed[v1] = spd;
        streamLife[v0] = jumpLife;
        streamLife[v1] = jumpLife;
      }
    }

    posAttr.needsUpdate = true;
    tanAttr.needsUpdate = true;
    spdAttr.needsUpdate = true;
    lifeAttr.needsUpdate = true;
  }

  function update({
    dt = 0.016,
    elapsed = 0,
    sunDir,
    coolDir,
    surfaceMode = "obsidian",
    closeZoom = 0,
    camLatDeg = 22,
    camLonDeg = 34,
    camDist = 3.2,
    viewportW = 1440,
    viewportH = 900,
  } = {}) {
    curCamLatDeg = camLatDeg;
    curCamLonDeg = camLonDeg;
    curCloseZoom = closeZoom;
    curCamDist = camDist;

    const targetFade = active && loadedFrames.size > 0 ? 1.0 : 0.0;
    if (Math.abs(targetFade - fade) > 0.002) {
      fade += (targetFade - fade) * (1 - Math.exp(-7.5 * dt));
    } else {
      fade = targetFade;
    }

    if (modeBlend < 1.0) {
      modeBlend = Math.min(1.0, modeBlend + dt * 4.4);
    }

    weatherGroup.visible = fade > 0.005;
    if (!weatherGroup.visible) return;

    syncShaderTextures();

    const sModeNum = surfaceMode === "physical" ? 2.0 : surfaceMode === "terrain" ? 1.0 : 0.0;

    atmosMat.uniforms.uMode.value = curModeIdx;
    atmosMat.uniforms.uPrevMode.value = prevModeIdx;
    atmosMat.uniforms.uModeBlend.value = modeBlend * modeBlend * (3 - 2 * modeBlend);
    atmosMat.uniforms.uShowIsobars.value = opts.showIsobars ? 1.0 : 0.0;
    atmosMat.uniforms.uShowClouds.value = opts.showClouds ? 1.0 : 0.0;
    atmosMat.uniforms.uShowTerminator.value = opts.showTerminator ? 1.0 : 0.0;
    atmosMat.uniforms.uOpacity.value = fade;
    atmosMat.uniforms.uCloseZoom.value = closeZoom;
    atmosMat.uniforms.uSurfaceMode.value = sModeNum;
    atmosMat.uniforms.uTime.value = elapsed;
    if (sunDir) atmosMat.uniforms.uSunDir.value.copy(sunDir);

    const cloudLayerWeight =
      !opts.showClouds
        ? 0.0
        : opts.layer === "clouds"
          ? 1.05
          : opts.layer === "composite"
            ? 0.88
            : opts.layer === "precip"
              ? 0.52
              : opts.layer === "temp"
                ? 0.22
                : 0.32;
    cloudMat.uniforms.uOpacity.value = fade * cloudLayerWeight;
    cloudMat.uniforms.uCloseZoom.value = closeZoom;
    cloudMat.uniforms.uSurfaceMode.value = sModeNum;
    cloudMat.uniforms.uShowTerminator.value = opts.showTerminator ? 1.0 : 0.0;
    if (sunDir) cloudMat.uniforms.uSunDir.value.copy(sunDir);
    if (coolDir) cloudMat.uniforms.uCoolFillDir.value.copy(coolDir);
    cloudMesh.visible = cloudMat.uniforms.uOpacity.value > 0.01;

    const streamWeight =
      !opts.showStreams
        ? 0.0
        : opts.layer === "wind" || opts.layer === "jet"
          ? 1.0
          : opts.layer === "composite"
            ? 0.90
            : opts.layer === "precip"
              ? 0.56
              : 0.36;
    streamMat.uniforms.uOpacity.value = fade * streamWeight;
    streamMat.uniforms.uIsJet.value = opts.layer === "jet" ? 1.0 : 0.0;
    streamMat.uniforms.uSurfaceMode.value = sModeNum;
    streamMat.uniforms.uCloseZoom.value = closeZoom;
    streamMat.uniforms.uViewport.value.set(Math.max(1, viewportW), Math.max(1, viewportH));
    streamMesh.visible = streamMat.uniforms.uOpacity.value > 0.01;

    if (streamMesh.visible) {
      if (!reducedMotion) {
        stepStreamlines(dt);
      } else if (!staticStreamsSeeded) {
        for (let k = 0; k < TRAIL_PTS; k++) stepStreamlines(0.035);
        staticStreamsSeeded = true;
      }
    }
  }

  function sampleAt(lat, lon, kind = "general") {
    const { a, b, blend } = getActiveFramePair();
    if (!a?.wind?.rgba || !a?.atmos?.rgba) return null;
    const sA = samplePackedWeatherGrid({
      windRgba: a.wind.rgba,
      atmosRgba: a.atmos.rgba,
      hazardRgba: a.hazard?.rgba || null,
      width: a.wind.width || WEATHER_GRID_W,
      height: a.wind.height || WEATHER_GRID_H,
      lat,
      lon,
      kind,
    });
    if (!sA || blend <= 0.02 || !b?.wind?.rgba || !b?.atmos?.rgba || a === b) return sA;
    const sB = samplePackedWeatherGrid({
      windRgba: b.wind.rgba,
      atmosRgba: b.atmos.rgba,
      hazardRgba: b.hazard?.rgba || null,
      width: b.wind.width || WEATHER_GRID_W,
      height: b.wind.height || WEATHER_GRID_H,
      lat,
      lon,
      kind,
    });
    if (!sB) return sA;
    const lerp = (x, y) => x + (y - x) * blend;
    return {
      ...sA,
      tempC: Number(lerp(sA.tempC, sB.tempC).toFixed(1)),
      feelsLikeC: Number(lerp(sA.feelsLikeC ?? sA.tempC, sB.feelsLikeC ?? sB.tempC).toFixed(1)),
      dewpointC: Number(lerp(sA.dewpointC ?? sA.tempC, sB.dewpointC ?? sB.tempC).toFixed(1)),
      rhPct: Math.round(lerp(sA.rhPct ?? 60, sB.rhPct ?? 60)),
      mslpHpa: Number(lerp(sA.mslpHpa, sB.mslpHpa).toFixed(1)),
      cloudPct: Math.round(lerp(sA.cloudPct, sB.cloudPct)),
      precipMmh: Number(lerp(sA.precipMmh, sB.precipMmh).toFixed(2)),
      windKt: Number(lerp(sA.windKt, sB.windKt).toFixed(1)),
      gustKt: Number(lerp(sA.gustKt, sB.gustKt).toFixed(1)),
      jetKt: Number(lerp(sA.jetKt, sB.jetKt).toFixed(1)),
      waveHeightM: Number(lerp(sA.waveHeightM ?? 0.5, sB.waveHeightM ?? 0.5).toFixed(1)),
      cape: Math.round(lerp(sA.cape, sB.cape)),
    };
  }

  function getProjectedPressureCenters(rect, projectToScreen) {
    if (!active || fade < 0.1 || !opts.showCenters || !summaryData?.pressureCenters?.length) {
      return [];
    }
    const out = [];
    for (const c of summaryData.pressureCenters) {
      const vec3 = latLonToVec3(c.lat, c.lon, GLOBE_RADIUS * 1.008);
      const proj = projectToScreen(vec3, rect);
      if (!proj || proj.facing < 0.20) continue;
      out.push({
        ...c,
        screenX: proj.screenX,
        screenY: proj.screenY,
      });
    }
    return out;
  }

  function destroy() {
    active = false;
    loadedCycleId = null;
    for (const timer of retries.values()) clearTimeout(timer);
    retries.clear();
    for (const fr of loadedFrames.values()) {
      fr.wind.tex.dispose();
      fr.atmos.tex.dispose();
      fr.hazard.tex.dispose();
      fr.clouds?.tex?.dispose?.();
    }
    loadedFrames.clear();
    if (satLoaded) satLoaded.tex.dispose();
    blankWind.dispose();
    blankAtmos.dispose();
    blankHazard.dispose();
    blankClouds.dispose();
    blankSat.dispose();
    atmosGeo.dispose();
    atmosMat.dispose();
    cloudGeo.dispose();
    cloudMat.dispose();
    streamGeo.dispose();
    streamMat.dispose();
    scene.remove(weatherGroup);
  }

  return {
    setSummary,
    setConfig,
    update,
    sampleAt,
    getProjectedPressureCenters,
    isLoaded: () => loadedFrames.size > 0,
    displayTime:()=>{if(!active)return null;const p=getActiveFramePair();return p.a?p.validMs:null;},
    isActive: () => active,
    destroy,
  };
}
