import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { openStore } from "../server/store.js";
import { migratePlatform } from "../server/platform/schema.js";
import { transaction } from "../server/platform/util.js";
import { registerJournalRoutes } from "../server/journal/routes.js";
import { applyDraftTranslation } from "../server/journal/translation-jobs.js";

const body = "The factory improves its delivery.";
const de = {
  title: "Eine Fabrikthese",
  body: "Die Fabrik verbessert ihre Lieferung.",
  branches: [],
  sources: [],
};
async function fixture(t) {
  const db = openStore(":memory:");
  migratePlatform(db);
  for (const user of ["author", "other", "reader"])
    db.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(
      user,
      user,
      "hash",
      "hash",
      1,
    );
  const requests = [];
  const engine = {
    previewTranslation: (_user, request) => {
      requests.push(request);
      return {
        contextHash: "quote",
        provider: "gemini",
        model: "fixture",
        maximum: 100,
        sourceLanguage: request.sourceLanguage,
        targetLanguage: request.targetLanguage,
      };
    },
    enqueueTranslation: (user, request, requestKey) => {
      const id = "job-" + requests.length;
      db.prepare(
        "INSERT INTO ai_jobs(id,user_id,kind,symbol,provider,model,status,input,request_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      ).run(
        id,
        user,
        "studio-translation",
        request.article.symbol,
        "gemini",
        "fixture",
        "queued",
        JSON.stringify(request),
        requestKey,
        Date.now(),
      );
      return { id, status: "queued" };
    },
  };
  const app = Fastify();
  app.decorate("requireUser", async (req, reply) => {
    const user = req.headers.authorization;
    if (!user) return reply.code(401).send({ error: "Sign in" });
    req.auth = { user_id: user, username: user };
  });
  registerJournalRoutes(app, {
    db,
    engine,
    isAuthor: (user) => user !== "reader",
    authorName: "RNT",
  });
  await app.ready();
  const call = (url, method = "GET", payload, user = "author") =>
    app.inject({
      url,
      method,
      payload,
      headers: user ? { authorization: user } : {},
    });
  t.after(async () => {
    await app.close();
    db.close();
  });
  async function create(overrides = {}) {
    const response = await call("/api/journal", "POST", {
      symbol: "INTC",
      title: "A factory thesis",
      body,
      ...overrides,
    });
    assert.equal(response.statusCode, 200, response.body);
    const url = "/api/journal/" + response.json().id;
    return { url, draft: (await call(url)).json() };
  }
  function complete(jobId, result) {
    const job = db.prepare("SELECT * FROM ai_jobs WHERE id=?").get(jobId);
    return transaction(db, () => {
      const applied = applyDraftTranslation(
        db,
        job,
        JSON.parse(job.input),
        result,
      );
      db.prepare(
        "UPDATE ai_jobs SET status='completed',result=? WHERE id=?",
      ).run(JSON.stringify(applied), jobId);
      return applied;
    });
  }
  return { db, app, call, create, complete, requests };
}

test("translation routes extract only the owned persisted source and retries reuse the completed job", async (t) => {
  const f = await fixture(t),
    { url, draft } = await f.create();
  const preview = await f.call(url + "/translate/preview", "POST", {
    revision: draft.revision,
    lang: "en",
    body: "Unsaved hostile body",
  });
  assert.equal(preview.statusCode, 200, preview.body);
  assert.equal(f.requests[0].source.body, body);
  assert.equal(f.requests[0].targetLanguage, "de");
  const request = {
    ...preview.json(),
    lang: "en",
    revision: 1,
    requestKey: "translate-once",
  };
  const queued = await f.call(url + "/translate", "POST", request);
  assert.equal(queued.statusCode, 200, queued.body);
  const result = f.complete(queued.json().id, structuredClone(de));
  assert.equal(result.application.status, "applied");
  const saved = (await f.call(url)).json();
  assert.equal(saved.body, body);
  assert.equal(saved.translations.de.body, de.body);
  assert.equal(saved.revision, 2);
  assert.equal(
    (await f.call(url + "/translate", "POST", request)).json().id,
    queued.json().id,
  );
  assert.equal(
    (await f.call(url + "/translate", "POST", { ...request, lang: "de" }))
      .statusCode,
    409,
  );
  assert.equal(
    (
      await f.call(url + "/translate/preview", "POST", {
        revision: 1,
        lang: "en",
      })
    ).statusCode,
    409,
  );
  assert.equal(
    (await f.call(url + "/translate")).json().jobs[0].application.revision,
    2,
  );
  assert.equal(
    (await f.call(url + "/translate/" + queued.json().id)).json().result.body,
    de.body,
  );
  assert.equal(
    (
      await f.call(
        url + "/translate/" + queued.json().id,
        "GET",
        undefined,
        "other",
      )
    ).statusCode,
    404,
  );
  assert.equal(
    (await f.call(url + "/translate", "GET", undefined, "reader")).statusCode,
    403,
  );
  assert.equal(
    (await f.call(url + "/translate", "GET", undefined, null)).statusCode,
    401,
  );
  assert.equal(
    f.complete(queued.json().id, structuredClone(de)).application.revision,
    2,
  );
  assert.equal((await f.call(url)).json().revision, 2);
});

