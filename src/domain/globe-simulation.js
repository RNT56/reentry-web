// Pure Multi-INT geospatial correlation engine for global nodes and
// stock-specific real-world footprints (FININT, OSINT, GEOINT, CYBINT, HUMINT).
// Zero synthetic scenario simulation, zero browser/server globals.

import { GLOBE_CORRIDORS, GLOBE_NODES } from "./globe-catalog.js";
import {
  COUNTRY_COORDS,
  coordinatesForGeography,
  geocodeHeadlineText,
  haversineKm,
  inferListingLocation,
} from "./globe-geography.js";

const NODE_BY_ID = new Map(GLOBE_NODES.map((n) => [n.id, n]));

export function getNodeById(id) {
  return NODE_BY_ID.get(id) || null;
}

// ── Stock Global Exposure Model (Real-World Multi-INT Linkage) ───────────────

const KNOWN_STOCK_PROFILES = Object.freeze({
  NVDA: {
    sector: "semis",
    hq: { lat: 37.37, lon: -122.04, city: "Santa Clara, US" },
    channels: [
      { nodeId: "hsinchu-tsmc", weight: 96, channel: "TECHINT · Sub-5nm EUV foundry concentration", direction: "headwind" },
      { nodeId: "taiwan-strait", weight: 92, channel: "GEOINT · Maritime silicon export corridor", direction: "headwind" },
      { nodeId: "seoul-memory", weight: 88, channel: "TECHINT · HBM3E AI memory supply cluster", direction: "headwind" },
      { nodeId: "us-tariff-corridor", weight: 84, channel: "FININT · Export controls & AI compute policy", direction: "headwind" },
      { nodeId: "shanghai", weight: 72, channel: "OSINT · Greater China data center demand", direction: "mixed" },
      { nodeId: "eu-sanctions-brussels", weight: 58, channel: "OSINT · EU AI Act & sovereign compute", direction: "mixed" },
    ],
  },
  AAPL: {
    sector: "tech",
    hq: { lat: 37.33, lon: -122.01, city: "Cupertino, US" },
    channels: [
      { nodeId: "shanghai", weight: 92, channel: "TECHINT · Hardware assembly & China sales", direction: "headwind" },
      { nodeId: "hsinchu-tsmc", weight: 90, channel: "TECHINT · Apple Silicon wafer fabrication", direction: "headwind" },
      { nodeId: "taiwan-strait", weight: 86, channel: "GEOINT · East Asia export logistics lane", direction: "headwind" },
      { nodeId: "mumbai-west", weight: 74, channel: "OSINT · India manufacturing diversification", direction: "tailwind" },
      { nodeId: "us-tariff-corridor", weight: 82, channel: "FININT · Hardware tariffs & antitrust", direction: "headwind" },
      { nodeId: "eu-sanctions-brussels", weight: 68, channel: "OSINT · Digital Markets Act compliance", direction: "headwind" },
      { nodeId: "los-angeles-lb", weight: 64, channel: "GEOINT · Trans-Pacific retail imports", direction: "headwind" },
    ],
  },
  MSFT: {
    sector: "cloud",
    hq: { lat: 47.64, lon: -122.13, city: "Redmond, US" },
    channels: [
      { nodeId: "silicon-valley", weight: 84, channel: "TECHINT · AI compute & model infrastructure", direction: "mixed" },
      { nodeId: "hsinchu-tsmc", weight: 78, channel: "TECHINT · Azure AI accelerator wafers", direction: "headwind" },
      { nodeId: "eu-sanctions-brussels", weight: 76, channel: "OSINT · EU cloud sovereignty & antitrust", direction: "headwind" },
      { nodeId: "us-tariff-corridor", weight: 70, channel: "FININT · Federal cloud & defense contracts", direction: "mixed" },
      { nodeId: "luzon-strait", weight: 62, channel: "TECHINT · Trans-Pacific subsea fiber cables", direction: "headwind" },
      { nodeId: "london-city", weight: 64, channel: "FININT · UK enterprise & financial cloud", direction: "mixed" },
    ],
  },
  ASML: {
    sector: "semis",
    hq: { lat: 51.41, lon: 5.41, city: "Veldhoven, NL" },
    channels: [
      { nodeId: "hsinchu-tsmc", weight: 95, channel: "TECHINT · Largest EUV lithography customer", direction: "headwind" },
      { nodeId: "seoul-memory", weight: 86, channel: "TECHINT · High-NA DRAM lithography demand", direction: "headwind" },
      { nodeId: "us-tariff-corridor", weight: 88, channel: "FININT · Export control rules on DUV/EUV", direction: "headwind" },
      { nodeId: "shanghai", weight: 82, channel: "OSINT · China DUV installed base & service", direction: "headwind" },
      { nodeId: "frankfurt-ecb", weight: 74, channel: "TECHINT · Carl Zeiss optical supply chain", direction: "mixed" },
      { nodeId: "rotterdam", weight: 66, channel: "GEOINT · Precision freight & European core", direction: "mixed" },
    ],
  },
  TSM: {
    sector: "semis",
    hq: { lat: 24.77, lon: 121.01, city: "Hsinchu, TW" },
    channels: [
      { nodeId: "taiwan-strait", weight: 98, channel: "GEOINT · Primary fabrication strait & security", direction: "headwind" },
      { nodeId: "silicon-valley", weight: 94, channel: "FININT · US fabless AI & mobile customers", direction: "mixed" },
      { nodeId: "tokyo-precision", weight: 82, channel: "TECHINT · Photoresists & Kumamoto fab", direction: "mixed" },
      { nodeId: "rotterdam", weight: 78, channel: "TECHINT · ASML EUV lithography pipeline", direction: "headwind" },
      { nodeId: "hormuz", weight: 68, channel: "FININT · Taiwan LNG power grid import link", direction: "headwind" },
      { nodeId: "us-tariff-corridor", weight: 76, channel: "OSINT · Arizona CHIPS Act & trade policy", direction: "mixed" },
    ],
  },
  XOM: {
    sector: "energy",
    hq: { lat: 30.1, lon: -95.44, city: "Spring / Houston, US" },
    channels: [
      { nodeId: "hormuz", weight: 94, channel: "GEOINT · Global Brent crude & LNG benchmark", direction: "tailwind" },
      { nodeId: "houston-lng", weight: 92, channel: "FININT · Permian & US Gulf export basin", direction: "tailwind" },
      { nodeId: "bab-el-mandeb", weight: 78, channel: "OSINT · Red Sea tanker routes & refining", direction: "tailwind" },
      { nodeId: "ukraine-black-sea", weight: 76, channel: "OSINT · European LNG substitution demand", direction: "tailwind" },
      { nodeId: "rotterdam", weight: 70, channel: "FININT · European downstream & chemicals", direction: "mixed" },
      { nodeId: "singapore", weight: 68, channel: "GEOINT · Asia-Pacific petrochemical complex", direction: "mixed" },
    ],
  },
  CVX: {
    sector: "energy",
    hq: { lat: 29.76, lon: -95.37, city: "Houston, US" },
    channels: [
      { nodeId: "hormuz", weight: 90, channel: "GEOINT · Crude & global LNG benchmark", direction: "tailwind" },
      { nodeId: "gaza-levant", weight: 84, channel: "OSINT · Eastern Med Leviathan/Tamar gas", direction: "headwind" },
      { nodeId: "bosphorus", weight: 82, channel: "GEOINT · Kazakh Tengiz / CPC crude transit", direction: "headwind" },
      { nodeId: "pilbara-aus", weight: 78, channel: "GEOINT · Gorgon & Wheatstone LNG", direction: "tailwind" },
      { nodeId: "houston-lng", weight: 86, channel: "FININT · Permian & Gulf Coast production", direction: "tailwind" },
    ],
  },
  "RHM.DE": {
    sector: "defense",
    hq: { lat: 51.23, lon: 6.77, city: "Dusseldorf, DE" },
    channels: [
      { nodeId: "ukraine-black-sea", weight: 98, channel: "OSINT · NATO artillery, armor & munitions", direction: "tailwind" },
      { nodeId: "frankfurt-ecb", weight: 90, channel: "FININT · German defense procurement budget", direction: "tailwind" },
      { nodeId: "eu-sanctions-brussels", weight: 86, channel: "OSINT · EU joint defense industrial fund", direction: "tailwind" },
      { nodeId: "gaza-levant", weight: 72, channel: "OSINT · Air defense & replenishment cycle", direction: "tailwind" },
      { nodeId: "us-tariff-corridor", weight: 64, channel: "FININT · NATO 2%+ transatlantic posture", direction: "tailwind" },
    ],
  },
  LMT: {
    sector: "defense",
    hq: { lat: 38.98, lon: -77.14, city: "Bethesda, US" },
    channels: [
      { nodeId: "us-tariff-corridor", weight: 95, channel: "FININT · Pentagon budget & Capitol oversight", direction: "tailwind" },
      { nodeId: "ukraine-black-sea", weight: 90, channel: "OSINT · HIMARS, Patriot & NATO stocks", direction: "tailwind" },
      { nodeId: "taiwan-strait", weight: 86, channel: "GEOINT · Indo-Pacific deterrence systems", direction: "tailwind" },
      { nodeId: "gaza-levant", weight: 82, channel: "OSINT · Regional missile defense demand", direction: "tailwind" },
      { nodeId: "hormuz", weight: 74, channel: "GEOINT · Gulf naval & air defense posture", direction: "tailwind" },
    ],
  },
  TSLA: {
    sector: "autos",
    hq: { lat: 30.22, lon: -97.62, city: "Austin, US" },
    channels: [
      { nodeId: "shanghai", weight: 92, channel: "TECHINT · Gigafactory Shanghai export core", direction: "headwind" },
      { nodeId: "frankfurt-ecb", weight: 80, channel: "FININT · Giga Berlin & EU EV market", direction: "mixed" },
      { nodeId: "lithium-triangle", weight: 84, channel: "GEOINT · Andean lithium & copper supply", direction: "headwind" },
      { nodeId: "sahel-cobalt", weight: 74, channel: "GEOINT · Battery metals logistics corridor", direction: "headwind" },
      { nodeId: "suez", weight: 72, channel: "GEOINT · Asia-Europe component shipping", direction: "headwind" },
      { nodeId: "us-tariff-corridor", weight: 86, channel: "FININT · EV policy, tariffs & autonomy", direction: "mixed" },
    ],
  },
  AMZN: {
    sector: "retail",
    hq: { lat: 47.62, lon: -122.34, city: "Seattle, US" },
    channels: [
      { nodeId: "los-angeles-lb", weight: 88, channel: "GEOINT · Trans-Pacific container imports", direction: "headwind" },
      { nodeId: "shanghai", weight: 84, channel: "OSINT · Marketplace manufacturing sourcing", direction: "headwind" },
      { nodeId: "suez", weight: 74, channel: "GEOINT · European fulfillment ocean lane", direction: "headwind" },
      { nodeId: "hsinchu-tsmc", weight: 78, channel: "TECHINT · AWS custom silicon & GPUs", direction: "headwind" },
      { nodeId: "us-tariff-corridor", weight: 82, channel: "FININT · Import tariffs & antitrust", direction: "headwind" },
      { nodeId: "eu-sanctions-brussels", weight: 66, channel: "OSINT · EU digital markets & AWS cloud", direction: "mixed" },
    ],
  },
  "SAP.DE": {
    sector: "tech",
    hq: { lat: 49.29, lon: 8.64, city: "Walldorf, DE" },
    channels: [
      { nodeId: "frankfurt-ecb", weight: 90, channel: "FININT · European enterprise ERP & DAX core", direction: "mixed" },
      { nodeId: "wall-street", weight: 84, channel: "FININT · North America cloud & USD FX", direction: "mixed" },
      { nodeId: "eu-sanctions-brussels", weight: 76, channel: "OSINT · Sovereign European AI & compliance", direction: "tailwind" },
      { nodeId: "mumbai-west", weight: 70, channel: "TECHINT · Global R&D engineering center", direction: "mixed" },
      { nodeId: "silicon-valley", weight: 72, channel: "TECHINT · Hyperscaler AI partnerships", direction: "mixed" },
    ],
  },
});

