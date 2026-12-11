// Pure Orbital Mechanics, Curated EO/GEO/SAR Constellation Catalog & Live Pass Predictor
// Zero browser/DOM/network globals — shared cleanly by server and Three.js globe client.

import {
  degreesLat,
  degreesLong,
  eciToGeodetic,
  gstime,
  json2satrec,
  propagate,
} from "satellite.js";
import { subsolarLatLon } from "./globe-weather.js";
import { haversineKm } from "./globe-geography.js";

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
export const EARTH_RADIUS_KM = 6371.0;

export const SAT_ATTRIBUTIONS = [
  { id: "nasa-gibs", label: "NASA GIBS / EOSDIS", license: "US Public Domain" },
  { id: "nasa-firms", label: "NASA FIRMS VIIRS 375m", license: "US Public Domain" },
  { id: "noaa", label: "NOAA / NESDIS GOES-19 & 18", license: "US Public Domain" },
  { id: "eumetsat", label: "EUMETSAT MTG-I1 & Meteosat-9", license: "CC-BY-4.0" },
  { id: "jma", label: "JMA Himawari-9", license: "Open Attribution" },
  { id: "copernicus", label: "ESA Copernicus Sentinel-1/2", license: "Open Data" },
  { id: "celestrak", label: "CelesTrak GP Orbits", license: "Public Ephemeris" },
];

/**
 * Curated flagship public Earth-Observation, SAR Radar, Geostationary & Crewed Station catalog.
 * Roles:
 * - optical: Sun-synchronous 10m–375m optical & thermal EO spacecraft (Sentinel-2, NOAA-20/21, Landsat, Aqua)
 * - sar:     All-weather day/night C-band & L-band radar spacecraft (Sentinel-1A/C, NISAR)
 * - geo:     5-satellite global geostationary 10-min IR cloud ring (+ GK-2A)
 * - station: Crewed low-Earth orbit stations (ISS, Tiangong)
 */
