import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { openStore } from "../server/store.js";
import { migratePlatform } from "../server/platform/schema.js";
import { registerAIRoutes } from "../server/ai/routes.js";
import { createVault } from "../server/ai/vault.js";
import {
  createModelDiscovery,
  modelPrice,
} from "../server/ai/model-discovery.js";
import { createProviders } from "../server/ai/providers.js";
import { reserve, settle } from "../server/ai/billing.js";

const key = (name) => "fixture-provider-key-" + name;
const metadata = (
  name,
  release,
  output = ["text"],
  cost = { input: 2, output: 10, cache_read: 0.1 },
) => ({
  name,
  release_date: release,
  modalities: { input: ["text", "image"], output },
  structured_output: true,
  limit: { context: 1000000, output: 128000 },
  reasoning_options: [{ type: "effort", values: ["low", "high"] }],
  cost,
});
const providerModel = (id) => ({
  id,
  lifecycle: "active",
  capabilities: { structured_outputs: { supported: true } },
});
const geminiModel = (id, methods = ["generateContent"]) => ({
  name: "models/" + id,
  supportedGenerationMethods: methods,
});

test("saving a key discovers private, priced text models and updates them on key replacement", async (t) => {
  const db = openStore(":memory:");
  migratePlatform(db);
  for (const name of ["owner", "reader"])
    db.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(
      name,
      name,
      "hash",
      "recovery",
      1,
    );
  const app = Fastify();
  t.after(async () => {
    await app.close();
    db.close();
  });
  app.decorate("requireUser", async (req, reply) => {
    const user = req.headers["x-user"];
    if (!user) return reply.code(401).send({ error: "Login" });
    req.auth = { user_id: user, username: user };
  });
  const vault = createVault(randomBytes(32).toString("base64"));
  let metadataCalls = 0;
  const modelDiscovery = createModelDiscovery({
    db,
    vault,
    fetcher: async (target, options) => {
      const url = new URL(target);
      assert.equal(options.redirect, "error");
      assert.ok(!target.includes("fixture-provider-key"));
      if (url.hostname === "models.dev") {
        metadataCalls++;
        assert.equal(options.headers, undefined);
        return Response.json({
          openai: {
            models: {
              "gpt-6.2-sol": metadata("GPT-6.2 Sol", "2026-11-17"),
              "gpt-6.2-astra": metadata("GPT-6.2 Astra", "2026-11-18"),
              "gpt-6.2-realtime": metadata("Realtime", "2026-11-19", ["audio"]),
              "gpt-6.2-special": metadata("Image generator", "2026-11-19", [
                "image",
              ]),
            },
          },
          anthropic: {
            models: {
              "claude-fable-5-2": metadata("Claude Fable 5.2", "2026-11-09"),
              "claude-sonnet-5-5": metadata("Claude Sonnet 5.5", "2026-09-28"),
            },
          },
          google: {
            models: {
              "gemini-4-neon": metadata("Gemini 4 Neon", "2026-11-18"),
              "gemini-4-carbon": metadata("Gemini 4 Carbon", "2026-11-10"),
              "gemini-next-image": metadata(
                "Future Image",
                "2026-12-11",
                ["image"],
                { input: 1, output: 4, image_output: 42 },
              ),
              "gemini-4-image": metadata("Gemini Image", "2026-12-01", [
                "text",
                "image",
              ]),
              "gemini-4-no-prices": metadata(
                "Gemini 4 No Prices",
                "2026-11-20",
                ["text"],
                {},
              ),
            },
          },
        });
      }
      if (url.hostname === "api.openai.com") {
        const auth = options.headers.Authorization;
        if (auth === "Bearer " + key("revoked"))
          return new Response(key("revoked"), { status: 401 });
        const ids =
          auth === "Bearer " + key("replacement")
            ? ["gpt-6.2-astra"]
            : [
                "gpt-6.2-sol",
                "gpt-6.2-astra",
                "gpt-6.2-realtime",
                "gpt-6.2-special",
              ];
        return Response.json({ data: ids.map(providerModel) });
      }
      if (url.hostname === "api.anthropic.com") {
        assert.equal(options.headers["x-api-key"], key("claude"));
        return Response.json({
          data: [
            providerModel("claude-fable-5-2"),
            { ...providerModel("claude-sonnet-5-5"), lifecycle: "deprecated" },
          ],
        });
      }
      assert.equal(url.hostname, "generativelanguage.googleapis.com");
      assert.equal(options.headers["x-goog-api-key"], key("google"));
      return Response.json(
        url.searchParams.has("pageToken")
          ? {
              models: [
                geminiModel("gemini-4-neon"),
                geminiModel("gemini-next-image"),
                geminiModel("gemini-nano-banana-3"),
                geminiModel("gemini-nano-banana-2.1", ["embedContent"]),
                geminiModel("gemini-4-no-prices"),
              ],
            }
          : {
              models: [
                geminiModel("gemini-4-carbon"),
                geminiModel("gemini-4-image"),
                geminiModel("gemini-embed", ["embedContent"]),
              ],
              nextPageToken: "page-two",
            },
      );
    },
  });
  registerAIRoutes(app, {
    db,
    vault,
    modelDiscovery,
    engine: { enabled: true },
    connectors: { status: () => [] },
    isAuthor: (user) => user === "owner",
    authorName: "Owner",
  });
  const call = (user, url, method = "GET", payload) =>
    app.inject({
      url,
      method,
      headers: user ? { "x-user": user } : {},
      payload,
    });
  const connect = (user, provider, name) =>
    call(user, "/api/ai/credentials/" + provider, "PUT", { key: key(name) });
  assert.equal(
    (await call(null, "/api/intelligence?models=refresh")).statusCode,
    401,
  );
  for (const [provider, name] of [
    ["openai", "openai"],
    ["gemini", "google"],
    ["anthropic", "claude"],
  ])
    assert.equal((await connect("owner", provider, name)).statusCode, 200);
  assert.equal(metadataCalls, 1);
  const info = (await call("owner", "/api/intelligence")).json();
  {
    assert.deepEqual(
      info.imageModels.map((m) => [m.id, m.valid, m.imageOutput]),
      [
        ["gemini-next-image", true, 42],
        ["gemini-nano-banana-3", true, 30],
        ["gemini-4-image", false, undefined],
      ],
    );
    const setImage = (model, user = "owner") =>
      call(user, "/api/ai/media-preferences", "PUT", {
        model,
        runLimit: 500000,
      });
    assert.equal((await setImage("gemini-next-image")).statusCode, 200);
    assert.equal(
      (await setImage("gemini-next-image", "reader")).statusCode,
      400,
    );
    for (const id of [
      "gemini-4-image",
      "gemini-nano-banana-2.1",
      "gemini-4-neon",
      "gemini-3.1-flash-image",
    ])
      assert.equal((await setImage(id)).statusCode, 400);
    assert.equal(
      (await call("owner", "/api/intelligence")).json().imagePreferences.model,
      "gemini-next-image",
    );
    const pricing = modelPrice(db, "owner", "gemini", "gemini-next-image");
    assert.equal(pricing.imageOutput, 42);
    assert.throws(() =>
      modelPrice(db, "owner", "gemini", "gemini-next-image", pricing.expires),
    );
    const generateImage = createProviders({
      fetcher: async (url, options) => {
        assert.match(url, /gemini-next-image:generateContent$/);
        assert.deepEqual(
          JSON.parse(options.body).generationConfig.responseModalities,
          ["TEXT", "IMAGE"],
        );
        return Response.json({
          usageMetadata: {
            promptTokenCount: 2,
            candidatesTokenCount: 10,
            totalTokenCount: 12,
            candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 10 }],
          },
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  { inlineData: { mimeType: "image/png", data: "YWJj" } },
                ],
              },
            },
          ],
        });
      },
    });
    const image = await generateImage({
      provider: "gemini",
      model: pricing.id,
      pricing,
      key: key("google"),
      prompt: "Example",
    });
    assert.equal(image.usage.imageOutput, 10);
    assert.equal(image.images[0].mime, "image/png");
  }
  const idsFor = (provider) =>
    info.models
      .filter((model) => model.provider === provider)
      .map(({ id }) => id);
  assert.deepEqual(idsFor("openai"), ["gpt-6.2-astra", "gpt-6.2-sol"]);
  assert.deepEqual(idsFor("gemini"), [
    "gemini-4-no-prices",
    "gemini-4-neon",
    "gemini-4-carbon",
  ]);
  assert.deepEqual(idsFor("anthropic"), ["claude-fable-5-2"]);
  assert.equal(
    info.models.find(({ id }) => id === "gemini-4-no-prices").valid,
    false,
  );
  const settings = {
    provider: "openai",
    model: "gpt-6.2-sol",
    enabled: true,
    consent: true,
    monthlyLimit: 5000000,
    runLimit: 250000,
  };
  assert.deepEqual(
    (await call("reader", "/api/intelligence")).json().models,
    [],
  );
  assert.equal(
    (await call("reader", "/api/ai/preferences", "PUT", settings)).statusCode,
    400,
  );
  assert.equal(
    (await call("owner", "/api/ai/preferences", "PUT", settings)).statusCode,
    200,
  );

  const job = {
    id: "fixture-job",
    user_id: "owner",
    provider: "openai",
    model: "gpt-6.2-sol",
  };
  db.prepare(
    "INSERT INTO ai_jobs(id,user_id,provider,model,kind,symbol,status,input,request_key,created_at) VALUES(?,?,?,?,'research','TEST','running','{}','fixture',0)",
  ).run(job.id, job.user_id, job.provider, job.model);
  const { pricing, reserved } = reserve(db, job, "structured brief");
  assert.equal(pricing.write30m, 2.5);
  assert.ok(reserved > 8192 * 10);
  assert.equal(
    settle(
      db,
      job,
      {
        responseModel: "gpt-6.2-sol-2026-11-17",
        requestId: "fixture-response",
        usage: {
          input: 10,
          output: 2,
          cached: 10,
          write5m: 0,
          write1h: 0,
          write30m: 10,
        },
      },
      pricing,
    ),
    66,
  );

  assert.equal(
    (await connect("owner", "openai", "replacement")).statusCode,
    200,
  );
  const updated = (await call("owner", "/api/intelligence")).json();
  assert.deepEqual(
    updated.models
      .filter(({ provider }) => provider === "openai")
      .map(({ id }) => id),
    ["gpt-6.2-astra"],
  );
  assert.equal(updated.preferences.model, "gpt-6.2-sol");
  assert.equal(updated.pricesValid, false);
  assert.equal((await connect("reader", "openai", "revoked")).statusCode, 200);
  const failed = (await call("reader", "/api/intelligence")).json();
  assert.deepEqual(failed.models, []);
  assert.match(failed.modelCatalogs[0].error, /rejected the key/);
  assert.ok(!JSON.stringify(failed).includes(key("revoked")));
  await call("owner", "/api/ai/credentials/openai", "DELETE");
  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM ai_model_catalogs WHERE user_id='owner' AND provider='openai'",
      )
      .get().n,
    0,
  );
});