const SECTOR_TEMPLATES = Object.freeze({
  energy: [
    { nodeId: "hormuz", weight: 92, channel: "GEOINT · Persian Gulf crude & LNG artery", direction: "tailwind" },
    { nodeId: "houston-lng", weight: 84, channel: "FININT · Atlantic Basin LNG & crude pricing", direction: "tailwind" },
    { nodeId: "ukraine-black-sea", weight: 78, channel: "OSINT · European energy security & sanctions", direction: "tailwind" },
    { nodeId: "bab-el-mandeb", weight: 74, channel: "GEOINT · Red Sea tanker transit & insurance", direction: "mixed" },
    { nodeId: "rotterdam", weight: 66, channel: "FININT · European refining & LNG terminals", direction: "mixed" },
  ],
  semis: [
    { nodeId: "hsinchu-tsmc", weight: 94, channel: "TECHINT · Leading-edge wafer fabrication", direction: "headwind" },
    { nodeId: "taiwan-strait", weight: 90, channel: "GEOINT · Strategic semiconductor corridor", direction: "headwind" },
    { nodeId: "seoul-memory", weight: 82, channel: "TECHINT · HBM & DRAM memory cluster", direction: "headwind" },
    { nodeId: "us-tariff-corridor", weight: 84, channel: "FININT · Export controls & CHIPS policy", direction: "headwind" },
    { nodeId: "shanghai", weight: 74, channel: "OSINT · Asian electronics assembly demand", direction: "mixed" },
  ],
  shipping: [
    { nodeId: "bab-el-mandeb", weight: 95, channel: "GEOINT · Red Sea maritime risk & freight", direction: "tailwind" },
    { nodeId: "suez", weight: 92, channel: "GEOINT · Asia-Europe container artery", direction: "mixed" },
    { nodeId: "cape-good-hope", weight: 86, channel: "GEOINT · Southern Africa diversion corridor", direction: "tailwind" },
    { nodeId: "hormuz", weight: 82, channel: "GEOINT · Tanker war-risk & spot rates", direction: "mixed" },
    { nodeId: "panama", weight: 78, channel: "MASINT · Gatun hydrology & transit slots", direction: "mixed" },
  ],
  defense: [
    { nodeId: "ukraine-black-sea", weight: 94, channel: "OSINT · NATO munitions & land-systems", direction: "tailwind" },
    { nodeId: "gaza-levant", weight: 84, channel: "OSINT · Air defense & precision stocks", direction: "tailwind" },
    { nodeId: "taiwan-strait", weight: 82, channel: "GEOINT · Indo-Pacific deterrence orders", direction: "tailwind" },
    { nodeId: "us-tariff-corridor", weight: 86, channel: "FININT · Defense appropriations & exports", direction: "tailwind" },
    { nodeId: "eu-sanctions-brussels", weight: 78, channel: "OSINT · European rearmament procurement", direction: "tailwind" },
  ],
  airlines: [
    { nodeId: "hormuz", weight: 92, channel: "FININT · Jet fuel exposure to Brent crude", direction: "headwind" },
    { nodeId: "gaza-levant", weight: 80, channel: "OSINT · Middle East airspace rerouting", direction: "headwind" },
    { nodeId: "ukraine-black-sea", weight: 76, channel: "OSINT · Eurasian overflight closures", direction: "headwind" },
    { nodeId: "wall-street", weight: 70, channel: "FININT · Consumer travel & credit cycle", direction: "mixed" },
  ],
  autos: [
    { nodeId: "shanghai", weight: 86, channel: "TECHINT · EV supply chain & China demand", direction: "headwind" },
    { nodeId: "lithium-triangle", weight: 80, channel: "GEOINT · Battery lithium & copper supply", direction: "headwind" },
    { nodeId: "suez", weight: 76, channel: "GEOINT · Just-in-time component transit", direction: "headwind" },
    { nodeId: "taiwan-strait", weight: 78, channel: "TECHINT · Automotive MCUs & power semis", direction: "headwind" },
    { nodeId: "us-tariff-corridor", weight: 82, channel: "FININT · Auto tariffs & EV incentives", direction: "headwind" },
  ],
  commodities: [
    { nodeId: "pilbara-aus", weight: 86, channel: "GEOINT · Seaborne iron ore & bulk exports", direction: "mixed" },
    { nodeId: "lithium-triangle", weight: 82, channel: "GEOINT · Global copper & lithium belt", direction: "mixed" },
    { nodeId: "sahel-cobalt", weight: 76, channel: "GEOINT · Critical battery mineral transit", direction: "mixed" },
    { nodeId: "shanghai", weight: 88, channel: "FININT · Chinese industrial metals demand", direction: "mixed" },
    { nodeId: "london-city", weight: 74, channel: "FININT · LME inventory & benchmark pricing", direction: "mixed" },
  ],
  financials: [
    { nodeId: "wall-street", weight: 92, channel: "FININT · USD credit spreads, VIX & curve", direction: "mixed" },
    { nodeId: "us-tariff-corridor", weight: 84, channel: "FININT · Federal Reserve & capital rules", direction: "mixed" },
    { nodeId: "frankfurt-ecb", weight: 78, channel: "FININT · Eurozone rates & sovereign risk", direction: "mixed" },
    { nodeId: "london-city", weight: 74, channel: "FININT · Global insurance & FX clearing", direction: "mixed" },
    { nodeId: "tokyo-precision", weight: 66, channel: "FININT · Yen carry trade & BoJ policy", direction: "mixed" },
  ],
  pharma: [
    { nodeId: "mumbai-west", weight: 82, channel: "TECHINT · Active pharmaceutical ingredients", direction: "headwind" },
    { nodeId: "us-tariff-corridor", weight: 86, channel: "FININT · FDA approvals & pricing policy", direction: "mixed" },
    { nodeId: "eu-sanctions-brussels", weight: 74, channel: "OSINT · EMA regulatory & EU pricing", direction: "mixed" },
    { nodeId: "suez", weight: 66, channel: "GEOINT · Cold-chain global logistics", direction: "headwind" },
  ],
  tech: [
    { nodeId: "hsinchu-tsmc", weight: 84, channel: "TECHINT · Advanced silicon & hardware", direction: "headwind" },
    { nodeId: "us-tariff-corridor", weight: 82, channel: "FININT · Antitrust, tariffs & AI policy", direction: "headwind" },
    { nodeId: "eu-sanctions-brussels", weight: 74, channel: "OSINT · EU Digital Markets & AI Act", direction: "headwind" },
    { nodeId: "shanghai", weight: 72, channel: "OSINT · Electronics supply & APAC sales", direction: "mixed" },
    { nodeId: "wall-street", weight: 76, channel: "FININT · 10Y Treasury yields & multiples", direction: "headwind" },
  ],
  general: [
    { nodeId: "wall-street", weight: 82, channel: "FININT · USD liquidity, yields & VIX", direction: "mixed" },
    { nodeId: "hormuz", weight: 72, channel: "GEOINT · Energy input cost & inflation", direction: "headwind" },
    { nodeId: "suez", weight: 70, channel: "GEOINT · Global ocean freight transit", direction: "headwind" },
    { nodeId: "us-tariff-corridor", weight: 76, channel: "FININT · Trade policy & Fed rates", direction: "mixed" },
    { nodeId: "eu-sanctions-brussels", weight: 64, channel: "OSINT · European trade & regulation", direction: "mixed" },
  ],
});