export const CURATED_SATELLITES = [
  {
    noradId: 54234,
    id: "sat-noaa21",
    name: "NOAA-21 (JPSS-2)",
    shortName: "NOAA-21",
    role: "optical",
    agency: "NOAA / NASA",
    sensor: "VIIRS 375m True Color + DNB + Thermal",
    cadence: "Daily Global (~3h NRT)",
    resolution: "375 m",
    swathKm: 3060,
    periodMin: 101.4,
    colorHex: "#38d9ff",
    summary:
      "Primary afternoon polar-orbiting VIIRS observatory powering Reentry's seamless daily 375m global true-color optical imagery and nightly Day/Night Band illumination.",
  },
  {
    noradId: 43013,
    id: "sat-noaa20",
    name: "NOAA-20 (JPSS-1)",
    shortName: "NOAA-20",
    role: "optical",
    agency: "NOAA / NASA",
    sensor: "VIIRS 375m FIRMS Thermal + Optical",
    cadence: "Hourly FIRMS / Daily Swath",
    resolution: "375 m",
    swathKm: 3060,
    periodMin: 101.4,
    colorHex: "#38d9ff",
    summary:
      "Half-orbit partner to NOAA-21 supplying hourly NASA FIRMS 375m global thermal anomalies (industrial flares, wildfires, conflict heat signatures) and backup optical coverage.",
  },
  {
    noradId: 60989,
    id: "sat-s2c",
    name: "Sentinel-2C",
    shortName: "Sentinel-2C",
    role: "optical",
    agency: "ESA / Copernicus",
    sensor: "MSI 13-Band 10m Optical",
    cadence: "5-day (constellation ~2–3d)",
    resolution: "10 m",
    swathKm: 290,
    periodMin: 100.7,
    colorHex: "#5ce1ff",
    summary:
      "Newest Copernicus 10-meter multispectral optical satellite providing sharp imagery of ports, refineries, semiconductor fabs, and maritime chokepoints.",
  },
  {
    noradId: 42063,
    id: "sat-s2b",
    name: "Sentinel-2B",
    shortName: "Sentinel-2B",
    role: "optical",
    agency: "ESA / Copernicus",
    sensor: "MSI 13-Band 10m Optical",
    cadence: "5-day",
    resolution: "10 m",
    swathKm: 290,
    periodMin: 100.7,
    colorHex: "#5ce1ff",
    summary:
      "Copernicus 10-meter optical imager operating 180° out of phase with Sentinel-2C for rapid global coastal and industrial revisit.",
  },
  {
    noradId: 40697,
    id: "sat-s2a",
    name: "Sentinel-2A",
    shortName: "Sentinel-2A",
    role: "optical",
    agency: "ESA / Copernicus",
    sensor: "MSI 13-Band 10m Optical",
    cadence: "Extended Mission",
    resolution: "10 m",
    swathKm: 290,
    periodMin: 100.7,
    colorHex: "#5ce1ff",
    summary:
      "Foundational Copernicus 10-meter multispectral spacecraft supporting global optical monitoring and cloud-free pass redundancy.",
  },
  {
    noradId: 62261,
    id: "sat-s1c",
    name: "Sentinel-1C",
    shortName: "Sentinel-1C",
    role: "sar",
    agency: "ESA / Copernicus",
    sensor: "C-Band All-Weather SAR + AIS",
    cadence: "6–12 day",
    resolution: "10 m Radar",
    swathKm: 250,
    periodMin: 98.6,
    colorHex: "#ff9d42",
    summary:
      "Copernicus C-band synthetic aperture radar (SAR) imaging ships, oil slicks, dark vessels, and surface deformation day/night through 100% cloud cover.",
  },
  {
    noradId: 39634,
    id: "sat-s1a",
    name: "Sentinel-1A",
    shortName: "Sentinel-1A",
    role: "sar",
    agency: "ESA / Copernicus",
    sensor: "C-Band All-Weather SAR",
    cadence: "6–12 day",
    resolution: "10 m Radar",
    swathKm: 250,
    periodMin: 98.6,
    colorHex: "#ff9d42",
    summary:
      "Operational Copernicus C-band SAR spacecraft delivering all-weather maritime surveillance and post-disaster interferometry.",
  },
  {
    noradId: 65053,
    id: "sat-nisar",
    name: "NISAR",
    shortName: "NISAR",
    role: "sar",
    agency: "NASA / ISRO",
    sensor: "Dual L-Band & S-Band Polarimetric SAR",
    cadence: "12-day Exact Repeat",
    resolution: "3–10 m Radar",
    swathKm: 240,
    periodMin: 99.8,
    colorHex: "#ff7242",
    summary:
      "NASA-ISRO Synthetic Aperture Radar measuring centimeter-scale land subsidence, ice-sheet motion, port infrastructure, and biomass through dense canopy and clouds.",
  },
  {
    noradId: 49260,
    id: "sat-landsat9",
    name: "Landsat 9",
    shortName: "Landsat-9",
    role: "optical",
    agency: "USGS / NASA",
    sensor: "OLI-2 30m Optical + TIRS-2 Thermal",
    cadence: "8-day (w/ L8)",
    resolution: "15–30 m",
    swathKm: 185,
    periodMin: 99.0,
    colorHex: "#62b5ff",
    summary:
      "NASA/USGS optical & thermal infrared satellite used for industrial heat-island tracking, mining excavation, and agricultural yield monitoring.",
  },
  {
    noradId: 39084,
    id: "sat-landsat8",
    name: "Landsat 8",
    shortName: "Landsat-8",
    role: "optical",
    agency: "USGS / NASA",
    sensor: "OLI 30m Optical + TIRS Thermal",
    cadence: "8-day (w/ L9)",
    resolution: "15–30 m",
    swathKm: 185,
    periodMin: 99.0,
    colorHex: "#62b5ff",
    summary:
      "Partner optical/thermal earth-observation spacecraft providing continuous 30-meter global archive continuity.",
  },
  {
    noradId: 27424,
    id: "sat-aqua",
    name: "Aqua",
    shortName: "Aqua",
    role: "optical",
    agency: "NASA",
    sensor: "MODIS 250m True Color + Thermal",
    cadence: "Daily Global",
    resolution: "250 m",
    swathKm: 2330,
    periodMin: 98.8,
    colorHex: "#62b5ff",
    summary:
      "NASA Earth Observing System spacecraft delivering daily 250-meter true-color reflectance, sea surface temperature, and ocean chlorophyll feeds.",
  },
  {
    noradId: 60133,
    id: "sat-goes19",
    name: "GOES-19 (East)",
    shortName: "GOES-19",
    role: "geo",
    agency: "NOAA / NESDIS",
    sensor: "ABI 16-Band Clean IR 10.3µm",
    cadence: "10m Full Disk",
    resolution: "0.5–2 km",
    swathKm: 6400,
    subLonDeg: -75.2,
    periodMin: 1436.1,
    colorHex: "#9e7cff",
    summary:
      "Operational GOES-East geostationary spacecraft at 75.2°W feeding the Americas & Atlantic sector of Reentry's 10-minute global calibrated IR cloud stream.",
  },
  {
    noradId: 51850,
    id: "sat-goes18",
    name: "GOES-18 (West)",
    shortName: "GOES-18",
    role: "geo",
    agency: "NOAA / NESDIS",
    sensor: "ABI 16-Band Clean IR 10.3µm",
    cadence: "10m Full Disk",
    resolution: "0.5–2 km",
    swathKm: 6400,
    subLonDeg: -137.2,
    periodMin: 1436.1,
    colorHex: "#9e7cff",
    summary:
      "Operational GOES-West geostationary spacecraft at 137.2°W monitoring the Pacific Basin and Trans-Pacific shipping corridors every 10 minutes.",
  },
  {
    noradId: 54743,
    id: "sat-mtg1",
    name: "Meteosat-12 (MTG-I1)",
    shortName: "MTG-I1",
    role: "geo",
    agency: "EUMETSAT / ESA",
    sensor: "FCI High-Res IR 10.5µm",
    cadence: "10m Full Disk",
    resolution: "1–2 km",
    swathKm: 6400,
    subLonDeg: 0.0,
    periodMin: 1436.1,
    colorHex: "#9e7cff",
    summary:
      "Third-generation European geostationary imager at 0° longitude delivering 10-minute high-resolution infrared cloud telemetry over Europe, Africa, and the Atlantic.",
  },
  {
    noradId: 28912,
    id: "sat-meteosat9",
    name: "Meteosat-9 (IODC)",
    shortName: "Meteosat-9",
    role: "geo",
    agency: "EUMETSAT",
    sensor: "SEVIRI IR 10.8µm",
    cadence: "15m Full Disk",
    resolution: "3 km",
    swathKm: 6400,
    subLonDeg: 45.5,
    periodMin: 1436.1,
    colorHex: "#9e7cff",
    summary:
      "Indian Ocean Data Coverage geostationary sentinel at 45.5°E providing direct continuous infrared coverage over Hormuz, Red Sea, Arabian Sea, and South Asia.",
  },
  {
    noradId: 41836,
    id: "sat-himawari9",
    name: "Himawari-9",
    shortName: "Himawari-9",
    role: "geo",
    agency: "JMA / NASA GIBS",
    sensor: "AHI Band-13 Clean IR 10.4µm",
    cadence: "10m Full Disk",
    resolution: "2 km",
    swathKm: 6400,
    subLonDeg: 140.7,
    periodMin: 1436.1,
    colorHex: "#9e7cff",
    summary:
      "Japanese geostationary sentinel at 140.7°E capturing East Asia, Taiwan Strait, South China Sea, Western Pacific typhoons, and Australia every 10 minutes.",
  },
  {
    noradId: 43823,
    id: "sat-gk2a",
    name: "GK-2A (GEO-KOMPSAT-2A)",
    shortName: "GK-2A",
    role: "geo",
    agency: "KMA / KARI",
    sensor: "AMI 16-Band Imager",
    cadence: "10m Full Disk",
    resolution: "0.5–2 km",
    swathKm: 6200,
    subLonDeg: 128.2,
    periodMin: 1436.1,
    colorHex: "#8d6cf0",
    summary:
      "South Korean geostationary meteorological satellite at 128.2°E overlooking the Korean Peninsula, Yellow Sea, and East China Sea.",
  },
  {
    noradId: 25544,
    id: "sat-iss",
    name: "ISS (ZARYA)",
    shortName: "ISS",
    role: "station",
    agency: "NASA / ESA / JAXA / CSA",
    sensor: "Crewed Orbital Research Station",
    cadence: "92.9m Orbit",
    resolution: "420 km LEO",
    swathKm: 2200,
    periodMin: 92.9,
    colorHex: "#4de8b4",
    summary:
      "International Space Station (~420 km LEO, 51.6° inclination) completing ~15.5 orbits daily across major populated latitudes.",
  },
  {
    noradId: 48274,
    id: "sat-css",
    name: "CSS (TIANHE)",
    shortName: "Tiangong",
    role: "station",
    agency: "CMSA",
    sensor: "Crewed Orbital Station",
    cadence: "91.5m Orbit",
    resolution: "390 km LEO",
    swathKm: 2050,
    periodMin: 91.5,
    colorHex: "#7ef5d0",
    summary:
      "China Space Station core module in ~390 km low-Earth orbit (41.5° inclination), completing ~15.6 orbits per day.",
  },
];

