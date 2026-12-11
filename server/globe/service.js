import { createRequestCache } from "../market/cache.js";
import { portfolioRepository } from "../portfolio/repository.js";
import { resolvedArticleGeography } from "../journal/geography.js";
import { resolvedEditionGlobe } from "../journal/globe-tags.js";
import { globeTagEntries } from "../../src/domain/journal-globe.js";
import { COUNTRY_COORDS } from "../../src/domain/globe-geography.js";
import { publishedAssetFilter } from "../journal/assets.js";
import { createIntelFeeds } from "./intel-feeds.js";
import { createGlobeEventStore } from "./event-store.js";
import { featuredAssets } from "../../src/domain/assets.js";
import { globeSymbol, rankGlobeStocks } from "../../src/domain/globe-search.js";
import {
  optionalData,
  stockDisclosures,
  stockEvents,
  stockSources,
  tickerHeadlines,
} from "./stock-evidence.js";
import { createGlobeFacade } from "./facade.js";
import { createWeatherService } from "./weather-service.js";
import { createSatelliteService } from "./satellite-service.js";
import { createLiveModalities } from "./live-modalities.js";
import {
  STRESS_TEST_SCENARIOS,
  runPortfolioStressTest,
} from "../../src/domain/globe-stress-test.js";
import { CURATED_SATELLITES } from "../../src/domain/globe-satellites.js";
import { extractHydroFromMvt } from "./mvt-hydro.js";
import { buildMacroAnalytics } from "../macro/analytics.js";
import {
  buildUpcomingMacroCatalysts,
  CLOUD_AI_REGIONS,
  ENERGY_LNG_TERMINALS,
  FAB_MINERAL_HUBS,
  FLAGSHIP_CABLE_SPECS,
  FLAGSHIP_COLOCATION_DCS,
  GLOBAL_REFINERIES,
  GLOBE_CORRIDORS,
  GLOBE_NODES,
  HOTSPOT_MARKET_PROXIES,
  MARITIME_CHOKEPOINT_PROFILES,
  PIPELINE_TECH_SPECS,
  STRATEGIC_PIPELINES,
  SUBSEA_CABLES,
  SUBSEA_LANDING_HUBS,
} from "../../src/domain/globe-catalog.js";
import {
  CONFLICT_ARCS,
  CONFLICT_THEATERS,
  resolveConflictSourceLinks,
} from "../../src/domain/globe-conflicts-catalog.js";
import { normalizeConflictTheater } from "../../src/domain/globe-conflict-classifier.js";
import { basis, qty } from "../../src/domain/portfolio.js";
import {
  coordinatesForGeography,
  haversineKm,
  inferListingLocation,
  isValidRealCoord,
} from "../../src/domain/globe-geography.js";
import {
  buildPortfolioGlobalConstellation,
  buildStockGlobalProfile,
} from "../../src/domain/globe-simulation.js";

const parseJSON = (value, fallback) => {
  try {
    return JSON.parse(value) ?? fallback;
  } catch {
    return fallback;
  }
};

const cleanExcerpt = (value, max = 200) =>
  String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#*_`>|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const NON_CURRENCY_UNITS = new Set(["FX", "FX2", "%", "idx"]);

const BENCHMARK_SYMBOLS = [
  // Energy & Commodities
  { symbol: "BZ=F", key: "brentFutures", label: "Brent Futures", unit: "USD" },
  { symbol: "CL=F", key: "wtiFutures", label: "WTI Crude", unit: "USD" },
  { symbol: "NG=F", key: "henryHub", label: "Henry Hub Gas", unit: "USD" },
  { symbol: "TTF=F", key: "ttfGas", label: "EU TTF Gas", unit: "EUR" },
  { symbol: "HO=F", key: "heatingOil", label: "Diesel / ULSD", unit: "USD" },
  { symbol: "CCJ", key: "uranium", label: "Uranium (CCJ)", unit: "USD" },
  { symbol: "GC=F", key: "gold", label: "Gold", unit: "USD" },
  // Volatility, Sovereign Yields & FX
  { symbol: "^VIX", key: "vixLive", label: "VIX Spot", unit: "idx" },
  { symbol: "^TNX", key: "us10yLive", label: "US 10Y Yield", unit: "%" },
  { symbol: "DX-Y.NYB", key: "dxy", label: "DXY Dollar", unit: "idx" },
  { symbol: "EURUSD=X", key: "eurusd", label: "EUR/USD", unit: "FX" },
  { symbol: "GBPUSD=X", key: "gbpusd", label: "GBP/USD", unit: "FX" },
  { symbol: "USDJPY=X", key: "usdjpy", label: "USD/JPY", unit: "FX2" },
  { symbol: "USDCNY=X", key: "usdcny", label: "USD/CNY", unit: "FX" },
  // Regional Equity Benchmarks
  { symbol: "^GDAXI", key: "dax", label: "DAX 40", unit: "idx" },
  { symbol: "^STOXX50E", key: "stoxx50", label: "Euro Stoxx 50", unit: "idx" },
  { symbol: "^FTSE", key: "ftse", label: "FTSE 100", unit: "idx" },
  { symbol: "^N225", key: "nikkei", label: "Nikkei 225", unit: "idx" },
  // Strategic Sector ETFs & Bellwether Equities (aligned 1:1 with HOTSPOT_MARKET_PROXIES & CONFLICT_THEATERS)
  { symbol: "SOXX", key: "semis", label: "Semis ETF", unit: "USD" },
  { symbol: "ITA", key: "defense", label: "Defense ETF", unit: "USD" },
  { symbol: "XLE", key: "energyEtf", label: "Energy ETF", unit: "USD" },
  { symbol: "TSM", key: "tsm", label: "TSMC", unit: "USD" },
  { symbol: "NVDA", key: "nvda", label: "NVIDIA", unit: "USD" },
  { symbol: "ASML", key: "asml", label: "ASML", unit: "USD" },
  { symbol: "AAPL", key: "aapl", label: "Apple", unit: "USD" },
  { symbol: "AMZN", key: "amzn", label: "Amazon", unit: "USD" },
  { symbol: "TSLA", key: "tsla", label: "Tesla", unit: "USD" },
  { symbol: "LMT", key: "lmt", label: "Lockheed", unit: "USD" },
  { symbol: "RHM.DE", key: "rhm", label: "Rheinmetall", unit: "EUR" },
  { symbol: "SAP.DE", key: "sap", label: "SAP", unit: "EUR" },
  { symbol: "XOM", key: "xom", label: "ExxonMobil", unit: "USD" },
  { symbol: "BABA", key: "baba", label: "Alibaba", unit: "USD" },
  { symbol: "9988.HK", key: "babaHk", label: "Alibaba HK", unit: "HKD" },
  { symbol: "MP", key: "mpMaterials", label: "MP Materials", unit: "USD" },
  { symbol: "CHKP", key: "chkp", label: "Check Point", unit: "USD" },
];
const BENCHMARK_SPEC_BY_KEY = new Map(BENCHMARK_SYMBOLS.map((b) => [b.key, b]));

