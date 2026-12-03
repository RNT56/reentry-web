import { audit, fail, integer, text } from "../platform/util.js";
import { extractTranslation } from "../ai/translation-contract.js";
import {
  articleTranslations,
  journalLanguage,
  saveTranslations,
  validateTranslations,
} from "./translations.js";
import { validateArticleMedia } from "./media-store.js";

export function persistedTranslationRequest(db, article, language) {
  return extractTranslation(
    {
      ...article,
      branches: JSON.parse(article.branches),
      sources: JSON.parse(article.sources),
      translations: articleTranslations(db, article.id),
    },
    journalLanguage(language),
  );
}

// Called inside the engine's completion transaction with the validated result.
// A changed or removed draft leaves the paid-for proposal available on its job.
export function applyDraftTranslation(db, job, input, result) {
  const completed = db
    .prepare(
      "SELECT result FROM ai_jobs WHERE id=? AND user_id=? AND status='completed'",
    )
    .get(job.id, job.user_id);
  if (completed?.result) return JSON.parse(completed.result);
  const article = db
    .prepare("SELECT * FROM articles WHERE id=? AND user_id=?")
    .get(input.article.id, job.user_id);
  if (!article || article.revision !== input.article.revision) {
    result.application = {
      status: "conflict",
      language: input.targetLanguage,
      reason: article
        ? "The draft changed while translation ran."
        : "The draft was deleted while translation ran.",
    };
    return result;
  }
  validateArticleMedia(db, job.user_id, result.body);
  const translations = articleTranslations(db, article.id);
  const now = Date.now();
  if (input.targetLanguage === "de") {
    saveTranslations(db, article.id, {
      ...translations,
      ...validateTranslations({ de: result }),
    });
    db.prepare(
      "UPDATE articles SET revision=revision+1,updated_at=? WHERE id=? AND user_id=? AND revision=?",
    ).run(now, article.id, job.user_id, article.revision);
  } else {
    const translatedBranches = new Map(
      result.branches.map((branch) => [branch.eventKey, branch]),
    );
    const branches = JSON.parse(article.branches).map((branch) => ({
      ...branch,
      ...translatedBranches.get(branch.eventKey),
    }));
    db.prepare(
      "UPDATE articles SET title=?,body=?,branches=?,sources=?,revision=revision+1,updated_at=? WHERE id=? AND user_id=? AND revision=?",
    ).run(
      result.title,
      result.body,
      JSON.stringify(branches),
      JSON.stringify(result.sources),
      now,
      article.id,
      job.user_id,
      article.revision,
    );
  }
  result.application = {
    status: "applied",
    language: input.targetLanguage,
    revision: article.revision + 1,
  };
  audit(db, job.user_id, "article-translated", {
    article: article.id,
    job: job.id,
    sourceLanguage: input.sourceLanguage,
    targetLanguage: input.targetLanguage,
    revision: article.revision + 1,
  });
  return result;
}

export function registerTranslationRoutes(app, { db, engine, author, owned }) {
  const jobView = (job) => {
    const input = JSON.parse(job.input);
    const result = job.result ? JSON.parse(job.result) : null;
    return {
      id: job.id,
      status: job.status,
      model: job.model,
      error: job.error,
      createdAt: job.created_at,
      sourceLanguage: input.sourceLanguage,
      targetLanguage: input.targetLanguage,
      revision: input.article.revision,
      application: result?.application || null,
      result,
    };
  };
  app.post("/api/journal/:id/translate/preview", author, async (req) => {
    const article = owned(req),
      body = req.body || {};
    if (integer(body.revision, 1, 100000) !== article.revision)
      throw fail(
        "This draft changed. Save and preview its translation again.",
        409,
      );
    return engine.previewTranslation(
      req.auth.user_id,
      persistedTranslationRequest(db, article, body.lang),
    );
  });
  app.post("/api/journal/:id/translate", author, async (req) => {
    const article = owned(req),
      body = req.body || {};
    const requestKey = text(body.requestKey, 100);
    const language = journalLanguage(body.lang);
    const previous = db
      .prepare("SELECT * FROM ai_jobs WHERE user_id=? AND request_key=?")
      .get(req.auth.user_id, requestKey);
    if (previous) {
      const input = JSON.parse(previous.input);
      if (
        previous.kind !== "studio-translation" ||
        input.article?.id !== article.id ||
        input.article.revision !== body.revision ||
        input.sourceLanguage !== language
      )
        throw fail("This request key was already used.", 409);
      return { id: previous.id, status: previous.status };
    }
    if (integer(body.revision, 1, 100000) !== article.revision)
      throw fail(
        "This draft changed. Save and preview its translation again.",
        409,
      );
    return engine.enqueueTranslation(
      req.auth.user_id,
      persistedTranslationRequest(db, article, language),
      requestKey,
      {
        contextHash: body.contextHash,
        provider: body.provider,
        model: body.model,
        maximum: body.maximum,
      },
    );
  });
  app.get("/api/journal/:id/translate", author, async (req) => {
    const article = owned(req);
    return {
      jobs: db
        .prepare(
          "SELECT * FROM ai_jobs WHERE user_id=? AND kind='studio-translation' AND json_extract(input,'$.article.id')=? ORDER BY created_at DESC,id DESC LIMIT 20",
        )
        .all(req.auth.user_id, article.id)
        .map(jobView),
    };
  });
  app.get("/api/journal/:id/translate/:job", author, async (req) => {
    const article = owned(req);
    const job = db
      .prepare(
        "SELECT * FROM ai_jobs WHERE id=? AND user_id=? AND kind='studio-translation' AND json_extract(input,'$.article.id')=?",
      )
      .get(req.params.job, req.auth.user_id, article.id);
    if (!job) throw fail("Translation not found.", 404);
    return jobView(job);
  });
}
