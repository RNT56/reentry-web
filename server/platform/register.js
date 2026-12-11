import { createPoliticalIntelligence } from "../politics/service.js";
import { registerPoliticalRoutes } from "../politics/routes.js";
import { createPoliticalReturns } from "../politics/returns-service.js";
import { registerWatchlistRoutes } from "../watchlists/store.js";
import { registerAdminRoutes } from "../admin/routes.js";
import { createMacroService } from "../macro/service.js";
import { registerMacroRoutes } from "../macro/routes.js";
import { registerStrategyRoutes } from "../strategies/routes.js";
import { registerChartViewRoutes } from "../chart-workspaces/views.js";
import { registerChartWorkspaceRoutes } from "../chart-workspaces/routes.js";
import { migratePlatform } from "./schema.js";
import { createVault } from "../ai/vault.js";
import { createProviders } from "../ai/providers.js";
import { createModelDiscovery } from "../ai/model-discovery.js";
import { createConnectors } from "../intelligence/connectors.js";
import { createEngine } from "../ai/engine.js";
import { registerAIRoutes } from "../ai/routes.js";
import { registerChartAnalysisRoutes } from "../ai/chart-routes.js";
import { registerSourceMonitorRoutes } from "../ai/source-monitor-routes.js";
import { registerIntelligenceRoutes } from "../intelligence/routes.js";
import { registerJournalRoutes } from "../journal/routes.js";
import { registerIndexNow } from "../journal/indexnow.js";
import { createPortfolioSources } from "../intelligence/portfolio-sources.js";
import { registerAssetContextRoutes } from "../intelligence/asset-context.js";
import { createGlobeService } from "../globe/service.js";
import { registerGlobeRoutes } from "../globe/routes.js";
export function registerPlatform(app, db, market, options = {}) {
  migratePlatform(db);
  registerWatchlistRoutes(app, db);
  const names = (options.authorUsernames ?? process.env.AUTHOR_USERNAMES ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const isAuthor = (username) => names.includes(username.toLowerCase()),
    authorName = String(
      options.authorName || process.env.AUTHOR_PUBLIC_NAME || "RNT",
    ).slice(0, 80);
  app.decorate("isWorkspaceAuthor", isAuthor);
  const cacheDb = options.cacheDb || db;
  const macro = options.macro || createMacroService({ db: cacheDb });
  const politics =
    options.politics ||
    createPoliticalIntelligence({
      db,
      enabled:
        options.workerEnabled ?? process.env.ENABLE_BACKGROUND_JOBS === "true",
    });
  const politicalReturns = createPoliticalReturns({
    db,
    market,
    now: Date.now,
  });
  const globe =
    options.globe ||
    createGlobeService({
      db,
      cacheDb,
      market,
      macro,
      politics,
      enableLiveFeeds:
        options.enableLiveFeeds ?? options.enableLiveGdelt ?? true,
    });
  const globeFacade = globe?.facade || null;
  registerPoliticalRoutes(app, { db, politics, politicalReturns, globe: globeFacade });
  registerMacroRoutes(app, macro, { globe: globeFacade });
  registerStrategyRoutes(app, { market });
  registerChartWorkspaceRoutes(app, db);
  registerChartViewRoutes(app, db);
  const vault = options.vault || createVault(options.masterKey),
    connectors =
      options.connectors ||
      createConnectors({ market, macro, politics, globe: globeFacade });
  globe?.setConnectors?.(connectors);
  connectors.setGlobe?.(globeFacade || globe);
  const modelDiscovery = createModelDiscovery({
    db,
    vault,
    fetcher: options.modelDiscoveryFetch,
  });
  const portfolioSources = createPortfolioSources({
    db,
    connectors,
    enabled:
      options.workerEnabled ?? process.env.ENABLE_BACKGROUND_JOBS === "true",
  });
  const engine = createEngine({
    db,
    vault,
    connectors,
    market,
    globe: globeFacade,
    paused: () => options.controls?.get().aiPaused || false,
    generate: options.generate || createProviders(),
    modelDiscovery,
    enabled:
      options.workerEnabled ?? process.env.ENABLE_BACKGROUND_JOBS === "true",
  });
  const services = {
    origin: options.origin,
    db,
    vault,
    connectors,
    market,
    globe: globeFacade,
    globeService: globe,
    engine,
    portfolioSources,
    modelDiscovery,
    isAuthor,
    authorName,
    controls: options.controls,
    commons: options.commons,
  };
  if (options.controls) registerAdminRoutes(app, services);
  registerAIRoutes(app, services);
  registerChartAnalysisRoutes(app, services);
  registerSourceMonitorRoutes(app, services);
  registerIntelligenceRoutes(app, services);
  registerAssetContextRoutes(app, services);
  registerGlobeRoutes(app, globe);
  const notifyPublicChange = registerIndexNow(app, {
    origin: options.origin,
    enabled: options.indexNowEnabled === true,
    fetcher: options.indexNowFetch,
  });
  registerJournalRoutes(app, { ...services, notifyPublicChange });
  app.decorate("intelligenceEngine", engine);
  app.decorate("portfolioSources", portfolioSources);
  const backgroundEnabled =
    options.workerEnabled ?? process.env.ENABLE_BACKGROUND_JOBS === "true";
  app.addHook("onReady", async () => {
    if (options.startWorker !== false) {
      engine.start();
      portfolioSources.start();
      politics.start?.();
      if (backgroundEnabled) globe.start?.();
    }
  });
  app.addHook("onClose", async () => {
    globe.stop?.();
    await politicalReturns.stop();
    await politics.stop?.();
    await portfolioSources.stop();
    await engine.stop();
  });
  return engine;
}
