// Deterministic Sovereign Macroeconomic & Central Bank Analytical Engine.
// Computes real policy rates, monetary policy regimes, ECB transmission corridor metrics,
// sovereign yield curve regimes, and G4 / transatlantic rate & yield differentials
// strictly from live primary-sourced indicator series (zero synthetic values).

export const CENTRAL_BANK_PROFILES = Object.freeze([
  {
    id: "ecb",
    bank: "European Central Bank",
    shortName: "ECB",
    region: "Euro area",
    currency: "EUR",
    nodeId: "frankfurt-ecb",
    lat: 50.11,
    lon: 8.68,
    policyId: "ECBDFR",
    cpiId: "CP0000EZ19M086NEST",
    coreCpiId: "EUHICPCORE",
    yield10yId: "EU10Y",
    yield2yId: "EU2Y",
    fxSymbol: "EURUSD=X",
    targetPct: 2.0,
  },
  {
    id: "fed",
    bank: "Federal Reserve",
    shortName: "Fed",
    region: "United States",
    currency: "USD",
    nodeId: "us-tariff-corridor",
    lat: 38.9,
    lon: -77.04,
    policyId: "FEDFUNDS",
    cpiId: "CPIAUCSL",
    coreCpiId: "PCEPILFE",
    yield10yId: "DGS10",
    yield2yId: "DGS2",
    fxSymbol: "DX-Y.NYB",
    targetPct: 2.0,
  },
  {
    id: "boe",
    bank: "Bank of England",
    shortName: "BoE",
    region: "United Kingdom",
    currency: "GBP",
    nodeId: "london-city",
    lat: 51.51,
    lon: -0.13,
    policyId: "BOERATE",
    cpiId: "FPCPITOTLZGGBR",
    coreCpiId: null,
    yield10yId: "UK10Y",
    yield2yId: null,
    fxSymbol: "GBPUSD=X",
    targetPct: 2.0,
  },
  {
    id: "boj",
    bank: "Bank of Japan",
    shortName: "BoJ",
    region: "Japan",
    currency: "JPY",
    nodeId: "tokyo-precision",
    lat: 35.68,
    lon: 139.65,
    policyId: "BOJRATE",
    cpiId: "FPCPITOTLZGJPN",
    coreCpiId: null,
    yield10yId: "JP10Y",
    yield2yId: null,
    fxSymbol: "USDJPY=X",
    targetPct: 2.0,
  },
  {
    id: "pboc",
    bank: "People's Bank of China",
    shortName: "PBoC",
    region: "China",
    currency: "CNY",
    nodeId: "shanghai",
    lat: 31.23,
    lon: 121.47,
    policyId: "PBOCRATE",
    cpiId: "CNCPI",
    coreCpiId: null,
    yield10yId: null,
    yield2yId: null,
    fxSymbol: "USDCNY=X",
    targetPct: 2.0,
  },
  {
    id: "snb",
    bank: "Swiss National Bank",
    shortName: "SNB",
    region: "Switzerland",
    currency: "CHF",
    nodeId: null,
    lat: 47.37,
    lon: 8.54,
    policyId: "SNBRATE",
    cpiId: "CHCPI",
    coreCpiId: null,
    yield10yId: null,
    yield2yId: null,
    fxSymbol: "USDCHF=X",
    targetPct: 1.0,
  },
  {
    id: "rba",
    bank: "Reserve Bank of Australia",
    shortName: "RBA",
    region: "Australia",
    currency: "AUD",
    nodeId: "pilbara-aus",
    lat: -33.87,
    lon: 151.21,
    policyId: "RBARATE",
    cpiId: "AUCPI",
    coreCpiId: null,
    yield10yId: null,
    yield2yId: null,
    fxSymbol: null,
    targetPct: 2.5,
  },
  {
    id: "boc",
    bank: "Bank of Canada",
    shortName: "BoC",
    region: "Canada",
    currency: "CAD",
    nodeId: null,
    lat: 45.42,
    lon: -75.7,
    policyId: "BOCRATE",
    cpiId: "CACPI",
    coreCpiId: null,
    yield10yId: null,
    yield2yId: null,
    fxSymbol: null,
    targetPct: 2.0,
  },
  {
    id: "bok",
    bank: "Bank of Korea",
    shortName: "BoK",
    region: "South Korea",
    currency: "KRW",
    nodeId: "seoul-memory",
    lat: 37.57,
    lon: 126.98,
    policyId: "BOKRATE",
    cpiId: "KRCPI",
    coreCpiId: null,
    yield10yId: null,
    yield2yId: null,
    fxSymbol: null,
    targetPct: 2.0,
  },
  {
    id: "rbi",
    bank: "Reserve Bank of India",
    shortName: "RBI",
    region: "India",
    currency: "INR",
    nodeId: "mumbai-west",
    lat: 19.08,
    lon: 72.88,
    policyId: "RBIRATE",
    cpiId: "INCPI",
    coreCpiId: null,
    yield10yId: null,
    yield2yId: null,
    fxSymbol: null,
    targetPct: 4.0,
  },
  {
    id: "bcb",
    bank: "Banco Central do Brasil",
    shortName: "BCB",
    region: "Brazil",
    currency: "BRL",
    nodeId: "santos-brazil",
    lat: -23.96,
    lon: -46.33,
    policyId: "BCBRATE",
    cpiId: "BRCPI",
    coreCpiId: null,
    yield10yId: null,
    yield2yId: null,
    fxSymbol: null,
    targetPct: 3.0,
  },
]);

