// Pure geographic coordinate mappings for ISO 3166-1 countries, UN M49 regions,
// exchange suffixes, and news keyword geocoding. No browser/server globals.

export const REGION_COORDS = Object.freeze({
  "north-america": { lat: 41.5, lon: -99.0, label: "North America" },
  "central-south-america": {
    lat: -14.2,
    lon: -59.5,
    label: "Central & South America",
  },
  europe: { lat: 50.1, lon: 10.4, label: "Europe" },
  asia: { lat: 31.2, lon: 104.5, label: "Asia" },
  africa: { lat: 2.5, lon: 21.0, label: "Africa" },
  oceania: { lat: -25.3, lon: 133.8, label: "Oceania" },
  global: { lat: 20.0, lon: 12.0, label: "Global" },
});

export const COUNTRY_COORDS = Object.freeze({
  US: { lat: 38.9, lon: -77.04, name: "United States", region: "north-america" },
  CA: { lat: 45.42, lon: -75.69, name: "Canada", region: "north-america" },
  MX: {
    lat: 19.43,
    lon: -99.13,
    name: "Mexico",
    region: "central-south-america",
  },
  BR: {
    lat: -15.79,
    lon: -47.88,
    name: "Brazil",
    region: "central-south-america",
  },
  AR: {
    lat: -34.6,
    lon: -58.38,
    name: "Argentina",
    region: "central-south-america",
  },
  CL: {
    lat: -33.45,
    lon: -70.66,
    name: "Chile",
    region: "central-south-america",
  },
  CO: {
    lat: 4.71,
    lon: -74.07,
    name: "Colombia",
    region: "central-south-america",
  },
  PE: {
    lat: -12.05,
    lon: -77.04,
    name: "Peru",
    region: "central-south-america",
  },
  PA: {
    lat: 8.98,
    lon: -79.52,
    name: "Panama",
    region: "central-south-america",
  },
  VE: {
    lat: 10.48,
    lon: -66.9,
    name: "Venezuela",
    region: "central-south-america",
  },
  GB: { lat: 51.51, lon: -0.13, name: "United Kingdom", region: "europe" },
  DE: { lat: 50.11, lon: 8.68, name: "Germany", region: "europe" },
  FR: { lat: 48.86, lon: 2.35, name: "France", region: "europe" },
  NL: { lat: 52.37, lon: 4.9, name: "Netherlands", region: "europe" },
  BE: { lat: 50.85, lon: 4.35, name: "Belgium", region: "europe" },
  CH: { lat: 47.37, lon: 8.54, name: "Switzerland", region: "europe" },
  AT: { lat: 48.21, lon: 16.37, name: "Austria", region: "europe" },
  IT: { lat: 45.46, lon: 9.19, name: "Italy", region: "europe" },
  ES: { lat: 40.42, lon: -3.7, name: "Spain", region: "europe" },
  PT: { lat: 38.72, lon: -9.14, name: "Portugal", region: "europe" },
  IE: { lat: 53.35, lon: -6.26, name: "Ireland", region: "europe" },
  SE: { lat: 59.33, lon: 18.07, name: "Sweden", region: "europe" },
  NO: { lat: 59.91, lon: 10.75, name: "Norway", region: "europe" },
  DK: { lat: 55.68, lon: 12.57, name: "Denmark", region: "europe" },
  FI: { lat: 60.17, lon: 24.94, name: "Finland", region: "europe" },
  PL: { lat: 52.23, lon: 21.01, name: "Poland", region: "europe" },
  CZ: { lat: 50.08, lon: 14.44, name: "Czechia", region: "europe" },
  GR: { lat: 37.98, lon: 23.73, name: "Greece", region: "europe" },
  RO: { lat: 44.43, lon: 26.1, name: "Romania", region: "europe" },
  UA: { lat: 50.45, lon: 30.52, name: "Ukraine", region: "europe" },
  RU: { lat: 55.76, lon: 37.62, name: "Russia", region: "europe" },
  TR: { lat: 41.01, lon: 28.98, name: "Turkey", region: "asia" },
  IL: { lat: 32.08, lon: 34.78, name: "Israel", region: "asia" },
  SA: { lat: 24.71, lon: 46.68, name: "Saudi Arabia", region: "asia" },
  AE: { lat: 25.2, lon: 55.27, name: "United Arab Emirates", region: "asia" },
  QA: { lat: 25.29, lon: 51.53, name: "Qatar", region: "asia" },
  KW: { lat: 29.38, lon: 47.98, name: "Kuwait", region: "asia" },
  OM: { lat: 23.59, lon: 58.41, name: "Oman", region: "asia" },
  IR: { lat: 35.69, lon: 51.39, name: "Iran", region: "asia" },
  IQ: { lat: 33.31, lon: 44.37, name: "Iraq", region: "asia" },
  YE: { lat: 15.37, lon: 44.19, name: "Yemen", region: "asia" },
  EG: { lat: 30.04, lon: 31.24, name: "Egypt", region: "africa" },
  ZA: { lat: -26.2, lon: 28.05, name: "South Africa", region: "africa" },
  NG: { lat: 6.52, lon: 3.38, name: "Nigeria", region: "africa" },
  MA: { lat: 33.57, lon: -7.59, name: "Morocco", region: "africa" },
  CD: { lat: -4.44, lon: 15.27, name: "DR Congo", region: "africa" },
  KE: { lat: -1.29, lon: 36.82, name: "Kenya", region: "africa" },
  CN: { lat: 31.23, lon: 121.47, name: "China", region: "asia" },
  HK: { lat: 22.32, lon: 114.17, name: "Hong Kong", region: "asia" },
  TW: { lat: 25.03, lon: 121.56, name: "Taiwan", region: "asia" },
  JP: { lat: 35.68, lon: 139.65, name: "Japan", region: "asia" },
  KR: { lat: 37.57, lon: 126.98, name: "South Korea", region: "asia" },
  IN: { lat: 19.08, lon: 72.88, name: "India", region: "asia" },
  SG: { lat: 1.35, lon: 103.82, name: "Singapore", region: "asia" },
  MY: { lat: 3.14, lon: 101.69, name: "Malaysia", region: "asia" },
  ID: { lat: -6.21, lon: 106.85, name: "Indonesia", region: "asia" },
  VN: { lat: 21.03, lon: 105.85, name: "Vietnam", region: "asia" },
  TH: { lat: 13.76, lon: 100.5, name: "Thailand", region: "asia" },
  PH: { lat: 14.6, lon: 120.98, name: "Philippines", region: "asia" },
  AU: { lat: -33.87, lon: 151.21, name: "Australia", region: "oceania" },
  NZ: { lat: -36.85, lon: 174.76, name: "New Zealand", region: "oceania" },
});

