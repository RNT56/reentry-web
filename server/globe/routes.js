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

  const tileRateConfig = {
    config: {
      rateLimit: { max: 1200, timeWindow: "1 minute" },
    },
  };

  app.get("/api/globe/terrain-tile/:layer/:z/:x/:y", tileRateConfig, async (req, reply) => {
    const { buf, contentType } = await globe.terrainTile(
      req.params.layer,
      req.params.z,
      req.params.x,
      String(req.params.y || "").replace(/\.(png|jpg|jpeg)$/i, ""),
    );
    reply.header("Content-Type", contentType);
    reply.header("Cache-Control", "public, max-age=604800, immutable");
    return reply.send(buf);
  });

  app.get("/api/globe/terrain-tile/:z/:x/:y", tileRateConfig, async (req, reply) => {
    const { buf, contentType } = await globe.terrainTile(
      "dem",
      req.params.z,
      req.params.x,
      String(req.params.y || "").replace(/\.(png|jpg|jpeg)$/i, ""),
    );
    reply.header("Content-Type", contentType);
    reply.header("Cache-Control", "public, max-age=604800, immutable");
    return reply.send(buf);
  });

  let lastPublicWeatherForceAt = 0;
  app.get("/api/globe/weather/summary", async (req, reply) => {
    const userId = await optionalUserId(req);
    let force = req.query?.refresh === "1";
    if (force && !userId) {
      const now = Date.now();
      if (now - lastPublicWeatherForceAt < 90_000) force = false;
      else lastPublicWeatherForceAt = now;
    }
    const data = await globe.weatherSummary({ force });
    const etag = `W/"${data.cycleId || "init"}-${data.framesReady || 0}-${data.satelliteTimeIso || "nosat"}-${data.stats?.activeAlerts || 0}"`;
    reply.header("ETag", etag);
    reply.header("Cache-Control", "public, max-age=45, stale-while-revalidate=240");
    if (!force && req.headers["if-none-match"] === etag) {
      return reply.code(304).send();
    }
    return data;
  });

  app.get("/api/globe/weather/tex/:cycle/:frame/:kind", tileRateConfig, async (req, reply) => {
    const { buf, mime } = await globe.weatherTexture(
      req.params.cycle,
      req.params.frame,
      String(req.params.kind || "").replace(/\.(png|webp)$/i, ""),
    );
    reply.header("Content-Type", mime);
    reply.header(
      "Cache-Control",
      req.params.kind === "sat-ir"
        ? "public, max-age=1800"
        : "public, max-age=86400, immutable",
    );
    return reply.send(buf);
  });

  app.get("/api/globe/weather/point", tileRateConfig, async (req) =>
    globe.weatherPoint(req.query?.lat, req.query?.lon),
  );
}
