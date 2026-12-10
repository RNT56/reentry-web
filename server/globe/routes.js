export function registerGlobeRoutes(app, globe) {
  let lastPublicRefreshAt = 0;

  async function optionalUserId(req) {
    const auth = await app.readSession(req);
    return auth?.user_id || null;
  }

  function redirectToGlobeHash(req, reply) {
    const qs = req.raw.url?.includes("?")
      ? req.raw.url.slice(req.raw.url.indexOf("?"))
      : "";
    return reply.redirect("/#/globe" + qs, 302);
  }

  app.get("/globe", redirectToGlobeHash);
  app.get("/globe/", redirectToGlobeHash);

  app.get("/api/globe/overview", async (req) => {
    const userId = await optionalUserId(req);
    let force = req.query?.refresh === "1";
    if (force && !userId) {
      const now = Date.now();
      if (now - lastPublicRefreshAt < 60_000) force = false;
      else lastPublicRefreshAt = now;
    }
    return globe.overview(userId, { force });
  });

  app.get("/api/globe/stock/:symbol", async (req) => {
    const userId = await optionalUserId(req);
    return globe.stockFocus(
      userId,
      req.params.symbol,
      String(req.query?.name || "").slice(0, 120),
    );
  });

  app.get("/api/globe/search", async (req) => {
    const userId = await optionalUserId(req);
    return globe.search(userId, String(req.query?.q || "").slice(0, 100));
  });

  app.get("/api/globe/history", async (req) => {
    const userId = await optionalUserId(req);
    return globe.history(userId, {
      days: Number(req.query?.days) || 30,
    });
  });

  app.get("/api/globe/entity/:kind/:id", async (req) =>
    globe.entityDetail(req.params.kind, req.params.id),
  );

  let lastPublicVesselsForceAt = 0;
  app.get("/api/globe/vessels", async (req) => {
    const userId = await optionalUserId(req);
    let force = req.query?.refresh === "1";
    if (force && !userId) {
      const now = Date.now();
      if (now - lastPublicVesselsForceAt < 45_000) force = false;
      else lastPublicVesselsForceAt = now;
    }
    return globe.vessels({ force });
  });
}