export function createGlobeService({
  db,
  cacheDb = db,
  market,
  macro,
  politics,
  connectors,
  fetcher = fetch,
  enableLiveFeeds = true,
  stockTimeoutMs = 4200,
} = {}) {
  let activeConnectors = connectors;
  function setConnectors(next) {
    activeConnectors = next;
  }

  const eventStore = createGlobeEventStore(cacheDb, db);
  const weatherService = createWeatherService({
    db: cacheDb,
    eventStore,
    fetcher,
    enabled: enableLiveFeeds,
  });
  const satelliteService = createSatelliteService({
    db: cacheDb,
    eventStore,
    fetcher,
    enabled: enableLiveFeeds,
  });
  const intelFeeds = createIntelFeeds({
    fetcher,
    enabled: enableLiveFeeds,
    eventStore,
  });
  const liveModalities = createLiveModalities({
    fetcher,
    enabled: enableLiveFeeds,
  });
  const entityCache = createRequestCache({ ttl: 12 * 60 * 60 * 1000, limit: 250 });
  const vesselTrackCache = createRequestCache({ ttl: 90 * 1000, limit: 120 });
  const terrainTileCache = createRequestCache({ ttl: 24 * 60 * 60 * 1000, limit: 640, maxPending: 192 });
  const hydroTileCache = createRequestCache({ ttl: 24 * 60 * 60 * 1000, limit: 800, maxPending: 192 });
  let cachedRefineriesMemo = null;
  let cachedFabsMemo = null;

  function buildSpatialGrid(items, cellDeg = 1.0) {
    const grid = new Map();
    const keyOf = (r, c) => `${r}:${c}`;
    for (const item of items) {
      const r = Math.floor(item.lat / cellDeg);
      const c = Math.floor(item.lon / cellDeg);
      const k = keyOf(r, c);
      let bucket = grid.get(k);
      if (!bucket) {
        bucket = [];
        grid.set(k, bucket);
      }
      bucket.push(item);
    }
    return {
      add(item) {
        const r = Math.floor(item.lat / cellDeg);
        const c = Math.floor(item.lon / cellDeg);
        const k = keyOf(r, c);
        let bucket = grid.get(k);
        if (!bucket) {
          bucket = [];
          grid.set(k, bucket);
        }
        bucket.push(item);
      },
      nearby(lat, lon) {
        const r0 = Math.floor(lat / cellDeg);
        const c0 = Math.floor(lon / cellDeg);
        const out = [];
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const b = grid.get(keyOf(r0 + dr, c0 + dc));
            if (b) out.push(...b);
          }
        }
        return out;
      },
    };
  }

  let ofmTileTemplate = null;
  let ofmTemplateFetchedAt = 0;
  let ofmTemplateInFlight = null;

  async function resolveOpenFreeMapTemplate({ forceRefresh = false } = {}) {
    const fresh = ofmTileTemplate && Date.now() - ofmTemplateFetchedAt < 6 * 60 * 60 * 1000;
    if (fresh && !forceRefresh) return ofmTileTemplate;
    if (ofmTemplateInFlight && !forceRefresh) return ofmTemplateInFlight;
    ofmTemplateInFlight = (async () => {
      try {
        const res = await fetcher("https://tiles.openfreemap.org/planet", {
          headers: { "user-agent": "Reentry-Global-Intelligence/4.0", accept: "application/json" },
          signal: AbortSignal.timeout(6500),
        });
        if (!res.ok) return ofmTileTemplate;
        const json = await res.json();
        const tpl = Array.isArray(json?.tiles) ? String(json.tiles[0] || "") : "";
        if (
          tpl.startsWith("https://tiles.openfreemap.org/") &&
          tpl.includes("{z}") &&
          tpl.includes("{x}") &&
          tpl.includes("{y}")
        ) {
          ofmTileTemplate = tpl;
          ofmTemplateFetchedAt = Date.now();
        }
        return ofmTileTemplate;
      } catch {
        return ofmTileTemplate;
      } finally {
        ofmTemplateInFlight = null;
      }
    })();
    return ofmTemplateInFlight;
  }

  function extractFilingGeoSplits(sources = []) {
    const regions = [
      ["Americas / US", /\b(?:united states|u\.s\.|americas|north america)\b[^.%]{0,48}?(\d{1,2}(?:\.\d)?)\s*%/i],
      ["Europe / EMEA", /\b(?:europe|emea|germany|united kingdom)\b[^.%]{0,48}?(\d{1,2}(?:\.\d)?)\s*%/i],
      ["Greater China", /\b(?:greater china|china|taiwan)\b[^.%]{0,48}?(\d{1,2}(?:\.\d)?)\s*%/i],
      ["Asia-Pacific", /\b(?:asia[- ]pacific|apac|japan|rest of asia)\b[^.%]{0,48}?(\d{1,2}(?:\.\d)?)\s*%/i],
    ];
    const found = [];
    for (const [label, re] of regions) {
      for (const s of sources) {
        const hay = `${s.title || ""} ${s.content || ""}`;
        const m = hay.match(re);
        if (m) {
          const pct = Number(m[1]);
          if (pct >= 3 && pct <= 98) {
            found.push({
              region: label,
              pct,
              sourceTitle: s.title || "Filing / Research",
              sourceUrl: s.url || null,
            });
            break;
          }
        }
      }
    }
    return found.sort((a, b) => b.pct - a.pct);
  }
  const benchCache = createRequestCache({ ttl: 4 * 60 * 1000, limit: 4 });
  const portfolioRepo = portfolioRepository(db);

  // Stale-while-revalidate macro & benchmark caches hydrated from SQLite for 0ms warm boot.
  // Reject any poisoned macro snapshot with zero live values, and self-heal cached benchmark units.
  const bootSnaps = enableLiveFeeds ? eventStore.loadFeedSnapshots() : {};
  const bootMacroList = bootSnaps.macro?.data?.indicators || bootSnaps.macro?.data?.series || [];
  const bootMacroHasLive = bootMacroList.some((i) => Number.isFinite(i?.latest?.value));
  const bootMacroExpanded = bootMacroList.length >= 30;
  let lastMacroSnapshot = bootMacroHasLive && bootMacroExpanded ? bootSnaps.macro.data : null;
  let lastMacroAt = lastMacroSnapshot ? bootSnaps.macro?.fetchedAt || 0 : 0;

  let lastBenchmarks = {};
  for (const [k, v] of Object.entries(bootSnaps.benchmarks?.data || {})) {
    if (k === "brentSeries") {
      lastBenchmarks[k] = v;
      continue;
    }
    const spec = BENCHMARK_SPEC_BY_KEY.get(k);
    if (spec && v && Number.isFinite(v.value)) {
      lastBenchmarks[k] = {
        ...v,
        unit: NON_CURRENCY_UNITS.has(spec.unit) ? spec.unit : v.unit || spec.unit,
      };
    }
  }
  let macroInFlight = null;
  let macroTimer = null;
  let lastIntelSnapshot = null;
  let lastLiveNodesById = null;

  function mergeMacroSnapshots(prev, next) {
    const prevList = prev?.indicators || prev?.series || [];
    const nextList = next?.indicators || next?.series || [];
    if (!prevList.length) return next;
    const prevById = new Map(prevList.map((i) => [i.id, i]));
    const mergedIndicators = nextList.map((item) => {
      if (Number.isFinite(item?.latest?.value)) return item;
      const old = prevById.get(item.id);
      if (old && Number.isFinite(old?.latest?.value)) {
        return { ...old, status: "stale", checkedAt: next.fetchedAt || Date.now() };
      }
      return item;
    });
    return {
      ...next,
      indicators: mergedIndicators,
      availableCount: mergedIndicators.filter((i) => Number.isFinite(i?.latest?.value)).length,
      totalCount: mergedIndicators.length,
    };
  }

  function refreshMacroInBackground() {
    if (!macro?.snapshot) return Promise.resolve(null);
    if (macroInFlight) return macroInFlight;
    macroInFlight = Promise.resolve()
      .then(() => macro.snapshot())
      .then((snap) => {
        const list = snap?.indicators || snap?.series || [];
        const liveCount = list.filter((i) => Number.isFinite(i?.latest?.value)).length;
        if (snap && liveCount > 0) {
          lastMacroSnapshot = mergeMacroSnapshots(lastMacroSnapshot, snap);
          lastMacroAt = Date.now();
          eventStore.saveFeedSnapshot("macro", lastMacroSnapshot, "live", lastMacroAt);
        }
        return lastMacroSnapshot || snap;
      })
      .catch(() => lastMacroSnapshot)
      .finally(() => {
        macroInFlight = null;
      });
    return macroInFlight;
  }

  async function readMacroWarm({ force = false } = {}) {
    if (!macro?.snapshot) return null;
    const stale = Date.now() - lastMacroAt > 10 * 60 * 1000;
    if (lastMacroSnapshot && !force) {
      if (stale) refreshMacroInBackground().catch(() => {});
      return lastMacroSnapshot;
    }
    const p = refreshMacroInBackground();
    // Wait up to 11s on cold start so multi-source ECB/BIS/US/FRED batches finish cleanly
    return Promise.race([
      p,
      new Promise((resolve) => setTimeout(() => resolve(lastMacroSnapshot), 11000)),
    ]);
  }

  function readPublishedJournalPins() {
    try {
      const rows = db
        .prepare(
          `SELECT a.id AS article_id, a.slug, r.id AS revision_id, r.symbol, r.title, r.body, r.author, r.published_at, r.revision
           FROM articles a
           JOIN article_revisions r ON r.article_id = a.id AND r.revision = a.published_revision
           ORDER BY r.published_at DESC
           LIMIT 40`,
        )
        .all();

      const assetStmt = db.prepare(
        "SELECT symbol, metadata FROM article_revision_assets WHERE revision_id = ? ORDER BY position",
      );

      const pins = [];
      for (const row of rows) {
        const linked = assetStmt.all(row.revision_id).map((a) => a.symbol);
        const symbols = [...new Set([row.symbol, ...linked].filter(Boolean))];
        const geography = resolvedArticleGeography(
          db,
          row.revision_id,
          { title: row.title, body: row.body, symbol: row.symbol },
          true,
        );
        const globeTags = resolvedEditionGlobe(
          db,
          row.revision_id,
          { title: row.title, body: row.body, symbol: row.symbol, assets: symbols.map((s) => ({ symbol: s })) },
          geography,
        );
        const basePin = {
          intType: "HUMINT",
          slug: row.slug,
          title: row.title,
          excerpt: cleanExcerpt(row.body, 190),
          author: row.author,
          publishedAt: row.published_at,
          revision: row.revision,
          symbols,
          geography,
          globe: globeTags,
        };
        const anchors = [];
        const seenAnchor = new Set();
        const addAnchor = (lat, lon, place, anchorId) => {
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
          const k = `${lat.toFixed(1)}:${lon.toFixed(1)}`;
          if (seenAnchor.has(k)) return;
          seenAnchor.add(k);
          anchors.push({ lat, lon, place, anchorId });
        };
        for (const tag of globeTagEntries(globeTags)) {
          addAnchor(tag.lat, tag.lon, tag.label, tag.id);
        }
        if (!anchors.length && geography?.countries?.length > 1) {
          for (const code of geography.countries.slice(0, 4)) {
            const c = COUNTRY_COORDS[String(code || "").toUpperCase()];
            if (c) addAnchor(c.lat, c.lon, c.name || code, code);
          }
        }
        if (!anchors.length) {
          const coords = coordinatesForGeography(geography);
          addAnchor(coords?.lat ?? 20, coords?.lon ?? 12, coords?.name || "Global", "primary");
        }
        for (let idx = 0; idx < Math.min(4, anchors.length); idx++) {
          const a = anchors[idx];
          pins.push({
            ...basePin,
            id: idx === 0 ? row.revision_id : `${row.revision_id}:${a.anchorId}`,
            lat: a.lat,
            lon: a.lon,
            place: a.place,
          });
        }
      }
      return pins;
    } catch {
      return [];
    }
  }

  function readUserAssets(userId) {
    if (!userId) return { holdings: [], watchlist: [], research: [] };
    const holdings = [];
    const seen = new Set();
    try {
      const p = portfolioRepo.get(userId);
      for (const h of p?.state?.holdings || []) {
        const sym = String(h.symbol || "").trim().toUpperCase();
        if (!sym || seen.has(sym)) continue;
        seen.add(sym);
        const shares = Array.isArray(h.lots) ? qty(h) : 0;
        const costBasis = Array.isArray(h.lots) ? basis(h) : 0;
        holdings.push({
          symbol: sym,
          name: h.name || sym,
          exchange: h.exchange || "",
          currency: h.currency || "EUR",
          qty: shares,
          basisEur: costBasis,
          demo: !!h.demo,
          source: "portfolio",
        });
      }
      // Prefer real user holdings whenever present; ignore demo placeholders alongside real positions
      const realOnly = holdings.filter((item) => !item.demo);
      if (realOnly.length > 0 && realOnly.length < holdings.length) {
        holdings.length = 0;
        holdings.push(...realOnly);
      }
    } catch {
      // Ignore if user has no portfolio row yet.
    }

    const watchlist = [];
    try {
      const rows = db
        .prepare("SELECT name, symbols FROM watchlists WHERE user_id = ?")
        .all(userId);
      for (const row of rows) {
        for (const item of parseJSON(row.symbols, [])) {
          const sym = String(
            typeof item === "string" ? item : item?.symbol || "",
          )
            .trim()
            .toUpperCase();
          if (!sym || seen.has(sym)) continue;
          seen.add(sym);
          watchlist.push({
            symbol: sym,
            name: (typeof item === "object" && item?.name) || sym,
            exchange: (typeof item === "object" && item?.exchange) || "",
            source: `watchlist:${row.name}`,
          });
        }
      }
    } catch {
      // Optional.
    }

    const research = [];
    try {
      const rows = db
        .prepare(
          "SELECT symbol, name, metadata FROM research_assets WHERE user_id = ? LIMIT 30",
        )
        .all(userId);
      for (const row of rows) {
        const sym = String(row.symbol || "").trim().toUpperCase();
        if (!sym || seen.has(sym)) continue;
        seen.add(sym);
        const meta = parseJSON(row.metadata, {});
        research.push({
          symbol: sym,
          name: row.name || sym,
          exchange: meta.exchange || "",
          source: "research",
        });
      }
    } catch {
      // Optional.
    }

    return { holdings, watchlist, research };
  }

  function readCapitolRecent() {
    try {
      const row = db
        .prepare("SELECT payload FROM political_feed ORDER BY fetched_at DESC LIMIT 1")
        .get();
      if (!row?.payload) return [];
      const parsed = parseJSON(row.payload, {});
      const list = Array.isArray(parsed.disclosures)
        ? parsed.disclosures
        : Array.isArray(parsed.items)
          ? parsed.items
          : [];
      return list.slice(0, 10).map((d) => ({
        member: d.member || d.representative || d.name || "US Lawmaker",
        chamber: d.chamber || "",
        symbol: d.ticker || d.symbol || "",
        side: d.side || d.type || "",
        amount: d.amount || d.range || "",
        date: d.date || d.filedAt || d.transactionDate || "",
      }));
    } catch {
      return [];
    }
  }

  function readStockSources(userId, symbol) {
    if (!userId) return [];
    try {
      return db
        .prepare(
          `SELECT id, kind, title, url, content, published_at, fetched_at, connector
           FROM research_sources
           WHERE user_id = ? AND symbol = ?
           ORDER BY COALESCE(published_at, fetched_at) DESC
           LIMIT 24`,
        )
        .all(userId, symbol);
    } catch {
      return [];
    }
  }

  function readStockJournal(symbol) {
    try {
      const rows = db
        .prepare(
          `SELECT a.slug, r.id, r.title, r.body, r.author, r.published_at, r.revision, r.symbol
           FROM articles a
           JOIN article_revisions r ON r.article_id = a.id AND r.revision = a.published_revision
           WHERE ${publishedAssetFilter}
           ORDER BY r.published_at DESC
           LIMIT 10`,
        )
        .all(symbol, symbol);
      return rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        title: row.title,
        excerpt: cleanExcerpt(row.body, 210),
        author: row.author,
        publishedAt: row.published_at,
        revision: row.revision,
        geography: resolvedArticleGeography(
          db,
          row.id,
          { title: row.title, body: row.body, symbol: row.symbol },
          true,
        ),
      }));
    } catch {
      return [];
    }
  }

  function readStockScenarios(userId, symbol) {
    if (!userId) return [];
    try {
      const rows = db
        .prepare(
          `SELECT id, title, branches, updated_at
           FROM scenario_sets
           WHERE user_id = ? AND symbol = ?
             AND id NOT IN (SELECT set_id FROM article_revisions)
           ORDER BY updated_at DESC
           LIMIT 8`,
        )
        .all(userId, symbol);
      return rows.map((row) => ({
        id: row.id,
        title: row.title,
        branches: parseJSON(row.branches, []).map((b) => ({
          label: b.label || b.condition || "Branch",
          condition: b.condition || "",
          low: b.low ?? b.min ?? null,
          high: b.high ?? b.max ?? null,
          currency: b.currency || "",
        })),
        updatedAt: row.updated_at,
      }));
    } catch {
      return [];
    }
  }

  async function fetchLiveBenchmarks() {
    if (!enableLiveFeeds || (!market?.rawQuote && !market?.quote)) return {};
    return benchCache("benchmarks", async () => {
      const fetchOne = (sym) =>
        Promise.race([
          Promise.resolve()
            .then(() => (market.rawQuote ? market.rawQuote(sym) : market.quote(sym)))
            .catch(() => null),
          new Promise((resolve) => setTimeout(() => resolve(null), 5500)),
        ]);

      const out = {};
      let cursor = 0;
      const worker = async () => {
        while (cursor < BENCHMARK_SYMBOLS.length) {
          const b = BENCHMARK_SYMBOLS[cursor++];
          const q = await fetchOne(b.symbol);
          if (!q) continue;
          const val = Number.isFinite(q.originalPrice) ? q.originalPrice : q.price;
          if (!Number.isFinite(val)) continue;
          const prev = Number.isFinite(q.previousClose) ? q.previousClose : null;
          const changePct =
            prev && prev > 0 ? Number((((val - prev) / prev) * 100).toFixed(2)) : null;
          // Preserve explicit FX/yield/index units so Yahoo's "USD" metadata never turns EUR/USD into "$1.1"
          const resolvedUnit = NON_CURRENCY_UNITS.has(b.unit)
            ? b.unit
            : q.originalCurrency || q.currency || b.unit;
          out[b.key] = {
            symbol: b.symbol,
            label: b.label,
            value: val,
            changePct,
            unit: resolvedUnit,
            time: q.time || null,
          };
        }
      };

      const brentHistPromise = market.history
        ? Promise.race([
            Promise.resolve()
              .then(() => market.history("BZ=F", "3mo"))
              .catch(() => null),
            new Promise((resolve) => setTimeout(() => resolve(null), 5500)),
          ])
        : Promise.resolve(null);

      await Promise.all([
        ...Array.from({ length: 6 }, () => worker()),
        brentHistPromise.then((brentHist) => {
          if (brentHist?.points?.length >= 2) {
            out.brentSeries = brentHist.points.slice(-36).map((p) => p.price);
          }
        }),
      ]);

      if (Object.keys(out).length > 0) {
        lastBenchmarks = { ...lastBenchmarks, ...out };
        eventStore.saveFeedSnapshot("benchmarks", lastBenchmarks, "live", Date.now());
      }
      return lastBenchmarks;
    }).catch(() => lastBenchmarks);
  }

  async function overview(userId, { force = false } = {}) {
    const [macroRes, intel, benchmarks] = await Promise.all([
      readMacroWarm({ force }),
      intelFeeds.collectAll({ force }),
      fetchLiveBenchmarks(),
    ]);
    lastIntelSnapshot = intel;

    const macroList = macroRes?.indicators || macroRes?.series || [];
    const macroById = {};
    const macroByIdFull = {};
    for (const series of macroList) {
      if (!series?.id) continue;
      macroByIdFull[series.id] = series;
      macroById[series.id] = {
        id: series.id,
        label: series.label,
        group: series.group || "",
        region: series.region || "",
        value: series.latest?.value ?? null,
        date: series.latest?.date ?? null,
        unit: series.unit,
        change: series.change ?? series.delta ?? null,
        stale: series.status === "stale" || !!series.stale,
        status: series.status || (series.latest?.value != null ? "available" : "unavailable"),
        provider: series.provider || macroRes?.provider || "FRED",
        providerKey: series.providerKey || "fred",
        source: series.source,
        points: Array.isArray(series.points)
          ? series.points.slice(-24).map((p) => (typeof p === "number" ? p : p.value))
          : [],
      };
    }

    const journalPins = readPublishedJournalPins();
    const capitolRecent = readCapitolRecent();
    const userAssets = readUserAssets(userId);

    // Price up to 12 portfolio holdings in parallel for real EUR weight calculation
    const pricedHoldings = await Promise.all(
      userAssets.holdings.slice(0, 20).map(async (h, idx) => {
        let quote = null;
        if (enableLiveFeeds && market?.quote && idx < 12) {
          try {
            quote = await Promise.race([
              Promise.resolve().then(() => market.quote(h.symbol)),
              new Promise((resolve) => setTimeout(() => resolve(null), 2200)),
            ]);
          } catch {
            quote = null;
          }
        }
        const valueEur =
          quote && Number.isFinite(quote.price) && h.qty > 0
            ? quote.price * h.qty
            : h.basisEur;
        return { ...h, quote, valueEur };
      }),
    );

    // Map live benchmark symbols for hotspot cross-asset market proxy strips
    const benchBySymbol = new Map();
    for (const b of Object.values(benchmarks)) {
      if (b && b.symbol && Number.isFinite(b.value)) {
        benchBySymbol.set(b.symbol, b);
      }
    }

    const macroAnalytics = buildMacroAnalytics(macroByIdFull, benchBySymbol);
    const cbByNodeId = new Map();
    for (const cb of macroAnalytics.centralBankMatrix || []) {
      if (cb.nodeId && !cbByNodeId.has(cb.nodeId)) cbByNodeId.set(cb.nodeId, cb);
    }

    const cpByPortId = intel.chokepoints?.byPortId || {};
    const maritimeChokepoints = MARITIME_CHOKEPOINT_PROFILES.map((cp) => {
      const live = cpByPortId[cp.portid] || null;
      const hasLiveCoords = live && isValidRealCoord(live.lat, live.lon);
      return {
        ...cp,
        lat: hasLiveCoords ? live.lat : cp.lat,
        lon: hasLiveCoords ? live.lon : cp.lon,
        liveTransit: live,
        avg7dTotal: live?.avg7dTotal ?? null,
        avg7dTanker: live?.avg7dTanker ?? null,
        avg7dContainer: live?.avg7dContainer ?? null,
        avg7dDryBulk: live?.avg7dDryBulk ?? null,
        avg7dTons: live?.avg7dTons ?? null,
        annualTotal: live?.annualTotal ?? null,
        deltaVsBaselinePct: live?.deltaVsBaselinePct ?? null,
        vesselMixPct: live?.vesselMixPct || null,
        industries: live?.industries?.length ? live.industries : [],
        sparkline: live?.sparkline || [],
        latestDate: live?.latestDate || "",
        url: "https://portwatch.imf.org/",
      };
    });
    const chokepointByCanonicalNode = new Map(
      maritimeChokepoints
        .filter((cp) => cp.canonicalNodeId)
        .map((cp) => [cp.canonicalNodeId, cp]),
    );
    const chokepointByKey = new Map();
    for (const cp of maritimeChokepoints) {
      chokepointByKey.set(cp.id, cp);
      if (cp.canonicalNodeId) chokepointByKey.set(cp.canonicalNodeId, cp);
    }

    // Hydrate Conflict Theaters FIRST so live theater status/intensity can feed nodes, corridors & conflictMeta
    const conflictTheaters = (() => {
      const nowMs = Date.now();
      const dayMs = 86_400_000;
      const allTemplates = [
        ...CONFLICT_THEATERS,
        ...(intel.conflictEmergingTheaters || []),
      ];
      const hydrated = allTemplates.map((t) => {
        const dispatches = intel.conflictDispatchesByTheater?.[t.id] || t.dispatches || [];
        const matchedEvents = (intel.conflictEvents || []).filter((e) => e.theaterId === t.id);
        const recent24h = matchedEvents.filter(
          (e) => e.publishedAt && nowMs - e.publishedAt <= dayMs,
        ).length;
        const criticalHits = matchedEvents.filter((e) => e.severity === "critical").length;
        const uniqueWires = new Set(dispatches.map((d) => d.publisher).filter(Boolean)).size;
        const wiki = intel.conflictWikiStats?.[t.id] || null;
        // Dynamic real-time intensity (0-100): transparent baseline floor + live wire velocity/severity boost
        const floor = t.baseFloor ?? 50;
        const rawLiveBoost =
          Math.min(18, matchedEvents.length * 2.2) +
          Math.min(10, recent24h * 2.5) +
          Math.min(8, criticalHits * 1.6) +
          Math.min(6, uniqueWires * 1.4);
        const intensity = Math.max(20, Math.min(99, Math.round(floor + rawLiveBoost)));
        const intensitySource =
          matchedEvents.length > 0 || dispatches.length > 0
            ? "live-wires+baseline"
            : "curated-baseline";
        const status = t.isDynamic
          ? "emerging"
          : t.baseStatus === "war"
            ? "war"
            : t.baseStatus === "active"
              ? "active"
              : (t.baseStatus === "escalated" || (intensity >= 68 && recent24h >= 2 && criticalHits >= 2))
                ? "escalated"
                : "flashpoint";
        const severity =
          status === "war" || (status === "active" && (criticalHits >= 3 || intensity >= 82))
            ? "critical"
            : status === "active" || status === "escalated" || status === "emerging" || intensity >= 58
              ? "elevated"
              : "normal";

        // Real 7-day rolling activity series built from real dispatch timestamps (zero static numbers)
        const activitySeries = new Array(7).fill(0);
        for (const ev of matchedEvents) {
          const ts = ev.publishedAt || nowMs;
          const daysAgo = Math.floor((nowMs - ts) / dayMs);
          if (daysAgo >= 0 && daysAgo < 7) {
            activitySeries[6 - daysAgo] += 1;
          }
        }
        const lastActivityAt =
          matchedEvents.reduce((mx, e) => Math.max(mx, e.publishedAt || 0), 0) ||
          dispatches.reduce((mx, d) => Math.max(mx, d.publishedAt || 0), 0) ||
          null;

        const nearbyRefineries = GLOBAL_REFINERIES.filter(
          (r) => haversineKm({ lat: t.lat, lon: t.lon }, { lat: r.lat, lon: r.lon }) <= 520,
        )
          .slice(0, 4)
          .map((r) => ({ id: r.id, name: r.shortName || r.name, category: r.category }));
        const nearbyChokepoints = MARITIME_CHOKEPOINT_PROFILES.filter(
          (cp) =>
            (t.chokepointIds || []).includes(cp.canonicalNodeId || cp.id) ||
            haversineKm({ lat: t.lat, lon: t.lon }, { lat: cp.lat, lon: cp.lon }) <= 650,
        )
          .slice(0, 3)
          .map((cp) => ({ id: cp.id, name: cp.shortName || cp.name, tradeShare: cp.tradeShare }));
        const liveProxies = (t.marketProxies || [])
          .map((sym) => {
            const b = benchBySymbol.get(sym);
            return b
              ? {
                  symbol: b.symbol,
                  label: b.label,
                  price: b.value,
                  value: b.value,
                  changePct: b.changePct ?? null,
                  unit: b.unit,
                }
              : { symbol: sym, label: sym, price: null, value: null, changePct: null, unit: "" };
          })
          .slice(0, 4);

        const normalizedBase = normalizeConflictTheater({
          ...t,
          status,
          intensity,
        });

        return {
          ...normalizedBase,
          sourceLinks: resolveConflictSourceLinks(t.actorSources),
          severity,
          baseIntensityFloor: floor,
          liveIntensityBoost: Math.max(0, normalizedBase.intensity - floor),
          intensitySource,
          liveEventCount: matchedEvents.length,
          recent24hCount: recent24h,
          corroboratingWires: uniqueWires,
          lastActivityAt,
          activitySeries,
          wikiStats: wiki,
          dispatches: dispatches.slice(0, 10),
          nearbyRefineries,
          nearbyChokepoints,
          liveProxies,
        };
      });
      hydrated.sort((a, b) => {
        // Active wars & armed insurgencies always rank above peacetime flashpoints
        const tierRank = (x) => (x.status === "war" ? 3 : x.status === "active" ? 2 : x.status === "emerging" ? 1 : 0);
        return (
          tierRank(b) - tierRank(a) ||
          (b.intensity || 0) - (a.intensity || 0) ||
          (b.liveEventCount || 0) - (a.liveEventCount || 0)
        );
      });
      return hydrated;
    })();

    // Pre-compute live operational status for canonical nodes so portfolio & tracked stocks inherit live status
    const liveStatusMetaByNodeId = new Map();
    for (const node of GLOBE_NODES) {
      const liveHeadlines = intel.headlinesByNode[node.id] || [];
      const nearbyGeoint = [
        ...(intel.seismicEvents || []),
        ...(intel.earthEvents || []),
        ...(intel.volcanoEvents || []),
      ].filter((g) => g.nearestNode?.id === node.id);
      const relatedCyber =
        node.id === "silicon-valley" || node.id === "us-tariff-corridor"
          ? [
              ...(intel.cyberEvents || []).slice(0, 4),
              ...(intel.icsEvents || []).slice(0, 2),
              ...(intel.cloudIncidents || []).slice(0, 2),
            ]
          : [];
      const linkedCp = chokepointByCanonicalNode.get(node.id) || null;
      const linkedTheaters = conflictTheaters.filter(
        (t) =>
          (t.chokepointIds || []).includes(node.id) ||
          haversineKm({ lat: node.lat, lon: node.lon }, { lat: t.lat, lon: t.lon }) <= 480,
      );
      const statusReasons = [];
      let liveRank = 0; // 0 = open, 1 = elevated, 2 = critical

      if (linkedCp && Number.isFinite(linkedCp.deltaVsBaselinePct)) {
        if (linkedCp.deltaVsBaselinePct <= -25) {
          liveRank = Math.max(liveRank, 2);
          statusReasons.push(`IMF PortWatch transit ${linkedCp.deltaVsBaselinePct}% vs baseline`);
        } else if (linkedCp.deltaVsBaselinePct <= -12) {
          liveRank = Math.max(liveRank, 1);
          statusReasons.push(`IMF PortWatch transit ${linkedCp.deltaVsBaselinePct}% vs baseline`);
        }
      }
      for (const th of linkedTheaters) {
        if (th.status === "war" && (th.recent24hCount > 0 || th.liveEventCount >= 3)) {
          liveRank = Math.max(liveRank, 2);
          statusReasons.push(`${th.shortName} active war (${th.liveEventCount} live dispatches)`);
        } else if (
          (th.status === "active" || th.status === "escalated" || th.status === "emerging") &&
          th.liveEventCount > 0
        ) {
          liveRank = Math.max(liveRank, 1);
          statusReasons.push(`${th.shortName} ${th.status} (${th.liveEventCount} live dispatches)`);
        }
      }
      const majorSeismic = nearbyGeoint.find(
        (g) => (g.type === "seismic" && (g.magnitude || 0) >= 6.0) || g.tsunami,
      );
      if (majorSeismic) {
        liveRank = Math.max(liveRank, 2);
        statusReasons.push(`USGS M${majorSeismic.magnitude} near hub`);
      } else if (nearbyGeoint.length >= 2) {
        liveRank = Math.max(liveRank, 1);
        statusReasons.push(`${nearbyGeoint.length} active GEOINT hazards nearby`);
      }
      if (relatedCyber.some((c) => c.active || c.ransomware)) {
        liveRank = Math.max(liveRank, 1);
        statusReasons.push("Active CYBINT / cloud disruption");
      }
      const criticalNews = liveHeadlines.filter((h) => h.severity === "critical").length;
      if (criticalNews >= 2) {
        liveRank = Math.max(liveRank, 1);
        statusReasons.push(`${criticalNews} critical wire alerts`);
      }

      const hasLiveSignalInput =
        statusReasons.length > 0 ||
        (linkedCp && Number.isFinite(linkedCp.avg7dTotal)) ||
        linkedTheaters.some((t) => t.liveEventCount > 0) ||
        liveHeadlines.length > 0;
      const baseRank = node.status === "critical" ? 2 : node.status === "elevated" ? 1 : 0;
      const finalRank = statusReasons.length > 0 ? Math.max(liveRank, baseRank) : baseRank;
      const computedStatus = finalRank >= 2 ? "critical" : finalRank === 1 ? "elevated" : "open";
      const statusSource =
        statusReasons.length > 0
          ? "live-telemetry"
          : hasLiveSignalInput
            ? "live-verified-baseline"
            : "curated-baseline";
      liveStatusMetaByNodeId.set(node.id, {
        ...node,
        baseStatus: node.status,
        status: computedStatus,
        statusSource,
        statusReasons: statusReasons.slice(0, 3),
        liveHeadlines,
        nearbyGeoint,
        relatedCyber,
        linkedCp,
      });
    }
    lastLiveNodesById = liveStatusMetaByNodeId;

    const portfolioConstellation = buildPortfolioGlobalConstellation({
      holdings: pricedHoldings,
      journalPins,
      cyberAlerts: intel.cyberEvents,
      geointAlerts: [...intel.seismicEvents, ...intel.earthEvents],
      osintByNode: intel.headlinesByNode,
      liveNodesById: liveStatusMetaByNodeId,
    });

    const allTracked = [
      ...userAssets.holdings,
      ...userAssets.watchlist,
      ...userAssets.research,
    ].slice(0, 24);

    const trackedStocks = allTracked.map((asset) => {
      const pfMatch = portfolioConstellation.holdings.find(
        (h) => h.symbol === asset.symbol,
      );
      if (pfMatch) {
        return {
          symbol: pfMatch.symbol,
          name: pfMatch.name,
          exchange: pfMatch.exchange,
          source: "portfolio",
          weightPct: pfMatch.weightPct,
          sector: pfMatch.sector,
          origin: pfMatch.origin,
          liveSignalCount: pfMatch.liveSignalCount,
          exposedNodeIds: pfMatch.exposedNodeIds,
          topChannel: pfMatch.topChannel,
        };
      }
      const profile = buildStockGlobalProfile({
        symbol: asset.symbol,
        name: asset.name,
        exchange: asset.exchange,
        journalArticles: journalPins.filter((j) =>
          j.symbols.includes(asset.symbol),
        ),
        cyberAlerts: intel.cyberEvents,
        geointAlerts: [...intel.seismicEvents, ...intel.earthEvents],
        osintByNode: intel.headlinesByNode,
        liveNodesById: liveStatusMetaByNodeId,
      });
      return {
        symbol: asset.symbol,
        name: asset.name,
        exchange: asset.exchange,
        source: asset.source,
        weightPct: null,
        sector: profile.sector,
        origin: profile.origin,
        liveSignalCount: profile.liveSignalCount,
        exposedNodeIds: profile.exposures.map((e) => e.nodeId).filter(Boolean),
        topChannel: profile.exposures[0]?.channel || "",
      };
    });

    const nodes = GLOBE_NODES.map((node) => {
      const liveMeta = liveStatusMetaByNodeId.get(node.id);
      const macroMetrics = (node.macroIds || [])
        .map((id) => macroById[id])
        .filter(Boolean);
      const relatedJournal = journalPins.filter((j) => {
        const countries = j.geography?.countries || [];
        return (
          countries.some((c) => {
            const loc = inferListingLocation(`X.${c}`);
            return (
              Math.abs(loc.lat - node.lat) < 7 &&
              Math.abs(loc.lon - node.lon) < 9
            );
          }) ||
          node.keywords?.some((kw) =>
            `${j.title} ${j.excerpt}`.toLowerCase().includes(kw),
          )
        );
      });
      const relatedTracked = trackedStocks.filter((s) =>
        s.exposedNodeIds.includes(node.id),
      );
      const liveHeadlines = liveMeta?.liveHeadlines || [];
      const wireSources = intel.wireSourcesByNode?.[node.id] || [];
      const nearbyGeoint = liveMeta?.nearbyGeoint || [];
      const relatedCyber = liveMeta?.relatedCyber || [];
      const proxyQuotes = (HOTSPOT_MARKET_PROXIES[node.id] || [])
        .map((sym) => benchBySymbol.get(sym))
        .filter(Boolean);
      const portfolioExposure =
        portfolioConstellation.portfolioByNodeId[node.id] || null;
      const intType =
        node.kind === "policy"
          ? "FININT"
          : node.kind === "flashpoint"
            ? "OSINT"
            : node.kind === "hub" &&
                ["hsinchu-tsmc", "seoul-memory", "silicon-valley", "tokyo-precision"].includes(
                  node.id,
                )
              ? "TECHINT"
              : "GEOINT";

      const linkedCp = liveMeta?.linkedCp || null;
      const centralBankProfile = cbByNodeId.get(node.id) || null;
      return {
        ...node,
        baseStatus: liveMeta?.baseStatus || node.status,
        status: liveMeta?.status || node.status,
        statusSource: liveMeta?.statusSource || "curated-baseline",
        statusReasons: liveMeta?.statusReasons || [],
        intType,
        macroMetrics,
        centralBankProfile,
        proxyQuotes,
        portfolioExposure,
        liveHeadlines,
        wireSources,
        journalRefs: relatedJournal.slice(0, 5),
        exposedStocks: relatedTracked.slice(0, 8),
        nearbyGeoint: nearbyGeoint.slice(0, 4),
        relatedCyber,
        capitolFilings:
          node.id === "us-tariff-corridor" ? capitolRecent.slice(0, 6) : [],
        chokepointTransit: linkedCp
          ? {
              portid: linkedCp.portid,
              tradeShare: linkedCp.tradeShare,
              commodities: linkedCp.commodities,
              bypassRoute: linkedCp.bypassRoute,
              avg7dTotal: linkedCp.avg7dTotal,
              avg7dTanker: linkedCp.avg7dTanker,
              avg7dContainer: linkedCp.avg7dContainer,
              avg7dDryBulk: linkedCp.avg7dDryBulk,
              avg7dTons: linkedCp.avg7dTons,
              annualTotal: linkedCp.annualTotal,
              deltaVsBaselinePct: linkedCp.deltaVsBaselinePct,
              vesselMixPct: linkedCp.vesselMixPct,
              industries: linkedCp.industries,
              sparkline: linkedCp.sparkline,
              latestDate: linkedCp.latestDate,
            }
          : null,
      };
    });

    const breakingSignals = [
      ...(intel.stormTracks || []).slice(0, 4),
      ...(intel.iodaOutages || []).slice(0, 4),
      ...(intel.cloudIncidents || []).filter((c) => c.active).slice(0, 4),
      ...(intel.policyEvents || []).slice(0, 6),
      ...(intel.maritimeEvents || []).slice(0, 6),
      ...(intel.centralBankEvents || []).slice(0, 5),
      ...(intel.osintEvents || []).slice(0, 10),
      ...(intel.cyberEvents || []).slice(0, 8),
      ...(intel.icsEvents || []).slice(0, 4),
      ...(intel.cloudIncidents || []).slice(0, 4),
      ...(intel.seismicEvents || []).slice(0, 6),
      ...(intel.earthEvents || []).slice(0, 5),
      ...(intel.volcanoEvents || []).slice(0, 4),
      ...(intel.sec8kEvents || []).slice(0, 4),
      ...(intel.socmintEvents || []).slice(0, 4),
    ]
      .filter((item, idx, arr) => arr.findIndex((x) => x.id === item.id) === idx)
      .sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0))
      .slice(0, 48);

    // Annotate Cloud & AI regions with power specs, live PCH IXP Tbps, PeeringDB DC counts & cloud incidents
    const liveIxps = intel.peering?.topIxps || [];
    const liveDcs =
      intel.peering?.dcFacilities?.length > 0
        ? intel.peering.dcFacilities
        : FLAGSHIP_COLOCATION_DCS;
    const liveDcCountries =
      intel.peering?.dcFacilities?.length > 0
        ? intel.peering.dcCountries
        : new Set(FLAGSHIP_COLOCATION_DCS.map((d) => d.country)).size;
    const cloudRegions = CLOUD_AI_REGIONS.map((reg) => {
      const incidents = (intel.cloudIncidents || []).filter(
        (inc) => inc.regionId === reg.id,
      );
      const hasActive = incidents.some((i) => i.active);
      const nearIxps = liveIxps.filter(
        (ix) => haversineKm(reg.lat, reg.lon, ix.lat, ix.lon) <= 220,
      );
      const nearDcs = liveDcs.filter(
        (dc) => haversineKm(reg.lat, reg.lon, dc.lat, dc.lon) <= 180,
      );
      const liveIxpPeakTbps = nearIxps.length
        ? Number(nearIxps.reduce((s, ix) => s + (ix.peakTbps || 0), 0).toFixed(2))
        : null;
      const liveIxpAvgTbps = nearIxps.length
        ? Number(nearIxps.reduce((s, ix) => s + (ix.avgTbps || 0), 0).toFixed(2))
        : null;
      const liveIxpPeers = nearIxps.length
        ? nearIxps.reduce((s, ix) => s + (ix.peers || 0), 0)
        : null;
      const liveDcCount = nearDcs.length || null;
      const liveDcNetworks = nearDcs.length
        ? nearDcs.reduce((s, dc) => s + (dc.nets || 0), 0)
        : null;
      return {
        id: reg.id,
        code: reg.code,
        name: reg.name,
        shortName: reg.shortName,
        subType: reg.subType,
        region: reg.region,
        powerGw: reg.powerGw || 0.4,
        isAiSupercluster: !!reg.isAiSupercluster,
        providers: reg.providers || [],
        gpuSpec: reg.gpuSpec || "",
        ixp: reg.ixp || "",
        liveIxpPeakTbps,
        liveIxpAvgTbps,
        liveIxpPeers,
        liveTopIxpName: nearIxps[0]?.name || null,
        liveDcCount,
        liveDcNetworks,
        liveTopDcName: nearDcs[0]?.name || null,
        lat: reg.lat,
        lon: reg.lon,
        symbols: reg.symbols,
        summary: reg.summary,
        status: hasActive ? "critical" : incidents.length ? "elevated" : "open",
        incidents: incidents.slice(0, 3),
      };
    });

    // Annotate Energy/LNG/Nuclear hubs with live GIE AGSI+ storage fill % AND live Fraunhofer/UK power grid GW & €/MWh
    const euCountries = intel.euGas?.euStorage?.countries || {};
    const gridByCountry = intel.powerGrids?.byCountry || {};
    const energyTerminals = ENERGY_LNG_TERMINALS.map((term) => {
      const storage = term.countryCode ? euCountries[term.countryCode] || null : null;
      const grid = term.countryCode ? gridByCountry[term.countryCode] || null : null;
      return {
        ...term,
        storageFillPct: storage?.fullPct ?? null,
        storageTwh: storage?.gasInStorageTwh ?? null,
        storageTrendPct: storage?.trendPct ?? null,
        gridTotalGw: grid?.totalGw ?? null,
        gridCleanPct: grid?.cleanPct ?? null,
        gridSpotEurMwh: grid?.spotEurMwh ?? null,
        gridNuclearGw: grid?.nuclearGw ?? null,
        gridGasGw: grid?.gasGw ?? null,
      };
    });

    const subseaCables =
      intel.subseaLiveCables?.length > 0 ? intel.subseaLiveCables : SUBSEA_CABLES;
    const subseaLandingPoints = intel.subseaLandingPoints || [];
    const totalFlagshipTbps = FLAGSHIP_CABLE_SPECS.reduce(
      (s, c) => s + (c.capacityTbps || 0),
      0,
    );
    const subseaMeta = {
      totalCatalogCount:
        intel.subseaTotalCatalogCount || SUBSEA_CABLES.length,
      renderedCount: subseaCables.length,
      landingsCount: SUBSEA_LANDING_HUBS.length,
      totalLandingPoints: subseaLandingPoints.length,
      totalFlagshipTbps,
      live: (intel.subseaLiveCables?.length || 0) > 0,
    };

    // Peek cached NASA FIRMS 375m thermal hotspots (0ms, no network) for live industrial & pipeline correlation
    const firmsThermalPoints = satelliteService.peek()?.firms?.thermalPoints || [];
    const findNearbyThermal = (lat, lon, maxKm = 28) => {
      let count = 0;
      let maxFrp = 0;
      for (const pt of firmsThermalPoints) {
        if (Math.abs(pt.lat - lat) > 0.45 || Math.abs(pt.lon - lon) > 0.65) continue;
        if (haversineKm({ lat, lon }, { lat: pt.lat, lon: pt.lon }) <= maxKm) {
          count += pt.count || 1;
          if ((pt.maxFrp || 0) > maxFrp) maxFrp = pt.maxFrp || 0;
        }
      }
      return { liveThermalCount: count, liveMaxFrp: maxFrp > 0 ? Math.round(maxFrp) : null };
    };

    // Merge 105 Authoritative Flagship Refineries with live Climate TRACE v6 + Wikidata oil registry
    // using O(N) 1° spatial grid deduplication + reference memoization (eliminates ~940k haversine calls/req).
    const liveRefItems = intel.wikidataRefineries || [];
    let refineries;
    let refineriesMeta;
    if (
      cachedRefineriesMemo &&
      cachedRefineriesMemo.liveRefItems === liveRefItems &&
      cachedRefineriesMemo.firmsThermalPoints === firmsThermalPoints &&
      cachedRefineriesMemo.inventoryYear === (intel.refineriesInventoryYear || null)
    ) {
      refineries = cachedRefineriesMemo.refineries;
      refineriesMeta = cachedRefineriesMemo.refineriesMeta;
    } else {
      const ctOilGrid = buildSpatialGrid(
        liveRefItems.filter((r) => r.climateTrace && r.category === "oil"),
        0.5,
      );
      const enrichedFlagships = GLOBAL_REFINERIES.map((fl) => {
        const thermal = firmsThermalPoints.length
          ? findNearbyThermal(fl.lat, fl.lon, 28)
          : { liveThermalCount: 0, liveMaxFrp: null };
        if (fl.category !== "oil") {
          return {
            ...fl,
            ...thermal,
            dataProvenance: thermal.liveThermalCount > 0 ? "curated+firms" : "curated-flagship",
          };
        }
        let match = null;
        let matchDist = Infinity;
        for (const ct of ctOilGrid.nearby(fl.lat, fl.lon)) {
          const d = haversineKm({ lat: fl.lat, lon: fl.lon }, { lat: ct.lat, lon: ct.lon });
          if (d < 18 && d < matchDist) {
            match = ct;
            matchDist = d;
          }
        }
        if (!match) {
          return {
            ...fl,
            ...thermal,
            dataProvenance: thermal.liveThermalCount > 0 ? "curated+firms" : "curated-flagship",
          };
        }
        const adoptExactSatelliteCentroid =
          matchDist <= 8 && isValidRealCoord(match.lat, match.lon);
        return {
          ...fl,
          ...thermal,
          lat: adoptExactSatelliteCentroid ? match.lat : fl.lat,
          lon: adoptExactSatelliteCentroid ? match.lon : fl.lon,
          annualThroughput: match.annualThroughput || "",
          utilizationPct: match.utilizationPct ?? null,
          co2eMtYr: match.co2eMtYr || "",
          emissionsIntensity: match.emissionsIntensity || "",
          climateTraceEnriched: true,
          dataProvenance: "curated+climatetrace",
        };
      });

      const acceptedRefs = [...enrichedFlagships];
      const refGrid = buildSpatialGrid(acceptedRefs, 0.5);
      for (const item of liveRefItems) {
        const threshKm = item.climateTrace ? 10 : 16;
        const dup = refGrid
          .nearby(item.lat, item.lon)
          .some(
            (ex) =>
              (ex.category === item.category || (!item.climateTrace && ex.category === "oil")) &&
              haversineKm({ lat: ex.lat, lon: ex.lon }, { lat: item.lat, lon: item.lon }) < threshKm,
          );
        if (!dup) {
          const entry = {
            ...item,
            dataProvenance: item.climateTrace ? "live-climatetrace" : "live-wikidata",
          };
          acceptedRefs.push(entry);
          refGrid.add(entry);
        }
      }
      refineries = acceptedRefs;
      refineriesMeta = {
        totalCount: refineries.length,
        flagshipCount: GLOBAL_REFINERIES.length,
        oilCount: refineries.filter((r) => r.category === "oil").length,
        gasCount: refineries.filter((r) => r.category === "gas").length,
        petrochemCount: refineries.filter((r) => r.category === "petrochem").length,
        reeCount: refineries.filter((r) => r.category === "ree").length,
        metalsCount: refineries.filter((r) => r.category === "metals").length,
        climateTraceCount: refineries.filter((r) => r.climateTrace || r.climateTraceEnriched).length,
        inventoryYear: intel.refineriesInventoryYear || null,
        countriesCount: new Set(refineries.map((r) => r.country).filter(Boolean)).size,
      };
      cachedRefineriesMemo = {
        liveRefItems,
        firmsThermalPoints,
        inventoryYear: intel.refineriesInventoryYear || null,
        refineries,
        refineriesMeta,
      };
    }

    // Merge Exhaustive Flagship Semiconductor Fabs & Critical Minerals with live Climate TRACE v6 mines
    // using O(N) spatial grid deduplication + reference memoization.
    const liveMines = intel.climateTraceMines || [];
    let fabMinerals;
    let fabMineralsMeta;
    if (
      cachedFabsMemo &&
      cachedFabsMemo.liveMines === liveMines &&
      cachedFabsMemo.firmsThermalPoints === firmsThermalPoints &&
      cachedFabsMemo.inventoryYear === (intel.miningInventoryYear || null)
    ) {
      fabMinerals = cachedFabsMemo.fabMinerals;
      fabMineralsMeta = cachedFabsMemo.fabMineralsMeta;
    } else {
      const acceptedFabsMinerals = FAB_MINERAL_HUBS.map((fl) => {
        const thermal = firmsThermalPoints.length
          ? findNearbyThermal(fl.lat, fl.lon, 28)
          : { liveThermalCount: 0, liveMaxFrp: null };
        return {
          ...fl,
          ...thermal,
          dataProvenance: thermal.liveThermalCount > 0 ? "curated+firms" : "curated-flagship",
        };
      });
      const fabGrid = buildSpatialGrid(acceptedFabsMinerals, 0.5);
      for (const mine of liveMines) {
        const dup = fabGrid
          .nearby(mine.lat, mine.lon)
          .some(
            (ex) =>
              ex.category === mine.category &&
              haversineKm({ lat: ex.lat, lon: ex.lon }, { lat: mine.lat, lon: mine.lon }) < 10,
          );
        if (!dup) {
          const entry = {
            ...mine,
            dataProvenance: "live-climatetrace",
          };
          acceptedFabsMinerals.push(entry);
          fabGrid.add(entry);
        }
      }
      fabMinerals = acceptedFabsMinerals;
      fabMineralsMeta = {
        totalCount: fabMinerals.length,
        flagshipCount: FAB_MINERAL_HUBS.length,
        fabCount: fabMinerals.filter((f) => f.category === "fab").length,
        batteryCount: fabMinerals.filter((f) => f.category === "battery").length,
        reeUraniumCount: fabMinerals.filter((f) => f.category === "ree_uranium").length,
        copperCount: fabMinerals.filter((f) => f.category === "copper").length,
        bauxiteIronCount: fabMinerals.filter((f) => f.category === "bauxite_iron").length,
        climateTraceCount: fabMinerals.filter((f) => f.climateTrace).length,
        inventoryYear: intel.miningInventoryYear || null,
        countriesCount: new Set(fabMinerals.map((f) => f.country).filter(Boolean)).size,
      };
      cachedFabsMemo = {
        liveMines,
        firmsThermalPoints,
        inventoryYear: intel.miningInventoryYear || null,
        fabMinerals,
        fabMineralsMeta,
      };
    }

    // Live-enrich Shipping Corridors with IMF PortWatch chokepoint telemetry + active conflicts & cyclones
    const liveCorridors = GLOBE_CORRIDORS.map((c) => {
      let shipsSum = 0;
      let hasLiveShips = false;
      let worstDelta = null;
      const activeDisruptions = [];
      for (const cpId of c.chokepoints || []) {
        const cp = chokepointByKey.get(cpId);
        if (cp && Number.isFinite(cp.avg7dTotal)) {
          shipsSum += cp.avg7dTotal;
          hasLiveShips = true;
        }
        if (cp && Number.isFinite(cp.deltaVsBaselinePct)) {
          if (worstDelta === null || cp.deltaVsBaselinePct < worstDelta) {
            worstDelta = cp.deltaVsBaselinePct;
          }
          if (cp.deltaVsBaselinePct <= -12) {
            activeDisruptions.push({
              id: cp.id,
              name: cp.shortName || cp.name,
              reason: `IMF PortWatch ${cp.deltaVsBaselinePct}% vs baseline`,
              severity: cp.deltaVsBaselinePct <= -25 ? "critical" : "elevated",
            });
          }
        }
        const liveNode = liveStatusMetaByNodeId.get(cpId);
        if (liveNode && liveNode.statusSource === "live-telemetry" && liveNode.statusReasons?.length) {
          activeDisruptions.push({
            id: liveNode.id,
            name: liveNode.shortName || liveNode.name,
            reason: liveNode.statusReasons[0],
            severity: liveNode.status,
          });
        }
      }
      for (const storm of intel.stormTracks || []) {
        const near = (c.waypoints || []).some(
          ([lat, lon]) => haversineKm({ lat, lon }, { lat: storm.lat, lon: storm.lon }) <= 650,
        );
        if (near) {
          activeDisruptions.push({
            id: storm.id,
            name: storm.shortName || storm.name,
            reason: `Active cyclone (${storm.windKt || "?"} kt)`,
            severity: (storm.windKt || 0) >= 64 ? "critical" : "elevated",
          });
        }
      }
      const dedupedDisruptions = activeDisruptions
        .filter((d, idx, arr) => arr.findIndex((x) => x.id === d.id) === idx)
        .slice(0, 4);
      const liveStatus = dedupedDisruptions.some((d) => d.severity === "critical")
        ? "disrupted"
        : dedupedDisruptions.length > 0
          ? "elevated"
          : "nominal";
      return {
        ...c,
        liveStatus,
        liveTransitShips7d: hasLiveShips ? Math.round(shipsSum) : null,
        worstDeltaPct: worstDelta,
        activeDisruptions: dedupedDisruptions,
        telemetrySource:
          hasLiveShips || dedupedDisruptions.length > 0 ? "live-imf+intel" : "curated-baseline",
      };
    });

    // Live-enrich Strategic Pipelines with live maritime/energy/conflict wires & FIRMS thermals
    const pipelineSignalPool = [
      ...(intel.maritimeEvents || []),
      ...(intel.conflictEvents || []).slice(0, 40),
    ];
    const livePipelines = STRATEGIC_PIPELINES.map((p) => {
      const spec = PIPELINE_TECH_SPECS[p.id] || {};
      const tokens = `${p.name} ${p.code} ${spec.operator || ""}`
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && !/^(pipeline|crude|oil|gas|power|interconnector|link|east|west|north|south|main|line|trans|europe)$/.test(w));
      const matchedAlerts = pipelineSignalPool
        .filter((ev) => {
          const hay = `${ev.name || ""} ${ev.headline || ""}`.toLowerCase();
          return tokens.some((tok) => hay.includes(tok));
        })
        .slice(0, 3)
        .map((ev) => ({
          id: ev.id,
          title: ev.headline || ev.name,
          source: ev.provenance || ev.subType || "Live Wire",
          publishedAt: ev.publishedAt || null,
          url: ev.url || "",
        }));
      let liveThermalCount = 0;
      if (firmsThermalPoints.length && p.waypoints?.length) {
        const samplePts = p.waypoints.filter((_, idx) => idx === 0 || idx === p.waypoints.length - 1 || idx % 2 === 0);
        for (const [lat, lon] of samplePts) {
          const t = findNearbyThermal(lat, lon, 25);
          liveThermalCount += t.liveThermalCount;
        }
      }
      return {
        ...p,
        ...spec,
        liveAlerts: matchedAlerts,
        liveAlertCount: matchedAlerts.length,
        liveThermalCount,
        telemetrySource:
          matchedAlerts.length > 0 || liveThermalCount > 0 ? "live-intel+firms" : "curated-baseline",
      };
    });

    const macroCatalysts = buildUpcomingMacroCatalysts(Date.now(), intel.macroCalendar);
    const visit = userId
      ? eventStore.touchUserVisit(userId)
      : { previousVisitAt: 0 };
    const newSinceLastVisit =
      userId && visit.previousVisitAt > 0
        ? breakingSignals.filter(
            (s) => s.publishedAt && s.publishedAt > visit.previousVisitAt,
          ).length
        : 0;
    const archiveTotal = eventStore.countHistory
      ? eventStore.countHistory()
      : eventStore.queryHistory({
          sinceMs: Date.now() - 90 * 86_400_000,
          limit: 20,
        }).total;

    return {
      authenticated: Boolean(userId),
      generatedAt: Date.now(),
      refreshedAt: intel.checkedAt || Date.now(),
      wireCount: intel.wireCount || 0,
      visit: {
        previousVisitAt: visit.previousVisitAt,
        newSinceLastVisit,
      },
      archiveTotal,
      nodes,
      corridors: liveCorridors,
      subseaCables,
      subseaLandings: SUBSEA_LANDING_HUBS,
      subseaLandingPoints,
      flagshipCables: FLAGSHIP_CABLE_SPECS,
      subseaMeta,
      maritimeChokepoints,
      chokepointsMeta: intel.chokepoints?.meta || {
        totalDailyShips: 0,
        totalDailyMillionTons: 0,
        latestDate: "",
        count: maritimeChokepoints.length,
      },
      vessels: intel.vessels || [],
      vesselsMeta: intel.vesselsMeta || {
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
      energyTerminals,
      euGas: intel.euGas || { euStorage: null, euLng: null, storageFacilities: [], lngTerminals: [] },
      gieLngTerminals: intel.euGas?.lngTerminals || [],
      gieStorageFacilities: intel.euGas?.storageFacilities || [],
      powerGrids: intel.powerGrids || {
        byCountry: {},
        crossBorderGw: [],
        totalMappedGw: 0,
        avgSpotEurMwh: null,
      },
      pipelines: livePipelines,
      fabMinerals,
      fabMineralsMeta,
      refineries,
      refineriesMeta,
      conflictTheaters,
      conflictEvents: intel.conflictEvents || [],
      conflictUnrestEvents: intel.conflictUnrestEvents || [],
      conflictArcs: CONFLICT_ARCS,
      conflictMeta: {
        ...(intel.conflictMeta || {
          gdeltCount: 0,
          wireCount: 0,
          activeWires: 0,
          emergingCount: 0,
          unrestCount: 0,
          filteredNonConflictCount: 0,
          totalEvents: 0,
        }),
        theatersCount: conflictTheaters.length,
        activeWarsCount: conflictTheaters.filter((t) => t.status === "war").length,
        armedConflictsCount: conflictTheaters.filter((t) => t.status === "active").length,
        emergingCount: conflictTheaters.filter((t) => t.isDynamic || t.status === "emerging").length,
        flashpointsCount: conflictTheaters.filter(
          (t) => t.status === "flashpoint" || t.status === "escalated",
        ).length,
        unrestCount: (intel.conflictUnrestEvents || []).length,
      },
      cloudRegions,
      topIxps: intel.peering?.topIxps || [],
      dcFacilities: liveDcs,
      peeringMeta: {
        totalPeakTbps: intel.peering?.totalPeakTbps || 0,
        totalAvgTbps: intel.peering?.totalAvgTbps || 0,
        reportingIxpCount: intel.peering?.reportingIxpCount || 0,
        totalIxpCount: intel.peering?.totalIxpCount || 0,
        dcCount: liveDcs.length,
        dcCountries: liveDcCountries,
        dcLive: (intel.peering?.dcFacilities?.length || 0) > 0,
      },
      providerHealth: intel.providerHealth || {},
      macroCatalysts,
      portfolio: portfolioConstellation,
      spaceWeather: intel.spaceWeather,
      centralBankEvents: intel.centralBankEvents || [],
      policyEvents: intel.policyEvents || [],
      maritimeEvents: intel.maritimeEvents || [],
      stormTracks: intel.stormTracks || [],
      volcanoEvents: intel.volcanoEvents || [],
      cloudIncidents: intel.cloudIncidents || [],
      iodaOutages: intel.iodaOutages || [],
      icsEvents: intel.icsEvents || [],
      sec8kEvents: intel.sec8kEvents || [],
      macro: {
        brent: macroById.DCOILBRENTEU || null,
        vix: macroById.VIXCLS || null,
        ofrFsi: macroById.OFRFSI || null,
        fedFunds: macroById.FEDFUNDS || null,
        usSofr: macroById.USSOFR || null,
        ecbRate: macroById.ECBDFR || null,
        ecbMrr: macroById.ECBMRR || null,
        ecbMlf: macroById.ECBMLFR || null,
        ecbEstr: macroById.ECBESTR || null,
        euribor3m: macroById.EURIBOR3M || null,
        boeRate: macroById.BOERATE || null,
        bojRate: macroById.BOJRATE || null,
        pbocRate: macroById.PBOCRATE || null,
        us10y: macroById.DGS10 || null,
        us2y: macroById.DGS2 || null,
        yieldSpread: macroById.T10Y2Y || null,
        eu10y: macroById.EU10Y || null,
        eu2y: macroById.EU2Y || null,
        euYieldSpread: macroById.EU10Y2Y || null,
        uk10y: macroById.UK10Y || null,
        jp10y: macroById.JP10Y || null,
        usCpi: macroById.CPIAUCSL || null,
        euCpi: macroById.CP0000EZ19M086NEST || null,
        euCoreCpi: macroById.EUHICPCORE || null,
        ukCpi: macroById.FPCPITOTLZGGBR || null,
        jpCpi: macroById.FPCPITOTLZGJPN || null,
        cnCpi: macroById.CNCPI || null,
        euGdp: macroById.EUGDP || null,
        euUnrate: macroById.EUUNRATE || null,
        ecbBs: macroById.ECBBS || null,
        hySpread: macroById.BAMLH0A0HYM2 || null,
        dollar: macroById.DTWEXBGS || null,
      },
      macroIndicators: Object.values(macroById),
      macroAnalytics,
      macroProviderHealth: macroRes?.providerHealth || {},
      benchmarks,
      feeds: (() => {
        const ph = macroRes?.providerHealth || {};
        const liveMacroCount = Object.values(macroById).filter((m) =>
          Number.isFinite(m.value),
        ).length;
        return {
          ecb: ph.ecb?.status || (macroById.ECBDFR?.value != null ? "live" : "warming"),
          bis: ph.bis?.status || (macroById.BOJRATE?.value != null ? "live" : "warming"),
          fred:
            ph.fred?.status ||
            (liveMacroCount > 0 ? "live" : macroRes ? "offline" : "warming"),
          usMacro:
            ph.usOfficial?.status ||
            (macroById.DGS10?.value != null || macroById.FEDFUNDS?.value != null
              ? "live"
              : "warming"),
          usgs: intel.status.usgs,
          nasa: intel.status.nasa,
          cisa: intel.status.cisa,
          osint: intel.status.osint,
          centralBanks: intel.status.centralBanks,
          spaceWeather: intel.status.spaceWeather,
          policy: intel.status.policy,
          maritimeEnergy: intel.status.maritimeEnergy,
          hazards: intel.status.hazards,
          infraCyber: intel.status.infraCyber,
          sec8k: intel.status.sec8k,
          subsea: intel.status.subsea,
          euGas: intel.status.euGas,
          peering: intel.status.peering,
          powerGrids: intel.status.powerGrids,
          chokepoints: intel.status.chokepoints,
          ais: intel.status.ais,
          refineries: intel.status.refineries,
          mining: intel.status.mining,
          conflicts: intel.status.conflicts,
          macroCalendar: intel.status.macroCalendar,
          weather: weatherService.peek().status,
          satellites: satelliteService.peek().status,
          journal: journalPins.length > 0 ? "live" : "ready",
          capitol: capitolRecent.length > 0 ? "live" : "ready",
        };
      })(),
      seismicEvents: intel.seismicEvents,
      earthEvents: intel.earthEvents,
      cyberEvents: intel.cyberEvents,
      cisaCatalogCount: intel.cisaCatalogCount,
      osintEvents: intel.osintEvents,
      socmintEvents: intel.socmintEvents,
      latestDispatches: intel.latestDispatches,
      breakingSignals,
      journalPins,
      trackedStocks,
    };
  }

  async function stockFocus(userId, rawSymbol, rawName = "", { snapshot = false } = {}) {
    const sym = globeSymbol(rawSymbol);
    if (!sym) throw Object.assign(Error("Invalid symbol."), { statusCode: 400 });

    const userAssets = readUserAssets(userId);
    const knownAsset = [
      ...userAssets.holdings,
      ...userAssets.watchlist,
      ...userAssets.research,
      ...featuredAssets,
    ].find((a) => a.symbol === sym);
    const name = [knownAsset?.name, rawName].find((n) => n && n !== sym);
    const asset = { symbol: sym, name: name || sym };

    // Market and connector caches already coalesce requests. Keep user-owned
    // research, holdings and scenarios outside those caches and read them fresh.
    // On slow connections the UI can render the local footprint and archive
    // first. The snapshot path must not initiate any provider calls.
    const deadline = Date.now() + stockTimeoutMs;
    const prefetchHeadlines = /[.^=-]/.test(sym);
    const [quote, history, disclosures, collected, intel, tickerFeed] = snapshot
      ? [null, null, null, null, lastIntelSnapshot, null]
      : await Promise.all([
          optionalData(() => market?.rawQuote ? market.rawQuote(sym) : market?.quote(sym), stockTimeoutMs),
          optionalData(() => market?.history?.(sym, "1y"), stockTimeoutMs),
          optionalData(() => politics?.evidence?.(asset), stockTimeoutMs),
          optionalData(() => activeConnectors?.collect?.(asset, {
            only: name ? ["news", "gdelt", "sec"] : ["news", "sec"],
            timeoutMs: Math.min(2300, stockTimeoutMs),
          }), stockTimeoutMs + 100),
          lastIntelSnapshot || optionalData(() => intelFeeds.collectAll(), Math.min(1200, stockTimeoutMs)),
          // International listings and benchmarks often have no search news.
          prefetchHeadlines ? optionalData(() => intelFeeds.readStockHeadlines(sym), stockTimeoutMs) : null,
        ]);

    const stored = readStockSources(userId, sym);
    const current = Array.isArray(collected?.sources) ? collected.sources : [];
    const hasNews = current.some((s) => s?.kind === "headline" && s.connector === "news");
    let fallback = [];
    if (!snapshot && !hasNews) {
      // For ordinary tickers only spend the remaining budget if search missed.
      const remaining = deadline - Date.now();
      const items = !prefetchHeadlines && remaining > 0
        ? await optionalData(() => intelFeeds.readStockHeadlines(sym), remaining)
        : tickerFeed;
      fallback = tickerHeadlines(items, sym, quote?.name || name);
    }
    const { news, secFilings, headlines, filings } = stockSources([...current, ...fallback, ...stored]);
    const politicalDisclosures = stockDisclosures(
      Array.isArray(disclosures) && disclosures.length ? disclosures :
        stored.filter((s) => s.connector === "politics"),
    );
    const lastBar = history?.points?.at?.(-1);
    const hasQuote = Number.isFinite(quote?.price) && quote.price > 0;
    const historyQuote = Number.isFinite(lastBar?.price) && lastBar.price > 0 &&
      Number.isFinite(lastBar.time) && history.currency
      ? { symbol: sym, price: lastBar.price, time: lastBar.time, currency: history.currency,
          assetType: knownAsset?.assetType, historical: true }
      : null;
    const profile = buildStockGlobalProfile({
      symbol: sym,
      name: quote?.name || name || sym,
      exchange: knownAsset?.exchange || quote?.exchange || history?.exchange || "",
      quote: hasQuote ? quote : historyQuote,
      history: history?.points,
      sources: headlines,
      journalArticles: readStockJournal(sym),
      scenarios: readStockScenarios(userId, sym),
      politicalDisclosures,
      cyberAlerts: intel?.cyberEvents || [],
      geointAlerts: [...(intel?.seismicEvents || []), ...(intel?.earthEvents || [])],
      osintByNode: intel?.headlinesByNode || {},
      liveNodesById: lastLiveNodesById,
    });
    const recentEvents = stockEvents(eventStore, profile, news);
    const inPortfolio = userAssets.holdings.find((h) => h.symbol === sym);
    const inWatchlist = userAssets.watchlist.some((w) => w.symbol === sym);
    const coverage = Array.isArray(collected?.coverage) ? collected.coverage : [];
    const identified = Boolean(
      knownAsset || profile.quote || profile.history.length || profile.curated ||
      news.some((n) => n.connector !== "gdelt") || secFilings.length ||
      profile.journalArticles.length || profile.scenarios.length || politicalDisclosures.length ||
      recentEvents.some((e) => e.scope === "asset"),
    );
    return {
      ...profile,
      snapshot,
      ownership: inPortfolio
        ? { status: "portfolio", qty: inPortfolio.qty, basisEur: inPortfolio.basisEur }
        : inWatchlist
          ? { status: "watchlist" }
          : { status: "external" },
      news,
      recentEvents,
      marketActions: (Array.isArray(history?.actions) ? history.actions : [])
        .filter((action) => action?.time * 1000 <= Date.now() &&
          action.time * 1000 >= Date.now() - 366 * 86_400_000)
        .slice(0, 12),
      marketTimeZone: history?.timeZone || "UTC",
      marketSource: history?.source || quote?.source,
      secFilings,
      filingGeoSplits: extractFilingGeoSplits(filings),
      coverage: {
        identified,
        quote: hasQuote,
        history: profile.history.length > 1,
        news: fallback.length > 0 || (!!collected &&
          !coverage.some((c) => c?.connector === "news" && c.status === "unavailable")),
        filings: coverage.find((c) => c?.connector === "sec")?.status,
      },
    };
  }

  async function history(
    _userId,
    { days = 30, intType = "", nodeId = "", symbol = "", limit = 300 } = {},
  ) {
    const safeDays = Math.min(90, Math.max(1, Number(days) || 30));
    const sinceMs = Date.now() - safeDays * 86_400_000;
    const hasFilter = Boolean(
      (intType && String(intType).toUpperCase() !== "ALL") || nodeId || symbol,
    );
    const data = hasFilter
      ? {
          ...eventStore.queryFiltered({
            sinceMs,
            intType,
            nodeIds: nodeId ? [nodeId] : [],
            symbol,
            limit: Math.min(300, Math.max(1, Number(limit) || 100)),
          }),
          buckets: [],
        }
      : eventStore.queryHistory({ sinceMs, limit: Math.min(300, Math.max(10, Number(limit) || 300)) });
    return {
      days: safeDays,
      sinceMs,
      untilMs: Date.now(),
      ...data,
    };
  }

  async function search(userId, rawQuery = "") {
    const q = String(rawQuery || "").trim();
    const ql = q.toLowerCase();

    const infraNodes = [
      ...SUBSEA_LANDING_HUBS.map((t) => ({
        type: "node",
        id: t.id,
        title: t.name,
        subtitle: t.subType,
        intType: "SUBSEA",
        status: "open",
        hay: `${t.name} ${t.shortName} ${t.region} ${t.subType}`.toLowerCase(),
      })),
      ...ENERGY_LNG_TERMINALS.map((t) => ({
        type: "node",
        id: t.id,
        title: t.name,
        subtitle: t.subType,
        intType: "ENERGY",
        status: "open",
        hay: `${t.name} ${t.shortName} ${t.region} ${t.subType}`.toLowerCase(),
      })),
      ...FAB_MINERAL_HUBS.map((t) => ({
        type: "node",
        id: t.id,
        title: t.name,
        subtitle: `${t.subType}${t.country ? ` · ${t.country}` : ""}`,
        intType: "FABS",
        status: "open",
        hay: `${t.name} ${t.shortName} ${t.operator || ""} ${t.country || ""} ${t.region} ${t.subType} ${t.nodeSpec || ""} ${(t.outputs || []).join(" ")} fab semiconductor mineral lithium cobalt uranium copper`.toLowerCase(),
      })),
      ...MARITIME_CHOKEPOINT_PROFILES.map((cp) => ({
        type: "node",
        id: cp.id,
        title: cp.name,
        subtitle: `${cp.tradeShare} · ${cp.region}`,
        intType: "CHOKEPOINT",
        status: "open",
        hay: `${cp.name} ${cp.shortName} ${cp.region} ${cp.tradeShare} ${cp.commodities.join(" ")} chokepoint strait canal`.toLowerCase(),
      })),
      ...STRATEGIC_PIPELINES.map((p) => ({
        type: "node",
        id: p.id,
        title: p.name,
        subtitle: `${p.capacity} · ${PIPELINE_TECH_SPECS[p.id]?.route || p.code}`,
        intType: "ENERGY",
        status: "open",
        hay: `${p.name} ${p.code} ${p.commodity} ${PIPELINE_TECH_SPECS[p.id]?.operator || ""} ${PIPELINE_TECH_SPECS[p.id]?.route || ""}`.toLowerCase(),
      })),
      ...GLOBAL_REFINERIES.map((r) => ({
        type: "node",
        id: r.id,
        title: r.name,
        subtitle: `${r.capacity} · ${r.operator} (${r.country})`,
        intType:
          r.category === "ree"
            ? "REF_REE"
            : r.category === "metals"
              ? "REF_METALS"
              : r.category === "gas"
                ? "REF_GAS"
                : "REF_OIL",
        status: "open",
        hay: `${r.name} ${r.shortName} ${r.operator} ${r.country} ${r.region} ${r.category} ${r.subCategory} ${(r.inputs || []).join(" ")} ${(r.outputs || []).join(" ")} refinery rare earth`.toLowerCase(),
      })),
      ...CLOUD_AI_REGIONS.map((t) => ({
        type: "node",
        id: t.id,
        title: t.name,
        subtitle: `${t.code} · ${t.subType}`,
        intType: t.isAiSupercluster ? "AI" : "CLOUD",
        status: "open",
        hay: `${t.name} ${t.code} ${t.region} ${t.subType}`.toLowerCase(),
      })),
      ...CONFLICT_THEATERS.map((t) => ({
        type: "node",
        id: `conflict:${t.id}`,
        title: t.name,
        subtitle: `${t.baseStatus === "war" ? "ACTIVE WAR" : t.baseStatus === "active" ? "ARMED CONFLICT" : "FLASHPOINT (NO WAR)"} · ${t.region}`,
        intType: "CONFLICT",
        status: t.baseStatus === "war" ? "critical" : "elevated",
        hay: `${t.name} ${t.shortName} ${t.region} ${t.belligerents.join(" ")} ${(t.involvedNations || []).map((n) => n.name).join(" ")} ${t.keywords.join(" ")} conflict war theater flashpoint`.toLowerCase(),
      })),
      ...buildUpcomingMacroCatalysts(Date.now(), lastIntelSnapshot?.macroCalendar).map((c) => ({
        type: "node",
        id: c.id,
        title: c.title,
        subtitle: `${c.category} · ${c.city}`,
        intType: "CATALYST",
        status: c.daysAway <= 3 ? "elevated" : "open",
        hay: `${c.title} ${c.shortName} ${c.city} ${c.category}`.toLowerCase(),
      })),
      ...(lastIntelSnapshot?.conflictEmergingTheaters || []).map((t) => ({
        type: "node",
        id: `conflict:${t.id}`,
        title: t.name,
        subtitle: `EMERGING CONFLICT · ${t.region}`,
        intType: "CONFLICT",
        status: "elevated",
        hay: `${t.name} ${t.shortName || ""} ${t.region || ""} emerging conflict`.toLowerCase(),
      })),
      ...CURATED_SATELLITES.map((s) => ({
        type: "node",
        id: s.id,
        title: s.name,
        subtitle: `${s.agency} · ${s.sensor} (${s.resolution})`,
        intType: s.role === "sar" ? "MASINT" : "SATELLITE",
        status: "open",
        hay: `${s.name} ${s.shortName} ${s.agency} ${s.sensor} ${s.role} ${s.noradId} satellite orbit`.toLowerCase(),
      })),
      ...(satelliteService.peek()?.firms?.thermalHubAlerts || []).slice(0, 32).map((t) => ({
        type: "node",
        id: t.id,
        title: t.nearHub ? `Thermal · ${t.nearHub.name}` : `Thermal · ${t.region}`,
        subtitle: `${t.maxFrp} MW · ${t.count} VIIRS 375m hits · ${t.nearHub?.category || t.region}`,
        intType: "GEOINT",
        status: t.severity === "critical" ? "elevated" : "open",
        hay: `${t.nearHub?.name || ""} ${t.nearHub?.category || ""} ${t.region} ${(t.nearHub?.symbols || []).join(" ")} firms thermal fire`.toLowerCase(),
      })),
      ...(lastIntelSnapshot?.vessels || []).slice(0, 600).map((v) => ({
        type: "node",
        id: `vessel:${v.mmsi}`,
        title: v.name || `MMSI ${v.mmsi}`,
        subtitle: `${v.shipClass || "Vessel"} · MMSI ${v.mmsi}${v.destination ? ` → ${v.destination}` : ""}`,
        intType: "VESSEL",
        status: "open",
        hay: `${v.name || ""} ${v.mmsi || ""} ${v.imo || ""} ${v.destination || ""} ${v.flag || ""} ${v.corridor || ""}`.toLowerCase(),
      })),
      ...(lastIntelSnapshot?.peering?.topIxps || []).slice(0, 200).map((ix) => ({
        type: "node",
        id: ix.id,
        title: ix.name,
        subtitle: `${ix.peakTbps ? `${ix.peakTbps.toFixed(1)} Tbps · ` : ""}${ix.city || ""} ${ix.country || ""}`.trim(),
        intType: "IXP",
        status: "open",
        hay: `${ix.name} ${ix.city || ""} ${ix.country || ""} ixp peering`.toLowerCase(),
      })),
      ...(lastIntelSnapshot?.peering?.dcFacilities || []).slice(0, 400).map((dc) => ({
        type: "node",
        id: dc.id,
        title: dc.name,
        subtitle: `${dc.org || "Colocation"} · ${dc.city || ""} ${dc.country || ""}`.trim(),
        intType: "CLOUD",
        status: "open",
        hay: `${dc.name} ${dc.org || ""} ${dc.city || ""} ${dc.country || ""} datacenter colocation`.toLowerCase(),
      })),
      ...(lastIntelSnapshot?.wikidataRefineries || []).slice(0, 600).map((r) => ({
        type: "node",
        id: r.id,
        title: r.name,
        subtitle: `${r.capacity || r.subCategory || "Refinery"} · ${r.country || ""}`.trim(),
        intType: "REF_OIL",
        status: "open",
        hay: `${r.name} ${r.operator || ""} ${r.country || ""} ${r.category || ""} refinery`.toLowerCase(),
      })),
      ...(lastIntelSnapshot?.climateTraceMines || []).slice(0, 600).map((m) => ({
        type: "node",
        id: m.id,
        title: m.name,
        subtitle: `${m.capacity || m.subType || "Mine"} · ${m.country || ""}`.trim(),
        intType: "FABS",
        status: "open",
        hay: `${m.name} ${m.operator || ""} ${m.country || ""} ${m.category || ""} mine`.toLowerCase(),
      })),
    ]
      .filter((item) => ql && item.hay.includes(ql))
      .slice(0, 10)
      .map(({ type, id, title, subtitle, intType, status }) => ({
        type,
        id,
        title,
        subtitle,
        intType,
        status,
      }));

    const nodes = [
      ...GLOBE_NODES.filter(
        (n) =>
          !ql ||
          n.name.toLowerCase().includes(ql) ||
          n.region.toLowerCase().includes(ql) ||
          n.connection.toLowerCase().includes(ql) ||
          n.keywords?.some((kw) => kw.includes(ql)),
      )
        .slice(0, 8)
        .map((n) => ({
          type: "node",
          id: n.id,
          title: n.name,
          subtitle: n.connection,
          kind: n.kind,
          status: n.status,
        })),
      ...infraNodes,
    ].slice(0, 12);

    const corridors = GLOBE_CORRIDORS.filter(
      (c) =>
        !ql ||
        c.name.toLowerCase().includes(ql) ||
        c.code.toLowerCase().includes(ql),
    )
      .slice(0, 8)
      .map((c) => ({
        type: "corridor",
        id: c.id,
        title: c.name,
        subtitle: `${c.code} · ${c.lengthKm.toLocaleString("en-US")} km`,
      }));

    const userAssets = readUserAssets(userId);
    const localStocks = [
      ...userAssets.holdings,
      ...userAssets.watchlist,
      ...userAssets.research,
    ]
      .filter(
        (a) =>
          !ql ||
          a.symbol.toLowerCase().includes(ql) ||
          a.name.toLowerCase().includes(ql),
      )
      .map((a) => ({
        type: "stock",
        symbol: a.symbol,
        name: a.name,
        title: a.symbol,
        subtitle: `${a.name}${a.exchange ? ` · ${a.exchange}` : ""}`,
        tracked: true,
      }));

    const found = q.length >= 2 && market?.search
      ? await optionalData(() => market.search(q, { includeBenchmarks: true }), 3500)
      : null;
    const list = Array.isArray(found) ? found : found?.results;
    const marketStocks = (Array.isArray(list) ? list : [])
      .filter((item) => item?.symbol)
      .map((item) => ({
        type: "stock",
        symbol: item.symbol,
        name: item.name || "",
        title: item.symbol,
        subtitle: `${item.name || item.symbol}${item.exchange ? ` · ${item.exchange}` : ""}`,
        exchange: item.exchange || "",
        tracked: false,
      }));

    return {
      query: q,
      stocks: rankGlobeStocks(q, [
        ...rankGlobeStocks(q, localStocks).slice(0, 8),
        ...marketStocks,
      ]).slice(0, 16),
      nodes,
      corridors,
    };
  }

  // Live on-demand authoritative metadata enrichment for any of the 1,930 TeleGeography landing stations,
  // 736 submarine cables, or 1,130 PeeringDB global colocation data centers (cached 12h).
  async function entityDetail(rawKind, rawId) {
    const kind = String(rawKind || "").toLowerCase();
    const id = String(rawId || "").trim();
    if (!["landing", "cable", "dc", "vessel"].includes(kind)) {
      throw Object.assign(Error("Unsupported entity kind."), { statusCode: 400 });
    }
    if (kind === "dc" && !/^\d{1,8}$/.test(id)) {
      throw Object.assign(Error("Invalid facility id."), { statusCode: 400 });
    }
    if (kind === "vessel" && !/^\d{7,9}$/.test(id)) {
      throw Object.assign(Error("Invalid vessel MMSI."), { statusCode: 400 });
    }
    if ((kind === "landing" || kind === "cable") && !/^[a-z0-9-]{1,96}$/i.test(id)) {
      throw Object.assign(Error("Invalid TeleGeography slug."), { statusCode: 400 });
    }

    if (kind === "vessel") {
      return vesselTrackCache(`vessel:${id}`, async () => {
        if (!enableLiveFeeds) return { kind: "vessel", id, live: false, track: [] };

        const fetchJsonSoft = async (url, headers = {}) => {
          const res = await fetcher(url, {
            headers: {
              "user-agent": "Reentry-Global-Intelligence/3.0",
              accept: "application/json",
              ...headers,
            },
            signal: AbortSignal.timeout(7000),
          });
          if (!res.ok) return null;
          return res.json();
        };

        const [vesselGeo, trackGeo] = await Promise.all([
          fetchJsonSoft(`https://ais.openwaters.io/v1/vessels/${encodeURIComponent(id)}`),
          fetchJsonSoft(`https://ais.openwaters.io/v1/vessels/${encodeURIComponent(id)}/track`),
        ]);

        // Optional BYOK fallback for mid-ocean satellite AIS lookups if configured
        let byok = null;
        if (!vesselGeo && process.env.DATALASTIC_API_KEY) {
          const d = await fetchJsonSoft(
            `https://api.datalastic.com/api/v0/vessel?api-key=${encodeURIComponent(process.env.DATALASTIC_API_KEY)}&mmsi=${encodeURIComponent(id)}`,
          ).catch(() => null);
          if (d?.data) byok = d.data;
        } else if (!vesselGeo && process.env.VESSELFINDER_API_KEY) {
          const vf = await fetchJsonSoft(
            `https://api.vesselfinder.com/vessels?userkey=${encodeURIComponent(process.env.VESSELFINDER_API_KEY)}&mmsi=${encodeURIComponent(id)}`,
          ).catch(() => null);
          if (Array.isArray(vf) && vf[0]?.AIS) byok = vf[0].AIS;
        }

        const p = vesselGeo?.properties || {};
        const coords = Array.isArray(vesselGeo?.geometry?.coordinates)
          ? vesselGeo.geometry.coordinates
          : null;
        const rawLat = coords ? Number(coords[1]) : Number(byok?.lat ?? byok?.LATITUDE);
        const rawLon = coords ? Number(coords[0]) : Number(byok?.lon ?? byok?.LONGITUDE);
        const validLive = isValidRealCoord(rawLat, rawLon, { maxLat: 85, rejectNullIsland: true });
        const lat = validLive ? rawLat : NaN;
        const lon = validLive ? rawLon : NaN;
        const rawTrack = Array.isArray(trackGeo?.geometry?.coordinates)
          ? trackGeo.geometry.coordinates
          : [];
        const step = Math.max(1, Math.floor(rawTrack.length / 150));
        const track = [];
        for (let i = 0; i < rawTrack.length; i += step) {
          const pt = rawTrack[i];
          if (
            Array.isArray(pt) &&
            pt.length >= 2 &&
            isValidRealCoord(Number(pt[1]), Number(pt[0]), { maxLat: 85, rejectNullIsland: true })
          ) {
            track.push([Number(Number(pt[1]).toFixed(5)), Number(Number(pt[0]).toFixed(5))]);
          }
        }
        if (rawTrack.length > 1) {
          const last = rawTrack[rawTrack.length - 1];
          if (
            Array.isArray(last) &&
            last.length >= 2 &&
            isValidRealCoord(Number(last[1]), Number(last[0]), { maxLat: 85, rejectNullIsland: true })
          ) {
            const lastPair = [Number(Number(last[1]).toFixed(5)), Number(Number(last[0]).toFixed(5))];
            const prev = track.at(-1);
            if (!prev || prev[0] !== lastPair[0] || prev[1] !== lastPair[1]) track.push(lastPair);
          }
        }
        if (validLive) {
          const livePair = [Number(lat.toFixed(5)), Number(lon.toFixed(5))];
          const prev = track.at(-1);
          if (!prev || Math.hypot(prev[0] - livePair[0], prev[1] - livePair[1]) > 0.0005) {
            track.push(livePair);
          }
        }

        let trackKm = 0;
        for (let i = 1; i < track.length; i++) {
          trackKm += haversineKm(
            { lat: track[i - 1][0], lon: track[i - 1][1] },
            { lat: track[i][0], lon: track[i][1] },
          );
        }

        let nearestChokepoint = null;
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          let bestD = Infinity;
          for (const cp of MARITIME_CHOKEPOINT_PROFILES) {
            const d = haversineKm({ lat, lon }, { lat: cp.lat, lon: cp.lon });
            if (d < bestD) {
              bestD = d;
              nearestChokepoint = { id: cp.canonicalNodeId || cp.id, name: cp.name, km: Math.round(d) };
            }
          }
        }

        let nearestTerminal = null;
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          let bestD = Infinity;
          for (const term of ENERGY_LNG_TERMINALS) {
            const d = haversineKm({ lat, lon }, { lat: term.lat, lon: term.lon });
            if (d < bestD && d < 900) {
              bestD = d;
              nearestTerminal = { id: term.id, name: term.name, km: Math.round(d) };
            }
          }
        }

        const shipType = Number(p.type ?? byok?.type ?? byok?.TYPE ?? 0);
        const name = String(p.name || byok?.name || byok?.NAME || `MMSI ${id}`).trim();
        const isTanker = shipType >= 80 && shipType <= 89;
        const isLng =
          shipType === 84 ||
          /\b(lng|lpg|gas|methane|golar|q-max|q-flex|flex\s)\b/i.test(name);
        const vesselClass = isLng ? "lng" : isTanker ? "tanker" : "cargo";
        const linkedSymbols = isLng
          ? ["LNG", "FLNG", "TTF=F", "SHEL", "TTE"]
          : isTanker
            ? ["FRO", "STNG", "DHT", "BZ=F", "XOM"]
            : ["MAERSK-B.CO", "ZIM", "1919.HK", "AMZN"];
        const draught = Number(p.draught ?? byok?.draught ?? byok?.DRAUGHT);
        const sog = Number(p.sog ?? byok?.speed ?? byok?.SPEED);
        const cog = Number(p.cog ?? byok?.course ?? byok?.COURSE);

        return {
          kind: "vessel",
          live: Boolean(vesselGeo || byok || track.length),
          id,
          mmsi: id,
          imo: String(p.imo || byok?.imo || byok?.IMO || ""),
          name,
          callsign: String(p.callsign || byok?.callsign || byok?.CALLSIGN || "").trim(),
          flag: String(p.flag || byok?.country_iso || "").toUpperCase(),
          shipType,
          vesselClass,
          lat: validLive ? Number(lat.toFixed(5)) : null,
          lon: validLive ? Number(lon.toFixed(5)) : null,
          sog: Number.isFinite(sog) && sog >= 0 && sog < 55 ? Number(sog.toFixed(1)) : null,
          cog: Number.isFinite(cog) && cog >= 0 && cog < 360 ? Number(cog.toFixed(1)) : null,
          heading:
            Number.isFinite(Number(p.heading)) && Number(p.heading) >= 0 && Number(p.heading) < 360
              ? Math.round(Number(p.heading))
              : null,
          draught: Number.isFinite(draught) && draught > 0 && draught < 30 ? Number(draught.toFixed(1)) : null,
          length: Number.isFinite(Number(p.length)) && Number(p.length) > 0 ? Math.round(Number(p.length)) : null,
          beam: Number.isFinite(Number(p.beam)) && Number(p.beam) > 0 ? Math.round(Number(p.beam)) : null,
          destination: String(p.destination || byok?.destination || byok?.DESTINATION || "").trim(),
          eta: String(p.eta || byok?.eta || byok?.ETA || "").trim(),
          seen: p.seen || null,
          firstSeen: p.first_seen || null,
          track,
          trackPointsCount: rawTrack.length,
          trackDistanceNm: Math.round(trackKm * 0.539957),
          nearestChokepoint,
          nearestTerminal,
          linkedSymbols,
          sourceUrl: `https://www.vesselfinder.com/vessels/details/${encodeURIComponent(p.imo || id)}`,
          provider: vesselGeo ? "Open Waters Global AIS" : byok ? "Satellite AIS BYOK" : "AIS",
        };
      });
    }

    const specByKey = new Map();
    for (const s of FLAGSHIP_CABLE_SPECS) {
      specByKey.set(s.id.toLowerCase(), s);
      specByKey.set(s.name.toLowerCase(), s);
    }

    return entityCache(`${kind}:${id}`, async () => {
      if (!enableLiveFeeds) return { kind, id, live: false };

      const fetchJson = async (url) => {
        const res = await fetcher(url, {
          headers: { "user-agent": "Reentry-Global-Intelligence/3.0", accept: "application/json" },
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) throw Object.assign(Error(`Upstream HTTP ${res.status}`), { statusCode: 502 });
        return res.json();
      };

      if (kind === "landing") {
        const d = await fetchJson(
          `https://www.submarinecablemap.com/api/v3/landing-point/${encodeURIComponent(id)}.json`,
        );
        const cables = Array.isArray(d?.cables)
          ? d.cables.map((c) => {
              const spec =
                specByKey.get(String(c.id || "").toLowerCase()) ||
                specByKey.get(String(c.name || "").toLowerCase()) ||
                null;
              return {
                id: String(c.id || ""),
                name: String(c.name || ""),
                rfsYear: c.rfs_year || null,
                isPlanned: Boolean(c.is_planned),
                landingPointsCount: Array.isArray(c.landing_points) ? c.landing_points.length : 0,
                capacityTbps: spec?.capacityTbps || null,
              };
            })
          : [];
        return {
          kind: "landing",
          live: true,
          id: d?.id || id,
          name: d?.name || id,
          country: d?.country || "",
          cablesCount: cables.length,
          cables,
          sourceUrl: `https://www.submarinecablemap.com/landing-point/${encodeURIComponent(id)}`,
        };
      }

      if (kind === "cable") {
        const d = await fetchJson(
          `https://www.submarinecablemap.com/api/v3/cable/${encodeURIComponent(id)}.json`,
        );
        const spec =
          specByKey.get(String(d?.id || id).toLowerCase()) ||
          specByKey.get(String(d?.name || "").toLowerCase()) ||
          null;
        return {
          kind: "cable",
          live: true,
          id: d?.id || id,
          name: d?.name || id,
          length: d?.length || (spec?.lengthKm ? `${spec.lengthKm.toLocaleString("en-US")} km` : ""),
          rfs: d?.rfs || spec?.rfs || "",
          isPlanned: Boolean(d?.is_planned),
          owners: d?.owners || spec?.owners || "",
          suppliers: d?.suppliers || "",
          capacityTbps: spec?.capacityTbps || null,
          notes: d?.notes || "",
          landingPoints: Array.isArray(d?.landing_points)
            ? d.landing_points.slice(0, 60).map((lp) => ({
                id: String(lp.id || ""),
                name: String(lp.name || ""),
                country: String(lp.country || ""),
              }))
            : [],
          sourceUrl: `https://www.submarinecablemap.com/submarine-cable/${encodeURIComponent(id)}`,
        };
      }

      // kind === "dc" (PeeringDB live facility details)
      const d = await fetchJson(`https://www.peeringdb.com/api/fac/${encodeURIComponent(id)}`);
      const f = d?.data?.[0];
      if (!f) return { kind: "dc", id, live: false };
      return {
        kind: "dc",
        live: true,
        id: String(f.id),
        name: f.name || "",
        org: f.org_name || "",
        address: [f.address1, f.address2, f.city, f.state, f.zipcode, f.country]
          .filter(Boolean)
          .join(", "),
        city: f.city || "",
        country: f.country || "",
        website: f.website || "",
        netCount: Number(f.net_count) || 0,
        ixCount: Number(f.ix_count) || 0,
        carrierCount: Number(f.carrier_count) || 0,
        voltageServices: Array.isArray(f.available_voltage_services)
          ? f.available_voltage_services
          : [],
        property: f.property || "",
        diverseSubstations: f.diverse_serving_substations,
        notes: String(f.notes || "").slice(0, 320),
        ixs: Array.isArray(f.ixfac_set)
          ? f.ixfac_set.slice(0, 16).map((x) => ({
              id: x.ix_id,
              name: x.name || x.local_asn || `IX #${x.ix_id}`,
            }))
          : [],
        carriers: Array.isArray(f.carrierfac_set)
          ? f.carrierfac_set.slice(0, 16).map((c) => ({
              id: c.carrier_id,
              name: c.name || `Carrier #${c.carrier_id}`,
            }))
          : [],
        sourceUrl: `https://www.peeringdb.com/fac/${encodeURIComponent(id)}`,
      };
    });
  }

  function start() {
    if (!enableLiveFeeds) return;
    intelFeeds.startBackgroundRefresh();
    weatherService.start();
    satelliteService.start();
    refreshMacroInBackground().catch(() => {});
    fetchLiveBenchmarks().catch(() => {});
    if (!macroTimer) {
      macroTimer = setInterval(() => {
        refreshMacroInBackground().catch(() => {});
        fetchLiveBenchmarks().catch(() => {});
      }, 10 * 60 * 1000);
      macroTimer.unref?.();
    }
  }

  function stop() {
    intelFeeds.stop();
    weatherService.stop();
    satelliteService.stop();
    if (macroTimer) {
      clearInterval(macroTimer);
      macroTimer = null;
    }
  }

  async function vessels({ force = false } = {}) {
    return intelFeeds.readVessels({ force });
  }

  async function weatherSummary({ force = false } = {}) {
    return weatherService.summary({ force });
  }

  async function weatherTexture(cycleId, frameIdx, kind) {
    return weatherService.getTexture(cycleId, frameIdx, kind);
  }

  function weatherPoint(lat, lon) {
    return weatherService.samplePoint(lat, lon);
  }

  async function satSummary({ force = false } = {}) {
    return satelliteService.summary({ force });
  }

  async function satOrbits({ force = false } = {}) {
    return satelliteService.getOrbits({ force });
  }

  async function satStarlink(opts = {}) {
    return satelliteService.getStarlink(opts);
  }

  async function satFrame(slotId, kind, opts) {
    return satelliteService.getFrameBlob(slotId, kind, opts);
  }

  async function satPasses(lat, lon) {
    return satelliteService.getLocationPasses(lat, lon);
  }

  async function satStacPreview(token, opts) {
    return satelliteService.getStacPreview(token, opts);
  }

  async function terrainTile(rawLayer, rawZ, rawX, rawY, opts = {}) {
    // Support both (layer, z, x, y) and legacy (z, x, y)
    let layer = "dem";
    let zNum = rawZ;
    let xNum = rawX;
    let yNum = rawY;
    if (rawY === undefined) {
      zNum = rawLayer;
      xNum = rawZ;
      yNum = rawX;
    } else {
      layer = String(rawLayer || "dem").toLowerCase();
    }
    const validLayers = [
      "dem",
      "imagery",
      "hillshade",
      "hydro",
      "viirs-day",
      "viirs-night",
    ];
    if (!validLayers.includes(layer)) {
      throw Object.assign(Error("Invalid terrain tile layer"), { statusCode: 400 });
    }
    const z = Number(zNum);
    const x = Number(xNum);
    const y = Number(yNum);
    const maxAllowedZ =
      layer === "viirs-night"
        ? 7
        : layer === "viirs-day"
          ? 9
          : 10;
    if (!Number.isInteger(z) || z < 3 || z > maxAllowedZ) {
      throw Object.assign(Error("Invalid terrain zoom level"), { statusCode: 400 });
    }
    const maxTile = 1 << z;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= maxTile || y < 0 || y >= maxTile) {
      throw Object.assign(Error("Invalid terrain tile coordinates"), { statusCode: 400 });
    }
    if (!enableLiveFeeds) {
      throw Object.assign(Error("Terrain tiles unavailable offline"), { statusCode: 503 });
    }

    if (layer === "hydro") {
      return hydroTileCache(`hydro/${z}/${x}/${y}`, async () => {
        const fetchMvt = async (url) => {
          const res = await fetcher(url, {
            headers: {
              "user-agent": "Reentry-Global-Intelligence/4.0",
              accept: "application/vnd.mapbox-vector-tile, application/x-protobuf, */*",
            },
            signal: AbortSignal.timeout(7500),
          });
          return res;
        };

        let primaryErr = null;
        // Primary: OpenFreeMap (OpenMapTiles schema: exact OSM water polygons + island holes + waterways + labels)
        try {
          let tpl = await resolveOpenFreeMapTemplate();
          if (tpl) {
            let url = tpl.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
            let res = await fetchMvt(url);
            // If snapshot URL rotated (404/410), refresh TileJSON template once and retry seamlessly
            if (res.status === 404 || res.status === 410) {
              tpl = await resolveOpenFreeMapTemplate({ forceRefresh: true });
              if (tpl) {
                url = tpl.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
                res = await fetchMvt(url);
              }
            }
            if (res.ok) {
              const raw = Buffer.from(await res.arrayBuffer());
              const parsed = extractHydroFromMvt(raw, { source: "openfreemap", z });
              return {
                buf: Buffer.from(JSON.stringify(parsed)),
                contentType: "application/json; charset=utf-8",
              };
            }
            primaryErr = Object.assign(Error(`OpenFreeMap hydro HTTP ${res.status}`), { statusCode: 502 });
          }
        } catch (err) {
          primaryErr = err;
        }

        // Failover Mirror: VersaTiles (Shortbread schema: exact OSM ocean + water polygons + labels)
        let mirrorErr;
        try {
          const vtUrl = `https://tiles.versatiles.org/tiles/osm/${z}/${x}/${y}`;
          const res = await fetchMvt(vtUrl);
          if (res.ok) {
            const raw = Buffer.from(await res.arrayBuffer());
            const parsed = extractHydroFromMvt(raw, { source: "versatiles", z });
            return {
              buf: Buffer.from(JSON.stringify(parsed)),
              contentType: "application/json; charset=utf-8",
            };
          }
          mirrorErr = Object.assign(Error(`VersaTiles hydro HTTP ${res.status}`), { statusCode: 502 });
        } catch (err) {
          mirrorErr = err;
        }

        throw mirrorErr || primaryErr || Object.assign(Error("Hydro tile fetch failed"), { statusCode: 502 });
      });
    }

    // Optional date for daily VIIRS layers (strict calendar check + clamped to last 365 days)
    const rawDate = String(opts?.date || "").trim();
    const nowMs = Date.now();
    const todayIso = new Date(nowMs).toISOString().slice(0, 10);
    const defaultDate = new Date(nowMs - 86_400_000).toISOString().slice(0, 10);
    let safeDate = defaultDate;
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      const parsedMs = Date.parse(`${rawDate}T00:00:00Z`);
      if (
        Number.isFinite(parsedMs) &&
        new Date(parsedMs).toISOString().slice(0, 10) === rawDate &&
        parsedMs >= nowMs - 365 * 86_400_000
      ) {
        safeDate = parsedMs > nowMs ? todayIso : rawDate;
      }
    }
    const cacheKey =
      layer === "viirs-day" || layer === "viirs-night"
        ? `${layer}/${safeDate}/${z}/${x}/${y}`
        : `${layer}/${z}/${x}/${y}`;

    return terrainTileCache(cacheKey, async () => {
      let urls = [];
      let contentType = "image/jpeg";

      if (layer === "imagery") {
        urls = [
          `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        ];
      } else if (layer === "hillshade") {
        urls = [
          `https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/${z}/${y}/${x}`,
        ];
      } else if (layer === "dem") {
        urls = [`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`];
        contentType = "image/png";
      } else if (layer === "viirs-day") {
        urls = [
          `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA21_CorrectedReflectance_TrueColor/default/${safeDate}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`,
          `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${safeDate}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`,
        ];
        contentType = "image/jpeg";
      } else if (layer === "viirs-night") {
        urls = [
          `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA21_DayNightBand/default/${safeDate}/GoogleMapsCompatible_Level7/${z}/${y}/${x}.png`,
          `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_DayNightBand/default/${safeDate}/GoogleMapsCompatible_Level7/${z}/${y}/${x}.png`,
        ];
        contentType = "image/png";
      }

      let lastErr = null;
      for (const url of urls) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const res = await fetcher(url, {
              headers: { "user-agent": "Reentry-Global-Intelligence/4.0", accept: contentType },
              signal: AbortSignal.timeout(8500),
            });
            if (!res.ok) {
              throw Object.assign(Error(`Terrain tile HTTP ${res.status}`), { statusCode: 502 });
            }
            const actualCt = res.headers.get("content-type") || contentType;
            return { buf: Buffer.from(await res.arrayBuffer()), contentType: actualCt };
          } catch (err) {
            lastErr = err;
            if (attempt === 0) await new Promise((r) => setTimeout(r, 220));
          }
        }
      }
      throw lastErr || Object.assign(Error("Terrain tile fetch failed"), { statusCode: 502 });
    });
  }

  async function aviationLayer({ force = false } = {}) {
    return liveModalities.fetchAviation({ force });
  }

  async function hydroGaugesLayer({ force = false } = {}) {
    return liveModalities.fetchHydroGauges({ force });
  }

  async function stressTest(userId, scenarioId = "hormuz-30d") {
    const data = await overview(userId, { force: false });
    return runPortfolioStressTest(scenarioId, data?.portfolio || null);
  }

  function stressScenarios() {
    return STRESS_TEST_SCENARIOS;
  }

  const facade = createGlobeFacade({
    db,
    eventStore,
    peekIntel: () => lastIntelSnapshot,
    peekLiveNodes: () => lastLiveNodesById,
    peekMacroSnapshot: () => lastMacroSnapshot,
    peekWeather: () => weatherService.peek(),
    peekSat: () => satelliteService.peek(),
    readUserAssets,
    readStockSources,
    extractFilingGeoSplits,
    readStockJournal,
    readStockScenarios,
  });

  return {
    overview,
    stockFocus,
    search,
    history,
    entityDetail,
    vessels,
    aviationLayer,
    hydroGaugesLayer,
    stressTest,
    stressScenarios,
    weatherSummary,
    weatherTexture,
    weatherPoint,
    satSummary,
    satOrbits,
    satStarlink,
    satFrame,
    satPasses,
    satStacPreview,
    terrainTile,
    setConnectors,
    facade,
    start,
    stop,
  };
}
