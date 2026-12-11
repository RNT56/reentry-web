// Deterministic, provenance-tagged Geospatial Supply-Chain & Portfolio Stress-Test Engine.
// Computes weighted exposure, Single-Point-of-Failure (SPOF) concentration, maritime reroute
// transit deltas, and empirical heuristic sensitivity bands (never fabricated probabilities).

export const STRESS_TEST_SCENARIOS = Object.freeze([
  {
    id: "hormuz-30d",
    title: "Strait of Hormuz Disruption (30d)",
    shortTitle: "Hormuz 30d",
    region: "Persian Gulf / Global Energy",
    center: { lat: 26.3, lon: 56.86, distance: 1.85 },
    affectedNodes: ["hormuz", "jebel-ali", "bab-el-mandeb"],
    rerouteDeltaDays: 0,
    rerouteNote: "No full maritime bypass; ~6.8M bbl/d pipeline bypass (Petroline + ADCOP) covers ~33% of normal 20.5M bbl/d flow.",
    macroShocks: {
      brentUsdDelta: "+$22 to +$45 / bbl",
      euGasPct: "+35% to +80% TTF",
      freightPct: "+45% to +110% VLCC",
    },
    sectorMultipliers: {
      energy: { low: 0.08, base: 0.16, stress: 0.26, direction: "tailwind" },
      defense: { low: 0.03, base: 0.08, stress: 0.14, direction: "tailwind" },
      semis: { low: -0.04, base: -0.08, stress: -0.15, direction: "headwind" },
      industrial: { low: -0.05, base: -0.10, stress: -0.18, direction: "headwind" },
      auto: { low: -0.05, base: -0.11, stress: -0.19, direction: "headwind" },
      consumer: { low: -0.04, base: -0.08, stress: -0.14, direction: "headwind" },
      tech: { low: -0.03, base: -0.06, stress: -0.12, direction: "headwind" },
      cloud: { low: -0.02, base: -0.05, stress: -0.10, direction: "headwind" },
      etf: { low: -0.03, base: -0.07, stress: -0.13, direction: "headwind" },
    },
    hedgeCandidates: ["XOM", "CVX", "SHEL", "EQNR", "LMT", "RHM.DE"],
    methodology: "Heuristic factor-shock band derived from 20.5M bbl/d oil & 20% global LNG corridor weight; illustrative stress test, not a forecast.",
  },
  {
    id: "taiwan-strait",
    title: "Taiwan Strait / Foundry Blockade",
    shortTitle: "Taiwan Strait",
    region: "East Asia / Semiconductors",
    center: { lat: 24.4, lon: 120.4, distance: 1.68 },
    affectedNodes: ["taiwan-strait", "hsinchu-tsmc", "luzon-strait", "south-china-sea"],
    rerouteDeltaDays: 3,
    rerouteNote: "Philippine Sea bypass adds 2–3 days for East Asia containers; zero near-term substitute for sub-5nm EUV foundry capacity.",
    macroShocks: {
      brentUsdDelta: "+$8 to +$18 / bbl",
      euGasPct: "+15% to +35% JKM/TTF",
      freightPct: "+60% to +150% Trans-Pacific",
    },
    sectorMultipliers: {
      semis: { low: -0.18, base: -0.32, stress: -0.48, direction: "headwind" },
      tech: { low: -0.12, base: -0.22, stress: -0.35, direction: "headwind" },
      cloud: { low: -0.08, base: -0.16, stress: -0.26, direction: "headwind" },
      auto: { low: -0.07, base: -0.14, stress: -0.22, direction: "headwind" },
      industrial: { low: -0.05, base: -0.10, stress: -0.17, direction: "headwind" },
      defense: { low: 0.05, base: 0.12, stress: 0.22, direction: "tailwind" },
      energy: { low: 0.01, base: 0.04, stress: 0.08, direction: "tailwind" },
      etf: { low: -0.06, base: -0.12, stress: -0.20, direction: "headwind" },
    },
    hedgeCandidates: ["LMT", "RTX", "RHM.DE", "INTC", "GLD"],
    methodology: "Weighted by direct exposure to Hsinchu/Taiwan Strait nodes plus Tier-1 foundry sector dependency; illustrative stress band.",
  },
  {
    id: "red-sea-reroute",
    title: "Red Sea / Suez Sustained Cape Reroute",
    shortTitle: "Red Sea Reroute",
    region: "Red Sea / Suez / Europe-Asia",
    center: { lat: 15.2, lon: 42.5, distance: 2.05 },
    affectedNodes: ["bab-el-mandeb", "suez", "cape-good-hope", "rotterdam"],
    rerouteDeltaDays: 12,
    rerouteNote: "Cape of Good Hope diversion adds +10–14 transit days (+3,500 nm), absorbing ~9% of global container fleet capacity.",
    macroShocks: {
      brentUsdDelta: "+$4 to +$10 / bbl",
      euGasPct: "+8% to +22% TTF",
      freightPct: "+85% to +190% Asia–EU FEU",
    },
    sectorMultipliers: {
      industrial: { low: -0.03, base: -0.06, stress: -0.11, direction: "headwind" },
      auto: { low: -0.04, base: -0.08, stress: -0.14, direction: "headwind" },
      consumer: { low: -0.03, base: -0.07, stress: -0.12, direction: "headwind" },
      energy: { low: 0.02, base: 0.05, stress: 0.09, direction: "tailwind" },
      defense: { low: 0.02, base: 0.05, stress: 0.09, direction: "tailwind" },
      etf: { low: -0.01, base: -0.03, stress: -0.06, direction: "headwind" },
    },
    hedgeCandidates: ["MAERSK-B.CO", "ZIM", "XOM", "RHM.DE"],
    methodology: "Calibrated to observed 2024–2025 Cape of Good Hope container & tanker rerouting impact; illustrative sensitivity band.",
  },
  {
    id: "rhine-kaub-drought",
    title: "Rhine Kaub Low Water (< 40 cm)",
    shortTitle: "Rhine Low Water",
    region: "Germany / Benelux Industrial Core",
    center: { lat: 50.09, lon: 7.76, distance: 1.52 },
    affectedNodes: ["frankfurt-ecb", "rotterdam", "eu-sanctions-brussels"],
    rerouteDeltaDays: 5,
    rerouteNote: "Barges drop below 30% payload capacity at Kaub < 40 cm; rail & road intermodal freight absorbs overflow at 2–3× cost.",
    macroShocks: {
      brentUsdDelta: "+$1 to +$3 diesel crack",
      euGasPct: "+6% to +15% DE Power/Gas",
      freightPct: "+120% to +250% Rhine Barge",
    },
    sectorMultipliers: {
      industrial: { low: -0.04, base: -0.08, stress: -0.15, direction: "headwind" },
      auto: { low: -0.03, base: -0.07, stress: -0.12, direction: "headwind" },
      energy: { low: 0.01, base: 0.03, stress: 0.06, direction: "tailwind" },
      etf: { low: -0.01, base: -0.02, stress: -0.04, direction: "headwind" },
    },
    hedgeCandidates: ["EQNR", "SHEL", "UNP"],
    methodology: "Models European industrial/chemical logistics sensitivity to Rhine barge restrictions (Pegelonline Kaub gauge).",
  },
  {
    id: "us-eu-tariff-shock",
    title: "US–EU 25% Tariff & FX Escalation",
    shortTitle: "US–EU Tariffs",
    region: "Transatlantic Trade Corridor",
    center: { lat: 44.5, lon: -32.0, distance: 2.45 },
    affectedNodes: ["us-tariff-corridor", "eu-sanctions-brussels", "frankfurt-ecb", "wall-street", "rotterdam"],
    rerouteDeltaDays: 0,
    rerouteNote: "Direct margin compression on transatlantic industrial, auto, pharma, and enterprise software exports plus EUR/USD volatility.",
    macroShocks: {
      brentUsdDelta: "-$4 to -$10 demand drag",
      euGasPct: "±8% FX-adjusted",
      freightPct: "-10% to -20% Transatlantic Vol",
    },
    sectorMultipliers: {
      auto: { low: -0.07, base: -0.14, stress: -0.22, direction: "headwind" },
      industrial: { low: -0.05, base: -0.10, stress: -0.16, direction: "headwind" },
      tech: { low: -0.04, base: -0.09, stress: -0.15, direction: "headwind" },
      semis: { low: -0.05, base: -0.11, stress: -0.18, direction: "headwind" },
      consumer: { low: -0.03, base: -0.07, stress: -0.12, direction: "headwind" },
      defense: { low: 0.02, base: 0.06, stress: 0.11, direction: "tailwind" },
      etf: { low: -0.03, base: -0.07, stress: -0.12, direction: "headwind" },
    },
    hedgeCandidates: ["RHM.DE", "LMT", "GLD"],
    methodology: "Illustrative transatlantic tariff & currency shock band weighted by portfolio node exposure.",
  },
]);