test("OpenAI generation uses a discovered text model, structured output and itemized token usage", async () => {
  const model = "gpt-6.2-sol";
  const generate = createProviders({
    fetcher: async (url, options) => {
      assert.equal(url, "https://api.openai.com/v1/responses");
      assert.equal(options.headers.Authorization, "Bearer " + key("openai"));
      const body = JSON.parse(options.body);
      assert.equal(body.model, model);
      assert.equal(body.store, false);
      assert.equal(body.service_tier, "default");
      assert.equal(body.max_output_tokens, 8192);
      assert.equal(body.text.format.strict, true);
      assert.equal(body.tools, undefined);
      return Response.json({
        model,
        status: "completed",
        service_tier: "default",
        output: [
          { type: "message", content: [{ type: "output_text", text: "{}" }] },
        ],
        usage: {
          input_tokens: 60,
          output_tokens: 20,
          total_tokens: 80,
          input_tokens_details: {
            cached_tokens: 10,
            cache_write_tokens: 30,
            cache_write_tokens_details: {
              ttl_30m_tokens: 20,
              ttl_12h_tokens: 10,
            },
          },
          output_tokens_details: { reasoning_tokens: 6 },
        },
      });
    },
  });
  const input = {
    provider: "openai",
    model,
    key: key("openai"),
    prompt: "brief",
  };
  await assert.rejects(generate(input), /Unsupported model/);
  const result = await generate({
    ...input,
    pricing: { id: model, provider: "openai", lowThinking: true },
  });
  assert.equal(result.text, "{}");
  assert.equal(result.complete, true);
  assert.deepEqual(result.usage, {
    input: 20,
    output: 20,
    cached: 10,
    reasoning: 6,
    write5m: 0,
    write1h: 0,
    write30m: 20,
    write12h: 10,
  });
});
