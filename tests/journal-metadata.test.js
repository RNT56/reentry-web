import { test } from "node:test";
import assert from "node:assert/strict";
import { journalMetadata } from "../server/journal/discovery.js";

const origin = "https://research.example";
const article = {
  slug: "a-thesis",
  title: "A thesis",
  author: "RNT",
  symbol: "INTC",
  body: "A dated analysis with evidence.",
  language: "en",
  availableLanguages: ["en", "de"],
  categories: ["semiconductors"],
  sources: [{ title: "Filing", url: "https://example.com/filing" }],
  revision: 3,
  publishedAt: Date.UTC(2026, 11, 3),
  editions: [{ revision: 1, published_at: Date.UTC(2026, 10, 14) }],
};
const metadata = (options = {}) =>
  journalMetadata({
    origin,
    authorName: "RNT",
    title: article.title,
    description: "Research",
    ...options,
  });
const graphOf = (html) =>
  JSON.parse(
    html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1],
  );

test("economic coverage identifies places in the edition language without inventing an asset", () => {
  const graph = graphOf(
    metadata({
      article: {
        ...article,
        symbol: "",
        assets: [],
        language: "de",
        geography: { regions: ["europe"], countries: ["DE"] },
      },
    }),
  );
  assert.deepEqual(graph.spatialCoverage, [
    { "@type": "Place", name: "Europa" },
    { "@type": "Country", name: "Deutschland", identifier: "DE" },
  ]);
  assert.deepEqual(graph.about, []);
});

test("article metadata shares a real edition image and distinguishes original and revision dates", () => {
  const fileId = "820d3cb2-f657-44f4-9be6-1876ad310629";
  const body =
    article.body +
    "\n\n```reentry-media\n" +
    JSON.stringify({
      type: "image",
      fileId,
      alt: "Semiconductor fabrication facility",
      pixelWidth: 1672,
      pixelHeight: 941,
    }) +
    "\n```";
  const html = metadata({ article: { ...article, body } });
  const graph = graphOf(html);
  assert.equal(graph.image, origin + "/journal-media/" + fileId);
  assert.match(
    html,
    /property="og:image:alt" content="Semiconductor fabrication facility"/,
  );
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /property="og:image:width" content="1672"/);
  assert.equal(graph.datePublished, "2026-11-14T00:00:00.000Z");
  assert.equal(graph.dateModified, "2026-12-03T00:00:00.000Z");
  assert.equal(graph.publisher.name, "Reentry");
  assert.equal(graph.author.url, origin + "/journal/about#author");
  assert.equal(
    graph.mainEntityOfPage.breadcrumb.itemListElement[1].item,
    origin + "/journal/a-thesis",
  );
});

test("German collections link matching translated documents and self-canonical language alternates", () => {
  const html = metadata({
    articles: [{ ...article, title: "Eine These" }],
    language: "de",
    availableLanguages: ["en", "de"],
    category: "semiconductors",
    page: 2,
  });
  const graph = graphOf(html);
  assert.equal(
    graph.mainEntity.itemListElement[0].url,
    origin + "/journal/a-thesis?lang=de",
  );
  assert.match(
    html,
    /rel="canonical" href="https:\/\/research.example\/journal\?category=semiconductors&amp;page=2&amp;lang=de"/,
  );
  assert.match(
    html,
    /hreflang="en" href="https:\/\/research.example\/journal\?category=semiconductors&amp;page=2"/,
  );
  assert.match(
    html,
    /hreflang="x-default" href="https:\/\/research.example\/journal\?category=semiconductors&amp;page=2"/,
  );
  assert.match(html, /property="og:locale" content="de_DE"/);
});

test("historical editions keep revision and language in canonical, alternates and markdown", () => {
  const html = metadata({
    article: { ...article, language: "de" },
    archived: true,
  });
  assert.match(
    html,
    /rel="canonical" href="https:\/\/research.example\/journal\/a-thesis\?v=3&amp;lang=de"/,
  );
  assert.match(
    html,
    /type="text\/markdown" href="https:\/\/research.example\/journal\/a-thesis\/markdown\?v=3&amp;lang=de"/,
  );
  assert.match(html, /name="robots" content="noindex,follow"/);
  assert.match(
    html,
    /hreflang="en" href="https:\/\/research.example\/journal\/a-thesis\?v=3"/,
  );
});

test("legacy media falls back safely and structured data cannot close its script element", () => {
  const html = metadata({
    article: {
      ...article,
      title: "</script><script>unsafe</script>",
      body: article.body + "\n\n```reentry-media\ninvalid\n```",
      availableLanguages: ["en"],
    },
  });
  const graph = graphOf(html);
  assert.equal(graph.headline, "</script><script>unsafe</script>");
  assert.equal(graph.image, undefined);
  assert.match(
    html,
    /property="og:image" content="https:\/\/research.example\/reentry-512.png"/,
  );
  assert.doesNotMatch(html, /hreflang="de"/);
  assert.doesNotMatch(html, /<script>unsafe/);
});

test("dated citation identities remain stable when their edition becomes historical", () => {
  const current = metadata({
    article: { ...article, language: "de", currentRevision: 3 },
  });
  const historical = metadata({
    article: { ...article, language: "de", currentRevision: 4 },
    archived: true,
  });
  assert.equal(graphOf(current)["@id"], graphOf(historical)["@id"]);
  assert.equal(graphOf(current).version, 3);
  assert.deepEqual(graphOf(current).articleSection, ["Halbleiter"]);
  assert.match(
    current,
    /rel="cite-as" href="https:\/\/research.example\/journal\/a-thesis\?v=3&amp;lang=de"/,
  );
});
