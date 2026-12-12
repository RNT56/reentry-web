import { fail } from "../platform/util.js";
import {
  imageModels,
  MAX_INPUT,
  MAX_OUTPUT,
  models as reviewedModels,
  priceFor,
  reservationInputRate,
  textProviders,
} from "./catalog.js";
import { boundedJSON } from "./providers.js";

const metadataURL = "https://models.dev/api.json";
const refreshInterval = 3600000;
const priceLifetime = 14 * 86400000;
const providerEndpoints = {
  gemini: "https://generativelanguage.googleapis.com/v1beta/models",
  anthropic: "https://api.anthropic.com/v1/models",
  openai: "https://api.openai.com/v1/models",
};
const metadataProvider = {
  gemini: "google",
  anthropic: "anthropic",
  openai: "openai",
};
const modelID = /^[a-z0-9][a-z0-9.-]{0,159}$/i;
const specialty =
  /(?:^|-)(?:image|imagen|video|veo|audio|tts|speech|transcribe|transcription|whisper|music|lyria|embedding|embed|moderation|realtime|live|vision-only|robotics|deep-research|search|computer-use|healthcare|cyber|safety)(?:-|$)/i;

export function readModelCatalog(db, user, provider) {
  const row = db
    .prepare("SELECT * FROM ai_model_catalogs WHERE user_id=? AND provider=?")
    .get(user, provider);
  if (!row) return row;
  // Older caches contain just the text array.
  const stored = JSON.parse(row.models);
  return {
    ...row,
    models: Array.isArray(stored) ? stored : (stored?.text ?? null),
    images: stored?.images,
  };
}

function rates(provider, cost) {
  const rate = (n) => Number.isFinite(n) && n >= 0 && n <= 10000;
  if (!rate(cost?.input) || !rate(cost?.output) || !cost.input || !cost.output)
    return null;
  const { input, output } = cost;
  const cached = rate(cost.cache_read) ? cost.cache_read : input;
  const write = rate(cost.cache_write) ? cost.cache_write : input * 1.25;
  return {
    input,
    output,
    cached,
    ...(provider === "anthropic" ? { write5m: write, write1h: input * 2 } : {}),
    ...(provider === "openai"
      ? { write30m: write, write12h: input * 2.5 }
      : {}),
  };
}

function normalizeImage(raw, metadata) {
  const id =
    typeof raw.name === "string" &&
    raw.name.match(/^models\/(gemini-[^/]+)$/)?.[1];
  if (
    !id ||
    !modelID.test(id) ||
    /-latest$/i.test(id) ||
    !Array.isArray(raw.supportedGenerationMethods) ||
    !raw.supportedGenerationMethods.includes("generateContent")
  )
    return null;
  const known = metadata[id];
  const reviewed = imageModels.find((m) => m.id === id);
  if (known?.status === "deprecated" || /deep-research/i.test(id)) return null;
  const output = known?.modalities?.output;
  if (
    !reviewed &&
    !(Array.isArray(output)
      ? output.includes("image")
      : /(?:^|-)(?:image|nano-banana)(?:-|$)/i.test(id))
  )
    return null;
  const price = rates("gemini", known?.cost);
  // Text output rates cannot stand in for image-token rates.
  const imageOutput = known?.cost?.image_output;
  return {
    id,
    provider: "gemini",
    label: String(
      reviewed?.label || known?.name || raw.displayName || id,
    ).slice(0, 160),
    releasedAt:
      Date.parse(known?.release_date || raw.createTime || reviewed?.release) ||
      0,
    maxOutput: Math.min(4096, raw.outputTokenLimit || 4096),
    pricing:
      price &&
      Number.isFinite(imageOutput) &&
      imageOutput > 0 &&
      imageOutput <= 10000 &&
      !known.cost.tiers
        ? { ...price, imageOutput, tiers: [] }
        : null,
  };
}