export function getStressScenario(id) {
  return STRESS_TEST_SCENARIOS.find((s) => s.id === id) || STRESS_TEST_SCENARIOS[0];
}

export function runPortfolioStressTest(scenarioId, portfolioConstellation = null) {
  const scenario = getStressScenario(scenarioId);
  const holdings = Array.isArray(portfolioConstellation?.holdings)
    ? portfolioConstellation.holdings
    : [];
  const totalValueEur = Number(portfolioConstellation?.totalValueEur) || 0;
  const affectedSet = new Set(scenario.affectedNodes);

  let exposedWeightPct = 0;
  let lowEur = 0;
  let baseEur = 0;
  let stressEur = 0;
  const impactedHoldings = [];

  for (const h of holdings) {
    const matchingExposures = (h.exposures || []).filter((e) =>
      affectedSet.has(e.nodeId),
    );
    const directFactor = matchingExposures.length
      ? Math.min(
          1,
          matchingExposures.reduce((acc, e) => acc + (Number(e.weight) || 40) / 100, 0) /
            Math.max(1, matchingExposures.length * 0.85),
        )
      : 0;
    const secMult = scenario.sectorMultipliers[h.sector] || {
      low: -0.02,
      base: -0.04,
      stress: -0.08,
      direction: "headwind",
    };

    // Combine direct corridor linkage (65%) with sector transmission (35%)
    const transmission = directFactor > 0 ? 0.35 + 0.65 * directFactor : 0.35;
    const lowPct = Number((secMult.low * transmission * 100).toFixed(1));
    const basePct = Number((secMult.base * transmission * 100).toFixed(1));
    const stressPct = Number((secMult.stress * transmission * 100).toFixed(1));
    const valEur = Number(h.valueEur) || 0;
    const hBaseEur = Math.round((valEur * basePct) / 100);

    if (directFactor > 0 || Math.abs(basePct) >= 2.5) {
      exposedWeightPct += Number(h.weightPct) || 0;
      impactedHoldings.push({
        symbol: h.symbol,
        name: h.name,
        weightPct: h.weightPct,
        valueEur: valEur,
        directCorridorHit: directFactor > 0,
        matchedNodes: matchingExposures.map((e) => e.nodeId),
        direction: secMult.direction,
        lowPct,
        basePct,
        stressPct,
        baseImpactEur: hBaseEur,
      });
    }
    lowEur += (valEur * lowPct) / 100;
    baseEur += (valEur * basePct) / 100;
    stressEur += (valEur * stressPct) / 100;
  }

  impactedHoldings.sort((a, b) => Math.abs(b.baseImpactEur) - Math.abs(a.baseImpactEur));

  const portfolioBasePct =
    totalValueEur > 0 ? Number(((baseEur / totalValueEur) * 100).toFixed(1)) : 0;
  const portfolioStressPct =
    totalValueEur > 0 ? Number(((stressEur / totalValueEur) * 100).toFixed(1)) : 0;
  const portfolioLowPct =
    totalValueEur > 0 ? Number(((lowEur / totalValueEur) * 100).toFixed(1)) : 0;

  // Single-Point-of-Failure (SPOF) concentration score (0-100)
  const spofScore = Math.min(
    100,
    Math.round(
      Math.min(100, exposedWeightPct) * 0.65 +
        Math.min(35, Math.abs(portfolioStressPct) * 1.4),
    ),
  );

  return {
    scenario,
    hasPortfolio: holdings.length > 0,
    holdingCount: holdings.length,
    totalValueEur,
    exposedWeightPct: Number(Math.min(100, exposedWeightPct).toFixed(1)),
    spofScore,
    spofRating: spofScore >= 60 ? "critical" : spofScore >= 32 ? "elevated" : "resilient",
    portfolioImpact: {
      lowPct: portfolioLowPct,
      basePct: portfolioBasePct,
      stressPct: portfolioStressPct,
      lowEur: Math.round(lowEur),
      baseEur: Math.round(baseEur),
      stressEur: Math.round(stressEur),
    },
    impactedHoldings: impactedHoldings.slice(0, 12),
    hedgeCandidates: scenario.hedgeCandidates,
    provenance: "heuristic-stress-band",
    disclaimer: scenario.methodology,
  };
}