export const CURATED_BY_NORAD = new Map(
  CURATED_SATELLITES.map((s) => [s.noradId, s]),
);

export const ROLE_META = {
  optical: { label: "OPTICAL / VIIRS", color: "#38d9ff", hex: 0x38d9ff },
  sar: { label: "ALL-WEATHER SAR", color: "#ff9d42", hex: 0xff9d42 },
  geo: { label: "GEO 10M RING", color: "#9e7cff", hex: 0x9e7cff },
  station: { label: "ORBITAL STATION", color: "#4de8b4", hex: 0x4de8b4 },
};

export function compileSatrec(omm) {
  if (!omm || typeof omm !== "object") return null;
  try {
    const rec = json2satrec(omm);
    if (!rec || rec.error) return null;
    return rec;
  } catch {
    return null;
  }
}

export function computeOrbitalSunlight(latDeg, lonDeg, altKm, nowMs = Date.now()) {
  const sub = subsolarLatLon(nowMs);
  const lat1 = latDeg * DEG2RAD;
  const lat2 = sub.lat * DEG2RAD;
  const dLon = (lonDeg - sub.lon) * DEG2RAD;
  const cosAng = Math.max(
    -1,
    Math.min(1, Math.sin(lat1) * Math.sin(lat2) + Math.cos(lat1) * Math.cos(lat2) * Math.cos(dLon)),
  );
  const solarElevDeg = Math.asin(cosAng) * RAD2DEG;
  const safeAlt = Math.max(0, Number(altKm) || 0);
  const limbDipDeg =
    Math.acos(Math.min(1, EARTH_RADIUS_KM / (EARTH_RADIUS_KM + safeAlt))) * RAD2DEG;
  const marginDeg = solarElevDeg + limbDipDeg;
  let phase = "daylight";
  let label = "Daylight";
  if (solarElevDeg < -8) {
    phase = marginDeg > 0 ? "orbital-twilight" : "eclipse";
    label = marginDeg > 0 ? "Orbital Twilight" : "Earth Eclipse (Night)";
  } else if (solarElevDeg < 6) {
    phase = "twilight";
    label = "Terminator / Golden Limb";
  }
  return {
    phase,
    label,
    isGroundDaylit: solarElevDeg > -4,
    isSpacecraftLit: marginDeg > 0,
    solarElevDeg: Number(solarElevDeg.toFixed(1)),
    limbDipDeg: Number(limbDipDeg.toFixed(1)),
  };
}

