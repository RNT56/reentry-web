import { commodities } from "../../domain/commodities.js";
// Fixed comparison baskets. No implied index membership or market-cap coverage.
const basket = (groups) =>
  Object.entries(groups).flatMap(([group, entries]) =>
    Object.entries(entries).map(([symbol, name]) => ({ symbol, name, group })),
  );

export const stocks = basket({
  Technology: {
    NVDA: "NVIDIA",
    AAPL: "Apple",
    MSFT: "Microsoft",
    AVGO: "Broadcom",
    AMD: "AMD",
    ORCL: "Oracle",
  },
  Communication: {
    GOOGL: "Alphabet",
    META: "Meta",
    NFLX: "Netflix",
    DIS: "Disney",
  },
  "Consumer discretionary": {
    AMZN: "Amazon",
    TSLA: "Tesla",
    HD: "Home Depot",
    NKE: "Nike",
  },
  Financials: {
    JPM: "JPMorgan Chase",
    V: "Visa",
    BAC: "Bank of America",
    GS: "Goldman Sachs",
  },
  "Health care": {
    LLY: "Eli Lilly",
    UNH: "UnitedHealth",
    JNJ: "Johnson & Johnson",
    PFE: "Pfizer",
  },
  Energy: { XOM: "Exxon Mobil", CVX: "Chevron", COP: "ConocoPhillips" },
  Industrials: {
    CAT: "Caterpillar",
    GE: "GE Aerospace",
    BA: "Boeing",
    UNP: "Union Pacific",
  },
  "Consumer staples": { COST: "Costco", WMT: "Walmart", KO: "Coca-Cola" },
  Materials: { LIN: "Linde", APD: "Air Products", FCX: "Freeport-McMoRan" },
  "Real estate": { PLD: "Prologis", AMT: "American Tower", EQIX: "Equinix" },
  Utilities: { NEE: "NextEra Energy", DUK: "Duke Energy" },
});

export const sectors = basket({
  "US sector ETFs": {
    XLK: "Technology",
    XLC: "Communication",
    XLY: "Consumer discretionary",
    XLF: "Financials",
    XLV: "Health care",
    XLE: "Energy",
    XLI: "Industrials",
    XLP: "Consumer staples",
    XLB: "Materials",
    XLRE: "Real estate",
    XLU: "Utilities",
  },
});

export const assets = basket({
  "Equity ETFs": {
    SPY: "S&P 500",
    QQQ: "Nasdaq 100",
    IWM: "US small caps",
    EFA: "Developed ex US & Canada",
    EEM: "Emerging markets",
  },
  "Bond ETFs": {
    SHY: "Short Treasuries",
    TLT: "Long Treasuries",
    LQD: "Corporate debt",
    HYG: "High yield",
  },
  Commodities: {
    ...Object.fromEntries(commodities.map((c) => [c.symbol, c.name])),
    DBA: "Agriculture fund",
  },
  "Currency pairs": {
    "EURUSD=X": "Euro / US dollar",
    "GBPUSD=X": "Pound / US dollar",
    "USDJPY=X": "US dollar / yen",
  },
  Crypto: { "BTC-USD": "Bitcoin", "ETH-USD": "Ether", "SOL-USD": "Solana" },
});

export function marketListing(symbol) {
  const sector = sectors.find((s) => s.symbol === symbol);
  if (sector) return { ...sector, assetType: "ETF" };
  const asset = assets.find((s) => s.symbol === symbol);
  if (asset)
    return {
      ...asset,
      assetType:
        asset.group === "Crypto"
          ? "CRYPTOCURRENCY"
          : asset.group === "Currency pairs" ||
              commodities.some((c) => c.symbol === symbol)
            ? "OTHER"
            : "ETF",
    };
  return stocks.find((s) => s.symbol === symbol);
}

export const maps = {
  stocks: "Stocks",
  sectors: "Sectors",
  assets: "Assets",
  portfolio: "Portfolio",
  watchlist: "Watchlists",
  buybacks: "Buybacks",
  macro: "Macro",
  globe: "Globe",
  capitol: "Capitol",
  journal: "Journal",
};
