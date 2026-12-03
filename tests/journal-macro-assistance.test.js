import { manuscriptGeography } from "../server/ai/article-geography-context.js";
import { saveGeography } from "../server/journal/geography.js";
import { registerJournalRoutes } from "../server/journal/routes.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import sharp from "sharp";
import { openStore } from "../server/store.js";
import { migratePlatform } from "../server/platform/schema.js";
import { collectWritingContext } from "../server/ai/writing-context.js";
import {
  writingRequest,
  makeWritingPrompt,
} from "../server/ai/writing-contract.js";
import { prepareMedia } from "../server/ai/media-contract.js";
import { persistedTranslationRequest } from "../server/journal/translation-jobs.js";
import { reconstructTranslation } from "../server/ai/translation-contract.js";
import { registerMediaRoutes } from "../server/journal/media-routes.js";

function fixture(t) {
  const db = openStore(":memory:");
  migratePlatform(db);
  t.after(() => db.close());
  db.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(
    "author",
    "author",
    "test",
    "test",
    1,
  );
  const article = {
    id: "macro",
    user_id: "author",
    revision: 1,
    symbol: "",
    title: "Economic outlook",
    body: "Economic conditions depend on demand and interest rates.",
    branches: "[]",
    sources: "[]",
  };
  db.prepare(
    "INSERT INTO articles(id,user_id,slug,symbol,title,body,branches,sources,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
  ).run(
    article.id,
    article.user_id,
    "economic-outlook",
    article.symbol,
    article.title,
    article.body,
    article.branches,
    article.sources,
    1,
    1,
  );
  return { db, article };
}

test("economic manuscripts support writing, manual-data visuals and translation without an asset lookup", (t) => {
  const { db, article } = fixture(t);
  // The legacy representation omits assets. It must not query an empty ticker.
  const context = collectWritingContext(
    {
      prepare() {
        throw Error("No asset query expected");
      },
    },
    "author",
    article,
  );
  assert.deepEqual(context.assets, []);
  const writing = writingRequest(
    { task: "custom", prompt: "Clarify the economic mechanism." },
    article,
  );
  assert.equal(writing.article.symbol, "");
  assert.equal(writing.article.coverage, "macro");
  assert.match(
    makeWritingPrompt({ article: writing.article, writing }),
    /without a primary asset/,
  );
  const diagram = prepareMedia(db, "author", article, {
    revision: 1,
    task: "diagram",
    symbol: "",
    assets: [],
  });
  assert.equal(diagram.article.symbol, "");
  assert.deepEqual(diagram.context.assets, []);
  assert.match(diagram.renderedPrompt, /Economic conditions/);
  const chart = prepareMedia(db, "author", article, {
    revision: 1,
    task: "chart",
    assets: [],
    dataset: {
      type: "chart",
      title: "Rates",
      columns: ["Year", "Rate"],
      rows: [["2025", 3]],
      unit: "%",
      sources: [],
    },
  });
  assert.deepEqual(chart.dataset.rows, [["2025", 3]]);
  assert.throws(
    () =>
      prepareMedia(db, "author", article, {
        revision: 1,
        task: "diagram",
        assets: [{ symbol: "INTC" }],
      }),
    /Choose a primary asset/,
  );
  assert.throws(
    () =>
      prepareMedia(db, "author", article, {
        revision: 1,
        task: "diagram",
        symbol: false,
        assets: [],
      }),
    /Invalid asset symbol/,
  );
  const translation = persistedTranslationRequest(db, article, "en");
  assert.equal(translation.article.symbol, "");
  const translated = reconstructTranslation(translation, {
    segments: translation.segments.map((segment) => ({
      ...segment,
      text: segment.text.replaceAll("Economic", "Wirtschaftliche"),
    })),
  });
  assert.deepEqual(translated.branches, []);
  assert.match(translated.body, /Wirtschaftliche conditions/);
});

test("economic media blocks asset-data fetches before market or connector calls and accepts illustrations", async (t) => {
  const { db, article } = fixture(t);
  const bytes = await sharp({
    create: { width: 2, height: 2, channels: 3, background: "#203020" },
  })
    .png()
    .toBuffer();
  const app = Fastify();
  t.after(() => app.close());
  let paidCalls = 0,
    dataCalls = 0;
  const authenticate = async (req) => {
    req.auth = { user_id: "author" };
  };
  app.decorate("requireUser", authenticate);
  registerMediaRoutes(app, {
    db,
    author: { preHandler: authenticate },
    owned: () => article,
    engine: {
      previewMedia: () => {
        paidCalls++;
      },
    },
    market: {
      history: () => {
        dataCalls++;
        throw Error("Unexpected market request");
      },
    },
    connectors: {},
    commons: {
      download: async () => ({
        item: {
          title: "Economic illustration",
          source: "https://example.com/image",
          credit: "Fixture",
          license: "CC0",
        },
        bytes,
      }),
    },
  });
  for (const action of ["prices", "sources"]) {
    const response = await app.inject({
      method: "POST",
      url: "/api/journal/macro/media/" + action,
      payload: { symbol: "", assets: [], refresh: true },
    });
    assert.equal(response.statusCode, 400, response.body);
    assert.match(response.body, /Link a real article asset/);
  }
  assert.equal(dataCalls, 0);
  assert.equal(paidCalls, 0);
  const uploaded = await app.inject({
    method: "POST",
    url: "/api/journal/media/upload",
    payload: {
      name: "Economic illustration",
      symbol: "",
      data: bytes.toString("base64"),
    },
  });
  assert.equal(uploaded.statusCode, 200, uploaded.body);
  assert.equal(uploaded.json().symbol, "");
  const commons = await app.inject({
    method: "POST",
    url: "/api/journal/media/commons",
    payload: { pageId: 1, symbol: "" },
  });
  assert.equal(commons.statusCode, 200, commons.body);
  assert.equal(commons.json().symbol, "");
  const invalid = await app.inject({
    method: "POST",
    url: "/api/journal/media/upload",
    payload: { symbol: "invalid symbol", data: bytes.toString("base64") },
  });
  assert.equal(invalid.statusCode, 400, invalid.body);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM journal_media").get().n, 2);
});

