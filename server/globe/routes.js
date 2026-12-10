export function registerGlobeRoutes(app, globe) {
  app.get(
    "/api/globe/overview",
    { preHandler: app.requireUser },
    async (req) =>
      globe.overview(req.auth.user_id, {
        force: req.query?.refresh === "1",
      }),
  );

  app.get(
    "/api/globe/stock/:symbol",
    { preHandler: app.requireUser },
    async (req) =>
      globe.stockFocus(
        req.auth.user_id,
        req.params.symbol,
        String(req.query?.name || "").slice(0, 120),
      ),
  );

  app.get(
    "/api/globe/search",
    { preHandler: app.requireUser },
    async (req) =>
      globe.search(req.auth.user_id, String(req.query?.q || "").slice(0, 100)),
  );

  app.get(
    "/api/globe/history",
    { preHandler: app.requireUser },
    async (req) =>
      globe.history(req.auth.user_id, {
        days: Number(req.query?.days) || 30,
      }),
  );
}
