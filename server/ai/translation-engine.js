import { createHash } from "node:crypto";
import { id, fail, transaction } from "../platform/util.js";
import { reservationFor } from "./catalog.js";
import { modelPrice, readModelCatalog } from "./model-discovery.js";
import {
  preferences,
  spending,
  reserve,
  release,
  recordBatchUsage,
  finishBatchBilling,
} from "./billing.js";
import {
  translationSchema,
  makeTranslationPrompt,
  reconstructTranslation,
} from "./translation-contract.js";
import { applyDraftTranslation } from "../journal/translation-jobs.js";

const schemaInput = JSON.stringify(translationSchema);
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

// One author request owns one ledger hold. Short serial calls let the complete
// supported draft fit the provider's output cap without discarding any text.
export function createTranslationJobs({
  db,
  vault,
  generate,
  modelDiscovery,
  access,
  paused,
  stopped,
}) {
  function prepare(context) {
    if (!Array.isArray(context.segments) || !context.segments.length)
      throw fail("This draft has no text to translate.", 409);
    const chunks = [];
    let chunk = [],
      bytes = 0;
    for (const segment of context.segments) {
      const size = Buffer.byteLength(JSON.stringify(segment), "utf8");
      if (size > 6000)
        throw fail(
          "A translation passage exceeds the safe output budget.",
          409,
        );
      if (chunk.length && bytes + size > 6000) {
        chunks.push(chunk);
        chunk = [];
        bytes = 0;
      }
      chunk.push(segment);
      bytes += size;
    }
    if (chunk.length) chunks.push(chunk);
    if (chunks.length > 40)
      throw fail("This draft exceeds the translation request budget.", 409);
    return {
      chunks,
      prompts: chunks.map((segments) =>
        makeTranslationPrompt(context, segments),
      ),
    };
  }
  function budget(user, context, model) {
    const p = preferences(db, user),
      pricing = modelPrice(db, user, p.provider, model),
      plan = prepare(context),
      totals = spending(db, user);
    if (pricing.maxOutput && pricing.maxOutput < 4096)
      throw fail(
        "Choose a model supporting at least 4096 output tokens for full article translation.",
        409,
      );
    const requestInputs = plan.prompts.map((prompt) => prompt + schemaInput);
    const maximum = requestInputs.reduce(
      (total, prompt) => total + reservationFor(prompt, pricing),
      0,
    );
    if (
      maximum > p.run_limit ||
      maximum + totals.spent + totals.held > p.monthly_limit
    )
      throw fail(
        "Spending limit reached. No translation request was sent.",
        409,
      );
    return { ...plan, requestInputs, maximum };
  }
  function previewTranslation(user, context) {
    const p = access(user),
      plan = budget(user, context, p.model);
    return {
      contextHash: hash(context),
      provider: p.provider,
      model: p.model,
      maximum: plan.maximum,
      maxCost: plan.maximum,
      chunks: plan.chunks.length,
      sourceLanguage: context.sourceLanguage,
      targetLanguage: context.targetLanguage,
    };
  }
  function enqueueTranslation(user, context, requestKey, quote) {
    if (
      typeof requestKey !== "string" ||
      !requestKey ||
      requestKey.length > 100
    )
      throw fail("A translation request key is required.");
    const contextHash = hash(context),
      requestHash = hash({ context, quote });
    const previous = db
      .prepare(
        "SELECT id,status,kind,input FROM ai_jobs WHERE user_id=? AND request_key=?",
      )
      .get(user, requestKey);
    if (previous) {
      if (
        previous.kind !== "studio-translation" ||
        JSON.parse(previous.input).requestHash !== requestHash
      )
        throw fail("This request key was already used.", 409);
      return { id: previous.id, status: previous.status };
    }
    const preview = previewTranslation(user, context);
    if (
      !quote ||
      quote.contextHash !== contextHash ||
      quote.provider !== preview.provider ||
      quote.model !== preview.model ||
      quote.maximum !== preview.maximum
    )
      throw fail(
        "The draft, model or price changed. Preview its translation again.",
        409,
      );
    const job = id();
    db.prepare(
      "INSERT INTO ai_jobs(id,user_id,kind,symbol,provider,model,status,input,request_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
    ).run(
      job,
      user,
      "studio-translation",
      context.article.symbol,
      preview.provider,
      preview.model,
      "queued",
      JSON.stringify({
        ...context,
        contextHash,
        requestHash,
        approvedMaximum: preview.maximum,
        promptVersion: "studio-translation-v1",
      }),
      requestKey,
      Date.now(),
    );
    return {
      id: job,
      status: "queued",
      model: preview.model,
      maxCost: preview.maximum,
    };
  }
  function connection(job) {
    const p = preferences(db, job.user_id);
    if (
      stopped() ||
      paused() ||
      db.prepare("SELECT status FROM ai_jobs WHERE id=?").get(job.id)
        ?.status !== "running"
    )
      throw fail("Translation stopped before the next provider call.", 409);
    if (!vault.available || !p.enabled || !p.consent_at)
      throw fail("Enable AI and approve data sharing in AI settings.", 409);
    if (p.provider !== job.provider || p.model !== job.model)
      throw fail("AI settings changed. Preview this translation again.", 409);
    const credential = db
      .prepare(
        "SELECT encrypted FROM ai_credentials WHERE user_id=? AND provider=?",
      )
      .get(job.user_id, job.provider);
    if (!credential) throw fail("Provider key was removed.", 409);
    return vault.open(job.user_id, job.provider, credential.encrypted);
  }
  async function execute(job, context, signal) {
    let uncertain = false;
    try {
      if (readModelCatalog(db, job.user_id, job.provider))
        await modelDiscovery?.refresh(job.user_id, job.provider);
      connection(job);
      const article = db
        .prepare("SELECT revision FROM articles WHERE id=? AND user_id=?")
        .get(context.article.id, job.user_id);
      if (!article || article.revision !== context.article.revision)
        throw fail(
          "The draft changed or was deleted before translation ran. No AI request was sent.",
          409,
        );
      const plan = budget(job.user_id, context, job.model);
      if (plan.maximum > context.approvedMaximum)
        throw fail(
          "Model pricing changed. Preview this translation again.",
          409,
        );
      const { pricing } = reserve(
        db,
        job,
        "",
        Date.now(),
        "",
        plan.requestInputs,
      );
      const segments = [];
      for (let index = 0; index < plan.chunks.length; index++) {
        const key = connection(job);
        db.prepare(
          "UPDATE ai_jobs SET dispatched_at=COALESCE(dispatched_at,?),lease_until=? WHERE id=?",
        ).run(Date.now(), Date.now() + 300000, job.id);
        uncertain = true;
        const response = await generate({
          provider: job.provider,
          model: job.model,
          pricing,
          key,
          prompt: plan.prompts[index],
          schema: translationSchema,
          signal,
        });
        recordBatchUsage(db, job, response, pricing);
        uncertain = false;
        if (!response.complete)
          throw fail(
            "Translation response was truncated or declined. Confirmed usage was recorded.",
            409,
          );
        let parsed;
        try {
          parsed = JSON.parse(response.text);
        } catch {
          throw fail(
            "Translation returned invalid JSON. Confirmed usage was recorded.",
            409,
          );
        }
        const expected = new Set(
          plan.chunks[index].map((segment) => segment.id),
        );
        if (
          !Array.isArray(parsed.segments) ||
          parsed.segments.length !== expected.size
        )
          throw fail(
            "Translation returned an incomplete passage set. Confirmed usage was recorded.",
            409,
          );
        for (const segment of parsed.segments) {
          if (
            !expected.delete(segment.id) ||
            typeof segment.text !== "string" ||
            Buffer.byteLength(segment.text, "utf8") > 24000
          )
            throw fail(
              "Translation returned an invalid passage. Confirmed usage was recorded.",
              409,
            );
          segments.push(segment);
        }
      }
      const result = reconstructTranslation(context, { segments });
      transaction(db, () => {
        const applied = applyDraftTranslation(db, job, context, result);
        finishBatchBilling(db, job);
        db.prepare(
          "UPDATE ai_jobs SET status='completed',result=?,finished_at=?,lease_until=NULL WHERE id=? AND status='running'",
        ).run(JSON.stringify(applied), Date.now(), job.id);
      });
    } catch (error) {
      if (uncertain && error.uncertain !== false) release(db, job.id, true);
      else finishBatchBilling(db, job);
      throw error;
    }
  }
  return { previewTranslation, enqueueTranslation, execute };
}
