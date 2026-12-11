import {aisNumber,isFix,reportTime,preferredReport} from "../../src/domain/globe-voyage.js";
// Institutional-grade Multi-INT Data Harness with Stale-While-Revalidate caching,
// independent per-source circuit isolation, multi-wire deduplication, and background refresh.
//
// Active real-world open feeds (all fixed HTTPS hosts, bounded sizes & timeouts):
// - OSINT Multi-Wire: BBC World, BBC Business, Al Jazeera English, CNBC World, CNBC Finance,
//   Guardian World, Guardian Business
// - GEOINT / MASINT: USGS Real-Time Earthquakes (M4.5+), NASA EONET v3 Earth Observatory
// - CYBINT / TECHINT: US CISA Known Exploited Vulnerabilities (KEV) Catalog
// - SOCMINT / TECHINT: Hacker News Front-Page Tech/Policy Velocity

import { inflateRawSync } from "node:zlib";
import { safeURL } from "../platform/util.js";
import { createRequestCache } from "../market/cache.js";
import { resolveVesselFlag } from "../../src/shared/maritime-flags.js";
import {
  COUNTRY_COORDS,
  geocodeHeadlineText,
  haversineKm,
  isValidRealCoord,
} from "../../src/domain/globe-geography.js";
import {
  CLOUD_AI_REGIONS,
  FLAGSHIP_CABLE_SPECS,
  GLOBE_NODES,
} from "../../src/domain/globe-catalog.js";
import {
  extractMentionedNations,
  geocodeConflictSite,
} from "../../src/domain/globe-conflicts-catalog.js";
import {
  CONFLICT_CLASSIFIER_VERSION,
  classifyConflictDispatch,
  clusterUnmatchedKineticEvents,
  evaluateGdeltRow,
  mergeCorroboratedConflictEvents,
  normalizeConflictEvent,
  normalizeConflictTheater,
  parseReliefWebReportsPayload,
  parseUcdpEventsPayload,
  parseWikiOngoingConflicts,
} from "../../src/domain/globe-conflict-classifier.js";
import { createConflictVerifier } from "./conflict-verifier.js";

const UA = "Reentry-Global-Intelligence/3.0 (contact@reentry.app)";

const cleanText = (value, max = 240) =>
  String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/g, "'")
    .replace(/&mdash;|&ndash;/g, "-")
    .replace(/&#\d+;/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const safeLink = (value) => {
  try {
    return safeURL(value);
  } catch {
    return null;
  }
};

// High-signal filter for geopolitical, macro, market, energy, security, & tech OSINT
const MARKET_GEO_SIGNAL_RE =
  /\b(war|military|missile|strike|attack|troops|nato|ukraine|russia|iran|hormuz|israel|gaza|lebanon|red sea|houthi|suez|taiwan|china|tariff|sanction|trade|export|import|oil|crude|brent|gas|lng|energy|opec|nuclear|shipping|port|canal|economy|inflation|bank|fed|ecb|rate|debt|budget|gdp|market|stock|chip|semiconductor|nvidia|apple|microsoft|google|meta|amazon|tesla|ai\b|cyber|hack|outage|flight|aviation|airline|mine|mining|copper|lithium|gold|grain|election|parliament|minister|president|trump|xi\b|putin|eu\b|brussels|congress|sec\b|doj|antitrust|merger|layoff|recession|crisis|border|diplomat|ceasefire|treaty|supply chain|treasury|yield|currency|yen|euro|dollar|bond)\b/i;

const CRITICAL_SIGNAL_RE =
  /\b(war|missile|airstrike|strike|attack|blockade|sanction|crisis|tariff|surge|crash|shutdown|halt|explosion|invasion|nuclear|ransomware|zero-day|emergency|default|recession)\b/i;

// Known tech/infrastructure vendor mappings for CISA KEV -> coordinates & stocks
const CISA_VENDOR_MAP = [
  { re: /\bmicrosoft\b/i, symbol: "MSFT", lat: 47.64, lon: -122.13, city: "Redmond, US" },
  { re: /\bapple\b/i, symbol: "AAPL", lat: 37.33, lon: -122.01, city: "Cupertino, US" },
  { re: /\bgoogle|chromium|android\b/i, symbol: "GOOGL", lat: 37.42, lon: -122.08, city: "Mountain View, US" },
  { re: /\bmeta\b/i, symbol: "META", lat: 37.48, lon: -122.15, city: "Menlo Park, US" },
  { re: /\bcisco\b/i, symbol: "CSCO", lat: 37.41, lon: -121.95, city: "San Jose, US" },
  { re: /\bpalo alto\b/i, symbol: "PANW", lat: 37.38, lon: -121.98, city: "Santa Clara, US" },
  { re: /\bfortinet\b/i, symbol: "FTNT", lat: 37.39, lon: -122.02, city: "Sunnyvale, US" },
  { re: /\bf5\b/i, symbol: "FFIV", lat: 47.62, lon: -122.35, city: "Seattle, US" },
  { re: /\boracle\b/i, symbol: "ORCL", lat: 30.26, lon: -97.74, city: "Austin, US" },
  { re: /\bsap\b/i, symbol: "SAP.DE", lat: 49.29, lon: 8.64, city: "Walldorf, DE" },
  { re: /\badobe\b/i, symbol: "ADBE", lat: 37.33, lon: -121.89, city: "San Jose, US" },
  { re: /\bvmware|broadcom\b/i, symbol: "AVGO", lat: 37.4, lon: -121.92, city: "Palo Alto, US" },
  { re: /\bnvidia\b/i, symbol: "NVDA", lat: 37.37, lon: -122.04, city: "Santa Clara, US" },
  { re: /\bintel\b/i, symbol: "INTC", lat: 37.39, lon: -121.96, city: "Santa Clara, US" },
  { re: /\bamd\b/i, symbol: "AMD", lat: 37.38, lon: -121.97, city: "Santa Clara, US" },
  { re: /\bjuniper\b/i, symbol: "JNPR", lat: 37.4, lon: -122.03, city: "Sunnyvale, US" },
  { re: /\bsamsung\b/i, symbol: "005930.KS", lat: 37.26, lon: 127.03, city: "Suwon, KR" },
  { re: /\bcheck point\b/i, symbol: "CHKP", lat: 32.07, lon: 34.79, city: "Tel Aviv, IL" },
  { re: /\bsiemens\b/i, symbol: "SIE.DE", lat: 48.14, lon: 11.58, city: "Munich, DE" },
  { re: /\bgitlab\b/i, symbol: "GTLB", lat: 37.77, lon: -122.42, city: "San Francisco, US" },
  { re: /\bcloudflare\b/i, symbol: "NET", lat: 37.78, lon: -122.39, city: "San Francisco, US" },
  { re: /\bcrowdstrike\b/i, symbol: "CRWD", lat: 30.27, lon: -97.74, city: "Austin, US" },
  { re: /\bivanti\b/i, symbol: null, lat: 40.56, lon: -111.89, city: "South Jordan, US" },
  { re: /\bsonicwall\b/i, symbol: null, lat: 37.43, lon: -121.9, city: "Milpitas, US" },
  { re: /\blinux|apache|mozilla|openssl|php\b/i, symbol: null, lat: 38.9, lon: -77.04, city: "Global Infrastructure" },
];

const CENTRAL_BANK_FEEDS = [
  {
    id: "fed",
    label: "Federal Reserve",
    nodeId: "us-tariff-corridor",
    lat: 38.89,
    lon: -77.04,
    url: "https://www.federalreserve.gov/feeds/press_all.xml",
  },
  {
    id: "ecb",
    label: "European Central Bank",
    nodeId: "frankfurt-ecb",
    lat: 50.11,
    lon: 8.68,
    url: "https://www.ecb.europa.eu/rss/press.html",
  },
  {
    id: "ecb-stat",
    label: "ECB Statistical Releases",
    nodeId: "frankfurt-ecb",
    lat: 50.11,
    lon: 8.68,
    url: "https://www.ecb.europa.eu/rss/statpress.html",
  },
  {
    id: "boe",
    label: "Bank of England",
    nodeId: "london-city",
    lat: 51.51,
    lon: -0.09,
    url: "https://www.bankofengland.co.uk/rss/news",
  },
  {
    id: "boj",
    label: "Bank of Japan",
    nodeId: "tokyo-precision",
    lat: 35.68,
    lon: 139.77,
    url: "https://www.boj.or.jp/en/rss/whatsnew.xml",
  },
  {
    id: "snb",
    label: "Swiss National Bank",
    nodeId: null,
    lat: 47.37,
    lon: 8.54,
    url: "https://www.snb.ch/public/en/rss/news",
  },
  {
    id: "rba",
    label: "Reserve Bank of Australia",
    nodeId: "pilbara-aus",
    lat: -33.87,
    lon: 151.21,
    url: "https://www.rba.gov.au/rss/rss-cb-media-releases.xml",
  },
  {
    id: "boc",
    label: "Bank of Canada",
    nodeId: null,
    lat: 45.42,
    lon: -75.7,
    url: "https://www.bankofcanada.ca/content_type/press-releases/feed/",
  },
];

const US_STATE_COORDS = Object.freeze({
  CA: [37.4, -122.0],
  NY: [40.71, -74.01],
  TX: [29.76, -95.37],
  WA: [47.61, -122.33],
  MA: [42.36, -71.06],
  IL: [41.88, -87.63],
  FL: [25.76, -80.19],
  NJ: [40.73, -74.17],
  PA: [39.95, -75.17],
  GA: [33.75, -84.39],
  NC: [35.23, -80.84],
  OH: [39.96, -83.0],
  MI: [42.33, -83.05],
  VA: [38.9, -77.26],
  MD: [39.29, -76.61],
  CO: [39.74, -104.99],
  AZ: [33.45, -112.07],
  MN: [44.98, -93.27],
  WI: [43.04, -87.91],
  DE: [39.74, -75.55],
  CT: [41.18, -73.19],
});

function matchCloudRegion(text = "") {
  const hay = String(text || "");
  for (const reg of CLOUD_AI_REGIONS) {
    if (reg.matchRe.test(hay)) return reg;
  }
  return CLOUD_AI_REGIONS[0];
}

const OSINT_RSS_WIRES = [
  { id: "bbc-world", label: "BBC World", url: "https://feeds.bbci.co.uk/news/world/rss.xml", priority: 2 },
  { id: "bbc-biz", label: "BBC Business", url: "https://feeds.bbci.co.uk/news/business/rss.xml", priority: 2 },
  { id: "aljazeera", label: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml", priority: 2 },
  { id: "cnbc-world", label: "CNBC World", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362", priority: 3 },
  { id: "cnbc-fin", label: "CNBC Markets", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664", priority: 3 },
  { id: "guardian-world", label: "Guardian World", url: "https://www.theguardian.com/world/rss", priority: 1 },
  { id: "guardian-biz", label: "Guardian Business", url: "https://www.theguardian.com/uk/business/rss", priority: 2 },
  { id: "scmp", label: "SCMP China", url: "https://www.scmp.com/rss/91/feed", priority: 3 },
  { id: "nikkei-asia", label: "Nikkei Asia", url: "https://asia.nikkei.com/rss/feed/nar", priority: 3 },
  { id: "moscow-times", label: "Moscow Times", url: "https://www.themoscowtimes.com/rss/news", priority: 3 },
];

const CONFLICT_RSS_WIRES = [
  { id: "gnews-conflict", label: "Global Wire", url: "https://news.google.com/rss/search?q=airstrike+OR+missile+OR+ceasefire+OR+clashes+OR+frontline+OR+military+offensive&hl=en-US&gl=US&ceid=US:en", priority: 1 },
  { id: "crisisgroup", label: "Crisis Group", url: "https://www.crisisgroup.org/rss.xml", priority: 1 },
  { id: "un-peace", label: "UN Peace & Security", url: "https://news.un.org/feed/subscribe/en/news/topic/peace-and-security/feed/rss.xml", priority: 1 },
  { id: "reliefweb-peace", label: "UN OCHA ReliefWeb", url: "https://reliefweb.int/updates/rss.xml?advanced-search=%28T4599%29", priority: 1 },
  { id: "bbc-me", label: "BBC Middle East", url: "https://feeds.bbci.co.uk/news/world/middle_east/rss.xml", priority: 2 },
  { id: "bbc-eu", label: "BBC Europe", url: "https://feeds.bbci.co.uk/news/world/europe/rss.xml", priority: 2 },
  { id: "bbc-af", label: "BBC Africa", url: "https://feeds.bbci.co.uk/news/world/africa/rss.xml", priority: 2 },
  { id: "bbc-asia", label: "BBC Asia", url: "https://feeds.bbci.co.uk/news/world/asia/rss.xml", priority: 2 },
  { id: "bbc-latam", label: "BBC Americas", url: "https://feeds.bbci.co.uk/news/world/latin_america/rss.xml", priority: 2 },
  { id: "france24", label: "France 24", url: "https://www.france24.com/en/rss", priority: 2 },
  { id: "dw-world", label: "DW World", url: "https://rss.dw.com/xml/rss-en-world", priority: 2 },
  { id: "pravda-ua", label: "Ukrainska Pravda", url: "https://www.pravda.com.ua/eng/rss/", priority: 2 },
  { id: "times-il", label: "Times of Israel", url: "https://www.timesofisrael.com/feed/", priority: 2 },
  { id: "irrawaddy", label: "The Irrawaddy", url: "https://www.irrawaddy.com/feed", priority: 2 },
  { id: "defense-one", label: "Defense One", url: "https://www.defenseone.com/rss/all/", priority: 3 },
  { id: "breaking-def", label: "Breaking Defense", url: "https://breakingdefense.com/feed/", priority: 3 },
  { id: "war-rocks", label: "War on the Rocks", url: "https://warontherocks.com/feed/", priority: 3 },
];

function extractSingleZipEntry(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 30) return null;
  if (buf.readUInt32LE(0) !== 0x04034b50) return null; // PK\x03\x04
  const method = buf.readUInt16LE(8);
  const compSize = buf.readUInt32LE(18);
  const nameLen = buf.readUInt16LE(26);
  const extraLen = buf.readUInt16LE(28);
  const dataStart = 30 + nameLen + extraLen;
  // Handle data-descriptor (compSize === 0) by locating central directory PK\x01\x02
  let dataEnd = compSize > 0 ? dataStart + compSize : buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), dataStart);
  if (dataEnd < dataStart || dataEnd > buf.length) dataEnd = buf.length;
  const slice = buf.subarray(dataStart, dataEnd);
  if (method === 0) return slice;
  if (method === 8) return inflateRawSync(slice);
  return null;
}

function countDistinctIncidents(dispatches = []) {
  const clusters = [];
  for (const d of dispatches) {
    const tokens = new Set(
      String(d?.title || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 3),
    );
    if (!tokens.size) continue;
    const isSame = clusters.some((prev) => {
      let inter = 0;
      for (const t of tokens) if (prev.has(t)) inter++;
      const union = prev.size + tokens.size - inter;
      return union > 0 && inter / union >= 0.42;
    });
    if (!isSame) clusters.push(tokens);
  }
  return clusters.length;
}

const AIS_GLOBAL_ZONES = [
  // Wide 10x10 deg (~100 sq deg max) regional ocean & open-sea shipping grids (zero-key Open Waters AIS)
  { id: "north-sea", name: "North Sea / English Channel", region: "Europe", bbox: "51,-2,61,8", cap: 110 },
  { id: "biscay-atl", name: "North Atlantic / Bay of Biscay", region: "Europe / Atlantic", bbox: "42,-12,52,-2", cap: 80 },
  { id: "canaries-atl", name: "Canary Islands / East Atlantic", region: "Europe / Atlantic", bbox: "24,-20,34,-10", cap: 75 },
  { id: "azores-atl", name: "Azores / Mid-Atlantic", region: "Atlantic", bbox: "33,-33,43,-23", cap: 40 },
  { id: "west-med", name: "Western Med / Gibraltar", region: "Europe / Med", bbox: "35,-6,44,5", cap: 100 },
  { id: "central-med", name: "Central Med / Adriatic", region: "Europe / Med", bbox: "32,12,41,23", cap: 85 },
  { id: "aegean-black", name: "Aegean / Bosporus / Black Sea", region: "Russia / Black Sea", bbox: "36,23,45,34", cap: 95 },
  { id: "east-med", name: "Eastern Med / Cyprus / Levant", region: "Europe / Med", bbox: "31,25,38,36", cap: 70 },
  { id: "suez-redsea", name: "Suez / North Red Sea", region: "Middle East", bbox: "24,31,33,39", cap: 65 },
  { id: "bab-el-mandeb", name: "Bab el-Mandeb / Gulf of Aden", region: "Middle East", bbox: "10,41,18,51", cap: 85 },
  { id: "baltic-full", name: "Baltic Sea / Danish Straits", region: "Russia / Baltic", bbox: "54,10,63,21", cap: 100 },
  { id: "kerch-azov", name: "Kerch Strait / NE Black Sea", region: "Russia / Black Sea", bbox: "41,33,47,42", cap: 60 },
  { id: "norway-sea", name: "Norwegian Sea / North Cape", region: "Russia / Arctic", bbox: "61,2,71,12", cap: 75 },
  { id: "barents-arctic", name: "Barents Sea / Arctic Route", region: "Russia / Arctic", bbox: "68,12,75,26", cap: 65 },
  { id: "persian-gulf", name: "Persian Gulf / Gulf of Oman", region: "Middle East", bbox: "20,50,29,61", cap: 75 },
  { id: "arabian-india", name: "Arabian Sea / West India", region: "Indo-Pacific", bbox: "10,66,20,76", cap: 60 },
  { id: "malacca-java", name: "Malacca / Singapore / Java Sea", region: "China / Indo-Pacific", bbox: "-4,98,6,108", cap: 115 },
  { id: "lombok-makassar", name: "Lombok / Sunda / Makassar Straits", region: "China / Indo-Pacific", bbox: "-11,105,-1,119", cap: 80 },
  { id: "scs-luzon", name: "South China Sea / Luzon Strait", region: "China / Indo-Pacific", bbox: "12,118,22,128", cap: 80 },
  { id: "taiwan-ecs", name: "Taiwan / HK / East China Sea", region: "China / Indo-Pacific", bbox: "20,114,30,124", cap: 110 },
  { id: "yellow-korea", name: "Yellow Sea / Korea Strait", region: "China / Indo-Pacific", bbox: "30,122,40,132", cap: 90 },
  { id: "bohai-dalian", name: "Bohai Sea / Dalian / Tianjin", region: "China / Indo-Pacific", bbox: "36,117,42,125", cap: 75 },
  { id: "japan-pac", name: "Japan Pacific / Tokyo / Osaka", region: "China / Indo-Pacific", bbox: "31,132,41,142", cap: 95 },
  { id: "us-east", name: "US East Coast / Atlantic", region: "Americas", bbox: "32,-80,42,-70", cap: 75 },
  { id: "florida-se", name: "Florida Strait / Bahamas", region: "Americas", bbox: "22,-84,32,-74", cap: 70 },
  { id: "us-gulf", name: "US Gulf / Houston LNG", region: "Americas", bbox: "20,-96,30,-86", cap: 85 },
  { id: "carib-panama", name: "Caribbean / Panama Canal", region: "Americas", bbox: "8,-82,18,-72", cap: 80 },
  { id: "us-west", name: "US West Coast / California", region: "Americas", bbox: "30,-126,40,-116", cap: 75 },
  { id: "bc-alaska", name: "North Pacific / BC / Seattle", region: "Americas", bbox: "45,-132,55,-122", cap: 70 },
  { id: "bering-strait", name: "Bering Strait / Aleutian Gate", region: "Americas / Arctic", bbox: "58,-175,67,-163", cap: 35 },
  { id: "brazil-atl", name: "Brazil / South Atlantic", region: "Americas", bbox: "-28,-48,-18,-38", cap: 85 },
  { id: "argentina-atl", name: "Rio de la Plata / Argentina", region: "Americas", bbox: "-40,-62,-30,-52", cap: 60 },
  { id: "chile-pac", name: "Chile / Southeast Pacific", region: "Americas", bbox: "-36,-78,-26,-68", cap: 35 },
  { id: "cape-africa", name: "Cape of Good Hope / South Africa", region: "Africa / Cape", bbox: "-37,15,-27,25", cap: 75 },
  { id: "aus-east", name: "Tasman Sea / East Australia", region: "Oceania", bbox: "-38,148,-28,158", cap: 60 },
  { id: "aus-pilbara", name: "Pilbara / Northwest Australia", region: "Oceania", bbox: "-25,112,-15,122", cap: 55 },
  { id: "new-zealand", name: "New Zealand / South Pacific", region: "Oceania", bbox: "-44,168,-34,178", cap: 45 },
];

const AIS_LNG_NAME_RE = /\b(lng|lpg|gas|methane|golar|q-max|q-flex|ammonia|cng|energy\s+spirit|flex\s+|bw\s+\w*gas|clean\s+energy|yamal|christophe|boris\s+vilkitsky)\b/i;
const AIS_CONTAINER_NAME_RE = /\b(maersk|msc\b|cma\s|cosco|ever\s|oocl|hapag|one\s|zim\b|yang\s+ming|hmm\b|apl\b|wan\s+hai|sitc|orient\s+overseas)\b/i;
const AIS_NAV_STATUS_MAP = Object.freeze({
  0: "Under way (engine)",
  1: "At anchor",
  2: "Not under command",
  3: "Restricted maneuverability",
  4: "Constrained by draught",
  5: "Moored",
  6: "Aground",
  8: "Under way (sailing)",
  15: "Not defined",
});

export function classifyAisVessel(shipType, name = "") {
  const t = Number(shipType) || 0;
  if (t >= 80 && t <= 89) {
    if (AIS_LNG_NAME_RE.test(name)) return "lng";
    return "tanker";
  }
  if (t >= 70 && t <= 79) {
    if (AIS_CONTAINER_NAME_RE.test(name)) return "container";
    return "cargo";
  }
  return null;
}

function mapCisaVendor(vendor = "", product = "") {
  const hay = `${vendor} ${product}`;
  for (const entry of CISA_VENDOR_MAP) {
    if (entry.re.test(hay)) return entry;
  }
  return { symbol: null, lat: 38.9, lon: -77.04, city: "US CISA Advisory" };
}

function nearestStrategicNode(lat, lon, maxKm = 950) {
  let best = null;
  let bestKm = maxKm;
  for (const node of GLOBE_NODES) {
    const d = haversineKm({ lat, lon }, { lat: node.lat, lon: node.lon });
    if (d < bestKm) {
      bestKm = d;
      best = { id: node.id, name: node.name, km: Math.round(d), sectors: node.sectors };
    }
  }
  return best;
}

function parseRssItems(xml, sourceLabel, priority = 1) {
  const items = [];
  const raw = String(xml || "");
  const isAtom = !/<item\b/i.test(raw) && /<entry\b/i.test(raw);
  const blockRe = isAtom
    ? /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi
    : /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  const matches = raw.matchAll(blockRe);
  for (const m of matches) {
    const block = m[1];
    const title = cleanText(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1], 190);
    const rawLink = isAtom
      ? block.match(/<link[^>]*\bhref=["']([^"']+)["']/i)?.[1]
      : block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ||
        block.match(/<link[^>]*\bhref=["']([^"']+)["']/i)?.[1];
    const link = safeLink(cleanText(rawLink, 450));
    const desc = cleanText(
      block.match(/<(?:description|summary|content)[^>]*>([\s\S]*?)<\/(?:description|summary|content)>/i)?.[1],
      240,
    );
    const pubRaw = cleanText(
      block.match(/<(?:pubDate|dc:date|published|updated)[^>]*>([\s\S]*?)<\/(?:pubDate|dc:date|published|updated)>/i)?.[1],
      80,
    );
    const publishedAt = Date.parse(pubRaw);
    if (!title) continue;
    items.push({
      title,
      url: link,
      summary: desc,
      publisher: sourceLabel,
      priority,
      publishedAt: Number.isFinite(publishedAt) ? publishedAt : null,
    });
    if (items.length >= 28) break;
  }
  return items;
}

function titleFingerprint(title = "") {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 6)
    .sort()
    .join(":");
}

