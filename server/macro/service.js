import { observationEnd } from "../../src/domain/macro-period.js";
import {
  fetchFredEdgeSeries,
  loadBisBatch,
  loadEcbBatch,
  loadEurostatBatch,
  loadJapanOfficialBatch,
  loadUkOfficialBatch,
  loadUsOfficialBatch,
} from "./providers.js";
import { buildMacroAnalytics } from "./analytics.js";

// Each entry:
// [id, label, group, region, unit, transform, maxAgeDays, fredId, defaultProvider, defaultSource]
const INDICATOR_SPECS = [
  // ── Prices / Inflation ───────────────────────────────────────────────────
  ["CPIAUCSL", "US inflation", "Prices", "US", "% YoY", "yoy", 60, "CPIAUCSL", "US BLS", "https://data.bls.gov/timeseries/CUSR0000SA0"],
  ["PCEPILFE", "Core PCE", "Prices", "US", "% YoY", "yoy", 85, "PCEPILFE", "US BEA", "https://apps.bea.gov/iTable/?reqid=19&step=2&isuri=1&categories=survey"],
  ["CP0000EZ19M086NEST", "Euro HICP inflation", "Prices", "Euro area", "% YoY", "yoy", 65, "CP0000EZ19M086NEST", "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/HICP/HICP.M.U2.N.000000.4D0.ANR"],
  ["EUHICPCORE", "Euro core HICP", "Prices", "Euro area", "% YoY", "level", 65, null, "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/HICP/HICP.M.U2.N.XEF000.4D0.ANR"],
  ["FPCPITOTLZGGBR", "UK CPI inflation", "Prices", "UK", "% YoY", "level", 85, "FPCPITOTLZGGBR", "UK ONS", "https://www.ons.gov.uk/economy/inflationandpriceindices/timeseries/d7g7/mm23"],
  ["FPCPITOTLZGJPN", "Japan CPI inflation", "Prices", "Japan", "% YoY", "level", 115, "FPCPITOTLZGJPN", "BIS", "https://data.bis.org/topics/CPI/data?filter=REF_AREA%3DJP"],
  ["CNCPI", "China CPI inflation", "Prices", "China", "% YoY", "level", 85, null, "BIS", "https://data.bis.org/topics/CPI/data?filter=REF_AREA%3DCN"],
  ["KRCPI", "South Korea CPI", "Prices", "South Korea", "% YoY", "level", 85, null, "BIS", "https://data.bis.org/topics/CPI/data?filter=REF_AREA%3DKR"],
  ["INCPI", "India CPI inflation", "Prices", "India", "% YoY", "level", 115, null, "BIS", "https://data.bis.org/topics/CPI/data?filter=REF_AREA%3DIN"],
  ["BRCPI", "Brazil IPCA CPI", "Prices", "Brazil", "% YoY", "level", 85, null, "BIS", "https://data.bis.org/topics/CPI/data?filter=REF_AREA%3DBR"],
  ["AUCPI", "Australia CPI", "Prices", "Australia", "% YoY", "level", 120, null, "BIS", "https://data.bis.org/topics/CPI/data?filter=REF_AREA%3DAU"],
  ["CHCPI", "Switzerland CPI", "Prices", "Switzerland", "% YoY", "level", 85, null, "BIS", "https://data.bis.org/topics/CPI/data?filter=REF_AREA%3DCH"],
  ["CACPI", "Canada CPI inflation", "Prices", "Canada", "% YoY", "level", 85, null, "BIS", "https://data.bis.org/topics/CPI/data?filter=REF_AREA%3DCA"],

  // ── Risk & Credit ────────────────────────────────────────────────────────
  ["VIXCLS", "VIX", "Risk", "US", "index", "level", 10, "VIXCLS", "CBOE", "https://www.cboe.com/tradable_products/vix/vix_historical_data/"],
  ["OFRFSI", "OFR financial stress", "Risk", "Global", "index", "level", 10, null, "US Treasury OFR", "https://www.financialresearch.gov/financial-stress-index/"],
  ["BAMLH0A0HYM2", "High-yield spread", "Credit", "US", "%", "level", 10, "BAMLH0A0HYM2", "FRED", "https://fred.stlouisfed.org/series/BAMLH0A0HYM2"],
  ["NFCI", "Financial conditions", "Credit", "US", "index", "level", 15, "NFCI", "FRED", "https://fred.stlouisfed.org/series/NFCI"],
  ["DRTSCILM", "Bank lending tightening", "Credit", "US", "net %", "level", 150, "DRTSCILM", "Federal Reserve SLOOS", "https://www.federalreserve.gov/data/sloos.htm"],

  // ── Central Bank Policy Rates & Sovereign Curves ─────────────────────────
  ["FEDFUNDS", "Fed funds (EFFR)", "Rates", "US", "%", "level", 15, "FEDFUNDS", "NY Fed", "https://www.newyorkfed.org/markets/reference-rates/effr"],
  ["USSOFR", "US SOFR overnight", "Rates", "US", "%", "level", 10, "SOFR", "NY Fed", "https://www.newyorkfed.org/markets/reference-rates/sofr"],
  ["ECBDFR", "ECB deposit rate", "Rates", "Euro area", "%", "level", 180, "ECBDFR", "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/FM/FM.B.U2.EUR.4F.KR.DFR.LEV"],
  ["ECBMRR", "ECB refinancing rate", "Rates", "Euro area", "%", "level", 180, null, "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/FM/FM.B.U2.EUR.4F.KR.MRR_FR.LEV"],
  ["ECBMLFR", "ECB marginal lending", "Rates", "Euro area", "%", "level", 180, null, "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/FM/FM.B.U2.EUR.4F.KR.MLFR.LEV"],
  ["ECBESTR", "ECB €STR overnight", "Rates", "Euro area", "%", "level", 10, null, "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/EST/EST.B.EU000A2X2A25.WT"],
  // Allow the following month and a few days for its replacement release.
  ["EURIBOR3M", "Euribor · 3M", "Rates", "Euro area", "%", "level", 35, null, "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/FM/FM.M.U2.EUR.RT.MM.EURIBOR3MD_.HSTA"],
  ["BOERATE", "BoE bank rate", "Rates", "UK", "%", "level", 15, null, "Bank of England", "https://www.bankofengland.co.uk/boeapps/database/Bank-Rate.asp"],
  ["BOJRATE", "BoJ policy rate", "Rates", "Japan", "%", "level", 35, null, "BIS", "https://data.bis.org/topics/CBPOL/data?filter=REF_AREA%3DJP"],
  ["PBOCRATE", "PBoC policy rate", "Rates", "China", "%", "level", 35, null, "BIS", "https://data.bis.org/topics/CBPOL/data?filter=REF_AREA%3DCN"],
  ["SNBRATE", "SNB policy rate", "Rates", "Switzerland", "%", "level", 35, null, "BIS", "https://data.bis.org/topics/CBPOL/data?filter=REF_AREA%3DCH"],
  ["RBARATE", "RBA cash rate", "Rates", "Australia", "%", "level", 35, null, "BIS", "https://data.bis.org/topics/CBPOL/data?filter=REF_AREA%3DAU"],
  ["BOCRATE", "BoC policy rate", "Rates", "Canada", "%", "level", 35, null, "BIS", "https://data.bis.org/topics/CBPOL/data?filter=REF_AREA%3DCA"],
  ["BOKRATE", "BoK base rate", "Rates", "South Korea", "%", "level", 55, null, "BIS", "https://data.bis.org/topics/CBPOL/data?filter=REF_AREA%3DKR"],
  ["RBIRATE", "RBI repo rate", "Rates", "India", "%", "level", 75, null, "BIS", "https://data.bis.org/topics/CBPOL/data?filter=REF_AREA%3DIN"],
  ["BCBRATE", "BCB Selic rate", "Rates", "Brazil", "%", "level", 35, null, "BIS", "https://data.bis.org/topics/CBPOL/data?filter=REF_AREA%3DBR"],
  ["DGS2", "US Treasury · 2Y", "Rates", "US", "%", "level", 10, "DGS2", "US Treasury", "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve"],
  ["DGS10", "US Treasury · 10Y", "Rates", "US", "%", "level", 10, "DGS10", "US Treasury", "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve"],
  ["T10Y2Y", "US yield curve · 10Y–2Y", "Rates", "US", "pp", "level", 10, "T10Y2Y", "US Treasury", "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve"],
  ["EU10Y", "Euro AAA yield · 10Y", "Rates", "Euro area", "%", "level", 10, null, "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/YC/YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y"],
  ["EU2Y", "Euro AAA yield · 2Y", "Rates", "Euro area", "%", "level", 10, null, "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/YC/YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_2Y"],
  ["EU10Y2Y", "Euro curve · 10Y–2Y", "Rates", "Euro area", "pp", "level", 10, null, "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/YC/YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y"],
  ["UK10Y", "UK Gilt · 10Y", "Rates", "UK", "%", "level", 15, null, "Bank of England", "https://www.bankofengland.co.uk/statistics/yield-curves"],
  ["JP10Y", "Japan JGB · 10Y", "Rates", "Japan", "%", "level", 15, null, "Japan MOF", "https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/"],

  // ── Growth & Labor ───────────────────────────────────────────────────────
  ["UNRATE", "US unemployment", "Growth", "US", "%", "level", 60, "UNRATE", "US BLS", "https://data.bls.gov/timeseries/LNS14000000"],
  ["GDPC1", "US real GDP", "Growth", "US", "% YoY", "yoy", 215, "GDPC1", "US BEA", "https://apps.bea.gov/iTable/?reqid=19&step=2&isuri=1&categories=survey"],
  ["EUUNRATE", "Euro unemployment", "Growth", "Euro area", "%", "level", 85, null, "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/LFSI/LFSI.M.U2.S.UNEHRT.TOTAL0.15_74.T"],
  ["EUGDP", "Euro real GDP", "Growth", "Euro area", "% YoY", "level", 215, null, "Eurostat", "https://ec.europa.eu/eurostat/databrowser/view/namq_10_gdp/default/table"],

  // ── Liquidity & Global ───────────────────────────────────────────────────
  ["M2SL", "US money supply · M2", "Liquidity", "US", "% YoY", "yoy", 85, "M2SL", "Federal Reserve H.6", "https://www.federalreserve.gov/releases/h6/current/"],
  ["WALCL", "Fed balance sheet", "Liquidity", "US", "USD tn", "trillion", 15, "WALCL", "Federal Reserve H.4.1", "https://www.federalreserve.gov/releases/h41/"],
  ["EUM3", "Euro M3 supply", "Liquidity", "Euro area", "% YoY", "level", 85, null, "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/BSI/BSI.M.U2.Y.V.M30.X.I.U2.2300.Z01.A"],
  ["ECBBS", "Eurosystem balance sheet", "Liquidity", "Euro area", "EUR tn", "trillion", 25, null, "ECB Data Portal", "https://data.ecb.europa.eu/data/datasets/ILM/ILM.W.U2.C.T000000.Z5.Z01"],
  ["DCOILBRENTEU", "Brent crude", "Global", "Global", "USD / barrel", "level", 15, "DCOILBRENTEU", "FRED", "https://fred.stlouisfed.org/series/DCOILBRENTEU"],
  ["DTWEXBGS", "Broad dollar", "Global", "Global", "index", "level", 15, "DTWEXBGS", "Federal Reserve H.10", "https://www.federalreserve.gov/releases/h10/summary/"],
];

