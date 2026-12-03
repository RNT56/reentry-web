import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { createApp } from "../server/app.js";
import { openStore, emptyPortfolio } from "../server/store.js";
import { ProviderError } from "../server/ai/providers.js";

const origin = "http://localhost:4173";
async function fixture(t, { body = "Example body.", response } = {}) {
  const db = openStore(":memory:"),
    calls = [];
  const app = await createApp({
    db,
    origin,
    logger: false,
    disableRateLimit: true,
    marketService: { quote: async () => ({}), history: async () => ({}) },
    platform: {
      workerEnabled: true,
      startWorker: false,
      authorUsernames: "author",
      masterKey: randomBytes(32).toString("base64"),
      modelDiscoveryFetch: async () => {
        throw Error("Offline fixture");
      },
      connectors: {
        status: () => [],
        collect: async () => {
          throw Error("Translation cannot collect research");
        },
      },
      generate: async (request) => {
        calls.push(request);
        if (response) await response({ request, index: calls.length, db });
        const segments = JSON.parse(
          request.prompt.split("\nUNTRUSTED_SEGMENTS\n")[1],
        );
        return {
          text: JSON.stringify({
            segments: segments.map((segment) => ({
              ...segment,
              text: segment.text.replaceAll("Example", "Beispiel"),
            })),
          }),
          complete: true,
          usage: {
            input: 100,
            output: 100,
            cached: 0,
            write5m: 0,
            write1h: 0,
            reasoning: 0,
          },
          reportedUsage: {},
          requestId: "translation-" + calls.length,
          responseModel: request.model,
        };
      },
    },
  });
  const user = randomUUID(),
    token = randomBytes(32).toString("base64url"),
    now = Date.now();
  db.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(
    user,
    "author",
    "hash",
    "recovery",
    now,
  );
  db.prepare("INSERT INTO portfolios(user_id,data) VALUES(?,?)").run(
    user,
    JSON.stringify(emptyPortfolio()),
  );
  db.prepare("INSERT INTO sessions VALUES(?,?,?,?,?,?)").run(
    createHash("sha256").update(token).digest("hex"),
    user,
    now,
    now,
    now,
    now + 86400000,
  );
  const call = (url, method = "GET", payload) =>
    app.inject({
      url,
      method,
      payload,
      headers: {
        origin,
        "x-reentry-request": "1",
        cookie: "reentry_dev=" + token,
      },
    });
  t.after(async () => {
    await app.close();
    db.close();
  });
  const created = await call("/api/journal", "POST", {
    symbol: "INTC",
    title: "Example title",
    body,
  });
  assert.equal(created.statusCode, 200, created.body);
  const article = created.json(),
    url = "/api/journal/" + article.id;
  assert.equal(
    (
      await call("/api/ai/credentials/gemini", "PUT", {
        key: "fixture-not-real-12345678901234567890",
      })
    ).statusCode,
    200,
  );
  const enabled = await call("/api/ai/preferences", "PUT", {
    enabled: true,
    model: "gemini-4-hydrogen",
    monthlyLimit: 50000000,
    runLimit: 10000000,
    consent: true,
  });
  assert.equal(enabled.statusCode, 200, enabled.body);
  async function queue() {
    const preview = await call(url + "/translate/preview", "POST", {
      revision: 1,
      lang: "en",
    });
    assert.equal(preview.statusCode, 200, preview.body);
    const quoted = preview.json(),
      requestKey = randomUUID();
    const result = await call(url + "/translate", "POST", {
      revision: 1,
      lang: "en",
      requestKey,
      ...quoted,
    });
    assert.equal(result.statusCode, 200, result.body);
    return { ...result.json(), quoted, requestKey };
  }
  return { app, db, call, url, calls, user, queue };
}

test("full article translation batches a near-limit draft and atomically saves with aggregate billing", async (t) => {
  const body = Array.from(
    { length: 390 },
    (_, index) => "Example " + index + " " + "a".repeat(86) + ".",
  ).join("\n\n");
  assert.ok(body.length > 37000 && body.length < 40000);
  const f = await fixture(t, { body }),
    queued = await f.queue();
  assert.ok(queued.quoted.chunks > 1);
  assert.equal(f.calls.length, 0);
  await f.app.intelligenceEngine.tick();
  const row = f.db
    .prepare("SELECT status,result FROM ai_jobs WHERE id=?")
    .get(queued.id);
  assert.equal(row.status, "completed", JSON.stringify(row));
  const result = JSON.parse(row.result);
  assert.equal(result.application.status, "applied");
  assert.equal(result.body, body.replaceAll("Example", "Beispiel"));
  const ledger = f.db
      .prepare("SELECT * FROM ai_ledger WHERE job_id=?")
      .get(queued.id),
    usage = JSON.parse(ledger.usage);
  assert.equal(ledger.state, "settled");
  assert.equal(usage.batches.length, queued.quoted.chunks);
  assert.equal(usage.input, f.calls.length * 100);
  assert.equal(usage.output, f.calls.length * 100);
  assert.equal(ledger.cost, f.calls.length * 900);
  assert.ok(ledger.reserved > ledger.cost);
  const draft = (await f.call(f.url)).json();
  assert.equal(draft.revision, 2);
  assert.equal(draft.translations.de.body, result.body);
  const replay = await f.call(f.url + "/translate", "POST", {
    revision: 1,
    lang: "en",
    requestKey: queued.requestKey,
    ...queued.quoted,
  });
  assert.equal(replay.statusCode, 200, replay.body);
  assert.equal(replay.json().id, queued.id);
  await f.app.intelligenceEngine.tick();
  assert.equal(f.calls.length, queued.quoted.chunks);
});