test("assistance geography respects manual, empty and automatic bilingual manuscript scope", (t) => {
  const { db, article } = fixture(t);
  saveGeography(db, article.id, { countries: ["GB"], regions: ["europe"] });
  const saved = manuscriptGeography(db, article);
  assert.equal(saved.source, "manual");
  assert.deepEqual(saved.countries, ["GB"]);
  const empty = manuscriptGeography(db, article, {
    geography: { regions: [], countries: [] },
    title: "United States economic outlook",
  });
  assert.equal(empty.source, "manual");
  assert.deepEqual(empty.countries, []);
  assert.deepEqual(empty.regions, []);
  const automatic = manuscriptGeography(db, article, {
    geography: null,
    language: "de",
    title: "Frankreichs Wirtschaft",
    body: "Die Nachfrage bleibt ein wichtiger Faktor für Frankreichs Wirtschaft.",
    manuscript: {
      title: "Brazil economic outlook",
      body: "Brazil economic growth depends on domestic demand.",
      translations: {
        de: {
          title: "Frankreichs Wirtschaft",
          body: "Die Nachfrage bleibt ein wichtiger Faktor für Frankreichs Wirtschaft.",
        },
      },
    },
  });
  assert.equal(automatic.source, "inferred");
  assert.deepEqual(automatic.countries, ["BR", "FR"]);
  assert.match(automatic.epistemic, /not verified evidence/);
  const request = writingRequest(
    { task: "custom", prompt: "Explain the mechanism." },
    { ...article, geographyContext: automatic },
  );
  const context = collectWritingContext(db, "author", request.article);
  assert.deepEqual(context.geography, automatic);
  assert.match(
    makeWritingPrompt({
      article: request.article,
      writing: request,
      assetContext: context,
    }),
    /Inferred coverage is a suggestion, not factual evidence/,
  );
});

test("writing and visual preview and job paths receive the same current geographic scope", async (t) => {
  const { db, article } = fixture(t);
  const app = Fastify();
  t.after(() => app.close());
  app.decorate("requireUser", async (req) => {
    req.auth = { user_id: "author", username: "author" };
  });
  const inputs = [];
  registerJournalRoutes(app, {
    db,
    authorName: "RNT",
    isAuthor: () => true,
    engine: {
      previewWriting: (_user, request) => {
        inputs.push(request.article);
        return { article: request.article };
      },
      enqueueWriting: (_user, request) => {
        inputs.push(request.article);
        return { id: "writing-proposal" };
      },
      previewMedia: (user, current, value) => {
        const input = prepareMedia(db, user, current, value);
        inputs.push(input.article);
        return { article: input.article };
      },
      enqueueMedia: (user, current, value) => {
        const input = prepareMedia(db, user, current, value);
        inputs.push(input.article);
        return { id: "visual-proposal" };
      },
    },
  });
  const payload = {
    revision: article.revision,
    task: "custom",
    prompt: "Explain the economic mechanism.",
    symbol: "",
    assets: [],
    coverage: "macro",
    geography: null,
    language: "de",
    title: "Frankreichs Wirtschaft",
    body: "Die Nachfrage bleibt ein wichtiger Faktor für Frankreichs Wirtschaft.",
    manuscript: {
      title: "Brazil economic outlook",
      body: "Brazil economic growth depends on domestic demand.",
      translations: {
        de: {
          title: "Frankreichs Wirtschaft",
          body: "Die Nachfrage bleibt ein wichtiger Faktor für Frankreichs Wirtschaft.",
        },
      },
    },
    requestKey: "geography-quote",
    branches: [],
    sources: [],
  };
  for (const suffix of [
    "assist/preview",
    "assist",
    "media/ai/preview",
    "media/ai",
  ]) {
    const response = await app.inject({
      method: "POST",
      url: "/api/journal/macro/" + suffix,
      payload: {
        ...payload,
        task: suffix.startsWith("media") ? "diagram" : "custom",
      },
    });
    assert.equal(response.statusCode, 200, response.body);
  }
  assert.equal(inputs.length, 4);
  for (const input of inputs) {
    assert.equal(input.symbol, "");
    assert.deepEqual(input.geographyContext.countries, ["BR", "FR"]);
    assert.equal(input.geographyContext.source, "inferred");
  }
  assert.deepEqual(inputs[0].geographyContext, inputs[2].geographyContext);
});
