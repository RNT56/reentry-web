import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import {
  indexNowKey,
  indexNowKeyPath,
  registerIndexNow,
  submitIndexNow,
} from "../server/journal/indexnow.js";

const origin = "https://reentry.xn--pav-dma.tech";

test("IndexNow validates public URLs and submits the punycode host with ownership proof", async () => {
  let submitted;
  const result = await submitIndexNow(
    origin,
    [origin + "/journal?lang=de", origin + "/journal?lang=de"],
    async (url, options) => {
      assert.equal(url, "https://api.indexnow.org/indexnow");
      submitted = JSON.parse(options.body);
      return new Response(null, { status: 202 });
    },
  );
  assert.equal(submitted.host, "reentry.xn--pav-dma.tech");
  assert.equal(submitted.key, indexNowKey);
  assert.equal(submitted.keyLocation, origin + indexNowKeyPath);
  assert.deepEqual(submitted.urlList, [origin + "/journal?lang=de"]);
  assert.deepEqual(result, { status: 202, submitted: 1 });
  for (const value of [
    "/api/private",
    "/buyback-calculator?price=12345",
    "/buyback-calculator?lang=de&lang=en",
    "/journal/article?v=1",
    "/journal/article#from",
    "https://other.example/journal",
  ])
    await assert.rejects(
      submitIndexNow(origin, [
        value.startsWith("https:") ? value : origin + value,
      ]),
    );
});

test("IndexNow notifier honors public language availability and never blocks on service failure", async () => {
  for (const enabled of [false, true]) {
    const calls = [];
    const app = Fastify();
    const notify = registerIndexNow(app, {
      origin,
      enabled,
      fetcher: async (_url, options) => {
        calls.push(JSON.parse(options.body));
        throw Error("Search service temporarily unavailable");
      },
    });
    assert.equal((await app.inject(indexNowKeyPath)).body, indexNowKey);
    notify({ slug: "public-article", languages: ["en"] });
    await app.close();
    assert.equal(calls.length, enabled ? 1 : 0);
    if (enabled)
      assert.deepEqual(calls[0].urlList, [
        origin + "/journal",
        origin + "/journal/public-article",
      ]);
  }
});
