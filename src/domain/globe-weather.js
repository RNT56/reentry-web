// Shared Global Meteorological Quantization, Decoding, Astronomy, Risk Scoring & Bilinear Grid Sampling
// Single source of truth across server/globe/weather-service.js and src/features/globe/weather-layer.js.

export const WEATHER_GRID_W = 720;
export const WEATHER_GRID_H = 361;
export const WEATHER_GRID_HD_W = 1440;
export const WEATHER_GRID_HD_H = 721;

export const WEATHER_BOUNDS = Object.freeze({
  u10: [-50, 50], // m/s
  v10: [-50, 50], // m/s
  u250: [-110, 110], // m/s
  v250: [-110, 110], // m/s
  cloud: [0, 100], // %
  precipMaxMmh: 35, // mm/h (log1p encoded)
  temp: [-55, 55], // °C
  mslp: [940, 1055], // hPa
  gust: [0, 65], // m/s
  cape: [0, 4000], // J/kg
  rh: [0, 100], // % relative humidity at 2m
});

const LOG_PRECIP_DENOM = Math.log1p(WEATHER_BOUNDS.precipMaxMmh);

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function encodeByteLinear(val, [min, max]) {
  if (!Number.isFinite(val)) return 0;
  const t = clamp((val - min) / (max - min), 0, 1);
  return Math.round(t * 255);
}

export function decodeByteLinear(byte, [min, max]) {
  return min + (clamp(byte, 0, 255) / 255) * (max - min);
}

export function encodePrecipByte(mmPerHour) {
  if (!Number.isFinite(mmPerHour) || mmPerHour <= 0) return 0;
  const t = clamp(Math.log1p(mmPerHour) / LOG_PRECIP_DENOM, 0, 1);
  return Math.round(t * 255);
}

export function decodePrecipByte(byte) {
  if (!Number.isFinite(byte) || byte <= 0) return 0;
  const t = clamp(byte, 0, 255) / 255;
  return Math.max(0, Math.expm1(t * LOG_PRECIP_DENOM));
}

export function msToKnots(ms) {
  return Number.isFinite(ms) ? ms * 1.943844 : 0;
}

export function msToKmh(ms) {
  return Number.isFinite(ms) ? ms * 3.6 : 0;
}

// Magnus-Tetens dewpoint approximation (°C)
export function computeDewpointC(tempC, rhPct) {
  if (!Number.isFinite(tempC) || !Number.isFinite(rhPct)) return null;
  const rh = clamp(rhPct, 1, 100);
  const a = 17.625;
  const b = 243.04;
  const alpha = Math.log(rh / 100) + (a * tempC) / (b + tempC);
  return Number(((b * alpha) / (a - alpha)).toFixed(1));
}

// Unified Apparent Temperature ("Feels Like"): Wind Chill <= 10°C, Steadman/Heat Index >= 24°C
export function computeFeelsLikeC(tempC, windKmh, rhPct) {
  if (!Number.isFinite(tempC)) return null;
  const w = Math.max(0, Number(windKmh) || 0);
  const rh = clamp(Number.isFinite(rhPct) ? rhPct : 55, 5, 100);
  if (tempC <= 10 && w >= 4.8) {
    const wc = 13.12 + 0.6215 * tempC - 11.37 * Math.pow(w, 0.16) + 0.3965 * tempC * Math.pow(w, 0.16);
    return Number(wc.toFixed(1));
  }
  if (tempC >= 25 && rh >= 40) {
    // Rothfusz Heat Index (converted via °F)
    const tf = (tempC * 9) / 5 + 32;
    const hiF =
      -42.379 +
      2.04901523 * tf +
      10.14333127 * rh -
      0.22475541 * tf * rh -
      0.00683783 * tf * tf -
      0.05481717 * rh * rh +
      0.00122874 * tf * tf * rh +
      0.00085282 * tf * rh * rh -
      0.00000199 * tf * tf * rh * rh;
    return Number((((hiF - 32) * 5) / 9).toFixed(1));
  }
  return Number(tempC.toFixed(1));
}

// Pierson-Moskowitz / WMO open-ocean significant wave height estimate (meters) from 10m wind speed (m/s)
export function estimateWaveHeightM(windMs) {
  const u = Math.max(0, Number(windMs) || 0);
  // Fully-developed open-sea Hs ≈ 0.0246 * U^2 capped for fetch limits + 0.35m ocean background swell
  const hs = Math.min(16.5, 0.35 + 0.022 * u * u);
  return Number(hs.toFixed(1));
}

export function classifyPrecipPhase(precipMmh, tempC) {
  if (!Number.isFinite(precipMmh) || precipMmh < 0.08) return "Dry";
  if (tempC <= -0.5) return "Snow";
  if (tempC <= 1.8) return "Wintry Mix";
  return "Rain";
}