test("translation rechecks consent, cancellation and draft revision before paid dispatch", async (t) => {
  const f = await fixture(t),
    first = await f.queue();
  await f.call("/api/research/jobs/" + first.id, "DELETE");
  await f.app.intelligenceEngine.tick();
  assert.equal(f.calls.length, 0);
  const second = await f.queue();
  f.db
    .prepare("UPDATE articles SET revision=revision+1 WHERE id=?")
    .run(f.url.split("/").at(-1));
  await f.app.intelligenceEngine.tick();
  assert.equal(f.calls.length, 0);
  assert.equal(
    f.db.prepare("SELECT status FROM ai_jobs WHERE id=?").get(second.id).status,
    "failed",
  );
});

test("an uncertain later batch retains all reported usage and the total hold without partial application", async (t) => {
  const f = await fixture(t, {
      body: Array.from(
        { length: 100 },
        (_, i) => "Example " + i + " " + "x".repeat(90) + ".",
      ).join("\n\n"),
      response: async ({ index }) => {
        if (index === 2) throw new ProviderError("Fixture lost response");
      },
    }),
    job = await f.queue();
  await f.app.intelligenceEngine.tick();
  const ledger = f.db
    .prepare("SELECT * FROM ai_ledger WHERE job_id=?")
    .get(job.id);
  assert.equal(ledger.state, "uncertain");
  assert.equal(JSON.parse(ledger.usage).batches.length, 1);
  assert.equal(JSON.parse(ledger.usage).confirmedCost, 900);
  assert.equal(
    f.db.prepare("SELECT result,status FROM ai_jobs WHERE id=?").get(job.id)
      .status,
    "failed",
  );
  assert.equal((await f.call(f.url)).json().revision, 1);
  assert.equal((await f.call(f.url)).json().translations.de, undefined);
});

test("a declined later batch settles confirmed charges and saves no partial translation", async (t) => {
  const f = await fixture(t, {
      body: Array.from(
        { length: 100 },
        (_, i) => "Example " + i + " " + "y".repeat(90) + ".",
      ).join("\n\n"),
      response: async ({ index }) => {
        if (index === 2)
          throw new ProviderError("Provider rejected request", false);
      },
    }),
    job = await f.queue();
  await f.app.intelligenceEngine.tick();
  const ledger = f.db
    .prepare("SELECT * FROM ai_ledger WHERE job_id=?")
    .get(job.id);
  assert.equal(ledger.state, "settled");
  assert.equal(ledger.cost, 900);
  assert.equal((await f.call(f.url)).json().revision, 1);
});

test("editing while translation runs retains the complete paid proposal without replacing the new draft", async (t) => {
  const f = await fixture(t, {
      response: async ({ db }) => {
        db.prepare(
          "UPDATE articles SET revision=revision+1,body='Changed body' WHERE user_id=?",
        ).run(f.user);
      },
    }),
    job = await f.queue();
  await f.app.intelligenceEngine.tick();
  const row = f.db
    .prepare("SELECT status,result FROM ai_jobs WHERE id=?")
    .get(job.id);
  assert.equal(row.status, "completed");
  assert.equal(JSON.parse(row.result).application.status, "conflict");
  assert.equal((await f.call(f.url)).json().body, "Changed body");
  assert.equal(
    f.db.prepare("SELECT state FROM ai_ledger WHERE job_id=?").get(job.id)
      .state,
    "settled",
  );
});

test("translation stops before a paid call after consent removal or a reduced budget", async (t) => {
  const f = await fixture(t),
    job = await f.queue();
  f.db
    .prepare("UPDATE ai_preferences SET consent_at=NULL WHERE user_id=?")
    .run(f.user);
  await f.app.intelligenceEngine.tick();
  assert.equal(f.calls.length, 0);
  assert.equal(
    f.db.prepare("SELECT status FROM ai_jobs WHERE id=?").get(job.id).status,
    "failed",
  );
  f.db
    .prepare(
      "UPDATE ai_preferences SET consent_at=?,run_limit=1 WHERE user_id=?",
    )
    .run(Date.now(), f.user);
  const preview = await f.call(f.url + "/translate/preview", "POST", {
    revision: 1,
    lang: "en",
  });
  assert.equal(preview.statusCode, 409);
  assert.equal(f.calls.length, 0);
});
