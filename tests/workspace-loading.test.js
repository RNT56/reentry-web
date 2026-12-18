import test from "node:test";
import assert from "node:assert/strict";
import { initialEvidence } from "../src/features/intelligence/page-data.js";
import {
  archiveCover,
  archiveView,
} from "../src/features/journal/archive-view.js";

test("route modules share pending styles and can recover from a failed sheet", async (t) => {
  const links = [];
  const routes = {
    example: ["data:text/javascript,export default 1", "/entry.css"],
  };
  globalThis.document = {
    getElementById: () => ({
      dataset: { routeAssets: JSON.stringify(routes) },
    }),
    createElement: () => ({
      remove() {
        links.splice(links.indexOf(this), 1);
      },
    }),
    head: { append: (link) => links.push(link) },
  };
  t.after(() => {
    delete globalThis.document;
  });
  const { loadRoute, prepareDestination } =
    await import("../src/app/route-modules.js");
  prepareDestination("#/owner", null);
  const first = loadRoute("example");
  const second = loadRoute("example");
  assert.equal(links.length, 1);
  links[0].onerror();
  await Promise.all(
    [first, second].map((p) => assert.rejects(p, /styles could not load/)),
  );
  assert.equal(links.length, 0);
  const retry = loadRoute("example");
  assert.equal(links.length, 1);
  links[0].onload();
  assert.equal((await retry).default, 1);
  await loadRoute("example");
  assert.equal(links.length, 1);
});

test("evidence starts in parallel only for known assets in source-backed views", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, signal: options.signal });
    return Response.json({ url });
  });
  const controller = new AbortController();
  const read = (tab, view, symbol) =>
    initialEvidence({ tab, view, symbol }, controller.signal);
  assert.equal(read("research", "chart", "ABC"), undefined);
  assert.equal(read("strategies", "evidence", "ABC"), undefined);
  assert.equal(read("research", "evidence", null), undefined);
  assert.equal(calls.length, 0);
  const initial = read("research", "evidence", "^GSPC");
  assert.equal(initial.symbol, "^GSPC");
  assert.deepEqual(
    calls.map((c) => c.url),
    [
      "/api/research/sources?symbol=%5EGSPC",
      "/api/source-monitor?symbol=%5EGSPC",
      "/api/scenarios?symbol=%5EGSPC",
    ],
  );
  assert.equal((await initial.result).length, 3);
  controller.abort();
  assert.ok(calls.every((c) => c.signal.aborted));
});

test("pending Journal covers share the final title, image and dimensions", () => {
  for (const lang of ["en", "de"]) {
    for (const category of ["", "macro"]) {
      const first = archiveCover(lang, category, null, true);
      const markup = archiveView({
        articles: [],
        filters: { lang, category },
        total: 0,
      });
      assert.match(first, /role="status"/);
      assert.ok(
        markup.includes(
          first.slice(0, first.indexOf('<p class="journal-cover-date"')),
        ),
      );
    }
  }
  assert.doesNotMatch(archiveCover("en", "<script>", null, true), /<script>/);
});
