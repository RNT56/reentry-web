import { test } from "node:test";
import assert from "node:assert/strict";
import { publicDocument } from "../server/journal/public.js";

const article = {
  title: "A conditional valuation thesis",
  slug: "conditional-thesis",
  author: "RNT",
  symbol: "INTC",
  publishedAt: Date.UTC(2026, 11, 3),
  revision: 1,
  editions: [],
  body: "The result depends on the assumptions.",
  scenario: { branches: [], observations: [] },
  sources: [],
};
const descriptionOf = (html) =>
  html.match(/<meta name="description" content="([^"]*)">/)[1];

test("paginated archive descriptions reflect their actual dates and symbols in both languages", () => {
  for (const language of ["en", "de"]) {
    for (const category of ["", "capital"]) {
      const render = (page, entries) =>
        publicDocument({
          authorName: "RNT",
          page,
          archive: {
            articles: entries,
            total: 25,
            pages: 3,
            filters: { lang: language, category, page },
          },
        });
      const first = descriptionOf(render(1, [article]));
      const second = descriptionOf(
        render(2, [
          { ...article, publishedAt: Date.UTC(2026, 10, 14) },
          {
            ...article,
            slug: "another",
            symbol: "NVDA",
            publishedAt: Date.UTC(2026, 10, 12),
          },
        ]),
      );
      const third = descriptionOf(
        render(3, [
          { ...article, symbol: "MSFT", publishedAt: Date.UTC(2026, 9, 20) },
        ]),
      );
      assert.notEqual(first, second);
      assert.notEqual(second, third);
      assert.match(second, language === "de" ? /Seite 2/ : /Page 2/);
      assert.match(second, /INTC, NVDA/);
      assert.match(second, /12.*14.*2026/);
      assert.doesNotMatch(second, /MSFT|Invalid Date|undefined/);
      if (category)
        assert.match(
          second,
          language === "de" ? /Kapitalallokation/ : /Capital allocation/,
        );
    }
  }
});

test("article metadata preserves the complete editorial title and complete opening statements", () => {
  for (const language of ["en", "de"]) {
    const title =
      language === "de"
        ? "Eine ausführliche Bewertung mit operativen Annahmen und nachvollziehbaren Szenarien"
        : "A detailed valuation with operating assumptions and evidence behind the scenario ranges";
    const opening =
      language === "de"
        ? "Die Bewertung hängt von den Annahmen ab."
        : "The valuation depends on the assumptions.";
    const remainder =
      language === "de"
        ? "Das Szenario berücksichtigt operative Entwicklungen und weitere Annahmen, die vor jeder Bewertung anhand der veröffentlichten Quellen überprüft werden müssen."
        : "The scenario includes operating developments and additional assumptions that readers need to verify against the published sources before assessing the valuation.";
    const html = publicDocument({
      article: { ...article, title, language, body: opening + " " + remainder },
      authorName: "RNT",
      origin: "https://research.example",
    });
    assert.ok(html.includes("<title>" + title + "</title>"));
    assert.ok(html.includes("<h1>" + title + "</h1>"));
    assert.equal(descriptionOf(html), opening);
    assert.ok(html.includes('property="og:title" content="' + title + '"'));
    assert.doesNotMatch(descriptionOf(html), /…/);
  }
});

test("a long opening sentence retains its qualification instead of ending at the excerpt limit", () => {
  const sentence =
    "The scenario assumes operating improvements, a favorable financing environment, continued customer demand and a stable share count across the investment horizon, provided that every disclosed condition is met.";
  const html = publicDocument({
    article: {
      ...article,
      body: sentence + " A later sentence provides more context.",
    },
    authorName: "RNT",
  });
  assert.equal(descriptionOf(html), sentence);
});
