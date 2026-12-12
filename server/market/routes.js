import { heatmapBatch } from "./heatmaps.js";
export function registerMarketRoutes(app, service) {
  const options = { preHandler: app.requireUser };
  app.get("/api/heatmaps", options, async (req) =>
    heatmapBatch(service, req.query.symbols),
  );
  app.get("/api/search", options, async (req) => service.search(req.query.q));
  app.get("/api/quote", options, async (req) =>
    service.quote(req.query.symbol),
  );
  app.get("/api/quotes", options, async (req) => {
    const raw = String(req.query.symbols || "");
    const list = [
      ...new Set(
        raw
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter((s) => /^[A-Z0-9.^=-]{1,32}$/.test(s)),
      ),
    ].slice(0, 40);
    const quotes = {};
    let cursor = 0;
    await Promise.all(
      Array.from({ length: Math.min(5, list.length) }, async () => {
        while (cursor < list.length) {
          const sym = list[cursor++];
          try {
            quotes[sym] = await service.quote(sym);
          } catch {
            quotes[sym] = null;
          }
        }
      }),
    );
    return { quotes };
  });
  app.get("/api/history", options, async (req) =>
    service.history(
      req.query.symbol,
      req.query.range,
      req.query.currency || "EUR",
      req.query.before,
    ),
  );
}