const EXCHANGE_TO_COUNTRY = Object.freeze({
  DE: "DE",
  F: "DE",
  MU: "DE",
  BE: "DE",
  DU: "DE",
  HM: "DE",
  HA: "DE",
  SG: "DE",
  L: "GB",
  IL: "GB",
  PA: "FR",
  AS: "NL",
  BR: "BE",
  SW: "CH",
  S: "CH",
  VI: "AT",
  MI: "IT",
  MC: "ES",
  LS: "PT",
  IR: "IE",
  ST: "SE",
  OL: "NO",
  CO: "DK",
  HE: "FI",
  WA: "PL",
  TO: "CA",
  V: "CA",
  NE: "CA",
  T: "JP",
  HK: "HK",
  TW: "TW",
  TWO: "TW",
  KS: "KR",
  KQ: "KR",
  SS: "CN",
  SZ: "CN",
  NS: "IN",
  BO: "IN",
  SI: "SG",
  AX: "AU",
  NZ: "NZ",
  SA: "BR",
  MX: "MX",
  JO: "ZA",
  TA: "IL",
  SR: "SA",
});

export function inferListingLocation(symbol = "", exchange = "") {
  const clean = String(symbol || "")
    .trim()
    .toUpperCase();
  const suffix = clean.includes(".") ? clean.split(".").pop() : "";
  if (suffix && EXCHANGE_TO_COUNTRY[suffix]) {
    const code = EXCHANGE_TO_COUNTRY[suffix];
    return { code, ...COUNTRY_COORDS[code] };
  }
  const ex = String(exchange || "").toUpperCase();
  if (ex.includes("XETRA") || ex.includes("FRA") || ex.includes("GER"))
    return { code: "DE", ...COUNTRY_COORDS.DE };
  if (ex.includes("LON") || ex.includes("LSE"))
    return { code: "GB", ...COUNTRY_COORDS.GB };
  if (ex.includes("PAR") || ex.includes("EPA"))
    return { code: "FR", ...COUNTRY_COORDS.FR };
  if (ex.includes("AMS")) return { code: "NL", ...COUNTRY_COORDS.NL };
  if (ex.includes("SWX") || ex.includes("EBS"))
    return { code: "CH", ...COUNTRY_COORDS.CH };
  if (ex.includes("TYO") || ex.includes("JPX"))
    return { code: "JP", ...COUNTRY_COORDS.JP };
  if (ex.includes("HKG") || ex.includes("HKSE"))
    return { code: "HK", ...COUNTRY_COORDS.HK };
  if (ex.includes("TAI") || ex.includes("TPE"))
    return { code: "TW", ...COUNTRY_COORDS.TW };
  if (ex.includes("KSC") || ex.includes("KRX"))
    return { code: "KR", ...COUNTRY_COORDS.KR };
  if (ex.includes("TOR") || ex.includes("TSX"))
    return { code: "CA", ...COUNTRY_COORDS.CA };
  if (ex.includes("ASX")) return { code: "AU", ...COUNTRY_COORDS.AU };
  return { code: "US", ...COUNTRY_COORDS.US };
}

