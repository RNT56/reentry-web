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

// Official NASA @NASA YouTube channel (public domain ISS EHDC feed)
export const NASA_ISS_STREAM = {
  channelId: "UCLA_DiR1FfKNvjuUpBHmylQ",
  channelLiveUrl: "https://www.youtube.com/@NASA/live",
  nasaPlusUrl: "https://plus.nasa.gov",
  embedBase: "https://www.youtube-nocookie.com/embed",
  provider: "NASA ISS External HD Cameras (Public Domain)",
};

export const SAT_ATTRIBUTIONS = [
  { id: "nasa-gibs", label: "NASA GIBS / EOSDIS", license: "US Public Domain" },
  { id: "noaa-star", label: "NOAA / NESDIS GOES-19 & 18", license: "US Public Domain" },
  { id: "eumetsat", label: "EUMETSAT MTG-I1 & Meteosat-9", license: "CC-BY-4.0" },
  { id: "jma-nict", label: "JMA / NICT Himawari-9", license: "Open Attribution" },
  { id: "copernicus", label: "ESA Copernicus Sentinel-1/2", license: "Open Data" },
  { id: "celestrak", label: "CelesTrak GP Orbits", license: "Public Ephemeris" },
];

/**
 * Curated flagship public spacecraft spanning:
 * - video: Crewed stations with live public Earth video / orbital telemetry
 * - geo:   5-satellite global geostationary live optical + IR ring (+ GK-2A)
 * - optical: Sub-km & 10m-30m sun-synchronous optical / thermal EO spacecraft
 * - sar:   All-weather day/night radar (C-band & L-band SAR)
 */