export function inferSector(symbol = "", name = "") {
  const sym = String(symbol || "").toUpperCase();
  if (KNOWN_STOCK_PROFILES[sym]) return KNOWN_STOCK_PROFILES[sym].sector;
  const hay = `${sym} ${name}`.toLowerCase();
  if (/\b(nvidia|amd|intel|tsmc|asml|broadcom|qualcomm|micron|arm|infineon|semiconductor|chip|silicon|applied materials|lam research|klac)\b/.test(hay))
    return "semis";
  if (/\b(exxon|chevron|shell|bp\b|totalenergies|conocophillips|oil|petroleum|energy|lng|cheniere|slb|halliburton|eni\b|equinor|occidental)\b/.test(hay))
    return "energy";
  if (/\b(maersk|hapag|zim\b|frontline|tanker|shipping|maritime|freight|dhl|fedex|ups\b|kuehne)\b/.test(hay))
    return "shipping";
  if (/\b(rheinmetall|lockheed|raytheon|rtx|northrop|bae\b|saab|thales|leonardo|hensoldt|general dynamics|palantir|defense|aerospace|boeing|airbus)\b/.test(hay))
    return "defense";
  if (/\b(lufthansa|delta air|united air|american air|ryanair|iag\b|air france|southwest|airline|aviation)\b/.test(hay))
    return "airlines";
  if (/\b(tesla|byd|volkswagen|bmw|mercedes|porsche|toyota|ford|general motors|stellantis|rivian|ferrari|auto|motor)\b/.test(hay))
    return "autos";
  if (/\b(bhp|rio tinto|glencore|vale|freeport|newmont|barrick|albemarle|mining|copper|lithium|gold|steel|arcelor)\b/.test(hay))
    return "commodities";
  if (/\b(jpmorgan|goldman|morgan stanley|bank of america|citigroup|allianz|munich re|deutsche bank|hsbc|ubs|blackrock|visa|mastercard|berkshire|bank|capital|insurance|financial)\b/.test(hay))
    return "financials";
  if (/\b(novo nordisk|eli lilly|pfizer|roche|novartis|merck|astrazeneca|sanofi|bayer|abbvie|johnson|amgen|pharma|biotech|health|therapeutics)\b/.test(hay))
    return "pharma";
  if (/\b(apple|microsoft|alphabet|google|meta|amazon|sap|oracle|salesforce|workday|servicenow|adobe|crowdstrike|snowflake|netflix|shopify|software|cloud|tech|cyber|cisco|palo alto|fortinet)\b/.test(hay))
    return "tech";
  return "general";
}