export function coordinatesForGeography(geography = {}) {
  const countries = Array.isArray(geography.countries)
    ? geography.countries
    : [];
  for (const code of countries) {
    if (COUNTRY_COORDS[code]) return { code, ...COUNTRY_COORDS[code] };
  }
  const regions = Array.isArray(geography.regions) ? geography.regions : [];
  for (const region of regions) {
    if (REGION_COORDS[region])
      return {
        code: region,
        lat: REGION_COORDS[region].lat,
        lon: REGION_COORDS[region].lon,
        name: REGION_COORDS[region].label,
        region,
      };
  }
  return null;
}

const GEO_KEYWORD_RULES = [
  {
    nodeId: "hormuz",
    lat: 26.56,
    lon: 56.25,
    place: "Strait of Hormuz",
    re: /\b(hormuz|persian gulf|iran|iranian|oman gulf|kharg)\b/i,
  },
  {
    nodeId: "ukraine-black-sea",
    lat: 47.8,
    lon: 33.4,
    place: "Ukraine & Black Sea",
    re: /\b(ukraine|ukrainian|kyiv|odesa|odessa|black sea|crimea|donbas|russian?\s+(war|sanctions|invasion|gas|oil))\b/i,
  },
  {
    nodeId: "bab-el-mandeb",
    lat: 12.58,
    lon: 43.33,
    place: "Red Sea & Bab el-Mandeb",
    re: /\b(red sea|houthi|bab el-mandeb|yemen|aden)\b/i,
  },
  {
    nodeId: "suez",
    lat: 30.58,
    lon: 32.27,
    place: "Suez Canal",
    re: /\b(suez|egypt\s+canal|port said)\b/i,
  },
  {
    nodeId: "taiwan-strait",
    lat: 24.15,
    lon: 119.5,
    place: "Taiwan Strait",
    re: /\b(taiwan|tsmc|taipei|hsinchu|taiwan strait)\b/i,
  },
  {
    nodeId: "panama",
    lat: 9.08,
    lon: -79.68,
    place: "Panama Canal",
    re: /\b(panama canal|gatun|panama\s+shipping)\b/i,
  },
  {
    nodeId: "malacca",
    lat: 2.5,
    lon: 101.2,
    place: "Strait of Malacca",
    re: /\b(malacca|singapore\s+strait|singapore\s+port)\b/i,
  },
  {
    nodeId: "south-china-sea",
    lat: 14.5,
    lon: 114.2,
    place: "South China Sea",
    re: /\b(south china sea|spratly|philippine sea|hainan|scarborough)\b/i,
  },
  {
    nodeId: "china-bri-khorgos",
    lat: 44.21,
    lon: 80.41,
    place: "China BRI · Eurasia",
    re: /\b(belt and road|\bbri\b|khorgos|cpec|gwadar|chancay|hambantota|xinjiang)\b/i,
  },
  {
    nodeId: "china-rare-earths-baotou",
    lat: 40.66,
    lon: 109.84,
    place: "China · Rare Earths & Critical Tech",
    re: /\b(rare earth|baotou|gallium|germanium|antimony|graphite|smic|ymtc|catl|huawei|deepseek)\b/i,
  },
  {
    nodeId: "russia-arctic-nsr",
    lat: 71.27,
    lon: 72.07,
    place: "Russia · Arctic & NSR",
    re: /\b(yamal|arctic lng|northern sea route|murmansk|novatek|vostok oil|icebreaker|norilsk)\b/i,
  },
  {
    nodeId: "russia-baltic-ustluga",
    lat: 59.68,
    lon: 28.4,
    place: "Russia · Baltic Oil & Shadow Fleet",
    re: /\b(ust-luga|ust luga|primorsk|shadow fleet|urals crude|russian oil|rosneft|transneft|novorossiysk)\b/i,
  },
  {
    nodeId: "russia-pacific-kozmino",
    lat: 42.73,
    lon: 133.01,
    place: "Russia · Far East & Siberia Energy",
    re: /\b(kozmino|espo|sakhalin|power of siberia|vladivostok|gazprom|rosatom|moscow|kremlin|russia|russian)\b/i,
  },
  {
    nodeId: "gaza-levant",
    lat: 32.08,
    lon: 34.78,
    place: "Middle East / Levant",
    re: /\b(israel|gaza|lebanon|hezbollah|middle east|levant|tel aviv)\b/i,
  },
  {
    nodeId: "us-tariff-corridor",
    lat: 38.9,
    lon: -77.04,
    place: "Washington · US Policy",
    re: /\b(tariff|tariffs|white house|congress|senate|sec\s|federal reserve|fed\s+rate|doj|ftc|export control|washington)\b/i,
  },
  {
    nodeId: "eu-sanctions-brussels",
    lat: 50.85,
    lon: 4.35,
    place: "Brussels · European Union",
    re: /\b(european union|eu\s+commission|brussels|ecb|eurozone|european\s+market)\b/i,
  },
  {
    nodeId: "shanghai",
    lat: 31.23,
    lon: 121.47,
    place: "China · Shanghai",
    re: /\b(china|chinese|beijing|shanghai|shenzhen|pboc|hong kong)\b/i,
  },
  {
    nodeId: "frankfurt-ecb",
    lat: 50.11,
    lon: 8.68,
    place: "Germany · Frankfurt",
    re: /\b(germany|german|frankfurt|berlin|bundesbank|munich|dax)\b/i,
  },
  {
    nodeId: "london-city",
    lat: 51.51,
    lon: -0.13,
    place: "United Kingdom · London",
    re: /\b(uk\b|britain|british|london|bank of england|ftse|north sea)\b/i,
  },
  {
    nodeId: "tokyo-precision",
    lat: 35.68,
    lon: 139.65,
    place: "Japan · Tokyo",
    re: /\b(japan|japanese|tokyo|bank of japan|boj|yen|nikkei)\b/i,
  },
  {
    nodeId: "seoul-memory",
    lat: 37.57,
    lon: 126.98,
    place: "South Korea · Seoul",
    re: /\b(south korea|korean|seoul|sk hynix|samsung|kospi)\b/i,
  },
  {
    nodeId: "mumbai-west",
    lat: 19.08,
    lon: 72.88,
    place: "India · Mumbai",
    re: /\b(india|indian|mumbai|new delhi|nifty|sensex)\b/i,
  },
  {
    nodeId: "santos-brazil",
    lat: -23.96,
    lon: -46.33,
    place: "Brazil · South America",
    re: /\b(brazil|brazilian|sao paulo|latin america|argentina|chile|mexico)\b/i,
  },
  {
    nodeId: "silicon-valley",
    lat: 37.39,
    lon: -122.08,
    place: "Silicon Valley · US Tech",
    re: /\b(silicon valley|california|ai\s+chip|data center|hyperscaler|cloud|semiconductor)\b/i,
  },
  {
    nodeId: "wall-street",
    lat: 40.71,
    lon: -74.01,
    place: "New York · Wall Street",
    re: /\b(wall street|new york|nasdaq|nyse|s&p 500|treasury yield)\b/i,
  },
  {
    nodeId: "houston-lng",
    lat: 29.76,
    lon: -95.37,
    place: "US Gulf · Energy & LNG",
    re: /\b(lng|shale|permian|texas|gulf coast|opec|brent|crude oil|refinery)\b/i,
  },
];

export function geocodeHeadlineText(text = "") {
  const input = String(text || "");
  if (!input.trim()) return null;
  for (const rule of GEO_KEYWORD_RULES) {
    if (rule.re.test(input)) {
      return {
        nodeId: rule.nodeId,
        lat: rule.lat,
        lon: rule.lon,
        place: rule.place,
      };
    }
  }
  return null;
}

export function isValidRealCoord(lat, lon, { maxLat = 90, rejectNullIsland = true } = {}) {
  if (typeof lat !== "number" || typeof lon !== "number") return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat < -maxLat || lat > maxLat || lon < -180 || lon > 180) return false;
  if (rejectNullIsland && Math.abs(lat) < 0.05 && Math.abs(lon) < 0.05) return false;
  return true;
}

export function haversineKm(a, b, c, d) {
  const lat1 = typeof a === "object" && a !== null ? a.lat : a;
  const lon1 = typeof a === "object" && a !== null ? a.lon : b;
  const lat2 = typeof a === "object" && a !== null ? b.lat : c;
  const lon2 = typeof a === "object" && a !== null ? b.lon : d;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(Math.max(0, 1 - s)));
}
