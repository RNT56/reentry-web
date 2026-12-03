import { test } from "node:test";
import assert from "node:assert/strict";
import { publicDocument } from "../server/journal/public.js";
import { formatArticle } from "../src/domain/article-format.js";

const branch = {
  title: "Range",
  low: 20,
  high: 30,
  currency: "USD",
  condition: "Launch confirmed",
  horizonDays: 90,
  passage: "The launch could change demand.",
  invalidation: "Launch cancelled",
  status: { status: "watching", evidence: [] },
};
const article = {
  title: "A thesis",
  symbol: "INTC",
  author: "RNT",
  slug: "a-thesis",
  publishedAt: Date.UTC(2026, 10, 14),
  revision: 1,
  body: "## Demand\n\nThe launch could change demand.\n\n<script>alert(1)</script>",
  scenario: { branches: [branch], observations: [] },
  sources: [{ title: "<script>source</script>", url: "javascript:alert(1)" }],
  editions: [{ revision: 1, published_at: Date.UTC(2026, 10, 14) }],
};
test("public reading is complete without JavaScript and preserves safe passage/scenario navigation", () => {
  const html = publicDocument({ article, authorName: "RNT" });
  assert.match(html, /<h2 id="passage-1">Demand<\/h2>/);
  assert.match(html, /href="#passage-2"/);
  assert.match(html, /id="scenario-map"/);
  assert.match(html, /The launch could change demand\./);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /href="javascript:/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /src="\/journal.js"/);
  assert.match(html, /aria-label="Published editions"/);
  assert.match(html, /data-reading-focus/);
});
test("journal index renders actual published content and escapes public fields", () => {
  const html = publicDocument({
    authorName: "RNT",
    articles: [
      {
        ...article,
        title: "<img onerror=alert(1)>",
        excerpt: "Published excerpt",
      },
    ],
  });
  assert.match(html, /src="\/journal-cover\.js"/);
  assert.doesNotMatch(html, /src="\/journal\.js"|geist-mono\.woff2/);
  assert.match(html, /Published excerpt/);
  assert.match(html, /&lt;img onerror=alert\(1\)&gt;/);
  assert.match(html, /href="\/journal\/a-thesis\?v=1"/);
  assert.match(html, /edition-lead/);
  assert.doesNotMatch(html, /concept-tag|research-empty|Private AI enabled/);
});

test("the cover leads with one published essay and links every title to its edition", () => {
  const html = publicDocument({
    authorName: "RNT",
    articles: [
      { ...article, title: "Latest thesis", revision: 3 },
      { ...article, slug: "earlier-thesis", title: "Earlier thesis" },
    ],
  });
  assert.equal((html.match(/edition-lead/g) || []).length, 1);
  assert.equal((html.match(/<h2>Latest thesis<\/h2>/g) || []).length, 1);
  assert.ok(html.indexOf("Latest thesis") < html.indexOf("Earlier thesis"));
  assert.match(html, /href="\/journal\/a-thesis\?v=3"/);
  assert.match(html, /href="\/journal\/earlier-thesis\?v=1"/);
  const empty = publicDocument({ authorName: "RNT" });
  assert.match(empty, /No published editions yet/);
  assert.doesNotMatch(empty, /edition-lead|Coming next/);
});

test("the publication premise uses the opening prose and ends on a word boundary", () => {
  const lead = "A dated observation supplies the missing evidence.";
  assert.equal(
    formatArticle("## Opening\n\n" + lead + "\n\nNext paragraph.").excerpt,
    lead,
  );
  assert.equal(formatArticle("## Heading only").excerpt, "");
  const long = "The observation needs independent verification. "
    .repeat(6)
    .trimEnd();
  const excerpt = formatArticle(long).excerpt;
  assert.ok(excerpt.endsWith("…"));
  assert.ok(long.startsWith(excerpt.slice(0, -1) + " "));
});

test("filtered archives retain their query through a server-rendered edition and back link", () => {
  const filters = {
    q: "execution",
    symbol: "INTC",
    category: "semiconductors",
    sort: "oldest",
    page: 2,
  };
  const archive = publicDocument({
    authorName: "RNT",
    archive: {
      articles: [article],
      authorName: "RNT",
      total: 1,
      filters,
      pages: 2,
    },
  });
  const link = archive
    .match(/class="journal-entry-row[^>]+href="([^"]+)"/)[1]
    .replaceAll("&amp;", "&");
  const destination = new URL(link, "https://example.com");
  const returnTo = destination.searchParams.get("from");
  assert.match(returnTo, /q=execution/);
  assert.match(returnTo, /sort=oldest/);
  assert.match(returnTo, /page=2/);
  const reader = publicDocument({ article, authorName: "RNT", returnTo });
  assert.match(
    reader,
    /data-back-to-journal href="\/journal\?q=execution&amp;symbol=INTC&amp;category=semiconductors&amp;sort=oldest&amp;page=2"/,
  );
  const unsafe = publicDocument({
    article,
    authorName: "RNT",
    returnTo: "https://attacker.example",
  });
  assert.match(unsafe, /data-back-to-journal href="\/journal"/);
});

test("mapped claim provenance and independent private-copy links render beside the public passage", () => {
  const html = publicDocument({ article, authorName: "RNT" });
  const prose = html.slice(
    html.indexOf('id="article-prose"'),
    html.indexOf('<section class="journal-map"'),
  );
  assert.match(prose, /Mapped claim provenance/);
  assert.match(prose, /RNT · Edition 1 · 14 Nov 2026/);
  assert.match(prose, /href="#scenario-1"/);
  assert.match(prose, /Create private copy/);
  assert.match(prose, /Edition source links · 1/);
  assert.doesNotMatch(prose, /href="javascript:/);
  assert.match(prose, /&lt;script&gt;source&lt;\/script&gt;/);
});
