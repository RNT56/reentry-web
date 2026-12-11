// The globe also accepts portfolio identifiers and index, FX and futures symbols.
export function globeSymbol(value) {
  const symbol = String(value || "").trim().toUpperCase();
  return /^(?=.*[A-Z0-9])[A-Z0-9.^=:_/-]{1,40}$/.test(symbol) ? symbol : "";
}

export function rankGlobeStocks(query, stocks) {
  const exact = globeSymbol(query);
  const seen = new Set();
  const matches = [];
  for (const stock of stocks) {
    const symbol = globeSymbol(stock?.symbol);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    const item = { ...stock, symbol };
    if (symbol === exact) matches.unshift(item);
    else matches.push(item);
  }
  return matches;
}