export function buildStockGlobalProfile({
  symbol,
  name = "",
  exchange = "",
  quote = null,
  history = [],
  sources = [],
  journalArticles = [],
  scenarios = [],
  politicalDisclosures = [],
  cyberAlerts = [],
  geointAlerts = [],
  osintByNode = {},
  liveNodesById = null,
}) {
  const cleanSymbol = String(symbol || "").trim().toUpperCase();
  const known = KNOWN_STOCK_PROFILES[cleanSymbol] || null;
  const sector = inferSector(cleanSymbol, name);
  const listingLoc = inferListingLocation(cleanSymbol, exchange || quote?.exchange);
  const hqCodeMatch = known?.hq?.city?.match(/,\s*([A-Z]{2})\s*$/);
  const hqCode =
    hqCodeMatch && COUNTRY_COORDS[hqCodeMatch[1]]
      ? hqCodeMatch[1]
      : listingLoc.code;
  const origin = known?.hq
    ? {
        lat: known.hq.lat,
        lon: known.hq.lon,
        label: known.hq.city,
        code: hqCode,
      }
    : {
        lat: listingLoc.lat,
        lon: listingLoc.lon,
        label: `${listingLoc.name}${exchange ? ` · ${exchange}` : ""}`,
        code: listingLoc.code,
      };

  const exposureMap = new Map();

  // 1. Structural supply-chain / macro transmission channels
  const baseChannels = known?.channels || SECTOR_TEMPLATES[sector] || SECTOR_TEMPLATES.general;
  for (const ch of baseChannels) {
    const baseNode = NODE_BY_ID.get(ch.nodeId);
    if (!baseNode) continue;
    const node = liveNodesById?.get?.(ch.nodeId) || baseNode;
    const nodeNews = osintByNode[ch.nodeId] || [];
    exposureMap.set(ch.nodeId, {
      id: ch.nodeId,
      nodeId: ch.nodeId,
      name: node.name,
      shortName: node.shortName,
      kind: node.kind,
      intType: ch.channel.split("·")[0].trim() || "OSINT",
      region: node.region,
      lat: node.lat,
      lon: node.lon,
      weight: ch.weight,
      channel: ch.channel,
      direction: ch.direction,
      provenance: known ? "curated-model" : "sector-model",
      provenanceLabel: known ? "Structural Model" : "Sector Model",
      isStaticModel: true,
      status: node.status,
      statusSource: node.statusSource || "curated-baseline",
      headlines: [...nodeNews.slice(0, 4)],
      journalRefs: [],
      disclosures: [],
      cyberRefs: [],
      geointRefs: [],
    });
  }

  // 2. Direct CYBINT: CISA KEV vulnerabilities naming this vendor/ticker
  for (const cve of cyberAlerts) {
    if (cve.symbol && cve.symbol === cleanSymbol) {
      const id = `cybint-${cve.cveId}`;
      exposureMap.set(id, {
        id,
        nodeId: null,
        name: `${cve.vendor} · ${cve.cveId}`,
        shortName: cve.cveId,
        kind: "cybint",
        intType: "CYBINT",
        region: cve.place || "Global",
        lat: cve.lat,
        lon: cve.lon,
        weight: cve.ransomware ? 95 : 85,
        channel: `CYBINT · ${cve.headline}`,
        direction: "headwind",
        provenance: "verified",
        provenanceLabel: "US CISA KEV",
        status: cve.ransomware ? "critical" : "elevated",
        headlines: [
          {
            title: `${cve.cveId}: ${cve.headline}`,
            url: cve.url,
            publisher: "US CISA KEV",
            publishedAt: cve.publishedAt,
            intType: "CYBINT",
          },
        ],
        journalRefs: [],
        disclosures: [],
        cyberRefs: [cve],
        geointRefs: [],
      });
    }
  }

  // 3. Direct GEOINT / MASINT proximity (USGS quakes / NASA Earth anomalies near HQ or exposed hubs)
  for (const geo of geointAlerts) {
    let matchedTarget = null;
    for (const exp of exposureMap.values()) {
      const km = haversineKm({ lat: geo.lat, lon: geo.lon }, { lat: exp.lat, lon: exp.lon });
      if (km <= 750) {
        matchedTarget = { exp, km: Math.round(km) };
        break;
      }
    }
    if (matchedTarget) {
      matchedTarget.exp.geointRefs.push({ ...geo, km: matchedTarget.km });
      matchedTarget.exp.weight = Math.min(100, matchedTarget.exp.weight + 4);
      if (geo.severity === "critical") matchedTarget.exp.status = "critical";
    }
  }

  // 4. Direct HUMINT: Published Reentry Journal editions linked to this stock
  for (const article of journalArticles) {
    const loc = coordinatesForGeography(article.geography);
    if (!loc) continue;
    const matchNode =
      GLOBE_NODES.find(
        (n) => Math.abs(n.lat - loc.lat) < 6 && Math.abs(n.lon - loc.lon) < 8,
      ) || null;
    const key = matchNode ? matchNode.id : `journal-${article.slug || article.id}`;
    const existing = exposureMap.get(key);
    if (existing) {
      existing.journalRefs.push(article);
      existing.weight = Math.min(100, existing.weight + 8);
      existing.provenance = "verified";
      existing.provenanceLabel = "HUMINT · Journal";
    } else {
      exposureMap.set(key, {
        id: key,
        nodeId: matchNode?.id || null,
        name: matchNode?.name || loc.name || article.title,
        shortName: matchNode?.shortName || loc.name || "Journal",
        kind: "journal",
        intType: "HUMINT",
        region: loc.region || "Global",
        lat: loc.lat,
        lon: loc.lon,
        weight: 86,
        channel: `HUMINT · ${article.title}`,
        direction: "mixed",
        provenance: "verified",
        provenanceLabel: "Reentry Journal",
        status: "open",
        headlines: [],
        journalRefs: [article],
        disclosures: [],
        cyberRefs: [],
        geointRefs: [],
      });
    }
  }

  // 5. Direct OSINT / FININT: Geocoded Yahoo, GDELT & SEC sources for this stock
  const geocodedNews = [];
  for (const src of sources) {
    if (!src || src.kind === "quote" || src.kind === "fundamentals") continue;
    const geo = geocodeHeadlineText(`${src.title || ""} ${src.content || ""}`);
    if (!geo) continue;
    geocodedNews.push({ ...src, ...geo });
    const existing = exposureMap.get(geo.nodeId);
    if (existing) {
      existing.headlines.unshift(src);
      existing.weight = Math.min(100, existing.weight + 4);
      if (existing.provenance !== "verified") {
        existing.provenance = "news";
        existing.provenanceLabel = "Live OSINT";
      }
    } else {
      const node = NODE_BY_ID.get(geo.nodeId);
      exposureMap.set(geo.nodeId, {
        id: geo.nodeId,
        nodeId: geo.nodeId,
        name: node?.name || geo.place,
        shortName: node?.shortName || geo.place,
        kind: node?.kind || "news",
        intType: "OSINT",
        region: node?.region || "Global",
        lat: geo.lat,
        lon: geo.lon,
        weight: 74,
        channel: `OSINT · ${src.title}`,
        direction: "mixed",
        provenance: "news",
        provenanceLabel: "Live OSINT",
        status: node?.status || "open",
        headlines: [src],
        journalRefs: [],
        disclosures: [],
        cyberRefs: [],
        geointRefs: [],
      });
    }
  }

  // 6. Direct FININT: US Capitol Political Disclosures mapped to Washington DC
  if (politicalDisclosures.length > 0) {
    const dc = exposureMap.get("us-tariff-corridor");
    if (dc) {
      dc.disclosures = politicalDisclosures.slice(0, 6);
      dc.weight = Math.min(100, dc.weight + 6);
      dc.provenance = "verified";
      dc.provenanceLabel = "FININT · Capitol";
    } else {
      const node = NODE_BY_ID.get("us-tariff-corridor");
      exposureMap.set("us-tariff-corridor", {
        id: "us-tariff-corridor",
        nodeId: "us-tariff-corridor",
        name: node.name,
        shortName: node.shortName,
        kind: "policy",
        intType: "FININT",
        region: node.region,
        lat: node.lat,
        lon: node.lon,
        weight: 78,
        channel: `FININT · ${politicalDisclosures.length} US Capitol disclosure filings`,
        direction: "mixed",
        provenance: "verified",
        provenanceLabel: "Capitol Filings",
        status: node.status,
        headlines: [],
        journalRefs: [],
        disclosures: politicalDisclosures.slice(0, 6),
        cyberRefs: [],
        geointRefs: [],
      });
    }
  }

  const exposures = [...exposureMap.values()].sort((a, b) => b.weight - a.weight);

  const arcs = exposures.map((exp) => ({
    id: `stock-arc-${cleanSymbol}-${exp.id}`,
    fromLat: origin.lat,
    fromLon: origin.lon,
    toLat: exp.lat,
    toLon: exp.lon,
    targetId: exp.id,
    label: exp.name,
    channel: exp.channel,
    intType: exp.intType,
    direction: exp.direction,
    weight: exp.weight,
    stressed: exp.status === "critical",
    provenance: exp.provenance,
  }));

  const criticalCount = exposures.filter((e) => e.status === "critical").length;
  const elevatedCount = exposures.filter((e) => e.status === "elevated").length;
  const liveSignalCount = exposures.reduce(
    (sum, e) =>
      sum +
      e.headlines.length +
      e.journalRefs.length +
      e.disclosures.length +
      e.cyberRefs.length +
      e.geointRefs.length,
    0,
  );

  return {
    symbol: cleanSymbol,
    name: name || cleanSymbol,
    sector,
    exchange: exchange || quote?.exchange || "",
    origin,
    quote,
    history: Array.isArray(history) ? history.slice(-90) : [],
    criticalCount,
    elevatedCount,
    liveSignalCount,
    exposures,
    arcs,
    geocodedNews: geocodedNews.slice(0, 12),
    journalArticles,
    scenarios,
    politicalDisclosures: politicalDisclosures.slice(0, 8),
    corridorCount: GLOBE_CORRIDORS.length,
    countryCentroidCount: Object.keys(COUNTRY_COORDS).length,
  };
}

