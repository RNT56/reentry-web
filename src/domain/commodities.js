// Canonical spot references. Fund shares and futures retain their own symbols.
export const commodities = [
  ["XAUUSD", "Gold", "goldSpot", "troy oz", "GoldBroker"],
  ["XAGUSD", "Silver", "silverSpot", "troy oz", "GoldBroker"],
  ["XPTUSD", "Platinum", "platinumSpot", "troy oz", "GoldBroker"],
  ["XPDUSD", "Palladium", "palladiumSpot", "troy oz", "GoldBroker"],
  ["CU-CASH", "Copper", "copperCash", "tonne", "Westmetall"],
  ["BRENT-SPOT", "Brent", "brentSpot", "bbl", "US EIA"],
  ["WTI-SPOT", "WTI", "wtiSpot", "bbl", "US EIA"],
].map(([symbol, metal, key, unit, source]) => ({
  symbol,
  key,
  unit,
  source,
  name: metal + (symbol === "CU-CASH" ? " · LME cash" : " spot"),
  exchange: source,
  assetType: "OTHER",
}));
export const commodity = (symbol) =>
  commodities.find((c) => c.symbol === symbol);
export function commodityMatches(query) {
  const q = query.toLowerCase().replaceAll("/", "");
  return commodities.filter(
    (c) =>
      c.symbol.toLowerCase().startsWith(q) ||
      c.name.toLowerCase().startsWith(q),
  );
}