function normalizeModel(provider, raw, metadata, now) {
  const id =
    provider === "gemini"
      ? typeof raw.name === "string" && raw.name.match(/^models\/([^/]+)$/)?.[1]
      : raw.id;
  if (
    typeof id !== "string" ||
    !modelID.test(id) ||
    specialty.test(id) ||
    /-latest$/i.test(id)
  )
    return null;
  const known = Object.hasOwn(metadata, id) ? metadata[id] : undefined;
  const textOutput =
    Array.isArray(known?.modalities?.output) &&
    known.modalities.output.length === 1 &&
    known.modalities.output[0] === "text";
  if (
    known?.status === "deprecated" ||
    (known?.modalities?.output && !textOutput)
  )
    return null;
  if (
    (provider === "gemini" &&
      (!/^gemini-/i.test(id) ||
        !Array.isArray(raw.supportedGenerationMethods) ||
        !raw.supportedGenerationMethods.includes("generateContent") ||
        known?.structured_output !== true ||
        !textOutput)) ||
    (provider === "anthropic" &&
      ((raw.lifecycle && raw.lifecycle !== "active") ||
        (raw.capabilities?.structured_outputs?.supported !== true &&
          !(raw.capabilities == null && known?.structured_output === true)))) ||
    (provider === "openai" &&
      (known?.structured_output !== true ||
        !known.modalities?.input?.includes("text") ||
        !textOutput ||
        (raw.shutdown_date && Date.parse(raw.shutdown_date) <= now)))
  )
    return null;
  const inputLimit =
    raw.inputTokenLimit ??
    raw.max_input_tokens ??
    known?.limit?.input ??
    known?.limit?.context;
  const outputLimit =
    raw.outputTokenLimit ?? raw.max_tokens ?? known?.limit?.output;
  if (inputLimit < MAX_INPUT || outputLimit <= 0) return null;
  const price = rates(provider, known?.cost);
  const tiers = [];
  for (const tier of known?.cost?.tiers || []) {
    if (tier.tier?.type !== "context" || !Number.isSafeInteger(tier.tier.size))
      continue;
    const tierRates = rates(provider, tier);
    if (tierRates) tiers.push({ above: tier.tier.size, ...tierRates });
  }
  tiers.sort((a, b) => a.above - b.above);
  return {
    id,
    provider,
    label: String(
      known?.name || raw.display_name || raw.displayName || id,
    ).slice(0, 160),
    releasedAt:
      Date.parse(known?.release_date || raw.created_at) ||
      Number(raw.created || 0) * 1000,
    maxOutput: Math.min(MAX_OUTPUT, outputLimit || MAX_OUTPUT),
    lowThinking: !!known?.reasoning_options?.some(
      (choice) => choice.type === "effort" && choice.values?.includes("low"),
    ),
    pricing: price && { ...price, tiers },
  };
}

function connectionHeaders(provider, key) {
  switch (provider) {
    case "gemini":
      return { "x-goog-api-key": key };
    case "anthropic":
      return { "x-api-key": key, "anthropic-version": "2026-10-21" };
    default:
      return { Authorization: "Bearer " + key };
  }
}

