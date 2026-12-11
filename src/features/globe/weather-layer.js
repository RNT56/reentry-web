// 10x AAA WebGL Three.js Global Weather Intelligence Renderer:
// - Dual-frame GPU-interpolated atmospheric field shader (Composite / Wind 10m / Jet 250hPa / Precip+Snow+CAPE / Temp+0°C / Sat Clouds)
// - Silky 240ms cross-fade between atmospheric sub-layers (zero jarring snaps)
// - Rain vs. Snowfall vs. Wintry Mix precipitation phase shader (crystalline ice-white snow below 0°C)
// - Analytical fwidth() razor-sharp meteorological Isobars (4/16 hPa) & 0°C Freezing Isotherm
// - Real-time Astronomical Day/Night Solar Terminator synced to active 72h forecast UTC timestamp
// - Photorealistic 3D Parallax Cloud Shell fusing live SSEC RealEarth Geostationary IR + NOAA GFS Cloud Fraction
//   with eclipse-matched solar grazing scatter, cloud-top 3D normal relief & soft cast shadows
// - 4,600 multi-segment spherical GPU-shaded wind streamlines (46,000 flowing segments at 60 FPS)
// - 0ms client-side bilinear point sampler for live cursor probe & marker hover local weather

import * as THREE from "three";
import { OVERLAY_HORIZON_GLSL } from "./terrain-conflicts.js";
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

  // Perceptually calibrated meteorological wind speed ramp (knots)
  vec3 windRamp(float kt, float isJet) {
    float t = isJet > 0.5 ? clamp(kt / 165.0, 0.0, 1.0) : clamp(kt / 62.0, 0.0, 1.0);
    vec3 c0 = vec3(0.04, 0.14, 0.28);
    vec3 c1 = vec3(0.08, 0.52, 0.72);
    vec3 c2 = vec3(0.20, 0.84, 0.70);
    vec3 c3 = vec3(0.96, 0.76, 0.22);
    vec3 c4 = vec3(0.99, 0.36, 0.16);
    vec3 c5 = vec3(0.95, 0.22, 0.78);
    vec3 c6 = vec3(1.00, 0.92, 0.98);
    if (isJet > 0.5) {
      c0 = vec3(0.05, 0.08, 0.24);
      c1 = vec3(0.14, 0.36, 0.86);
      c2 = vec3(0.22, 0.84, 0.98);
      c3 = vec3(0.68, 0.38, 0.99);
      c4 = vec3(0.98, 0.32, 0.74);
      c5 = vec3(1.00, 0.78, 0.36);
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
    vec3 c0 = vec3(0.14, 0.56, 0.96); // light drizzle azure
    vec3 c1 = vec3(0.16, 0.86, 0.76); // light-mod cyan-teal
    vec3 c2 = vec3(0.32, 0.92, 0.44); // moderate rain emerald
    vec3 c3 = vec3(0.98, 0.84, 0.22); // heavy rain gold
    vec3 c4 = vec3(0.99, 0.38, 0.14); // downpour coral-red
    vec3 c5 = vec3(0.98, 0.20, 0.78); // extreme convective magenta
    vec3 rain = mix(c0, c1, smoothstep(0.05, 0.22, t));
    rain = mix(rain, c2, smoothstep(0.22, 0.42, t));
    rain = mix(rain, c3, smoothstep(0.42, 0.62, t));
    rain = mix(rain, c4, smoothstep(0.62, 0.80, t));
    rain = mix(rain, c5, smoothstep(0.80, 1.00, t));

    // Crystalline glacial periwinkle -> frost white snowfall below 0°C
    vec3 snow = mix(vec3(0.66, 0.84, 1.0), vec3(0.96, 0.98, 1.0), smoothstep(0.08, 0.58, t));
    float snowBlend = smoothstep(1.8, -0.6, tempC);
    return mix(rain, snow, snowBlend);
  }

  // Meteorological 2m Air Temperature palette (-50°C .. +45°C)
  vec3 tempRamp(float c) {
    vec3 polar   = vec3(0.28, 0.16, 0.66);
    vec3 arctic  = vec3(0.10, 0.34, 0.86);
    vec3 freeze  = vec3(0.24, 0.78, 0.98);
    vec3 cool    = vec3(0.20, 0.80, 0.58);
    vec3 mild    = vec3(0.76, 0.88, 0.30);
    vec3 hot     = vec3(0.98, 0.54, 0.16);
    vec3 extreme = vec3(0.94, 0.16, 0.26);
    vec3 col = mix(polar, arctic, smoothstep(-40.0, -22.0, c));
    col = mix(col, freeze, smoothstep(-22.0, 0.0, c));
    col = mix(col, cool, smoothstep(0.0, 11.0, c));
    col = mix(col, mild, smoothstep(11.0, 21.0, c));
    col = mix(col, hot, smoothstep(21.0, 31.0, c));
    col = mix(col, extreme, smoothstep(31.0, 42.0, c));
    return col;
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

function createAtmosFieldMaterial(blankWind, blankAtmos, blankHazard, blankSat) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uWindA: { value: blankWind },
      uWindB: { value: blankWind },
      uAtmosA: { value: blankAtmos },
      uAtmosB: { value: blankAtmos },
      uHazardA: { value: blankHazard },
      uHazardB: { value: blankHazard },
      uSatIr: { value: blankSat },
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
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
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

      ${WEATHER_SHARED_GLSL}

      vec4 evalWeatherMode(
        float mode,
        float windKt,
        float jetKt,
        float precipMmh,
        float tempC,
        float cape
      ) {
        vec3 col = vec3(0.0);
        float alpha = 0.0;

        if (mode < 0.5) {
          // Mode 0: Weather Intel Composite (precip + snowfall + CAPE shimmer + gale cues)
          float galeMask = smoothstep(25.0, 52.0, windKt);
          col = windRamp(windKt, 0.0);
          alpha = galeMask * 0.28;

          float pMask = smoothstep(0.14, 0.62, precipMmh);
          if (pMask > 0.005) {
            vec3 pCol = precipRamp(precipMmh, tempC);
            float shimmer = 0.90 + 0.14 * sin(vUv.x * 260.0 + vUv.y * 180.0 - uTime * 3.4);
            float pAlpha = clamp(pMask * (0.35 + 0.48 * clamp(log(1.0 + precipMmh) / log(24.0), 0.0, 1.0)), 0.0, 0.80);
            col = mix(col, pCol * shimmer, pAlpha / max(0.001, alpha + pAlpha));
            alpha = max(alpha, pAlpha);
          }

          float capeMask = smoothstep(1150.0, 2700.0, cape);
          if (capeMask > 0.01) {
            float spark = 0.5 + 0.5 * sin(uTime * 5.2 + vUv.x * 420.0 + vUv.y * 290.0);
            vec3 capeCol = mix(vec3(1.0, 0.62, 0.24), vec3(0.95, 0.32, 0.98), spark * 0.65);
            float cAlpha = capeMask * (0.20 + 0.18 * spark);
            col = mix(col, capeCol, 0.55);
            alpha = max(alpha, cAlpha);
          }
        } else if (mode < 1.5) {
          // Mode 1: Surface 10m Winds
          col = windRamp(windKt, 0.0);
          alpha = mix(0.18, 0.72, smoothstep(5.0, 44.0, windKt));
        } else if (mode < 2.5) {
          // Mode 2: 250 hPa Jet Stream
          col = windRamp(jetKt, 1.0);
          alpha = mix(0.04, 0.74, pow(smoothstep(38.0, 145.0, jetKt), 0.85));
        } else if (mode < 3.5) {
          // Mode 3: Precipitation (Rain + Snowfall) & Convective CAPE
          float pMask = smoothstep(0.08, 0.44, precipMmh);
          vec3 pCol = precipRamp(precipMmh, tempC);
          float shimmer = 0.90 + 0.14 * sin(vUv.x * 280.0 - vUv.y * 190.0 - uTime * 3.8);
          float pAlpha = pMask * (0.44 + 0.44 * clamp(log(1.0 + precipMmh) / log(22.0), 0.0, 1.0));

          float capeMask = smoothstep(900.0, 2500.0, cape);
          float pulse = 0.72 + 0.28 * sin(uTime * 4.5 + vUv.x * 310.0);
          vec3 capeCol = vec3(1.0, 0.42, 0.86) * pulse;
          float cAlpha = capeMask * 0.44;

          col = mix(capeCol, pCol * shimmer, pAlpha / max(0.001, pAlpha + cAlpha));
          alpha = max(pAlpha, cAlpha);
        } else if (mode < 4.5) {
          // Mode 4: 2m Air Temperature + Analytical 0°C Freezing Isotherm
          col = tempRamp(tempC);
          alpha = mix(0.56, 0.44, smoothstep(0.0, 2.0, uSurfaceMode));

          float f10 = abs(fract(tempC / 10.0 + 0.5) - 0.5) / max(0.0001, fwidth(tempC / 10.0));
          float iso10 = (1.0 - smoothstep(0.0, 1.35, f10)) * 0.22;
          col = mix(col, vec3(0.95, 0.98, 1.0), iso10);

          float fZero = abs(tempC) / max(0.0001, fwidth(tempC));
          float freezeLine = 1.0 - smoothstep(0.5, 2.0, fZero);
          col = mix(col, vec3(0.76, 0.98, 1.0), freezeLine * 0.94);
          alpha = max(alpha, freezeLine * 0.90);
        } else {
          // Mode 5: Pure Satellite IR Clouds
          float pMask = smoothstep(1.2, 6.0, precipMmh);
          col = precipRamp(precipMmh, tempC);
          alpha = pMask * 0.22;
        }
        return vec4(col, alpha);
      }

      void main() {
        if (uOpacity <= 0.005) discard;
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDirWorld);
        float ndotv = dot(N, V);
        if (ndotv < 0.02) discard;

        vec4 wSample = mix(texture2D(uWindA, vUv), texture2D(uWindB, vUv), uBlend);
        vec4 aSample = mix(texture2D(uAtmosA, vUv), texture2D(uAtmosB, vUv), uBlend);
        vec4 hSample = mix(texture2D(uHazardA, vUv), texture2D(uHazardB, vUv), uBlend);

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

        float limbFade = smoothstep(0.02, 0.24, ndotv);
        float zoomAtten = mix(1.0, 0.72, uCloseZoom);

        vec4 curOut = evalWeatherMode(uMode, windKt, jetKt, precipMmh, tempC, cape);
        if (uModeBlend < 0.995) {
          vec4 prevOut = evalWeatherMode(uPrevMode, windKt, jetKt, precipMmh, tempC, cape);
          curOut = mix(prevOut, curOut, uModeBlend);
        }
        vec3 col = curOut.rgb;
        float alpha = curOut.a;

        // Subtle cast cloud shadow offset along tangent away from uSunDir for 3D floating depth
        if (uShowClouds > 0.5 && (uMode < 0.5 || uMode > 4.5)) {
          vec3 up = vec3(0.0, 1.0, 0.0);
          vec3 east = normalize(cross(up, N) + vec3(0.0001, 0.0, 0.0));
          vec3 north = normalize(cross(N, east));
          vec3 S = normalize(uSunDir);
          vec2 shadowUv = vec2(
            fract(vUv.x - dot(S, east) * 0.0026),
            clamp(vUv.y - dot(S, north) * 0.0026, 0.002, 0.998)
          );
          float cShad = mix(texture2D(uAtmosA, shadowUv).r, texture2D(uAtmosB, shadowUv).r, uBlend);
          if (uHasSat > 0.5 && uSatMix > 0.05) {
            float irS = smoothstep(0.40, 0.86, texture2D(uSatIr, shadowUv).r);
            cShad = mix(cShad, irS * smoothstep(0.08, 0.42, cShad), uSatMix);
          }
          float shadAlpha = smoothstep(0.32, 0.88, cShad) * 0.24 * uShowClouds * smoothstep(0.0, 1.2, uSurfaceMode);
          col = mix(col, vec3(0.01, 0.02, 0.04), shadAlpha / max(0.001, alpha + shadAlpha));
          alpha = max(alpha, shadAlpha);
        }

        // Real-Time Astronomical Day/Night Solar Terminator (synced to active 72h forecast UTC time!)
        if (uShowTerminator > 0.5) {
          float sunDot = dot(N, normalize(uRealSunDir));
          // Smooth astronomical civil-to-astronomical twilight transition (-0.18 .. +0.06)
          float nightMask = smoothstep(0.06, -0.18, sunDot);
          float twilightBand = exp(-pow((sunDot + 0.02) / 0.065, 2.0));
          // Analytical twilight boundary hairline
          float fTerm = abs(sunDot) / max(0.0001, fwidth(sunDot));
          float termLine = (1.0 - smoothstep(0.4, 1.8, fTerm)) * 0.52;

          vec3 nightCol = vec3(0.018, 0.036, 0.085);
          float nAlpha = nightMask * mix(0.36, 0.52, smoothstep(0.0, 1.5, uSurfaceMode));
          col = mix(col, nightCol, nAlpha / max(0.001, alpha + nAlpha));
          alpha = max(alpha, nAlpha);

          vec3 duskGold = vec3(1.0, 0.58, 0.24);
          col = mix(col, duskGold, clamp(twilightBand * 0.34 + termLine * 0.72, 0.0, 0.85));
          alpha = max(alpha, twilightBand * 0.22 + termLine * 0.55);
        }

        // Razor-sharp Analytical Sea-Level Pressure Isobars via fwidth() (every 4 hPa minor, 16 hPa major)
        if (uShowIsobars > 0.5 && abs(vUv.y - 0.5) < 0.44) {
          float stepMinor = 4.0;
          float stepMajor = 16.0;
          float fMin = abs(fract(mslpHpa / stepMinor + 0.5) - 0.5) / max(0.0001, fwidth(mslpHpa / stepMinor));
          float fMaj = abs(fract(mslpHpa / stepMajor + 0.5) - 0.5) / max(0.0001, fwidth(mslpHpa / stepMajor));
          float isoMinor = (1.0 - smoothstep(0.0, 1.3, fMin)) * 0.34;
          float isoMajor = (1.0 - smoothstep(0.0, 1.55, fMaj)) * 0.72;
          float iso = max(isoMinor, isoMajor) * smoothstep(0.08, 0.32, ndotv);
          float lowTint = smoothstep(1006.0, 978.0, mslpHpa);
          vec3 isoCol = mix(vec3(0.74, 0.90, 1.0), vec3(1.0, 0.56, 0.38), lowTint);
          col = mix(col, isoCol, clamp(iso * 1.15, 0.0, 1.0));
          alpha = max(alpha, iso * 0.78);
        }

        col += (ignWx(gl_FragCoord.xy) - 0.5) / 255.0;
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), clamp(alpha * limbFade * zoomAtten * uOpacity, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
}

function createCloudShellMaterial(blankAtmos, blankSat) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtmosA: { value: blankAtmos },
      uAtmosB: { value: blankAtmos },
      uSatIr: { value: blankSat },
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
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(wp.xyz);
        vViewDirWorld = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uAtmosA;
      uniform sampler2D uAtmosB;
      uniform sampler2D uSatIr;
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
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;

      float sampleCloudDensity(vec2 uv) {
        float gfs = mix(texture2D(uAtmosA, uv).r, texture2D(uAtmosB, uv).r, uBlend);
        float gfsShaped = smoothstep(0.14, 0.96, gfs);
        if (uHasSat > 0.5 && uSatMix > 0.01) {
          float irRaw = texture2D(uSatIr, uv).r;
          float satDetail = smoothstep(0.38, 0.88, irRaw);
          float physicalGate = smoothstep(0.05, 0.44, gfs);
          float fused = clamp(satDetail * (0.28 + 0.72 * physicalGate) + gfsShaped * 0.28, 0.0, 1.0);
          return mix(gfsShaped, fused, uSatMix);
        }
        return gfsShaped;
      }

      void main() {
        if (uOpacity <= 0.005) discard;
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDirWorld);
        float ndotv = dot(N, V);
        if (ndotv < 0.02) discard;

        float dC = sampleCloudDensity(vUv);
        if (dC < 0.04) discard;

        vec2 texel = vec2(1.0 / 1024.0, 1.0 / 512.0);
        float dL = sampleCloudDensity(vec2(fract(vUv.x - texel.x), vUv.y));
        float dR = sampleCloudDensity(vec2(fract(vUv.x + texel.x), vUv.y));
        float dD = sampleCloudDensity(vec2(vUv.x, clamp(vUv.y - texel.y, 0.002, 0.998)));
        float dU = sampleCloudDensity(vec2(vUv.x, clamp(vUv.y + texel.y, 0.002, 0.998)));

        vec3 up = vec3(0.0, 1.0, 0.0);
        vec3 east = normalize(cross(up, N) + vec3(0.0001, 0.0, 0.0));
        vec3 north = normalize(cross(N, east));
        vec3 cN = normalize(N - east * (dR - dL) * 2.6 - north * (dU - dD) * 2.6);

        vec3 S = normalize(uShowTerminator > 0.5 ? uRealSunDir : uSunDir);
        vec3 C = normalize(uCoolFillDir);
        float sunLight = clamp(dot(cN, S) * 0.55 + 0.45, 0.0, 1.0);
        float coolLight = clamp(dot(cN, C) * 0.5 + 0.5, 0.0, 1.0);
        float rim = pow(1.0 - clamp(ndotv, 0.0, 1.0), 3.4);
        float solarRim = pow(smoothstep(0.32, 0.98, dot(N, normalize(uSunDir)) * 0.5 + 0.5), 2.0) * rim;

        vec3 lowDeck = mix(vec3(0.32, 0.44, 0.62), vec3(0.68, 0.78, 0.90), sunLight);
        vec3 highAnvil = mix(vec3(0.76, 0.84, 0.95), vec3(0.99, 0.98, 0.96), sunLight);
        vec3 cloudCol = mix(lowDeck, highAnvil, smoothstep(0.28, 0.85, dC));

        if (uShowTerminator > 0.5) {
          float sunDot = dot(N, normalize(uRealSunDir));
          float nightSide = smoothstep(0.06, -0.22, sunDot);
          float dusk = exp(-pow((sunDot + 0.02) / 0.08, 2.0));
          cloudCol = mix(cloudCol, cloudCol * vec3(0.42, 0.52, 0.72), nightSide * 0.65);
          cloudCol += vec3(1.0, 0.56, 0.24) * dusk * 0.36 * dC;
        }

        cloudCol += vec3(0.10, 0.22, 0.44) * coolLight * 0.22 * (1.0 - dC * 0.4);
        cloudCol += vec3(1.0, 0.74, 0.42) * solarRim * 0.85;

        float brightnessBoost = mix(0.84, 1.06, smoothstep(0.0, 1.8, uSurfaceMode));
        cloudCol *= brightnessBoost;

        float zoomFade = mix(1.0, 0.48, uCloseZoom);
        float limbSmooth = smoothstep(0.02, 0.18, ndotv);
        float alpha = pow(dC, 1.15) * mix(0.62, 0.82, smoothstep(0.0, 1.8, uSurfaceMode)) * limbSmooth * zoomFade * uOpacity;

        gl_FragColor = vec4(clamp(cloudCol, 0.0, 1.0), clamp(alpha, 0.0, 0.88));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
}

function createStreamlinesMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0.0 },
      uIsJet: { value: 0.0 },
    },
    vertexShader: `
      attribute float aTrail;
      attribute float aSpeed;
      attribute float aLife;
      varying float vTrail;
      varying float vSpeed;
      varying float vLife;
      varying vec3 vWorldPos;
      void main() {
        vTrail = aTrail;
        vSpeed = aSpeed;
        vLife = aLife;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uIsJet;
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

        vec3 col = windRamp(vSpeed, uIsJet);
        col = mix(col, vec3(0.86, 0.96, 1.0), 0.34);
        col = mix(col, vec3(1.0, 1.0, 1.0), pow(vTrail, 2.2) * 0.68);

        float speedBoost = uIsJet > 0.5
          ? smoothstep(26.0, 120.0, vSpeed)
          : smoothstep(3.5, 32.0, vSpeed);
        float trailFade = pow(clamp(vTrail, 0.0, 1.0), 1.25);
        float alpha = trailFade * vLife * (0.40 + 0.58 * speedBoost) * vis * uOpacity;
        if (alpha < 0.012) discard;

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
}

function loadImageWithPixels(url, { extractRgba = true } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      let rgba = null;
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (extractRgba) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        rgba = ctx.getImageData(0, 0, width, height).data;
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
} = {}) {
  const blankWind = createBlankDataTex(128, 128, 128, 128);
  const blankAtmos = createBlankDataTex(0, 0, 145, 162);
  const blankHazard = createBlankDataTex(0, 0, 153, 255);
  const blankSat = createBlankDataTex(0, 0, 0, 255);

  const weatherGroup = new THREE.Group();
  weatherGroup.visible = false;
  scene.add(weatherGroup);

  const atmosGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.0038, 128, 84);
  const atmosMat = createAtmosFieldMaterial(blankWind, blankAtmos, blankHazard, blankSat);
  const atmosMesh = new THREE.Mesh(atmosGeo, atmosMat);
  atmosMesh.renderOrder = 2;
  weatherGroup.add(atmosMesh);

  const cloudGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.0076, 128, 84);
  const cloudMat = createCloudShellMaterial(blankAtmos, blankSat);
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  cloudMesh.renderOrder = 5;
  weatherGroup.add(cloudMesh);

  // Layer C: 4,600 Multi-Segment Curved Spherical Wind Streamlines (46,000 flowing segments at 60 FPS)
  const STREAM_COUNT = reducedMotion ? 1600 : 4600;
  const TRAIL_PTS = 11;
  const SEGS_PER_STREAM = TRAIL_PTS - 1;
  const VERTS_TOTAL = STREAM_COUNT * SEGS_PER_STREAM * 2;
  const STREAM_R = GLOBE_RADIUS * 1.0054;

  const streamPos = new Float32Array(VERTS_TOTAL * 3);
  const streamTrail = new Float32Array(VERTS_TOTAL);
  const streamSpeed = new Float32Array(VERTS_TOTAL);
  const streamLife = new Float32Array(VERTS_TOTAL);

  const pLat = new Float32Array(STREAM_COUNT);
  const pLon = new Float32Array(STREAM_COUNT);
  const pAge = new Float32Array(STREAM_COUNT);
  const pMaxAge = new Float32Array(STREAM_COUNT);
  const pSpeedKt = new Float32Array(STREAM_COUNT);
  const histX = new Float32Array(STREAM_COUNT * TRAIL_PTS);
  const histY = new Float32Array(STREAM_COUNT * TRAIL_PTS);
  const histZ = new Float32Array(STREAM_COUNT * TRAIL_PTS);

  let rng = 20261211;
  const rand = () => {
    rng = (rng * 16807) % 2147483647;
    return (rng - 1) / 2147483646;
  };

  function spawnParticle(i, randomAge = false) {
    const sinLat = (rand() * 2 - 1) * 0.965;
    const lat = Math.asin(sinLat) * RAD2DEG;
    const lon = rand() * 360 - 180;
    pLat[i] = lat;
    pLon[i] = lon;
    const maxA = 2.1 + rand() * 2.6;
    pMaxAge[i] = maxA;
    pAge[i] = randomAge ? rand() * maxA : 0;
    pSpeedKt[i] = 0;

    const phi = (lon + 180) * DEG2RAD;
    const theta = (90 - lat) * DEG2RAD;
    const sinT = Math.sin(theta);
    const vx = -STREAM_R * Math.cos(phi) * sinT;
    const vy = STREAM_R * Math.cos(theta);
    const vz = STREAM_R * Math.sin(phi) * sinT;
    const base = i * TRAIL_PTS;
    for (let t = 0; t < TRAIL_PTS; t++) {
      histX[base + t] = vx;
      histY[base + t] = vy;
      histZ[base + t] = vz;
    }
  }

  for (let i = 0; i < STREAM_COUNT; i++) {
    spawnParticle(i, true);
    const vBase = i * SEGS_PER_STREAM * 2;
    for (let s = 0; s < SEGS_PER_STREAM; s++) {
      streamTrail[vBase + s * 2] = s / SEGS_PER_STREAM;
      streamTrail[vBase + s * 2 + 1] = (s + 1) / SEGS_PER_STREAM;
    }
  }

  const streamGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(streamPos, 3);
  const spdAttr = new THREE.BufferAttribute(streamSpeed, 1);
  const lifeAttr = new THREE.BufferAttribute(streamLife, 1);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  spdAttr.setUsage(THREE.DynamicDrawUsage);
  lifeAttr.setUsage(THREE.DynamicDrawUsage);
  streamGeo.setAttribute("position", posAttr);
  streamGeo.setAttribute("aTrail", new THREE.BufferAttribute(streamTrail, 1));
  streamGeo.setAttribute("aSpeed", spdAttr);
  streamGeo.setAttribute("aLife", lifeAttr);

  const streamMat = createStreamlinesMaterial();
  const streamLines = new THREE.LineSegments(streamGeo, streamMat);
  streamLines.renderOrder = 6;
  streamLines.frustumCulled = false;
  weatherGroup.add(streamLines);

  let active = false;
  let fade = 0;
  let loadedCycleId = null;
  let summaryData = null;
  const loadedFrames = new Map();
  const loadingFrames = new Set();
  let satLoaded = null;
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

  function loadFrameAssets(cycleId, frameMeta) {
    if (!frameMeta?.urls || loadedFrames.has(frameMeta.idx) || loadingFrames.has(frameMeta.idx)) {
      return;
    }
    loadingFrames.add(frameMeta.idx);
    Promise.all([
      loadImageWithPixels(frameMeta.urls.wind, { extractRgba: true }),
      loadImageWithPixels(frameMeta.urls.atmos, { extractRgba: true }),
      loadImageWithPixels(frameMeta.urls.hazard, { extractRgba: true }),
    ])
      .then(([wind, atmos, hazard]) => {
        if (loadedCycleId !== cycleId) {
          wind.tex.dispose();
          atmos.tex.dispose();
          hazard.tex.dispose();
          return;
        }
        loadedFrames.set(frameMeta.idx, { wind, atmos, hazard });
        staticStreamsSeeded = false;
        syncShaderTextures();
        if (frameMeta.idx === 0) {
          for (let k = 0; k < TRAIL_PTS; k++) stepStreamlines(0.032, 0);
        }
      })
      .catch(() => {})
      .finally(() => {
        loadingFrames.delete(frameMeta.idx);
      });
  }

  function loadSatelliteAsset(cycleId, url) {
    if (!url || satLoaded || satLoading) return;
    satLoading = true;
    loadImageWithPixels(url, { extractRgba: false })
      .then((res) => {
        if (loadedCycleId !== cycleId) {
          res.tex.dispose();
          return;
        }
        satLoaded = res;
        atmosMat.uniforms.uSatIr.value = res.tex;
        atmosMat.uniforms.uHasSat.value = 1.0;
        cloudMat.uniforms.uSatIr.value = res.tex;
        cloudMat.uniforms.uHasSat.value = 1.0;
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
    const fA = loadedFrames.get(idxA) || loadedFrames.get(0) || null;
    const fB = loadedFrames.get(idxB) || fA;
    const mA = summaryData.frames[idxA];
    const mB = summaryData.frames[idxB] || mA;
    const tA = Date.parse(mA?.validUtcIso) || Date.now();
    const tB = Date.parse(mB?.validUtcIso) || tA;
    const validMs = tA + (tB - tA) * blend;
    return { a: fA, b: fB, blend: fA && fB && fA !== fB ? blend : 0, validMs };
  }

  function syncShaderTextures() {
    const { a, b, blend, validMs } = getActiveFramePair();
    if (!a) return;
    atmosMat.uniforms.uWindA.value = a.wind.tex;
    atmosMat.uniforms.uWindB.value = b.wind.tex;
    atmosMat.uniforms.uAtmosA.value = a.atmos.tex;
    atmosMat.uniforms.uAtmosB.value = b.atmos.tex;
    atmosMat.uniforms.uHazardA.value = a.hazard.tex;
    atmosMat.uniforms.uHazardB.value = b.hazard.tex;
    atmosMat.uniforms.uBlend.value = blend;

    cloudMat.uniforms.uAtmosA.value = a.atmos.tex;
    cloudMat.uniforms.uAtmosB.value = b.atmos.tex;
    cloudMat.uniforms.uBlend.value = blend;

    const satMix = satLoaded ? clamp(1.0 - opts.forecastPos * 1.15, 0.0, 1.0) : 0.0;
    atmosMat.uniforms.uSatMix.value = satMix;
    cloudMat.uniforms.uSatMix.value = satMix;

    // Exact astronomical subsolar vector synced to active forecast UTC timestamp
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
      }
      loadedFrames.clear();
      loadingFrames.clear();
      if (satLoaded) {
        satLoaded.tex.dispose();
        satLoaded = null;
      }
      loadedCycleId = summaryData.cycleId;
      atmosMat.uniforms.uHasSat.value = 0.0;
      cloudMat.uniforms.uHasSat.value = 0.0;
    }

    if (active) {
      loadFrameAssets(summaryData.cycleId, summaryData.frames[0]);
      if (summaryData.hasSatelliteIr && summaryData.satelliteUrl) {
        loadSatelliteAsset(summaryData.cycleId, summaryData.satelliteUrl);
      }
      for (let i = 1; i < summaryData.frames.length; i++) {
        loadFrameAssets(summaryData.cycleId, summaryData.frames[i]);
      }
    }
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

    if (active && summaryData?.cycleId && summaryData.frames?.length) {
      for (const fr of summaryData.frames) {
        loadFrameAssets(summaryData.cycleId, fr);
      }
      if (summaryData.hasSatelliteIr && summaryData.satelliteUrl) {
        loadSatelliteAsset(summaryData.cycleId, summaryData.satelliteUrl);
      }
    }
    syncShaderTextures();
  }

  function sampleWindUV(frameA, frameB, blend, lat, lon, isJet) {
    const w = frameA.wind.width || WEATHER_GRID_W;
    const h = frameA.wind.height || WEATHER_GRID_H;
    const normLon = ((((lon + 180) % 360) + 360) % 360) / 360;
    const normLat = clamp((90 - lat) / 180, 0, 1);
    const fx = normLon * w;
    const fy = normLat * (h - 1);
    const x0 = Math.floor(fx) % w;
    const x1 = (x0 + 1) % w;
    const y0 = clamp(Math.floor(fy), 0, h - 1);
    const y1 = clamp(y0 + 1, 0, h - 1);
    const tx = fx - Math.floor(fx);
    const ty = fy - y0;

    const chU = isJet ? 2 : 0;
    const chV = isJet ? 3 : 1;
    const bounds = isJet ? WEATHER_BOUNDS.u250 : WEATHER_BOUNDS.u10;

    const readPair = (rgba) => {
      const i00 = (y0 * w + x0) * 4;
      const i10 = (y0 * w + x1) * 4;
      const i01 = (y1 * w + x0) * 4;
      const i11 = (y1 * w + x1) * 4;
      const bu =
        (rgba[i00 + chU] * (1 - tx) + rgba[i10 + chU] * tx) * (1 - ty) +
        (rgba[i01 + chU] * (1 - tx) + rgba[i11 + chU] * tx) * ty;
      const bv =
        (rgba[i00 + chV] * (1 - tx) + rgba[i10 + chV] * tx) * (1 - ty) +
        (rgba[i01 + chV] * (1 - tx) + rgba[i11 + chV] * tx) * ty;
      return [decodeByteLinear(bu, bounds), decodeByteLinear(bv, bounds)];
    };

    const [uA, vA] = readPair(frameA.wind.rgba);
    if (blend <= 0.001 || frameA === frameB || !frameB?.wind?.rgba) {
      return [uA, vA];
    }
    const [uB, vB] = readPair(frameB.wind.rgba);
    return [uA + (uB - uA) * blend, vA + (vB - vA) * blend];
  }

  function stepStreamlines(dt, closeZoom) {
    const { a, b, blend } = getActiveFramePair();
    if (!a?.wind?.rgba) return;
    const isJet = opts.layer === "jet";
    const speedScale = (isJet ? 0.25 : 0.62) * (1.0 - closeZoom * 0.44);
    const stepDt = Math.min(dt, 0.045);

    for (let i = 0; i < STREAM_COUNT; i++) {
      pAge[i] += stepDt;
      if (pAge[i] >= pMaxAge[i]) {
        spawnParticle(i, false);
      }

      const lat = pLat[i];
      const lon = pLon[i];
      const [u, v] = sampleWindUV(a, b, blend, lat, lon, isJet);
      const speedMs = Math.hypot(u, v);
      const speedKt = msToKnots(speedMs);
      pSpeedKt[i] = speedKt;

      const cosLat = Math.max(0.18, Math.cos(lat * DEG2RAD));
      const dLat = v * speedScale * stepDt;
      const dLon = (u * speedScale * stepDt) / cosLat;
      const nextLat = lat + dLat;
      let nextLon = lon + dLon;
      if (nextLat > 82 || nextLat < -82) {
        spawnParticle(i, false);
        continue;
      }
      if (nextLon > 180) nextLon -= 360;
      else if (nextLon < -180) nextLon += 360;

      pLat[i] = nextLat;
      pLon[i] = nextLon;

      const phi = (nextLon + 180) * DEG2RAD;
      const theta = (90 - nextLat) * DEG2RAD;
      const sinT = Math.sin(theta);
      const nx = -STREAM_R * Math.cos(phi) * sinT;
      const ny = STREAM_R * Math.cos(theta);
      const nz = STREAM_R * Math.sin(phi) * sinT;

      const hBase = i * TRAIL_PTS;
      for (let t = 0; t < TRAIL_PTS - 1; t++) {
        histX[hBase + t] = histX[hBase + t + 1];
        histY[hBase + t] = histY[hBase + t + 1];
        histZ[hBase + t] = histZ[hBase + t + 1];
      }
      histX[hBase + TRAIL_PTS - 1] = nx;
      histY[hBase + TRAIL_PTS - 1] = ny;
      histZ[hBase + TRAIL_PTS - 1] = nz;

      const lifeNorm = clamp(pAge[i] / pMaxAge[i], 0, 1);
      const lifeEnv = Math.sin(lifeNorm * Math.PI);

      const vBase = i * SEGS_PER_STREAM * 2;
      for (let s = 0; s < SEGS_PER_STREAM; s++) {
        const p0 = (vBase + s * 2) * 3;
        const p1 = p0 + 3;
        const x0 = histX[hBase + s];
        const y0 = histY[hBase + s];
        const z0 = histZ[hBase + s];
        const x1 = histX[hBase + s + 1];
        const y1 = histY[hBase + s + 1];
        const z1 = histZ[hBase + s + 1];

        const jumpSq = (x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0) + (z1 - z0) * (z1 - z0);
        const segLife = jumpSq > 0.035 ? 0 : lifeEnv;

        streamPos[p0] = x0;
        streamPos[p0 + 1] = y0;
        streamPos[p0 + 2] = z0;
        streamPos[p1] = x1;
        streamPos[p1 + 1] = y1;
        streamPos[p1 + 2] = z1;

        streamSpeed[vBase + s * 2] = speedKt;
        streamSpeed[vBase + s * 2 + 1] = speedKt;
        streamLife[vBase + s * 2] = segLife;
        streamLife[vBase + s * 2 + 1] = segLife;
      }
    }

    posAttr.needsUpdate = true;
    spdAttr.needsUpdate = true;
    lifeAttr.needsUpdate = true;
  }

  function update({ dt = 0.016, elapsed = 0, sunDir, coolDir, surfaceMode = "obsidian", closeZoom = 0 } = {}) {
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
    atmosMat.uniforms.uModeBlend.value = modeBlend * modeBlend * (3 - 2 * modeBlend); // smoothstep ease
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
                ? 0.24
                : 0.34;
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
            ? 0.88
            : opts.layer === "precip"
              ? 0.56
              : 0.34;
    streamMat.uniforms.uOpacity.value = fade * streamWeight;
    streamMat.uniforms.uIsJet.value = opts.layer === "jet" ? 1.0 : 0.0;
    streamLines.visible = streamMat.uniforms.uOpacity.value > 0.01;

    if (streamLines.visible) {
      if (!reducedMotion) {
        stepStreamlines(dt, closeZoom);
      } else if (!staticStreamsSeeded) {
        for (let k = 0; k < TRAIL_PTS; k++) stepStreamlines(0.035, closeZoom);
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
    for (const fr of loadedFrames.values()) {
      fr.wind.tex.dispose();
      fr.atmos.tex.dispose();
      fr.hazard.tex.dispose();
    }
    loadedFrames.clear();
    if (satLoaded) satLoaded.tex.dispose();
    blankWind.dispose();
    blankAtmos.dispose();
    blankHazard.dispose();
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
    isActive: () => active,
    destroy,
  };
}