export function computeFootprintRadiusKm(meta, altKm) {
  if (meta?.role === "geo") return 6200;
  if (Number.isFinite(meta?.swathKm) && meta.swathKm > 0) {
    return meta.role === "station" ? meta.swathKm : Math.max(120, meta.swathKm * 0.5);
  }
  const safeAlt = Math.max(200, Number(altKm) || 420);
  const centralRad = Math.acos(EARTH_RADIUS_KM / (EARTH_RADIUS_KM + safeAlt));
  return Math.round(centralRad * EARTH_RADIUS_KM);
}

export function propagateSatellite(satrec, meta, nowMs = Date.now()) {
  if (!satrec) return null;
  try {
    const dt = new Date(nowMs);
    const pv = propagate(satrec, dt);
    if (!pv || !pv.position || typeof pv.position === "boolean") return null;
    const gmst = gstime(dt);
    const gd = eciToGeodetic(pv.position, gmst);
    const lat = degreesLat(gd.latitude);
    const lon = degreesLong(gd.longitude);
    const altKm = gd.height;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(altKm)) {
      return null;
    }
    const v = pv.velocity && typeof pv.velocity !== "boolean" ? pv.velocity : null;
    const velKms = v ? Math.hypot(v.x, v.y, v.z) : 7.66;
    const sunlight = computeOrbitalSunlight(lat, lon, altKm, nowMs);
    const footprintRadiusKm = computeFootprintRadiusKm(meta, altKm);
    return {
      noradId: meta.noradId,
      id: meta.id || `sat-${meta.noradId}`,
      name: meta.name,
      shortName: meta.shortName || meta.name,
      role: meta.role || "optical",
      agency: meta.agency || "",
      sensor: meta.sensor || "",
      cadence: meta.cadence || "",
      resolution: meta.resolution || "",
      colorHex: meta.colorHex || ROLE_META[meta.role]?.color || "#38d9ff",
      summary: meta.summary || "",
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      altKm: Number(altKm.toFixed(1)),
      velKms: Number(velKms.toFixed(2)),
      velKmh: Math.round(velKms * 3600),
      footprintRadiusKm,
      sunlight,
    };
  } catch {
    return null;
  }
}

