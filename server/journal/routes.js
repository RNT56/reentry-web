import { createHash } from "node:crypto";
import { pageAssets } from "../public/page-assets.js";
import { translatedSources } from "../../src/domain/journal-translations.js";
import {
  archiveFilters,
  JOURNAL_PAGE_SIZE,
  createJournalArchive,
  saveTopics,
  topicsFor,
  validateTopics,
} from "./archive.js";
import { suggestedTopics } from "../../src/domain/journal-topics.js";
import { portfolioAssets } from "../intelligence/portfolio-sources.js";
import { registerDiscovery } from "./discovery.js";
import {
  id,
  fail,
  text,
  symbol,
  integer,
  transaction,
  audit,
} from "../platform/util.js";
import { validateBranches, validatePublicSources } from "../ai/contract.js";
import {
  createSet,
  scenarioCount,
  setView,
} from "../intelligence/scenarios.js";
import { publicDocument } from "./public.js";
import {
  formatArticle,
  articleContainsPassage,
  articlePassageAnchor,
} from "../../src/domain/article-format.js";
import {
  articleAssets,
  saveArticleAssets,
  validateArticleAssets,
} from "./assets.js";
import { writingRequest } from "../ai/writing-contract.js";
import { collectWritingContext } from "../ai/writing-context.js";
import { manuscriptGeography } from "../ai/article-geography-context.js";
import { registerMediaRoutes } from "./media-routes.js";
import { validateArticleMedia, snapshotArticleMedia } from "./media-store.js";
import {
  journalLanguage,
  articleTranslations,
  saveTranslations,
  validateTranslations,
  requireGermanTranslation,
  reconcileTranslations,
  localizeArticle,
  completeTranslation,
  validateDraftBranches,
  validateDraftSources,
  requireDistinctArticleProse,
} from "./translations.js";
import { registerTranslationRoutes } from "./translation-jobs.js";
import { requirePublicationLanguages } from "./publication-language.js";
import { editionPath } from "../../src/features/journal/edition-list.js";
import {
  articleCoverage,
  geographyFor,
  resolvedArticleGeography,
  resolvedDraftGeography,
  saveGeography,
  validateArticleCoverage,
  validateGeography,
} from "./geography.js";
import {
  globeTagsFor,
  resolvedDraftGlobe,
  resolvedEditionGlobe,
  saveGlobeTags,
  validateGlobeTags,
} from "./globe-tags.js";

