// Optional Cached Borderline Semantic Conflict Verifier:
// - Strictly opt-in: runs ONLY when an explicit verifierFn is injected OR
//   CONFLICT_VERIFIER_ENABLED=true with a configured fast-model API key.
// - Never mutates SQLite (100% safe for autodeploy read-only startup canary).
// - Enforces a strict JSON schema and fails closed on confidence < 0.80.
// - Bounded in-memory LRU cache (500 entries, 24h TTL) keyed by title fingerprint
//   and capped per refresh cycle so borderline checks cost virtually zero.

const VALID_DOMAINS = new Set([
  "interstate_war",
  "civil_war",
  "maritime_hostility",
  "armed_insurgency",
  "military_flashpoint",
  "emerging_crisis",
  "civil_unrest",
  "non_conflict",
]);

const VALID_GEO_PRECISION = new Set([
  "exact_site",
  "theater_area",
  "country_centroid",
]);

export const CONFLICT_VERIFIER_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: [
    "isArmedConflict",
    "conflictDomain",
    "isInternalUnrest",
    "geoPrecision",
    "confidence",
  ],
  properties: {
    isArmedConflict: { type: "boolean" },
    conflictDomain: {
      type: "string",
      enum: [...VALID_DOMAINS],
    },
    isInternalUnrest: { type: "boolean" },
    geoPrecision: {
      type: "string",
      enum: [...VALID_GEO_PRECISION],
    },
    confidence: { type: "number" },
  },
});

function buildPrompt({ title = "", summary = "", publisher = "", url = "" }) {
  return [
    "Classify this news dispatch strictly for an institutional geopolitical armed-conflict map.",
    "Return JSON matching the schema ONLY.",
    "Rules:",
    "- isArmedConflict=true ONLY for active kinetic warfare, airstrikes, missiles, artillery, armed insurgency, or military combat.",
    "- Domestic protests, riots, rallies, political debates, elections, ordinary crime, courts, awards, trade wars, or postal/consumer disputes MUST have isArmedConflict=false.",
    "- If it is domestic protests, riots, or street turmoil (not war), set isInternalUnrest=true and conflictDomain='civil_unrest'.",
    "- If it is a peacetime military drill or deterrence standoff without combat, set isArmedConflict=false and conflictDomain='military_flashpoint'.",
    `Publisher: ${String(publisher || "").slice(0, 80)}`,
    `Title: ${String(title || "").slice(0, 220)}`,
    `Summary: ${String(summary || "").slice(0, 260)}`,
    `URL: ${String(url || "").slice(0, 200)}`,
  ].join("\n");
}

function validateVerdictPayload(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (typeof raw.isArmedConflict !== "boolean") return null;
  if (typeof raw.isInternalUnrest !== "boolean") return null;
  if (!VALID_DOMAINS.has(raw.conflictDomain)) return null;
  const confidence = Number(raw.confidence);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return null;
  const geoPrecision = VALID_GEO_PRECISION.has(raw.geoPrecision)
    ? raw.geoPrecision
    : "country_centroid";
  return {
    isArmedConflict: raw.isArmedConflict,
    conflictDomain: raw.conflictDomain,
    isInternalUnrest: raw.isInternalUnrest,
    geoPrecision,
    confidence,
  };
}

