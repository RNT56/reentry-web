import { historyDepth } from "../../src/domain/heatmaps.js";

// Small independent batches let the workspace paint partial results and stop
// scheduling work when the user changes maps. Reuse the service's single-flight cache.
export async function heatmapBatch(service, input) {
  const symbols = [
    ...new Set(
      String(input || "")
        .toUpperCase()
        .split(","),
    ),
  ];
  if (
    symbols.length > 8 ||
    symbols.some((s) => !/^[A-Z0-9.^=-]{1,32}$/.test(s))
  )
    throw Object.assign(Error("Expected one to eight listing symbols."), {
      statusCode: 400,
    });
  const series = {};
  let cursor = 0;
  async function worker() {
    while (cursor < symbols.length) {
      const symbol = symbols[cursor++];
      try {
        const data = await service.history(symbol, "3mo");
        if (data.symbol !== symbol || data.interval !== "1d") throw Error();
        series[symbol] = {
          currency: data.currency,
          source: data.source,
          points: data.points
            .slice(-historyDepth)
            .map(({ time, price, volume }) => ({ time, price, volume })),
        };
      } catch {
        series[symbol] = null;
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(4, symbols.length) }, worker),
  );
  return { series };
}