export function createModelDiscovery({
  db,
  vault,
  fetcher = fetch,
  now = Date.now,
}) {
  const requests = new Map();
  let metadata, metadataAt, metadataRequest;

  async function getJSON(url, { headers, signal, maximum } = {}) {
    let response;
    try {
      response = await fetcher(url, { headers, signal, redirect: "error" });
      if (response.ok) return await boundedJSON(response, maximum);
      await response.body?.cancel().catch(() => {});
    } catch {
      throw Error(
        "The model list could not be reached. Try refreshing models.",
      );
    }
    if ([400, 401, 403].includes(response.status))
      throw Error(
        "The provider rejected the key or its model-list permissions.",
      );
    throw Error("The model list could not be reached. Try refreshing models.");
  }

  function getMetadata() {
    if (metadata && now() - metadataAt < refreshInterval) return metadata;
    return (metadataRequest ??= (async () => {
      try {
        const data = await getJSON(metadataURL, {
          maximum: 12 * 1024 * 1024,
          signal: AbortSignal.timeout(8000),
        });
        const sources = Object.fromEntries(
          textProviders.map((provider) => [
            provider,
            data[metadataProvider[provider]]?.models,
          ]),
        );
        if (
          Object.values(sources).some(
            (source) => !source || typeof source !== "object",
          )
        )
          throw Error("Invalid model metadata.");
        metadata = sources;
        metadataAt = now();
        return metadata;
      } catch {
        throw Error("Model capabilities and pricing could not be refreshed.");
      } finally {
        metadataRequest = null;
      }
    })());
  }

  async function list(provider, key) {
    const url = new URL(providerEndpoints[provider]);
    if (provider === "gemini") url.searchParams.set("pageSize", "100");
    if (provider === "anthropic") url.searchParams.set("limit", "100");
    const headers = connectionHeaders(provider, key);
    const signal = AbortSignal.timeout(8000);
    const rows = [];
    for (let page = 0; page < 10; page++) {
      const data = await getJSON(url.href, { headers, signal });
      const items = provider === "gemini" ? data.models : data.data;
      if (!Array.isArray(items))
        throw Error("The provider returned an invalid model list.");
      rows.push(...items.filter((item) => item && typeof item === "object"));
      const token =
        provider === "gemini"
          ? data.nextPageToken
          : data.has_more
            ? data.last_id
            : null;
      if (provider === "anthropic" && data.has_more && !token)
        throw Error("The provider returned an invalid pagination cursor.");
      if (!token) return rows;
      url.searchParams.set(
        provider === "gemini" ? "pageToken" : "after_id",
        token,
      );
    }
    throw Error("The provider model list exceeded the refresh limit.");
  }

  function refresh(user, provider, { force = false } = {}) {
    if (!textProviders.includes(provider) || !vault.available) return;
    const credential = () =>
      db
        .prepare(
          "SELECT encrypted FROM ai_credentials WHERE user_id=? AND provider=?",
        )
        .get(user, provider)?.encrypted;
    const encrypted = credential();
    if (!encrypted) return;
    const cacheKey = JSON.stringify([user, provider]);
    const pending = requests.get(cacheKey);
    if (pending?.encrypted === encrypted) return pending.promise;
    const stored = readModelCatalog(db, user, provider);
    if (
      stored &&
      (provider !== "gemini" || stored.images || stored.error) &&
      now() - stored.attempted_at <
        (force || stored.error ? 30000 : refreshInterval)
    )
      return;
    const promise = (async () => {
      let found, error;
      try {
        const key = vault.open(user, provider, encrypted);
        const [listed, sources] = await Promise.all([
          list(provider, key),
          getMetadata(),
        ]);
        const choices = new Map(),
          images = new Map();
        for (const raw of listed) {
          const image =
            provider === "gemini" && normalizeImage(raw, sources.gemini);
          if (image) {
            images.set(image.id, image);
            continue;
          }
          const model = normalizeModel(provider, raw, sources[provider], now());
          if (model) choices.set(model.id, model);
        }
        const text = [...choices.values()].sort(
          (a, b) =>
            b.releasedAt - a.releasedAt || a.label.localeCompare(b.label),
        );
        found =
          provider === "gemini"
            ? {
                text,
                images: [...images.values()].sort(
                  (a, b) =>
                    b.releasedAt - a.releasedAt ||
                    b.id.localeCompare(a.id, "en", { numeric: true }),
                ),
              }
            : text;
      } catch (issue) {
        error = issue.message;
      }
      if (credential() !== encrypted) return;
      db.prepare(
        `
        INSERT INTO ai_model_catalogs(user_id,provider,models,refreshed_at,attempted_at,error)
        VALUES(?,?,?,?,?,?)
        ON CONFLICT(user_id,provider) DO UPDATE SET
          models=COALESCE(excluded.models,ai_model_catalogs.models),
          refreshed_at=COALESCE(excluded.refreshed_at,ai_model_catalogs.refreshed_at),
          attempted_at=excluded.attempted_at,error=excluded.error
      `,
      ).run(
        user,
        provider,
        found ? JSON.stringify(found) : null,
        found ? now() : null,
        now(),
        error || null,
      );
    })().finally(() => {
      if (requests.get(cacheKey)?.promise === promise)
        requests.delete(cacheKey);
    });
    requests.set(cacheKey, { encrypted, promise });
    return promise;
  }
  async function refreshDueWatches() {
    const time = now();
    const owners = db
      .prepare(
        `
      SELECT DISTINCT c.user_id,c.provider
      FROM source_monitors s
      JOIN ai_preferences p ON p.user_id=s.user_id
      JOIN ai_model_catalogs c ON c.user_id=p.user_id AND c.provider=p.provider
      WHERE s.enabled=1 AND s.next_check<=? AND p.enabled=1 AND c.attempted_at<=?
      ORDER BY s.next_check
      LIMIT 8
    `,
      )
      .all(time, time - refreshInterval);
    await Promise.all(
      owners.map(({ user_id, provider }) => refresh(user_id, provider)),
    );
  }
  return { refresh, refreshDueWatches };
}

