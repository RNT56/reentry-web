import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readArticleGeography,
  articleGeographyMarkup,
} from "../src/features/intelligence/article-geography.js";
import {
  journalDraftInLanguage,
  updateJournalDraftLanguage,
} from "../src/domain/journal-draft.js";

function selection({ automatic = false, regions = [], countries = [] } = {}) {
  return {
    querySelector: () => ({ checked: automatic }),
    querySelectorAll: (selector) =>
      (selector.includes("journal-region") ? regions : countries).map(
        (value) => ({ value }),
      ),
  };
}

test("Studio preserves the distinction between automatic geography and an explicitly unclassified article", () => {
  assert.equal(
    readArticleGeography(selection({ automatic: true, countries: ["DE"] })),
    null,
  );
  assert.deepEqual(readArticleGeography(selection()), {
    regions: [],
    countries: [],
  });
  assert.deepEqual(
    readArticleGeography(
      selection({ regions: ["europe", "asia"], countries: ["DE", "JP"] }),
    ),
    { regions: ["europe", "asia"], countries: ["DE", "JP"] },
  );
});

test("editing the German macro manuscript retains geographic coverage and source structure", () => {
  const draft = {
    coverage: "macro",
    symbol: "",
    assets: [],
    title: "Europe and Japan",
    body: "English economic outlook",
    branches: [],
    sources: [{ title: "Central bank", url: "https://example.com/report" }],
    geography: { regions: ["europe", "asia"], countries: ["DE", "JP"] },
    translations: {
      de: {
        title: "Europa und Japan",
        body: "Deutscher Wirtschaftsausblick",
        branches: [],
        sources: [{ title: "Zentralbank", url: "https://example.com/report" }],
      },
    },
  };
  const german = journalDraftInLanguage(draft, "de");
  german.body = "Überarbeiteter Wirtschaftsausblick";
  const saved = updateJournalDraftLanguage(draft, german, "de");
  assert.deepEqual(saved.geography, draft.geography);
  assert.equal(saved.coverage, "macro");
  assert.deepEqual(saved.assets, []);
  assert.deepEqual(saved.branches, []);
  assert.equal(saved.body, draft.body);
  assert.equal(saved.translations.de.body, german.body);
  assert.deepEqual(saved.sources, draft.sources);
});

test("Studio renders both automatic suggestions and manually selected countries for further editing", () => {
  const automatic = articleGeographyMarkup({
    geography: null,
    resolvedGeography: { regions: ["europe"], countries: ["DE"] },
  });
  assert.match(automatic, /name="journal-geography-auto" checked/);
  assert.match(automatic, /Europe · Germany/);
  const manual = articleGeographyMarkup({
    geography: { regions: ["asia"], countries: ["JP"] },
  });
  assert.match(manual, /name="journal-region" value="asia" checked/);
  assert.match(manual, /name="journal-country" value="JP" checked/);
  assert.doesNotMatch(manual, /name="journal-geography-auto" checked/);
});