// Per-feed Stale-While-Revalidate Slot with SQLite warm-boot hydration,
// single-flight coalescing, and exponential backoff circuit breaker
function createFeedSlot({ name, ttlMs, fallback, load, initial = null, onSave = null }) {
  let value = initial?.data || fallback;
  let updatedAt = initial?.fetchedAt || 0;
  let inFlight = null;
  let failures = 0;
  let nextAllowedAt = 0;

  async function refresh({ force = false } = {}) {
    if (inFlight) return inFlight;
    if (!force && failures >= 2 && Date.now() < nextAllowedAt) {
      return value;
    }
    inFlight = Promise.resolve()
      .then(load)
      .then((next) => {
        // Never overwrite a good live dataset with an empty transient failure
        if (next?.status !== "live" && value?.status === "live") {
          failures++;
          const backoffMs = Math.min(15 * 60_000, 15_000 * Math.pow(2, failures - 1));
          nextAllowedAt = Date.now() + backoffMs;
          return value;
        }
        value = next;
        updatedAt = Date.now();
        failures = 0;
        nextAllowedAt = 0;
        if (onSave && next?.status === "live") {
          onSave(name, next, next.status, updatedAt);
        }
        return value;
      })
      .catch(() => {
        failures++;
        const backoffMs = Math.min(15 * 60_000, 15_000 * Math.pow(2, failures - 1));
        nextAllowedAt = Date.now() + backoffMs;
        return value;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  }

  async function read({ allowStale = true, force = false } = {}) {
    const age = Date.now() - updatedAt;
    if (force) return refresh({ force: true });
    if (updatedAt === 0) {
      return refresh();
    }
    if (age > ttlMs) {
      if (allowStale) {
        refresh().catch(() => {});
        return value;
      }
      return refresh();
    }
    return value;
  }

  return {
    read,
    refresh,
    peek: () => value,
    meta: () => ({ updatedAt, failures, hasData: updatedAt > 0 }),
  };
}

const MONTHS_MAP = Object.freeze({
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
});

function isUsDstDate(year, monthIndex, day) {
  // Second Sunday in March to first Sunday in November
  const march1Dow = new Date(Date.UTC(year, 2, 1)).getUTCDay();
  const secondSunMar = 1 + ((7 - march1Dow) % 7) + 7;
  const nov1Dow = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const firstSunNov = 1 + ((7 - nov1Dow) % 7);
  if (monthIndex > 2 && monthIndex < 10) return true;
  if (monthIndex === 2) return day >= secondSunMar;
  if (monthIndex === 10) return day < firstSunNov;
  return false;
}

function isEuDstDate(year, monthIndex, day) {
  // Last Sunday in March to last Sunday in October
  const mar31Dow = new Date(Date.UTC(year, 2, 31)).getUTCDay();
  const lastSunMar = 31 - mar31Dow;
  const oct31Dow = new Date(Date.UTC(year, 9, 31)).getUTCDay();
  const lastSunOct = 31 - oct31Dow;
  if (monthIndex > 2 && monthIndex < 9) return true;
  if (monthIndex === 2) return day >= lastSunMar;
  if (monthIndex === 9) return day < lastSunOct;
  return false;
}

function isoUtc(year, monthIndex, day, hour, minute = 0) {
  if (!Number.isFinite(year) || year < 2025 || year > 2040) return null;
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, monthIndex, day, hour, minute, 0));
  if (dt.getUTCMonth() !== monthIndex) return null;
  return dt.toISOString();
}

function dedupeSortedIso(list) {
  return [...new Set(list.filter(Boolean))].sort();
}

export function parseFomcCalendarHtml(html = "") {
  const out = [];
  const text = String(html || "");
  const yearBlocks = text.split(/(?=(?:20[2-3]\d)\s+FOMC\s+Meetings)/i);
  for (const block of yearBlocks) {
    const ym = block.match(/^(20[2-3]\d)\s+FOMC\s+Meetings/i);
    if (!ym) continue;
    const year = Number(ym[1]);
    const clean = block
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/\s+/g, " ");
    // Matches "January 27-28", "April/May 30-1", "March 17-18*", "December 9-10"
    const re =
      /\b(January|February|March|April|May|June|July|August|September|October|November|December)(?:\/(January|February|March|April|May|June|July|August|September|October|November|December))?\s+(\d{1,2})\s*[-–]\s*(\d{1,2})\*?/gi;
    let m;
    while ((m = re.exec(clean)) !== null) {
      const decisionMonthName = (m[2] || m[1]).toLowerCase();
      const monthIdx = MONTHS_MAP[decisionMonthName];
      const decisionDay = Number(m[4]);
      if (monthIdx === undefined || !Number.isFinite(decisionDay)) continue;
      const hour = isUsDstDate(year, monthIdx, decisionDay) ? 18 : 19;
      const iso = isoUtc(year, monthIdx, decisionDay, hour, 0);
      if (iso) out.push(iso);
    }
  }
  return dedupeSortedIso(out);
}

export function parseBlsScheduleHtml(html = "") {
  const out = [];
  const clean = String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ");
  // Matches e.g. "Jan. 14, 2027" or "January 14, 2027" near "8:30 AM"
  const re =
    /\b(Jan(?:uary|\.)?|Feb(?:ruary|\.)?|Mar(?:ch|\.)?|Apr(?:il|\.)?|May|Jun(?:e|\.)?|Jul(?:y|\.)?|Aug(?:ust|\.)?|Sep(?:t(?:ember)?|\.)?|Oct(?:ober|\.)?|Nov(?:ember|\.)?|Dec(?:ember|\.)?)\s+(\d{1,2}),\s*(20[2-3]\d)\b/gi;
  let m;
  while ((m = re.exec(clean)) !== null) {
    const key = m[1].replace(/\.$/, "").toLowerCase();
    const monthIdx = MONTHS_MAP[key];
    const day = Number(m[2]);
    const year = Number(m[3]);
    if (monthIdx === undefined) continue;
    const hour = isUsDstDate(year, monthIdx, day) ? 12 : 13;
    const iso = isoUtc(year, monthIdx, day, hour, 30);
    if (iso) out.push(iso);
  }
  return dedupeSortedIso(out);
}

export function parseEcbCalendarHtml(html = "") {
  const out = [];
  const clean = String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ");
  // ECB lists monetary policy meeting dates as DD Month YYYY or DD/MM/YYYY near "Monetary policy meeting"
  const segments = clean.split(/(?=\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20[2-3]\d\b)/i);
  for (const seg of segments) {
    if (!/monetary policy meeting/i.test(seg)) continue;
    const dm = seg.match(
      /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20[2-3]\d)\b/i,
    );
    if (!dm) continue;
    const day = Number(dm[1]);
    const monthIdx = MONTHS_MAP[dm[2].toLowerCase()];
    const year = Number(dm[3]);
    const hour = isEuDstDate(year, monthIdx, day) ? 12 : 13;
    const iso = isoUtc(year, monthIdx, day, hour, 15);
    if (iso) out.push(iso);
  }
  return dedupeSortedIso(out);
}

export function parseBoeMpcHtml(html = "") {
  const out = [];
  const clean = String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ");
  const re =
    /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20[2-3]\d)\b/gi;
  let m;
  while ((m = re.exec(clean)) !== null) {
    const day = Number(m[1]);
    const monthIdx = MONTHS_MAP[m[2].toLowerCase()];
    const year = Number(m[3]);
    const hour = isEuDstDate(year, monthIdx, day) ? 11 : 12;
    const iso = isoUtc(year, monthIdx, day, hour, 0);
    if (iso) out.push(iso);
  }
  return dedupeSortedIso(out);
}

export function parseBojScheduleHtml(html = "") {
  const out = [];
  const clean = String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ");
  // Matches "January 21 and 22, 2027", "March 17-18, 2027", "April 27 and 28, 2026"
  const re =
    /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}\s*(?:and|[-–]|to)\s*(?:(January|February|March|April|May|June|July|August|September|October|November|December)\s+)?(\d{1,2}),?\s*(20[2-3]\d)\b/gi;
  let m;
  while ((m = re.exec(clean)) !== null) {
    const monthIdx = MONTHS_MAP[(m[2] || m[1]).toLowerCase()];
    const day = Number(m[3]);
    const year = Number(m[4]);
    const iso = isoUtc(year, monthIdx, day, 3, 0);
    if (iso) out.push(iso);
  }
  return dedupeSortedIso(out);
}