function makeEnvAdapter({ fetcher = fetch } = {}) {
  const enabled = String(process.env.CONFLICT_VERIFIER_ENABLED || "").toLowerCase() === "true";
  if (!enabled) return null;
  const geminiKey = process.env.CONFLICT_VERIFIER_GEMINI_KEY || process.env.GEMINI_API_KEY || "";
  const openaiKey = process.env.CONFLICT_VERIFIER_OPENAI_KEY || process.env.OPENAI_API_KEY || "";
  if (geminiKey) {
    const model = process.env.CONFLICT_VERIFIER_MODEL || "gemini-2.5-flash-lite";
    return async (item) => {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const res = await fetcher(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: buildPrompt(item) }] }],
          generationConfig: {
            maxOutputTokens: 256,
            responseMimeType: "application/json",
            responseJsonSchema: CONFLICT_VERIFIER_SCHEMA,
          },
        }),
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) throw new Error(`Verifier HTTP ${res.status}`);
      const data = await res.json();
      const txt = (data?.candidates?.[0]?.content?.parts || [])
        .map((p) => p?.text || "")
        .join("");
      return JSON.parse(txt);
    };
  }
  if (openaiKey) {
    const model = process.env.CONFLICT_VERIFIER_MODEL || "gpt-4o-mini";
    return async (item) => {
      const res = await fetcher("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model,
          input: buildPrompt(item),
          store: false,
          max_output_tokens: 256,
          text: {
            format: {
              type: "json_schema",
              name: "conflict_verdict",
              strict: true,
              schema: CONFLICT_VERIFIER_SCHEMA,
            },
          },
        }),
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) throw new Error(`Verifier HTTP ${res.status}`);
      const data = await res.json();
      const txt = (data?.output || [])
        .filter((o) => o?.type === "message")
        .flatMap((o) => o.content || [])
        .filter((c) => c?.type === "output_text")
        .map((c) => c.text || "")
        .join("");
      return JSON.parse(txt);
    };
  }
  return null;
}

export function createConflictVerifier({
  verifierFn = null,
  fetcher = fetch,
  maxCacheEntries = 500,
  ttlMs = 24 * 60 * 60 * 1000,
  maxPerCycle = 8,
  minConfidence = 0.8,
} = {}) {
  const runner = typeof verifierFn === "function" ? verifierFn : makeEnvAdapter({ fetcher });
  const cache = new Map(); // fingerprint -> { result, cachedAt }

  function readCache(key) {
    if (!key) return null;
    const hit = cache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.cachedAt > ttlMs) {
      cache.delete(key);
      return null;
    }
    // Refresh LRU order
    cache.delete(key);
    cache.set(key, hit);
    return hit.result;
  }

  function writeCache(key, result) {
    if (!key) return;
    if (cache.has(key)) cache.delete(key);
    cache.set(key, { result, cachedAt: Date.now() });
    while (cache.size > maxCacheEntries) {
      const oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
  }

  function evaluateVerdict(parsed) {
    if (parsed.isInternalUnrest && parsed.confidence >= minConfidence) {
      return {
        decision: "civil_unrest",
        reason: "semantic_verifier_civil_unrest",
        conflictDomain: "civil_unrest",
        geoPrecision: parsed.geoPrecision,
        confidence: parsed.confidence,
        semanticVerified: true,
      };
    }
    if (!parsed.isArmedConflict) {
      return {
        decision: "reject",
        reason: "semantic_verifier_rejected",
        conflictDomain: parsed.conflictDomain,
        geoPrecision: parsed.geoPrecision,
        confidence: parsed.confidence,
        semanticVerified: true,
      };
    }
    if (parsed.confidence < minConfidence) {
      return {
        decision: "reject",
        reason: "semantic_verifier_low_confidence",
        conflictDomain: parsed.conflictDomain,
        geoPrecision: parsed.geoPrecision,
        confidence: parsed.confidence,
        semanticVerified: true,
      };
    }
    return {
      decision: "accept",
      reason: "semantic_verifier_confirmed",
      conflictDomain: parsed.conflictDomain,
      geoPrecision: parsed.geoPrecision,
      confidence: parsed.confidence,
      semanticVerified: true,
    };
  }

  async function verifyDispatch(item, fingerprint = "") {
    if (!runner) {
      return { decision: "passthrough", reason: "verifier_disabled", cached: false, fallback: false };
    }
    const cached = readCache(fingerprint);
    if (cached) {
      return { ...cached, cached: true };
    }
    try {
      const raw = await runner(item);
      const parsed = validateVerdictPayload(raw);
      if (!parsed) {
        return { decision: "passthrough", reason: "invalid_schema_fallback", cached: false, fallback: true };
      }
      const result = evaluateVerdict(parsed);
      writeCache(fingerprint, result);
      return { ...result, cached: false, fallback: false };
    } catch {
      return { decision: "passthrough", reason: "verifier_error_fallback", cached: false, fallback: true };
    }
  }

  return {
    isConfigured: () => Boolean(runner),
    maxPerCycle,
    verifyDispatch,
    cacheSize: () => cache.size,
  };
}