test("translation completion preserves changes made while it ran and retains a recoverable proposal", async (t) => {
  const f = await fixture(t),
    { url, draft } = await f.create();
  const queued = (
    await f.call(url + "/translate", "POST", {
      revision: 1,
      lang: "en",
      requestKey: "conflict",
    })
  ).json();
  const changed = await f.call(url, "PUT", {
    ...draft,
    title: "Changed on another device",
  });
  assert.equal(changed.statusCode, 200, changed.body);
  const result = f.complete(queued.id, structuredClone(de));
  assert.equal(result.application.status, "conflict");
  assert.equal((await f.call(url)).json().title, "Changed on another device");
  assert.deepEqual((await f.call(url)).json().translations, {});
  assert.equal(
    (await f.call(url + "/translate/" + queued.id)).json().result.body,
    de.body,
  );
});

test("German-first drafts keep English empty until translation and require both languages before publication", async (t) => {
  const f = await fixture(t),
    { url, draft } = await f.create({
      lang: "de",
      title: "",
      body: "",
      translations: { de },
    });
  assert.equal(draft.title, "");
  assert.equal(draft.body, "");
  const branch = {
    eventKey: "delivery",
    title: "",
    condition: "",
    passage: "",
    invalidation: "",
    low: 20,
    high: 30,
    currency: "USD",
    horizonDays: 90,
  };
  const german = {
    ...de,
    branches: [
      {
        eventKey: "delivery",
        title: "Lieferung",
        condition: "Die Lieferung verbessert sich",
        passage: de.body,
        invalidation: "",
      },
    ],
    sources: [{ url: "https://example.com/report", title: "Geschäftsbericht" }],
  };
  const saved = await f.call(url, "PUT", {
    ...draft,
    branches: [branch],
    sources: [{ url: "https://example.com/report", title: "" }],
    translations: { de: german },
  });
  assert.equal(saved.statusCode, 200, saved.body);
  const germanPreview = await f.call(url + "/preview", "POST", {
    ...saved.json(),
    lang: "de",
  });
  assert.equal(germanPreview.statusCode, 200, germanPreview.body);
  assert.match(germanPreview.json().html, /Die Lieferung verbessert sich/);
  assert.match(germanPreview.json().html, /Geschäftsbericht/);
  assert.deepEqual(germanPreview.json().warnings, []);

  assert.equal(
    (await f.call(url + "/publish", "POST", { revision: 2, reviewed: true }))
      .statusCode,
    400,
  );
  const preview = await f.call(url + "/translate/preview", "POST", {
    revision: 2,
    lang: "de",
  });
  assert.equal(preview.statusCode, 200, preview.body);
  assert.equal(f.requests[0].source.body, de.body);
  const queued = (
    await f.call(url + "/translate", "POST", {
      revision: 2,
      lang: "de",
      requestKey: "german-first",
    })
  ).json();
  f.complete(queued.id, {
    title: "A factory thesis",
    body,
    branches: [
      {
        eventKey: "delivery",
        title: "Delivery",
        condition: "Delivery improves",
        passage: body,
        invalidation: "",
      },
    ],
    sources: [{ url: "https://example.com/report", title: "Annual report" }],
  });
  const translated = (await f.call(url)).json();
  assert.equal(translated.body, body);
  assert.equal(translated.translations.de.body, de.body);
  assert.equal(translated.branches[0].low, 20);
  assert.equal(translated.branches[0].horizonDays, 90);
  assert.equal(
    (
      await f.call(url + "/publish", "POST", {
        revision: translated.revision,
        reviewed: true,
      })
    ).statusCode,
    200,
  );
});

test("publication rejects copied prose across locales while allowing a shared title", async (t) => {
  const f = await fixture(t);
  const { url, draft } = await f.create({
    title: "Intel",
    body: "## Demand\n\nThe **factory** improves its delivery.",
    translations: {
      de: {
        ...de,
        title: "Intel",
        body: "## Nachfrage\n\nTHE factory improves its DELIVERY!",
      },
    },
  });
  const copied = await f.call(url + "/publish", "POST", {
    revision: 1,
    reviewed: true,
  });
  assert.equal(copied.statusCode, 400);
  assert.match(copied.body, /prose is identical/);
  assert.equal(
    f.db
      .prepare("SELECT COUNT(*) n FROM article_revisions WHERE article_id=?")
      .get(draft.id).n,
    0,
  );
  const germanCopy = await f.create({
    lang: "de",
    title: "Intel",
    body: de.body,
    translations: { de: { ...de, title: "Intel" } },
  });
  assert.equal(
    (
      await f.call(germanCopy.url + "/publish", "POST", {
        revision: 1,
        reviewed: true,
      })
    ).statusCode,
    400,
  );
  const saved = await f.call(url, "PUT", {
    ...draft,
    translations: { de: { ...de, title: "Intel" } },
  });
  assert.equal(saved.statusCode, 200, saved.body);
  const valid = await f.call(url + "/publish", "POST", {
    revision: saved.json().revision,
    reviewed: true,
  });
  assert.equal(valid.statusCode, 200, valid.body);
});

