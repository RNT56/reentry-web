import { usableQuote } from "./valuation.js";

// The batch endpoint accepts up to 40 symbols. Keep each response atomic
// and throw away results from a previous session or portfolio revision.
export async function refreshQuotes(symbols, request, valid, publish) {
  const failure = (reason) => ({ error: reason || "Quote unavailable." });
  for (let start = 0; start < symbols.length && valid(); start += 40) {
    const group = symbols.slice(start, start + 40);
    let readings;
    try {
      const batch = await request(
        "/api/quotes?symbols=" + encodeURIComponent(group.join(",")),
      );
      if (!batch?.quotes || typeof batch.quotes !== "object")
        throw Error("No quotes");
      readings = group.map(
        (s) => batch.quotes[s.toUpperCase()] ?? batch.quotes[s],
      );
    } catch {
      readings = [];
      let next = 0;
      await Promise.all(
        Array.from({ length: Math.min(group.length, 4) }, async () => {
          while (next < group.length && valid()) {
            const index = next++;
            try {
              readings[index] = await request(
                "/api/quote?symbol=" + encodeURIComponent(group[index]),
              );
            } catch (error) {
              readings[index] = failure(error.message);
            }
          }
        }),
      );
    }
    if (!valid()) return;
    publish(
      group.map((symbol, i) => [
        symbol,
        usableQuote(readings[i]) ? readings[i] : failure(readings[i]?.error),
      ]),
    );
  }
}

export function applyQuotes(quotes, entries) {
  // Buyback charts retain a reference to this object across refreshes.
  for (const [symbol, quote] of entries)
    quotes[symbol] = usableQuote(quote)
      ? quote
      : { ...quotes[symbol], ...quote };
}