export function computeNextLightingTransition(satrec, nowMs = Date.now(), maxMin = 65) {
  if (!satrec) return null;
  const cur = propagateSatellite(satrec, { noradId: 0, name: "" }, nowMs);
  if (!cur) return null;
  const startDay = cur.sunlight.isGroundDaylit;
  for (let m = 2; m <= maxMin; m += 2) {
    const p = propagateSatellite(satrec, { noradId: 0, name: "" }, nowMs + m * 60_000);
    if (!p) continue;
    if (p.sunlight.isGroundDaylit !== startDay) {
      return {
        toPhase: startDay ? "night" : "daylight",
        label: startDay ? `Orbital sunset in ~${m}m` : `Orbital sunrise in ~${m}m`,
        etaMin: m,
      };
    }
  }
  return null;
}

export function computeOrbitTrack(satrec, nowMs = Date.now(), { periodMin = 93, steps = 96 } = {}) {
  if (!satrec) return [];
  const pts = [];
  const startOffsetMs = -periodMin * 0.25 * 60_000;
  const totalMs = periodMin * 60_000;
  for (let i = 0; i <= steps; i++) {
    const t = nowMs + startOffsetMs + (i / steps) * totalMs;
    const dt = new Date(t);
    try {
      const pv = propagate(satrec, dt);
      if (!pv?.position || typeof pv.position === "boolean") continue;
      const gd = eciToGeodetic(pv.position, gstime(dt));
      const lat = degreesLat(gd.latitude);
      const lon = degreesLong(gd.longitude);
      const altKm = gd.height;
      if (Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(altKm)) {
        pts.push([lat, lon, altKm, i / steps]); // 4th elem = normalized progress along orbit (0.25 = NOW)
      }
    } catch {
      // Skip invalid sample
    }
  }
  return pts;
}