test("a translation completing after draft deletion preserves the result without recreating the article", async (t) => {
  const f = await fixture(t),
    { url, draft } = await f.create();
  const queued = (
    await f.call(url + "/translate", "POST", {
      revision: 1,
      lang: "en",
      requestKey: "deleted",
    })
  ).json();
  assert.equal((await f.call(url, "DELETE", { revision: 1 })).statusCode, 200);
  const result = f.complete(queued.id, structuredClone(de));
  assert.equal(result.application.status, "conflict");
  assert.equal(
    f.db.prepare("SELECT id FROM articles WHERE id=?").get(draft.id),
    undefined,
  );
  assert.equal(
    JSON.parse(
      f.db.prepare("SELECT result FROM ai_jobs WHERE id=?").get(queued.id)
        .result,
    ).body,
    de.body,
  );
});

const englishNarration =
  "The company is reviewing its factory plan and the customers are waiting for the next delivery. This is the reason that we have kept the assumptions under review. The investment would depend on the cash that the business could generate from its operations. We should consider the costs because they are part of the decision, and their effect will be visible through the results. These figures are estimates, and they should be checked against the report before the plan is changed.";
const germanNarration =
  "Das Unternehmen prüft seinen Fabrikplan und die Kunden warten auf die nächste Lieferung. Dies ist der Grund dafür, dass wir die Annahmen weiter beobachten. Die Investition würde von den Zahlungsmitteln abhängen, die das Geschäft aus seinem Betrieb erwirtschaften könnte. Wir sollten die Kosten berücksichtigen, weil sie Teil der Entscheidung sind und ihre Wirkung in den Ergebnissen sichtbar wird. Diese Zahlen sind Schätzungen und sollten anhand des Berichts geprüft werden, bevor der Plan geändert wird. Auch die Nachfrage und die Auslastung müssen dabei berücksichtigt werden.";

test("publication catches unmistakable opposite-language narration in either locale after independent editing", async (t) => {
  const f = await fixture(t);
  const english = await f.create({
    body: englishNarration,
    translations: {
      de: {
        ...de,
        body: englishNarration.replace("factory plan", "new investment plan"),
      },
    },
  });
  const badGerman = await f.call(english.url + "/publish", "POST", {
    revision: 1,
    reviewed: true,
  });
  assert.equal(badGerman.statusCode, 400);
  assert.match(
    badGerman.body,
    /German article still contains English narration/,
  );
  const german = await f.create({
    body: germanNarration.replace("Fabrikplan", "Investitionsplan"),
    translations: { de: { ...de, body: germanNarration } },
  });
  const badEnglish = await f.call(german.url + "/publish", "POST", {
    revision: 1,
    reviewed: true,
  });
  assert.equal(badEnglish.statusCode, 400);
  assert.match(
    badEnglish.body,
    /English article still contains German narration/,
  );
});

test("publication allows real narration with multilingual quotations, citations and shared names", async (t) => {
  const f = await fixture(t);
  const article = await f.create({
    title: "Intel NVIDIA AMD",
    body:
      englishNarration +
      "\n\nIntel NVIDIA AMD ASML SAP.\n\n“" +
      germanNarration +
      "”\n\n> " +
      germanNarration +
      "\n\n[" +
      germanNarration +
      "](https://example.com/report)",
    translations: {
      de: {
        ...de,
        title: "Intel NVIDIA AMD",
        body:
          germanNarration +
          "\n\nIntel NVIDIA AMD ASML SAP.\n\n„" +
          englishNarration +
          "“\n\n> " +
          englishNarration +
          "\n\n[" +
          englishNarration +
          "](https://example.com/report)",
      },
    },
  });
  const response = await f.call(article.url + "/publish", "POST", {
    revision: 1,
    reviewed: true,
  });
  assert.equal(response.statusCode, 200, response.body);
  const short = await f.create({
    body: "The company is growing rapidly.",
    translations: {
      de: { ...de, body: "The business is expanding steadily." },
    },
  });
  assert.equal(
    (
      await f.call(short.url + "/publish", "POST", {
        revision: 1,
        reviewed: true,
      })
    ).statusCode,
    200,
  );
});

test("figure-only articles cannot disguise copied substantive labels behind different headings", async (t) => {
  const f = await fixture(t);
  const figure =
    "```reentry-media\n" +
    JSON.stringify({
      type: "chart",
      title: "The factory delivery plan",
      columns: ["Period", "Revenue"],
      rows: [["2026", 100]],
      unit: "USD million",
    }) +
    "\n```";
  const article = await f.create({
    body: "## Demand\n\n" + figure,
    translations: { de: { ...de, body: "## Nachfrage\n\n" + figure } },
  });
  const response = await f.call(article.url + "/publish", "POST", {
    revision: 1,
    reviewed: true,
  });
  assert.equal(response.statusCode, 400);
  assert.match(response.body, /prose is identical/);
});