// ── Multi-Region ETF Recognition & Portfolio Constellation Aggregator ────────

const ETF_BASKETS = [
  {
    re: /\b(vwce|vwrl|iwda|eunl|swda|acwi|vt\b|urth|ftse all-world|msci world|msci acwi)\b/i,
    label: "Global Equity Basket",
    origin: { lat: 40.71, lon: -74.01, label: "Global Basket · 63% US / 16% EU / 14% APAC", code: "US" },
    channels: [
      { nodeId: "wall-street", weight: 92, channel: "FININT · 63% North America equity weight", direction: "mixed" },
      { nodeId: "frankfurt-ecb", weight: 64, channel: "FININT · 16% European equity weight", direction: "mixed" },
      { nodeId: "tokyo-precision", weight: 58, channel: "FININT · 14% Japan & Asia-Pacific weight", direction: "mixed" },
      { nodeId: "hsinchu-tsmc", weight: 52, channel: "TECHINT · Global mega-cap silicon reliance", direction: "headwind" },
      { nodeId: "hormuz", weight: 56, channel: "GEOINT · Global energy & inflation sensitivity", direction: "headwind" },
    ],
  },
  {
    re: /\b(spy\b|voo\b|ivv\b|cspx|spxr|vuag|s&p 500|s&p500|qqq\b|eqqq|nasdaq)\b/i,
    label: "US Large-Cap Basket",
    origin: { lat: 40.71, lon: -74.01, label: "US Equity Basket · Wall Street / Silicon Valley", code: "US" },
    channels: [
      { nodeId: "wall-street", weight: 96, channel: "FININT · Core US equity & credit liquidity", direction: "mixed" },
      { nodeId: "us-tariff-corridor", weight: 88, channel: "FININT · Fed rates, fiscal & tariff policy", direction: "mixed" },
      { nodeId: "silicon-valley", weight: 86, channel: "TECHINT · Big Tech & AI capex weight", direction: "mixed" },
      { nodeId: "hsinchu-tsmc", weight: 74, channel: "TECHINT · Magnificent-7 silicon bottleneck", direction: "headwind" },
    ],
  },
  {
    re: /\b(eem\b|eimi|vwo\b|emerging markets)\b/i,
    label: "Emerging Markets Basket",
    origin: { lat: 22.32, lon: 114.17, label: "Emerging Markets Basket · Asia / LatAm / MENA", code: "HK" },
    channels: [
      { nodeId: "shanghai", weight: 88, channel: "FININT · China & Hong Kong EM weight", direction: "mixed" },
      { nodeId: "hsinchu-tsmc", weight: 86, channel: "TECHINT · Taiwan & Korea EM tech anchor", direction: "headwind" },
      { nodeId: "mumbai-west", weight: 80, channel: "FININT · India structural growth weight", direction: "tailwind" },
      { nodeId: "santos-brazil", weight: 64, channel: "GEOINT · Latin America commodities weight", direction: "mixed" },
    ],
  },
];