export const CURATED_SATELLITES = [
  {
    noradId: 25544,
    id: "sat-iss",
    name: "ISS (ZARYA)",
    shortName: "ISS Live",
    role: "video",
    agency: "NASA / ESA / JAXA / CSA",
    sensor: "EHDC 1080p Live Earth Video",
    cadence: "Live 30fps Video",
    resolution: "HD Oblique / Nadir",
    swathKm: 2200,
    periodMin: 92.9,
    hasLiveVideo: true,
    colorHex: "#4de8b4",
    summary:
      "International Space Station (~420 km LEO). Carries continuous public-domain NASA External High-Definition Earth-viewing video cameras sweeping 51.6°N–51.6°S every ~93 minutes.",
  },
  {
    noradId: 48274,
    id: "sat-css",
    name: "CSS (TIANHE)",
    shortName: "Tiangong",
    role: "video",
    agency: "CMSA",
    sensor: "Crewed Orbital Station",
    cadence: "91.5m Orbit",
    resolution: "LEO Station",
    swathKm: 2050,
    periodMin: 91.5,
    hasLiveVideo: false,
    colorHex: "#7ef5d0",
    summary:
      "China Space Station core module in ~390 km low-Earth orbit (41.5° inclination), completing ~15.6 orbits per day.",
  },
  {
    noradId: 60133,
    id: "sat-goes19",
    name: "GOES-19 (East)",
    shortName: "GOES-19",
    role: "geo",
    agency: "NOAA / NESDIS",
    sensor: "ABI 16-Band GeoColor + GLM",
    cadence: "10m Full Disk / 1m Meso",
    resolution: "0.5–2 km",
    swathKm: 6400,
    subLonDeg: -75.2,
    periodMin: 1436.1,
    colorHex: "#9e7cff",
    summary:
      "Operational GOES-East geostationary spacecraft at 75.2°W covering the Americas and Atlantic with 10-minute full-disk GeoColor and 1-minute storm mesoscale sectors.",
  },
  {
    noradId: 51850,
    id: "sat-goes18",
    name: "GOES-18 (West)",
    shortName: "GOES-18",
    role: "geo",
    agency: "NOAA / NESDIS",
    sensor: "ABI 16-Band GeoColor + GLM",
    cadence: "10m Full Disk / 1m Meso",
    resolution: "0.5–2 km",
    swathKm: 6400,
    subLonDeg: -137.2,
    periodMin: 1436.1,
    colorHex: "#9e7cff",
    summary:
      "Operational GOES-West geostationary spacecraft at 137.2°W monitoring the Pacific Basin, Western North America, and Trans-Pacific shipping corridors.",
  },
  {
    noradId: 54743,
    id: "sat-mtg1",
    name: "Meteosat-12 (MTG-I1)",
    shortName: "MTG-I1",
    role: "geo",
    agency: "EUMETSAT / ESA",
    sensor: "FCI GeoColour + Lightning Imager",
    cadence: "10m Full Disk / 5m Lightning",
    resolution: "0.5–2 km",
    swathKm: 6400,
    subLonDeg: 0.0,
    periodMin: 1436.1,
    colorHex: "#9e7cff",
    summary:
      "Third-generation European geostationary imager at 0° longitude delivering 10-minute GeoColour imagery and 5-minute continuous space-borne lightning detection over Europe, Africa, and the Atlantic.",
  },
  {
    noradId: 28912,
    id: "sat-meteosat9",
    name: "Meteosat-9 (IODC)",
    shortName: "Meteosat-9",
    role: "geo",
    agency: "EUMETSAT",
    sensor: "SEVIRI Natural RGB + IR 10.8µm",
    cadence: "15m Full Disk",
    resolution: "1–3 km",
    swathKm: 6400,
    subLonDeg: 45.5,
    periodMin: 1436.1,
    colorHex: "#9e7cff",
    summary:
      "Indian Ocean Data Coverage geostationary sentinel at 45.5°E providing direct continuous optical/IR coverage over the Strait of Hormuz, Red Sea, Persian Gulf, and South Asia.",
  },
  {
    noradId: 41836,
    id: "sat-himawari9",
    name: "Himawari-9",
    shortName: "Himawari-9",
    role: "geo",
    agency: "JMA / NICT",
    sensor: "AHI 16-Band True Color + IR",
    cadence: "10m Full Disk",
    resolution: "0.5–2 km",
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
    cadence: "10m Full Disk / 2m Korea",
    resolution: "0.5–2 km",
    swathKm: 6200,
    subLonDeg: 128.2,
    periodMin: 1436.1,
    colorHex: "#8d6cf0",
    summary:
      "South Korean geostationary meteorological satellite at 128.2°E overlooking the Korean Peninsula, Yellow Sea, and East China Sea.",
  },
  {
    noradId: 54234,
    id: "sat-noaa21",
    name: "NOAA-21 (JPSS-2)",
    shortName: "NOAA-21",
    role: "optical",
    agency: "NOAA / NASA",
    sensor: "VIIRS 375m True Color + DNB + Fire",
    cadence: "Daily Global (~3h NRT)",
    resolution: "375 m",
    swathKm: 3060,
    periodMin: 101.4,
    colorHex: "#38d9ff",
    summary:
      "Primary afternoon polar-orbiting VIIRS observatory powering Reentry's daily 375m global true-color optical tiles, nightly Day/Night Band illumination, and thermal fire detection.",
  },
  {
    noradId: 43013,
    id: "sat-noaa20",
    idAlias: "jpss-1",
    name: "NOAA-20 (JPSS-1)",
    shortName: "NOAA-20",
    role: "optical",
    agency: "NOAA / NASA",
    sensor: "VIIRS 375m True Color + FIRMS Fire",
    cadence: "Daily Global (~1h FIRMS)",
    resolution: "375 m",
    swathKm: 3060,
    periodMin: 101.4,
    colorHex: "#38d9ff",
    summary:
      "Half-orbit offset partner to NOAA-21 supplying hourly-updated NASA FIRMS 375m global thermal anomalies (flares, wildfires, conflict heat signatures) and backup daily optical swaths.",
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
];

export const CURATED_BY_NORAD = new Map(
  CURATED_SATELLITES.map((s) => [s.noradId, s]),
);

export const ROLE_META = {
  video: { label: "LIVE VIDEO / STATION", color: "#4de8b4", hex: 0x4de8b4 },
  geo: { label: "GEO LIVE RING", color: "#9e7cff", hex: 0x9e7cff },
  optical: { label: "OPTICAL / THERMAL EO", color: "#38d9ff", hex: 0x38d9ff },
  sar: { label: "ALL-WEATHER SAR", color: "#ff9d42", hex: 0xff9d42 },
};

/**
 * Compile CelesTrak GP OMM JSON into a satellite.js SGP4 satrec object safely.
 */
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

/**
 * Compute geometric solar illumination state of a spacecraft at (lat, lon, altKm).
 * Accounts for horizon dip at orbital altitude so twilight/sunrise/sunset is accurate!
 */
export function computeOrbitalSunlight(latDeg, lonDeg, altKm, nowMs = Date.now()) {
  const sub = subsolarLatLon(nowMs);
  const lat1 = latDeg * DEG2RAD;
  const lat2 = sub.lat * DEG2RAD;
  const dLon = (lonDeg - sub.lon) * DEG2RAD;
  // Cosine of angle between spacecraft radial vector and Sun direction
  const cosAng = Math.max(
    -1,
    Math.min(1, Math.sin(lat1) * Math.sin(lat2) + Math.cos(lat1) * Math.cos(lat2) * Math.cos(dLon)),
  );
  const solarElevDeg = Math.asin(cosAng) * RAD2DEG;
  // Earth limb depression angle from spacecraft altitude
  const safeAlt = Math.max(0, Number(altKm) || 0);
  const limbDipDeg =
    Math.acos(Math.min(1, EARTH_RADIUS_KM / (EARTH_RADIUS_KM + safeAlt))) * RAD2DEG;
  // Spacecraft enters Earth's shadow cylinder when solar elevation drops below -limbDipDeg
  const marginDeg = solarElevDeg + limbDipDeg;
  // Sub-satellite ground illumination (what a nadir camera actually sees!)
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

/**
 * Compute approximate nadir horizon / sensor footprint radius on Earth's surface (km).
 */
export function computeFootprintRadiusKm(meta, altKm) {
  if (meta?.role === "geo") return 6200;
  if (Number.isFinite(meta?.swathKm) && meta.swathKm > 0) {
    return meta.role === "video" ? meta.swathKm : Math.max(120, meta.swathKm * 0.5);
  }
  const safeAlt = Math.max(200, Number(altKm) || 420);
  const centralRad = Math.acos(EARTH_RADIUS_KM / (EARTH_RADIUS_KM + safeAlt));
  return Math.round(centralRad * EARTH_RADIUS_KM);
}

/**
 * Propagate one compiled satellite record to nowMs.
 */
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
      hasLiveVideo: Boolean(meta.hasLiveVideo),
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

/**
 * Compute time (minutes) until next orbital daylight/eclipse transition for a LEO station (e.g. ISS).
 */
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

/**
 * Generate a 1-orbit polyline [lat, lon, altKm][] (20% behind, 80% ahead).
 */
export function computeOrbitTrack(satrec, nowMs = Date.now(), { periodMin = 93, steps = 96 } = {}) {
  if (!satrec) return [];
  const pts = [];
  const startOffsetMs = -periodMin * 0.2 * 60_000;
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
        pts.push([lat, lon, altKm]);
      }
    } catch {
      // Skip invalid sample
    }
  }
  return pts;
}