export function computeFootprintRing(latDeg, lonDeg, radiusKm, steps = 56) {
  const lat1 = latDeg * DEG2RAD;
  const lon1 = lonDeg * DEG2RAD;
  const ang = Math.min(Math.PI * 0.44, Math.max(0.01, radiusKm / EARTH_RADIUS_KM));
  const sinLat1 = Math.sin(lat1);
  const cosLat1 = Math.cos(lat1);
  const sinAng = Math.sin(ang);
  const cosAng = Math.cos(ang);
  const ring = [];
  for (let i = 0; i <= steps; i++) {
    const brng = (i / steps) * Math.PI * 2;
    const lat2 = Math.asin(
      Math.max(-1, Math.min(1, sinLat1 * cosAng + cosLat1 * sinAng * Math.cos(brng))),
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(brng) * sinAng * cosLat1,
        cosAng - sinLat1 * Math.sin(lat2),
      );
    let lonD = lon2 * RAD2DEG;
    while (lonD > 180) lonD -= 360;
    while (lonD < -180) lonD += 360;
    ring.push([lat2 * RAD2DEG, lonD]);
  }
  return ring;
}

export function predictNextPasses(
  compiledList = [],
  targetLat,
  targetLon,
  nowMs = Date.now(),
  { horizonHours = 12, maxPasses = 5 } = {},
) {
  if (!Number.isFinite(targetLat) || !Number.isFinite(targetLon)) return [];
  const target = { lat: targetLat, lon: targetLon };
  const passes = [];
  const horizonMin = Math.max(120, Math.min(48 * 60, horizonHours * 60));

  for (const item of compiledList) {
    if (!item?.satrec || item.meta?.role === "geo") continue;
    const maxRadiusKm =
      item.meta.role === "station" ? 1350 : Math.max(420, (item.meta.swathKm || 300) * 0.9);
    // 1-minute coarse step (~450 km ground track) guarantees Sentinel/Landsat/NISAR
    // overpasses (~840 km diameter) are never skipped, refined to 10s resolution.
    const coarseStepMin = 1;
    let bestT = null;
    let bestD = Infinity;
    let inWindow = false;

    for (let m = 1; m <= horizonMin; m += coarseStepMin) {
      const t = nowMs + m * 60_000;
      const p = propagateSatellite(item.satrec, item.meta, t);
      if (!p) continue;
      const d = haversineKm(target, p);
      if (d <= maxRadiusKm) {
        inWindow = true;
        if (d < bestD) {
          bestD = d;
          bestT = t;
        }
      } else if (inWindow) {
        let refT = bestT;
        let refD = bestD;
        let refPos = null;
        for (let s = -60; s <= 60; s += 10) {
          const ts = bestT + s * 1000;
          if (ts <= nowMs) continue;
          const ps = propagateSatellite(item.satrec, item.meta, ts);
          if (!ps) continue;
          const ds = haversineKm(target, ps);
          if (ds < refD) {
            refD = ds;
            refT = ts;
            refPos = ps;
          }
        }
        const finalPos = refPos || propagateSatellite(item.satrec, item.meta, refT);
        const alt = finalPos?.altKm || 600;
        // Exact spherical-Earth local horizon elevation angle (eliminates +6.4 deg flat-Earth bias)
        const psi = Math.max(0, refD) / 6371.0088;
        const rs = 6371.0088 + alt;
        const elevRad = Math.atan2(
          Math.cos(psi) - 6371.0088 / rs,
          Math.max(1e-7, Math.sin(psi)),
        );
        const maxElevDeg = Math.max(
          5,
          Math.min(90, Math.round(elevRad * RAD2DEG)),
        );
        passes.push({
          noradId: item.meta.noradId,
          id: item.meta.id,
          name: item.meta.name,
          shortName: item.meta.shortName,
          role: item.meta.role,
          sensor: item.meta.sensor,
          resolution: item.meta.resolution,
          passAtMs: refT,
          passIso: new Date(refT).toISOString(),
          etaMin: Math.max(1, Math.round((refT - nowMs) / 60_000)),
          minDistKm: Math.round(refD),
          maxElevDeg,
          isDaylight: Boolean(finalPos?.sunlight?.isGroundDaylit),
        });
        break;
      }
    }
  }

  passes.sort((a, b) => a.passAtMs - b.passAtMs);
  return passes.slice(0, maxPasses);
}

export function formatPassEta(etaMin) {
  if (!Number.isFinite(etaMin) || etaMin <= 0) return "Overhead";
  if (etaMin < 60) return `${Math.round(etaMin)}m`;
  const h = Math.floor(etaMin / 60);
  const m = Math.round(etaMin % 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}