function round2(n) {
  return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
}

function classifyStance(realRate) {
  if (!Number.isFinite(realRate)) return "Unknown";
  if (realRate >= 1.25) return "Restrictive";
  if (realRate >= 0.25) return "Mildly Restrictive";
  if (realRate >= -0.5) return "Neutral";
  return "Accommodative";
}

function classifyCurveRegime(slopePp) {
  if (!Number.isFinite(slopePp)) return null;
  if (slopePp < -0.1) return "Inverted";
  if (slopePp < 0.2) return "Flat";
  if (slopePp < 1.0) return "Normal";
  return "Steep";
}

// Compute the last actual policy rate move (ignoring flat consecutive daily/monthly prints)
function computeLastPolicyMoveBps(series) {
  const pts = series?.points;
  if (!Array.isArray(pts) || pts.length < 2) return null;
  const latestVal = pts.at(-1)?.value;
  if (!Number.isFinite(latestVal)) return null;
  for (let i = pts.length - 2; i >= Math.max(0, pts.length - 18); i--) {
    const v = pts[i]?.value;
    if (Number.isFinite(v) && Math.abs(latestVal - v) >= 0.04) {
      return Math.round((latestVal - v) * 100);
    }
  }
  return 0;
}

export function buildMacroAnalytics(byId = {}, benchmarksBySymbol = new Map()) {
  const val = (id) => {
    const v = byId[id]?.latest?.value ?? byId[id]?.value;
    return Number.isFinite(v) ? Number(v) : null;
  };
  const dateOf = (id) => byId[id]?.latest?.date ?? byId[id]?.date ?? null;

  const centralBankMatrix = CENTRAL_BANK_PROFILES.map((cb) => {
    const polSeries = byId[cb.policyId] || null;
    const cpiSeries = byId[cb.cpiId] || null;
    const coreSeries = cb.coreCpiId ? byId[cb.coreCpiId] || null : null;
    const y10Series = cb.yield10yId ? byId[cb.yield10yId] || null : null;

    const policyRate = val(cb.policyId);
    const inflation = val(cb.cpiId);
    const coreInflation = cb.coreCpiId ? val(cb.coreCpiId) : null;
    const yield10y = cb.yield10yId ? val(cb.yield10yId) : null;
    const yield2y = cb.yield2yId ? val(cb.yield2yId) : null;
    const curveSlopePp =
      yield10y !== null && yield2y !== null ? round2(yield10y - yield2y) : null;
    const realRate =
      policyRate !== null && inflation !== null
        ? round2(policyRate - inflation)
        : null;
    const lastMoveBps = computeLastPolicyMoveBps(polSeries);
    const cycle =
      lastMoveBps === null
        ? "Unknown"
        : lastMoveBps > 0
          ? "Hiking"
          : lastMoveBps < 0
            ? "Easing"
            : "Holding";
    const fxQuote = cb.fxSymbol ? benchmarksBySymbol.get(cb.fxSymbol) || null : null;

    return {
      id: cb.id,
      bank: cb.bank,
      shortName: cb.shortName,
      region: cb.region,
      currency: cb.currency,
      nodeId: cb.nodeId,
      lat: cb.lat,
      lon: cb.lon,
      targetPct: cb.targetPct,
      policyRate: round2(policyRate),
      policyDate: dateOf(cb.policyId),
      policyProvider: polSeries?.provider || null,
      policySource: polSeries?.source || null,
      lastMoveBps,
      cycle,
      inflation: round2(inflation),
      inflationDate: dateOf(cb.cpiId),
      inflationProvider: cpiSeries?.provider || null,
      inflationSource: cpiSeries?.source || null,
      inflationGapBps:
        inflation !== null ? Math.round((inflation - cb.targetPct) * 100) : null,
      coreInflation: round2(coreInflation),
      coreDate: cb.coreCpiId ? dateOf(cb.coreCpiId) : null,
      coreProvider: coreSeries?.provider || null,
      realRate,
      stance: classifyStance(realRate),
      yield10y: round2(yield10y),
      yield10yDate: cb.yield10yId ? dateOf(cb.yield10yId) : null,
      yield10yProvider: y10Series?.provider || null,
      yield2y: round2(yield2y),
      curveSlopePp,
      curveRegime: classifyCurveRegime(curveSlopePp),
      fx: fxQuote
        ? {
            symbol: fxQuote.symbol,
            label: fxQuote.label,
            value: fxQuote.value,
            unit: fxQuote.unit,
            changePct: fxQuote.changePct ?? null,
          }
        : null,
      policySparkline: Array.isArray(polSeries?.points)
        ? polSeries.points.slice(-18).map((p) => (typeof p === "number" ? p : p.value))
        : [],
    };
  });

  // Dedicated Eurozone / ECB Monetary Transmission Pulse
  const ecbDfr = val("ECBDFR");
  const ecbMrr = val("ECBMRR");
  const ecbMlf = val("ECBMLFR");
  const ecbEstr = val("ECBESTR");
  const euribor3m = val("EURIBOR3M");
  const euHicp = val("CP0000EZ19M086NEST");
  const euCore = val("EUHICPCORE");
  const eu10y = val("EU10Y");
  const eu2y = val("EU2Y");
  const euSlope = eu10y !== null && eu2y !== null ? round2(eu10y - eu2y) : null;
  const euRealRate = ecbDfr !== null && euHicp !== null ? round2(ecbDfr - euHicp) : null;

  const ecbPulse = {
    dfr: round2(ecbDfr),
    dfrDate: dateOf("ECBDFR"),
    mrr: round2(ecbMrr),
    mlf: round2(ecbMlf),
    estr: round2(ecbEstr),
    estrDate: dateOf("ECBESTR"),
    euribor3m: round2(euribor3m),
    corridorWidthBps:
      ecbMlf !== null && ecbDfr !== null ? Math.round((ecbMlf - ecbDfr) * 100) : null,
    estrToDfrBps:
      ecbEstr !== null && ecbDfr !== null ? Math.round((ecbEstr - ecbDfr) * 100) : null,
    hicpHeadline: round2(euHicp),
    hicpDate: dateOf("CP0000EZ19M086NEST"),
    hicpCore: round2(euCore),
    aboveTargetBps: euHicp !== null ? Math.round((euHicp - 2.0) * 100) : null,
    realPolicyRate: euRealRate,
    stance: classifyStance(euRealRate),
    yield10y: round2(eu10y),
    yield10yDate: dateOf("EU10Y"),
    yield2y: round2(eu2y),
    curveSlopePp: euSlope,
    curveRegime: classifyCurveRegime(euSlope),
    unemployment: round2(val("EUUNRATE")),
    unemploymentDate: dateOf("EUUNRATE"),
    gdpYoy: round2(val("EUGDP")),
    gdpDate: dateOf("EUGDP"),
    m3Yoy: round2(val("EUM3")),
    m3Date: dateOf("EUM3"),
    balanceSheetEurTn: round2(val("ECBBS")),
    balanceSheetDate: dateOf("ECBBS"),
  };

  // Sovereign Policy & Yield Differentials
  const fed = val("FEDFUNDS");
  const us10y = val("DGS10");
  const us2y = val("DGS2");
  const uk10y = val("UK10Y");
  const jp10y = val("JP10Y");

  const spreads = {
    fedEcbBps: fed !== null && ecbDfr !== null ? Math.round((fed - ecbDfr) * 100) : null,
    usEu10yBps: us10y !== null && eu10y !== null ? Math.round((us10y - eu10y) * 100) : null,
    usUk10yBps: us10y !== null && uk10y !== null ? Math.round((us10y - uk10y) * 100) : null,
    usJp10yBps: us10y !== null && jp10y !== null ? Math.round((us10y - jp10y) * 100) : null,
    usCurveSlopeBps: us10y !== null && us2y !== null ? Math.round((us10y - us2y) * 100) : null,
    usCurveRegime: classifyCurveRegime(
      us10y !== null && us2y !== null ? us10y - us2y : null,
    ),
    euCurveSlopeBps: euSlope !== null ? Math.round(euSlope * 100) : null,
    euCurveRegime: classifyCurveRegime(euSlope),
  };

  const liveBanks = centralBankMatrix.filter((b) => b.policyRate !== null);
  const liveReal = centralBankMatrix.filter((b) => b.realRate !== null);
  const summary = {
    banksTracked: centralBankMatrix.length,
    banksLive: liveBanks.length,
    avgPolicyRate: liveBanks.length
      ? round2(liveBanks.reduce((s, b) => s + b.policyRate, 0) / liveBanks.length)
      : null,
    avgRealRate: liveReal.length
      ? round2(liveReal.reduce((s, b) => s + b.realRate, 0) / liveReal.length)
      : null,
    restrictiveCount: liveReal.filter(
      (b) => b.stance === "Restrictive" || b.stance === "Mildly Restrictive",
    ).length,
    neutralCount: liveReal.filter((b) => b.stance === "Neutral").length,
    accommodativeCount: liveReal.filter((b) => b.stance === "Accommodative").length,
    hikingCount: liveBanks.filter((b) => b.cycle === "Hiking").length,
    easingCount: liveBanks.filter((b) => b.cycle === "Easing").length,
    holdingCount: liveBanks.filter((b) => b.cycle === "Holding").length,
  };

  return {
    centralBankMatrix,
    ecbPulse,
    spreads,
    summary,
  };
}
