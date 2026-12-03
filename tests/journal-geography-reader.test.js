import { test } from "node:test";
import assert from "node:assert/strict";
import { publicDocument } from "../server/journal/public.js";
import { chronologicalContext } from "../server/journal/continuation.js";
import { archiveView } from "../src/features/journal/archive-view.js";

const macro = {
  slug: "european-monetary-policy",
  title: "Monetary policy in Europe",
  author: "RNT",
  body: "## Inflation\n\nThe rate outlook depends on inflation and investment.",
  symbol: "",
  assets: [],
  categories: ["macro"],
  geography: { regions: ["europe"], countries: ["DE"] },
  scenario: { branches: [], observations: [] },
  sources: [],
  revision: 1,
  currentRevision: 1,
  publishedAt: Date.UTC(2026, 11, 3),
  editions: [{ revision: 1, published_at: Date.UTC(2026, 11, 3) }],
  availableLanguages: ["en", "de"],
};
const earlier = {
  ...macro,
  slug: "earlier-policy",
  title: "An earlier policy outlook",
  publishedAt: Date.UTC(2026, 11, 2),
  minutes: 4,
};
const decode = (href) => href.replaceAll("&amp;", "&");

test("macro readers expose localized geography links and full prose without asset controls", () => {
  for (const language of ["en", "de"]) {
    const html = publicDocument({
      article: { ...macro, language },
      authorName: "RNT",
      signedIn: true,
      related: [earlier],
    });
    const geography = html.match(
      /<nav class="journal-story-topics journal-story-geography"[\s\S]*?<\/nav>/,
    )[0];
    assert.match(
      geography,
      language === "de"
        ? /aria-label="Geografischer Bezug"/
        : /aria-label="Article geography"/,
    );
    assert.match(geography, language === "de" ? /Europa/ : /Europe/);
    assert.match(geography, language === "de" ? /Deutschland/ : /Germany/);
    const targets = [...geography.matchAll(/href="([^"]+)"/g)].map(
      ([, href]) => new URL(decode(href), "https://example.com"),
    );
    assert.equal(targets[0].searchParams.get("region"), "europe");
    assert.equal(targets[1].searchParams.get("country"), "DE");
    for (const target of targets) {
      assert.equal(target.pathname, "/journal");
      assert.equal(
        target.searchParams.get("lang"),
        language === "de" ? "de" : null,
      );
    }
    assert.match(html, /The rate outlook depends on inflation and investment/);
    assert.doesNotMatch(
      html,
      /class="journal-asset-actions"|class="edition-assets\b|id="scenario-map"|data-private-copy|class="journal-private-link"|assets\.parqet\.com\/logos\//,
    );
    const related = html.match(
      /<nav class="journal-related"[\s\S]*?<\/nav>/,
    )[0];
    assert.match(
      related,
      language === "de"
        ? /<small>4 Min\. Lesezeit<\/small>/
        : /<small>4 min read<\/small>/,
    );
    assert.doesNotMatch(related, /<small>\s*·|undefined/);
  }
});

test("geography-filtered article returns preserve both filters, locale and the opened entry", () => {
  for (const workspace of [false, true]) {
    const archive = archiveView(
      {
        articles: [macro],
        total: 1,
        filters: {
          region: "europe",
          country: "DE",
          sort: "oldest",
          page: 2,
          lang: "de",
        },
      },
      { workspace },
    );
    const card = archive.match(/journal-public-card[^>]+href="([^"]+)"/)[1];
    const destination = new URL(decode(card), "https://example.com");
    const returnTo = destination.searchParams.get("from");
    for (const language of ["en", "de"]) {
      const html = publicDocument({
        article: { ...macro, language },
        authorName: "RNT",
        returnTo,
        earlier,
      });
      const back = decode(html.match(/data-back-to-journal href="([^"]+)"/)[1]);
      const target = new URL(back, "https://example.com");
      const parameters = new URLSearchParams(
        workspace ? target.hash.split("?")[1] : target.search,
      );
      assert.equal(parameters.get("region"), "europe");
      assert.equal(parameters.get("country"), "DE");
      assert.equal(parameters.get("sort"), "oldest");
      assert.equal(parameters.get("page"), "2");
      assert.equal(parameters.get("lang"), language === "de" ? "de" : null);
      if (workspace) assert.equal(parameters.get("entry"), macro.slug);
      else assert.equal(target.hash, "#edition-" + macro.slug);
      assert.doesNotMatch(html, /class="journal-continuation"/);
    }
  }
});

test("direct macro reading continues chronologically and geographic origins retain their own context", () => {
  const html = publicDocument({ article: macro, earlier, authorName: "RNT" });
  assert.match(html, /class="journal-continuation"/);
  assert.match(html, /href="\/journal\/earlier-policy"/);
  assert.doesNotMatch(
    html,
    /\/logos\/symbol\/|asset=undefined|symbol=undefined/,
  );
  assert.equal(chronologicalContext("/journal?region=europe"), false);
  assert.equal(chronologicalContext("/journal?country=DE"), false);
  assert.equal(
    chronologicalContext("/journal?lang=de&page=2#edition-policy"),
    true,
  );
});