export function matchEtfBasket(symbol = "", name = "") {
  const hay = `${symbol} ${name}`;
  return ETF_BASKETS.find((b) => b.re.test(hay)) || null;
}

export function buildPortfolioGlobalConstellation({
  holdings = [],
  journalPins = [],
  cyberAlerts = [],
  geointAlerts = [],
  osintByNode = {},
  liveNodesById = null,
}) {
  if (!Array.isArray(holdings) || holdings.length === 0) {
    return {
      holdingCount: 0,
      totalValueEur: 0,
      regionalWeights: [],
      holdings: [],
      holdingHubs: [],
      sharedExposures: [],
      portfolioByNodeId: {},
    };
  }

  // Compute EUR valuation weights (using live EUR quote * qty, falling back to cost basis)
  const valued = holdings.map((h) => {
    const val = Number.isFinite(h.valueEur) && h.valueEur > 0
      ? h.valueEur
      : Number.isFinite(h.basisEur) && h.basisEur > 0
        ? h.basisEur
        : 1000;
    return { ...h, effectiveValueEur: val };
  });
  const totalValueEur = valued.reduce((s, h) => s + h.effectiveValueEur, 0) || 1;

  const regionBuckets = {
    "North America": 0,
    Europe: 0,
    "Asia-Pacific": 0,
    Other: 0,
  };
  const nodeAccum = new Map();

  const enrichedHoldings = valued.map((h) => {
    const weightPct = Number(((h.effectiveValueEur / totalValueEur) * 100).toFixed(1));
    const etf = matchEtfBasket(h.symbol, h.name);
    const baseProfile = buildStockGlobalProfile({
      symbol: h.symbol,
      name: h.name,
      exchange: h.exchange,
      quote: h.quote || null,
      journalArticles: journalPins.filter((j) => j.symbols?.includes(h.symbol)),
      cyberAlerts,
      geointAlerts,
      osintByNode,
      liveNodesById,
    });

    const origin = etf ? etf.origin : baseProfile.origin;
    const exposures = etf
      ? etf.channels.map((ch) => {
          const baseNode = NODE_BY_ID.get(ch.nodeId);
          const node = liveNodesById?.get?.(ch.nodeId) || baseNode;
          return {
            id: ch.nodeId,
            nodeId: ch.nodeId,
            name: node?.name || ch.nodeId,
            shortName: node?.shortName || ch.nodeId,
            kind: node?.kind || "hub",
            intType: ch.channel.split("·")[0].trim(),
            region: node?.region || "Global",
            lat: node?.lat ?? 0,
            lon: node?.lon ?? 0,
            weight: ch.weight,
            channel: ch.channel,
            direction: ch.direction,
            provenance: "etf-basket",
            provenanceLabel: `${etf.label} (Est.)`,
            isStaticModel: true,
            status: node?.status || "open",
            statusSource: node?.statusSource || "curated-baseline",
            headlines: (osintByNode[ch.nodeId] || []).slice(0, 3),
            journalRefs: [],
            disclosures: [],
            cyberRefs: [],
            geointRefs: [],
          };
        })
      : baseProfile.exposures;

    const arcs = exposures.map((exp) => ({
      id: `pf-arc-${h.symbol}-${exp.id}`,
      symbol: h.symbol,
      fromLat: origin.lat,
      fromLon: origin.lon,
      toLat: exp.lat,
      toLon: exp.lon,
      targetId: exp.id,
      label: exp.name,
      channel: exp.channel,
      intType: exp.intType,
      direction: exp.direction,
      weight: exp.weight,
      stressed: exp.status === "critical",
    }));

    // Region weighting
    if (etf && /global/i.test(etf.label)) {
      regionBuckets["North America"] += weightPct * 0.63;
      regionBuckets.Europe += weightPct * 0.16;
      regionBuckets["Asia-Pacific"] += weightPct * 0.17;
      regionBuckets.Other += weightPct * 0.04;
    } else {
      const code = origin.code || "US";
      const reg = COUNTRY_COORDS[code]?.region || "north-america";
      if (reg === "north-america") regionBuckets["North America"] += weightPct;
      else if (reg === "europe") regionBuckets.Europe += weightPct;
      else if (reg === "asia" || reg === "oceania") regionBuckets["Asia-Pacific"] += weightPct;
      else regionBuckets.Other += weightPct;
    }

    // Aggregate shared exposure across global nodes
    for (const exp of exposures) {
      if (!exp.nodeId) continue;
      if (!nodeAccum.has(exp.nodeId)) {
        const node = NODE_BY_ID.get(exp.nodeId);
        nodeAccum.set(exp.nodeId, {
          nodeId: exp.nodeId,
          name: node?.name || exp.name,
          shortName: node?.shortName || exp.shortName,
          lat: exp.lat,
          lon: exp.lon,
          intType: exp.intType,
          totalWeightPct: 0,
          headwindPct: 0,
          tailwindPct: 0,
          holdings: [],
        });
      }
      const bucket = nodeAccum.get(exp.nodeId);
      bucket.totalWeightPct += weightPct;
      if (exp.direction === "headwind") bucket.headwindPct += weightPct;
      else if (exp.direction === "tailwind") bucket.tailwindPct += weightPct;
      bucket.holdings.push({
        symbol: h.symbol,
        name: h.name,
        weightPct,
        exposureScore: exp.weight,
        direction: exp.direction,
        channel: exp.channel,
      });
    }

    return {
      symbol: h.symbol,
      name: h.name,
      exchange: h.exchange || "",
      demo: !!h.demo,
      isEtf: !!etf,
      sector: etf ? "etf" : baseProfile.sector,
      weightPct,
      valueEur: Math.round(h.effectiveValueEur),
      origin,
      liveSignalCount: baseProfile.liveSignalCount,
      topChannel: exposures[0]?.channel || "",
      exposedNodeIds: exposures.map((e) => e.nodeId).filter(Boolean),
      exposures,
      arcs,
    };
  });

  // Group colocated portfolio holdings (within ~4 degrees) into sleek Hub Clusters
  const holdingHubs = [];
  for (const h of enrichedHoldings) {
    let hub = holdingHubs.find(
      (existing) =>
        Math.abs(existing.lat - h.origin.lat) < 4.0 &&
        Math.abs(existing.lon - h.origin.lon) < 4.5,
    );
    if (!hub) {
      hub = {
        id: `pf-hub:${h.symbol}`,
        lat: h.origin.lat,
        lon: h.origin.lon,
        label: h.origin.label,
        totalWeightPct: 0,
        members: [],
      };
      holdingHubs.push(hub);
    }
    hub.totalWeightPct = Number((hub.totalWeightPct + h.weightPct).toFixed(1));
    hub.members.push({
      symbol: h.symbol,
      name: h.name,
      weightPct: h.weightPct,
      sector: h.sector,
      isEtf: h.isEtf,
      liveSignalCount: h.liveSignalCount,
    });
  }

  const sharedExposures = [...nodeAccum.values()]
    .map((entry) => ({
      ...entry,
      totalWeightPct: Number(Math.min(100, entry.totalWeightPct).toFixed(1)),
      headwindPct: Number(Math.min(100, entry.headwindPct).toFixed(1)),
      tailwindPct: Number(Math.min(100, entry.tailwindPct).toFixed(1)),
      holdings: entry.holdings.sort((a, b) => b.weightPct - a.weightPct),
    }))
    .sort((a, b) => b.totalWeightPct - a.totalWeightPct);

  const portfolioByNodeId = Object.fromEntries(
    sharedExposures.map((s) => [s.nodeId, s]),
  );

  const regionalWeights = Object.entries(regionBuckets)
    .map(([region, pct]) => ({ region, pct: Math.round(pct) }))
    .filter((r) => r.pct > 0)
    .sort((a, b) => b.pct - a.pct);

  const usesEtfBenchmarkSplit = enrichedHoldings.some((h) => h.isEtf);

  return {
    holdingCount: enrichedHoldings.length,
    totalValueEur: Math.round(totalValueEur),
    regionalWeights,
    usesEtfBenchmarkSplit,
    holdings: enrichedHoldings.sort((a, b) => b.weightPct - a.weightPct),
    holdingHubs,
    sharedExposures: sharedExposures.slice(0, 10),
    portfolioByNodeId,
  };
}

export function buildMultiAssetComparison(profiles = []) {
  if (!Array.isArray(profiles) || profiles.length < 2) return null;
  const nodeMap = new Map();
  for (const p of profiles) {
    for (const exp of p.exposures || []) {
      const key = exp.nodeId || exp.id;
      if (!nodeMap.has(key)) {
        nodeMap.set(key, {
          nodeId: key,
          name: exp.name,
          shortName: exp.shortName,
          lat: exp.lat,
          lon: exp.lon,
          assets: [],
        });
      }
      nodeMap.get(key).assets.push({
        symbol: p.symbol,
        weight: exp.weight,
        direction: exp.direction,
        channel: exp.channel,
      });
    }
  }
  const sharedNodes = [...nodeMap.values()]
    .filter((n) => n.assets.length >= 2)
    .map((n) => {
      const dirs = new Set(n.assets.map((a) => a.direction));
      const isHedge = dirs.has("headwind") && dirs.has("tailwind");
      return { ...n, isHedge };
    })
    .sort((a, b) => Number(b.isHedge) - Number(a.isHedge) || b.assets.length - a.assets.length);

  return {
    symbols: profiles.map((p) => p.symbol),
    sharedNodes,
  };
}

