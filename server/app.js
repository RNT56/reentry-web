import { readFile } from "node:fs/promises";
import { readPageAssets, validatePublicHTML } from "./public/page-assets.js";
import { authScreen } from "../src/shared/auth-screen.js";
import { brandMark } from "../src/shared/brand.js";
import { esc } from "../src/shared/format.js";
import { pageMetadata } from "./journal/discovery.js";
import { registerCalculatorRoutes } from "./public/calculator.js";
import { registerLegalRoutes } from "./legal/routes.js";
import {
  homeDescription,
  homeTitle,
  journalEntrance,
} from "../src/shared/public-home.js";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import serveStatic from "@fastify/static";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cachePathFor, openCacheStore, openStore } from "./store.js";
import { registerAuth } from "./identity/auth.js";
import { registerPortfolioRoutes } from "./portfolio/routes.js";
import { registerMarketRoutes } from "./market/routes.js";
import { createMarketService } from "./market/service.js";
import { createAdminControls } from "./admin/controls.js";
import { registerPlatform } from "./platform/register.js";
export async function createApp(options = {}) {
  const origin =
    options.origin || process.env.APP_ORIGIN || "http://localhost:4173";
  const u = new URL(origin);
  if (
    u.origin !== origin ||
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password
  )
    throw Error(
      "APP_ORIGIN must be an exact origin, without a trailing slash.",
    );
  if (process.env.NODE_ENV === "production" && u.protocol !== "https:")
    throw Error("Production APP_ORIGIN must use HTTPS.");
  const config = {
    origin,
    rpId: u.hostname,
    registration:
      options.registration ?? process.env.REGISTRATION_OPEN !== "false",
  };
  const databasePath =
    options.databasePath || process.env.DATABASE_PATH || "data/reentry.sqlite";
  const db = options.db || openStore(databasePath);
  const ownsCacheDb = !options.cacheDb && !options.db;
  const cacheDb =
    options.cacheDb ||
    (options.db ? options.db : openCacheStore(cachePathFor(databasePath)));
  const app = Fastify({
    logger: options.logger ?? {
      level: "info",
      redact: [
        "req.headers.cookie",
        "req.headers.authorization",
        'res.headers["set-cookie"]',
      ],
      serializers: {
        req: (r) => ({ method: r.method, url: r.url.split("?")[0] }),
      },
    },
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: process.env.TRUST_PROXY === "1" ? 1 : false,
  });
  const root =
    options.staticRoot ||
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../dist/public",
    );
  const assets = await readPageAssets(root);
  app.decorate("pageAssets", assets);
  app.addHook("onSend", validatePublicHTML);
  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", ...(assets.themeHash ? [assets.themeHash] : [])],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: [
          "'self'",
          "data:",
          "https://assets.parqet.com",
          "https://unitedstates.github.io",
          "https://upload.wikimedia.org",
        ],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        frameSrc: ["'self'", "https://www.youtube-nocookie.com"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: u.protocol === "https:" ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: u.protocol === "https:" ? { maxAge: 31536000 } : false,
  });
  await app.register(rateLimit, {
    max: 180,
    timeWindow: "1 minute",
    allowList: options.disableRateLimit ? () => true : undefined,
  });
  app.addHook("onRequest", async (req, reply) => {
    if (req.url.startsWith("/api/")) reply.header("Cache-Control", "no-store");
    if (req.url.startsWith("/api/") || req.url.split("?")[0] === "/healthz")
      reply.header("X-Robots-Tag", "noindex");
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      if (
        req.headers.origin !== origin ||
        req.headers["x-reentry-request"] !== "1" ||
        (req.headers["sec-fetch-site"] &&
          !["same-origin", "none"].includes(req.headers["sec-fetch-site"]))
      )
        return reply.code(403).send({ error: "Request origin not allowed." });
      if (
        req.method !== "DELETE" &&
        !req.headers["content-type"]?.startsWith("application/json")
      )
        return reply.code(415).send({ error: "JSON required." });
    }
  });
  const controls = createAdminControls(db, {
    registration: config.registration,
  });
  Object.defineProperty(config, "registration", {
    get: () => controls.get().registrationOpen,
  });
  await registerAuth(app, db, config);
  registerPortfolioRoutes(app, db);
  const market = options.marketService || createMarketService();
  registerMarketRoutes(app, market);
  app.addHook("onClose", async () => {
    if (ownsCacheDb) cacheDb.close();
    if (!options.db) db.close();
  });
  registerPlatform(app, db, market, {
    ...options.platform,
    cacheDb,
    controls,
    origin,
  });
  registerCalculatorRoutes(app, { origin });
  registerLegalRoutes(
    app,
    options.legalDetailsPath ||
      process.env.REENTRY_LEGAL_FILE ||
      path.resolve(path.dirname(databasePath), "legal-notices.json"),
  );
  app.get("/healthz", async () => {
    db.prepare("SELECT 1").get();
    return { ok: true, revision: process.env.REENTRY_REVISION || null };
  });
  const latestEdition = db.prepare(`SELECT a.slug, r.title FROM articles a
    JOIN article_revisions r ON r.article_id = a.id AND r.revision = a.published_revision
    ORDER BY r.published_at DESC, a.slug LIMIT 1`);
  let homeHTML;
  app.get("/", async (req, reply) => {
    if (!homeHTML) {
      const template = await readFile(path.join(root, "index.html"), "utf8");
      const metadata = pageMetadata({
        origin,
        path: "/",
        title: homeTitle,
        description: homeDescription,
        graph: {
          "@type": "WebSite",
          "@id": origin + "/#website",
          name: "Reentry",
          url: origin + "/",
          description: homeDescription,
          inLanguage: "en",
        },
      });
      homeHTML = template
        .replace("<!-- public metadata -->", () => metadata)
        .replace("<!-- theme -->", () => assets.theme)
        .replace(
          "data-route-assets",
          () => `data-route-assets="${esc(JSON.stringify(assets.routes))}"`,
        );
    }
    const session = await app.readIdentity(req);
    const user = session.user;
    const style = user ? "style.css" : "auth.css";
    const site = req.headers["sec-fetch-site"];
    // Strict session cookies can be absent on a cross-site document navigation.
    const confirmSession = !user && (!site || site === "cross-site");
    const html = homeHTML
      .replace("<!-- page assets -->", () =>
        assets.head(style, "app.js", user ? "workspace.js" : null),
      )
      .replace(
        "data-session-attributes",
        () =>
          `data-session="${esc(JSON.stringify(session))}" data-workspace-css="${assets.url("style.css")}"${confirmSession ? " data-confirm-session" : ""}`,
      )
      .replace("<!-- initial screen -->", () =>
        user
          ? `<main class="workspace-start">${brandMark()}<p role="status">Opening workspace…</p></main>`
          : authScreen({
              registration: session.registration,
              pending: true,
              journal: journalEntrance(latestEdition.get()),
            }),
      );
    return reply
      .type("text/html; charset=utf-8")
      .header("Content-Language", "en")
      .header("Link", assets.styleHint(style))
      .header("Cache-Control", "private, no-store")
      .header("Vary", "Cookie, Sec-Fetch-Site")
      .send(html);
  });
  for (const [name, entry] of Object.entries(assets.entries)) {
    app.get("/" + name, (_req, reply) =>
      reply.header("Cache-Control", "no-cache").redirect(entry.url),
    );
  }
  app.get("/index.html", (_req, reply) => reply.redirect("/", 301));
  await app.register(serveStatic, {
    root,
    maxAge: 0,
    preCompressed: true,
    index: "index.html",
    setHeaders(reply, filename) {
      if (
        ["assets", "chunks"].some((dir) =>
          filename.startsWith(path.join(root, dir) + path.sep),
        )
      )
        reply.header("Cache-Control", "public, max-age=31536000, immutable");
      else if (
        filename.startsWith(path.join(root, "data", "terrain") + path.sep)
      )
        reply.header(
          "Cache-Control",
          "public, max-age=604800, stale-while-revalidate=86400",
        );
      else if (
        filename.startsWith(path.join(root, "people") + path.sep) ||
        /journal-tide(?:-\d+)?\.webp$/.test(filename)
      )
        reply.header("Cache-Control", "public, max-age=86400");
      else if (filename.endsWith(".woff2"))
        reply.header("Cache-Control", "public, max-age=604800");
    },
  });
  app.setErrorHandler((err, req, reply) => {
    const status = err.statusCode || 500;
    if (status >= 500)
      req.log.error(
        { err: { name: err.name, message: err.message } },
        "Request failed",
      );
    reply.code(status).send({
      error:
        status >= 500 ? "Something went wrong. Please try again." : err.message,
    });
  });
  return app;
}
