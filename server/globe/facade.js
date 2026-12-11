// Strictly read-only, non-reentrant internal Globe Read Facade shared across
// Reentry services (connectors, AI writing, media composer, asset context,
// source monitor, scenarios, markets, capitol, and MCP).
//
// INVARIANT: Never invokes connectors.collect(), stockFocus(), or blocking cold
// external fetches. Reads solely from warm caches, SQLite event/feed stores,
// and pure domain models.

import {
  buildUpcomingMacroCatalysts,
  GLOBE_NODES,
  MARITIME_CHOKEPOINT_PROFILES,
} from "../../src/domain/globe-catalog.js";
import { CONFLICT_THEATERS } from "../../src/domain/globe-conflicts-catalog.js";
import {
  buildMultiAssetComparison,
  buildPortfolioGlobalConstellation,
  buildStockGlobalProfile,
} from "../../src/domain/globe-simulation.js";
import { COUNTRY_COORDS, haversineKm } from "../../src/domain/globe-geography.js";
import { buildMacroAnalytics } from "../macro/analytics.js";

const PRIMARY_URLS = Object.freeze({
  portwatch: "https://portwatch.imf.org/",
  gieGas: "https://agsi.gie.eu/",
  energyCharts: "https://energy-charts.info/",
  firms: "https://firms.modaps.eosdis.nasa.gov/",
  usgs: "https://earthquake.usgs.gov/earthquakes/map/",
  eonet: "https://eonet.gsfc.nasa.gov/",
  cisa: "https://www.cisa.gov/known-exploited-vulnerabilities-catalog",
  noaaGfs: "https://www.ncei.noaa.gov/products/weather-climate-models/global-forecast",
  fedReg: "https://www.federalregister.gov/",
  ecb: "https://data.ecb.europa.eu/",
  bis: "https://data.bis.org/",
});

const NODE_BY_ID = new Map(GLOBE_NODES.map((n) => [n.id, n]));
const CHOKEPOINT_BY_ID = new Map(MARITIME_CHOKEPOINT_PROFILES.map((c) => [c.id, c]));
const THEATER_BY_ID = new Map(CONFLICT_THEATERS.map((t) => [t.id, t]));

const REGION_TO_GLOBE_REGIONS = Object.freeze({
  "north-america": ["North America", "Americas", "US"],
  "central-south-america": ["South America", "Latin America", "Americas"],
  europe: ["Europe", "EMEA", "UK"],
  asia: ["Asia", "East Asia", "South Asia", "Southeast Asia", "Middle East", "APAC"],
  africa: ["Africa", "Middle East & Africa", "MENA"],
  oceania: ["Oceania", "Australia", "APAC"],
  global: ["Global"],
});

function safeHttpsUrl(value, fallback = null) {
  try {
    const u = new URL(String(value || "").trim());
    if (u.protocol === "https:" && !u.username && !u.password && u.href.length <= 2000) {
      return u.href;
    }
  } catch {
    // Fall through
  }
  return fallback;
}

function isoDate(ms = Date.now()) {
  const n = Number(ms);
  return new Date(Number.isFinite(n) && n > 0 ? n : Date.now())
    .toISOString()
    .slice(0, 10);
}

function normalizeSymbol(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase();
}