export function createIntelFeeds({
  fetcher = fetch,
  enabled = true,
  eventStore = null,
  conflictVerifierFn = null,
} = {}) {
  const conflictVerifier = createConflictVerifier({
    verifierFn: conflictVerifierFn,
    fetcher,
  });
  let bgTimer = null;
  let lastRecordedKey = "";
  const cachedSnapshots = enabled && eventStore ? eventStore.loadFeedSnapshots() : {};
  // Discard legacy pre-v3 conflict snapshots in memory without mutating SQLite during startup
  // (keeps production autodeploy canary database-preservation checks 100% clean!)
  const initialConflictsSnap =
    cachedSnapshots.conflicts?.data?.meta?.schemaVersion === CONFLICT_CLASSIFIER_VERSION
      ? cachedSnapshots.conflicts
      : null;
  const saveSnap = (slot, data, status, ts) =>
    eventStore?.saveFeedSnapshot?.(slot, data, status, ts);

  const tickerCache = createRequestCache({ ttl: 300_000, limit: 120 });
  async function readStockHeadlines(symbol) {
    if (!enabled) return [];
    return tickerCache(symbol, async () => {
      const query = new URLSearchParams({ s: symbol, region: "US", lang: "en-US" });
      const xml = await fetchBoundedText(
        "https://feeds.finance.yahoo.com/rss/2.0/headline?" + query,
        256_000,
        2500,
      );
      // Unknown symbols can return HTTP 200 with an empty or generic channel.
      const channel = xml.split(/<item\b/i, 1)[0];
      const description = channel.match(/<description>([^<]*)<\/description>/i)?.[1];
      if (description?.trim() !== `Latest Financial News for ${symbol}`) return [];
      return parseRssItems(xml, "Yahoo Finance");
    });
  }

  async function fetchBoundedText(url, limit = 2_800_000, timeoutMs = 4800) {
    const res = await fetcher(url, {
      headers: { Accept: "*/*", "User-Agent": UA },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      await res.body?.cancel?.();
      throw Error(`Feed ${res.status}`);
    }
    const reader = res.body?.getReader?.();
    if (!reader) return res.text();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) throw Error("Feed payload exceeded limit");
        chunks.push(value);
      }
      return Buffer.concat(chunks).toString("utf8");
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  async function fetchBoundedBuffer(url, limit = 1_600_000, timeoutMs = 6000) {
    const res = await fetcher(url, {
      headers: { Accept: "*/*", "User-Agent": UA },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      await res.body?.cancel?.();
      throw Error(`Feed ${res.status}`);
    }
    const reader = res.body?.getReader?.();
    if (!reader) return Buffer.from(await res.arrayBuffer());
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) throw Error("Feed payload exceeded limit");
        chunks.push(value);
      }
      return Buffer.concat(chunks);
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  async function fetchBoundedJSON(url, limit = 3_200_000, timeoutMs = 5200) {
    return JSON.parse(await fetchBoundedText(url, limit, timeoutMs));
  }

  async function fetchClimateTraceSubsector(subsector, limitBytes, timeoutMs = 8500) {
    const latestCompleted = Math.max(2024, new Date().getUTCFullYear() - 1);
    const candidateYears = [latestCompleted, Math.max(2024, latestCompleted - 1)];
    for (const yr of candidateYears) {
      try {
        const data = await fetchBoundedJSON(
          `https://api.climatetrace.org/v6/assets?subsectors=${encodeURIComponent(subsector)}&limit=1000&year=${yr}`,
          limitBytes,
          timeoutMs,
        );
        if (Array.isArray(data?.assets) && data.assets.length > 0) {
          return { assets: data.assets, year: yr };
        }
      } catch {
        // Fall through to previous completed inventory year
      }
    }
    return { assets: [], year: null };
  }

  const usgsSlot = createFeedSlot({
    name: "usgs",
    initial: cachedSnapshots.usgs,
    onSave: saveSnap,
    ttlMs: 8 * 60 * 1000,
    fallback: { status: enabled ? "offline" : "disabled", checkedAt: 0, items: [] },
    async load() {
      const data = await fetchBoundedJSON(
        "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson",
        1_400_000,
        4800,
      );
      const features = Array.isArray(data?.features) ? data.features : [];
      const items = features
        .filter((f) => {
          const c = f?.geometry?.coordinates;
          return (
            Array.isArray(c) &&
            c.length >= 2 &&
            isValidRealCoord(Number(c[1]), Number(c[0])) &&
            Number(f?.properties?.mag) >= 4.7
          );
        })
        .sort((a, b) => (b.properties?.mag || 0) - (a.properties?.mag || 0))
        .slice(0, 18)
        .map((f) => {
          const [lon, lat, depth] = f.geometry.coordinates;
          const p = f.properties || {};
          const mag = Number(p.mag || 0);
          const nearest = nearestStrategicNode(lat, lon, 950);
          return {
            id: `usgs:${f.id}`,
            intType: "GEOINT",
            subType: "MASINT · Seismic",
            name: cleanText(p.place || `M${mag.toFixed(1)} Earthquake`, 90),
            shortName: `M${mag.toFixed(1)} Seismic`,
            headline: `Magnitude ${mag.toFixed(1)} earthquake · ${cleanText(p.place, 90)}`,
            summary: `Depth ${Number.isFinite(depth) ? `${Math.round(depth)} km` : "—"} · ${p.tsunami ? "Tsunami advisory issued" : "No tsunami alert"}${nearest ? ` · ${nearest.km} km from ${nearest.name}` : ""}`,
            lat: Number(lat),
            lon: Number(lon),
            severity: mag >= 6.0 ? "critical" : mag >= 5.3 ? "elevated" : "normal",
            magnitude: Number(mag.toFixed(1)),
            depthKm: Number.isFinite(depth) ? Math.round(depth) : null,
            tsunami: !!p.tsunami,
            nearestNode: nearest,
            publishedAt: Number.isFinite(p.time) ? p.time : null,
            url: safeLink(p.url),
            provenance: "USGS Seismic Network",
          };
        });
      return { status: "live", checkedAt: Date.now(), items };
    },
  });

  const nasaSlot = createFeedSlot({
    name: "nasa",
    initial: cachedSnapshots.nasa,
    onSave: saveSnap,
    ttlMs: 12 * 60 * 1000,
    fallback: { status: enabled ? "offline" : "disabled", checkedAt: 0, items: [] },
    async load() {
      const data = await fetchBoundedJSON(
        "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=28",
        900_000,
        5200,
      );
      const events = Array.isArray(data?.events) ? data.events : [];
      const items = [];
      for (const ev of events) {
        const geom = Array.isArray(ev?.geometry) ? ev.geometry.at(-1) : null;
        if (!geom || !Array.isArray(geom.coordinates)) continue;
        const coords =
          geom.type === "Point"
            ? geom.coordinates
            : Array.isArray(geom.coordinates[0]?.[0])
              ? geom.coordinates[0][0]
              : null;
        if (!coords || coords.length < 2) continue;
        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!isValidRealCoord(lat, lon)) continue;
        const cat = cleanText(ev.categories?.[0]?.title || "Earth Event", 40);
        const srcUrl = safeLink(ev.sources?.[0]?.url || ev.link);
        const nearest = nearestStrategicNode(lat, lon, 1100);
        items.push({
          id: `nasa:${ev.id}`,
          intType: "GEOINT",
          subType: `NASA · ${cat}`,
          name: cleanText(ev.title, 95),
          shortName: cat,
          headline: cleanText(ev.title, 140),
          summary: `Active NASA Earth Observatory ${cat.toLowerCase()} anomaly${nearest ? ` · ${nearest.km} km from ${nearest.name}` : ""}.`,
          category: cat,
          lat,
          lon,
          severity: /storm|volcano|flood|cyclone/i.test(cat) ? "elevated" : "normal",
          nearestNode: nearest,
          publishedAt: Date.parse(geom.date) || null,
          url: srcUrl,
          provenance: "NASA EONET v3",
        });
        if (items.length >= 16) break;
      }
      return { status: "live", checkedAt: Date.now(), items };
    },
  });

  const cisaSlot = createFeedSlot({
    name: "cisa",
    initial: cachedSnapshots.cisa,
    onSave: saveSnap,
    ttlMs: 20 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      catalogCount: 0,
      items: [],
    },
    async load() {
      const data = await fetchBoundedJSON(
        "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
        3_600_000,
        5800,
      );
      const vulns = Array.isArray(data?.vulnerabilities)
        ? data.vulnerabilities
        : [];
      const sorted = [...vulns]
        .sort((a, b) => String(b.dateAdded || "").localeCompare(String(a.dateAdded || "")))
        .slice(0, 20);

      const items = sorted.map((v) => {
        const mapped = mapCisaVendor(v.vendorProject, v.product);
        const ransomware = /known/i.test(String(v.knownRansomwareCampaignUse || ""));
        return {
          id: `cisa:${v.cveID}`,
          intType: "CYBINT",
          subType: ransomware ? "CISA KEV · Ransomware" : "CISA KEV · Zero-Day",
          cveId: cleanText(v.cveID, 32),
          vendor: cleanText(v.vendorProject, 60),
          product: cleanText(v.product, 70),
          symbol: mapped.symbol,
          name: `${cleanText(v.vendorProject, 32)} · ${cleanText(v.cveID, 24)}`,
          shortName: cleanText(v.cveID, 20),
          headline: cleanText(v.vulnerabilityName || v.shortDescription, 150),
          summary: cleanText(v.shortDescription, 220),
          lat: mapped.lat,
          lon: mapped.lon,
          place: mapped.city,
          severity: ransomware ? "critical" : "elevated",
          ransomware,
          dateAdded: v.dateAdded || null,
          dueDate: v.dueDate || null,
          publishedAt: Date.parse(v.dateAdded) || null,
          url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(v.cveID)}`,
          provenance: "US CISA KEV",
        };
      });
      return {
        status: "live",
        checkedAt: Date.now(),
        catalogCount: vulns.length,
        items,
      };
    },
  });

  const osintSlot = createFeedSlot({
    name: "osint",
    initial: cachedSnapshots.osint,
    onSave: saveSnap,
    ttlMs: 5 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      wireCount: 0,
      headlinesByNode: {},
      wireSourcesByNode: {},
      events: [],
      socmint: [],
      latest: [],
    },
    async load() {
      const settledWires = await Promise.allSettled([
        ...OSINT_RSS_WIRES.map((w) =>
          fetchBoundedText(w.url, 480_000, 4200).then((xml) => ({
            wire: w,
            items: parseRssItems(xml, w.label, w.priority),
          })),
        ),
        fetchBoundedJSON(
          "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=18",
          420_000,
          4200,
        ).then((json) => ({ hn: json })),
      ]);

      const rawNews = [];
      let liveWireCount = 0;
      let hnPayload = null;

      for (const r of settledWires) {
        if (r.status !== "fulfilled") continue;
        if (r.value.hn) {
          hnPayload = r.value.hn;
        } else if (r.value.items?.length) {
          liveWireCount++;
          rawNews.push(...r.value.items);
        }
      }

      // Sort newest first, tie-breaking by financial/geopolitical wire priority
      rawNews.sort(
        (a, b) =>
          (b.publishedAt || 0) - (a.publishedAt || 0) ||
          (b.priority || 1) - (a.priority || 1),
      );

      const seenFingerprints = new Set();
      const headlinesByNode = {};
      const wireSetByNode = {};
      const geoDispatches = [];
      const latest = [];

      for (const item of rawNews) {
        if (!MARKET_GEO_SIGNAL_RE.test(`${item.title} ${item.summary}`)) continue;
        const fp = titleFingerprint(item.title);
        if (!fp || seenFingerprints.has(fp)) continue;
        seenFingerprints.add(fp);

        // Geocode title first for sharp precision; fall back to summary only if title has no geo match
        const geo =
          geocodeHeadlineText(item.title) || geocodeHeadlineText(item.summary);
        const enriched = {
          ...item,
          intType: "OSINT",
          nodeId: geo?.nodeId || null,
          place: geo?.place || null,
          lat: geo?.lat ?? null,
          lon: geo?.lon ?? null,
        };
        latest.push(enriched);

        if (geo?.nodeId) {
          headlinesByNode[geo.nodeId] ||= [];
          wireSetByNode[geo.nodeId] ||= new Set();
          wireSetByNode[geo.nodeId].add(item.publisher);
          if (headlinesByNode[geo.nodeId].length < 10) {
            headlinesByNode[geo.nodeId].push(enriched);
          }
          if (geoDispatches.length < 24 && isValidRealCoord(geo.lat, geo.lon)) {
            geoDispatches.push({
              id: `osint:${fp.slice(0, 28)}:${geo.nodeId}`,
              intType: "OSINT",
              subType: `${item.publisher} · Live Wire`,
              name: item.title,
              shortName: geo.place.split("·")[0].trim(),
              headline: item.title,
              summary: item.summary || item.title,
              nodeId: geo.nodeId,
              lat: Number(geo.lat.toFixed(5)),
              lon: Number(geo.lon.toFixed(5)),
              severity: CRITICAL_SIGNAL_RE.test(item.title)
                ? "critical"
                : "elevated",
              publishedAt: item.publishedAt,
              url: item.url,
              provenance: item.publisher,
            });
          }
        }
      }

      const wireSourcesByNode = {};
      for (const [nodeId, set] of Object.entries(wireSetByNode)) {
        wireSourcesByNode[nodeId] = [...set];
      }

      const socmint = [];
      if (Array.isArray(hnPayload?.hits)) {
        for (const hit of hnPayload.hits) {
          const title = cleanText(hit.title, 180);
          if (!title) continue;
          const geo = geocodeHeadlineText(title);
          if (
            !geo &&
            !/\b(ai|chip|gpu|cloud|cyber|security|eu|sec|fed|apple|nvidia|microsoft|google|meta|amazon|openai|tesla|china|taiwan|europe|tariff|energy|nuclear|semiconductor)\b/i.test(
              title,
            )
          ) {
            continue;
          }
          const lat = geo?.lat ?? 37.39;
          const lon = geo?.lon ?? -122.08;
          const nodeId = geo?.nodeId || "silicon-valley";
          const entry = {
            id: `socmint:hn:${hit.objectID}`,
            intType: "SOCMINT",
            subType: `TECHINT · ${hit.points || 0} pts · ${hit.num_comments || 0} comments`,
            name: title,
            shortName: "Tech Pulse",
            headline: title,
            summary: `${hit.points || 0} upvotes · ${hit.num_comments || 0} discussion comments on Hacker News`,
            nodeId,
            lat,
            lon,
            points: hit.points || 0,
            comments: hit.num_comments || 0,
            severity: (hit.points || 0) >= 250 ? "elevated" : "normal",
            publishedAt: Date.parse(hit.created_at) || null,
            url:
              safeLink(hit.url) ||
              `https://news.ycombinator.com/item?id=${encodeURIComponent(hit.objectID)}`,
            provenance: "Hacker News · SOCMINT",
          };
          socmint.push(entry);
          headlinesByNode[nodeId] ||= [];
          if (headlinesByNode[nodeId].length < 10) {
            headlinesByNode[nodeId].push({
              title: entry.headline,
              url: entry.url,
              publisher: "HN Tech Pulse",
              publishedAt: entry.publishedAt,
              intType: "SOCMINT",
            });
          }
          if (socmint.length >= 8) break;
        }
      }

      return {
        status: latest.length > 0 || socmint.length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        wireCount: liveWireCount,
        headlinesByNode,
        wireSourcesByNode,
        events: geoDispatches,
        socmint,
        latest: latest.slice(0, 32),
      };
    },
  });

  const centralBankSlot = createFeedSlot({
    name: "centralBanks",
    initial: cachedSnapshots.centralBanks,
    onSave: saveSnap,
    ttlMs: 15 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      items: [],
      byNode: {},
    },
    async load() {
      const settled = await Promise.allSettled(
        CENTRAL_BANK_FEEDS.map((cb) =>
          fetchBoundedText(cb.url, 320_000, 4200).then((xml) => ({
            cb,
            items: parseRssItems(xml, cb.label, 3).slice(0, 4),
          })),
        ),
      );
      const items = [];
      const byNode = {};
      for (const r of settled) {
        if (r.status !== "fulfilled") continue;
        const { cb, items: parsed } = r.value;
        if (cb.nodeId) byNode[cb.nodeId] ||= [];
        for (const [idx, it] of parsed.entries()) {
          const entry = {
            id: `cb:${cb.id}:${idx}`,
            intType: "FININT",
            subType: `${cb.label} · Primary Release`,
            name: it.title,
            shortName: cb.id.replace(/-stat$/, "").toUpperCase(),
            headline: it.title,
            summary: it.summary || it.title,
            nodeId: cb.nodeId,
            lat: cb.lat,
            lon: cb.lon,
            severity: /\b(rate|fomc|monetary policy|inflation|interest|decision|statement|emergency|liquidity)\b/i.test(
              it.title,
            )
              ? "elevated"
              : "normal",
            publishedAt: it.publishedAt,
            url: it.url,
            provenance: cb.label,
          };
          items.push(entry);
          if (cb.nodeId) {
            byNode[cb.nodeId].push({
              title: it.title,
              url: it.url,
              publisher: cb.label,
              publishedAt: it.publishedAt,
              intType: "FININT",
            });
          }
        }
      }
      return {
        status: items.length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        bankCount: new Set(items.map((i) => i.provenance)).size,
        items: items.sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0)).slice(0, 18),
        byNode,
      };
    },
  });

  const spaceWeatherSlot = createFeedSlot({
    name: "spaceWeather",
    initial: cachedSnapshots.spaceWeather,
    onSave: saveSnap,
    ttlMs: 15 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      kp: null,
      scale: "G0",
      series: [],
      alerts: [],
    },
    async load() {
      const [kpRes, alertsRes] = await Promise.allSettled([
        fetchBoundedJSON(
          "https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json",
          200_000,
          4500,
        ),
        fetchBoundedJSON(
          "https://services.swpc.noaa.gov/products/alerts.json",
          250_000,
          4500,
        ),
      ]);

      let kp = null;
      let series = [];
      if (kpRes.status === "fulfilled" && Array.isArray(kpRes.value)) {
        const rows = kpRes.value.filter(
          (r) => r && (Number.isFinite(Number(r.Kp)) || Array.isArray(r)),
        );
        const vals = rows
          .map((r) => (Array.isArray(r) ? Number(r[1]) : Number(r.Kp)))
          .filter((n) => Number.isFinite(n));
        if (vals.length) {
          kp = Number(vals.at(-1).toFixed(2));
          series = vals.slice(-24);
        }
      }
      const scale =
        kp === null
          ? "G0"
          : kp >= 9
            ? "G5"
            : kp >= 8
              ? "G4"
              : kp >= 7
                ? "G3"
                : kp >= 6
                  ? "G2"
                  : kp >= 5
                    ? "G1"
                    : "G0";

      const alerts = [];
      if (alertsRes.status === "fulfilled" && Array.isArray(alertsRes.value)) {
        for (const a of alertsRes.value.slice(0, 4)) {
          const msg = cleanText(a.message, 200);
          const firstLine = msg.split(/Issue Time|Space Weather/i)[0].trim() || msg.slice(0, 90);
          alerts.push({
            id: `noaa:${a.product_id}:${a.issue_datetime}`,
            code: cleanText(a.product_id, 16),
            headline: cleanText(firstLine, 120),
            issuedAt: Date.parse(a.issue_datetime) || null,
          });
        }
      }

      return {
        status: kp !== null ? "live" : "offline",
        checkedAt: Date.now(),
        kp,
        scale,
        series,
        alerts,
      };
    },
  });

  // ── Tier-1 Official Policy, Export Controls & EU Regulatory Slot ──────────
  const policySlot = createFeedSlot({
    name: "policy",
    initial: cachedSnapshots.policy,
    onSave: saveSnap,
    ttlMs: 15 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      items: [],
      byNode: {},
    },
    async load() {
      const [frRes, euRes] = await Promise.allSettled([
        fetchBoundedJSON(
          "https://www.federalregister.gov/api/v1/documents.json?per_page=10&order=newest&conditions[term]=sanctions+OR+tariff+OR+export+OR+semiconductor",
          600_000,
          5500,
        ),
        fetchBoundedText(
          "https://ec.europa.eu/commission/presscorner/api/rss?language=en",
          600_000,
          5000,
        ),
      ]);
      const items = [];
      const byNode = {};

      if (frRes.status === "fulfilled" && Array.isArray(frRes.value?.results)) {
        for (const doc of frRes.value.results.slice(0, 8)) {
          const title = cleanText(doc.title, 180);
          if (!title) continue;
          const agency = cleanText(
            doc.agencies?.[0]?.short_name || doc.agencies?.[0]?.name || "US Federal Register",
            48,
          );
          const geo = geocodeHeadlineText(title);
          const nodeId = geo?.nodeId || "us-tariff-corridor";
          const lat = geo?.lat ?? 38.89;
          const lon = geo?.lon ?? -77.04;
          const publishedAt = Date.parse(doc.publication_date) || Date.now();
          const url = safeLink(doc.html_url);
          const entry = {
            id: `fedreg:${doc.document_number || title.slice(0, 24)}`,
            type: "policy",
            intType: "FININT",
            subType: `US Federal Register · ${agency}`,
            name: title,
            shortName: agency.slice(0, 14),
            headline: title,
            summary: cleanText(doc.abstract || title, 220),
            nodeId,
            lat,
            lon,
            severity: /\b(sanction|tariff|section 301|export control|entity list|prohibition|semiconductor)\b/i.test(
              title,
            )
              ? "elevated"
              : "normal",
            publishedAt,
            url,
            provenance: "US Federal Register",
          };
          items.push(entry);
          byNode[nodeId] ||= [];
          byNode[nodeId].push({
            title,
            url,
            publisher: `US Federal Register · ${agency}`,
            publishedAt,
            intType: "FININT",
          });
        }
      }

      if (euRes.status === "fulfilled") {
        const parsed = parseRssItems(euRes.value, "European Commission", 2).filter((it) =>
          /\b(trade|tariff|sanction|antitrust|digital|ai\b|energy|gas|competition|defense|chip|bank|market|china|us\b|ukraine|russia|carbon|cbam|state aid)\b/i.test(
            `${it.title} ${it.summary}`,
          ),
        );
        for (const [idx, it] of parsed.slice(0, 6).entries()) {
          const geo = geocodeHeadlineText(it.title);
          const nodeId = geo?.nodeId || "eu-sanctions-brussels";
          const lat = geo?.lat ?? 50.85;
          const lon = geo?.lon ?? 4.35;
          const entry = {
            id: `eupress:${idx}:${titleFingerprint(it.title).slice(0, 32)}`,
            type: "policy",
            intType: "OSINT",
            subType: "European Commission · Official",
            name: it.title,
            shortName: "EU Policy",
            headline: it.title,
            summary: it.summary || it.title,
            nodeId,
            lat,
            lon,
            severity: /\b(sanction|fine|antitrust|tariff|investigation|emergency)\b/i.test(
              it.title,
            )
              ? "elevated"
              : "normal",
            publishedAt: it.publishedAt,
            url: it.url,
            provenance: "European Commission",
          };
          items.push(entry);
          byNode[nodeId] ||= [];
          byNode[nodeId].push({
            title: it.title,
            url: it.url,
            publisher: "European Commission",
            publishedAt: it.publishedAt,
            intType: "OSINT",
          });
        }
      }

      return {
        status: items.length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        items: items.sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0)).slice(0, 14),
        byNode,
      };
    },
  });

  // ── Tier-1 Maritime (gCaptain) & Energy (US EIA Today in Energy) Slot ─────
  const maritimeEnergySlot = createFeedSlot({
    name: "maritimeEnergy",
    initial: cachedSnapshots.maritimeEnergy,
    onSave: saveSnap,
    ttlMs: 10 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      items: [],
      byNode: {},
    },
    async load() {
      const [gcRes, eiaRes, splashRes, oilRes, nucRes] = await Promise.allSettled([
        fetchBoundedText("https://gcaptain.com/feed/", 500_000, 4800),
        fetchBoundedText("https://www.eia.gov/rss/todayinenergy.xml", 400_000, 4800),
        fetchBoundedText("https://splash247.com/feed/", 400_000, 4800),
        fetchBoundedText("https://oilprice.com/rss/main", 400_000, 4800),
        fetchBoundedText("https://world-nuclear-news.org/rss", 400_000, 4800),
      ]);
      const items = [];
      const byNode = {};

      if (gcRes.status === "fulfilled") {
        const parsed = parseRssItems(gcRes.value, "gCaptain Maritime", 3);
        for (const [idx, it] of parsed.slice(0, 8).entries()) {
          const geo = geocodeHeadlineText(it.title) || geocodeHeadlineText(it.summary);
          const nodeId = geo?.nodeId || "hormuz";
          const lat = geo?.lat ?? 26.56;
          const lon = geo?.lon ?? 56.25;
          const entry = {
            id: `maritime:${idx}:${titleFingerprint(it.title).slice(0, 28)}`,
            type: "maritime",
            intType: "GEOINT",
            subType: "gCaptain · Maritime Wire",
            name: it.title,
            shortName: "Maritime",
            headline: it.title,
            summary: it.summary || it.title,
            nodeId,
            lat,
            lon,
            severity: /\b(attack|strike|seiz|blockade|ground|collision|fire|sank|sanction|halt|shut|houthi|red sea|hormuz)\b/i.test(
              it.title,
            )
              ? "critical"
              : "elevated",
            publishedAt: it.publishedAt,
            url: it.url,
            provenance: "gCaptain Maritime",
          };
          items.push(entry);
          byNode[nodeId] ||= [];
          byNode[nodeId].push({
            title: it.title,
            url: it.url,
            publisher: "gCaptain Maritime",
            publishedAt: it.publishedAt,
            intType: "GEOINT",
          });
        }
      }

      if (splashRes.status === "fulfilled") {
        const parsed = parseRssItems(splashRes.value, "Splash247 Maritime", 3);
        for (const [idx, it] of parsed.slice(0, 6).entries()) {
          const geo = geocodeHeadlineText(it.title) || geocodeHeadlineText(it.summary);
          const nodeId = geo?.nodeId || "malacca";
          const entry = {
            id: `splash:${idx}:${titleFingerprint(it.title).slice(0, 26)}`,
            type: "maritime",
            intType: "GEOINT",
            subType: "Splash247 · Global Shipping",
            name: it.title,
            shortName: "Shipping",
            headline: it.title,
            summary: it.summary || it.title,
            nodeId,
            lat: geo?.lat ?? 2.5,
            lon: geo?.lon ?? 101.2,
            severity: /\b(sanction|shadow fleet|seiz|tanker|blockade|tariff|attack|crisis)\b/i.test(
              it.title,
            )
              ? "elevated"
              : "normal",
            publishedAt: it.publishedAt,
            url: it.url,
            provenance: "Splash247",
          };
          items.push(entry);
          byNode[nodeId] ||= [];
          byNode[nodeId].push({
            title: it.title,
            url: it.url,
            publisher: "Splash247",
            publishedAt: it.publishedAt,
            intType: "GEOINT",
          });
        }
      }

      if (oilRes.status === "fulfilled") {
        const parsed = parseRssItems(oilRes.value, "OilPrice Energy", 2);
        for (const [idx, it] of parsed.slice(0, 6).entries()) {
          const geo = geocodeHeadlineText(it.title) || geocodeHeadlineText(it.summary);
          const nodeId = geo?.nodeId || "hormuz";
          const entry = {
            id: `oilprice:${idx}:${titleFingerprint(it.title).slice(0, 26)}`,
            type: "energy",
            intType: "FININT",
            subType: "OilPrice · Energy Wire",
            name: it.title,
            shortName: "Energy",
            headline: it.title,
            summary: it.summary || it.title,
            nodeId,
            lat: geo?.lat ?? 26.56,
            lon: geo?.lon ?? 56.25,
            severity: /\b(sanction|opec|russia|china|lng|pipeline|shortage|surge|crash)\b/i.test(
              it.title,
            )
              ? "elevated"
              : "normal",
            publishedAt: it.publishedAt,
            url: it.url,
            provenance: "OilPrice",
          };
          items.push(entry);
          byNode[nodeId] ||= [];
          byNode[nodeId].push({
            title: it.title,
            url: it.url,
            publisher: "OilPrice",
            publishedAt: it.publishedAt,
            intType: "FININT",
          });
        }
      }

      if (nucRes.status === "fulfilled") {
        const parsed = parseRssItems(nucRes.value, "World Nuclear News", 2);
        for (const it of parsed.slice(0, 6)) {
          const geo = geocodeHeadlineText(it.title) || geocodeHeadlineText(it.summary);
          const nodeId = geo?.nodeId || "eu-sanctions-brussels";
          const entry = {
            id: `wnn:${titleFingerprint(it.title).slice(0, 28)}`,
            type: "energy",
            intType: "FININT",
            subType: "World Nuclear News",
            name: it.title,
            shortName: "Nuclear",
            headline: it.title,
            summary: it.summary || it.title,
            nodeId,
            lat: geo?.lat ?? 48.8,
            lon: geo?.lon ?? 2.35,
            severity: /\b(china|russia|rosatom|uranium|enrichment|smr|ai|reactor)\b/i.test(
              it.title,
            )
              ? "elevated"
              : "normal",
            publishedAt: it.publishedAt,
            url: it.url,
            provenance: "World Nuclear News",
          };
          items.push(entry);
          byNode[nodeId] ||= [];
          byNode[nodeId].push({
            title: it.title,
            url: it.url,
            publisher: "World Nuclear News",
            publishedAt: it.publishedAt,
            intType: "FININT",
          });
        }
      }

      if (eiaRes.status === "fulfilled") {
        const parsed = parseRssItems(eiaRes.value, "US EIA Energy", 2);
        for (const [idx, it] of parsed.slice(0, 6).entries()) {
          const geo = geocodeHeadlineText(it.title);
          const nodeId = geo?.nodeId || "houston-lng";
          const lat = geo?.lat ?? 29.76;
          const lon = geo?.lon ?? -95.37;
          const entry = {
            id: `eia:${idx}:${titleFingerprint(it.title).slice(0, 28)}`,
            type: "energy",
            intType: "FININT",
            subType: "US EIA · Today in Energy",
            name: it.title,
            shortName: "US EIA",
            headline: it.title,
            summary: it.summary || it.title,
            nodeId,
            lat,
            lon,
            severity: /\b(record|surge|drop|shortage|export|lng|crude|nuclear|grid)\b/i.test(
              it.title,
            )
              ? "elevated"
              : "normal",
            publishedAt: it.publishedAt,
            url: it.url,
            provenance: "US EIA",
          };
          items.push(entry);
          byNode[nodeId] ||= [];
          byNode[nodeId].push({
            title: it.title,
            url: it.url,
            publisher: "US EIA",
            publishedAt: it.publishedAt,
            intType: "FININT",
          });
        }
      }

      return {
        status: items.length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        items: items.sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0)).slice(0, 14),
        byNode,
      };
    },
  });

  // ── Tier-1 Active Hazards: NOAA NHC Tropical Cyclones + Smithsonian Volcanoes ──
  const hazardsSlot = createFeedSlot({
    name: "hazards",
    initial: cachedSnapshots.hazards,
    onSave: saveSnap,
    ttlMs: 15 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      storms: [],
      volcanoes: [],
    },
    async load() {
      const [nhcRes, volcRes] = await Promise.allSettled([
        fetchBoundedJSON("https://www.nhc.noaa.gov/CurrentStorms.json", 300_000, 4800),
        fetchBoundedText("https://volcano.si.edu/news/WeeklyVolcanoRSS.xml", 400_000, 4800),
      ]);

      const storms = [];
      if (nhcRes.status === "fulfilled" && Array.isArray(nhcRes.value?.activeStorms)) {
        for (const s of nhcRes.value.activeStorms.slice(0, 8)) {
          const lat = Number(s.latitudeNumeric);
          const lon = Number(s.longitudeNumeric);
          if (!isValidRealCoord(lat, lon)) continue;
          const windKt = Number(s.intensity) || null;
          const heading = Number(s.movementDir) || 295;
          const speedKt = Number(s.movementSpeed) || 10;
          const rad = ((90 - heading) * Math.PI) / 180;
          const track = [[lat, lon]];
          for (let step = 1; step <= 4; step++) {
            const degDist = (speedKt * 18 * step) / 60;
            const nLat = Math.max(-60, Math.min(60, lat + Math.sin(rad) * degDist * 0.65));
            const nLon = ((lon + Math.cos(rad) * degDist * 0.75 + 540) % 360) - 180;
            track.push([Number(nLat.toFixed(4)), Number(nLon.toFixed(4))]);
          }
          storms.push({
            id: `nhc:${s.id || s.name}`,
            type: "storm",
            intType: "GEOINT",
            subType: `NOAA NHC · ${cleanText(s.classification || "Cyclone", 24)}`,
            name: `${cleanText(s.classification || "Storm", 20)} ${cleanText(s.name, 40)}`,
            shortName: cleanText(s.name, 16),
            headline: `${cleanText(s.name, 40)} · ${windKt ? `${windKt} kt winds` : "Active Cyclone"}${s.pressure ? ` · ${s.pressure} mb` : ""}`,
            summary: `NOAA National Hurricane Center active storm moving at ${speedKt} kt (heading ${heading} deg).`,
            lat,
            lon,
            windKt,
            pressureMb: Number(s.pressure) || null,
            track,
            severity: (windKt || 0) >= 64 ? "critical" : "elevated",
            publishedAt: Date.parse(s.lastUpdate) || Date.now(),
            url: safeLink(s.publicAdvisory?.url || "https://www.nhc.noaa.gov/"),
            provenance: "NOAA NHC",
          });
        }
      }

      const volcanoes = [];
      if (volcRes.status === "fulfilled") {
        const matches = String(volcRes.value || "").matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
        for (const m of matches) {
          const block = m[1];
          const ptRaw = block.match(/<georss:point[^>]*>([\s\S]*?)<\/georss:point>/i)?.[1];
          if (!ptRaw) continue;
          const [latS, lonS] = ptRaw.trim().split(/\s+/);
          const lat = Number(latS);
          const lon = Number(lonS);
          if (!isValidRealCoord(lat, lon)) continue;
          const title = cleanText(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1], 140);
          const link = safeLink(cleanText(block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1], 400));
          const desc = cleanText(block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1], 220);
          const pub = Date.parse(cleanText(block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1], 80));
          const nearest = nearestStrategicNode(lat, lon, 1200);
          const shortTitle = title.split("(")[0].trim().slice(0, 20) || "Volcano";
          volcanoes.push({
            id: `volc:${shortTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
            type: "volcano",
            intType: "GEOINT",
            subType: "Smithsonian / USGS · Eruption",
            name: title,
            shortName: shortTitle,
            headline: title,
            summary: desc || `Active volcanic aviation/supply hazard${nearest ? ` · ${nearest.km} km from ${nearest.name}` : ""}.`,
            lat,
            lon,
            nearestNode: nearest,
            severity: /\b(ash|eruption|explosive|aviation|red|orange)\b/i.test(desc) ? "elevated" : "normal",
            publishedAt: Number.isFinite(pub) ? pub : Date.now(),
            url: link,
            provenance: "Smithsonian / USGS",
          });
          if (volcanoes.length >= 10) break;
        }
      }

      return {
        status: nhcRes.status === "fulfilled" || volcanoes.length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        storms,
        volcanoes,
      };
    },
  });

  // ── Tier-1 CYBINT / TECHINT Infrastructure: CISA ICS-CERT + 8 Cloud/AI Status + IODA BGP ──
  const infraCyberSlot = createFeedSlot({
    name: "infraCyber",
    initial: cachedSnapshots.infraCyber,
    onSave: saveSnap,
    ttlMs: 8 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      cloudIncidents: [],
      iodaOutages: [],
      icsEvents: [],
      providerHealth: {},
    },
    async load() {
      const nowSec = Math.floor(Date.now() / 1000);
      const [cfRes, gcpRes, ghRes, awsRes, azureRes, oaiRes, antRes, vercelRes, icsRes, iodaRes] =
        await Promise.allSettled([
          fetchBoundedJSON("https://www.cloudflarestatus.com/api/v2/incidents.json", 400_000, 4500),
          fetchBoundedJSON("https://status.cloud.google.com/incidents.json", 600_000, 4500),
          fetchBoundedJSON("https://www.githubstatus.com/api/v2/incidents.json", 400_000, 4500),
          fetchBoundedText("https://status.aws.amazon.com/rss/all.rss", 400_000, 4500),
          fetchBoundedText("https://azurestatuscdn.azureedge.net/en-us/status/feed/", 250_000, 4500),
          fetchBoundedJSON("https://status.openai.com/api/v2/incidents.json", 400_000, 4500),
          fetchBoundedJSON("https://status.anthropic.com/api/v2/incidents.json", 400_000, 4500),
          fetchBoundedJSON("https://www.vercel-status.com/api/v2/incidents.json", 400_000, 4500),
          fetchBoundedText("https://www.cisa.gov/cybersecurity-advisories/ics-advisories.xml", 1_400_000, 5200),
          fetchBoundedJSON(
            `https://api.ioda.inetintel.cc.gatech.edu/v2/outages/alerts?entityType=country&from=${nowSec - 72 * 3600}&until=${nowSec}&limit=12`,
            400_000,
            5000,
          ),
        ]);

      const cloudIncidents = [];
      const recentCutoff = Date.now() - 21 * 86_400_000;
      const providerHealth = {
        aws: awsRes.status === "fulfilled" ? "operational" : "unknown",
        gcp: gcpRes.status === "fulfilled" ? "operational" : "unknown",
        azure: azureRes.status === "fulfilled" ? "operational" : "unknown",
        cloudflare: cfRes.status === "fulfilled" ? "operational" : "unknown",
        github: ghRes.status === "fulfilled" ? "operational" : "unknown",
        openai: oaiRes.status === "fulfilled" ? "operational" : "unknown",
        anthropic: antRes.status === "fulfilled" ? "operational" : "unknown",
        vercel: vercelRes.status === "fulfilled" ? "operational" : "unknown",
      };

      const ingestStatuspage = (res, key, provider, symbol, defaultRegionIdx, defaultUrl) => {
        if (res.status !== "fulfilled" || !Array.isArray(res.value?.incidents)) return;
        for (const inc of res.value.incidents.slice(0, 4)) {
          const ts = Date.parse(inc.updated_at || inc.created_at) || Date.now();
          const active = !inc.resolved_at && inc.status !== "resolved";
          if (active) providerHealth[key] = inc.impact === "major" || inc.impact === "critical" ? "incident" : "degraded";
          if (!active && ts < recentCutoff) continue;
          const reg =
            matchCloudRegion(`${inc.name} ${inc.incident_updates?.[0]?.body || ""}`) ||
            CLOUD_AI_REGIONS[defaultRegionIdx] ||
            CLOUD_AI_REGIONS[0];
          const chosenReg =
            key === "openai"
              ? CLOUD_AI_REGIONS.find((r) => r.id === "ai-stargate-abilene") || reg
              : key === "anthropic"
                ? CLOUD_AI_REGIONS.find((r) => r.id === "ai-amazon-rainier") || reg
                : reg;
          cloudIncidents.push({
            id: `cloud:${key}:${inc.id}`,
            type: "cloud-incident",
            intType: "CYBINT",
            provider,
            symbol,
            regionId: chosenReg.id,
            regionCode: chosenReg.code,
            subType: active ? `${provider} · ACTIVE Incident` : `${provider} · Recent Incident`,
            name: `${provider} · ${cleanText(inc.name, 95)}`,
            shortName: `${provider.slice(0, 8)} · ${chosenReg.code}`,
            headline: cleanText(inc.name, 140),
            summary: cleanText(inc.incident_updates?.[0]?.body || inc.name, 220),
            lat: chosenReg.lat,
            lon: chosenReg.lon,
            active,
            severity: active || inc.impact === "major" || inc.impact === "critical" ? "critical" : "elevated",
            publishedAt: ts,
            url: safeLink(inc.shortlink || defaultUrl),
            provenance: `${provider} Status`,
          });
        }
      };

      ingestStatuspage(cfRes, "cloudflare", "Cloudflare", "NET", 0, "https://www.cloudflarestatus.com/");
      ingestStatuspage(ghRes, "github", "GitHub", "MSFT", 0, "https://www.githubstatus.com/");
      ingestStatuspage(oaiRes, "openai", "OpenAI", "MSFT", 1, "https://status.openai.com/");
      ingestStatuspage(antRes, "anthropic", "Anthropic", "AMZN", 3, "https://status.claude.com/");
      ingestStatuspage(vercelRes, "vercel", "Vercel", "AMZN", 0, "https://www.vercel-status.com/");

      if (gcpRes.status === "fulfilled" && Array.isArray(gcpRes.value)) {
        for (const inc of gcpRes.value.slice(0, 6)) {
          const ts = Date.parse(inc.modified || inc.begin) || Date.now();
          const active = !inc.end;
          if (active) providerHealth.gcp = inc.severity === "high" ? "incident" : "degraded";
          if (!active && ts < Date.now() - 60 * 86_400_000) continue;
          const reg = matchCloudRegion(`${inc.external_desc || ""} ${inc.most_recent_update?.text || ""}`);
          cloudIncidents.push({
            id: `cloud:gcp:${inc.id}`,
            type: "cloud-incident",
            intType: "CYBINT",
            provider: "Google Cloud",
            symbol: "GOOGL",
            regionId: reg.id,
            regionCode: reg.code,
            subType: active ? "Google Cloud · ACTIVE Outage" : `GCP · ${reg.code}`,
            name: `GCP · ${cleanText(inc.external_desc || "Cloud Service Event", 95)}`,
            shortName: `GCP · ${reg.code}`,
            headline: cleanText(inc.external_desc || "Google Cloud regional incident", 140),
            summary: cleanText(inc.most_recent_update?.text || inc.external_desc, 220),
            lat: reg.lat,
            lon: reg.lon,
            active,
            severity: active || inc.severity === "high" ? "critical" : "elevated",
            publishedAt: ts,
            url: safeLink(inc.uri ? `https://status.cloud.google.com/${inc.uri}` : "https://status.cloud.google.com/"),
            provenance: "Google Cloud Status",
          });
        }
      }

      if (awsRes.status === "fulfilled") {
        const parsed = parseRssItems(awsRes.value, "AWS Health", 2);
        for (const [idx, it] of parsed.slice(0, 3).entries()) {
          if (it.publishedAt && it.publishedAt < Date.now() - 45 * 86_400_000) continue;
          const active = !/resolved|operating normally/i.test(it.title);
          if (active) providerHealth.aws = "degraded";
          const reg = matchCloudRegion(`${it.title} ${it.summary}`);
          cloudIncidents.push({
            id: `cloud:aws:${idx}:${titleFingerprint(it.title).slice(0, 24)}`,
            type: "cloud-incident",
            intType: "CYBINT",
            provider: "AWS",
            symbol: "AMZN",
            regionId: reg.id,
            regionCode: reg.code,
            subType: `AWS Health · ${reg.code}`,
            name: `AWS · ${cleanText(it.title, 95)}`,
            shortName: `AWS · ${reg.code}`,
            headline: it.title,
            summary: it.summary || it.title,
            lat: reg.lat,
            lon: reg.lon,
            active,
            severity: active ? "elevated" : "normal",
            publishedAt: it.publishedAt || Date.now(),
            url: it.url || "https://health.aws.amazon.com/health/status",
            provenance: "AWS Health",
          });
        }
      }

      if (azureRes.status === "fulfilled") {
        const parsed = parseRssItems(azureRes.value, "Microsoft Azure", 2);
        for (const [idx, it] of parsed.slice(0, 3).entries()) {
          const active = !/resolved|mitigated/i.test(it.title);
          if (active) providerHealth.azure = "degraded";
          const reg = matchCloudRegion(`${it.title} ${it.summary}`);
          cloudIncidents.push({
            id: `cloud:azure:${idx}:${titleFingerprint(it.title).slice(0, 24)}`,
            type: "cloud-incident",
            intType: "CYBINT",
            provider: "Microsoft Azure",
            symbol: "MSFT",
            regionId: reg.id,
            regionCode: reg.code,
            subType: active ? `Azure · ACTIVE (${reg.code})` : `Azure · ${reg.code}`,
            name: `Azure · ${cleanText(it.title, 95)}`,
            shortName: `Azure · ${reg.code}`,
            headline: it.title,
            summary: it.summary || it.title,
            lat: reg.lat,
            lon: reg.lon,
            active,
            severity: active ? "critical" : "elevated",
            publishedAt: it.publishedAt || Date.now(),
            url: it.url || "https://azure.status.microsoft/",
            provenance: "Microsoft Azure Status",
          });
        }
      }

      const icsEvents = [];
      if (icsRes.status === "fulfilled") {
        const parsed = parseRssItems(icsRes.value, "US CISA ICS-CERT", 2);
        for (const [idx, it] of parsed.slice(0, 8).entries()) {
          const mapped = mapCisaVendor(it.title, it.summary);
          icsEvents.push({
            id: `ics:${idx}:${titleFingerprint(it.title).slice(0, 28)}`,
            type: "ics",
            intType: "CYBINT",
            subType: "CISA ICS-CERT · Grid & Industrial",
            name: it.title,
            shortName: `ICS · ${(mapped.symbol || "Grid").slice(0, 8)}`,
            headline: it.title,
            summary: it.summary || "Critical industrial control system vulnerability advisory.",
            symbol: mapped.symbol,
            lat: mapped.lat,
            lon: mapped.lon,
            place: mapped.city,
            severity: /\b(critical|siemens|schneider|rockwell|honeywell|energy|grid|pipeline)\b/i.test(
              it.title,
            )
              ? "elevated"
              : "normal",
            publishedAt: it.publishedAt || Date.now(),
            url: it.url,
            provenance: "US CISA ICS-CERT",
          });
        }
      }

      const iodaOutages = [];
      if (iodaRes.status === "fulfilled" && Array.isArray(iodaRes.value?.data)) {
        const seenCountries = new Set();
        for (const alert of iodaRes.value.data) {
          const code = String(alert?.entity?.code || "").toUpperCase();
          if (!code || seenCountries.has(code)) continue;
          const coords = COUNTRY_COORDS[code];
          if (!coords) continue;
          if (alert.level === "normal" && alert.condition === "normal") continue;
          seenCountries.add(code);
          const ts = Number(alert.time) ? Number(alert.time) * 1000 : Date.now();
          iodaOutages.push({
            id: `ioda:${code}:${alert.time || ts}`,
            type: "ioda-outage",
            intType: "CYBINT",
            subType: `IODA BGP · ${cleanText(alert.datasource || "Connectivity", 24)}`,
            name: `Internet Outage · ${coords.name}`,
            shortName: `BGP · ${code}`,
            headline: `${coords.name} (${code}) connectivity drop detected (${alert.level || "alert"})`,
            summary: `Georgia Tech IODA ${alert.datasource || "BGP"} telemetry dropped from baseline ${alert.historyValue ?? "—"} to ${alert.value ?? "—"}.`,
            countryCode: code,
            lat: coords.lat,
            lon: coords.lon,
            severity: alert.level === "critical" ? "critical" : "elevated",
            publishedAt: ts,
            url: `https://ioda.inetintel.cc.gatech.edu/country/${code}`,
            provenance: "Georgia Tech IODA",
          });
          if (iodaOutages.length >= 6) break;
        }
      }

      const anyLive =
        cloudIncidents.length > 0 ||
        icsEvents.length > 0 ||
        iodaRes.status === "fulfilled" ||
        Object.values(providerHealth).some((s) => s !== "unknown");
      return {
        status: anyLive ? "live" : "offline",
        checkedAt: Date.now(),
        cloudIncidents: cloudIncidents.slice(0, 14),
        icsEvents,
        iodaOutages,
        providerHealth,
      };
    },
  });

  // ── Live TeleGeography Submarine Cable Map (736 cables -> top 260 backbone + 1,930 landing points) ──
  const subseaSlot = createFeedSlot({
    name: "subsea",
    initial: cachedSnapshots.subsea,
    onSave: saveSnap,
    ttlMs: 24 * 60 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      totalCatalogCount: 0,
      totalLandingPoints: 0,
      cables: [],
      landingPoints: [],
    },
    async load() {
      const [geoRes, lpRes] = await Promise.allSettled([
        fetchBoundedJSON(
          "https://www.submarinecablemap.com/api/v3/cable/cable-geo.json",
          1_800_000,
          7500,
        ),
        fetchBoundedJSON(
          "https://www.submarinecablemap.com/api/v3/landing-point/landing-point-geo.json",
          900_000,
          7500,
        ),
      ]);
      const geo = geoRes.status === "fulfilled" ? geoRes.value : null;
      const feats = Array.isArray(geo?.features) ? geo.features : [];
      const FLAGSHIP_RE =
        /\b(2africa|marea|grace hopper|dunant|amitie|equiano|firmina|curie|sea-me-we|peace|jupiter|faster|echo|bifrost|apricot|blue|raman|sjc|southern cross|flag|tat-|havfrue|ellalink|monet|brusa|topaz|indigo|aae-1|imewe|eassy|wacs|mist|hawaiki|nuvem)\b/i;

      const specByKey = new Map();
      for (const spec of FLAGSHIP_CABLE_SPECS) {
        specByKey.set(spec.id.toLowerCase(), spec);
        specByKey.set(spec.name.toLowerCase(), spec);
      }

      const simplifyLine = (coords, maxPts = 18) => {
        if (!Array.isArray(coords) || coords.length < 2) return [];
        const step = Math.max(1, Math.floor((coords.length - 1) / (maxPts - 1)));
        const out = [];
        for (let i = 0; i < coords.length; i += step) {
          const [lon, lat] = coords[i];
          if (isValidRealCoord(lat, lon, { rejectNullIsland: false })) {
            out.push([Number(lat.toFixed(4)), Number(lon.toFixed(4))]);
          }
        }
        const [lastLon, lastLat] = coords.at(-1);
        if (isValidRealCoord(lastLat, lastLon, { rejectNullIsland: false })) {
          const lastPair = [Number(lastLat.toFixed(4)), Number(lastLon.toFixed(4))];
          const prev = out.at(-1);
          if (!prev || prev[0] !== lastPair[0] || prev[1] !== lastPair[1]) {
            out.push(lastPair);
          }
        }
        return out;
      };

      const scored = [];
      for (const f of feats) {
        const name = cleanText(f?.properties?.name || "", 80);
        const id = cleanText(f?.properties?.id || "", 60);
        const geom = f?.geometry;
        if (!name || !geom || !Array.isArray(geom.coordinates)) continue;
        const lines =
          geom.type === "MultiLineString"
            ? geom.coordinates
            : geom.type === "LineString"
              ? [geom.coordinates]
              : [];
        let approxSpan = 0;
        const segments = [];
        for (const line of lines) {
          if (!Array.isArray(line) || line.length < 2) continue;
          const simp = simplifyLine(line, 18);
          if (simp.length < 2) continue;
          for (let i = 1; i < simp.length; i++) {
            const dLat = simp[i][0] - simp[i - 1][0];
            let dLon = Math.abs(simp[i][1] - simp[i - 1][1]);
            if (dLon > 180) dLon = 360 - dLon;
            approxSpan += Math.hypot(dLat, dLon);
          }
          segments.push(simp);
        }
        if (!segments.length) continue;
        const spec =
          specByKey.get(id.toLowerCase()) ||
          specByKey.get(name.toLowerCase()) ||
          null;
        const isFlagship = Boolean(spec) || FLAGSHIP_RE.test(name);
        scored.push({
          id: `tg:${id || scored.length}`,
          slug: id || "",
          name,
          flagship: isFlagship,
          capacityTbps: spec?.capacityTbps || null,
          lengthKm: spec?.lengthKm || null,
          rfs: spec?.rfs || null,
          owners: spec?.owners || null,
          span: approxSpan,
          segments: segments.slice(0, 6),
        });
      }

      scored.sort(
        (a, b) =>
          Number(Boolean(b.capacityTbps)) - Number(Boolean(a.capacityTbps)) ||
          Number(b.flagship) - Number(a.flagship) ||
          b.span - a.span,
      );

      // Parse ALL 1,930 real global submarine cable landing stations with exact TeleGeography ID & name
      const landingPoints = [];
      const lpFeats =
        lpRes.status === "fulfilled" && Array.isArray(lpRes.value?.features)
          ? lpRes.value.features
          : [];
      for (const f of lpFeats) {
        const coords = f?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        const lpId = cleanText(f?.properties?.id || "", 80);
        const lpName = cleanText(f?.properties?.name || "", 80);
        if (lpId && lpName && isValidRealCoord(lat, lon)) {
          landingPoints.push({
            id: lpId,
            name: lpName,
            lat: Number(lat.toFixed(5)),
            lon: Number(lon.toFixed(5)),
          });
        }
      }

      return {
        status: scored.length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        totalCatalogCount: feats.length,
        totalLandingPoints: landingPoints.length,
        cables: scored,
        landingPoints,
      };
    },
  });

  let lastGoodEuStorage = cachedSnapshots.euGas?.data?.euStorage || null;
  let lastGoodEuLng = cachedSnapshots.euGas?.data?.euLng || null;
  let lastGoodStorageFacs = cachedSnapshots.euGas?.data?.storageFacilities || [];
  let lastGoodLngTerms = cachedSnapshots.euGas?.data?.lngTerminals || [];

  // ── Live GIE AGSI+ European Underground Gas Storage & ALSI LNG Send-Out ──
  const euGasSlot = createFeedSlot({
    name: "euGas",
    initial: cachedSnapshots.euGas,
    onSave: saveSnap,
    ttlMs: 30 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      euStorage: null,
      euLng: null,
    },
    async load() {
      const [agsiRes, alsiRes] = await Promise.allSettled([
        fetchBoundedJSON("https://agsi.gie.eu/api", 400_000, 8500),
        fetchBoundedJSON("https://alsi.gie.eu/api", 400_000, 8500),
      ]);

      const storageFacilities = [];
      let euStorage = null;
      if (agsiRes.status === "fulfilled" && Array.isArray(agsiRes.value?.data)) {
        const eu = agsiRes.value.data.find((d) => d.code === "EU" || d.name === "EU") || agsiRes.value.data[0];
        if (eu) {
          const countries = {};
          for (const c of eu.children || []) {
            const code = String(c.code || "").toUpperCase();
            if (!code || code.length !== 2) continue;
            const full = Number(c.full);
            if (!Number.isFinite(full)) continue;
            countries[code] = {
              code,
              name: cleanText(c.name, 40),
              fullPct: Number(full.toFixed(1)),
              gasInStorageTwh: Number(Number(c.gasInStorage || 0).toFixed(1)),
              trendPct: Number(Number(c.trend || 0).toFixed(2)),
            };
            // Extract individual live European underground gas storage facilities with exact coordinates
            for (const op of c.children || []) {
              for (const fac of op.children || []) {
                if (fac.status === "N") continue;
                const lat = Number(fac.latitude);
                const lon = Number(fac.longitude);
                const fFull = Number(fac.full);
                if (!isValidRealCoord(lat, lon) || !Number.isFinite(fFull))
                  continue;
                storageFacilities.push({
                  id: `agsi:${cleanText(fac.code || storageFacilities.length, 32)}`,
                  name: cleanText(fac.name, 78),
                  countryCode: code,
                  operator: cleanText(op.name, 48),
                  lat: Number(lat.toFixed(5)),
                  lon: Number(lon.toFixed(5)),
                  fullPct: Number(fFull.toFixed(1)),
                  gasInStorageTwh: Number(Number(fac.gasInStorage || 0).toFixed(2)),
                  workingGasTwh: Number(Number(fac.workingGasVolume || 0).toFixed(2)),
                  withdrawalGwh: Number(Number(fac.withdrawal || 0).toFixed(1)),
                  injectionGwh: Number(Number(fac.injection || 0).toFixed(1)),
                  withdrawalCapGwh: Number(Number(fac.withdrawalCapacity || 0).toFixed(1)),
                  trendPct: Number(Number(fac.trend || 0).toFixed(2)),
                  gasDay: cleanText(fac.gasDayStart || agsiRes.value.gas_day || "", 20),
                });
              }
            }
          }
          euStorage = {
            gasDay: cleanText(agsiRes.value.gas_day || eu.gasDayStart || "", 20),
            fullPct: Number(Number(eu.full || 0).toFixed(1)),
            gasInStorageTwh: Number(Number(eu.gasInStorage || 0).toFixed(1)),
            trendPct: Number(Number(eu.trend || 0).toFixed(2)),
            countries,
          };
        }
      }

      const lngTerminals = [];
      let euLng = null;
      if (alsiRes.status === "fulfilled" && Array.isArray(alsiRes.value?.data)) {
        const eu = alsiRes.value.data.find((d) => d.code === "EU" || d.name === "EU") || alsiRes.value.data[0];
        if (eu) {
          const sendOut = Number(eu.sendOut);
          euLng = {
            gasDay: cleanText(alsiRes.value.gas_day || eu.gasDayStart || "", 20),
            sendOutGwh: Number.isFinite(sendOut) ? Math.round(sendOut) : null,
            countriesCount: Array.isArray(eu.children) ? eu.children.length : 0,
          };
          // Extract individual live European LNG regasification terminals with exact coordinates
          for (const c of eu.children || []) {
            const code = String(c.code || "").toUpperCase();
            for (const op of c.children || []) {
              for (const t of op.children || []) {
                if (t.status === "N") continue;
                const lat = Number(t.latitude);
                const lon = Number(t.longitude);
                if (!isValidRealCoord(lat, lon)) continue;
                const invGwh = Number(t.inventory?.gwh);
                const dtmiGwh = Number(t.dtmi?.gwh);
                const sendGwh = Number(t.sendOut);
                const dtrsGwh = Number(t.dtrs);
                const fillPct =
                  Number.isFinite(invGwh) && Number.isFinite(dtmiGwh) && dtmiGwh > 0
                    ? Number(((invGwh / dtmiGwh) * 100).toFixed(1))
                    : null;
                lngTerminals.push({
                  id: `alsi:${cleanText(t.code || lngTerminals.length, 32)}`,
                  name: cleanText(t.name, 78),
                  countryCode: code,
                  operator: cleanText(op.name, 48),
                  lat: Number(lat.toFixed(5)),
                  lon: Number(lon.toFixed(5)),
                  sendOutGwh: Number.isFinite(sendGwh) ? Number(sendGwh.toFixed(1)) : null,
                  dtrsGwh: Number.isFinite(dtrsGwh) ? Number(dtrsGwh.toFixed(1)) : null,
                  inventoryGwh: Number.isFinite(invGwh) ? Number(invGwh.toFixed(1)) : null,
                  dtmiGwh: Number.isFinite(dtmiGwh) ? Number(dtmiGwh.toFixed(1)) : null,
                  fillPct,
                  gasDay: cleanText(t.gasDayStart || alsiRes.value.gas_day || "", 20),
                });
              }
            }
          }
        }
      }

      if (euStorage) lastGoodEuStorage = euStorage;
      if (euLng) lastGoodEuLng = euLng;
      if (storageFacilities.length) lastGoodStorageFacs = storageFacilities.sort((a, b) => b.workingGasTwh - a.workingGasTwh).slice(0, 100);
      if (lngTerminals.length) lastGoodLngTerms = lngTerminals.sort((a, b) => (b.sendOutGwh || 0) - (a.sendOutGwh || 0)).slice(0, 50);

      const finalStorage = euStorage || lastGoodEuStorage;
      const finalLng = euLng || lastGoodEuLng;

      return {
        status: finalStorage || finalLng ? "live" : "offline",
        checkedAt: Date.now(),
        euStorage: finalStorage,
        euLng: finalLng,
        storageFacilities: lastGoodStorageFacs,
        lngTerminals: lastGoodLngTerms,
      };
    },
  });

  let lastGoodIxps = cachedSnapshots.peering?.data?.topIxps || [];
  let lastGoodPeakTbps = cachedSnapshots.peering?.data?.totalPeakTbps || 0;
  let lastGoodAvgTbps = cachedSnapshots.peering?.data?.totalAvgTbps || 0;
  let lastGoodRepIxps = cachedSnapshots.peering?.data?.reportingIxpCount || 0;
  let lastGoodTotIxps = cachedSnapshots.peering?.data?.totalIxpCount || 0;
  let lastGoodDcs = cachedSnapshots.peering?.data?.dcFacilities || [];
  let lastGoodDcCount = cachedSnapshots.peering?.data?.dcCount || 0;
  let lastGoodDcCountries = cachedSnapshots.peering?.data?.dcCountries || 0;

  // ── Live Global IXP Throughput (PCH 1,352 IXPs) + PeeringDB 1,130+ Global Data Centers ──
  const peeringSlot = createFeedSlot({
    name: "peering",
    initial: cachedSnapshots.peering,
    onSave: saveSnap,
    ttlMs: 12 * 60 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      totalPeakTbps: 0,
      totalAvgTbps: 0,
      reportingIxpCount: 0,
      totalIxpCount: 0,
      topIxps: [],
      dcFacilities: [],
      dcCount: 0,
      dcCountries: 0,
    },
    async load() {
      const [pchRes, pdbRes] = await Promise.allSettled([
        fetchBoundedJSON(
          "https://www.pch.net/api/ixp/directory/active",
          1_600_000,
          8000,
        ),
        fetchBoundedJSON(
          "https://www.peeringdb.com/api/fac?net_count__gte=10&depth=0&fields=id,name,org_name,city,country,latitude,longitude,net_count,ix_count,carrier_count",
          900_000,
          8500,
        ),
      ]);

      let totalPeakTbps = 0;
      let totalAvgTbps = 0;
      let reportingIxpCount = 0;
      let totalIxpCount = 0;
      const topIxps = [];

      if (pchRes.status === "fulfilled" && Array.isArray(pchRes.value)) {
        const active = pchRes.value.filter((x) => x && x.stat === "Active");
        totalIxpCount = active.length;
        const measured = [];
        for (const x of active) {
          const trafKbps = Number(x.traf);
          const avgKbps = Number(x.avg);
          const troughKbps = Number(x.trgh);
          const lat = Number(x.lat);
          const lon = Number(x.lon);
          if (Number.isFinite(trafKbps) && trafKbps > 0) {
            reportingIxpCount++;
            const peakTbps = trafKbps / 1e9;
            const avgTbps = Number.isFinite(avgKbps) && avgKbps > 0 ? avgKbps / 1e9 : 0;
            const troughTbps = Number.isFinite(troughKbps) && troughKbps > 0 ? troughKbps / 1e9 : 0;
            totalPeakTbps += peakTbps;
            totalAvgTbps += avgTbps;
            if (isValidRealCoord(lat, lon)) {
              measured.push({
                id: `ixp:${x.id}`,
                name: cleanText(x.name, 70),
                shortName: cleanText(x.name, 22),
                city: cleanText(x.cit, 36),
                country: cleanText(x.ctry, 36),
                region: cleanText(x.reg, 30),
                lat: Number(lat.toFixed(5)),
                lon: Number(lon.toFixed(5)),
                peakTbps: Number(peakTbps.toFixed(3)),
                avgTbps: Number(avgTbps.toFixed(3)),
                troughTbps: Number(troughTbps.toFixed(3)),
                peers: Number(x.prts) || 0,
                prefixes: Number(x.prfs) || 0,
                ipv6Pct: Number.isFinite(Number(x.ipv6_avg)) ? Number(Number(x.ipv6_avg).toFixed(1)) : null,
                worldRank: Number(x.tw_rank) || null,
                launchYear: x.date && String(x.date).length >= 4 ? String(x.date).slice(0, 4) : null,
                updated: cleanText(x.updt, 16),
                url: safeLink(x.url),
              });
            }
          }
        }
        measured.sort((a, b) => b.peakTbps - a.peakTbps);
        topIxps.push(...measured);
      }

      const dcFacilities = [];
      const dcCountrySet = new Set();
      if (pdbRes.status === "fulfilled" && Array.isArray(pdbRes.value?.data)) {
        for (const f of pdbRes.value.data) {
          const lat = Number(f.latitude);
          const lon = Number(f.longitude);
          if (!isValidRealCoord(lat, lon)) continue;
          const country = cleanText(f.country, 8).toUpperCase();
          if (country) dcCountrySet.add(country);
          dcFacilities.push({
            id: `dc:${f.id}`,
            name: cleanText(f.name, 72),
            org: cleanText(f.org_name, 48),
            city: cleanText(f.city, 36),
            country,
            lat: Number(lat.toFixed(5)),
            lon: Number(lon.toFixed(5)),
            nets: Number(f.net_count) || 0,
            ixs: Number(f.ix_count) || 0,
            carriers: Number(f.carrier_count) || 0,
          });
        }
        dcFacilities.sort((a, b) => b.nets - a.nets);
      }

      if (topIxps.length > 0) {
        lastGoodIxps = topIxps;
        lastGoodPeakTbps = Number(totalPeakTbps.toFixed(1));
        lastGoodAvgTbps = Number(totalAvgTbps.toFixed(1));
        lastGoodRepIxps = reportingIxpCount;
        lastGoodTotIxps = totalIxpCount;
      }
      if (dcFacilities.length > 0) {
        lastGoodDcs = dcFacilities.slice(0, 1200);
        lastGoodDcCount = dcFacilities.length;
        lastGoodDcCountries = dcCountrySet.size;
      }

      return {
        status: lastGoodIxps.length > 0 || lastGoodDcs.length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        totalPeakTbps: lastGoodPeakTbps,
        totalAvgTbps: lastGoodAvgTbps,
        reportingIxpCount: lastGoodRepIxps,
        totalIxpCount: lastGoodTotIxps,
        topIxps: lastGoodIxps,
        dcFacilities: lastGoodDcs,
        dcCount: lastGoodDcCount,
        dcCountries: lastGoodDcCountries,
      };
    },
  });

  // ── Live Power Grids: Fraunhofer ISE Energy-Charts (GW, €/MWh, Cross-Border GW) + UK Grid Mix ──
  const powerGridSlot = createFeedSlot({
    name: "powerGrids",
    initial: cachedSnapshots.powerGrids,
    onSave: saveSnap,
    ttlMs: 15 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      byCountry: {},
      crossBorderGw: [],
      totalMappedGw: 0,
      avgSpotEurMwh: null,
    },
    async load() {
      const byCountry = {};
      const crossBorderGw = [];
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

      // 1. Live UK National Grid Carbon Intensity generation mix (zero-key)
      try {
        const uk = await fetchBoundedJSON(
          "https://api.carbonintensity.org.uk/generation",
          100_000,
          5000,
        );
        const mix = Array.isArray(uk?.data?.generationmix) ? uk.data.generationmix : [];
        if (mix.length) {
          const pct = (fuel) => Number(mix.find((m) => m.fuel === fuel)?.perc || 0);
          const cleanPct = Number(
            (pct("wind") + pct("solar") + pct("nuclear") + pct("hydro") + pct("biomass")).toFixed(1),
          );
          byCountry.GB = {
            country: "GB",
            totalGw: null,
            cleanPct,
            windSolarPct: Number((pct("wind") + pct("solar")).toFixed(1)),
            nuclearPct: pct("nuclear"),
            gasPct: pct("gas"),
            spotEurMwh: null,
          };
        }
      } catch {
        // Optional UK grid source.
      }

      // 2. Fraunhofer ISE Energy-Charts (sequential staggered fetches -> zero 429 rate limits!)
      const EU_ZONES = [
        { code: "DE", country: "de", bzn: "DE-LU" },
        { code: "FR", country: "fr", bzn: "FR" },
        { code: "IT", country: "it", bzn: "IT-North" },
        { code: "ES", country: "es", bzn: "ES" },
        { code: "NL", country: "nl", bzn: "NL" },
        { code: "NO", country: "no", bzn: "NO2" },
      ];

      for (const z of EU_ZONES) {
        try {
          const pwr = await fetchBoundedJSON(
            `https://api.energy-charts.info/public_power?country=${z.country}`,
            250_000,
            5500,
          );
          const types = Array.isArray(pwr?.production_types) ? pwr.production_types : [];
          let totalMw = 0;
          let cleanMw = 0;
          let nuclearMw = 0;
          let gasMw = 0;
          let windSolarMw = 0;
          for (const t of types) {
            const name = String(t?.name || "");
            if (/cross border|pumped storage consumption|load/i.test(name)) continue;
            const latest = Array.isArray(t.data)
              ? t.data.filter((v) => Number.isFinite(Number(v))).at(-1)
              : null;
            if (!Number.isFinite(Number(latest)) || Number(latest) <= 0) continue;
            const mw = Number(latest);
            totalMw += mw;
            if (/nuclear/i.test(name)) {
              nuclearMw += mw;
              cleanMw += mw;
            } else if (/wind|solar/i.test(name)) {
              windSolarMw += mw;
              cleanMw += mw;
            } else if (/hydro|biomass|geothermal|renewable/i.test(name)) {
              cleanMw += mw;
            } else if (/fossil gas/i.test(name)) {
              gasMw += mw;
            }
          }
          if (totalMw > 0) {
            byCountry[z.code] = {
              country: z.code,
              totalGw: Number((totalMw / 1000).toFixed(1)),
              cleanPct: Number(((cleanMw / totalMw) * 100).toFixed(1)),
              nuclearGw: Number((nuclearMw / 1000).toFixed(1)),
              windSolarGw: Number((windSolarMw / 1000).toFixed(1)),
              gasGw: Number((gasMw / 1000).toFixed(1)),
              spotEurMwh: null,
            };
          }
        } catch {
          // Continue to next zone.
        }
        await sleep(160);
        try {
          const pr = await fetchBoundedJSON(
            `https://api.energy-charts.info/price?bzn=${z.bzn}`,
            120_000,
            4500,
          );
          const latestP = Array.isArray(pr?.price)
            ? pr.price.filter((v) => Number.isFinite(Number(v))).at(-1)
            : null;
          if (Number.isFinite(Number(latestP))) {
            byCountry[z.code] ||= { country: z.code, totalGw: null, cleanPct: null };
            byCountry[z.code].spotEurMwh = Number(Number(latestP).toFixed(1));
          }
        } catch {
          // Spot price optional.
        }
        await sleep(160);
      }

      // 3. Germany Cross-Border Physical Power Flows (GW)
      try {
        const cb = await fetchBoundedJSON(
          "https://api.energy-charts.info/cbpf?country=de",
          160_000,
          5000,
        );
        for (const c of cb?.countries || []) {
          const val = Array.isArray(c.data)
            ? c.data.filter((v) => Number.isFinite(Number(v))).at(-1)
            : null;
          if (Number.isFinite(Number(val)) && Math.abs(Number(val)) >= 0.1) {
            crossBorderGw.push({
              country: cleanText(c.name, 28),
              gw: Number(Number(val).toFixed(2)),
            });
          }
        }
        crossBorderGw.sort((a, b) => Math.abs(b.gw) - Math.abs(a.gw));
      } catch {
        // Optional cross-border flow.
      }

      const gwVals = Object.values(byCountry)
        .map((c) => c.totalGw)
        .filter((v) => Number.isFinite(v));
      const spotVals = Object.values(byCountry)
        .map((c) => c.spotEurMwh)
        .filter((v) => Number.isFinite(v));

      return {
        status: Object.keys(byCountry).length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        byCountry,
        crossBorderGw: crossBorderGw.slice(0, 8),
        totalMappedGw: Number(gwVals.reduce((s, v) => s + v, 0).toFixed(1)),
        avgSpotEurMwh: spotVals.length
          ? Number((spotVals.reduce((s, v) => s + v, 0) / spotVals.length).toFixed(1))
          : null,
      };
    },
  });

  // ── Live IMF PortWatch: All 28 Global Maritime Chokepoints (Daily Satellite AIS Vessel Transits & Cargo Metric Tons) ──
  const PORTWATCH_BASE =
    "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services";
  let lastGoodChokepoints = cachedSnapshots.chokepoints?.data?.byPortId || {};
  let lastGoodCpMeta = cachedSnapshots.chokepoints?.data?.meta || null;

  const chokepointsSlot = createFeedSlot({
    name: "chokepoints",
    initial: cachedSnapshots.chokepoints,
    onSave: saveSnap,
    ttlMs: 6 * 60 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      byPortId: {},
      meta: { totalDailyShips: 0, totalDailyMillionTons: 0, latestDate: "", count: 0 },
    },
    async load() {
      const [dbRes, dailyRes] = await Promise.allSettled([
        fetchBoundedJSON(
          `${PORTWATCH_BASE}/PortWatch_chokepoints_database/FeatureServer/0/query?where=1%3D1&outFields=portid,portname,lat,lon,vessel_count_total,vessel_count_container,vessel_count_dry_bulk,vessel_count_general_cargo,vessel_count_RoRo,vessel_count_tanker,industry_top1,industry_top2,industry_top3&returnGeometry=false&f=json`,
          250_000,
          8500,
        ),
        fetchBoundedJSON(
          `${PORTWATCH_BASE}/Daily_Chokepoints_Data/FeatureServer/0/query?where=1%3D1&outFields=date,portid,portname,n_container,n_dry_bulk,n_general_cargo,n_roro,n_tanker,n_total,capacity,capacity_container,capacity_dry_bulk,capacity_tanker&orderByFields=date%20DESC&resultRecordCount=420&returnGeometry=false&f=json`,
          500_000,
          9000,
        ),
      ]);

      const metaByPort = {};
      if (dbRes.status === "fulfilled" && Array.isArray(dbRes.value?.features)) {
        for (const f of dbRes.value.features) {
          const a = f?.attributes;
          if (!a?.portid) continue;
          const rawLat = Number(a.lat);
          const rawLon = Number(a.lon);
          const validCoords = isValidRealCoord(rawLat, rawLon);
          metaByPort[a.portid] = {
            portid: String(a.portid),
            portname: cleanText(a.portname, 60),
            lat: validCoords ? Number(rawLat.toFixed(5)) : null,
            lon: validCoords ? Number(rawLon.toFixed(5)) : null,
            annualTotal: Number(a.vessel_count_total) || 0,
            annualTanker: Number(a.vessel_count_tanker) || 0,
            annualContainer: Number(a.vessel_count_container) || 0,
            annualDryBulk: Number(a.vessel_count_dry_bulk) || 0,
            annualGeneral: Number(a.vessel_count_general_cargo) || 0,
            annualRoro: Number(a.vessel_count_RoRo) || 0,
            industries: [a.industry_top1, a.industry_top2, a.industry_top3]
              .filter((s) => s && s !== "null")
              .map((s) => cleanText(s, 48)),
          };
        }
      }

      const dailyByPort = {};
      let latestDate = "";
      if (dailyRes.status === "fulfilled" && Array.isArray(dailyRes.value?.features)) {
        for (const f of dailyRes.value.features) {
          const a = f?.attributes;
          if (!a?.portid || !a?.date) continue;
          if (String(a.date) > latestDate) latestDate = String(a.date);
          dailyByPort[a.portid] ||= [];
          dailyByPort[a.portid].push({
            date: String(a.date),
            total: Number(a.n_total) || 0,
            tanker: Number(a.n_tanker) || 0,
            container: Number(a.n_container) || 0,
            dryBulk: Number(a.n_dry_bulk) || 0,
            general: Number(a.n_general_cargo) || 0,
            roro: Number(a.n_roro) || 0,
            tons: Number(a.capacity) || 0,
            tonsTanker: Number(a.capacity_tanker) || 0,
            tonsContainer: Number(a.capacity_container) || 0,
            tonsDryBulk: Number(a.capacity_dry_bulk) || 0,
          });
        }
      }

      const byPortId = {};
      let totalDailyShips = 0;
      let totalDailyTons = 0;
      const allIds = new Set([...Object.keys(metaByPort), ...Object.keys(dailyByPort)]);
      for (const pid of allIds) {
        const base = metaByPort[pid] || {};
        const days = (dailyByPort[pid] || []).sort((a, b) => a.date.localeCompare(b.date));
        const recent7 = days.slice(-7);
        const n = recent7.length || 1;
        const avg = (k) => recent7.reduce((s, d) => s + (d[k] || 0), 0) / n;

        const avg7dTotal = recent7.length ? Number(avg("total").toFixed(1)) : Number(((base.annualTotal || 0) / 365).toFixed(1));
        const avg7dTanker = recent7.length ? Number(avg("tanker").toFixed(1)) : Number(((base.annualTanker || 0) / 365).toFixed(1));
        const avg7dContainer = recent7.length ? Number(avg("container").toFixed(1)) : Number(((base.annualContainer || 0) / 365).toFixed(1));
        const avg7dDryBulk = recent7.length ? Number(avg("dryBulk").toFixed(1)) : Number(((base.annualDryBulk || 0) / 365).toFixed(1));
        const avg7dGeneral = recent7.length ? Number(avg("general").toFixed(1)) : Number(((base.annualGeneral || 0) / 365).toFixed(1));
        const avg7dRoro = recent7.length ? Number(avg("roro").toFixed(1)) : Number(((base.annualRoro || 0) / 365).toFixed(1));
        const avg7dTons = recent7.length ? Math.round(avg("tons")) : 0;
        const avg7dTonsTanker = recent7.length ? Math.round(avg("tonsTanker")) : 0;
        const avg7dTonsContainer = recent7.length ? Math.round(avg("tonsContainer")) : 0;
        const avg7dTonsDryBulk = recent7.length ? Math.round(avg("tonsDryBulk")) : 0;

        const baselineDaily = (base.annualTotal || 0) / 365;
        const deltaVsBaselinePct =
          baselineDaily >= 1 && recent7.length
            ? Number((((avg7dTotal - baselineDaily) / baselineDaily) * 100).toFixed(1))
            : null;

        const sumClass = Math.max(0.01, avg7dTanker + avg7dContainer + avg7dDryBulk + avg7dGeneral + avg7dRoro);
        const vesselMixPct = {
          tanker: Math.round((avg7dTanker / sumClass) * 100),
          container: Math.round((avg7dContainer / sumClass) * 100),
          dryBulk: Math.round((avg7dDryBulk / sumClass) * 100),
          other: Math.max(
            0,
            100 -
              Math.round((avg7dTanker / sumClass) * 100) -
              Math.round((avg7dContainer / sumClass) * 100) -
              Math.round((avg7dDryBulk / sumClass) * 100),
          ),
        };

        totalDailyShips += avg7dTotal;
        totalDailyTons += avg7dTons;

        byPortId[pid] = {
          portid: pid,
          portname: base.portname || days.at(-1)?.portname || pid,
          lat: base.lat ?? null,
          lon: base.lon ?? null,
          latestDate: days.at(-1)?.date || latestDate,
          annualTotal: base.annualTotal || 0,
          industries: base.industries || [],
          avg7dTotal,
          avg7dTanker,
          avg7dContainer,
          avg7dDryBulk,
          avg7dGeneral,
          avg7dRoro,
          avg7dTons,
          avg7dTonsTanker,
          avg7dTonsContainer,
          avg7dTonsDryBulk,
          deltaVsBaselinePct,
          vesselMixPct,
          sparkline: days.slice(-14).map((d) => d.total),
        };
      }

      if (Object.keys(byPortId).length > 0) {
        lastGoodChokepoints = byPortId;
        lastGoodCpMeta = {
          totalDailyShips: Math.round(totalDailyShips),
          totalDailyMillionTons: Number((totalDailyTons / 1e6).toFixed(1)),
          latestDate,
          count: Object.keys(byPortId).length,
        };
      }

      const hasData = Object.keys(lastGoodChokepoints).length > 0;
      return {
        status: hasData ? "live" : "offline",
        checkedAt: Date.now(),
        byPortId: lastGoodChokepoints,
        meta: lastGoodCpMeta || { totalDailyShips: 0, totalDailyMillionTons: 0, latestDate: "", count: 0 },
      };
    },
  });

  // ── Real-Time Global Live AIS Commercial Fleet Slot (Open Waters + Digitraffic) ──
  let lastGoodVessels = cachedSnapshots.vessels?.data?.vessels || [];
  let lastGoodVesselsMeta = cachedSnapshots.vessels?.data?.meta || null;
  // Keep the latest accepted reports in memory for name and identity lookup.
  // The draw budget applies only to the public fleet snapshot.
  let reportsByMmsi = new Map(lastGoodVessels.map((v) => [v.mmsi, v]));
  function findVessels(query) {
    const term = String(query || "")
      .trim()
      .toUpperCase();
    if (term.length < 2) return [];
    const exact = [],
      partial = [];
    for (const v of reportsByMmsi.values()) {
      const fields = [v.mmsi, v.imo, v.name, v.callsign]
        .filter(Boolean)
        .map((s) => String(s).toUpperCase());
      if (fields.includes(term)) exact.push(v);
      else if (
        partial.length < 10 &&
        [...fields, v.destination, v.corridor, v.flag].some((s) => s && s.toUpperCase().includes(term))
      )
        partial.push(v);
    }
    return exact.concat(partial).slice(0, 10);
  }

  const vesselsSlot = createFeedSlot({
    name: "vessels",
    initial: cachedSnapshots.vessels,
    onSave: saveSnap,
    ttlMs: 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      vessels: [],
      meta: {
        trackedCount: 0,
        tankerCount: 0,
        lngCount: 0,
        containerCount: 0,
        cargoCount: 0,
        underwayCount: 0,
        networkActiveVessels: 0,
        eventsPerSec: 0,
        activeStations: 0,
        corridorsCovered: 0,
      },
    },
    async load() {
      const byMmsi = new Map();
      const selected=new Set();
      const retain=v=>byMmsi.set(v.mmsi,preferredReport(byMmsi.get(v.mmsi),v));
      let answered=0,truncated=0;
      let corridorsCovered = 0;

      const scoreVessel = (v) =>
        (v.sog >= 2 ? 95 : v.sog >= 0.5 ? 36 : 0) +
        (v.vesselClass === "lng" ? 75 : v.vesselClass === "tanker" ? 52 : v.vesselClass === "container" ? 44 : 24) +
        (v.draught >= 11 ? 30 : v.draught >= 8 ? 14 : 0) +
        (v.length >= 200 ? 22 : v.length >= 120 ? 10 : 0) +
        (v.destination ? 10 : 0) +
        (v.imo ? 8 : 0);

      // Spatially thin dense harbor anchorages so open-sea lanes stay richly populated & hoverable
      const spatiallySelect = (list, cap, cellDeg = 0.36, maxPerCell = 2) => {
        const sorted = [...list].sort((a, b) => scoreVessel(b) - scoreVessel(a));
        const cellCounts = new Map();
        const picked = [];
        const overflow = [];
        for (const v of sorted) {
          const ck = `${Math.floor(v.lat / cellDeg)},${Math.floor(v.lon / cellDeg)}`;
          const n = cellCounts.get(ck) || 0;
          if (n < maxPerCell) {
            cellCounts.set(ck, n + 1);
            picked.push(v);
            if (picked.length >= cap) break;
          } else {
            overflow.push(v);
          }
        }
        if (picked.length < cap) {
          for (const v of overflow) {
            picked.push(v);
            if (picked.length >= cap) break;
          }
        }
        return picked;
      };

      // Open Waters network stats and regional queries in batches of eight.
      const statsPromise = fetchBoundedJSON(
        "https://ais.openwaters.io/v1/stats",
        100_000,
        4500,
      ).catch(() => null);

      for (let i = 0; i < AIS_GLOBAL_ZONES.length; i += 8) {
        const batch = AIS_GLOBAL_ZONES.slice(i, i + 8);
        const settled = await Promise.allSettled(
          batch.map((z) =>
            fetchBoundedJSON(
              `https://ais.openwaters.io/v1/vessels?bbox=${z.bbox}&max_age=120m`,
              7_000_000,
              6500,
            ),
          ),
        );
        for (let j = 0; j < batch.length; j++) {
          const z = batch[j];
          const res = settled[j];
          if (res.status !== "fulfilled" || !Array.isArray(res.value?.features)) continue;
          answered++;
          if(res.value.truncated)truncated++;
          const zoneList = [];
          for (const f of res.value.features) {
            const p = f?.properties;
            const coords = f?.geometry?.coordinates;
            if (!p || !Array.isArray(coords) || coords.length < 2) continue;
            const lon = coords[0];
            const lat = coords[1];
            const mmsi = String(p.mmsi || f.id || "").trim();
            if (!mmsi || !isFix({lat,lon}) || !/^\d{9}$/.test(mmsi)) continue;
            const name = cleanText(p.name || "", 44);
            const vClass = classifyAisVessel(p.type, name);
            if (!vClass) continue;
            const sog=aisNumber(p.sog,102.3);
            const cog=aisNumber(p.cog);
            const heading=aisNumber(p.heading);
            const rawDraught = Number(p.draught);
            const draught =
              Number.isFinite(rawDraught) && rawDraught > 0 && rawDraught < 30
                ? Number(rawDraught.toFixed(1))
                : null;
            const length = Number.isFinite(Number(p.length)) && Number(p.length) > 0 ? Math.round(Number(p.length)) : null;
            const beam = Number.isFinite(Number(p.beam)) && Number(p.beam) > 0 ? Math.round(Number(p.beam)) : null;
            zoneList.push({
              id: `ais:${mmsi}`,
              mmsi,
              imo: p.imo && Number(p.imo) > 100000 ? String(p.imo) : "",
              name: name || `MMSI ${mmsi}`,
              callsign: cleanText(p.callsign || "", 16),
              flag: cleanText(p.flag || "", 4).toUpperCase(),
              shipType: Number(p.type) || 0,
              vesselClass: vClass,
              lat,
              lon,
              sog,
              cog,
              heading,
              draught,
              subtypeInferred: vClass==="lng"||vClass==="container",
              length,
              beam,
              destination: cleanText(p.destination || "", 36),
              eta: cleanText(p.eta || "", 20),
              navStatus: AIS_NAV_STATUS_MAP[p.nav_status] || "",
              corridor: z.name,
              region: z.region,
              seenAt: reportTime(p.seen),
              source: "Open Waters AIS",
            });
          }
          zoneList.forEach(retain);
          if (zoneList.length > 0) {
            corridorsCovered += 1;
            for (const v of spatiallySelect(zoneList, z.cap, 0.36, 2)) {
              selected.add(v.mmsi);
            }
          }
        }
      }

      // 2. Digitraffic Finland Official Open AIS (Baltic / Gulf of Finland — catches Ust-Luga & Primorsk Russian crude tankers!)
      try {
        const sinceMs = Date.now() - 45 * 60 * 1000;
        const [dtLocs, dtVessels] = await Promise.all([
          fetchBoundedJSON(
            `https://meri.digitraffic.fi/api/ais/v1/locations?from=${sinceMs}`,
            3_500_000,
            6000,
          ),
          fetchBoundedJSON(
            "https://meri.digitraffic.fi/api/ais/v1/vessels",
            2_500_000,
            6000,
          ),
        ]);
        const metaMap = new Map(
          (Array.isArray(dtVessels) ? dtVessels : []).map((v) => [String(v.mmsi), v]),
        );
        const dtList = [];
        for (const f of dtLocs?.features || []) {
          const mmsi = String(f.mmsi || f.properties?.mmsi || "").trim();
          const coords = f.geometry?.coordinates;
          if (!mmsi || !Array.isArray(coords) || coords.length < 2) continue;
          const m = metaMap.get(mmsi);
          if (!m) continue;
          const name = cleanText(m.name || "", 44);
          const vClass = classifyAisVessel(m.shipType, name);
          if (!vClass) continue;
          const lon = coords[0];
          const lat = coords[1];
          if (!isFix({lat,lon}) || !/^\d{9}$/.test(mmsi)) continue;
          const sog=aisNumber(f.properties?.sog,102.3);
          const cog=aisNumber(f.properties?.cog);
          const heading=aisNumber(f.properties?.heading);
          const rawDraught = Number(m.draught);
          const draught =
            Number.isFinite(rawDraught) && rawDraught > 0 && rawDraught < 300
              ? Number((rawDraught / 10).toFixed(1))
              : null;
          const length =
            Number(m.referencePointA || 0) + Number(m.referencePointB || 0) || null;
          const beam =
            Number(m.referencePointC || 0) + Number(m.referencePointD || 0) || null;
          dtList.push({
            id: `ais:${mmsi}`,
            mmsi,
            imo: m.imo && Number(m.imo) > 100000 ? String(m.imo) : "",
            name: name || `MMSI ${mmsi}`,
            callsign: cleanText(m.callSign || "", 16),
            flag: resolveVesselFlag("", mmsi)?.code || "",
            shipType: Number(m.shipType) || 0,
            vesselClass: vClass,
            lat,
            lon,
            sog,
            cog,
            heading,
            draught,
            subtypeInferred: vClass==="lng"||vClass==="container",
            length,
            beam,
            destination: cleanText(m.destination || "", 36),
            eta: "",
            navStatus: AIS_NAV_STATUS_MAP[f.properties?.navStat] || "",
            corridor: "Gulf of Finland / Ust-Luga",
            region: "Russia / Baltic",
            seenAt: reportTime(f.properties?.timestampExternal),
            source: "Digitraffic Finland AIS",
          });
        }
        dtList.forEach(retain);
        if (dtList.length > 0) {
          corridorsCovered += 1;
          for (const v of spatiallySelect(dtList, 100, 0.25, 2)) {
            selected.add(v.mmsi);
          }
        }
      } catch {
        // Digitraffic optional alongside Open Waters
      }

      const owStats = await statsPromise;
      for (const [id, report] of byMmsi) byMmsi.set(id, preferredReport(reportsByMmsi.get(id), report));
      if (byMmsi.size) reportsByMmsi = byMmsi;
      const freshList = spatiallySelect(
        [...selected].map((id) => byMmsi.get(id)),
        1850,
        0.24,
        3,
      );

      if (freshList.length > 0) {
        lastGoodVessels = freshList;
        let tankerCount = 0;
        let lngCount = 0;
        let containerCount = 0;
        let cargoCount = 0;
        let underwayCount = 0;
        for (const v of freshList) {
          if (v.vesselClass === "lng") lngCount++;
          else if (v.vesselClass === "tanker") tankerCount++;
          else if (v.vesselClass === "container") containerCount++;
          else cargoCount++;
          if (v.sog >= 0.5) underwayCount++;
        }
        lastGoodVesselsMeta = {
          trackedCount: freshList.length,
          lastSuccessAt: Date.now(),
          zonesAnswered: answered,
          zonesTotal: AIS_GLOBAL_ZONES.length,
          zonesTruncated: truncated,
          availableCount: byMmsi.size,
          tankerCount,
          lngCount,
          containerCount,
          cargoCount,
          underwayCount,
          networkActiveVessels: Number(owStats?.vessels?.by_kind?.vessel || owStats?.vessels?.active || 0),
          eventsPerSec: Math.round(Number(owStats?.events?.per_second || 0)),
          activeStations: Number(owStats?.stations?.active || 0),
          corridorsCovered,
        };
      }

      const hasData = lastGoodVessels.length > 0;
      return {
        status: freshList.length ? (answered<AIS_GLOBAL_ZONES.length?"partial":"live") : hasData?"cached":"offline",
        checkedAt: lastGoodVesselsMeta?.lastSuccessAt||0,
        vessels: lastGoodVessels,
        meta: lastGoodVesselsMeta ? {...lastGoodVesselsMeta,cached:!freshList.length} : {
          trackedCount: 0,
          tankerCount: 0,
          lngCount: 0,
          containerCount: 0,
          cargoCount: 0,
          underwayCount: 0,
          networkActiveVessels: 0,
          eventsPerSec: 0,
          activeStations: 0,
          corridorsCovered: 0,
        },
      };
    },
  });

  // ── ISO-3 Country Lookup & Climate TRACE v6 Asset Parsers (Satellite-Verified 2025) ──
  const ISO3_COUNTRY = {
    USA: "United States", CHN: "China", IND: "India", RUS: "Russia", JPN: "Japan",
    KOR: "South Korea", DEU: "Germany", GBR: "United Kingdom", FRA: "France", ITA: "Italy",
    ESP: "Spain", NLD: "Netherlands", BEL: "Belgium", POL: "Poland", SWE: "Sweden",
    NOR: "Norway", FIN: "Finland", AUT: "Austria", CHE: "Switzerland", CZE: "Czechia",
    GRC: "Greece", PRT: "Portugal", ROU: "Romania", HUN: "Hungary", SVK: "Slovakia",
    BGR: "Bulgaria", HRV: "Croatia", SRB: "Serbia", UKR: "Ukraine", BLR: "Belarus",
    TUR: "Turkey", SAU: "Saudi Arabia", ARE: "United Arab Emirates", QAT: "Qatar",
    KWT: "Kuwait", IRQ: "Iraq", IRN: "Iran", OMN: "Oman", BHR: "Bahrain", ISR: "Israel",
    EGY: "Egypt", DZA: "Algeria", LBY: "Libya", MAR: "Morocco", TUN: "Tunisia",
    NGA: "Nigeria", ZAF: "South Africa", AGO: "Angola", COD: "DR Congo", ZMB: "Zambia",
    GIN: "Guinea", GHA: "Ghana", MOZ: "Mozambique", NAM: "Namibia", ZWE: "Zimbabwe",
    MLI: "Mali", CIV: "Cote d'Ivoire", CMR: "Cameroon", KEN: "Kenya", TZA: "Tanzania",
    AUS: "Australia", NZL: "New Zealand", IDN: "Indonesia", MYS: "Malaysia", SGP: "Singapore",
    THA: "Thailand", VNM: "Vietnam", PHL: "Philippines", TWN: "Taiwan", PAK: "Pakistan",
    BGD: "Bangladesh", KAZ: "Kazakhstan", UZB: "Uzbekistan", TKM: "Turkmenistan",
    AZE: "Azerbaijan", MNG: "Mongolia", MMR: "Myanmar", LAO: "Laos", PNG: "Papua New Guinea",
    CAN: "Canada", MEX: "Mexico", BRA: "Brazil", ARG: "Argentina", CHL: "Chile",
    PER: "Peru", COL: "Colombia", VEN: "Venezuela", ECU: "Ecuador", BOL: "Bolivia",
    TTO: "Trinidad & Tobago", DOM: "Dominican Republic", CUB: "Cuba", JAM: "Jamaica",
    GUY: "Guyana", SUR: "Suriname", ISL: "Iceland", IRL: "Ireland", DNK: "Denmark",
    LTU: "Lithuania", EST: "Estonia", LVA: "Latvia",
  };
  const isoCountry = (code) => ISO3_COUNTRY[String(code || "").toUpperCase()] || String(code || "Global");
  const fmtBblDay = (n) => {
    const v = Number(n);
    if (!Number.isFinite(v) || v <= 0) return "";
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M bbl/d`;
    if (v >= 1_000) return `${Math.round(v / 1_000)}k bbl/d`;
    return `${Math.round(v)} bbl/d`;
  };
  const fmtTonnesYr = (n, unit = "t/yr") => {
    const v = Number(n);
    if (!Number.isFinite(v) || v <= 0) return "";
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)} Mt/yr`;
    if (v >= 1_000) return `${Math.round(v / 1_000)} kt/yr`;
    return `${Math.round(v)} ${unit}`;
  };

  // ── Live Global Operating Refineries, Crackers, Smelters & Chemicals (Climate TRACE v6 + Wikidata, 24h TTL) ──
  let lastGoodRefineries = cachedSnapshots.refineries?.data?.items || [];
  const refineriesSlot = createFeedSlot({
    name: "refineries",
    initial: cachedSnapshots.refineries,
    onSave: saveSnap,
    ttlMs: 24 * 60 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      items: [],
    },
    async load() {
      const sparql = `SELECT ?item ?itemLabel ?coord ?countryLabel (SAMPLE(?opLabel) AS ?operator) WHERE {
        ?item wdt:P31 wd:Q12353044 ; wdt:P625 ?coord .
        FILTER NOT EXISTS { ?item wdt:P576 ?dissolved }
        FILTER NOT EXISTS { ?item wdt:P3999 ?closed }
        OPTIONAL { ?item wdt:P17 ?country }
        OPTIONAL { ?item wdt:P137|wdt:P127 ?op . ?op rdfs:label ?opLabel . FILTER(LANG(?opLabel) = "en") }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
      } GROUP BY ?item ?itemLabel ?coord ?countryLabel LIMIT 320`;

      const [ctOilRes, ctCrackRes, ctAluRes, ctChemRes, wdRes] = await Promise.allSettled([
        fetchClimateTraceSubsector("oil-and-gas-refining", 5_000_000, 9000),
        fetchClimateTraceSubsector("petrochemical-steam-cracking", 2_500_000, 8500),
        fetchClimateTraceSubsector("aluminum", 2_800_000, 8500),
        fetchClimateTraceSubsector("chemicals", 3_200_000, 8500),
        fetchBoundedJSON(
          `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`,
          1_200_000,
          8500,
        ),
      ]);
      const inventoryYear =
        [ctOilRes, ctCrackRes, ctAluRes, ctChemRes]
          .filter((r) => r.status === "fulfilled" && Number.isFinite(r.value?.year))
          .map((r) => r.value.year)
          .sort((a, b) => b - a)[0] || null;

      const parsed = [];
      const seenId = new Set();

      const pushCtAsset = (a, mode) => {
        const coords = a?.Centroid?.Geometry;
        if (!Array.isArray(coords) || coords.length < 2) return;
        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        const name = cleanText(a?.Name || "", 84);
        if (!name || !isValidRealCoord(lat, lon)) return;
        const id = `ct-${mode}:${a.Id}`;
        if (seenId.has(id)) return;
        seenId.add(id);

        const country = isoCountry(a.Country);
        const es = Array.isArray(a.EmissionsSummary) ? a.EmissionsSummary[0] : null;
        const rawCap = Number(es?.Capacity);
        const rawAct = Number(es?.Activity);
        const rawCf = Number(es?.CapacityFactor);
        const rawCo2 = Number(es?.EmissionsQuantity);
        const rawEf = Number(es?.EmissionsFactor);
        const owner = cleanText(
          (Array.isArray(a.Owners) ? a.Owners.find((o) => o?.CompanyName)?.CompanyName : "") || "",
          64,
        );
        const assetType = cleanText(a.AssetType || "", 44);
        const co2eMtYr =
          Number.isFinite(rawCo2) && rawCo2 > 1000
            ? `${(rawCo2 / 1_000_000).toFixed(2)} Mt CO2e/yr`
            : "";

        if (mode === "oil") {
          const capText = fmtBblDay(rawCap) || "Operating Crude Refinery";
          const utilPct =
            Number.isFinite(rawCf) && rawCf > 0
              ? Math.min(100, Math.round((rawCf > 2 ? rawCf / 365 : rawCf) * 100))
              : null;
          const throughput =
            Number.isFinite(rawAct) && rawAct > 1000
              ? `${(rawAct / 1_000_000).toFixed(1)}M bbl/yr`
              : "";
          const isDeep = /deep/i.test(assetType);
          const isMed = /medium/i.test(assetType);
          parsed.push({
            id,
            name,
            shortName: name.replace(/\s+(Oil\s+)?Refinery$/i, "").slice(0, 22),
            category: "oil",
            subCategory: assetType ? `${assetType} Crude Refinery` : "Operating Crude Refinery",
            operator: owner || "Regional Refining Operator",
            country,
            region: country,
            lat: Number(lat.toFixed(5)),
            lon: Number(lon.toFixed(5)),
            capacity: capText,
            capacityNumeric: Number.isFinite(rawCap) && rawCap > 0 ? Math.round(rawCap / 1000) : 50,
            annualThroughput: throughput,
            utilizationPct: utilPct,
            co2eMtYr,
            emissionsIntensity:
              Number.isFinite(rawEf) && rawEf > 0 ? `${rawEf.toFixed(3)} t CO2e/bbl` : "",
            process: assetType
              ? `${assetType} · Crude Distillation & Downstream Conversion`
              : "Atmospheric & Vacuum Crude Distillation",
            inputs: isDeep
              ? ["Heavy / Medium Sour Crude Feedstock", "Hydrogen & Hydrocracking Catalysts"]
              : ["Regional & Seaborne Crude Oil Feedstock"],
            outputs: isDeep
              ? ["ULSD Diesel", "Motor Gasoline", "Jet Fuel / ATF", "Petrochemical Naphtha & Petcoke"]
              : isMed
                ? ["Motor Gasoline", "Diesel / Gasoil", "Jet Fuel", "Fuel Oil"]
                : ["Gasoline & Naphtha", "Diesel / Distillates", "Residual Fuel Oil"],
            globalRole: `Satellite-tracked operating crude oil refinery in ${country}${capText ? ` (${capText})` : ""}${throughput ? ` · ${throughput} annual throughput` : ""}.`,
            symbols: ["BZ=F", "XLE", "XOM", "CVX"],
            flagship: false,
            climateTrace: true,
            source: "Climate TRACE v6 (Satellite-Verified)",
          });
        } else if (mode === "cracker") {
          const capText = fmtTonnesYr(rawCap) ? `${fmtTonnesYr(rawCap)} ethylene` : "Steam Cracker";
          const utilPct =
            Number.isFinite(rawCf) && rawCf > 0
              ? Math.min(100, Math.round((rawCf > 2 ? rawCf / 365 : rawCf) * 100))
              : null;
          const throughput = fmtTonnesYr(rawAct);
          const isGasFeed = /gas|ethane|ngl/i.test(assetType);
          parsed.push({
            id,
            name,
            shortName: name.split(",")[0].slice(0, 22),
            category: "petrochem",
            subCategory: assetType ? `Steam Cracker · ${assetType}` : "Petrochemical Steam Cracker",
            operator: owner || "Petrochemical Operator",
            country,
            region: country,
            lat: Number(lat.toFixed(5)),
            lon: Number(lon.toFixed(5)),
            capacity: capText,
            capacityNumeric: Number.isFinite(rawCap) && rawCap > 0 ? Math.round(rawCap / 10000) : 40,
            annualThroughput: throughput,
            utilizationPct: utilPct,
            co2eMtYr,
            process: assetType
              ? `${assetType} Pyrolysis Steam Cracking`
              : "Hydrocarbon Steam Cracking & Olefins Separation",
            inputs: isGasFeed
              ? ["Ethane & Natural Gas Liquids (NGLs)"]
              : ["Refinery Naphtha, LPG & Ethane Feedstock"],
            outputs: ["Ethylene", "Propylene", "Butadiene & BTX Aromatics", "Polyethylene / Plastics"],
            globalRole: `Operating petrochemical olefins steam cracker in ${country}${capText ? ` (${capText})` : ""}.`,
            symbols: ["DOW", "LYB", "BAS.DE", "XOM"],
            flagship: false,
            climateTrace: true,
            source: "Climate TRACE v6 (Satellite-Verified)",
          });
        } else if (mode === "aluminum") {
          const isAlumina = /refinery|alumina/i.test(assetType) || /alumina/i.test(name);
          const capText = fmtTonnesYr(rawCap)
            ? `${fmtTonnesYr(rawCap)} ${isAlumina ? "alumina" : "aluminum"}`
            : isAlumina
              ? "Alumina Refinery"
              : "Aluminum Smelter";
          const utilPct =
            Number.isFinite(rawCf) && rawCf > 0
              ? Math.min(100, Math.round((rawCf > 2 ? rawCf / 365 : rawCf) * 100))
              : null;
          const throughput = fmtTonnesYr(rawAct);
          parsed.push({
            id,
            name,
            shortName: name.replace(/\s+(Alumina\s+)?(Refinery|Smelter)$/i, "").slice(0, 22),
            category: "metals",
            subCategory: isAlumina ? "Bayer Alumina Refinery" : "Primary Aluminum Smelter",
            operator: owner || "Global Metals Producer",
            country,
            region: country,
            lat: Number(lat.toFixed(5)),
            lon: Number(lon.toFixed(5)),
            capacity: capText,
            capacityNumeric: Number.isFinite(rawCap) && rawCap > 0 ? Math.round(rawCap / 10000) : 35,
            annualThroughput: throughput,
            utilizationPct: utilPct,
            co2eMtYr,
            process: isAlumina
              ? "Bayer Digestion & Calcination Alumina Refining"
              : "Hall-Héroult Electrolytic Aluminum Smelting",
            inputs: isAlumina
              ? ["Bauxite Ore", "Caustic Soda & Process Steam"]
              : ["Smelter-Grade Alumina", "High-Load Electricity & Carbon Anodes"],
            outputs: isAlumina
              ? ["Smelter-Grade Alumina (Al2O3)", "Gallium Co-Product Potential"]
              : ["Primary Aluminum Ingots", "Aerospace, EV & Grid Conductor Alloys"],
            globalRole: `Satellite-tracked ${isAlumina ? "alumina refinery" : "primary aluminum smelter"} in ${country}${capText ? ` (${capText})` : ""}.`,
            symbols: ["AA", "RIO", "CENX", "NHY.OL"],
            flagship: false,
            climateTrace: true,
            source: "Climate TRACE v6 (Satellite-Verified)",
          });
        } else if (mode === "chemicals") {
          const chemKind = cleanText(assetType || "chemical", 28);
          const capText = fmtTonnesYr(rawCap) ? `${fmtTonnesYr(rawCap)} ${chemKind}` : `Industrial ${chemKind}`;
          const utilPct =
            Number.isFinite(rawCf) && rawCf > 0
              ? Math.min(100, Math.round((rawCf > 2 ? rawCf / 365 : rawCf) * 100))
              : null;
          const throughput = fmtTonnesYr(rawAct);
          const isAmmonia = /ammonia/i.test(chemKind) || /ammonia/i.test(name);
          const isMethanol = /methanol/i.test(chemKind) || /methanol/i.test(name);
          parsed.push({
            id,
            name: name.replace(/_/g, " "),
            shortName: name.replace(/_/g, " ").slice(0, 22),
            category: "petrochem",
            subCategory: isAmmonia
              ? "Ammonia & Fertilizer Complex"
              : isMethanol
                ? "Methanol & Syngas Chemical Plant"
                : "Industrial Chemical Complex",
            operator: owner || "Chemical Complex Operator",
            country,
            region: country,
            lat: Number(lat.toFixed(5)),
            lon: Number(lon.toFixed(5)),
            capacity: capText,
            capacityNumeric: Number.isFinite(rawCap) && rawCap > 0 ? Math.round(rawCap / 15000) : 30,
            annualThroughput: throughput,
            utilizationPct: utilPct,
            co2eMtYr,
            process: isAmmonia
              ? "Haber-Bosch Catalytic Ammonia Synthesis"
              : isMethanol
                ? "Steam Reforming / Coal-to-Methanol Synthesis"
                : `Industrial ${chemKind} Chemical Processing`,
            inputs: isAmmonia
              ? ["Natural Gas / Coal Syngas", "Atmospheric Nitrogen"]
              : ["Natural Gas / Coal Syngas Feedstock"],
            outputs: isAmmonia
              ? ["Anhydrous Ammonia", "Urea & Nitrogen Fertilizers", "Marine Fuel Feed"]
              : isMethanol
                ? ["Industrial Methanol", "Methanol-to-Olefins (MTO) & Marine Fuel"]
                : ["Base Industrial Chemicals & Intermediates"],
            globalRole: `Major ${chemKind} production complex in ${country}${capText ? ` (${capText})` : ""}.`,
            symbols: isAmmonia ? ["CF", "NTR", "YAR.OL"] : ["MEOH", "DOW", "BAS.DE"],
            flagship: false,
            climateTrace: true,
            source: "Climate TRACE v6 (Satellite-Verified)",
          });
        }
      };

      if (ctOilRes.status === "fulfilled" && Array.isArray(ctOilRes.value?.assets)) {
        for (const a of ctOilRes.value.assets) pushCtAsset(a, "oil");
      }
      if (ctCrackRes.status === "fulfilled" && Array.isArray(ctCrackRes.value?.assets)) {
        for (const a of ctCrackRes.value.assets) pushCtAsset(a, "cracker");
      }
      if (ctAluRes.status === "fulfilled" && Array.isArray(ctAluRes.value?.assets)) {
        for (const a of ctAluRes.value.assets) pushCtAsset(a, "aluminum");
      }
      if (ctChemRes.status === "fulfilled" && Array.isArray(ctChemRes.value?.assets)) {
        for (const a of ctChemRes.value.assets) pushCtAsset(a, "chemicals");
      }

      if (wdRes.status === "fulfilled" && Array.isArray(wdRes.value?.results?.bindings)) {
        for (const b of wdRes.value.results.bindings) {
          const uri = b?.item?.value || "";
          const qid = uri.split("/").pop();
          const name = cleanText(b?.itemLabel?.value || "", 80);
          const id = `wd-ref:${qid}`;
          if (!qid || !name || /^Q\d+$/.test(name) || seenId.has(id)) continue;
          const m = String(b?.coord?.value || "").match(/Point\(([-\d.]+)\s+([-\d.]+)\)/i);
          if (!m) continue;
          const lon = Number(m[1]);
          const lat = Number(m[2]);
          if (!isValidRealCoord(lat, lon)) continue;
          seenId.add(id);
          const country = cleanText(b?.countryLabel?.value || "", 40);
          const operator = cleanText(b?.operator?.value || "", 60);
          parsed.push({
            id,
            name,
            shortName: name.replace(/\s+Oil\s+Refinery$/i, "").slice(0, 22),
            category: "oil",
            subCategory: "Operating Crude Refinery (Wikidata Registry)",
            operator: operator || "Regional Refining Operator",
            country: country || "Global",
            region: country || "Global",
            lat: Number(lat.toFixed(5)),
            lon: Number(lon.toFixed(5)),
            capacity: "Regional Refinery",
            capacityNumeric: 60,
            process: "Atmospheric & Vacuum Crude Distillation / Downstream Fuels",
            inputs: ["Regional & Seaborne Crude Oil Feedstock"],
            outputs: ["Motor Gasoline", "Diesel / Gasoil", "Jet Fuel / Heating Oil & Bitumen"],
            globalRole: `Registered operating crude oil refinery in ${country || "global refining network"} (Wikidata ${qid}).`,
            symbols: ["BZ=F", "XLE"],
            url: safeLink(`https://www.wikidata.org/wiki/${qid}`),
            flagship: false,
            climateTrace: false,
            source: "Wikidata Global Registry",
          });
        }
      }

      if (parsed.length > 0) lastGoodRefineries = parsed;
      return {
        status: lastGoodRefineries.length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        inventoryYear,
        items: lastGoodRefineries,
      };
    },
  });

  // ── Live Global Operating Critical Mineral Mines (Climate TRACE v6 Copper, Bauxite & Iron Ore, 24h TTL) ──
  let lastGoodMines = cachedSnapshots.mining?.data?.items || [];
  const miningSlot = createFeedSlot({
    name: "mining",
    initial: cachedSnapshots.mining,
    onSave: saveSnap,
    ttlMs: 24 * 60 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      items: [],
    },
    async load() {
      const [cuRes, bxRes, feRes] = await Promise.allSettled([
        fetchClimateTraceSubsector("copper-mining", 5_500_000, 9000),
        fetchClimateTraceSubsector("bauxite-mining", 2_500_000, 8500),
        fetchClimateTraceSubsector("iron-mining", 5_000_000, 9000),
      ]);
      const inventoryYear =
        [cuRes, bxRes, feRes]
          .filter((r) => r.status === "fulfilled" && Number.isFinite(r.value?.year))
          .map((r) => r.value.year)
          .sort((a, b) => b - a)[0] || null;

      const parsed = [];
      const seen = new Set();

      const parseMine = (a, mode) => {
        const coords = a?.Centroid?.Geometry;
        if (!Array.isArray(coords) || coords.length < 2) return null;
        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        const name = cleanText(a?.Name || "", 80);
        if (!name || !isValidRealCoord(lat, lon)) return null;
        const id = `ct-${mode}:${a.Id}`;
        if (seen.has(id)) return null;
        seen.add(id);

        const country = isoCountry(a.Country);
        const es = Array.isArray(a.EmissionsSummary) ? a.EmissionsSummary[0] : null;
        const rawAct = Number(es?.Activity);
        const rawCo2 = Number(es?.EmissionsQuantity);
        const owner = cleanText(
          (Array.isArray(a.Owners) ? a.Owners.find((o) => o?.CompanyName)?.CompanyName : "") || "",
          64,
        );
        const oreText = fmtTonnesYr(rawAct) ? `${fmtTonnesYr(rawAct)} ore` : "Operating Mine";
        const co2eMtYr =
          Number.isFinite(rawCo2) && rawCo2 > 1000
            ? `${(rawCo2 / 1_000_000).toFixed(2)} Mt CO2e/yr`
            : "";

        if (mode === "copper") {
          return {
            id,
            name,
            shortName: name.replace(/\s+(Copper\s+)?(Mine|Complex|Operation)$/i, "").slice(0, 22),
            category: "copper",
            subType: "Operating Copper Mine (Climate TRACE)",
            operator: owner || "Mining Operator",
            country,
            region: country,
            lat: Number(lat.toFixed(5)),
            lon: Number(lon.toFixed(5)),
            nodeSpec: "Open-Pit / Underground Copper Extraction",
            capacity: oreText,
            activityNumeric: Number.isFinite(rawAct) ? rawAct : 0,
            co2eMtYr,
            inputs: ["Copper Porphyry / Sulfide Orebody", "Mining Power & Water"],
            outputs: ["Copper Concentrate / SX-EW Cathodes (AI Grids, EVs & Electrification)"],
            symbols: ["COPX", "FCX", "SCCO", "BHP"],
            summary: `Satellite-tracked operating copper mine in ${country}${oreText ? ` (${oreText} annual extraction)` : ""}.`,
            flagship: false,
            climateTrace: true,
            source: "Climate TRACE v6 (Satellite-Verified)",
          };
        }
        if (mode === "bauxite") {
          return {
            id,
            name,
            shortName: name.replace(/\s+(Bauxite\s+)?Mine$/i, "").slice(0, 22),
            category: "bauxite_iron",
            subType: "Operating Bauxite Mine (Aluminum / Gallium Ore)",
            operator: owner || "Bauxite Mining Operator",
            country,
            region: country,
            lat: Number(lat.toFixed(5)),
            lon: Number(lon.toFixed(5)),
            nodeSpec: "Lateritic Bauxite Extraction",
            capacity: oreText,
            activityNumeric: Number.isFinite(rawAct) ? rawAct : 0,
            co2eMtYr,
            inputs: ["Surface Bauxite Laterite Deposit"],
            outputs: ["Metallurgical Bauxite -> Alumina, Primary Aluminum & Gallium"],
            symbols: ["AA", "RIO", "2600.HK"],
            summary: `Satellite-tracked operating bauxite mine in ${country}${oreText ? ` (${oreText} annual output)` : ""}.`,
            flagship: false,
            climateTrace: true,
            source: "Climate TRACE v6 (Satellite-Verified)",
          };
        }
        return {
          id,
          name,
          shortName: name.replace(/\s+(Iron\s+Ore\s+)?Mine$/i, "").slice(0, 22),
          category: "bauxite_iron",
          subType: "Major Iron Ore Mine (Climate TRACE)",
          operator: owner || "Iron Ore Producer",
          country,
          region: country,
          lat: Number(lat.toFixed(5)),
          lon: Number(lon.toFixed(5)),
          nodeSpec: "Large-Scale Hematite / Magnetite Extraction",
          capacity: oreText,
          activityNumeric: Number.isFinite(rawAct) ? rawAct : 0,
          co2eMtYr,
          inputs: ["Iron Ore Deposit & Heavy-Haul Rail/Port"],
          outputs: ["Seaborne & Domestic Iron Ore Fines / Pellets for Steelmaking"],
          symbols: ["BHP", "RIO", "VALE"],
          summary: `Major satellite-tracked iron ore mine in ${country}${oreText ? ` (${oreText} annual extraction)` : ""}.`,
          flagship: false,
          climateTrace: true,
          source: "Climate TRACE v6 (Satellite-Verified)",
        };
      };

      if (cuRes.status === "fulfilled" && Array.isArray(cuRes.value?.assets)) {
        for (const a of cuRes.value.assets) {
          const item = parseMine(a, "copper");
          if (item) parsed.push(item);
        }
      }
      if (bxRes.status === "fulfilled" && Array.isArray(bxRes.value?.assets)) {
        for (const a of bxRes.value.assets) {
          const item = parseMine(a, "bauxite");
          if (item) parsed.push(item);
        }
      }
      if (feRes.status === "fulfilled" && Array.isArray(feRes.value?.assets)) {
        const irons = [];
        for (const a of feRes.value.assets) {
          const item = parseMine(a, "iron");
          if (item) irons.push(item);
        }
        irons.sort((a, b) => (b.activityNumeric || 0) - (a.activityNumeric || 0));
        parsed.push(...irons.slice(0, 260));
      }

      if (parsed.length > 0) lastGoodMines = parsed;
      return {
        status: lastGoodMines.length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        inventoryYear,
        items: lastGoodMines,
      };
    },
  });

  // ── Live Official Macro & Central Bank Release Calendar (12h TTL) ──────────
  let lastGoodCalendar = cachedSnapshots.macroCalendar?.data?.dates || {};
  const macroCalendarSlot = createFeedSlot({
    name: "macroCalendar",
    initial: cachedSnapshots.macroCalendar,
    onSave: saveSnap,
    ttlMs: 12 * 60 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      dates: lastGoodCalendar,
      liveSources: [],
    },
    async load() {
      const [fomcR, cpiR, nfpR, ecbR, boeR, bojR] = await Promise.allSettled([
        fetchBoundedText("https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", 450_000, 5500),
        fetchBoundedText("https://www.bls.gov/schedule/news_release/cpi.htm", 350_000, 5500),
        fetchBoundedText("https://www.bls.gov/schedule/news_release/empsit.htm", 350_000, 5500),
        fetchBoundedText("https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html", 450_000, 5500),
        fetchBoundedText("https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates", 350_000, 5500),
        fetchBoundedText("https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm", 350_000, 5500),
      ]);
      const parsed = {
        fomc: fomcR.status === "fulfilled" ? parseFomcCalendarHtml(fomcR.value) : [],
        cpi: cpiR.status === "fulfilled" ? parseBlsScheduleHtml(cpiR.value) : [],
        nfp: nfpR.status === "fulfilled" ? parseBlsScheduleHtml(nfpR.value) : [],
        ecb: ecbR.status === "fulfilled" ? parseEcbCalendarHtml(ecbR.value) : [],
        boe: boeR.status === "fulfilled" ? parseBoeMpcHtml(boeR.value) : [],
        boj: bojR.status === "fulfilled" ? parseBojScheduleHtml(bojR.value) : [],
      };
      const merged = { ...lastGoodCalendar };
      const liveSources = [];
      for (const [k, list] of Object.entries(parsed)) {
        if (list.length > 0) {
          merged[k] = list;
          liveSources.push(k);
        }
      }
      if (liveSources.length > 0) lastGoodCalendar = merged;
      const hasAny = Object.values(merged).some((arr) => Array.isArray(arr) && arr.length > 0);
      return {
        status: hasAny ? "live" : "offline",
        checkedAt: Date.now(),
        dates: merged,
        liveSources,
      };
    },
  });

  // ── Tier-1 Real-Time SEC EDGAR 8-K Material Disclosures Slot ──────────────
  const sec8kSlot = createFeedSlot({
    name: "sec8k",
    initial: cachedSnapshots.sec8k,
    onSave: saveSnap,
    ttlMs: 12 * 60 * 1000,
    fallback: {
      status: enabled ? "offline" : "disabled",
      checkedAt: 0,
      items: [],
    },
    async load() {
      const today = new Date().toISOString().slice(0, 10);
      const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
      const data = await fetchBoundedJSON(
        `https://efts.sec.gov/LATEST/search-index?forms=8-K&dateRange=custom&startdt=${weekAgo}&enddt=${today}`,
        700_000,
        5500,
      );
      const hits = Array.isArray(data?.hits?.hits) ? data.hits.hits : [];
      const items = [];
      for (const [idx, hit] of hits.slice(0, 14).entries()) {
        const src = hit?._source;
        if (!src) continue;
        const display = cleanText(src.display_names?.[0] || "US Issuer", 110);
        const tickerMatch = display.match(/\(([A-Z]{1,5})(?:,|\))/);
        const symbol = tickerMatch ? tickerMatch[1] : null;
        const state = String(src.biz_states?.[0] || "NY").toUpperCase();
        const coords = US_STATE_COORDS[state] || [40.71, -74.01];
        const cik = String(src.ciks?.[0] || "").replace(/^0+/, "");
        const adsh = String(src.adsh || "").replace(/-/g, "");
        const url =
          cik && adsh
            ? `https://www.sec.gov/Archives/edgar/data/${cik}/${adsh}/${src.adsh}-index.htm`
            : "https://www.sec.gov/edgar/searchedgar/companysearch";
        items.push({
          id: `sec8k:${src.adsh || idx}`,
          type: "sec-8k",
          intType: "FININT",
          subType: `SEC EDGAR · Form ${cleanText(src.form || "8-K", 12)}`,
          symbol,
          name: symbol ? `${symbol} · SEC 8-K Material Filing` : `${display.slice(0, 48)} · 8-K`,
          shortName: symbol ? `${symbol} 8-K` : "SEC 8-K",
          headline: `${display} filed Form ${src.form || "8-K"} (${src.file_date || today})`,
          summary: `Official SEC EDGAR current report${src.biz_locations?.[0] ? ` · ${src.biz_locations[0]}` : ""}.`,
          lat: coords[0],
          lon: coords[1],
          severity: "normal",
          publishedAt: Date.parse(src.file_date) || Date.now(),
          url: safeLink(url),
          provenance: "SEC EDGAR",
        });
      }
      return {
        status: items.length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        items: items.slice(0, 10),
      };
    },
  });

  // Live Real-Time Global Conflicts Intelligence (Hardened v4):
  // - Authoritative registries: Live Wikipedia UCDP/ACLED global allowlist + UN OCHA ReliefWeb + optional UCDP GED API
  // - GDELT 2.0 quarantined strictly to curated active war / armed_conflict theaters (zero global NLP false positives!)
  // - Multi-wire publisher-domain quorum (>=2 independent domains OR registry allowlist) for unmatched kinetic RSS reports
  // - High-precision city gazetteer geocoding + canonical cross-attribute normalizers + optional cached semantic verifier
  // - Strictly separates verified kinetic warfare / armed conflicts from civil unrest / political turmoil
  const conflictsSlot = createFeedSlot({
    name: "conflicts",
    ttlMs: 5 * 60_000,
    initial: initialConflictsSnap,
    onSave: saveSnap,
    fallback: {
      status: "offline",
      checkedAt: 0,
      events: [],
      civilUnrestEvents: [],
      dispatchesByTheater: {},
      emergingTheaters: [],
      wikiStatsByTheater: {},
      wikiRegistryByIso: {},
      meta: {
        schemaVersion: CONFLICT_CLASSIFIER_VERSION,
        gdeltCount: 0,
        ucdpCount: 0,
        reliefWebCount: 0,
        wireCount: 0,
        activeWires: 0,
        wikiCount: 0,
        registryCountriesCount: 0,
        emergingCount: 0,
        unrestCount: 0,
        filteredNonConflictCount: 0,
        uncorroboratedDroppedCount: 0,
        semanticVerifierActive: conflictVerifier.isConfigured(),
        semanticDroppedCount: 0,
        totalEvents: 0,
        updatedAt: 0,
      },
    },
    async load() {
      const events = [];
      const civilUnrestEvents = [];
      const dispatchesByTheater = {};
      let wikiStatsByTheater = {};
      let wikiRegistryByIso = {};
      let wikiTotalConflicts = 0;
      const seenKeys = new Set();
      let gdeltCount = 0;
      let ucdpCount = 0;
      let reliefWebCount = 0;
      let wireCount = 0;
      let activeWires = 0;
      let filteredNonConflictCount = 0;
      let uncorroboratedDroppedCount = 0;
      let semanticDroppedCount = 0;

      const pushTheaterDispatch = (theaterId, item) => {
        if (!theaterId) return;
        const arr = (dispatchesByTheater[theaterId] ||= []);
        if (arr.length < 14) arr.push(item);
      };

      // 1. Live Wikipedia "List of ongoing armed conflicts" (promoted to global UCDP/ACLED registry allowlist)
      const wikiTask = (async () => {
        try {
          const data = await fetchBoundedJSON(
            "https://en.wikipedia.org/w/api.php?action=parse&page=List_of_ongoing_armed_conflicts&prop=wikitext&format=json&origin=*",
            380_000,
            6500,
          );
          const text = String(data?.parse?.wikitext?.["*"] || "");
          if (!text) return;
          const parsed = parseWikiOngoingConflicts(text);
          wikiStatsByTheater = parsed.wikiStatsByTheater;
          wikiRegistryByIso = parsed.wikiRegistryByIso;
          wikiTotalConflicts = parsed.totalConflictsCount;
        } catch {
          // Wikipedia optional enrichment
        }
      })();

      // 1b. Optional Authoritative UCDP GED API (circuit-isolated; activates only when UCDP_ACCESS_TOKEN is configured)
      const ucdpTask = (async () => {
        const token = String(process.env.UCDP_ACCESS_TOKEN || "").trim();
        if (!token) return;
        try {
          const res = await fetcher(
            "https://ucdpapi.pcr.uu.se/api/gedevents/25.1?pagesize=35&page=0",
            {
              headers: {
                Accept: "application/json",
                "User-Agent": UA,
                "x-ucdp-access-token": token,
              },
              signal: AbortSignal.timeout(5500),
            },
          );
          if (!res.ok) return;
          const json = await res.json();
          const parsed = parseUcdpEventsPayload(json, { maxEvents: 35 });
          for (const evt of parsed) {
            if (seenKeys.has(evt.id)) continue;
            seenKeys.add(evt.id);
            events.push(evt);
            ucdpCount++;
            if (evt.theaterId) {
              pushTheaterDispatch(evt.theaterId, {
                title: evt.headline,
                publisher: "UCDP GED",
                url: evt.url,
                publishedAt: evt.publishedAt,
                kind: evt.conflictKind,
                eventCategory: evt.eventCategory,
                severity: evt.severity,
              });
            }
          }
        } catch {
          // UCDP optional enrichment
        }
      })();

      // 1c. Optional Authoritative UN OCHA ReliefWeb v2 API (activates when RELIEFWEB_APPNAME is configured)
      const reliefWebTask = (async () => {
        const appname = String(process.env.RELIEFWEB_APPNAME || "").trim();
        if (!appname) return;
        try {
          const data = await fetchBoundedJSON(
            `https://api.reliefweb.int/v2/reports?appname=${encodeURIComponent(appname)}&limit=25&preset=latest&fields[include][]=title&fields[include][]=url&fields[include][]=date.created&fields[include][]=primary_country.name`,
            450_000,
            5200,
          );
          const parsed = parseReliefWebReportsPayload(data, { maxEvents: 15 });
          for (const evt of parsed) {
            const fp = titleFingerprint(evt.headline);
            if (fp && seenKeys.has(`wire:${fp}`)) continue;
            if (fp) seenKeys.add(`wire:${fp}`);
            events.push(evt);
            reliefWebCount++;
            if (evt.theaterId) {
              pushTheaterDispatch(evt.theaterId, {
                title: evt.headline,
                publisher: "UN OCHA ReliefWeb",
                url: evt.url,
                publishedAt: evt.publishedAt,
                kind: evt.conflictKind,
                eventCategory: evt.eventCategory,
                severity: evt.severity,
              });
            }
          }
        } catch {
          // ReliefWeb v2 optional enrichment
        }
      })();

      // 2. Live GDELT 2.0 15-Minute Global Events Export (QUARANTINED to curated active war/insurgency theaters only!)
      const gdeltTask = (async () => {
        try {
          const manifest = await fetchBoundedText(
            "https://data.gdeltproject.org/gdeltv2/lastupdate.txt",
            8192,
            4000,
          );
          const exportLine = manifest
            .split(/\r?\n/)
            .map((l) => l.trim().split(/\s+/))
            .find((parts) => parts[2]?.endsWith(".export.CSV.zip"));
          const zipUrl = exportLine?.[2]?.replace(/^http:\/\//i, "https://");
          if (!zipUrl) return;
          const zipBuf = await fetchBoundedBuffer(zipUrl, 900_000, 5500);
          const csvBuf = extractSingleZipEntry(zipBuf);
          if (!csvBuf) return;
          const lines = csvBuf.toString("utf8").split(/\r?\n/);
          const candidates = [];
          for (const line of lines) {
            if (!line) continue;
            const cols = line.split("\t");
            const evaluated = evaluateGdeltRow(cols, {
              cleanTextFn: cleanText,
              safeLinkFn: safeLink,
              curatedActiveOnly: true,
            });
            if (!evaluated) continue;
            candidates.push(evaluated);
          }
          candidates.sort((a, b) => b.score - a.score);
          for (const c of candidates) {
            const locKey = `gd:${Math.round(c.lat * 2)}:${Math.round(c.lon * 2)}:${c.baseCode}`;
            if (seenKeys.has(locKey)) continue;
            seenKeys.add(locKey);
            const urlKey = `gdurl:${c.url}`;
            if (seenKeys.has(urlKey)) continue;
            seenKeys.add(urlKey);
            const actorStr =
              c.actor1 && c.actor2
                ? `${c.actor1} vs ${c.actor2}`
                : c.actor1 || c.actor2 || "Armed Forces";
            const headline = `${c.meta.label}: ${actorStr} near ${c.place}`;
            const evt = normalizeConflictEvent(
              {
                id: c.id,
                type: "conflict-event",
                eventCategory: c.eventCategory,
                conflictDomain: c.conflictDomain,
                conflictKind: c.meta.kind,
                subType: `GDELT 2.0 · ${c.meta.label}`,
                verificationBasis: `GDELT CAMEO-${c.eventCode} · ${c.numSources} src · ${c.theater.shortName}`,
                verificationTier: c.verificationTier,
                corroboratingSources: c.corroboratingSources,
                attributionSource: c.attributionSource,
                geoPrecision: c.geoPrecision,
                theaterId: c.theater?.id || null,
                theaterName: c.theater?.shortName || null,
                involvedNations: c.involvedNations,
                name: c.place,
                shortName: c.place.split(",")[0].slice(0, 22),
                headline,
                summary: `Verified GDELT CAMEO-${c.eventCode} kinetic signal (${c.numSources} source${c.numSources === 1 ? "" : "s"}, ${c.mentions} mentions, Goldstein ${c.goldstein.toFixed(1)}) · Linked to ${c.theater.name}.`,
                lat: c.lat,
                lon: c.lon,
                severity: c.eventCategory === "flashpoint_activity" ? "elevated" : c.meta.severity,
                mentions: c.mentions,
                numSources: c.numSources,
                goldstein: c.goldstein,
                publishedAt: Date.now(),
                url: c.url,
                provenance: "GDELT 2.0 Verified",
              },
              { theater: c.theater },
            );
            events.push(evt);
            gdeltCount++;
            if (c.theater) {
              pushTheaterDispatch(c.theater.id, {
                title: headline,
                publisher: "GDELT 2.0",
                url: c.url,
                publishedAt: evt.publishedAt,
                kind: c.meta.kind,
                eventCategory: evt.eventCategory,
                severity: evt.severity,
              });
            }
            if (gdeltCount >= 45) break;
          }
        } catch {
          // GDELT degraded — live security wires still populate real-time events
        }
      })();

      // 3. Live Dedicated Conflict & Regional Security OSINT Wires (17 verified real-time feeds incl. UN OCHA ReliefWeb)
      const wireTasks = CONFLICT_RSS_WIRES.map(async (wire) => {
        try {
          const xml = await fetchBoundedText(wire.url, 950_000, 5600);
          const parsed = parseRssItems(xml, wire.label, wire.priority);
          if (parsed.length > 0) activeWires++;
          return { wire, items: parsed };
        } catch {
          return { wire, items: [] };
        }
      });

      const [, , , , ...wireResults] = await Promise.all([
        wikiTask,
        ucdpTask,
        reliefWebTask,
        gdeltTask,
        ...wireTasks,
      ]);

      const wireItems = [];
      for (const { items } of wireResults) {
        for (const it of items) {
          const fp = titleFingerprint(it.title);
          if (fp && seenKeys.has(`wire:${fp}`)) continue;
          if (fp) seenKeys.add(`wire:${fp}`);
          wireItems.push(it);
        }
      }
      wireItems.sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));

      // Collect unmatched verified-kinetic RSS candidates for multi-wire domain quorum & optional semantic verification
      const unmatchedCandidates = [];
      const unmatchedByNation = new Map();
      const nowMs = Date.now();
      const seventyTwoHoursMs = 72 * 3_600_000;
      let semanticChecksUsed = 0;

      const pushCivilUnrest = (it, nations, titleGeo, geo, idx) => {
        if (civilUnrestEvents.length >= 30) return;
        const siteGeo = geocodeConflictSite(`${it.title} ${it.summary}`, null);
        const baseLat = siteGeo?.lat ?? titleGeo?.lat ?? nations[0]?.lat ?? geo?.lat ?? null;
        const baseLon = siteGeo?.lon ?? titleGeo?.lon ?? nations[0]?.lon ?? geo?.lon ?? null;
        const fpKey = titleFingerprint(it.title).slice(0, 28) || String(idx);
        civilUnrestEvents.push(
          normalizeConflictEvent({
            id: `unrest:${fpKey}`,
            type: "civil-unrest",
            eventCategory: "civil_unrest",
            conflictDomain: "civil_unrest",
            conflictKind: "civil_unrest",
            subType: `${it.publisher} · Civil Unrest / Protest (Non-War)`,
            verificationBasis: "Separated Civil Unrest / Political Turmoil (Non-War)",
            verificationTier: "single_wire",
            attributionSource: "live_osint",
            geoPrecision: siteGeo ? "exact_site" : "country_centroid",
            name: siteGeo?.place || nations[0]?.name || titleGeo?.place || geo?.place || "Internal Unrest",
            shortName: (siteGeo?.place || nations[0]?.name || "Civil Unrest").slice(0, 22),
            headline: it.title,
            summary: it.summary || `${it.publisher} internal unrest report (non-war).`,
            lat: isValidRealCoord(baseLat, baseLon) ? Number(baseLat.toFixed(5)) : null,
            lon: isValidRealCoord(baseLat, baseLon) ? Number(baseLon.toFixed(5)) : null,
            involvedNations: nations,
            severity: "normal",
            publishedAt: it.publishedAt || nowMs,
            url: it.url,
            provenance: it.publisher,
          }),
        );
      };

      for (const [idx, it] of wireItems.entries()) {
        const titleGeo = geocodeHeadlineText(it.title);
        const geo = titleGeo || geocodeHeadlineText(it.summary);
        // Never pass coarse supply-chain hub coords (e.g. "Russian" -> Vladivostok Kozmino) as a geo veto for RSS text!
        const cls = classifyConflictDispatch({
          title: it.title,
          summary: it.summary,
          url: it.url,
          publisher: it.publisher,
        });

        if (cls.verdict === "non_conflict") {
          filteredNonConflictCount++;
          continue;
        }

        // Separate internal civil unrest / protests / riots cleanly from actual wars & armed conflicts!
        if (cls.verdict === "civil_unrest") {
          pushCivilUnrest(it, cls.nations || [], titleGeo, geo, idx);
          continue;
        }

        // Verified armed conflict or flashpoint military dispatch
        const theater = cls.theater || null;
        const mentionedNations = extractMentionedNations(it.title, 3);
        const fallbackNations = mentionedNations.length
          ? mentionedNations
          : extractMentionedNations(it.summary, 2);
        const primaryNation = fallbackNations[0] || null;
        if (!theater && !geo && !primaryNation) continue;

        // Honest high-precision geocoding:
        // - exact_site ONLY when an actual city/site from CONFLICT_CITY_GAZETTEER matches!
        // - theater_area for theater-wide reports without a named city (never snap Ukraine/ISW reports to Moscow!)
        // - country_centroid for country-only reports outside curated theaters
        const siteGeo = geocodeConflictSite(`${it.title} ${it.summary}`, theater);
        let baseLat;
        let baseLon;
        let geoPrecision;
        let resolvedPlace;

        if (siteGeo && (!theater || haversineKm(siteGeo, theater) <= 2200)) {
          baseLat = siteGeo.lat;
          baseLon = siteGeo.lon;
          geoPrecision = "exact_site";
          resolvedPlace = siteGeo.place;
        } else if (theater) {
          baseLat = theater.lat;
          baseLon = theater.lon;
          geoPrecision = "theater_area";
          resolvedPlace = theater.shortName;
        } else {
          baseLat = primaryNation?.lat ?? titleGeo?.lat ?? geo?.lat;
          baseLon = primaryNation?.lon ?? titleGeo?.lon ?? geo?.lon;
          geoPrecision = "country_centroid";
          resolvedPlace = primaryNation?.name || titleGeo?.place || geo?.place || "";
        }

        if (!isValidRealCoord(baseLat, baseLon)) continue;
        const lat = Number(baseLat.toFixed(5));
        const lon = Number(baseLon.toFixed(5));

        // Optional cached semantic verification on borderline/unmatched global dispatches (fail-closed!)
        let semanticResult = null;
        if (
          !theater &&
          conflictVerifier.isConfigured() &&
          semanticChecksUsed < conflictVerifier.maxPerCycle
        ) {
          semanticChecksUsed++;
          semanticResult = await conflictVerifier.verifyDispatch(
            {
              title: it.title,
              summary: it.summary,
              publisher: it.publisher,
              url: it.url,
            },
            titleFingerprint(it.title),
          );
          if (semanticResult.decision === "reject") {
            filteredNonConflictCount++;
            semanticDroppedCount++;
            continue;
          }
          if (semanticResult.decision === "civil_unrest") {
            const unrestNations = fallbackNations.map((n) => ({
              iso: n.iso,
              name: n.name,
              role: "mentioned",
              detail: "Domestic Civil Unrest / Political Turmoil (Non-War)",
              lat: n.lat,
              lon: n.lon,
            }));
            pushCivilUnrest(it, unrestNations, titleGeo, geo, idx);
            continue;
          }
          if (semanticResult.geoPrecision) {
            geoPrecision = semanticResult.geoPrecision;
          }
        }

        // NEVER assign "belligerent" ("Combatant") to unmatched live wire mentions!
        const eventInvolved = theater
          ? theater.involvedNations
          : fallbackNations.map((n) => ({
              iso: n.iso,
              name: n.name,
              role: "mentioned",
              detail: "Reported Location (Live OSINT — Unverified State Role)",
              lat: n.lat,
              lon: n.lon,
            }));

        const isRegistryPub = it.publisher === "UN OCHA ReliefWeb" || it.publisher === "UN Peace & Security";
        const fpKey = titleFingerprint(it.title).slice(0, 30) || String(idx);
        const evt = normalizeConflictEvent(
          {
            id: `cwire:${fpKey}`,
            type: "conflict-event",
            eventCategory: cls.eventCategory,
            conflictDomain: semanticResult?.conflictDomain || theater?.conflictDomain || "emerging_crisis",
            conflictKind: cls.conflictKind,
            subType: `${it.publisher} · ${cls.label}`,
            verificationBasis: semanticResult?.semanticVerified
              ? `${cls.verificationBasis} · Semantic Verified (${Math.round(semanticResult.confidence * 100)}%)`
              : cls.verificationBasis,
            verificationTier: isRegistryPub ? "registry_verified" : "single_wire",
            corroboratingSources: isRegistryPub ? 2 : 1,
            attributionSource: theater ? "curated" : isRegistryPub ? "registry" : "live_osint",
            registryVerified: isRegistryPub,
            geoPrecision,
            theaterId: theater?.id || null,
            theaterName:
              theater?.shortName ||
              (primaryNation ? `${primaryNation.name} Security Alert` : geo?.place || null),
            involvedNations: eventInvolved,
            name: theater
              ? `${resolvedPlace && resolvedPlace !== theater.shortName ? `${resolvedPlace} · ` : `${theater.shortName} · `}${cls.label}`
              : resolvedPlace || primaryNation?.name || geo?.place,
            shortName: (resolvedPlace || theater?.shortName || primaryNation?.name || "Security Alert").slice(0, 22),
            headline: it.title,
            summary: it.summary || `${it.publisher} verified kinetic dispatch.`,
            lat,
            lon,
            severity: cls.severity,
            publishedAt: it.publishedAt || nowMs,
            url: it.url,
            provenance: it.publisher,
          },
          { theater },
        );

        if (theater) {
          events.push(evt);
          wireCount++;
          pushTheaterDispatch(theater.id, {
            title: it.title,
            publisher: it.publisher,
            url: it.url,
            publishedAt: evt.publishedAt,
            kind: cls.conflictKind,
            eventCategory: evt.eventCategory,
            severity: evt.severity,
          });
        } else if (primaryNation && cls.isKinetic && evt.eventCategory === "armed_conflict") {
          // Hold unmatched global kinetic dispatches until multi-wire domain quorum / registry check passes!
          unmatchedCandidates.push({
            event: evt,
            item: it,
            cls,
            primaryNation,
            fallbackNations,
          });
        } else {
          uncorroboratedDroppedCount++;
        }
        if (wireCount >= 95) break;
      }

      // Apply Multi-Wire Publisher-Domain Quorum + Live Wikipedia UCDP/ACLED Registry Allowlist
      // to all unmatched global kinetic reports (drops single-wire noise in non-registry countries!)
      const { promoted: promotedUnmatched, droppedSingleWireCount } = clusterUnmatchedKineticEvents(
        unmatchedCandidates,
        wikiRegistryByIso,
      );
      uncorroboratedDroppedCount += droppedSingleWireCount;

      for (const entry of promotedUnmatched) {
        const { event: evt, item: it, cls, primaryNation, fallbackNations } = entry;
        events.push(evt);
        wireCount++;
        if (nowMs - evt.publishedAt <= seventyTwoHoursMs) {
          const bucket = unmatchedByNation.get(primaryNation.iso) || {
            nation: primaryNation,
            coNations: new Map(),
            publishers: new Set(),
            dispatches: [],
            eventRefs: [],
            registryEntry: entry.registryEntry || null,
          };
          for (const co of fallbackNations.slice(1)) {
            bucket.coNations.set(co.iso, co);
          }
          bucket.publishers.add(it.publisher);
          bucket.dispatches.push({
            title: it.title,
            publisher: it.publisher,
            url: it.url,
            publishedAt: evt.publishedAt,
            kind: cls.conflictKind,
            eventCategory: evt.eventCategory,
            severity: evt.severity,
          });
          bucket.eventRefs.push(evt);
          unmatchedByNation.set(primaryNation.iso, bucket);
        }
        if (wireCount >= 110) break;
      }

      // Upgrade curated theater events that have 2+ corroborating publishers inside the same theater
      const publishersByTheater = new Map();
      for (const [tid, list] of Object.entries(dispatchesByTheater)) {
        publishersByTheater.set(tid, new Set(list.map((d) => d.publisher).filter(Boolean)).size);
      }
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.theaterId && ev.verificationTier === "single_wire") {
          const pubs = publishersByTheater.get(ev.theaterId) || 1;
          if (pubs >= 2) {
            events[i] = {
              ...ev,
              verificationTier: "multi_wire",
              corroboratingSources: Math.max(ev.corroboratingSources || 1, pubs),
            };
          }
        }
      }

      // Strictly gated live emerging armed-crisis zones:
      // Require >= 3 verified kinetic dispatches AND >= 2 independent publishers AND >= 2 distinct incidents
      // within 72h, and NEVER label nations "belligerent" ("Combatant") automatically!
      const emergingTheaters = [];
      for (const bucket of unmatchedByNation.values()) {
        if (bucket.dispatches.length < 3) continue;
        if (bucket.publishers.size < 2) continue;
        if (countDistinctIncidents(bucket.dispatches) < 2) continue;
        const n = bucket.nation;
        const regEntry = bucket.registryEntry || wikiRegistryByIso[n.iso] || null;
        const coList = [...bucket.coNations.values()].slice(0, 2);
        const involvedNations = [
          {
            iso: n.iso,
            name: n.name,
            role: "mentioned",
            detail: regEntry
              ? `Registry-Listed Ongoing Conflict (${regEntry.conflictTitle}) · Live OSINT`
              : "Reported Kinetic Activity (Live Multi-Wire OSINT — Unverified State Role)",
            lat: n.lat,
            lon: n.lon,
          },
          ...coList.map((c) => ({
            iso: c.iso,
            name: c.name,
            role: "mentioned",
            detail: "Co-Mentioned Regional State (Live OSINT — Non-Combatant Attribution)",
            lat: c.lat,
            lon: c.lon,
          })),
        ];
        const dLat = 1.9;
        const dLon = 2.4;
        const dynId = `dyn-${n.code.toLowerCase()}`;
        for (const evRef of bucket.eventRefs) {
          evRef.theaterId = dynId;
          evRef.theaterName = `${n.name} (Emerging)`;
        }
        emergingTheaters.push(
          normalizeConflictTheater({
            id: dynId,
            isDynamic: true,
            category: "emerging",
            conflictDomain: "emerging_crisis",
            registryVerified: Boolean(regEntry),
            name: regEntry?.conflictTitle || `${n.name} Kinetic Security Crisis`,
            shortName: `${n.name} (Emerging)`,
            region: "Emerging Kinetic Activity",
            baseStatus: "emerging",
            baseFloor: 50,
            since: regEntry ? "Registry + Multi-Wire Live" : "Live Multi-Wire Detected",
            lat: n.lat,
            lon: n.lon,
            belligerents: ["Unverified Armed Actors (Live OSINT)"],
            externalActors: [
              `Corroborated across ${bucket.publishers.size} independent wires${regEntry ? " · UCDP/ACLED Registry Listed" : ""}`,
            ],
            actorSources: regEntry ? "UCDP / ACLED Registry · Live Multi-Wire OSINT" : "Live Multi-Wire OSINT",
            involvedNations,
            terrainFactor: `Multi-wire kinetic activity detected in ${n.name}; click Inspect in 3D Terrain to examine local geography.`,
            summary:
              bucket.dispatches[0]?.title ||
              `Verified multi-incident kinetic activity detected across ${bucket.dispatches.length} dispatches.`,
            sectors: ["defense", "energy", "commodities"],
            chokepointIds: [],
            commodities: ["Regional Risk"],
            marketProxies: ["GC=F", "BZ=F"],
            polygon: [
              [n.lon - dLon, n.lat - dLat],
              [n.lon + dLon, n.lat - dLat],
              [n.lon + dLon, n.lat + dLat],
              [n.lon - dLon, n.lat + dLat],
            ],
            dispatches: bucket.dispatches.slice(0, 10),
          }),
        );
        dispatchesByTheater[dynId] = bucket.dispatches.slice(0, 10);
        if (emergingTheaters.length >= 4) break;
      }

      // Deduplicate & merge multi-source reports covering the exact same incident into single rich pins!
      const { events: mergedEvents, mergedDuplicateCount } = mergeCorroboratedConflictEvents(events);

      const now = Date.now();
      // Purge any legacy unverified pre-v5 conflict-event archive rows once a live refresh executes
      eventStore?.purgeLegacyConflictEvents?.(CONFLICT_CLASSIFIER_VERSION);
      return {
        status: mergedEvents.length > 0 || civilUnrestEvents.length > 0 ? "live" : "offline",
        checkedAt: now,
        events: mergedEvents,
        civilUnrestEvents,
        dispatchesByTheater,
        emergingTheaters,
        wikiStatsByTheater,
        wikiRegistryByIso,
        meta: {
          schemaVersion: CONFLICT_CLASSIFIER_VERSION,
          gdeltCount,
          ucdpCount,
          reliefWebCount,
          wireCount,
          activeWires,
          wikiCount: Object.keys(wikiStatsByTheater).length,
          wikiTotalConflicts,
          registryCountriesCount: Object.keys(wikiRegistryByIso).length,
          emergingCount: emergingTheaters.length,
          unrestCount: civilUnrestEvents.length,
          filteredNonConflictCount,
          uncorroboratedDroppedCount,
          mergedDuplicateCount,
          semanticVerifierActive: conflictVerifier.isConfigured(),
          semanticDroppedCount,
          totalEvents: mergedEvents.length,
          updatedAt: now,
        },
      };
    },
  });

  async function collectAll({ force = false } = {}) {
    if (!enabled) {
      return {
        status: {
          usgs: "disabled",
          nasa: "disabled",
          cisa: "disabled",
          osint: "disabled",
          centralBanks: "disabled",
          spaceWeather: "disabled",
          policy: "disabled",
          maritimeEnergy: "disabled",
          hazards: "disabled",
          infraCyber: "disabled",
          sec8k: "disabled",
          subsea: "disabled",
          euGas: "disabled",
          peering: "disabled",
          powerGrids: "disabled",
          chokepoints: "disabled",
          ais: "disabled",
          refineries: "disabled",
          mining: "disabled",
          conflicts: "disabled",
          macroCalendar: "disabled",
        },
        wireCount: 0,
        conflictEvents: [],
        conflictUnrestEvents: [],
        conflictDispatchesByTheater: {},
        conflictEmergingTheaters: [],
        conflictWikiStats: {},
        conflictMeta: {
          schemaVersion: CONFLICT_CLASSIFIER_VERSION,
          gdeltCount: 0,
          wireCount: 0,
          activeWires: 0,
          emergingCount: 0,
          unrestCount: 0,
          filteredNonConflictCount: 0,
          totalEvents: 0,
          updatedAt: 0,
        },
        seismicEvents: [],
        earthEvents: [],
        cyberEvents: [],
        cisaCatalogCount: 0,
        osintEvents: [],
        socmintEvents: [],
        centralBankEvents: [],
        policyEvents: [],
        maritimeEvents: [],
        stormTracks: [],
        volcanoEvents: [],
        cloudIncidents: [],
        iodaOutages: [],
        icsEvents: [],
        sec8kEvents: [],
        providerHealth: {},
        subseaLiveCables: [],
        subseaTotalCatalogCount: 0,
        subseaLandingPoints: [],
        euGas: { euStorage: null, euLng: null },
        peering: {
          totalPeakTbps: 0,
          totalAvgTbps: 0,
          reportingIxpCount: 0,
          totalIxpCount: 0,
          topIxps: [],
          dcFacilities: [],
          dcCount: 0,
          dcCountries: 0,
        },
        powerGrids: {
          byCountry: {},
          crossBorderGw: [],
          totalMappedGw: 0,
          avgSpotEurMwh: null,
        },
        chokepoints: {
          byPortId: {},
          meta: { totalDailyShips: 0, totalDailyMillionTons: 0, latestDate: "", count: 0 },
        },
        vessels: [],
        vesselsMeta: {
          trackedCount: 0,
          tankerCount: 0,
          lngCount: 0,
          containerCount: 0,
          cargoCount: 0,
          underwayCount: 0,
          networkActiveVessels: 0,
          eventsPerSec: 0,
          activeStations: 0,
          corridorsCovered: 0,
        },
        wikidataRefineries: [],
        refineriesInventoryYear: null,
        climateTraceMines: [],
        miningInventoryYear: null,
        macroCalendar: { status: "disabled", verifiedAt: null, dates: {}, liveSources: [] },
        spaceWeather: { status: "disabled", kp: null, scale: "G0", series: [], alerts: [] },
        headlinesByNode: {},
        wireSourcesByNode: {},
        latestDispatches: [],
        checkedAt: Date.now(),
      };
    }

    const opts = { allowStale: !force, force };
    const [
      usgs,
      nasa,
      cisa,
      osint,
      cb,
      sw,
      policy,
      marEnergy,
      hazards,
      infraCyber,
      sec8k,
      subsea,
      euGas,
      peering,
      powerGrids,
      chokepoints,
      vesselsRes,
      wdRefineries,
      miningRes,
      conflictsRes,
      macroCalRes,
    ] = await Promise.all([
      usgsSlot.read(opts),
      nasaSlot.read(opts),
      cisaSlot.read(opts),
      osintSlot.read(opts),
      centralBankSlot.read(opts),
      spaceWeatherSlot.read(opts),
      policySlot.read(opts),
      maritimeEnergySlot.read(opts),
      hazardsSlot.read(opts),
      infraCyberSlot.read(opts),
      sec8kSlot.read(opts),
      subseaSlot.read(opts),
      euGasSlot.read(opts),
      peeringSlot.read(opts),
      powerGridSlot.read(opts),
      chokepointsSlot.read(opts),
      vesselsSlot.read(opts),
      refineriesSlot.read(opts),
      miningSlot.read(opts),
      conflictsSlot.read(opts),
      macroCalendarSlot.read(opts),
    ]);

    const mergedHeadlinesByNode = { ...(osint.headlinesByNode || {}) };
    for (const extraMap of [cb.byNode, policy.byNode, marEnergy.byNode]) {
      for (const [nodeId, list] of Object.entries(extraMap || {})) {
        mergedHeadlinesByNode[nodeId] = [
          ...list,
          ...(mergedHeadlinesByNode[nodeId] || []),
        ].slice(0, 14);
      }
    }

    const recordKey = [
      usgs.checkedAt || 0,
      nasa.checkedAt || 0,
      cisa.checkedAt || 0,
      osint.checkedAt || 0,
      cb.checkedAt || 0,
      policy.checkedAt || 0,
      marEnergy.checkedAt || 0,
      hazards.checkedAt || 0,
      infraCyber.checkedAt || 0,
      sec8k.checkedAt || 0,
      conflictsRes.checkedAt || 0,
    ].join(":");
    if (recordKey !== lastRecordedKey) {
      lastRecordedKey = recordKey;
      eventStore?.recordEvents?.([
        ...(usgs.items || []),
        ...(nasa.items || []),
        ...(cisa.items || []),
        ...(osint.events || []),
        ...(cb.items || []),
        ...(policy.items || []),
        ...(marEnergy.items || []),
        ...(hazards.storms || []),
        ...(hazards.volcanoes || []),
        ...(infraCyber.cloudIncidents || []),
        ...(infraCyber.icsEvents || []),
        ...(infraCyber.iodaOutages || []),
        ...(sec8k.items || []),
        ...(conflictsRes.events || []).slice(0, 60),
      ]);
    }

    return {
      status: {
        usgs: usgs.status,
        nasa: nasa.status,
        cisa: cisa.status,
        osint: osint.status,
        centralBanks: cb.status,
        spaceWeather: sw.status,
        policy: policy.status,
        maritimeEnergy: marEnergy.status,
        hazards: hazards.status,
        infraCyber: infraCyber.status,
        sec8k: sec8k.status,
        subsea: subsea.status,
        euGas: euGas.status,
        peering: peering.status,
        powerGrids: powerGrids.status,
        chokepoints: chokepoints.status,
        ais: vesselsRes.status,
        refineries: wdRefineries.status,
        mining: miningRes.status,
        conflicts: conflictsRes.status,
        macroCalendar: macroCalRes.status,
      },
      wireCount:
        (osint.wireCount || 0) +
        (cb.bankCount || (cb.status === "live" ? 7 : 0)) +
        (policy.status === "live" ? 2 : 0) +
        (marEnergy.status === "live" ? 5 : 0) +
        (conflictsRes.meta?.activeWires || 0),
      conflictEvents: conflictsRes.events || [],
      conflictUnrestEvents: conflictsRes.civilUnrestEvents || [],
      conflictDispatchesByTheater: conflictsRes.dispatchesByTheater || {},
      conflictEmergingTheaters: conflictsRes.emergingTheaters || [],
      conflictWikiStats: conflictsRes.wikiStatsByTheater || {},
      conflictMeta: conflictsRes.meta || {
        schemaVersion: CONFLICT_CLASSIFIER_VERSION,
        gdeltCount: 0,
        wireCount: 0,
        activeWires: 0,
        emergingCount: 0,
        unrestCount: 0,
        filteredNonConflictCount: 0,
        totalEvents: 0,
        updatedAt: 0,
      },
      seismicEvents: usgs.items || [],
      earthEvents: nasa.items || [],
      cyberEvents: cisa.items || [],
      cisaCatalogCount: cisa.catalogCount || 0,
      osintEvents: osint.events || [],
      socmintEvents: osint.socmint || [],
      centralBankEvents: cb.items || [],
      policyEvents: policy.items || [],
      maritimeEvents: marEnergy.items || [],
      stormTracks: hazards.storms || [],
      volcanoEvents: hazards.volcanoes || [],
      cloudIncidents: infraCyber.cloudIncidents || [],
      iodaOutages: infraCyber.iodaOutages || [],
      icsEvents: infraCyber.icsEvents || [],
      sec8kEvents: sec8k.items || [],
      providerHealth: infraCyber.providerHealth || {},
      subseaLiveCables: subsea.cables || [],
      subseaTotalCatalogCount: subsea.totalCatalogCount || 0,
      subseaLandingPoints: subsea.landingPoints || [],
      euGas: {
        euStorage: euGas.euStorage || null,
        euLng: euGas.euLng || null,
        storageFacilities: euGas.storageFacilities || [],
        lngTerminals: euGas.lngTerminals || [],
      },
      peering: {
        totalPeakTbps: peering.totalPeakTbps || 0,
        totalAvgTbps: peering.totalAvgTbps || 0,
        reportingIxpCount: peering.reportingIxpCount || 0,
        totalIxpCount: peering.totalIxpCount || 0,
        topIxps: peering.topIxps || [],
        dcFacilities: peering.dcFacilities || [],
        dcCount: peering.dcCount || 0,
        dcCountries: peering.dcCountries || 0,
      },
      powerGrids: {
        byCountry: powerGrids.byCountry || {},
        crossBorderGw: powerGrids.crossBorderGw || [],
        totalMappedGw: powerGrids.totalMappedGw || 0,
        avgSpotEurMwh: powerGrids.avgSpotEurMwh ?? null,
      },
      chokepoints: {
        byPortId: chokepoints.byPortId || {},
        meta: chokepoints.meta || { totalDailyShips: 0, totalDailyMillionTons: 0, latestDate: "", count: 0 },
      },
      vessels: vesselsRes.vessels || [],
      vesselsMeta: vesselsRes.meta || {
        trackedCount: 0,
        tankerCount: 0,
        lngCount: 0,
        containerCount: 0,
        cargoCount: 0,
        underwayCount: 0,
        networkActiveVessels: 0,
        eventsPerSec: 0,
        activeStations: 0,
        corridorsCovered: 0,
      },
      wikidataRefineries: wdRefineries.items || [],
      refineriesInventoryYear: wdRefineries.inventoryYear || null,
      climateTraceMines: miningRes.items || [],
      miningInventoryYear: miningRes.inventoryYear || null,
      macroCalendar: {
        status: macroCalRes.status || "offline",
        verifiedAt: macroCalRes.checkedAt || null,
        dates: macroCalRes.dates || {},
        liveSources: macroCalRes.liveSources || [],
      },
      spaceWeather: sw,
      headlinesByNode: mergedHeadlinesByNode,
      wireSourcesByNode: osint.wireSourcesByNode || {},
      latestDispatches: osint.latest || [],
      checkedAt: Math.max(
        0,
        usgs.checkedAt || 0,
        nasa.checkedAt || 0,
        cisa.checkedAt || 0,
        osint.checkedAt || 0,
        cb.checkedAt || 0,
        policy.checkedAt || 0,
        marEnergy.checkedAt || 0,
        hazards.checkedAt || 0,
        infraCyber.checkedAt || 0,
        sec8k.checkedAt || 0,
      ),
    };
  }

  function startBackgroundRefresh() {
    if (!enabled || bgTimer) return;
    // Purge legacy pre-v3 conflict-event rows only when background jobs are enabled (never during canary boot)
    eventStore?.purgeLegacyConflictEvents?.(CONFLICT_CLASSIFIER_VERSION);
    // Warm all slots immediately on startup without blocking server boot
    collectAll().catch(() => {});
    bgTimer = setInterval(() => {
      collectAll().catch(() => {});
    }, 4 * 60 * 1000);
    bgTimer.unref?.();
  }

  function stop() {
    if (bgTimer) {
      clearInterval(bgTimer);
      bgTimer = null;
    }
  }

  async function readVessels({ force = false } = {}) {
    const res = await vesselsSlot.read({ force });
    return {
      status: res.status || "offline",
      checkedAt: res.checkedAt || 0,
      vessels: res.vessels || [],
      vesselsMeta: res.meta || {
        trackedCount: 0,
        tankerCount: 0,
        lngCount: 0,
        containerCount: 0,
        cargoCount: 0,
        underwayCount: 0,
        networkActiveVessels: 0,
        eventsPerSec: 0,
        activeStations: 0,
        corridorsCovered: 0,
      },
    };
  }

  return { collectAll, readStockHeadlines, readVessels, findVessels,
    vesselByMmsi: id => reportsByMmsi.get(String(id)), startBackgroundRefresh, stop };
}