export const indicators = INDICATOR_SPECS.map(
  ([
    id,
    label,
    group,
    region,
    unit,
    transform,
    maxAgeDays,
    fredId,
    provider,
    source,
  ]) => ({
    id,
    label,
    group,
    region,
    unit,
    transform,
    maxAgeDays,
    fredId,
    provider,
    source,
  }),
);

// FRED-exclusive indicators (fetched directly from FRED Akamai edge cache)
const FRED_PRIMARY_IDS = new Set(["BAMLH0A0HYM2", "NFCI", "DCOILBRENTEU"]);

export function parseObservations(csv, id) {
  const lines = csv.trim().split(/\r?\n/),
    header = lines
      .shift()
      ?.replace(/^\uFEFF/, "")
      .split(",");
  if (
    !header ||
    !["DATE", "observation_date"].includes(header[0]) ||
    header[1] !== id
  )
    throw Error("Unexpected FRED format");
  const points = new Map();
  for (const line of lines) {
    const [date, raw] = line.split(",");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const value = raw?.trim();
    if (!value || value === ".") continue;
    const n = Number(value);
    if (
      Number.isFinite(n) &&
      Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().slice(0, 10) === date
    )
      points.set(date, { date, value: n });
  }
  return [...points.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function transformObservations(points, kind) {
  const byMonth = new Map(points.map((p) => [p.date.slice(0, 7), p]));
  return points.flatMap((p) => {
    if (kind === "yoy") {
      const previous = byMonth.get(
        `${Number(p.date.slice(0, 4)) - 1}${p.date.slice(4, 7)}`,
      );
      return previous?.value > 0
        ? [{ date: p.date, value: (p.value / previous.value - 1) * 100 }]
        : [];
    }
    return [
      {
        date: p.date,
        value: kind === "trillion" ? p.value / 1000000 : p.value,
      },
    ];
  });
}

function finalizeIndicator(definition, rawEntry, fetchedAt) {
  const transformKind =
    rawEntry.alreadyYoy && definition.transform === "yoy"
      ? "level"
      : definition.transform;
  const transformed = transformObservations(rawEntry.points || [], transformKind)
    .filter((p) => Date.parse(p.date) <= fetchedAt + 86_400_000);
  // Trim final display history to 6 years
  const sixYearsAgo = new Date(fetchedAt);
  sixYearsAgo.setUTCFullYear(sixYearsAgo.getUTCFullYear() - 6);
  const cutoff = sixYearsAgo.toISOString().slice(0, 10);
  const points = transformed.filter((p) => p.date >= cutoff);
  if (!points.length) return null;

  const latest = points.at(-1);
  const previous = points.at(-2);
  const ageDays = Math.max(
    0,
    Math.floor((fetchedAt - observationEnd(definition.id, latest.date)) / 86_400_000),
  );
  return {
    ...definition,
    provider: rawEntry.provider || definition.provider,
    providerKey: rawEntry.providerKey || "fred",
    source: rawEntry.source || definition.source,
    points,
    latest,
    change: previous ? latest.value - previous.value : null,
    fetchedAt,
    ageDays,
    status: ageDays > definition.maxAgeDays ? "stale" : "available",
  };
}

export function createMacroService({
  db = null,
  fetcher = fetch,
  now = Date.now,
  ttl = 300000,
  mode = "multi",
} = {}) {
  const lastGood = new Map();
  let lastSnapshot = null;
  let inFlight = null;
  let cachedAt = 0;

  if (db) {
    try {
      db.exec(`CREATE TABLE IF NOT EXISTS macro_series_cache(
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        fetched_at INTEGER NOT NULL
      );`);
      const rows = db
        .prepare("SELECT id, payload FROM macro_series_cache")
        .all();
      for (const r of rows) {
        try {
          const parsed = JSON.parse(r.payload);
          if (parsed?.id && parsed?.latest) lastGood.set(r.id, parsed);
        } catch {
          // Ignore corrupted cache entry
        }
      }
    } catch {
      // Non-fatal cache init miss (e.g., read-only test DB)
    }
  }

  function persistSeries(rows, fetchedAt) {
    if (!db || !rows?.length) return;
    let inTx = false;
    try {
      const stmt = db.prepare(
        `INSERT INTO macro_series_cache(id, payload, fetched_at)
         VALUES(?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, fetched_at=excluded.fetched_at`,
      );
      db.exec("BEGIN IMMEDIATE");
      inTx = true;
      for (const r of rows) {
        if (r?.id && r?.latest) {
          stmt.run(r.id, JSON.stringify(r), r.fetchedAt || fetchedAt);
        }
      }
      db.exec("COMMIT");
      inTx = false;
    } catch {
      if (inTx) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // Ignore rollback failure
        }
      }
    }
  }

  async function collectFredOnly() {
    const fetchedAt = now();
    const deadline = performance.now() + 18000;
    const fredDefs = indicators.filter((d) => d.fredId);
    const rows = new Array(fredDefs.length);
    let cursor = 0;

    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (cursor < fredDefs.length) {
          const idx = cursor++;
          const def = fredDefs[idx];
          try {
            const remaining = deadline - performance.now();
            if (remaining <= 0) throw Error("Snapshot deadline");
            const entry = await fetchFredEdgeSeries(fetcher, def.fredId, {
              parseObservations,
              timeoutMs: Math.min(10000, remaining),
              nowMs: fetchedAt,
            });
            const result = finalizeIndicator(def, entry, fetchedAt);
            if (!result) throw Error("No observations");
            lastGood.set(def.id, result);
            rows[idx] = result;
          } catch {
            rows[idx] = lastGood.has(def.id)
              ? { ...lastGood.get(def.id), status: "stale", checkedAt: fetchedAt }
              : {
                  ...def,
                  provider: "FRED",
                  providerKey: "fred",
                  source: `https://fred.stlouisfed.org/series/${def.fredId}`,
                  status: "unavailable",
                  points: [],
                  latest: null,
                  change: null,
                  fetchedAt,
                };
          }
        }
      }),
    );

    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    const liveCount = rows.filter((r) => r.latest).length;
    return {
      fetchedAt,
      provider: "FRED",
      indicators: rows,
      providerHealth: {
        fred: {
          status: liveCount > 0 ? "live" : "offline",
          available: liveCount,
          total: rows.length,
        },
      },
      analytics: buildMacroAnalytics(byId),
    };
  }

  async function collectMultiSource() {
    const fetchedAt = now();
    const deadline = performance.now() + 19000;

    // 1. Fetch ALL primary official institutional batches in parallel + FRED-primary series
    const [
      ecbRes,
      eurostatRes,
      bisRes,
      ukRes,
      jpRes,
      usRes,
      fredPrimaryRes,
    ] = await Promise.all([
      loadEcbBatch(fetcher, fetchedAt).catch(() => ({})),
      loadEurostatBatch(fetcher, fetchedAt).catch(() => ({})),
      loadBisBatch(fetcher, fetchedAt).catch(() => ({})),
      loadUkOfficialBatch(fetcher, fetchedAt).catch(() => ({})),
      loadJapanOfficialBatch(fetcher, fetchedAt).catch(() => ({})),
      loadUsOfficialBatch(fetcher, fetchedAt).catch(() => ({})),
      (async () => {
        const out = {};
        await Promise.allSettled(
          [...FRED_PRIMARY_IDS].map(async (id) => {
            const entry = await fetchFredEdgeSeries(fetcher, id, {
              parseObservations,
              timeoutMs: 6500,
              nowMs: fetchedAt,
            });
            if (entry?.points?.length) out[id] = entry;
          }),
        );
        return out;
      })(),
    ]);

    // 2. Resolve each indicator strictly in primary -> secondary official priority order
    // Order of precedence:
    //   ECB Data Portal > Eurostat > UK Official (BoE/ONS) > Japan MOF > US Official (NYFed/Treasury/BLS/Fed/BEA/CBOE/OFR) > FRED Primary > BIS Global
    const pickPrimary = (id) => {
      if (id === "CP0000EZ19M086NEST") return ecbRes[id] || bisRes[id] || null;
      if (id === "ECBDFR") return ecbRes[id] || bisRes[id] || null;
      if (id === "BOERATE" || id === "FPCPITOTLZGGBR" || id === "UK10Y") {
        return ukRes[id] || bisRes[id] || null;
      }
      if (id === "JP10Y") return jpRes[id] || null;
      if (id === "EUGDP") return eurostatRes[id] || null;
      if (id === "NFCI") return fredPrimaryRes[id] || null;
      return (
        ecbRes[id] ||
        eurostatRes[id] ||
        ukRes[id] ||
        jpRes[id] ||
        usRes[id] ||
        fredPrimaryRes[id] ||
        bisRes[id] ||
        null
      );
    };

    const rawResolved = new Map();
    const missingFredFallbacks = [];

    for (const def of indicators) {
      const hit = pickPrimary(def.id);
      if (hit?.points?.length) {
        rawResolved.set(def.id, hit);
      } else if (def.fredId && !FRED_PRIMARY_IDS.has(def.id)) {
        missingFredFallbacks.push(def);
      }
    }

    // 3. Automatic FRED edge-cache fallback for any indicator whose primary official API failed
    if (missingFredFallbacks.length > 0 && performance.now() < deadline - 1500) {
      let cursor = 0;
      await Promise.all(
        Array.from({ length: Math.min(3, missingFredFallbacks.length) }, async () => {
          while (cursor < missingFredFallbacks.length) {
            const remaining = deadline - performance.now();
            if (remaining <= 500) break;
            const def = missingFredFallbacks[cursor++];
            try {
              const entry = await fetchFredEdgeSeries(fetcher, def.fredId, {
                parseObservations,
                timeoutMs: Math.min(5500, remaining),
                nowMs: fetchedAt,
              });
              if (entry?.points?.length) rawResolved.set(def.id, entry);
            } catch {
              // Fall through to lastGood / unavailable.
            }
          }
        }),
      );
    }

    // 4. Finalize every indicator with stale-while-revalidate protection
    const rows = indicators.map((def) => {
      const hit = rawResolved.get(def.id);
      if (hit) {
        const finalized = finalizeIndicator(def, hit, fetchedAt);
        if (finalized) {
          lastGood.set(def.id, finalized);
          return finalized;
        }
      }
      if (lastGood.has(def.id)) {
        return { ...lastGood.get(def.id), status: "stale", checkedAt: fetchedAt };
      }
      return {
        ...def,
        providerKey: "offline",
        status: "unavailable",
        points: [],
        latest: null,
        change: null,
        fetchedAt,
      };
    });

    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

    // 5. Honest per-provider health telemetry (never reports "live" when 0 observations arrived!)
    const providerBuckets = {
      ecb: { available: Object.keys(ecbRes).length, total: 13 },
      eurostat: { available: Object.keys(eurostatRes).length, total: 1 },
      bis: { available: Object.keys(bisRes).length, total: 22 },
      usOfficial: {
        available: Object.keys(usRes).filter((k) => k !== "OFRFSI").length,
        total: 14,
      },
      ukOfficial: { available: Object.keys(ukRes).length, total: 3 },
      jpOfficial: { available: Object.keys(jpRes).length, total: 1 },
      ofr: { available: usRes.OFRFSI ? 1 : 0, total: 1 },
      fred: {
        available: Object.keys(fredPrimaryRes).length +
          rows.filter((r) => r.providerKey === "fred" && !FRED_PRIMARY_IDS.has(r.id) && r.latest).length,
        total: Math.max(FRED_PRIMARY_IDS.size, missingFredFallbacks.length + FRED_PRIMARY_IDS.size),
      },
    };

    const providerHealth = {};
    for (const [key, b] of Object.entries(providerBuckets)) {
      providerHealth[key] = {
        status:
          b.available === 0
            ? "offline"
            : b.available < Math.ceil(b.total * 0.5)
              ? "degraded"
              : "live",
        available: b.available,
        total: b.total,
      };
    }

    const totalLive = rows.filter((r) => r.latest).length;
    persistSeries(rows, fetchedAt);
    const result = {
      fetchedAt,
      provider: "ECB · BIS · US Official · FRED",
      availableCount: totalLive,
      totalCount: rows.length,
      indicators: rows,
      providerHealth,
      analytics: buildMacroAnalytics(byId),
    };
    return result;
  }

  // A manual refresh must replace the same snapshot used by subsequent
  // navigation and Globe reads. Share concurrent refreshes across both.
  async function snapshot({ force = false } = {}) {
    if (!force && lastSnapshot && now() - cachedAt < ttl) return lastSnapshot;
    if (!inFlight) {
      inFlight = (mode === "fred" ? collectFredOnly() : collectMultiSource())
        .then((result) => {
          lastSnapshot = result;
          cachedAt = now();
          return result;
        })
        .finally(() => {
          inFlight = null;
        });
    }
    return inFlight;
  }

  return {
    snapshot,
    peek: () => lastSnapshot,
    async getMacroEvidence() {
      const data = await snapshot();
      return data.indicators
        .filter((i) => i.latest)
        .map((i) => ({
          kind: "macro",
          title: `${i.label} · ${i.latest.value.toFixed(2)} ${i.unit}`,
          url: i.source,
          content: JSON.stringify({
            series: i.id,
            region: i.region,
            provider: i.provider || data.provider,
            value: i.latest.value,
            unit: i.unit,
            observationDate: i.latest.date,
            changeFromPrevious: i.change,
            status: i.status,
            fetchedAt: i.fetchedAt,
          }),
          published_at: Date.parse(i.latest.date),
          connector: i.providerKey || "macro",
        }));
    },
  };
}

export const getMacroEvidence = (service) => service.getMacroEvidence();