export function createGlobeFacade({
  db,
  eventStore,
  peekIntel,
  peekLiveNodes,
  peekMacroSnapshot,
  peekWeather,
  peekSat,
  readUserAssets,
  readStockSources,
  extractFilingGeoSplits,
  readStockJournal,
  readStockScenarios,
} = {}) {
  function liveNodeList() {
    const liveMap = peekLiveNodes?.();
    if (liveMap && liveMap.size > 0) return [...liveMap.values()];
    return GLOBE_NODES;
  }

  function liveNodeMap() {
    const liveMap = peekLiveNodes?.();
    if (liveMap && liveMap.size > 0) return liveMap;
    return NODE_BY_ID;
  }

  function macroByIdMap() {
    const snap = peekMacroSnapshot?.();
    const list = snap?.indicators || snap?.series || [];
    const byId = {};
    for (const ind of list) {
      if (ind?.id) byId[ind.id] = ind;
    }
    return byId;
  }

  function macroAnalyticsWarm() {
    const snap = peekMacroSnapshot?.();
    if (snap?.analytics) return snap.analytics;
    const byId = macroByIdMap();
    if (!Object.keys(byId).length) return null;
    try {
      return buildMacroAnalytics(byId);
    } catch {
      return null;
    }
  }

  function readWatchlistSymbols(userId, watchlistId) {
    if (!db || !userId || !watchlistId) return [];
    try {
      const row = db
        .prepare("SELECT symbols FROM watchlists WHERE id = ? AND user_id = ?")
        .get(watchlistId, userId);
      if (!row?.symbols) return [];
      const arr = JSON.parse(row.symbols);
      return Array.isArray(arr)
        ? arr.map((s) => normalizeSymbol(typeof s === "string" ? s : s?.symbol)).filter(Boolean)
        : [];
    } catch {
      return [];
    }
  }

  function getMacroCatalysts({ daysAhead = 45 } = {}) {
    const intel = peekIntel?.() || {};
    const list = buildUpcomingMacroCatalysts(Date.now(), intel.macroCalendar);
    const maxDays = Math.min(180, Math.max(1, Number(daysAhead) || 45));
    return list
      .filter((c) => Number.isFinite(c.daysAway) && c.daysAway >= -1 && c.daysAway <= maxDays)
      .map((c) => ({
        id: c.id,
        title: c.title,
        shortName: c.shortName,
        category: c.category,
        city: c.city,
        nodeId: c.nodeId,
        lat: c.lat,
        lon: c.lon,
        scheduledAt: c.scheduledAt,
        daysAway: c.daysAway,
        symbols: c.symbols || [],
        scheduleSource: c.scheduleSource || "official",
        url: safeHttpsUrl(c.url, PRIMARY_URLS.ecb),
      }));
  }

  function getPhysicalMacro() {
    const intel = peekIntel?.() || {};
    const wx = peekWeather?.() || {};
    const cpRows = Array.isArray(intel.chokepoints?.items)
      ? intel.chokepoints.items
      : Array.isArray(intel.chokepoints)
        ? intel.chokepoints
        : [];
    const chokepoints = cpRows
      .filter((c) => Number.isFinite(c?.deltaVsBaselinePct))
      .map((c) => ({
        id: c.id || c.portid,
        name: c.name,
        nodeId: c.canonicalNodeId || c.nodeId || null,
        avg7dTotal: c.avg7dTotal ?? null,
        deltaVsBaselinePct: c.deltaVsBaselinePct,
        sparkline: Array.isArray(c.sparkline) ? c.sparkline.slice(-14) : [],
        url: PRIMARY_URLS.portwatch,
      }))
      .sort((a, b) => Math.abs(b.deltaVsBaselinePct) - Math.abs(a.deltaVsBaselinePct));

    const euGas = intel.euGas?.euStorage || intel.euGas || null;
    const euGasFillPct = Number.isFinite(euGas?.fillPct)
      ? euGas.fillPct
      : Number.isFinite(euGas?.full)
        ? euGas.full
        : null;

    const powerGrids = Array.isArray(intel.powerGrids?.countries)
      ? intel.powerGrids.countries
      : Array.isArray(intel.powerGrids)
        ? intel.powerGrids
        : [];
    const gridList = powerGrids
      .filter((g) => g?.countryCode || g?.code)
      .map((g) => ({
        code: g.countryCode || g.code,
        name: g.name || g.countryCode || g.code,
        spotEurMwh: Number.isFinite(g.spotEurMwh) ? g.spotEurMwh : null,
        cleanPct: Number.isFinite(g.cleanPct) ? g.cleanPct : null,
        totalGw: Number.isFinite(g.totalGw) ? g.totalGw : null,
        url: PRIMARY_URLS.energyCharts,
      }));

    const weatherIndices = Array.isArray(wx.regionalIndices)
      ? wx.regionalIndices.map((idx) => ({
          id: idx.id,
          name: idx.name || idx.title,
          region: idx.region || "",
          score: idx.riskScore ?? idx.score ?? null,
          level: idx.riskLevel || idx.level || "low",
          summary: idx.summary || idx.detail || "",
          symbols: idx.symbols || [],
          url: PRIMARY_URLS.noaaGfs,
        }))
      : [];

    const stressedHubs = Array.isArray(wx.assetImpacts)
      ? wx.assetImpacts
          .filter((a) => (a.riskScore || 0) >= 35)
          .sort((a, b) => (b.riskScore || 0) - (a.riskScore || 0))
          .slice(0, 10)
          .map((a) => ({
            id: a.id,
            name: a.name,
            kind: a.kind,
            riskScore: a.riskScore,
            riskLevel: a.riskLevel,
            reasons: a.reasons || [],
            symbols: a.symbols || [],
            url: PRIMARY_URLS.noaaGfs,
          }))
      : [];

    return {
      asOf: isoDate(),
      chokepoints: chokepoints.slice(0, 12),
      euGas: euGasFillPct !== null
        ? {
            fillPct: euGasFillPct,
            trend: euGas?.trend ?? null,
            gasDay: euGas?.gasDay || isoDate(),
            url: PRIMARY_URLS.gieGas,
          }
        : null,
      powerGrids: gridList.slice(0, 10),
      weatherIndices,
      stressedWeatherHubs: stressedHubs,
    };
  }

  function getBrief({ window = "24h", intType = "ALL", limit = 25 } = {}) {
    const intel = peekIntel?.() || {};
    const wx = peekWeather?.() || {};
    const sat = peekSat?.() || {};
    const windowMs = window === "7d" ? 7 * 86_400_000 : 86_400_000;
    const maxItems = Math.min(60, Math.max(5, Number(limit) || 25));

    const nodes = liveNodeList();
    const elevatedNodes = nodes
      .filter((n) => n.status === "critical" || n.status === "elevated")
      .map((n) => ({
        id: n.id,
        name: n.name,
        region: n.region,
        kind: n.kind,
        status: n.status,
        reasons: (n.statusReasons || []).slice(0, 3),
        sectors: (n.sectors || []).slice(0, 4),
      }));

    const conflicts = CONFLICT_THEATERS.map((t) => {
      const live = (intel.conflictTheaters || []).find((x) => x.id === t.id);
      return {
        id: t.id,
        name: t.name,
        region: t.region,
        status: live?.status || t.baseStatus,
        intensity: live?.intensity ?? (t.baseStatus === "war" ? 80 : t.baseStatus === "active" ? 60 : 35),
        commodities: t.commodities || [],
        marketProxies: (t.marketProxies || []).slice(0, 5),
        chokepointIds: t.chokepointIds || [],
      };
    })
      .filter((t) => t.status === "war" || t.status === "active" || t.status === "escalated" || t.intensity >= 55)
      .sort((a, b) => b.intensity - a.intensity)
      .slice(0, 10);

    const archived = eventStore
      ? eventStore.queryFiltered({
          sinceMs: Date.now() - windowMs,
          intType,
          limit: maxItems,
        })
      : { events: [], total: 0 };

    const signals = archived.events.slice(0, maxItems).map((ev) => ({
      id: ev.id,
      title: ev.name || ev.headline || "Signal",
      intType: ev.intType || "OSINT",
      kind: ev.type || ev.kind || "signal",
      severity: ev.severity || "normal",
      nodeId: ev.nodeId || null,
      symbol: ev.symbol || null,
      publishedAt: ev.publishedAt || null,
      url: safeHttpsUrl(ev.url, PRIMARY_URLS.portwatch),
    }));

    const thermalAlerts = (sat.firms?.thermalHubAlerts || [])
      .slice(0, 8)
      .map((t) => ({
        id: t.id,
        hub: t.nearHub?.name || t.region,
        category: t.nearHub?.category || "thermal",
        maxFrp: t.maxFrp,
        count: t.count,
        symbols: t.nearHub?.symbols || [],
        url: PRIMARY_URLS.firms,
      }));

    const physical = getPhysicalMacro();
    const catalysts = getMacroCatalysts({ daysAhead: 21 }).slice(0, 8);
    const analytics = macroAnalyticsWarm();

    return {
      asOf: new Date().toISOString(),
      window: window === "7d" ? "7d" : "24h",
      intType: String(intType || "ALL").toUpperCase(),
      elevatedNodes,
      activeConflicts: conflicts,
      chokepoints: physical.chokepoints.slice(0, 8),
      euGas: physical.euGas,
      weatherIndices: physical.weatherIndices,
      weatherAlertsCount: wx.stats?.activeAlerts || 0,
      thermalAlerts,
      upcomingCatalysts: catalysts,
      centralBankCount: analytics?.centralBankMatrix?.length || 0,
      signals,
    };
  }

  function getStockExposure(rawSymbol, { name = "", userId = null } = {}) {
    const sym = normalizeSymbol(rawSymbol);
    if (!sym || !/^[A-Z0-9.^=:_/-]{1,40}$/.test(sym)) return null;

    const intel = peekIntel?.() || {};
    const wx = peekWeather?.() || {};
    const sat = peekSat?.() || {};
    const storedSources = readStockSources ? readStockSources(userId, sym) : [];
    const journalArticles = readStockJournal ? readStockJournal(sym) : [];
    const scenarios = readStockScenarios && userId ? readStockScenarios(userId, sym) : [];

    const profile = buildStockGlobalProfile({
      symbol: sym,
      name: name || sym,
      exchange: "",
      quote: null,
      history: [],
      sources: storedSources,
      journalArticles,
      scenarios,
      politicalDisclosures: [],
      cyberAlerts: intel.cyberEvents || [],
      geointAlerts: [...(intel.seismicEvents || []), ...(intel.earthEvents || [])],
      osintByNode: intel.headlinesByNode || {},
      liveNodesById: liveNodeMap(),
    });

    const exposedNodeIds = [
      ...new Set(
        (profile.exposures || [])
          .map((e) => e.nodeId || e.id)
          .filter((id) => id && NODE_BY_ID.has(id)),
      ),
    ];

    const elevatedNodes = exposedNodeIds
      .map((id) => liveNodeMap().get(id) || NODE_BY_ID.get(id))
      .filter((n) => n && (n.status === "elevated" || n.status === "critical"))
      .map((n) => ({
        id: n.id,
        name: n.name,
        status: n.status,
        reasons: (n.statusReasons || []).slice(0, 3),
        region: n.region,
      }));

    const recentEvents = eventStore
      ? eventStore
          .queryFiltered({
            sinceMs: Date.now() - 30 * 86_400_000,
            nodeIds: exposedNodeIds,
            symbol: sym,
            limit: 12,
          })
          .events.map((ev) => ({
            id: ev.id,
            title: ev.name || ev.headline || "Signal",
            intType: ev.intType || "OSINT",
            severity: ev.severity || "normal",
            nodeId: ev.nodeId || null,
            publishedAt: ev.publishedAt || null,
            url: safeHttpsUrl(ev.url),
          }))
      : [];

    const weatherAlerts = (wx.assetImpacts || [])
      .filter(
        (a) =>
          (a.riskScore || 0) >= 35 &&
          ((a.symbols || []).includes(sym) || exposedNodeIds.includes(a.nodeId || a.id)),
      )
      .slice(0, 5)
      .map((a) => ({
        id: a.id,
        name: a.name,
        riskScore: a.riskScore,
        riskLevel: a.riskLevel,
        reasons: a.reasons || [],
        url: PRIMARY_URLS.noaaGfs,
      }));

    const thermalAlerts = (sat.firms?.thermalHubAlerts || [])
      .filter((t) => (t.nearHub?.symbols || []).includes(sym))
      .slice(0, 5)
      .map((t) => ({
        id: t.id,
        hub: t.nearHub?.name || t.region,
        maxFrp: t.maxFrp,
        count: t.count,
        url: PRIMARY_URLS.firms,
      }));

    const cyberAlerts = (profile.exposures || [])
      .flatMap((e) => e.cyberRefs || [])
      .slice(0, 5)
      .map((c) => ({
        title: c.title || c.name || c.cveID || "CISA KEV advisory",
        vendor: c.vendor || "",
        url: safeHttpsUrl(c.url, PRIMARY_URLS.cisa),
      }));

    const filingGeoSplits = extractFilingGeoSplits
      ? extractFilingGeoSplits(storedSources)
      : [];

    const primarySourceUrls = [
      ...new Set(
        [
          ...recentEvents.map((e) => e.url),
          ...filingGeoSplits.map((f) => safeHttpsUrl(f.sourceUrl)),
          ...cyberAlerts.map((c) => c.url),
          ...weatherAlerts.map((w) => w.url),
          ...thermalAlerts.map((t) => t.url),
          PRIMARY_URLS.portwatch,
        ].filter(Boolean),
      ),
    ];

    return {
      symbol: sym,
      name: profile.name || name || sym,
      sector: profile.sector || "Global",
      origin: profile.origin || null,
      exposedNodeIds,
      exposures: (profile.exposures || []).slice(0, 10).map((e) => ({
        id: e.nodeId || e.id,
        name: e.name || e.title,
        kind: e.kind || "node",
        role: e.role || e.impact || "exposure",
        direction: e.direction || "headwind",
        status: e.status || "open",
        lat: e.lat,
        lon: e.lon,
        region: e.region || "",
        reason: e.reason || e.connection || "",
      })),
      elevatedNodes,
      filingGeoSplits,
      recentEvents,
      cyberAlerts,
      weatherAlerts,
      thermalAlerts,
      primarySourceUrls,
    };
  }

  function getEventsForAsset(rawSymbol, { days = 90, limit = 40 } = {}) {
    const sym = normalizeSymbol(rawSymbol);
    if (!sym || !eventStore) return { symbol: sym, events: [], catalysts: [] };
    const safeDays = Math.min(90, Math.max(1, Number(days) || 90));
    const exposure = getStockExposure(sym);
    const nodeIds = exposure?.exposedNodeIds || [];
    const { events } = eventStore.queryFiltered({
      sinceMs: Date.now() - safeDays * 86_400_000,
      nodeIds,
      symbol: sym,
      limit: Math.min(80, Math.max(5, Number(limit) || 40)),
    });
    const catalysts = getMacroCatalysts({ daysAhead: 30 })
      .filter((c) => !nodeIds.length || nodeIds.includes(c.nodeId) || c.category === "monetary" || c.category === "inflation")
      .slice(0, 8);
    return {
      symbol: sym,
      nodeIds,
      events: events.map((ev) => ({
        id: ev.id,
        ts: ev.publishedAt,
        title: ev.name || ev.headline || "Signal",
        intType: ev.intType || "OSINT",
        severity: ev.severity || "normal",
        nodeId: ev.nodeId || null,
        url: safeHttpsUrl(ev.url),
      })),
      catalysts: catalysts.map((c) => ({
        id: c.id,
        ts: c.scheduledAt,
        title: c.title,
        shortName: c.shortName,
        daysAway: c.daysAway,
        nodeId: c.nodeId,
        url: c.url,
      })),
    };
  }

  function getGeographyPacket({
    regions = [],
    countries = [],
    nodes = [],
    theaters = [],
    days = 30,
    maxChars = 20000,
  } = {}) {
    const intel = peekIntel?.() || {};
    const safeMax = Math.min(24000, Math.max(1500, Number(maxChars) || 20000));
    const regionTokens = new Set();
    for (const r of regions || []) {
      const mapped = REGION_TO_GLOBE_REGIONS[String(r || "").toLowerCase()] || [String(r || "")];
      for (const tok of mapped) regionTokens.add(tok.toLowerCase());
    }
    const countryCodes = new Set(
      (countries || []).map((c) => String(c || "").trim().toUpperCase()).filter(Boolean),
    );
    const countryAnchors = [...countryCodes]
      .map((code) => COUNTRY_COORDS[code])
      .filter((c) => c && Number.isFinite(c.lat) && Number.isFinite(c.lon));

    const matchedNodeMap = new Map();
    for (const id of nodes || []) {
      const n = liveNodeMap().get(id) || NODE_BY_ID.get(id);
      if (n) matchedNodeMap.set(n.id, n);
    }
    for (const n of liveNodeList()) {
      if (matchedNodeMap.has(n.id)) continue;
      const nRegion = String(n.region || "").toLowerCase();
      const regionMatch = [...regionTokens].some(
        (tok) => tok === "global" || (tok && nRegion.includes(tok)),
      );
      const countryMatch = countryAnchors.some(
        (a) => haversineKm(a.lat, a.lon, n.lat, n.lon) <= 1350,
      );
      if (regionMatch || countryMatch) matchedNodeMap.set(n.id, n);
    }

    const matchedNodes = [...matchedNodeMap.values()]
      .sort((a, b) => {
        const rank = { critical: 0, elevated: 1, open: 2 };
        return (rank[a.status] ?? 2) - (rank[b.status] ?? 2);
      })
      .slice(0, 12);

    const matchedNodeIds = matchedNodes.map((n) => n.id);

    const matchedTheaters = [];
    const seenTheater = new Set();
    for (const tid of theaters || []) {
      const t = THEATER_BY_ID.get(tid);
      if (t && !seenTheater.has(t.id)) {
        seenTheater.add(t.id);
        matchedTheaters.push(t);
      }
    }
    for (const t of CONFLICT_THEATERS) {
      if (seenTheater.has(t.id)) continue;
      const tRegion = String(t.region || "").toLowerCase();
      const regionHit = [...regionTokens].some((tok) => tok === "global" || tRegion.includes(tok));
      const nationHit = (t.involvedNations || []).some((n) => countryCodes.has(String(n.iso2 || "").toUpperCase()));
      const nodeHit = (t.chokepointIds || []).some((id) => matchedNodeMap.has(id));
      if (regionHit || nationHit || nodeHit) {
        seenTheater.add(t.id);
        matchedTheaters.push(t);
      }
    }

    const safeDays = Math.min(90, Math.max(1, Number(days) || 30));
    const eventsResult = eventStore
      ? eventStore.queryFiltered({
          sinceMs: Date.now() - safeDays * 86_400_000,
          nodeIds: matchedNodeIds.length ? matchedNodeIds : [],
          limit: 30,
        })
      : { events: [] };

    const physical = getPhysicalMacro();
    const relevantChokepoints = physical.chokepoints
      .filter((c) => !matchedNodeIds.length || matchedNodeMap.has(c.nodeId) || matchedNodeMap.has(c.id))
      .slice(0, 6);

    const analytics = macroAnalyticsWarm();
    const relevantCentralBanks = (analytics?.centralBankMatrix || [])
      .filter((cb) => !matchedNodeIds.length || matchedNodeMap.has(cb.nodeId) || regionTokens.has("global"))
      .slice(0, 6)
      .map((cb) => ({
        bank: cb.bank || cb.name,
        nodeId: cb.nodeId,
        policyRate: cb.policyRate,
        inflation: cb.inflation,
        realRate: cb.realRate,
        stance: cb.stance,
        cycle: cb.cycle,
        url: cb.bank === "ECB" ? PRIMARY_URLS.ecb : PRIMARY_URLS.bis,
      }));

    const catalysts = getMacroCatalysts({ daysAhead: 30 }).slice(0, 6);

    const packet = {
      epistemic:
        "Live and 90-day archived multi-INT telemetry from Reentry Globe. Structural catalog entries describe persistent geography; live readings and events carry timestamps and primary HTTPS source URLs. Cite only supplied URLs and never invent unprovided figures.",
      asOf: isoDate(),
      scope: {
        regions: [...(regions || [])],
        countries: [...countryCodes],
        nodes: matchedNodes.map((n) => n.id),
        theaters: matchedTheaters.slice(0, 6).map((t) => t.id),
      },
      nodes: matchedNodes.map((n) => ({
        id: n.id,
        name: n.name,
        region: n.region,
        kind: n.kind,
        status: n.status || "open",
        reasons: (n.statusReasons || []).slice(0, 3),
        sectors: (n.sectors || []).slice(0, 4),
      })),
      conflicts: matchedTheaters.slice(0, 6).map((t) => {
        const live = (intel.conflictTheaters || []).find((x) => x.id === t.id);
        return {
          id: t.id,
          name: t.name,
          region: t.region,
          status: live?.status || t.baseStatus,
          intensity: live?.intensity ?? null,
          commodities: (t.commodities || []).slice(0, 5),
          marketProxies: (t.marketProxies || []).slice(0, 5),
        };
      }),
      chokepoints: relevantChokepoints,
      euGas: physical.euGas,
      weatherIndices: physical.weatherIndices.slice(0, 6),
      centralBanks: relevantCentralBanks,
      upcomingCatalysts: catalysts,
      events: eventsResult.events.slice(0, 20).map((ev) => ({
        title: String(ev.name || ev.headline || "Signal").slice(0, 180),
        intType: ev.intType || "OSINT",
        severity: ev.severity || "normal",
        nodeId: ev.nodeId || null,
        date: ev.publishedAt ? isoDate(ev.publishedAt) : null,
        url: safeHttpsUrl(ev.url),
      })),
    };

    // Enforce strict character budget while preserving recent events as highest priority.
    let serialized = JSON.stringify(packet);
    while (serialized.length > safeMax && packet.nodes.length > 4) {
      packet.nodes.pop();
      serialized = JSON.stringify(packet);
    }
    while (serialized.length > safeMax && packet.conflicts.length > 3) {
      packet.conflicts.pop();
      serialized = JSON.stringify(packet);
    }
    if (serialized.length > safeMax) {
      packet.weatherIndices = packet.weatherIndices.slice(0, 2);
      packet.chokepoints = packet.chokepoints.slice(0, 3);
      packet.centralBanks = packet.centralBanks.slice(0, 3);
      packet.upcomingCatalysts = packet.upcomingCatalysts.slice(0, 3);
      serialized = JSON.stringify(packet);
    }
    while (serialized.length > safeMax && packet.events.length > 0) {
      packet.events.pop();
      serialized = JSON.stringify(packet);
    }

    return packet;
  }

  function getPortfolioConstellation(userId, { symbols = null, watchlistId = null } = {}) {
    const intel = peekIntel?.() || {};
    let holdings = [];
    let scope = "portfolio";

    if (watchlistId && userId) {
      scope = `watchlist:${watchlistId}`;
      const listSyms = readWatchlistSymbols(userId, watchlistId);
      holdings = listSyms.map((s) => ({
        symbol: s,
        name: s,
        qty: 1,
        basisEur: 100,
        valueEur: 100,
      }));
    } else if (Array.isArray(symbols) && symbols.length) {
      scope = "symbols";
      holdings = symbols
        .map((s) => normalizeSymbol(s))
        .filter(Boolean)
        .slice(0, 40)
        .map((s) => ({ symbol: s, name: s, qty: 1, basisEur: 100, valueEur: 100 }));
    } else if (userId && readUserAssets) {
      const assets = readUserAssets(userId);
      holdings = (assets.holdings || []).map((h) => ({
        ...h,
        valueEur: Number.isFinite(h.basisEur) && h.basisEur > 0 ? h.basisEur : 100,
      }));
    }

    const constellation = buildPortfolioGlobalConstellation({
      holdings,
      liveNodesById: liveNodeMap(),
      cyberAlerts: intel.cyberEvents || [],
      geointAlerts: [...(intel.seismicEvents || []), ...(intel.earthEvents || [])],
      osintByNode: intel.headlinesByNode || {},
    });

    // Detect natural geopolitical hedges across top holdings (up to 3 pairs)
    const hedges = [];
    if (holdings.length >= 2) {
      const topProfiles = holdings.slice(0, 6).map((h) =>
        buildStockGlobalProfile({
          symbol: h.symbol,
          name: h.name || h.symbol,
          exchange: h.exchange || "",
          liveNodesById: liveNodeMap(),
        }),
      );
      if (topProfiles.length >= 2) {
        const cmp = buildMultiAssetComparison(topProfiles.slice(0, 3));
        for (const node of cmp?.sharedNodes || []) {
          if (node.isHedge) {
            hedges.push({
              nodeId: node.nodeId || node.id,
              name: node.name,
              symbols: node.symbols || [],
              summary: node.summary || "Offsetting headwind/tailwind exposure",
            });
          }
        }
      }
    }

    const lastVisitAt = userId && eventStore?.peekUserVisit ? eventStore.peekUserVisit(userId) : 0;
    const exposedNodeIds = (constellation?.sharedExposures || [])
      .map((e) => e.nodeId || e.id)
      .filter(Boolean);
    const newSignals =
      lastVisitAt > 0 && eventStore && exposedNodeIds.length
        ? eventStore.queryFiltered({
            sinceMs: lastVisitAt,
            nodeIds: exposedNodeIds,
            limit: 20,
          }).events
        : [];

    return {
      scope,
      holdingCount: holdings.length,
      regionalWeights: constellation?.regionalWeights || [],
      sharedExposures: (constellation?.sharedExposures || []).slice(0, 10),
      hedges: hedges.slice(0, 5),
      lastVisitAt,
      newSignalsSinceLastVisit: newSignals.length,
      recentNewSignals: newSignals.slice(0, 5).map((ev) => ({
        id: ev.id,
        title: ev.name || ev.headline || "Signal",
        intType: ev.intType || "OSINT",
        nodeId: ev.nodeId || null,
        publishedAt: ev.publishedAt || null,
      })),
      upcomingCatalysts: getMacroCatalysts({ daysAhead: 14 }).slice(0, 5),
    };
  }

  function getTelemetryMetric(spec) {
    if (!spec || typeof spec !== "object") return null;
    const metric = String(spec.metric || "").trim();
    const targetId = String(spec.targetId || "").trim().toLowerCase();
    const intel = peekIntel?.() || {};
    const wx = peekWeather?.() || {};

    if (metric === "chokepoint_delta") {
      const list = Array.isArray(intel.chokepoints?.items)
        ? intel.chokepoints.items
        : Array.isArray(intel.chokepoints)
          ? intel.chokepoints
          : [];
      const row = list.find(
        (c) =>
          String(c.id || "").toLowerCase() === targetId ||
          String(c.canonicalNodeId || "").toLowerCase() === targetId ||
          String(c.portid || "").toLowerCase() === targetId,
      );
      if (!row || !Number.isFinite(row.deltaVsBaselinePct)) return null;
      return {
        metric,
        targetId,
        label: row.name || targetId,
        value: row.deltaVsBaselinePct,
        unit: "%",
        asOf: Date.now(),
        sourceTitle: `IMF PortWatch 7d transit delta (${row.name || targetId})`,
        sourceUrl: PRIMARY_URLS.portwatch,
        verified: true,
      };
    }

    if (metric === "eu_gas_fill") {
      const euGas = intel.euGas?.euStorage || intel.euGas;
      const val = Number.isFinite(euGas?.fillPct)
        ? euGas.fillPct
        : Number.isFinite(euGas?.full)
          ? euGas.full
          : null;
      if (val === null) return null;
      return {
        metric,
        targetId: targetId || "eu-gas",
        label: "EU Gas Storage Fill",
        value: val,
        unit: "%",
        asOf: Date.now(),
        sourceTitle: "GIE AGSI+ EU Gas Storage Fill",
        sourceUrl: PRIMARY_URLS.gieGas,
        verified: true,
      };
    }

    if (metric === "weather_hub_risk") {
      const hit =
        (wx.assetImpacts || []).find((a) => String(a.id || "").toLowerCase() === targetId) ||
        (wx.regionalIndices || []).find((r) => String(r.id || "").toLowerCase() === targetId);
      const val = Number.isFinite(hit?.riskScore)
        ? hit.riskScore
        : Number.isFinite(hit?.score)
          ? hit.score
          : null;
      if (val === null) return null;
      return {
        metric,
        targetId,
        label: hit.name || hit.title || targetId,
        value: val,
        unit: "score",
        asOf: Date.now(),
        sourceTitle: `NOAA GFS / ECMWF Supply-Chain Weather Risk (${hit.name || targetId})`,
        sourceUrl: PRIMARY_URLS.noaaGfs,
        verified: true,
      };
    }

    if (metric === "conflict_intensity") {
      const live = (intel.conflictTheaters || []).find(
        (t) => String(t.id || "").toLowerCase() === targetId,
      );
      const cat = THEATER_BY_ID.get(targetId);
      const val = Number.isFinite(live?.intensity) ? live.intensity : null;
      if (val === null) return null;
      return {
        metric,
        targetId,
        label: live?.name || cat?.name || targetId,
        value: val,
        unit: "index",
        asOf: Date.now(),
        sourceTitle: `Reentry Globe Conflict Velocity (${live?.name || cat?.name || targetId})`,
        sourceUrl: "https://www.gdeltproject.org/",
        verified: true,
      };
    }

    if (metric === "cb_policy_rate") {
      const analytics = macroAnalyticsWarm();
      const cb = (analytics?.centralBankMatrix || []).find(
        (c) =>
          String(c.id || c.bank || "").toLowerCase() === targetId ||
          String(c.nodeId || "").toLowerCase() === targetId,
      );
      if (!cb || !Number.isFinite(cb.policyRate)) return null;
      return {
        metric,
        targetId,
        label: cb.bank || cb.name || targetId,
        value: cb.policyRate,
        unit: "%",
        asOf: Date.now(),
        sourceTitle: `${cb.bank || "Central Bank"} Official Policy Rate`,
        sourceUrl: String(cb.bank || "").toUpperCase() === "ECB" ? PRIMARY_URLS.ecb : PRIMARY_URLS.bis,
        verified: true,
      };
    }

    return null;
  }

  function getDataset(rawKind, params = {}) {
    const kind = String(rawKind || "").trim().toLowerCase();
    const physical = getPhysicalMacro();
    const asOf = isoDate();

    if (kind === "chokepoints") {
      const rows = (physical.chokepoints.length
        ? physical.chokepoints
        : MARITIME_CHOKEPOINT_PROFILES.slice(0, 10).map((cp) => ({
            name: cp.shortName || cp.name,
            avg7dTotal: null,
            deltaVsBaselinePct: 0,
          }))
      )
        .slice(0, 16)
        .map((c) => [c.name, c.deltaVsBaselinePct ?? 0, c.avg7dTotal ?? null]);
      return {
        kind,
        recommendedType: "chart",
        chart: "bar",
        title: "Maritime Chokepoint 7d Transit Delta vs Baseline",
        unit: "%",
        asOf,
        columns: ["Chokepoint", "7d Delta (%)", "Avg Daily Transits"],
        rows,
        sources: [{ title: "IMF PortWatch Maritime Chokepoints", url: PRIMARY_URLS.portwatch }],
      };
    }

    if (kind === "eu-gas") {
      const fill = physical.euGas?.fillPct ?? null;
      const rows = fill !== null ? [["EU Aggregate Storage", fill]] : [];
      return {
        kind,
        recommendedType: "statistics",
        title: "European Union Gas Storage Fill",
        unit: "%",
        asOf: physical.euGas?.gasDay || asOf,
        columns: ["Metric", "Fill (%)"],
        rows,
        sources: [{ title: "GIE AGSI+ Gas Storage Transparency", url: PRIMARY_URLS.gieGas }],
      };
    }

    if (kind === "power-grids") {
      const rows = physical.powerGrids
        .slice(0, 12)
        .map((g) => [g.name, g.spotEurMwh, g.cleanPct]);
      return {
        kind,
        recommendedType: "table",
        title: "European Power Grid Spot Prices & Clean Generation Share",
        unit: "EUR/MWh",
        asOf,
        columns: ["Grid", "Spot (EUR/MWh)", "Clean Share (%)"],
        rows,
        sources: [{ title: "Fraunhofer Energy-Charts", url: PRIMARY_URLS.energyCharts }],
      };
    }

    if (kind === "conflict-activity") {
      const intel = peekIntel?.() || {};
      const rows = CONFLICT_THEATERS.slice(0, 12).map((t) => {
        const live = (intel.conflictTheaters || []).find((x) => x.id === t.id);
        return [
          t.shortName || t.name,
          live?.intensity ?? (t.baseStatus === "war" ? 80 : t.baseStatus === "active" ? 55 : 30),
        ];
      });
      return {
        kind,
        recommendedType: "chart",
        chart: "bar",
        title: "Global Conflict Theater Intensity Index",
        unit: "index",
        asOf,
        columns: ["Theater", "Intensity (0-99)"],
        rows,
        sources: [{ title: "GDELT 2.0 & Multi-Wire Conflict Feed", url: "https://www.gdeltproject.org/" }],
      };
    }

    if (kind === "weather-indices") {
      const rows = physical.weatherIndices.map((w) => [w.name, w.score ?? 0]);
      return {
        kind,
        recommendedType: "chart",
        chart: "bar",
        title: "Regional Macro-Weather Supply-Chain Risk Indices",
        unit: "score",
        asOf,
        columns: ["Region", "Risk Score (0-100)"],
        rows,
        sources: [{ title: "NOAA GFS / ECMWF Global Weather Model", url: PRIMARY_URLS.noaaGfs }],
      };
    }

    if (kind === "central-banks") {
      const analytics = macroAnalyticsWarm();
      const rows = (analytics?.centralBankMatrix || []).map((cb) => [
        cb.bank || cb.name,
        cb.policyRate ?? null,
        cb.inflation ?? null,
        cb.realRate ?? null,
      ]);
      return {
        kind,
        recommendedType: "table",
        title: "Global Central Bank Policy & Real Rate Matrix",
        unit: "%",
        asOf,
        columns: ["Central Bank", "Policy Rate (%)", "Inflation (%)", "Real Rate (%)"],
        rows,
        sources: [
          { title: "ECB Data Portal", url: PRIMARY_URLS.ecb },
          { title: "BIS Central Bank Policy Rates", url: PRIMARY_URLS.bis },
        ],
      };
    }

    if (kind === "events-timeline") {
      const days = Math.min(90, Math.max(1, Number(params.days) || 30));
      const nodeIds = Array.isArray(params.nodes) ? params.nodes : [];
      const symbol = normalizeSymbol(params.symbol);
      const { events } = eventStore
        ? eventStore.queryFiltered({
            sinceMs: Date.now() - days * 86_400_000,
            nodeIds,
            symbol,
            limit: 12,
          })
        : { events: [] };
      const nodesList = events.map((ev) => ({
        label: String(ev.name || ev.headline || "Event").slice(0, 100),
        detail: `${ev.intType || "OSINT"} · ${ev.severity || "normal"}${ev.nodeId ? ` · ${ev.nodeId}` : ""}`.slice(0, 200),
        tag: ev.publishedAt ? isoDate(ev.publishedAt) : asOf,
      }));
      const sources = [
        ...new Map(
          events
            .map((ev) => ({
              title: String(ev.name || ev.source || "Primary dispatch").slice(0, 120),
              url: safeHttpsUrl(ev.url),
            }))
            .filter((s) => s.url)
            .map((s) => [s.url, s]),
        ).values(),
      ].slice(0, 8);
      return {
        kind,
        recommendedType: "timeline",
        title: symbol
          ? `${symbol} Multi-INT Event Timeline (${days}d)`
          : `Geopolitical & Infrastructure Timeline (${days}d)`,
        asOf,
        nodes: nodesList,
        sources: sources.length
          ? sources
          : [{ title: "Reentry Globe Multi-INT Archive", url: PRIMARY_URLS.portwatch }],
      };
    }

    return null;
  }

  function getPolicyAndConflictCrossRefs({ ticker = "", days = 90, limit = 8 } = {}) {
    const intel = peekIntel?.() || {};
    const sym = normalizeSymbol(ticker);
    const maxItems = Math.min(20, Math.max(1, Number(limit) || 8));
    const cutoff = Date.now() - Math.min(365, Math.max(1, Number(days) || 90)) * 86_400_000;

    const rawPolicy = Array.isArray(intel.policyEvents) ? intel.policyEvents : [];
    const policyEvents = rawPolicy
      .filter((p) => !p.publishedAt || p.publishedAt >= cutoff)
      .filter((p) => {
        if (!sym) return true;
        const hay = `${p.name || ""} ${p.headline || ""} ${p.summary || ""} ${(p.symbols || []).join(" ")}`.toUpperCase();
        if (hay.includes(sym)) return true;
        const exp = getStockExposure(sym);
        if (!exp) return false;
        const sector = String(exp.sector || "").toLowerCase();
        return (
          (sector.includes("semi") && /SEMICONDUCTOR|CHIP|EXPORT|TARIFF|CHINA|TAIWAN/.test(hay)) ||
          (sector.includes("energy") && /OIL|GAS|LNG|SANCTION|ENERGY|PIPELINE/.test(hay)) ||
          (sector.includes("defense") && /DEFENSE|ARMS|MILITARY|SANCTION|EXPORT/.test(hay)) ||
          (sector.includes("tech") && /AI|CLOUD|ANTITRUST|EXPORT|TARIFF|DATA/.test(hay))
        );
      })
      .slice(0, maxItems)
      .map((p) => ({
        id: p.id || p.title || p.name,
        title: p.name || p.headline || p.title || "Policy dispatch",
        source: p.source || "Federal Register / EC",
        publishedAt: p.publishedAt || null,
        url: safeHttpsUrl(p.url, PRIMARY_URLS.fedReg),
        symbols: p.symbols || [],
      }));

    const exposedTheaters = sym
      ? CONFLICT_THEATERS.filter((t) => {
          if ((t.marketProxies || []).includes(sym)) return true;
          const exp = getStockExposure(sym);
          if (!exp) return false;
          return (t.chokepointIds || []).some((id) => (exp.exposedNodeIds || []).includes(id));
        })
          .slice(0, 5)
          .map((t) => {
            const live = (intel.conflictTheaters || []).find((x) => x.id === t.id);
            return {
              id: t.id,
              name: t.name,
              region: t.region,
              status: live?.status || t.baseStatus,
              intensity: live?.intensity ?? null,
              commodities: t.commodities || [],
            };
          })
      : [];

    const upcomingCatalysts = getMacroCatalysts({ daysAhead: 21 }).slice(0, 5);

    return {
      ticker: sym || null,
      policyEvents,
      exposedTheaters,
      upcomingCatalysts,
    };
  }

  return {
    getBrief,
    getStockExposure,
    getGeographyPacket,
    getPortfolioConstellation,
    getEventsForAsset,
    getMacroCatalysts,
    getPhysicalMacro,
    getTelemetryMetric,
    getDataset,
    getPolicyAndConflictCrossRefs,
    CHOKEPOINT_BY_ID,
  };
}
