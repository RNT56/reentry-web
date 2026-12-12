import { resultSchema } from "./contract.js";
import { MAX_OUTPUT, models, imageModels, textProviders } from "./catalog.js";
// Errors intentionally contain no upstream body, request headers or prompt.
export class ProviderError extends Error {
  constructor(message, uncertain = true) {
    super(message);
    this.name = "ProviderError";
    this.uncertain = uncertain;
  }
}
export async function boundedJSON(response, maximum = 2 * 1024 * 1024) {
  const reader = response.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maximum) throw Error("Response limit");
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    await reader.cancel().catch(() => {});
  }
}
const count = (n) => {
  if (!Number.isSafeInteger(n) || n < 0 || n > 10000000)
    throw new ProviderError("Provider did not return valid usage.");
  return n;
};
export function geminiUsage(u) {
  if (!u) throw new ProviderError("Provider did not return usage.");
  const prompt = count(u.promptTokenCount),
    cached = count(u.cachedContentTokenCount ?? 0),
    output = count(u.candidatesTokenCount ?? 0),
    reasoning = count(u.thoughtsTokenCount ?? 0),
    tool = count(u.toolUsePromptTokenCount ?? 0);
  if (
    cached > prompt ||
    tool > 0 ||
    count(u.totalTokenCount) !== prompt + output + reasoning + tool
  )
    throw new ProviderError("Unrecognized provider token accounting.");
  return {
    input: prompt - cached,
    cached,
    output: output + reasoning,
    reasoning,
    write5m: 0,
    write1h: 0,
  };
}
export function claudeUsage(u) {
  if (!u) throw new ProviderError("Provider did not return usage.");
  const created = count(u.cache_creation_input_tokens ?? 0),
    write1h = count(u.cache_creation?.ephemeral_1h_input_tokens ?? 0),
    write5m = count(
      u.cache_creation?.ephemeral_5m_input_tokens ?? created - write1h,
    );
  if (
    created !== write5m + write1h ||
    (u.server_tool_use && Object.values(u.server_tool_use).some((v) => v !== 0))
  )
    throw new ProviderError("Unrecognized provider tool or cache charges.");
  return {
    input: count(u.input_tokens),
    output: count(u.output_tokens),
    cached: count(u.cache_read_input_tokens ?? 0),
    write5m,
    write1h,
    reasoning: count(u.output_tokens_details?.thinking_tokens ?? 0),
  };
}
export function openaiUsage(u) {
  if (!u) throw new ProviderError("Provider did not return usage.");
  const prompt = count(u.input_tokens),
    output = count(u.output_tokens),
    details = u.input_tokens_details,
    cached = count(details?.cached_tokens ?? 0),
    writes = count(details?.cache_write_tokens ?? 0),
    byLifetime = details?.cache_write_tokens_details,
    write30m = count(byLifetime?.ttl_30m_tokens ?? (byLifetime ? 0 : writes)),
    write12h = count(byLifetime?.ttl_12h_tokens ?? 0),
    reasoning = count(u.output_tokens_details?.reasoning_tokens ?? 0);
  if (
    cached + writes > prompt ||
    writes !== write30m + write12h ||
    reasoning > output ||
    count(u.total_tokens) !== prompt + output
  )
    throw new ProviderError("Unrecognized provider token accounting.");
  return {
    input: prompt - cached - writes,
    output,
    cached,
    reasoning,
    write5m: 0,
    write1h: 0,
    write30m,
    write12h,
  };
}
export function createProviders({ fetcher = fetch } = {}) {
  return async function generate({
    provider,
    model,
    key,
    prompt,
    signal,
    schema = resultSchema,
    imageConfig,
    pricing,
  }) {
    const imageModel =
      provider === "gemini" &&
      pricing?.imageOutput &&
      pricing.id === model &&
      pricing.provider === provider
        ? pricing
        : imageModels.find((m) => m.id === model && m.provider === provider);
    const reviewed = models.find(
      (m) => m.id === model && m.provider === provider,
    );
    if (
      !textProviders.includes(provider) ||
      (!reviewed &&
        !imageModel &&
        (pricing?.id !== model || pricing?.provider !== provider))
    )
      throw new ProviderError("Unsupported model or provider.", false);
    let response;
    const gemini = provider === "gemini",
      openai = provider === "openai";
    const maxOutput = pricing?.maxOutput ?? MAX_OUTPUT;
    const url = gemini
      ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
      : openai
        ? "https://api.openai.com/v1/responses"
        : "https://api.anthropic.com/v1/messages";
    const body = gemini
      ? {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: imageModel
            ? {
                maxOutputTokens: imageModel.maxOutput,
                responseModalities: ["TEXT", "IMAGE"],
                imageConfig: {
                  aspectRatio: imageConfig?.aspectRatio || "16:9",
                  ...(model !== "gemini-2.5-flash-image" && {
                    imageSize: "1K",
                  }),
                },
              }
            : {
                maxOutputTokens: maxOutput,
                ...((pricing?.lowThinking ?? !!reviewed) && {
                  thinkingConfig: { thinkingLevel: "low" },
                }),
                responseMimeType: "application/json",
                responseJsonSchema: schema,
              },
        }
      : openai
        ? {
            model,
            input: prompt,
            store: false,
            service_tier: "default",
            max_output_tokens: maxOutput,
            ...(pricing?.lowThinking && { reasoning: { effort: "low" } }),
            text: {
              format: {
                type: "json_schema",
                name: "reentry_result",
                strict: true,
                schema,
              },
            },
          }
        : {
            model,
            max_tokens: maxOutput,
            messages: [{ role: "user", content: prompt }],
            output_config: {
              format: { type: "json_schema", schema },
            },
          };
    try {
      response = await fetcher(url, {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          ...(gemini
            ? { "x-goog-api-key": key }
            : openai
              ? { Authorization: "Bearer " + key }
              : {
                  "x-api-key": key,
                  "anthropic-version": "2026-10-21",
                }),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.any([
          signal || new AbortController().signal,
          AbortSignal.timeout(90000),
        ]),
      });
    } catch {
      throw new ProviderError(
        "Provider connection ended without confirmed usage. Check your provider account before reconciling.",
      );
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      const rejected = [400, 401, 403, 404, 413, 422, 429].includes(
        response.status,
      );
      throw new ProviderError(
        response.status === 401 || response.status === 403
          ? "Provider rejected this key or model access."
          : response.status === 429
            ? "Provider rate limit or quota reached."
            : `Provider request failed (HTTP ${response.status}).`,
        !rejected,
      );
    }
    let data;
    try {
      data = await boundedJSON(
        response,
        imageModel ? 16 * 1024 * 1024 : undefined,
      );
    } catch {
      throw new ProviderError(
        "Provider response was incomplete; usage is unconfirmed.",
      );
    }
    if (openai && data.service_tier && data.service_tier !== "default")
      throw new ProviderError(
        "The provider used an unpriced service tier. Usage needs reconciliation.",
      );
    const usage = gemini
      ? geminiUsage(data.usageMetadata)
      : openai
        ? openaiUsage(data.usage)
        : claudeUsage(data.usage);
    let images;
    if (imageModel) {
      if (usage.cached)
        throw new ProviderError(
          "Unpriced image cache usage. Reconcile this request in AI settings.",
        );
      const parts = (data.candidates?.[0]?.content?.parts || []).filter(
        (p) => !p.thought && p.inlineData,
      );
      const details = data.usageMetadata?.candidatesTokensDetails || [];
      const imageTokens = details
        .filter((d) => d.modality === "IMAGE")
        .reduce((n, d) => n + count(d.tokenCount), 0);
      if ((parts.length && !imageTokens) || imageTokens > usage.output)
        throw new ProviderError(
          "Image token usage is unavailable. Reconcile this request in AI settings.",
        );
      usage.output -= imageTokens;
      usage.imageOutput = imageTokens;
      images = parts.map((p) => ({
        mime: p.inlineData.mimeType,
        data: p.inlineData.data,
      }));
    }
    return {
      usage,
      ...(imageModel ? { images } : {}),
      reportedUsage: gemini ? data.usageMetadata : data.usage,
      text: gemini
        ? (data.candidates?.[0]?.content?.parts || [])
            .filter((p) => !p.thought)
            .map((p) => p.text || "")
            .join("")
        : openai
          ? (data.output || [])
              .filter((item) => item.type === "message")
              .flatMap((item) => item.content || [])
              .filter((part) => part.type === "output_text")
              .map((part) => part.text)
              .join("")
          : (data.content || [])
              .filter((c) => c.type === "text")
              .map((c) => c.text)
              .join(""),
      complete: gemini
        ? data.candidates?.[0]?.finishReason === "STOP"
        : openai
          ? data.status === "completed"
          : data.stop_reason === "end_turn",
      requestId: String(
        gemini
          ? data.responseId || ""
          : response.headers.get(openai ? "x-request-id" : "request-id") ||
              data.id ||
              "",
      ).slice(0, 200),
      responseModel: String(data.modelVersion || data.model || model).slice(
        0,
        160,
      ),
    };
  };
}
