import { createRequestCache } from "../market/cache.js";
import { portfolioRepository } from "../portfolio/repository.js";
import { resolvedArticleGeography } from "../journal/geography.js";
import { publishedAssetFilter } from "../journal/assets.js";
import { createIntelFeeds } from "./intel-feeds.js";
import { createGlobeEventStore } from "./event-store.js";
import { createWeatherService } from "./weather-service.js";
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
import { basis, qty } from "../../src/domain/portfolio.js";
import {
  coordinatesForGeography,
  haversineKm,
  inferListingLocation,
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

const BENCHMARK_SYMBOLS = [
  { symbol: "BZ=F", key: "brentFutures", label: "Brent Futures", unit: "USD" },
  { symbol: "CL=F", key: "wtiFutures", label: "WTI Crude", unit: "USD" },
  { symbol: "NG=F", key: "henryHub", label: "Henry Hub Gas", unit: "USD" },
  { symbol: "TTF=F", key: "ttfGas", label: "EU TTF Gas", unit: "EUR" },
  { symbol: "HO=F", key: "heatingOil", label: "Diesel / ULSD", unit: "USD" },
  { symbol: "CCJ", key: "uranium", label: "Uranium (CCJ)", unit: "USD" },
  { symbol: "GC=F", key: "gold", label: "Gold", unit: "USD" },
  { symbol: "^VIX", key: "vixLive", label: "VIX Spot", unit: "idx" },
  { symbol: "^TNX", key: "us10yLive", label: "US 10Y Yield", unit: "%" },
  { symbol: "EURUSD=X", key: "eurusd", label: "EUR/USD", unit: "FX" },
  { symbol: "SOXX", key: "semis", label: "Semis ETF", unit: "USD" },
  { symbol: "ITA", key: "defense", label: "Defense ETF", unit: "USD" },
  { symbol: "XLE", key: "energyEtf", label: "Energy ETF", unit: "USD" },
  { symbol: "TSM", key: "tsm", label: "TSMC", unit: "USD" },
  { symbol: "NVDA", key: "nvda", label: "NVIDIA", unit: "USD" },
  { symbol: "LMT", key: "lmt", label: "Lockheed", unit: "USD" },
  { symbol: "RHM.DE", key: "rhm", label: "Rheinmetall", unit: "EUR" },
];

export function createGlobeService({
  db,
  market,
  macro,
  politics,
  connectors,
  fetcher = fetch,
  enableLiveFeeds = true,
} = {}) {
  const eventStore = createGlobeEventStore(db);
  const weatherService = createWeatherService({
    db,
    eventStore,
    fetcher,
    enabled: enableLiveFeeds,
  });
  const intelFeeds = createIntelFeeds({
    fetcher,
    enabled: enableLiveFeeds,
    eventStore,
  });
  const stockCache = createRequestCache({ ttl: 3 * 60 * 1000, limit: 60 });
  const entityCache = createRequestCache({ ttl: 12 * 60 * 60 * 1000, limit: 250 });
  const vesselTrackCache = createRequestCache({ ttl: 90 * 1000, limit: 120 });
  const terrainTileCache = createRequestCache({ ttl: 24 * 60 * 60 * 1000, limit: 640 });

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

  // Stale-while-revalidate macro & benchmark caches hydrated from SQLite for 0ms warm boot
  const bootSnaps = enableLiveFeeds ? eventStore.loadFeedSnapshots() : {};
  let lastMacroSnapshot = bootSnaps.macro?.data || null;
  let lastMacroAt = bootSnaps.macro?.fetchedAt || 0;
  let lastBenchmarks = bootSnaps.benchmarks?.data || {};
  let macroInFlight = null;
  let macroTimer = null;

  function refreshMacroInBackground() {
    if (!macro?.snapshot) return Promise.resolve(null);
    if (macroInFlight) return macroInFlight;
    macroInFlight = Promise.resolve()
      .then(() => macro.snapshot())
      .then((snap) => {
        if (snap && (snap.indicators?.length || snap.series?.length)) {
          lastMacroSnapshot = snap;
          lastMacroAt = Date.now();
          eventStore.saveFeedSnapshot("macro", snap, "live", lastMacroAt);
        }
        return lastMacroSnapshot;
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
    // Wait up to 9s on cold start; if FRED takes longer, return fast & keep warming in background
    return Promise.race([
      p,
      new Promise((resolve) => setTimeout(() => resolve(lastMacroSnapshot), 9000)),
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

      return rows.map((row) => {
        const geography = resolvedArticleGeography(
          db,
          row.revision_id,
          { title: row.title, body: row.body, symbol: row.symbol },
          true,
        );
        const coords = coordinatesForGeography(geography);
        const linked = assetStmt.all(row.revision_id).map((a) => a.symbol);
        const symbols = [...new Set([row.symbol, ...linked].filter(Boolean))];
        return {
          id: row.revision_id,
          intType: "HUMINT",
          slug: row.slug,
          title: row.title,
          excerpt: cleanExcerpt(row.body, 190),
          author: row.author,
          publishedAt: row.published_at,
          revision: row.revision,
          symbols,
          geography,
          lat: coords?.lat ?? 20,
          lon: coords?.lon ?? 12,
          place: coords?.name || "Global",
        };
      });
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
    if (!enableLiveFeeds || !market?.quote) return {};
    return benchCache("benchmarks", async () => {
      const [quotesSettled, brentHist] = await Promise.all([
        Promise.allSettled(
          BENCHMARK_SYMBOLS.map((b) =>
            Promise.race([
              Promise.resolve().then(() => market.quote(b.symbol)),
              new Promise((resolve) => setTimeout(() => resolve(null), 3500)),
            ]),
          ),
        ),
        market.history
          ? Promise.race([
              Promise.resolve()
                .then(() => market.history("BZ=F", "3mo"))
                .catch(() => null),
              new Promise((resolve) => setTimeout(() => resolve(null), 3500)),
            ])
          : Promise.resolve(null),
      ]);

      const out = {};
      for (let i = 0; i < BENCHMARK_SYMBOLS.length; i++) {
        const b = BENCHMARK_SYMBOLS[i];
        const r = quotesSettled[i];
        if (r.status === "fulfilled" && r.value) {
          const val = Number.isFinite(r.value.originalPrice)
            ? r.value.originalPrice
            : r.value.price;
          if (Number.isFinite(val)) {
            out[b.key] = {
              symbol: b.symbol,
              label: b.label,
              value: val,
              unit: r.value.originalCurrency || b.unit,
              time: r.value.time || null,
            };
          }
        }
      }
      if (brentHist?.points?.length >= 2) {
        out.brentSeries = brentHist.points.slice(-36).map((p) => p.price);
      }
      if (Object.keys(out).length > 0) {
        lastBenchmarks = { ...lastBenchmarks, ...out };
        eventStore.saveFeedSnapshot("benchmarks", lastBenchmarks, "live", Date.now());
      }
      return Object.keys(out).length > 0 ? lastBenchmarks : lastBenchmarks;
    }).catch(() => lastBenchmarks);
  }

  async function overview(userId, { force = false } = {}) {
    const [macroRes, intel, benchmarks] = await Promise.all([
      readMacroWarm({ force }),
      intelFeeds.collectAll({ force }),
      fetchLiveBenchmarks(),
    ]);

    const macroList = macroRes?.indicators || macroRes?.series || [];
    const macroById = {};
    for (const series of macroList) {
      if (!series?.id) continue;
      macroById[series.id] = {
        id: series.id,
        label: series.label,
        value: series.latest?.value ?? null,
        date: series.latest?.date ?? null,
        unit: series.unit,
        change: series.change ?? series.delta ?? null,
        stale: series.status === "stale" || !!series.stale,
        source: series.source,
        points: Array.isArray(series.points)
          ? series.points.slice(-24).map((p) => p.value)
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

    const portfolioConstellation = buildPortfolioGlobalConstellation({
      holdings: pricedHoldings,
      journalPins,
      cyberAlerts: intel.cyberEvents,
      geointAlerts: [...intel.seismicEvents, ...intel.earthEvents],
      osintByNode: intel.headlinesByNode,
    });

    const allTracked = [
      ...userAssets.holdings,
      ...userAssets.watchlist,
      ...userAssets.research,
    ].slice(0, 24);

    // Map live benchmark symbols for hotspot cross-asset market proxy strips
    const benchBySymbol = new Map();
    for (const b of Object.values(benchmarks)) {
      if (b && b.symbol && Number.isFinite(b.value)) {
        benchBySymbol.set(b.symbol, b);
      }
    }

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

    const cpByPortId = intel.chokepoints?.byPortId || {};
    const maritimeChokepoints = MARITIME_CHOKEPOINT_PROFILES.map((cp) => {
      const live = cpByPortId[cp.portid] || null;
      return {
        ...cp,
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

    const nodes = GLOBE_NODES.map((node) => {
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
      const liveHeadlines = intel.headlinesByNode[node.id] || [];
      const wireSources = intel.wireSourcesByNode?.[node.id] || [];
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

      const linkedCp = chokepointByCanonicalNode.get(node.id) || null;
      return {
        ...node,
        intType,
        macroMetrics,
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
    };

    // Merge 105 Authoritative Flagship Refineries with live Climate TRACE v6 (728 Oil, 243 Steam Crackers,
    // 313 Alumina/Aluminum, 448 Chemicals) + Wikidata oil registry!
    // Enrich flagship refineries with live satellite throughput/utilization/CO2e when co-located within 18 km.
    const liveRefItems = intel.wikidataRefineries || [];
    const ctOilList = liveRefItems.filter((r) => r.climateTrace && r.category === "oil");
    const enrichedFlagships = GLOBAL_REFINERIES.map((fl) => {
      if (fl.category !== "oil") return fl;
      const match = ctOilList.find(
        (ct) => haversineKm({ lat: fl.lat, lon: fl.lon }, { lat: ct.lat, lon: ct.lon }) < 18,
      );
      if (!match) return fl;
      return {
        ...fl,
        annualThroughput: match.annualThroughput || "",
        utilizationPct: match.utilizationPct ?? null,
        co2eMtYr: match.co2eMtYr || "",
        emissionsIntensity: match.emissionsIntensity || "",
        climateTraceEnriched: true,
      };
    });

    const acceptedRefs = [...enrichedFlagships];
    for (const item of liveRefItems) {
      const threshKm = item.climateTrace ? 10 : 16;
      const dup = acceptedRefs.some(
        (ex) =>
          (ex.category === item.category || (!item.climateTrace && ex.category === "oil")) &&
          haversineKm({ lat: ex.lat, lon: ex.lon }, { lat: item.lat, lon: item.lon }) < threshKm,
      );
      if (!dup) acceptedRefs.push(item);
    }
    const refineries = acceptedRefs;
    const refineriesMeta = {
      totalCount: refineries.length,
      flagshipCount: GLOBAL_REFINERIES.length,
      oilCount: refineries.filter((r) => r.category === "oil").length,
      gasCount: refineries.filter((r) => r.category === "gas").length,
      petrochemCount: refineries.filter((r) => r.category === "petrochem").length,
      reeCount: refineries.filter((r) => r.category === "ree").length,
      metalsCount: refineries.filter((r) => r.category === "metals").length,
      climateTraceCount: refineries.filter((r) => r.climateTrace || r.climateTraceEnriched).length,
      countriesCount: new Set(refineries.map((r) => r.country).filter(Boolean)).size,
    };

    // Merge Exhaustive Flagship Semiconductor Fabs & Critical Minerals with live Climate TRACE v6
    // Copper (914), Bauxite (274) & Iron Ore (260) operating mines (deduplicated within 10 km).
    const acceptedFabsMinerals = [...FAB_MINERAL_HUBS];
    for (const mine of intel.climateTraceMines || []) {
      const dup = acceptedFabsMinerals.some(
        (ex) =>
          ex.category === mine.category &&
          haversineKm({ lat: ex.lat, lon: ex.lon }, { lat: mine.lat, lon: mine.lon }) < 10,
      );
      if (!dup) acceptedFabsMinerals.push(mine);
    }
    const fabMinerals = acceptedFabsMinerals;
    const fabMineralsMeta = {
      totalCount: fabMinerals.length,
      flagshipCount: FAB_MINERAL_HUBS.length,
      fabCount: fabMinerals.filter((f) => f.category === "fab").length,
      batteryCount: fabMinerals.filter((f) => f.category === "battery").length,
      reeUraniumCount: fabMinerals.filter((f) => f.category === "ree_uranium").length,
      copperCount: fabMinerals.filter((f) => f.category === "copper").length,
      bauxiteIronCount: fabMinerals.filter((f) => f.category === "bauxite_iron").length,
      climateTraceCount: fabMinerals.filter((f) => f.climateTrace).length,
      countriesCount: new Set(fabMinerals.map((f) => f.country).filter(Boolean)).size,
    };

    const macroCatalysts = buildUpcomingMacroCatalysts(Date.now());
    const visit = userId
      ? eventStore.touchUserVisit(userId)
      : { previousVisitAt: 0 };
    const newSinceLastVisit =
      userId && visit.previousVisitAt > 0
        ? breakingSignals.filter(
            (s) => s.publishedAt && s.publishedAt > visit.previousVisitAt,
          ).length
        : 0;
    const historyMeta = eventStore.queryHistory({
      sinceMs: Date.now() - 90 * 86_400_000,
      limit: 20,
    });

    return {
      authenticated: Boolean(userId),
      generatedAt: Date.now(),
      refreshedAt: intel.checkedAt || Date.now(),
      wireCount: intel.wireCount || 0,
      visit: {
        previousVisitAt: visit.previousVisitAt,
        newSinceLastVisit,
      },
      archiveTotal: historyMeta.total,
      nodes,
      corridors: GLOBE_CORRIDORS,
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
      pipelines: STRATEGIC_PIPELINES.map((p) => ({
        ...p,
        ...(PIPELINE_TECH_SPECS[p.id] || {}),
      })),
      fabMinerals,
      fabMineralsMeta,
      refineries,
      refineriesMeta,
      conflictTheaters: (() => {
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
          // Dynamic real-time intensity (0-100) computed purely from live velocity, severity & corroboration
          const floor = t.baseFloor ?? 50;
          const liveBoost =
            Math.min(18, matchedEvents.length * 2.2) +
            Math.min(10, recent24h * 2.5) +
            Math.min(8, criticalHits * 1.6) +
            Math.min(6, uniqueWires * 1.4);
          const intensity = Math.max(20, Math.min(99, Math.round(floor + liveBoost)));
          const status =
            t.isDynamic
              ? recent24h >= 3 || criticalHits >= 2
                ? "active"
                : "emerging"
              : t.baseStatus === "war" || intensity >= 86
                ? "war"
                : intensity >= 70
                  ? "active"
                  : t.baseStatus || "flashpoint";
          const severity =
            status === "war" || criticalHits >= 3 || intensity >= 82
              ? "critical"
              : intensity >= 58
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
              const b = Object.values(benchmarks || {}).find((x) => x?.symbol === sym);
              return b
                ? {
                    symbol: b.symbol,
                    label: b.label,
                    price: b.price,
                    changePct: b.changePct,
                    unit: b.unit,
                  }
                : { symbol: sym, label: sym, price: null, changePct: null, unit: "" };
            })
            .slice(0, 4);

          return {
            ...t,
            sourceLinks: resolveConflictSourceLinks(t.actorSources),
            status,
            severity,
            intensity,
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
        hydrated.sort(
          (a, b) =>
            (b.intensity || 0) - (a.intensity || 0) ||
            (b.liveEventCount || 0) - (a.liveEventCount || 0),
        );
        return hydrated;
      })(),
      conflictEvents: intel.conflictEvents || [],
      conflictArcs: CONFLICT_ARCS,
      conflictMeta: {
        ...(intel.conflictMeta || { gdeltCount: 0, wireCount: 0, activeWires: 0, emergingCount: 0, totalEvents: 0 }),
        theatersCount: CONFLICT_THEATERS.length + (intel.conflictEmergingTheaters?.length || 0),
        activeWarsCount: CONFLICT_THEATERS.filter((t) => t.baseStatus === "war").length,
        emergingCount: intel.conflictEmergingTheaters?.length || 0,
        flashpointsCount: CONFLICT_THEATERS.filter(
          (t) => t.baseStatus === "flashpoint" || t.baseStatus === "escalated",
        ).length,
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
        fedFunds: macroById.FEDFUNDS || null,
        ecbRate: macroById.ECBDFR || null,
        us10y: macroById.DGS10 || null,
        us2y: macroById.DGS2 || null,
        yieldSpread: macroById.T10Y2Y || null,
        usCpi: macroById.CPIAUCSL || null,
        euCpi: macroById.CP0000EZ19M086NEST || null,
        ukCpi: macroById.FPCPITOTLZGGBR || null,
        jpCpi: macroById.FPCPITOTLZGJPN || null,
        hySpread: macroById.BAMLH0A0HYM2 || null,
        dollar: macroById.DTWEXBGS || null,
      },
      benchmarks,
      feeds: {
        fred: Object.keys(macroById).length > 0 ? "live" : "warming",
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
        weather: weatherService.peek().status,
        journal: journalPins.length > 0 ? "live" : "ready",
        capitol: capitolRecent.length > 0 ? "live" : "ready",
      },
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

  async function stockFocus(userId, rawSymbol, rawName = "") {
    const sym = String(rawSymbol || "")
      .trim()
      .toUpperCase();
    if (!/^[A-Z0-9.^=:_/-]{1,40}$/.test(sym)) {
      throw Object.assign(Error("Invalid symbol."), { statusCode: 400 });
    }

    const userAssets = readUserAssets(userId);
    const knownAsset = [
      ...userAssets.holdings,
      ...userAssets.watchlist,
      ...userAssets.research,
    ].find((a) => a.symbol === sym);

    const cacheKey = `stock:${userId || "public"}:${sym}`;
    const [liveData, intel] = await Promise.all([
      stockCache(cacheKey, async () => {
        const storedSources = readStockSources(userId, sym);
        const [quoteRes, historyRes, politicsRes] = await Promise.allSettled([
          market?.quote
            ? Promise.resolve().then(() => market.quote(sym))
            : Promise.resolve(null),
          market?.history
            ? Promise.resolve().then(() => market.history(sym, "1y"))
            : Promise.resolve(null),
          politics?.evidence
            ? Promise.resolve().then(() =>
                politics.evidence({
                  symbol: sym,
                  name: rawName || knownAsset?.name || sym,
                }),
              )
            : Promise.resolve([]),
        ]);

        const quote = quoteRes.status === "fulfilled" ? quoteRes.value : null;
        const history =
          historyRes.status === "fulfilled"
            ? historyRes.value?.points || []
            : [];
        const politicalDisclosures =
          politicsRes.status === "fulfilled" && Array.isArray(politicsRes.value)
            ? politicsRes.value
            : [];

        let sources = storedSources;
        if (sources.length < 4 && connectors?.collect) {
          try {
            const collected = await Promise.race([
              connectors.collect({
                symbol: sym,
                name: rawName || knownAsset?.name || quote?.name || sym,
              }),
              new Promise((resolve) => setTimeout(() => resolve(null), 4200)),
            ]);
            if (collected?.sources?.length) {
              const seenTitles = new Set(sources.map((s) => s.title));
              for (const item of collected.sources) {
                if (!seenTitles.has(item.title)) {
                  sources = [...sources, item];
                  seenTitles.add(item.title);
                }
              }
            }
          } catch {
            // Graceful degradation.
          }
        }

        return { quote, history, sources, politicalDisclosures };
      }),
      intelFeeds.collectAll(),
    ]);

    const journalArticles = readStockJournal(sym);
    const scenarios = readStockScenarios(userId, sym);
    const inPortfolio = userAssets.holdings.find((h) => h.symbol === sym) || null;
    const inWatchlist = userAssets.watchlist.some((w) => w.symbol === sym);
    const secFilings = (liveData.sources || [])
      .filter((s) => s.kind === "filing" || s.connector === "sec")
      .slice(0, 6);

    const profile = buildStockGlobalProfile({
      symbol: sym,
      name: rawName || knownAsset?.name || liveData.quote?.name || sym,
      exchange: knownAsset?.exchange || liveData.quote?.exchange || "",
      quote: liveData.quote,
      history: liveData.history,
      sources: liveData.sources,
      journalArticles,
      scenarios,
      politicalDisclosures: liveData.politicalDisclosures,
      cyberAlerts: intel.cyberEvents,
      geointAlerts: [...intel.seismicEvents, ...intel.earthEvents],
      osintByNode: intel.headlinesByNode,
    });

    return {
      ...profile,
      ownership: inPortfolio
        ? { status: "portfolio", qty: inPortfolio.qty, basisEur: inPortfolio.basisEur }
        : inWatchlist
          ? { status: "watchlist" }
          : { status: "external" },
      secFilings,
      filingGeoSplits: extractFilingGeoSplits(liveData.sources || []),
    };
  }

  async function history(_userId, { days = 30 } = {}) {
    const safeDays = Math.min(90, Math.max(1, Number(days) || 30));
    const sinceMs = Date.now() - safeDays * 86_400_000;
    const data = eventStore.queryHistory({ sinceMs, limit: 300 });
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
        subtitle: `${String(t.baseStatus || "active").toUpperCase()} · ${t.region}`,
        intType: "CONFLICT",
        status: t.baseStatus === "war" ? "critical" : "elevated",
        hay: `${t.name} ${t.shortName} ${t.region} ${t.belligerents.join(" ")} ${(t.involvedNations || []).map((n) => n.name).join(" ")} ${t.keywords.join(" ")} conflict war theater`.toLowerCase(),
      })),
      ...buildUpcomingMacroCatalysts().map((c) => ({
        type: "node",
        id: c.id,
        title: c.title,
        subtitle: `${c.category} · ${c.city}`,
        intType: "CATALYST",
        status: c.daysAway <= 3 ? "elevated" : "open",
        hay: `${c.title} ${c.shortName} ${c.city} ${c.category}`.toLowerCase(),
      })),
    ]
      .filter((item) => ql && item.hay.includes(ql))
      .slice(0, 6)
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
      .slice(0, 8)
      .map((a) => ({
        type: "stock",
        symbol: a.symbol,
        title: a.symbol,
        subtitle: `${a.name}${a.exchange ? ` · ${a.exchange}` : ""}`,
        tracked: true,
      }));

    let marketStocks = [];
    if (q.length >= 2 && market?.search) {
      try {
        const found = await Promise.race([
          Promise.resolve().then(() => market.search(q)),
          new Promise((resolve) => setTimeout(() => resolve([]), 3500)),
        ]);
        const list = Array.isArray(found) ? found : found?.results || [];
        const localSet = new Set(localStocks.map((s) => s.symbol));
        marketStocks = list
          .filter((item) => item?.symbol && !localSet.has(item.symbol))
          .slice(0, 8)
          .map((item) => ({
            type: "stock",
            symbol: item.symbol,
            title: item.symbol,
            subtitle: `${item.name || item.symbol}${item.exchange ? ` · ${item.exchange}` : ""}`,
            exchange: item.exchange || "",
            tracked: false,
          }));
      } catch {
        marketStocks = [];
      }
    }

    return {
      query: q,
      stocks: [...localStocks, ...marketStocks],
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
        const lat = coords ? Number(coords[1]) : Number(byok?.lat ?? byok?.LATITUDE);
        const lon = coords ? Number(coords[0]) : Number(byok?.lon ?? byok?.LONGITUDE);
        const rawTrack = Array.isArray(trackGeo?.geometry?.coordinates)
          ? trackGeo.geometry.coordinates
          : [];
        const step = Math.max(1, Math.floor(rawTrack.length / 150));
        const track = [];
        for (let i = 0; i < rawTrack.length; i += step) {
          const pt = rawTrack[i];
          if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
            track.push([Number(pt[1].toFixed(4)), Number(pt[0].toFixed(4))]);
          }
        }
        if (rawTrack.length > 1) {
          const last = rawTrack[rawTrack.length - 1];
          if (Array.isArray(last) && last.length >= 2) {
            const lastPair = [Number(last[1].toFixed(4)), Number(last[0].toFixed(4))];
            const prev = track.at(-1);
            if (!prev || prev[0] !== lastPair[0] || prev[1] !== lastPair[1]) track.push(lastPair);
          }
        }
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          const livePair = [Number(lat.toFixed(4)), Number(lon.toFixed(4))];
          const prev = track.at(-1);
          if (!prev || Math.hypot(prev[0] - livePair[0], prev[1] - livePair[1]) > 0.002) {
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
          lat: Number.isFinite(lat) ? Number(lat.toFixed(4)) : null,
          lon: Number.isFinite(lon) ? Number(lon.toFixed(4)) : null,
          sog: Number.isFinite(sog) && sog < 55 ? Number(sog.toFixed(1)) : null,
          cog: Number.isFinite(cog) && cog < 360 ? Math.round(cog) : null,
          heading: Number.isFinite(Number(p.heading)) && Number(p.heading) < 360 ? Math.round(Number(p.heading)) : null,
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

  async function terrainTile(rawLayer, rawZ, rawX, rawY) {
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
    if (!["dem", "imagery", "hillshade"].includes(layer)) {
      throw Object.assign(Error("Invalid terrain tile layer"), { statusCode: 400 });
    }
    const z = Number(zNum);
    const x = Number(xNum);
    const y = Number(yNum);
    if (!Number.isInteger(z) || z < 3 || z > 10) {
      throw Object.assign(Error("Invalid terrain zoom level"), { statusCode: 400 });
    }
    const maxTile = 1 << z;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= maxTile || y < 0 || y >= maxTile) {
      throw Object.assign(Error("Invalid terrain tile coordinates"), { statusCode: 400 });
    }
    if (!enableLiveFeeds) {
      throw Object.assign(Error("Terrain tiles unavailable offline"), { statusCode: 503 });
    }
    return terrainTileCache(`${layer}/${z}/${x}/${y}`, async () => {
      const url =
        layer === "imagery"
          ? `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`
          : layer === "hillshade"
            ? `https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/${z}/${y}/${x}`
            : `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
      const contentType = layer === "dem" ? "image/png" : "image/jpeg";
      let lastErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetcher(url, {
            headers: { "user-agent": "Reentry-Global-Intelligence/3.0", accept: contentType },
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok) {
            throw Object.assign(Error(`Terrain tile HTTP ${res.status}`), { statusCode: 502 });
          }
          return { buf: Buffer.from(await res.arrayBuffer()), contentType };
        } catch (err) {
          lastErr = err;
          if (attempt === 0) await new Promise((r) => setTimeout(r, 250));
        }
      }
      throw lastErr || Object.assign(Error("Terrain tile fetch failed"), { statusCode: 502 });
    });
  }

  return {
    overview,
    stockFocus,
    search,
    history,
    entityDetail,
    vessels,
    weatherSummary,
    weatherTexture,
    weatherPoint,
    terrainTile,
    start,
    stop,
  };
}
