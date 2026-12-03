import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import catalog from "../server/journal/german/catalog.json" with { type: "json" };
import {
  requireGermanTranslation,
  validateTranslations,
} from "../server/journal/translations.js";
import {
  articleMedia,
  articlePassageAnchor,
  formatArticle,
} from "../src/domain/article-format.js";

test("bundled German editions are complete and every scenario points into the rendered article", () => {
  const versions = new Set();
  for (const { slug, revision, sha256, file } of catalog) {
    const key = slug + ":" + revision;
    assert.ok(!versions.has(key), key);
    versions.add(key);
    assert.match(sha256, /^[a-f0-9]{64}$/, key);
    const de = JSON.parse(
      readFileSync(
        new URL("../server/journal/german/" + file, import.meta.url),
        "utf8",
      ),
    );
    requireGermanTranslation(
      validateTranslations({ de }),
      de.branches,
      de.sources,
    );
    const formatted = formatArticle(de.body, { language: "de" });
    for (const branch of de.branches)
      assert.ok(articlePassageAnchor(de.body, branch.passage, formatted), key);
    const media = articleMedia(de.body);
    assert.equal(
      media.length,
      (formatted.html.match(/data-article-media=/g) || []).length,
      key,
    );
  }
  assert.ok(versions.size > 0);
});