function catalogPrice(catalog, provider, id, now, image = false) {
  const entries = image ? catalog?.images : catalog?.models;
  const model = entries?.find((m) => m.id === id);
  const reviewed = (image ? imageModels : reviewedModels).find(
    (m) => m.id === id && m.provider === provider,
  );
  if (reviewed && (!entries || model)) {
    try {
      return {
        ...priceFor(id, now),
        ...(model && {
          label: model.label,
          maxOutput: model.maxOutput,
          lowThinking: model.lowThinking,
        }),
      };
    } catch {
      // Discovered rates can remain available after the reviewed fallback expires.
    }
  }
  const expires = catalog?.refreshed_at + priceLifetime;
  if (!model?.pricing || !(expires > now))
    throw fail(
      "Model access or current pricing is unavailable. Refresh models in AI settings.",
      409,
    );
  return {
    id,
    provider,
    label: model.label,
    maxOutput: model.maxOutput,
    lowThinking: model.lowThinking,
    ...model.pricing,
    version: new Date(catalog.refreshed_at).toISOString().slice(0, 10),
    expires,
    source: metadataURL,
  };
}

export function modelPrice(db, user, provider, id, now = Date.now()) {
  const catalog = readModelCatalog(db, user, provider);
  const image =
    provider === "gemini" &&
    (catalog?.images || imageModels).some((m) => m.id === id);
  return catalogPrice(catalog, provider, id, now, image);
}

export function accountImageModels(catalog) {
  return (catalog?.images ?? imageModels).map(({ id, label }) => {
    try {
      return {
        ...catalogPrice(catalog, "gemini", id, Date.now(), true),
        valid: true,
      };
    } catch {
      return { id, label, valid: false };
    }
  });
}

export function accountModels(
  db,
  user,
  catalogs = textProviders.map((provider) =>
    readModelCatalog(db, user, provider),
  ),
) {
  const now = Date.now();
  return catalogs.flatMap((catalog) =>
    (catalog?.models || []).map((model) => {
      const { id, provider, label, releasedAt } = model;
      try {
        const price = catalogPrice(catalog, provider, id, now);
        return {
          id,
          provider,
          label,
          releasedAt,
          input: price.input,
          output: price.output,
          inputHoldRate: reservationInputRate(price),
          maxOutput: price.maxOutput,
          valid: true,
        };
      } catch {
        return { id, provider, label, releasedAt, valid: false };
      }
    }),
  );
}
