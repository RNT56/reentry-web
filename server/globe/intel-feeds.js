// Institutional-grade Multi-INT Data Harness with Stale-While-Revalidate caching,
// independent per-source circuit isolation, multi-wire deduplication, and background refresh.
//
// Active real-world open feeds (all fixed HTTPS hosts, bounded sizes & timeouts):
// - OSINT Multi-Wire: BBC World, BBC Business, Al Jazeera English, CNBC World, CNBC Finance,
//   Guardian World, Guardian Business
// - GEOINT / MASINT: USGS Real-Time Earthquakes (M4.5+), NASA EONET v3 Earth Observatory
// - CYBINT / TECHINT: US CISA Known Exploited Vulnerabilities (KEV) Catalog
// - SOCMINT / TECHINT: Hacker News Front-Page Tech/Policy Velocity

import { safeURL } from "../platform/util.js";
import {
  geocodeHeadlineText,
  haversineKm,
} from "../../src/domain/globe-geography.js";
import { GLOBE_NODES } from "../../src/domain/globe-catalog.js";

const UA = "Reentry-Global-Intelligence/2.0";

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
    id: "boe",
    label: "Bank of England",
    nodeId: "london-city",
    lat: 51.51,
    lon: -0.09,
    url: "https://www.bankofengland.co.uk/rss/news",
  },
];

const OSINT_RSS_WIRES = [
  { id: "bbc-world", label: "BBC World", url: "https://feeds.bbci.co.uk/news/world/rss.xml", priority: 2 },
  { id: "bbc-biz", label: "BBC Business", url: "https://feeds.bbci.co.uk/news/business/rss.xml", priority: 2 },
  { id: "aljazeera", label: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml", priority: 2 },
  { id: "cnbc-world", label: "CNBC World", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362", priority: 3 },
  { id: "cnbc-fin", label: "CNBC Markets", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664", priority: 3 },
  { id: "guardian-world", label: "Guardian World", url: "https://www.theguardian.com/world/rss", priority: 1 },
  { id: "guardian-biz", label: "Guardian Business", url: "https://www.theguardian.com/uk/business/rss", priority: 2 },
];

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
  const matches = String(xml || "").matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
  for (const m of matches) {
    const block = m[1];
    const title = cleanText(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1], 190);
    const link = safeLink(cleanText(block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1], 450));
    const desc = cleanText(block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1], 240);
    const pubRaw = cleanText(block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1], 80);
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