function prefersMarkdown(accept = "") {
  const types = new Map(
    accept.split(",").map((range) => {
      const [type, ...parameters] = range.trim().toLowerCase().split(";");
      const quality = parameters.find((value) => value.trim().startsWith("q="));
      const weight =
        quality === undefined ? 1 : Number(quality.trim().slice(2));
      return [
        type,
        Number.isFinite(weight) && weight >= 0 && weight <= 1 ? weight : 0,
      ];
    }),
  );
  return (
    (types.get("text/markdown") || 0) >
    (types.get("text/html") ?? types.get("text/*") ?? types.get("*/*") ?? 0)
  );
}
export function registerJournalRoutes(
  app,
  {
    db,
    engine,
    isAuthor,
    authorName,
    market,
    connectors,
    globe,
    globeService,
    commons,
    origin = "http://localhost:4173",
    notifyPublicChange = () => {},
  },
) {
  const siteAssets = app.pageAssets || pageAssets();
  const languageFor = (req) =>
    journalLanguage(
      req.query?.lang ?? req.cookies?.["reentry-journal-language"],
    );
  function languageResponse(req, reply, remember = false) {
    const language = languageFor(req);
    reply.header("Vary", "Cookie").header("Content-Language", language);
    if (remember && req.query?.lang !== undefined)
      reply.setCookie?.("reentry-journal-language", language, {
        path: "/",
        sameSite: "lax",
        maxAge: 31536000,
        secure: origin.startsWith("https:"),
      });
    return language;
  }
  function redirectPreferredLanguage(req, reply, language) {
    if (req.query.lang !== undefined || language !== "de") return false;
    const destination = new URL(req.url, origin);
    destination.searchParams.set("lang", "de");
    reply
      .header("Vary", "Cookie")
      .header("Cache-Control", "private, no-store")
      .redirect(destination.pathname + destination.search, 302);
    return true;
  }
  app.addHook("onRequest", async (req, reply) => {
    if (!["GET", "HEAD"].includes(req.method)) return;
    const destination = new URL(req.url, origin);
    if (!/^\/journal(?:\/[^/]+(?:\/markdown)?)?\/$/.test(destination.pathname))
      return;
    destination.pathname = destination.pathname.slice(0, -1);
    return reply.redirect(destination.pathname + destination.search, 301);
  });
  const auth = { preHandler: app.requireUser };
  const author = {
    preHandler: async (req, reply) => {
      await app.requireUser(req, reply);
      if (reply.sent) return;
      if (!isAuthor(req.auth.username))
        throw fail("Publishing is reserved for the author.", 403);
    },
  };
  function owned(req, articleId = req.params.id) {
    const a = db
      .prepare("SELECT * FROM articles WHERE id=? AND user_id=?")
      .get(articleId, req.auth.user_id);
    if (!a) throw fail("Article not found.", 404);
    return a;
  }
  function publicLanguages(article) {
    if (article.published_revision === null) return [];
    const edition = db
      .prepare(
        "SELECT id,branches,sources FROM article_revisions WHERE article_id=? AND revision=?",
      )
      .get(article.id, article.published_revision);
    if (!edition) return [];
    const german = completeTranslation(
      articleTranslations(db, edition.id, true).de,
      JSON.parse(edition.branches),
      JSON.parse(edition.sources),
    );
    return german ? ["en", "de"] : ["en"];
  }
  registerTranslationRoutes(app, { db, engine, author, owned });
  registerMediaRoutes(app, {
    db,
    engine,
    market,
    connectors,
    globe,
    globeService,
    commons,
    author,
    owned,
  });
  const canDelete = (a) =>
    a.published_revision === null &&
    !db
      .prepare("SELECT 1 FROM article_revisions WHERE article_id=? LIMIT 1")
      .get(a.id);
  // Draft text can change independently of its publication pointer. Key expensive
  // automatic coverage inference on its exact inputs, including German-only edits.
  const inferredCoverage = new Map();
  function draftCoverage(a, assets, translations, geography) {
    if (geography) return resolvedDraftGeography(a, geography);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          a.symbol,
          a.title,
          a.body,
          assets,
          translations.de?.title,
          translations.de?.body,
        ]),
      )
      .digest("base64url");
    const cached = inferredCoverage.get(a.id);
    if (cached?.digest === digest) return cached.value;
    const value = resolvedDraftGeography({ ...a, assets, translations }, null);
    inferredCoverage.set(a.id, { digest, value });
    if (inferredCoverage.size > 200)
      inferredCoverage.delete(inferredCoverage.keys().next().value);
    return value;
  }
  function draft(a, summaryOnly = false) {
    const assets = articleAssets(db, a.id, a.symbol);
    const geography = geographyFor(db, a.id) ?? null;
    const globeTags = globeTagsFor(db, a.id) ?? null;
    const translations = articleTranslations(db, a.id);
    const resolvedGeo = draftCoverage(a, assets, translations, geography);
    const summary = {
      id: a.id,
      symbol: a.symbol,
      title: a.title,
      resolvedGeography: resolvedGeo,
      resolvedGlobe: resolvedDraftGlobe(
        { ...a, assets },
        globeTags,
        resolvedGeo,
      ),
      revision: a.revision,
      publishedRevision: a.published_revision,
      canDelete: canDelete(a),
      updatedAt: a.updated_at,
    };
    if (summaryOnly)
      return { ...summary, title: a.title || translations.de?.title || "" };
    return {
      ...summary,
      slug: a.slug,
      coverage: articleCoverage(a.symbol),
      assets,
      geography,
      globe: globeTags,
      body: a.body,
      translations,
      branches: JSON.parse(a.branches),
      sources: JSON.parse(a.sources),
      categories: topicsFor(db, a.id),
    };
  }
  function articleSubject(b, existing) {
    const coverage = validateArticleCoverage(
      b.coverage,
      existing ? articleCoverage(existing.symbol) : "asset",
    );
    if (coverage === "macro") {
      const branchesAreTelemetryOnly =
        Array.isArray(b.branches) &&
        b.branches.length > 0 &&
        b.branches.every((br) => br && typeof br.telemetryTrigger === "object" && br.telemetryTrigger !== null);
      if (
        (b.symbol !== undefined && b.symbol !== "") ||
        (b.assets !== undefined &&
          (!Array.isArray(b.assets) || b.assets.length)) ||
        (b.branches !== undefined &&
          (!Array.isArray(b.branches) ||
            (b.branches.length && !branchesAreTelemetryOnly))) ||
        (existing?.symbol &&
          (b.symbol !== "" ||
            !Array.isArray(b.assets) ||
            !Array.isArray(b.branches)))
      )
        throw fail(
          "Economic research uses no primary asset or asset scenarios.",
        );
      return { symbol: "", assets: [] };
    }
    const primary = symbol(b.symbol ?? existing?.symbol);
    return {
      symbol: primary,
      assets: validateArticleAssets(
        b.assets,
        primary,
        existing ? articleAssets(db, existing.id, existing.symbol) : [],
      ),
    };
  }
  const archive = createJournalArchive(db);
  function editionTopics(a, manual) {
    return manual.length
      ? manual
      : suggestedTopics({ ...a, sections: formatArticle(a.body).sections });
  }
  function browse(query, user, pageSize) {
    const filters = archiveFilters(query);
    const holdings =
      filters.portfolio && user
        ? new Set(
            portfolioAssets(db, user.user_id).flatMap((a) =>
              a.isin ? [a.symbol, "isin:" + a.isin] : [a.symbol],
            ),
          )
        : undefined;
    return { ...archive.search(filters, { holdings, pageSize }), authorName };
  }
  function readingResponse(reply, session, personal = false) {
    return reply
      .type("text/html; charset=utf-8")
      .header("Link", siteAssets.styleHint("journal.css"))
      .header("Vary", "Cookie, Accept")
      .header(
        "Cache-Control",
        session || personal ? "private, no-store" : "no-cache",
      )
      .header("Referrer-Policy", "same-origin");
  }
  function publicLinks(article) {
    const revision =
      article.currentRevision != null &&
      article.currentRevision !== article.revision
        ? article.revision
        : null;
    const path = editionPath(article.slug, revision, null, article.language);
    const markdown = new URL(origin + path);
    markdown.pathname += "/markdown";
    return { html: origin + path, markdown: markdown.href };
  }
  function published(slug, version, language = "en") {
    const a = db
      .prepare(
        "SELECT id,slug,published_revision FROM articles WHERE slug=? AND published_revision IS NOT NULL",
      )
      .get(slug);
    if (!a) throw fail("Published article not found.", 404);
    const revision =
      version === undefined
        ? a.published_revision
        : integer(Number(version), 1, 100000);
    const r = db
      .prepare(
        "SELECT * FROM article_revisions WHERE article_id=? AND revision=?",
      )
      .get(a.id, revision);
    if (!r) throw fail("Published edition not found.", 404);
    const raw = setView(
      db,
      db.prepare("SELECT * FROM scenario_sets WHERE id=?").get(r.set_id),
    );
    const assets = articleAssets(db, r.id, r.symbol, true);
    const resolvedGeo = resolvedArticleGeography(
      db,
      r.id,
      {
        ...r,
        assets,
      },
      true,
    );
    const resolvedGlobe = resolvedEditionGlobe(
      db,
      r.id,
      { ...r, assets },
      resolvedGeo,
    );
    // An explicit public projection. No account IDs, private job IDs, keys or prompts.
    return localizeArticle(
      {
        slug: a.slug,
        currentRevision: a.published_revision,
        categories: editionTopics(r, topicsFor(db, r.id, true)),
        symbol: r.symbol,
        coverage: articleCoverage(r.symbol),
        assets,
        geography: resolvedGeo,
        globe: resolvedGlobe,
        title: r.title,
        body: r.body,
        author: r.author,
        revision: r.revision,
        sources: JSON.parse(r.sources),
        publishedAt: r.published_at,
        scenario: {
          symbol: raw.symbol,
          title: raw.title,
          branches: raw.branches,
          createdAt: raw.createdAt,
          lastCheck: raw.lastCheck,
          observations: raw.observations,
        },
        editions: db
          .prepare(
            "SELECT id,revision,published_at,branches,sources FROM article_revisions WHERE article_id=? ORDER BY revision",
          )
          .all(a.id)
          .map(({ id, revision, published_at, branches, sources }) => ({
            revision,
            published_at,
            availableLanguages: [
              "en",
              ...(completeTranslation(
                articleTranslations(db, id, true).de,
                JSON.parse(branches),
                JSON.parse(sources),
              )
                ? ["de"]
                : []),
            ],
          })),
      },
      articleTranslations(db, r.id, true),
      language,
    );
  }
  app.get("/api/journal", author, async (req) => {
    const rows = db
      .prepare(
        "SELECT * FROM articles WHERE user_id=? ORDER BY updated_at DESC LIMIT 100",
      )
      .all(req.auth.user_id);
    if (req.query.view !== "studio")
      return { articles: rows.map((row) => draft(row)) };
    const id = req.query.draft ? text(req.query.draft, 80) : rows[0]?.id;
    const selected =
      id && (rows.find((row) => row.id === id) || owned(req, id));
    return {
      articles: rows.map((row) => draft(row, true)),
      selected: selected ? draft(selected) : null,
    };
  });
  app.post("/api/journal", author, async (req) =>
    transaction(db, () => {
      const b = req.body || {},
        user = req.auth.user_id,
        a = id(),
        now = Date.now();
      if (
        db
          .prepare("SELECT COUNT(*) AS n FROM articles WHERE user_id=?")
          .get(user).n >= 1000
      )
        throw fail("Article limit reached.");
      const translations = validateTranslations(b.translations ?? {});
      const title = text(b.title ?? "", 200, 0);
      const sourceLanguage = journalLanguage(b.lang);
      const slugTitle =
        sourceLanguage === "de"
          ? translations.de?.title || title
          : title || translations.de?.title;
      const slug =
        (slugTitle || "draft")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 80) +
        "-" +
        a.slice(0, 8);
      const subject = articleSubject(b);
      const geography = validateGeography(b.geography);
      const globeTags = validateGlobeTags(b.globe);
      const branches = validateDraftBranches(b.branches ?? []);
      const sources = validateDraftSources(b.sources ?? []);
      const body = text(b.body || "", 40000, 0);
      if (
        branches.some(
          (branch) =>
            branch.passage && !articleContainsPassage(body, branch.passage),
        )
      )
        throw fail("Each mapped passage must appear in the article.");
      validateArticleMedia(db, user, body);
      db.prepare(
        "INSERT INTO articles(id,user_id,slug,symbol,title,body,branches,sources,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      ).run(
        a,
        user,
        slug,
        subject.symbol,
        title,
        body,
        JSON.stringify(branches),
        JSON.stringify(sources),
        now,
        now,
      );
      saveArticleAssets(db, a, subject.assets);
      saveGeography(db, a, geography);
      saveGlobeTags(db, a, globeTags);
      if (translations.de) validateArticleMedia(db, user, translations.de.body);
      saveTranslations(db, a, translations);
      if (b.categories !== undefined)
        saveTopics(db, a, validateTopics(b.categories));
      return { id: a };
    }),
  );
  app.get("/api/journal/:id", author, async (req) => draft(owned(req)));
  app.post("/api/journal/:id/preview", author, async (req) => {
    const a = owned(req),
      b = req.body || {};
    const language = journalLanguage(b.lang);
    const subject = articleSubject(b, a);
    const body = text(b.body ?? a.body, 40000, 0);
    validateArticleMedia(db, req.auth.user_id, body);
    const warnings = [];
    const rawBranches = b.branches ?? JSON.parse(a.branches);
    if (!Array.isArray(rawBranches) || rawBranches.length > 12)
      throw fail("Use at most twelve scenario branches.");
    const branches = rawBranches.flatMap((branch) => {
      try {
        return language === "de"
          ? validateDraftBranches([branch])
          : validateBranches([branch]);
      } catch {
        warnings.push("An unfinished scenario was omitted from this preview.");
        return [];
      }
    });
    if (
      branches.some(
        (branch) =>
          branch.passage && !articleContainsPassage(body, branch.passage),
      )
    )
      warnings.push(
        "A mapped passage no longer matches the article. Review the scenario map before publishing.",
      );
    const rawSources = b.sources ?? JSON.parse(a.sources);
    if (!Array.isArray(rawSources) || rawSources.length > 20)
      throw fail("Use at most twenty source references.");
    const sources = rawSources.flatMap((source) => {
      try {
        return language === "de"
          ? validateDraftSources([source])
          : validatePublicSources([source]);
      } catch {
        warnings.push(
          "An unfinished source reference was omitted from this preview.",
        );
        return [];
      }
    });
    const translations =
      b.translations === undefined
        ? articleTranslations(db, a.id)
        : validateTranslations(b.translations);
    const geography =
      b.geography === undefined
        ? geographyFor(db, a.id)
        : validateGeography(b.geography);
    let article = {
      slug: a.slug,
      title: text(b.title ?? a.title, 200, 0) || "Untitled draft",
      symbol: subject.symbol,
      assets: subject.assets,
      coverage: articleCoverage(subject.symbol),
      geography: resolvedDraftGeography(
        {
          ...subject,
          title: b.title ?? a.title,
          body,
          translations,
        },
        geography,
      ),
      body,
      author: authorName,
      revision: a.revision,
      publishedAt: Date.now(),
      sources,
      editions: [],
      scenario: {
        branches: branches.map((branch) => ({
          ...branch,
          status: { status: "watching", evidence: [] },
        })),
        observations: [],
      },
    };
    article.categories = editionTopics(
      article,
      b.categories === undefined
        ? topicsFor(db, a.id)
        : validateTopics(b.categories),
    );
    if (language === "de") {
      const translated = translations.de || {
        title: "",
        body: "",
        branches: [],
        sources: [],
      };
      validateArticleMedia(db, req.auth.user_id, translated.body);
      const branches = article.scenario.branches.flatMap((branch) => {
        const item = translated.branches.find(
          (item) => item.eventKey === branch.eventKey,
        );
        if (
          !item?.title ||
          !item.condition ||
          !item.passage ||
          !articleContainsPassage(translated.body, item.passage)
        ) {
          warnings.push(
            "An unfinished German scenario was omitted from this preview.",
          );
          return [];
        }
        return [{ ...branch, ...item }];
      });
      const sourceTranslations = translatedSources(
        article.sources,
        translated.sources,
      );
      const sources = article.sources.flatMap((source, index) => {
        const item = sourceTranslations[index];
        if (!item?.title) {
          warnings.push(
            "An unfinished German source title was omitted from this preview.",
          );
          return [];
        }
        return [{ ...source, title: item.title }];
      });
      article = {
        ...article,
        title: translated.title || "Unbenannter Entwurf",
        body: translated.body,
        language,
        availableLanguages: ["en", "de"],
        sources,
        scenario: { ...article.scenario, branches },
      };
    } else article = localizeArticle(article, translations, language);
    return {
      html: publicDocument({
        assets: siteAssets,
        article,
        authorName,
        preview: true,
      }),
      warnings: [...new Set(warnings)],
    };
  });
  function writingArticle(a, b) {
    const article = { ...a, ...articleSubject(b, a) };
    const geoCtx = manuscriptGeography(db, article, b);
    const manualGlobe =
      b.globe === undefined ? globeTagsFor(db, a.id) : validateGlobeTags(b.globe);
    return {
      ...article,
      geographyContext: geoCtx,
      globeContext: resolvedDraftGlobe(article, manualGlobe, geoCtx),
    };
  }
  app.post("/api/journal/:id/assist/context", author, async (req) => {
    const a = owned(req);
    return {
      context: collectWritingContext(
        db,
        req.auth.user_id,
        writingArticle(a, req.body || {}),
        { globe },
      ),
    };
  });
  app.post("/api/journal/:id/assist/preview", author, async (req) => {
    const a = owned(req),
      b = req.body || {};
    if (b.revision !== a.revision)
      throw fail(
        "This draft changed. Reload before preparing the request.",
        409,
      );
    return engine.previewWriting(
      req.auth.user_id,
      writingRequest(b, writingArticle(a, b)),
    );
  });
  app.post("/api/journal/:id/assist", author, async (req) => {
    const a = owned(req),
      b = req.body || {};
    if (b.revision !== a.revision)
      throw fail(
        "This draft changed on another device. Reload before requesting writing help.",
        409,
      );
    return engine.enqueueWriting(
      req.auth.user_id,
      writingRequest(b, writingArticle(a, b)),
      text(b.requestKey, 100),
      b.contextHash === undefined ? undefined : text(b.contextHash, 64, 64),
    );
  });
  app.get("/api/journal/:id/assist", author, async (req) => {
    const a = owned(req);
    return {
      jobs: db
        .prepare(
          "SELECT id,status,model,error,created_at,input FROM ai_jobs WHERE user_id=? AND kind='studio-writing' AND json_extract(input,'$.article.id')=? ORDER BY created_at DESC LIMIT 20",
        )
        .all(req.auth.user_id, a.id)
        .map(({ input, ...job }) => ({
          ...job,
          task: JSON.parse(input).writing.task,
        })),
    };
  });
  app.get("/api/journal/:id/assist/:job", author, async (req) => {
    const a = owned(req);
    const job = db
      .prepare(
        "SELECT id,status,model,error,created_at,input,result FROM ai_jobs WHERE id=? AND user_id=? AND kind='studio-writing'",
      )
      .get(req.params.job, req.auth.user_id);
    if (!job) throw fail("Writing task not found.", 404);
    const input = JSON.parse(job.input);
    if (input.article.id !== a.id) throw fail("Writing task not found.", 404);
    return {
      id: job.id,
      status: job.status,
      model: job.model,
      error: job.error,
      createdAt: job.created_at,
      article: input.article,
      writing: input.writing,
      assetContext: input.assetContext || null,
      prompt: input.renderedPrompt || null,
      result: job.result ? JSON.parse(job.result) : null,
    };
  });
  app.delete("/api/journal/:id", author, async (req) =>
    transaction(db, () => {
      const a = owned(req);
      if (!canDelete(a))
        throw fail(
          "Articles with published editions cannot be deleted as drafts.",
          409,
        );
      if (integer(req.body?.revision, 1, 100000) !== a.revision)
        throw fail(
          "This draft changed on another device. Reload before deleting.",
          409,
        );
      db.prepare("DELETE FROM articles WHERE id=? AND user_id=?").run(
        a.id,
        req.auth.user_id,
      );
      audit(db, req.auth.user_id, "article-draft-deleted", { article: a.id });
      return { ok: true };
    }),
  );
  app.put("/api/journal/:id", author, async (req) =>
    transaction(db, () => {
      const a = owned(req),
        b = req.body || {},
        branches = validateDraftBranches(b.branches),
        body = text(b.body, 40000, 0),
        sources = validateDraftSources(b.sources),
        subject = articleSubject(b, a),
        geography =
          b.geography === undefined
            ? geographyFor(db, a.id)
            : validateGeography(b.geography),
        globeTags =
          b.globe === undefined
            ? globeTagsFor(db, a.id)
            : validateGlobeTags(b.globe);
      if (
        branches.some(
          (s) => s.passage && !articleContainsPassage(body, s.passage),
        )
      )
        throw fail("Each mapped passage must appear in the article.");
      validateArticleMedia(db, req.auth.user_id, body);
      const changed = db
        .prepare(
          "UPDATE articles SET symbol=?,title=?,body=?,branches=?,sources=?,revision=revision+1,updated_at=? WHERE id=? AND user_id=? AND revision=?",
        )
        .run(
          subject.symbol,
          text(b.title, 200, 0),
          body,
          JSON.stringify(branches),
          JSON.stringify(sources),
          Date.now(),
          a.id,
          req.auth.user_id,
          integer(b.revision, 1, 100000),
        );
      if (!changed.changes)
        throw fail(
          "This draft changed on another device. Reload before saving.",
          409,
        );
      saveArticleAssets(db, a.id, subject.assets);
      saveGeography(db, a.id, geography);
      saveGlobeTags(db, a.id, globeTags);
      const translations = reconcileTranslations(
        b.translations === undefined
          ? articleTranslations(db, a.id)
          : validateTranslations(b.translations),
        branches,
        sources,
      );
      if (translations.de)
        validateArticleMedia(db, req.auth.user_id, translations.de.body);
      saveTranslations(db, a.id, translations);
      if (b.categories !== undefined)
        saveTopics(db, a.id, validateTopics(b.categories));
      return draft(db.prepare("SELECT * FROM articles WHERE id=?").get(a.id));
    }),
  );
  app.post("/api/journal/:id/map", author, async (req) => {
    const a = owned(req);
    if (!a.symbol)
      throw fail("Scenario mapping requires an asset research article.");
    if (!a.body.trim()) throw fail("Write the article before mapping it.");
    db.prepare(
      "INSERT OR IGNORE INTO research_assets(user_id,symbol,name) VALUES(?,?,?)",
    ).run(
      req.auth.user_id,
      a.symbol,
      articleAssets(db, a.id, a.symbol)[0].name,
    );
    return engine.enqueue(req.auth.user_id, {
      symbol: a.symbol,
      kind: "map-article",
      article: { id: a.id, revision: a.revision, title: a.title, body: a.body },
      requestKey: text(req.body?.requestKey, 100),
    });
  });
  app.post("/api/journal/:id/publish", author, async (req) => {
    let changed;
    const result = transaction(db, () => {
      const a = owned(req);
      if (req.body?.reviewed !== true || req.body?.revision !== a.revision)
        throw fail("Review and save the latest draft before publishing.", 409);
      if (!a.title.trim() || a.body.trim().length < 20)
        throw fail(
          "Complete the English title and article text before publishing.",
        );
      let branches;
      try {
        branches = validateBranches(JSON.parse(a.branches));
        validatePublicSources(JSON.parse(a.sources));
      } catch {
        throw fail(
          "Complete the English scenario titles, conditions and source titles before publishing.",
        );
      }
      const translations = articleTranslations(db, a.id);
      requireGermanTranslation(translations, branches, JSON.parse(a.sources));
      requireDistinctArticleProse(a.body, translations.de.body);
      requirePublicationLanguages(a.body, translations.de.body);
      validateArticleMedia(db, req.auth.user_id, translations.de.body);
      if (
        branches.some(
          (b) => !b.passage || !articleContainsPassage(a.body, b.passage),
        )
      )
        throw fail(
          "Every public scenario must link to an exact article passage.",
        );
      const existing = db
        .prepare(
          "SELECT id FROM article_revisions WHERE article_id=? AND revision=?",
        )
        .get(a.id, a.revision);
      if (!existing) {
        const assets = articleAssets(db, a.id, a.symbol);
        const now = Date.now(),
          edition = id(),
          set = createSet(
            db,
            req.auth.user_id,
            a.symbol,
            a.title,
            branches,
            { kind: "published-article", slug: a.slug, revision: a.revision },
            now,
          );
        db.prepare(
          "INSERT INTO article_revisions VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        ).run(
          edition,
          a.id,
          a.revision,
          authorName,
          a.symbol,
          a.title,
          a.body,
          JSON.stringify(branches),
          a.sources,
          set,
          now,
        );
        saveArticleAssets(db, edition, assets, true);
        const frozenGeo = resolvedDraftGeography(
          {
            ...a,
            assets,
            translations,
          },
          geographyFor(db, a.id),
        );
        saveGeography(db, edition, frozenGeo, true);
        saveGlobeTags(
          db,
          edition,
          resolvedDraftGlobe({ ...a, assets }, globeTagsFor(db, a.id), frozenGeo),
          true,
        );
        snapshotArticleMedia(db, req.auth.user_id, edition, a.body);
        snapshotArticleMedia(
          db,
          req.auth.user_id,
          edition,
          translations.de.body,
        );
        saveTranslations(db, edition, translations, true);
        saveTopics(db, edition, editionTopics(a, topicsFor(db, a.id)), true);
      }
      const previousLanguages = publicLanguages(a);
      db.prepare("UPDATE articles SET published_revision=? WHERE id=?").run(
        a.revision,
        a.id,
      );
      audit(db, req.auth.user_id, "article-published", {
        article: a.id,
        revision: a.revision,
      });
      if (a.published_revision !== a.revision)
        changed = {
          slug: a.slug,
          languages: [
            ...new Set([
              ...previousLanguages,
              ...publicLanguages({ ...a, published_revision: a.revision }),
            ]),
          ],
        };
      return { url: "/journal/" + a.slug };
    });
    if (changed) notifyPublicChange(changed);
    return result;
  });
  app.put(
    "/api/journal/:id/editions/:revision/translations/de",
    author,
    async (req) => {
      let changed;
      const result = transaction(db, () => {
        const a = owned(req);
        const edition = db
          .prepare(
            "SELECT * FROM article_revisions WHERE article_id=? AND revision=?",
          )
          .get(a.id, integer(Number(req.params.revision), 1, 100000));
        if (!edition) throw fail("Published edition not found.", 404);
        const translations = validateTranslations({ de: req.body });
        requireGermanTranslation(
          translations,
          JSON.parse(edition.branches),
          JSON.parse(edition.sources),
        );
        validateArticleMedia(db, req.auth.user_id, translations.de.body);
        const existing = articleTranslations(db, edition.id, true);
        if (
          existing.de &&
          JSON.stringify(existing) !== JSON.stringify(translations)
        )
          throw fail(
            "This edition already has a German translation. Publish a new edition to revise it.",
            409,
          );
        if (!existing.de) {
          saveTranslations(db, edition.id, translations, true);
          if (a.published_revision === edition.revision)
            changed = { slug: a.slug, languages: ["en", "de"] };
          snapshotArticleMedia(
            db,
            req.auth.user_id,
            edition.id,
            translations.de.body,
          );
          audit(db, req.auth.user_id, "article-translation-added", {
            article: a.id,
            revision: edition.revision,
            language: "de",
          });
        }
        return { ok: true };
      });
      if (changed) notifyPublicChange(changed);
      return result;
    },
  );
  app.delete("/api/journal/:id/publication", author, async (req) => {
    const a = owned(req);
    const languages = publicLanguages(a);
    db.prepare("UPDATE articles SET published_revision=NULL WHERE id=?").run(
      a.id,
    );
    audit(db, req.auth.user_id, "article-unpublished", { article: a.id });
    if (languages.length) notifyPublicChange({ slug: a.slug, languages });
    return { ok: true };
  });
  app.get("/api/public/journal", async (req, reply) => {
    const lang = languageResponse(req, reply);
    const result = browse({ ...req.query, lang }, null, 100);
    return {
      ...result,
      articles: result.articles.map((article) => ({
        ...article,
        links: publicLinks(article),
      })),
    };
  });
  app.get("/api/journal-reader/archive", auth, async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return browse(
      { ...req.query, lang: languageResponse(req, reply) },
      req.auth,
      JOURNAL_PAGE_SIZE,
    );
  });
  app.get("/api/public/journal/:slug", async (req, reply) => {
    const article = published(
      req.params.slug,
      req.query.v,
      languageResponse(req, reply),
    );
    const links = publicLinks(article);
    reply.header(
      "Link",
      `<${links.html}>; rel="canonical", <${links.markdown}>; rel="alternate"; type="text/markdown"`,
    );
    return { ...article, links };
  });
  app.get("/api/public/journal/:slug/live-context", async (req, reply) => {
    const article = published(
      req.params.slug,
      req.query.v,
      languageResponse(req, reply),
    );
    reply.header("Cache-Control", "public, max-age=60, stale-while-revalidate=180");
    if (!globe) return { slug: article.slug, nodes: [], conflicts: [], exposure: null };
    const packet = globe.getGeographyPacket({
      regions: article.geography?.regions || [],
      countries: article.geography?.countries || [],
      nodes: article.globe?.nodes || [],
      theaters: article.globe?.theaters || [],
      days: 14,
      maxChars: 6000,
    });
    const exposure = article.symbol
      ? globe.getStockExposure(article.symbol)
      : null;
    return {
      slug: article.slug,
      symbol: article.symbol || null,
      asOf: packet.asOf,
      nodes: (packet.nodes || []).slice(0, 4),
      conflicts: (packet.conflicts || []).slice(0, 3),
      chokepoints: (packet.chokepoints || []).slice(0, 3),
      elevatedNodes: exposure?.elevatedNodes?.slice(0, 3) || [],
    };
  });
  app.post("/api/public/journal/:slug/fork", auth, async (req) => {
    const language = journalLanguage(
      req.body?.lang ?? req.cookies?.["reentry-journal-language"],
    );
    const a = published(req.params.slug, req.body?.revision, language),
      user = req.auth.user_id;
    if (!a.symbol || !a.scenario.branches.length)
      throw fail("This article has no asset scenario to copy.");
    let existing;
    if (req.body?.resume === true) {
      existing = db
        .prepare(
          `SELECT id,provenance FROM scenario_sets WHERE user_id=?
        AND json_extract(provenance,'$.kind')='public-fork'
        AND json_extract(provenance,'$.slug')=? AND json_extract(provenance,'$.revision')=?
        AND COALESCE(json_extract(provenance,'$.language'),'en')=?
        ORDER BY created_at DESC LIMIT 1`,
        )
        .get(user, a.slug, a.revision, language);
      if (existing && Array.isArray(JSON.parse(existing.provenance).passages))
        return { id: existing.id };
    }
    if (!existing && scenarioCount(db, user) >= 500)
      throw fail("Scenario limit reached.");
    const branches = validateBranches(a.scenario.branches);
    const formatted = formatArticle(a.body);
    const provenance = {
      kind: "public-fork",
      slug: a.slug,
      revision: a.revision,
      author: a.author,
      ...(language === "de" ? { language } : {}),
      sources: a.sources,
      passages: branches.map((branch) => ({
        key: branch.eventKey,
        anchor: articlePassageAnchor(a.body, branch.passage, formatted),
      })),
    };
    if (existing) {
      db.prepare(
        "UPDATE scenario_sets SET provenance=? WHERE id=? AND user_id=?",
      ).run(JSON.stringify(provenance), existing.id, user);
      return { id: existing.id };
    }
    return { id: createSet(db, user, a.symbol, a.title, branches, provenance) };
  });
  registerDiscovery(app, {
    origin,
    authorName,
    published,
    archive,
  });
  app.get("/journal", async (req, reply) => {
    const language = languageResponse(req, reply, true);
    if (redirectPreferredLanguage(req, reply, language)) return reply;
    const user = await app.readSession?.(req);
    const result = browse(
      { ...req.query, lang: language },
      user,
      JOURNAL_PAGE_SIZE,
    );
    const availableLanguages = [language];
    const alternateLanguage = language === "de" ? "en" : "de";
    try {
      const alternate = browse(
        { ...req.query, lang: alternateLanguage },
        user,
        JOURNAL_PAGE_SIZE,
      );
      if (alternate.total) availableLanguages.push(alternateLanguage);
    } catch (error) {
      if (error.statusCode !== 404) throw error;
    }
    const { q, category, symbol, portfolio, sort, page, region, country } =
      result.filters;
    return readingResponse(reply, user, portfolio).send(
      publicDocument({
        assets: siteAssets,
        archive: { ...result, availableLanguages },
        articles: result.articles,
        authorName,
        origin,
        signedIn: !!user,
        filtered: !!(
          q ||
          (category && !result.total) ||
          symbol ||
          region ||
          country ||
          portfolio ||
          sort !== "relevance"
        ),
        page,
      }),
    );
  });
  app.get("/journal/:slug", async (req, reply) => {
    const language = languageResponse(req, reply, true);
    const user = await app.readSession?.(req);
    let article;
    try {
      article = published(req.params.slug, req.query.v, language);
    } catch (error) {
      if (error.statusCode !== 404) throw error;
      let english;
      if (language === "de") {
        try {
          english = published(req.params.slug, req.query.v, "en");
        } catch (fallbackError) {
          if (fallbackError.statusCode !== 404) throw fallbackError;
        }
      }
      if (english && req.query.lang === undefined) article = english;
      else {
        const englishQuery = new URLSearchParams({ lang: "en" });
        if (req.query.v !== undefined) englishQuery.set("v", req.query.v);
        if (req.query.from !== undefined)
          englishQuery.set("from", req.query.from);
        return readingResponse(reply, user)
          .code(404)
          .send(
            publicDocument({
              assets: siteAssets,
              authorName,
              language,
              readingError: {
                title: english
                  ? "German translation unavailable"
                  : "Edition unavailable",
                message: english
                  ? "This edition is currently available in English."
                  : "The requested edition could not be found.",
                englishURL: english
                  ? "/journal/" +
                    encodeURIComponent(req.params.slug) +
                    "?" +
                    englishQuery
                  : undefined,
              },
            }),
          );
      }
    }
    if (redirectPreferredLanguage(req, reply, article.language)) return reply;
    if (prefersMarkdown(req.headers.accept)) {
      const markdown = new URL(publicLinks(article).markdown);
      if (req.query.v !== undefined)
        markdown.searchParams.set("v", article.revision);
      return reply
        .header("Vary", "Cookie, Accept")
        .header("Cache-Control", "private, no-store")
        .redirect(markdown.href, 303);
    }
    reply.header("Content-Language", article.language);
    const imageDimensions = /"type"\s*:\s*"image"/.test(article.body)
      ? Object.fromEntries(
          db
            .prepare(
              "SELECT m.id,m.width,m.height FROM journal_media m JOIN article_revision_media rm ON rm.media_id=m.id JOIN article_revisions r ON r.id=rm.revision_id JOIN articles a ON a.id=r.article_id WHERE a.slug=? AND r.revision=? AND a.published_revision IS NOT NULL",
            )
            .all(article.slug, article.revision)
            .map(({ id, width, height }) => [id, { width, height }]),
        )
      : undefined;
    return readingResponse(reply, user).send(
      publicDocument({
        assets: siteAssets,
        article,
        imageDimensions,
        authorName,
        origin,
        preserveLanguagePreference: language !== article.language,
        signedIn: !!user,
        related: archive.related(article),
        ...archive.readingPosition(article),
        returnTo: req.query.from,
      }),
    );
  });
}