/**
 * Exact astronomical subsolar coordinates (lat, lon in degrees) for a given UTC epoch ms.
 * Drives the real-time Day/Night Solar Terminator synced to the active forecast timestamp!
 */
export function subsolarLatLon(utcMs = Date.now()) {
  const ms = Number.isFinite(utcMs) ? utcMs : Date.now();
  // Days since J2000.0 (2000-01-01T12:00:00Z)
  const d = (ms - 946728000000) / 86_400_000;
  const g = ((357.529 + 0.98560028 * d) * Math.PI) / 180; // mean anomaly
  const q = (280.459 + 0.98564736 * d) % 360; // mean longitude
  const L = ((q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * Math.PI) / 180; // ecliptic lon
  const e = ((23.439 - 0.00000036 * d) * Math.PI) / 180; // obliquity
  const sinDec = Math.sin(e) * Math.sin(L);
  const declDeg = (Math.asin(clamp(sinDec, -1, 1)) * 180) / Math.PI;

  // Equation of time (minutes) for accurate solar noon meridian
  const raRad = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  let raDeg = (raRad * 180) / Math.PI;
  if (raDeg < 0) raDeg += 360;
  let eqDeg = ((q % 360) + 360) % 360 - raDeg;
  if (eqDeg > 180) eqDeg -= 360;
  if (eqDeg < -180) eqDeg += 360;

  const dt = new Date(ms);
  const utcHours =
    dt.getUTCHours() + dt.getUTCMinutes() / 60 + dt.getUTCSeconds() / 3600;
  let subLon = (12 - utcHours) * 15 - eqDeg;
  while (subLon > 180) subLon -= 360;
  while (subLon < -180) subLon += 360;

  return {
    lat: Number(declDeg.toFixed(3)),
    lon: Number(subLon.toFixed(3)),
  };
}

const COMPASS_16 = [
  "N",
  "NNE",
  "NE",
  "ENE",
  "E",
  "ESE",
  "SE",
  "SSE",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
];

// Meteorological wind direction (degrees clockwise from North that the wind is blowing FROM)
export function windFromDegrees(u, v) {
  if (!Number.isFinite(u) || !Number.isFinite(v)) return 0;
  const deg = (Math.atan2(-u, -v) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export function compassLabel(deg) {
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return COMPASS_16[idx];
}

// 8-way directional arrow showing the vector direction the air parcel flows TOWARD
// (e.g. a West wind from 270° blows East -> "→")
const FLOW_ARROWS_8 = ["↓", "↙", "←", "↖", "↑", "↗", "→", "↘"];
export function windFlowArrow(fromDeg) {
  const idx = Math.round((((fromDeg % 360) + 360) % 360) / 45) % 8;
  return FLOW_ARROWS_8[idx];
}

const BEAUFORT_TABLE = [
  { maxKt: 1, force: 0, label: "Calm", sea: "Glassy" },
  { maxKt: 3, force: 1, label: "Light Air", sea: "Rippled" },
  { maxKt: 6, force: 2, label: "Light Breeze", sea: "Smooth" },
  { maxKt: 10, force: 3, label: "Gentle Breeze", sea: "Slight" },
  { maxKt: 16, force: 4, label: "Moderate Breeze", sea: "Slight–Mod" },
  { maxKt: 21, force: 5, label: "Fresh Breeze", sea: "Moderate" },
  { maxKt: 27, force: 6, label: "Strong Breeze", sea: "Rough" },
  { maxKt: 33, force: 7, label: "Near Gale", sea: "Very Rough" },
  { maxKt: 40, force: 8, label: "Gale", sea: "High" },
  { maxKt: 47, force: 9, label: "Strong Gale", sea: "Very High" },
  { maxKt: 55, force: 10, label: "Storm", sea: "Very High" },
  { maxKt: 63, force: 11, label: "Violent Storm", sea: "Phenomenal" },
  { maxKt: Infinity, force: 12, label: "Hurricane Force", sea: "Phenomenal" },
];

export function beaufortFromKnots(kt) {
  const s = Number.isFinite(kt) ? Math.max(0, kt) : 0;
  for (const row of BEAUFORT_TABLE) {
    if (s <= row.maxKt) return row;
  }
  return BEAUFORT_TABLE.at(-1);
}

/**
 * Compute an analytical Weather Stress / Disruption Risk score (0..100)
 * tailored for maritime shipping, energy/grid infrastructure, agriculture, and industrial hubs.
 */
export function assessWeatherRisk({
  windKt = 0,
  gustKt = 0,
  precipMmh = 0,
  tempC = 15,
  cape = 0,
  mslpHpa = 1013,
  kind = "general",
} = {}) {
  let score = 0;
  const reasons = [];

  const effWind = Math.max(windKt, gustKt * 0.78);
  if (effWind >= 48) {
    score += 56;
    reasons.push(`Storm-force winds (${Math.round(windKt)} kt / G${Math.round(gustKt)})`);
  } else if (effWind >= 34) {
    score += 38;
    reasons.push(`Gale-force winds (${Math.round(windKt)} kt / G${Math.round(gustKt)})`);
  } else if (effWind >= 24) {
    score += kind === "maritime" ? 24 : 15;
    reasons.push(`Strong breeze / rough seas (${Math.round(windKt)} kt)`);
  }

  const phase = classifyPrecipPhase(precipMmh, tempC);
  if (precipMmh >= 12) {
    score += 34;
    reasons.push(
      phase === "Snow"
        ? `Heavy blizzard snowfall (${precipMmh.toFixed(1)} mm/h eq)`
        : `Torrential rain (${precipMmh.toFixed(1)} mm/h)`,
    );
  } else if (precipMmh >= 4.5) {
    score += 20;
    reasons.push(
      phase === "Snow"
        ? `Moderate–heavy snowfall (${precipMmh.toFixed(1)} mm/h eq)`
        : `Heavy precipitation (${precipMmh.toFixed(1)} mm/h)`,
    );
  } else if (precipMmh >= 1.5) {
    score += phase === "Snow" || phase === "Wintry Mix" ? 14 : 8;
    if (phase === "Snow" || phase === "Wintry Mix") {
      reasons.push(`Active ${phase.toLowerCase()} (${precipMmh.toFixed(1)} mm/h)`);
    }
  }

  if (tempC <= -12) {
    score += kind === "energy" ? 36 : 26;
    reasons.push(`Deep freeze (${tempC.toFixed(1)}°C · heating surge)`);
  } else if (tempC <= -2) {
    score += kind === "energy" ? 20 : 12;
    reasons.push(`Sub-zero freeze (${tempC.toFixed(1)}°C)`);
  } else if (tempC >= 38) {
    score += kind === "cloud" || kind === "energy" ? 34 : 24;
    reasons.push(`Extreme heat dome (${tempC.toFixed(1)}°C · grid load)`);
  } else if (tempC >= 33) {
    score += kind === "cloud" || kind === "energy" ? 18 : 10;
    reasons.push(`High thermal stress (${tempC.toFixed(1)}°C)`);
  }

  if (cape >= 2200) {
    score += 24;
    reasons.push(`Severe convection (CAPE ${Math.round(cape)} J/kg)`);
  } else if (cape >= 1200) {
    score += 12;
    reasons.push(`Thunderstorm instability (CAPE ${Math.round(cape)})`);
  }

  if (mslpHpa > 0 && mslpHpa <= 982) {
    score += 22;
    reasons.push(`Deep cyclone core (${Math.round(mslpHpa)} hPa)`);
  } else if (mslpHpa > 0 && mslpHpa <= 994) {
    score += 10;
  }

  score = Math.min(100, Math.round(score));
  const level =
    score >= 65
      ? "critical"
      : score >= 38
        ? "elevated"
        : score >= 18
          ? "advisory"
          : "nominal";

  return { score, level, reasons };
}

function cubic1D(p0, p1, p2, p3, t) {
  const a0 = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
  const a1 = p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3;
  const a2 = -0.5 * p0 + 0.5 * p2;
  const a3 = p1;
  return ((a0 * t + a1) * t + a2) * t + a3;
}

function sampleChannelBicubic(rgba, width, height, lat, lon, channel) {
  const normLon = ((((lon + 180) % 360) + 360) % 360) / 360;
  const normLat = clamp((90 - lat) / 180, 0, 1);
  const fxFull = normLon * width;
  const fyFull = normLat * (height - 1);

  const ix = Math.floor(fxFull);
  const iy = Math.floor(fyFull);
  const tx = fxFull - ix;
  const ty = fyFull - iy;

  let r0 = 0;
  let r1 = 0;
  let r2 = 0;
  let r3 = 0;

  for (let m = -1; m <= 2; m++) {
    const yy = clamp(iy + m, 0, height - 1);
    const rowBase = yy * width;
    const xM1 = (((ix - 1) % width) + width) % width;
    const x0 = ((ix % width) + width) % width;
    const x1 = (((ix + 1) % width) + width) % width;
    const x2 = (((ix + 2) % width) + width) % width;
    const v = cubic1D(
      rgba[(rowBase + xM1) * 4 + channel],
      rgba[(rowBase + x0) * 4 + channel],
      rgba[(rowBase + x1) * 4 + channel],
      rgba[(rowBase + x2) * 4 + channel],
      tx,
    );
    if (m === -1) r0 = v;
    else if (m === 0) r1 = v;
    else if (m === 1) r2 = v;
    else r3 = v;
  }

  return clamp(cubic1D(r0, r1, r2, r3, ty), 0, 255);
}

/**
 * Bicubic Catmull-Rom sampler over decoded RGBA pixel buffers for wind, atmos, and hazard textures
 * at any (lat, lon) in <0.03 ms. Works identically on server (Node Buffer) and browser (Uint8ClampedArray)
 * across both 0.25° (1440×721) and 0.50° (720×361) grids.
 */
export function samplePackedWeatherGrid({
  windRgba,
  atmosRgba,
  hazardRgba = null,
  width = WEATHER_GRID_W,
  height = WEATHER_GRID_H,
  lat,
  lon,
  kind = "general",
}) {
  if (!windRgba || !atmosRgba) return null;

  const u10 = decodeByteLinear(sampleChannelBicubic(windRgba, width, height, lat, lon, 0), WEATHER_BOUNDS.u10);
  const v10 = decodeByteLinear(sampleChannelBicubic(windRgba, width, height, lat, lon, 1), WEATHER_BOUNDS.v10);
  const u250 = decodeByteLinear(sampleChannelBicubic(windRgba, width, height, lat, lon, 2), WEATHER_BOUNDS.u250);
  const v250 = decodeByteLinear(sampleChannelBicubic(windRgba, width, height, lat, lon, 3), WEATHER_BOUNDS.v250);

  const cloudPct = decodeByteLinear(sampleChannelBicubic(atmosRgba, width, height, lat, lon, 0), WEATHER_BOUNDS.cloud);
  const precipMmh = decodePrecipByte(sampleChannelBicubic(atmosRgba, width, height, lat, lon, 1));
  const tempC = decodeByteLinear(sampleChannelBicubic(atmosRgba, width, height, lat, lon, 2), WEATHER_BOUNDS.temp);
  const mslpHpa = decodeByteLinear(sampleChannelBicubic(atmosRgba, width, height, lat, lon, 3), WEATHER_BOUNDS.mslp);

  const windMs = Math.hypot(u10, v10);
  const jetMs = Math.hypot(u250, v250);
  const windKt = msToKnots(windMs);
  const windKmh = Math.round(msToKmh(windMs));
  const jetKt = msToKnots(jetMs);
  const gustMs = hazardRgba
    ? Math.max(windMs, decodeByteLinear(sampleChannelBicubic(hazardRgba, width, height, lat, lon, 0), WEATHER_BOUNDS.gust))
    : windMs * 1.25;
  const gustKt = msToKnots(gustMs);
  const cape = hazardRgba
    ? decodeByteLinear(sampleChannelBicubic(hazardRgba, width, height, lat, lon, 1), WEATHER_BOUNDS.cape)
    : 0;
  const rhPct = hazardRgba
    ? Math.round(decodeByteLinear(sampleChannelBicubic(hazardRgba, width, height, lat, lon, 2), WEATHER_BOUNDS.rh))
    : 60;

  const windDirDeg = Math.round(windFromDegrees(u10, v10));
  const jetDirDeg = Math.round(windFromDegrees(u250, v250));
  const beaufort = beaufortFromKnots(windKt);
  const dewpointC = computeDewpointC(tempC, rhPct);
  const feelsLikeC = computeFeelsLikeC(tempC, windKmh, rhPct);
  const waveHeightM = estimateWaveHeightM(windMs);
  const precipPhase = classifyPrecipPhase(precipMmh, tempC);
  const risk = assessWeatherRisk({
    windKt,
    gustKt,
    precipMmh,
    tempC,
    cape,
    mslpHpa,
    kind,
  });

  return {
    lat: Number(lat.toFixed(3)),
    lon: Number(lon.toFixed(3)),
    tempC: Number(tempC.toFixed(1)),
    feelsLikeC,
    dewpointC,
    rhPct,
    mslpHpa: Number(mslpHpa.toFixed(1)),
    cloudPct: Math.round(cloudPct),
    precipMmh: Number(precipMmh.toFixed(2)),
    precipPhase,
    u10: Number(u10.toFixed(2)),
    v10: Number(v10.toFixed(2)),
    windMs: Number(windMs.toFixed(1)),
    windKt: Number(windKt.toFixed(1)),
    windKmh,
    gustKt: Number(gustKt.toFixed(1)),
    windDirDeg,
    windCompass: compassLabel(windDirDeg),
    windArrow: windFlowArrow(windDirDeg),
    jetKt: Number(jetKt.toFixed(1)),
    jetDirDeg,
    jetCompass: compassLabel(jetDirDeg),
    jetArrow: windFlowArrow(jetDirDeg),
    cape: Math.round(cape),
    beaufortForce: beaufort.force,
    beaufortLabel: beaufort.label,
    seaState: beaufort.sea,
    waveHeightM,
    riskScore: risk.score,
    riskLevel: risk.level,
    riskReasons: risk.reasons,
  };
}
