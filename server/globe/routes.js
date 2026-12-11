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

  app.get("/api/globe/overview", async (req, reply) => {
    const userId = await optionalUserId(req);
    let force = req.query?.refresh === "1";
    if (force && !userId) {
      const now = Date.now();
      if (now - lastPublicRefreshAt < 60_000) force = false;
      else lastPublicRefreshAt = now;
    }
    const data = await globe.overview(userId, { force });
    const etag = `W/"${userId ? "u" : "p"}-${data.refreshedAt || 0}-${data.archiveTotal || 0}-${data.signals?.length || 0}-${data.portfolio?.holdingCount || 0}"`;
    reply.header("ETag", etag);
    if (!force && req.headers["if-none-match"] === etag) {
      return reply.code(304).send();
    }
    return data;
  });

  app.get("/api/globe/stock/:symbol", async (req, reply) => {
    const userId = await optionalUserId(req);
    reply.header("Cache-Control", "private, no-store");
    return globe.stockFocus(
      userId,
      req.params.symbol,
      String(req.query?.name || "").slice(0, 120),
      { snapshot: req.query?.snapshot === "1" },
    );
  });

  app.get("/api/globe/search", async (req, reply) => {
    const userId = await optionalUserId(req);
    reply.header("Cache-Control", "private, no-store");
    return globe.search(userId, String(req.query?.q || "").slice(0, 100));
  });

  app.get("/api/globe/history", async (req) => {
    const userId = await optionalUserId(req);
    return globe.history(userId, {
      days: Number(req.query?.days) || 30,
      untilMs: Number(req.query?.untilMs) || undefined,
      intType: String(req.query?.int_type || req.query?.intType || "").slice(0, 24),
      nodeId: String(req.query?.node_id || req.query?.nodeId || "").slice(0, 64),
      symbol: String(req.query?.symbol || "").slice(0, 40),
      limit: Number(req.query?.limit) || 300,
    });
  });

  app.get("/api/globe/brief", async (req, reply) => {
    const data = globe.facade.getBrief({
      window: req.query?.window === "7d" ? "7d" : "24h",
      intType: String(req.query?.int_type || req.query?.intType || "ALL").slice(0, 24),
      limit: Number(req.query?.limit) || 25,
    });
    reply.header("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    return data;
  });

  app.get("/api/globe/portfolio-risk", async (req, reply) => {
    const userId = await optionalUserId(req);
    if (!userId) return reply.code(401).send({ error: "Sign in required." });
    const watchlistId = String(req.query?.list || req.query?.watchlistId || "").trim().slice(0, 64) || null;
    reply.header("Cache-Control", "private, no-store");
    return globe.facade.getPortfolioConstellation(userId, { watchlistId });
  });

  app.get("/api/globe/chart-markers", async (req, reply) => {
    const sym = String(req.query?.symbol || "").trim().toUpperCase();
    if (!/^[A-Z0-9.^=:_/-]{1,40}$/.test(sym)) {
      return reply.code(400).send({ error: "Invalid symbol." });
    }
    const days = Math.min(90, Math.max(1, Number(req.query?.days) || 90));
    reply.header("Cache-Control", "public, max-age=60");
    return globe.facade.getEventsForAsset(sym, { days });
  });

  app.get("/api/globe/dataset/:kind", async (req, reply) => {
    const kind = String(req.params?.kind || "").trim().toLowerCase();
    const nodes = String(req.query?.nodes || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const data = globe.facade.getDataset(kind, {
      symbol: String(req.query?.symbol || "").slice(0, 40),
      days: Number(req.query?.days) || 30,
      nodes,
    });
    if (!data) return reply.code(404).send({ error: "Unknown globe dataset." });
    reply.header("Cache-Control", "public, max-age=60");
    return data;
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
    const layer = String(req.params.layer || "").toLowerCase();
    const { buf, contentType } = await globe.terrainTile(
      layer,
      req.params.z,
      req.params.x,
      String(req.params.y || "").replace(/\.(png|jpg|jpeg|json)$/i, ""),
      { date: req.query?.date },
    );
    reply.header("Content-Type", contentType);
    const cacheHeader =
      layer === "viirs-day" || layer === "viirs-night"
        ? "public, max-age=14400"
        : "public, max-age=604800, immutable";
    reply.header("Cache-Control", cacheHeader);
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
    const kind = String(req.params.kind || "").replace(/\.(png|webp)$/i, "");
    const { buf, mime } = await globe.weatherTexture(
      req.params.cycle,
      req.params.frame,
      kind,
    );
    reply.header("Content-Type", mime);
    reply.header(
      "Cache-Control",
      kind === "sat-ir"
        ? "public, max-age=600"
        : "public, max-age=86400, immutable",
    );
    return reply.send(buf);
  });

  app.get("/api/globe/weather/point", tileRateConfig, async (req) =>
    globe.weatherPoint(req.query?.lat, req.query?.lon),
  );

  let lastPublicSatForceAt = 0;
  app.get("/api/globe/sat/summary", async (req, reply) => {
    const userId = await optionalUserId(req);
    let force = req.query?.refresh === "1";
    if (force && !userId) {
      const now = Date.now();
      if (now - lastPublicSatForceAt < 90_000) force = false;
      else lastPublicSatForceAt = now;
    }
    const data = await globe.satSummary({ force });
    const etag = `W/"${data.latestSlotIso || "init"}-${data.framesReady || 0}-${data.orbitsCount || 0}-${data.firms?.clusterCount || 0}"`;
    reply.header("ETag", etag);
    reply.header("Cache-Control", "public, max-age=60, stale-while-revalidate=180");
    if (!force && req.headers["if-none-match"] === etag) {
      return reply.code(304).send();
    }
    return data;
  });

  app.get("/api/globe/sat/orbits", async (req, reply) => {
    const userId = await optionalUserId(req);
    const force = req.query?.refresh === "1" && Boolean(userId);
    const data = await globe.satOrbits({ force });
    reply.header("Cache-Control", "public, max-age=1800, stale-while-revalidate=3600");
    return data;
  });

  app.get("/api/globe/sat/starlink", async (req, reply) => {
    const userId = await optionalUserId(req);
    const force = req.query?.refresh === "1" && Boolean(userId);
    const acceptEncoding = String(req.headers["accept-encoding"] || "");
    const { buf, encoding, etag, meta } = await globe.satStarlink({
      force,
      acceptEncoding,
    });
    const hasConstellation = (meta?.stats?.total || 0) > 0;
    if (etag) reply.header("ETag", etag);
    reply.header("Vary", "Accept-Encoding");
    reply.header(
      "Cache-Control",
      hasConstellation ? "public, max-age=3600, stale-while-revalidate=7200" : "no-store",
    );
    if (!force && etag && req.headers["if-none-match"] === etag) {
      return reply.code(304).send();
    }
    reply.header("Content-Type", "application/json; charset=utf-8");
    if (encoding) reply.header("Content-Encoding", encoding);
    return reply.send(buf);
  });

  app.get("/api/globe/sat/frame/:slot/:kind", tileRateConfig, async (req, reply) => {
    const kind = String(req.params.kind || "").replace(/\.(png|webp)$/i, "");
    const { buf, mime } = await globe.satFrame(req.params.slot, kind, {
      date: req.query?.date,
    });
    reply.header("Content-Type", mime);
    reply.header(
      "Cache-Control",
      req.params.slot === "latest" || kind === "viirs-day" || kind === "viirs-night"
        ? "public, max-age=1800"
        : "public, max-age=86400, immutable",
    );
    return reply.send(buf);
  });

  app.get("/api/globe/sat/passes", tileRateConfig, async (req, reply) => {
    const data = await globe.satPasses(req.query?.lat, req.query?.lon);
    reply.header("Cache-Control", "public, max-age=1800");
    return data;
  });

  app.get("/api/globe/layers/aviation", async (req, reply) => {
    const force = req.query?.refresh === "1";
    const data = await globe.aviationLayer({ force });
    reply.header("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
    return data;
  });

  app.get("/api/globe/layers/hydro-gauges", async (req, reply) => {
    const force = req.query?.refresh === "1";
    const data = await globe.hydroGaugesLayer({ force });
    reply.header("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    return data;
  });

  app.get("/api/globe/stress-test", async () => ({
    scenarios: globe.stressScenarios(),
  }));

  app.get("/api/globe/stress-test/:scenarioId", async (req) => {
    const userId = await optionalUserId(req);
    return globe.stressTest(userId, String(req.params.scenarioId || "hormuz-30d"));
  });

  app.get("/api/globe/sat/stac-preview/:token", tileRateConfig, async (req, reply) => {
    const size = req.query?.size === "full" ? "full" : "thumb";
    const { buf, mime } = await globe.satStacPreview(req.params.token, { size });
    reply.header("Content-Type", mime);
    reply.header("Cache-Control", "public, max-age=86400, immutable");
    return reply.send(buf);
  });
}