/**
 * Compute great-circle ground ring [lat, lon][] around (latDeg, lonDeg) with radiusKm.
 */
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

/**
 * Predict upcoming LEO satellite passes over (targetLat, targetLon) using coarse-to-fine SGP4 search.
 * Runs in ~2-5ms for ~14 LEO spacecraft across a 12-hour horizon.
 */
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
    const maxRadiusKm = item.meta.role === "video" ? 1350 : Math.max(420, (item.meta.swathKm || 300) * 0.9);
    const coarseStepMin = 3;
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
        // Refine around bestT in 30-second steps, then take first upcoming pass for this spacecraft
        let refT = bestT;
        let refD = bestD;
        let refPos = null;
        for (let s = -180; s <= 180; s += 30) {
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
        const maxElevDeg = Math.max(
          5,
          Math.min(90, Math.round(Math.atan2(alt, Math.max(1, refD)) * RAD2DEG)),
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

/**
 * Format compact ETA string (e.g. "14m", "3h 22m").
 */
export function formatPassEta(etaMin) {
  if (!Number.isFinite(etaMin) || etaMin <= 0) return "Overhead";
  if (etaMin < 60) return `${Math.round(etaMin)}m`;
  const h = Math.floor(etaMin / 60);
  const m = Math.round(etaMin % 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}