// Per-feed Stale-While-Revalidate Slot with single-flight coalescing & failure isolation
function createFeedSlot({ ttlMs, fallback, load }) {
  let value = fallback;
  let updatedAt = 0;
  let inFlight = null;
  let failures = 0;

  async function refresh() {
    if (inFlight) return inFlight;
    inFlight = Promise.resolve()
      .then(load)
      .then((next) => {
        value = next;
        updatedAt = Date.now();
        failures = 0;
        return value;
      })
      .catch(() => {
        failures++;
        return value;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  }

  async function read({ allowStale = true } = {}) {
    const age = Date.now() - updatedAt;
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

export function createIntelFeeds({ fetcher = fetch, enabled = true } = {}) {
  let bgTimer = null;

  async function fetchBoundedText(url, limit = 2_800_000, timeoutMs = 4800) {
    const res = await fetcher(url, {
      headers: { Accept: "*/*", "User-Agent": UA },
      redirect: "error",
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

  async function fetchBoundedJSON(url, limit = 3_200_000, timeoutMs = 5200) {
    return JSON.parse(await fetchBoundedText(url, limit, timeoutMs));
  }

  const usgsSlot = createFeedSlot({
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
        .filter((f) => Array.isArray(f?.geometry?.coordinates) && Number(f?.properties?.mag) >= 4.7)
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
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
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

      const items = sorted.map((v, idx) => {
        const mapped = mapCisaVendor(v.vendorProject, v.product);
        const jitterLat = ((idx % 5) - 2) * 0.42;
        const jitterLon = (Math.floor(idx / 5) - 1.5) * 0.55;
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
          lat: Number((mapped.lat + jitterLat).toFixed(3)),
          lon: Number((mapped.lon + jitterLon).toFixed(3)),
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
          if (geoDispatches.length < 24) {
            const idx = geoDispatches.length;
            const jitterLat = ((idx % 3) - 1) * 0.45;
            const jitterLon = (Math.floor(idx / 3) % 3 - 1) * 0.48;
            geoDispatches.push({
              id: `osint:${idx}:${geo.nodeId}`,
              intType: "OSINT",
              subType: `${item.publisher} · Live Wire`,
              name: item.title,
              shortName: geo.place.split("·")[0].trim(),
              headline: item.title,
              summary: item.summary || item.title,
              nodeId: geo.nodeId,
              lat: Number((geo.lat + jitterLat).toFixed(3)),
              lon: Number((geo.lon + jitterLon).toFixed(3)),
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
              title: entry.title,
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
        byNode[cb.nodeId] ||= [];
        for (const [idx, it] of parsed.entries()) {
          const entry = {
            id: `cb:${cb.id}:${idx}`,
            intType: "FININT",
            subType: `${cb.label} · Primary Release`,
            name: it.title,
            shortName: cb.id.toUpperCase(),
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
          byNode[cb.nodeId].push({
            title: it.title,
            url: it.url,
            publisher: cb.label,
            publishedAt: it.publishedAt,
            intType: "FININT",
          });
        }
      }
      return {
        status: items.length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        items: items.sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0)).slice(0, 12),
        byNode,
      };
    },
  });

  const spaceWeatherSlot = createFeedSlot({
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
        },
        wireCount: 0,
        seismicEvents: [],
        earthEvents: [],
        cyberEvents: [],
        cisaCatalogCount: 0,
        osintEvents: [],
        socmintEvents: [],
        centralBankEvents: [],
        spaceWeather: { status: "disabled", kp: null, scale: "G0", series: [], alerts: [] },
        headlinesByNode: {},
        wireSourcesByNode: {},
        latestDispatches: [],
        checkedAt: Date.now(),
      };
    }

    const opts = { allowStale: !force };
    const [usgs, nasa, cisa, osint, cb, sw] = await Promise.all([
      usgsSlot.read(opts),
      nasaSlot.read(opts),
      cisaSlot.read(opts),
      osintSlot.read(opts),
      centralBankSlot.read(opts),
      spaceWeatherSlot.read(opts),
    ]);

    // Merge Central Bank releases into headlinesByNode so Washington, Frankfurt, London always surface primary policy
    const mergedHeadlinesByNode = { ...(osint.headlinesByNode || {}) };
    for (const [nodeId, list] of Object.entries(cb.byNode || {})) {
      mergedHeadlinesByNode[nodeId] = [
        ...list,
        ...(mergedHeadlinesByNode[nodeId] || []),
      ].slice(0, 12);
    }

    return {
      status: {
        usgs: usgs.status,
        nasa: nasa.status,
        cisa: cisa.status,
        osint: osint.status,
        centralBanks: cb.status,
        spaceWeather: sw.status,
      },
      wireCount: (osint.wireCount || 0) + (cb.status === "live" ? 3 : 0),
      seismicEvents: usgs.items || [],
      earthEvents: nasa.items || [],
      cyberEvents: cisa.items || [],
      cisaCatalogCount: cisa.catalogCount || 0,
      osintEvents: osint.events || [],
      socmintEvents: osint.socmint || [],
      centralBankEvents: cb.items || [],
      spaceWeather: sw,
      headlinesByNode: mergedHeadlinesByNode,
      wireSourcesByNode: osint.wireSourcesByNode || {},
      latestDispatches: osint.latest || [],
      checkedAt: Math.max(
        usgs.checkedAt || 0,
        nasa.checkedAt || 0,
        cisa.checkedAt || 0,
        osint.checkedAt || 0,
        cb.checkedAt || 0,
        Date.now(),
      ),
    };
  }

  function startBackgroundRefresh() {
    if (!enabled || bgTimer) return;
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

  return { collectAll, startBackgroundRefresh, stop };
}
