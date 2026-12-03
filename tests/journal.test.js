import { test } from "node:test";
import assert from "node:assert/strict";
import { publicDocument } from "../server/journal/public.js";
import {
  languageSwitch,
  preferredJournalLanguage,
  rememberJournalLanguage,
} from "../src/features/journal/language.js";
import {
  archiveView,
  journalReturnURL,
} from "../src/features/journal/archive-view.js";
import { formatArticle } from "../src/domain/article-format.js";
import { assetMarks } from "../src/features/journal/edition-list.js";
import { journalEntry } from "../src/features/portfolio/context-views.js";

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
test("archive and article footers link to legal pages in the reading language", () => {
  for (const language of ["en", "de"]) {
    const query = language === "de" ? "" : "?lang=en";
    for (const selectedArticle of [undefined, { ...article, language }]) {
      const html = publicDocument({
        article: selectedArticle,
        authorName: "RNT",
        language,
      });
      const footer = html.match(
        /<footer class="journal-footer">(.*?)<\/footer>/s,
      )[1];
      assert.ok(footer.includes(`href="/impressum${query}"`));
      assert.ok(footer.includes(`href="/datenschutz${query}"`));
      assert.ok(
        footer.includes(
          language === "de" ? ">Impressum</a>" : ">Legal notice</a>",
        ),
      );
      assert.ok(
        footer.includes(
          language === "de" ? ">Datenschutz</a>" : ">Privacy policy</a>",
        ),
      );
      assert.ok(
        footer.includes(
          `aria-label="${language === "de" ? "Rechtliches" : "Legal"}"`,
        ),
      );
    }
  }
});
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
test("readers, previews and archive cards label the related listings once in publication order", () => {
  for (const [language, primary, related] of [
    ["en", "Primary", "Related"],
    ["de", "Hauptwert", "Weitere"],
  ]) {
    const edition = {
      ...article,
      language,
      assets: [
        { symbol: "INTC" },
        { symbol: "NVD.DE", exchange: "XETRA" },
        { symbol: "9988.HK" },
      ],
    };
    const archive = {
      articles: [edition],
      total: 1,
      filters: { lang: language },
    };
    for (const html of [
      publicDocument({ article: edition, authorName: "RNT" }),
      publicDocument({ article: edition, authorName: "RNT", preview: true }),
      archiveView(archive),
      archiveView(archive, { workspace: true, signedIn: true }),
      journalEntry(edition),
    ]) {
      const tags = html.match(
        /<dl class="edition-assets[^"]*">([\s\S]*?)<\/dl>/,
      )[1];
      assert.deepEqual(
        [...tags.matchAll(/<dt>([^<]+)<\/dt>/g)].map((m) => m[1]),
        [primary, related],
      );
      const groups = [...tags.matchAll(/<dd>(.*?)<\/dd>/gs)].map(([, group]) =>
        [...group.matchAll(/class="journal-asset-text">([^<]+)</g)].map(
          (m) => m[1],
        ),
      );
      assert.deepEqual(groups, [["INTC"], ["NVD.DE", "9988.HK"]]);
    }
  }
});
test("legacy single-asset editions keep a compact tag and the publication review retains company names", () => {
  const single = assetMarks(article);
  assert.match(single, /class="journal-asset-text">INTC</);
  assert.doesNotMatch(single, />Related</);
  const named = assetMarks(
    { assets: [{ symbol: "INTC", name: "Intel & Co." }] },
    "en",
    { showNames: true },
  );
  assert.match(named, /<dt>Primary<\/dt>/);
  assert.match(named, /class="journal-asset-name">Intel &amp; Co\.</);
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
  assert.match(html, /href="\/journal\/a-thesis"/);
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
  assert.match(html, /href="\/journal\/a-thesis"/);
  assert.match(html, /href="\/journal\/earlier-thesis"/);
  const empty = publicDocument({ authorName: "RNT" });
  assert.match(empty, /No published editions yet/);
  assert.doesNotMatch(empty, /edition-lead|Coming next/);
});

test("timeline jumps mirror the results and preserve the workspace return route", () => {
  const articles = [article, { ...article, slug: "older", publishedAt: 0 }];
  const archive = {
    articles,
    total: 2,
    filters: { q: "thesis", sort: "relevance", lang: "de" },
  };
  const page = archiveView(archive);
  assert.match(page, /<h2>Suchergebnisse<\/h2>/);
  assert.deepEqual(
    [...page.matchAll(/href="#([^"]+)" data-edition-jump/g)].map(
      (match) => match[1],
    ),
    [...page.matchAll(/id="([^"]+)" data-edition-stop/g)].map(
      (match) => match[1],
    ),
  );
  assert.equal((page.match(/data-edition-jump/g) || []).length, 2);
  assert.doesNotMatch(page, /Zuletzt veröffentlicht/);

  const workspace = archiveView(archive, { workspace: true, signedIn: true });
  const jumps = [...workspace.matchAll(/href="([^"]+)" data-edition-jump/g)];
  assert.deepEqual(
    jumps.map(([, href], index) => {
      const target = new URL(
        href.replaceAll("&amp;", "&"),
        "https://example.com",
      );
      assert.equal(
        target.searchParams.get("from"),
        "#/journal?q=thesis&lang=de&entry=" + articles[index].slug,
      );
      assert.equal(target.searchParams.get("lang"), "de");
      return target.pathname;
    }),
    ["/journal/a-thesis", "/journal/older"],
  );
  assert.doesNotMatch(
    archiveView({ ...archive, articles: [article], total: 1 }),
    /data-edition-index/,
  );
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
    /data-back-to-journal href="\/journal\?q=execution&amp;symbol=INTC&amp;category=semiconductors&amp;sort=oldest&amp;page=2#edition-a-thesis"/,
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

test("German reading keeps its language across archive, revisions, related stories and scenario links", () => {
  const translated = {
    ...article,
    language: "de",
    title: "Eine These",
    body: "## Nachfrage\n\nDie Einführung könnte die Nachfrage verändern.",
    scenario: {
      ...article.scenario,
      branches: [
        {
          ...branch,
          title: "Spanne",
          passage: "Die Einführung könnte die Nachfrage verändern.",
        },
      ],
    },
  };
  const html = publicDocument({
    article: translated,
    authorName: "RNT",
    returnTo: "/journal?q=chip&page=2",
    related: [{ ...translated, slug: "weitere-these", minutes: 3 }],
  });
  assert.match(html, /<html lang="de">/);
  assert.match(html, /<h1>Eine These<\/h1>/);
  assert.match(html, /aria-label="Artikelsprache"/);
  assert.match(html, /hreflang="de" aria-current="true">Deutsch/);
  assert.match(
    html,
    /data-back-to-journal href="\/journal\?q=chip&amp;page=2&amp;lang=de"/,
  );
  assert.match(html, /aria-label="Veröffentlichte Ausgaben"/);
  assert.match(html, /href="\/journal\/weitere-these\?[^" ]*lang=de"/);
  assert.match(html, /href="\/#\/journal\?[^" ]*lang=de"/);
  assert.doesNotMatch(html, /\$\{t\(/);
  const archive = publicDocument({
    authorName: "RNT",
    archive: {
      articles: [translated],
      authorName: "RNT",
      total: 1,
      filters: { lang: "de", category: "semiconductors" },
      facets: { semiconductors: 1 },
    },
  });
  assert.match(archive, /Im Journal suchen/);
  assert.match(archive, /Halbleiter/);
  assert.match(archive, /name="lang" value="de"/);
  assert.match(archive, /journal-entry-row[^>]+lang=de/);
  assert.equal((archive.match(/aria-label="Artikelsprache"/g) || []).length, 1);
});

test("explicit language switch overrides a remembered German preference", () => {
  const markup = languageSwitch("de", (language) =>
    language === "de"
      ? "/journal?category=software&lang=de"
      : "/journal?category=software",
  );
  assert.match(
    markup,
    /href="\/journal\?category=software&amp;lang=en" lang="en"/,
  );
  const previousStorage = Object.getOwnPropertyDescriptor(
    globalThis,
    "localStorage",
  );
  const saved = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => saved.get(key),
      setItem: (key, value) => saved.set(key, value),
    },
  });
  try {
    assert.equal(preferredJournalLanguage(), "en");
    rememberJournalLanguage("de");
    assert.equal(preferredJournalLanguage(), "de");
    rememberJournalLanguage("en");
    assert.equal(preferredJournalLanguage(), "en");
  } finally {
    if (previousStorage)
      Object.defineProperty(globalThis, "localStorage", previousStorage);
    else delete globalThis.localStorage;
  }
});

test("legacy editions only offer supported reading languages and German empty archives stay usable", () => {
  const legacy = publicDocument({
    article: { ...article, language: "en", availableLanguages: ["en"] },
    authorName: "RNT",
  });
  assert.doesNotMatch(legacy, /hreflang="de"/);
  assert.doesNotMatch(legacy, /class="journal-language"/);
  assert.match(legacy, /href="\/journal\/about#author"/);
  const empty = publicDocument({
    authorName: "RNT",
    archive: {
      articles: [],
      authorName: "RNT",
      total: 0,
      filters: { lang: "de" },
    },
  });
  assert.match(empty, /Noch keine veröffentlichten Ausgaben\./);
  assert.match(empty, /href="\/journal\?lang=en" lang="en"/);
  assert.match(empty, /name="lang" value="de"/);
  assert.doesNotMatch(empty, /No published editions yet|Search the Journal/);
});

test("blocked browser storage leaves explicit language navigation usable", () => {
  const previousStorage = Object.getOwnPropertyDescriptor(
    globalThis,
    "localStorage",
  );
  const previousDocument = Object.getOwnPropertyDescriptor(
    globalThis,
    "document",
  );
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw Error("Storage disabled");
    },
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      get cookie() {
        throw Error("Cookies disabled");
      },
      set cookie(_value) {
        throw Error("Cookies disabled");
      },
    },
  });
  try {
    assert.equal(preferredJournalLanguage(), "en");
    assert.equal(rememberJournalLanguage("de"), "de");
    assert.match(
      languageSwitch("de", () => "/journal"),
      /lang=de/,
    );
  } finally {
    if (previousStorage)
      Object.defineProperty(globalThis, "localStorage", previousStorage);
    else delete globalThis.localStorage;
    if (previousDocument)
      Object.defineProperty(globalThis, "document", previousDocument);
    else delete globalThis.document;
  }
});

test("English-only historical editions have explicit English links in German reading", () => {
  const html = publicDocument({
    article: {
      ...article,
      language: "de",
      editions: [
        {
          revision: 1,
          published_at: article.publishedAt,
          availableLanguages: ["en"],
        },
      ],
    },
    authorName: "RNT",
  });
  const editions = html.slice(
    html.indexOf('<nav class="journal-editions"'),
    html.indexOf('<a class="journal-return"'),
  );
  assert.match(editions, /href="[^"]+lang=en" hreflang="en"/);
  assert.match(editions, /<small lang="en">English<\/small>/);
});

test("links within German prose keep the language, edition and passage without browser storage", () => {
  const body =
    "[Frühere Analyse](/journal/frueher?v=3#passage-2) und [Original](/journal/frueher?lang=en)";
  const { html } = formatArticle(body, { language: "de" });
  assert.match(html, /href="\/journal\/frueher\?v=3&amp;lang=de#passage-2"/);
  assert.match(html, /href="\/journal\/frueher\?lang=en"/);
});

test("default article links stay clean and native return links identify their archive entry", () => {
  const archive = archiveView({ articles: [article], total: 1 });
  assert.match(archive, /journal-public-card[^>]+href="\/journal\/a-thesis"/);
  const reader = publicDocument({
    article,
    authorName: "RNT",
    related: [{ ...article, slug: "another-thesis", minutes: 3 }],
  });
  assert.match(
    reader,
    /data-back-to-journal href="\/journal#edition-a-thesis"/,
  );
  assert.match(
    reader,
    /class="journal-return" href="\/journal#edition-a-thesis"/,
  );
  assert.match(reader, /href="\/journal\/another-thesis"/);
});

test("archive return locations retain filters and the originating entry across historical and related reading", () => {
  const filters = {
    q: "thesis",
    symbol: "INTC",
    category: "semiconductors",
    sort: "oldest",
    portfolio: true,
    page: 3,
    lang: "de",
  };
  for (const workspace of [false, true]) {
    const archive = archiveView(
      { articles: [article], total: 1, filters },
      { workspace, signedIn: true },
    );
    const href = archive
      .match(/journal-public-card[^>]+href="([^"]+)"/)[1]
      .replaceAll("&amp;", "&");
    const destination = new URL(href, "https://example.com");
    const from = destination.searchParams.get("from");
    const normalized = journalReturnURL(from, "de");
    const expected = workspace
      ? "/#/journal?q=thesis&symbol=INTC&category=semiconductors&sort=oldest&portfolio=1&page=3&lang=de&entry=a-thesis"
      : "/journal?q=thesis&symbol=INTC&category=semiconductors&sort=oldest&portfolio=1&page=3&lang=de#edition-a-thesis";
    assert.equal(normalized, expected);
    const reader = publicDocument({
      article: { ...article, language: "de", revision: 2 },
      authorName: "RNT",
      returnTo: from,
      related: [{ ...article, slug: "outside-the-filter", minutes: 3 }],
    });
    const back = reader
      .match(/data-back-to-journal href="([^"]+)"/)[1]
      .replaceAll("&amp;", "&");
    assert.equal(back, expected);
    const history = reader.match(
      /<nav class="journal-editions"[\s\S]*?<\/nav>/,
    )[0];
    const historicalLink = new URL(
      history.match(/href="([^"]+)"/)[1].replaceAll("&amp;", "&"),
      "https://example.com",
    );
    assert.equal(historicalLink.searchParams.get("v"), "1");
    assert.equal(
      journalReturnURL(historicalLink.searchParams.get("from"), "de"),
      expected,
    );
    const related = reader.match(
      /<nav class="journal-related"[\s\S]*?<\/nav>/,
    )[0];
    const relatedLink = new URL(
      related.match(/href="([^"]+)"/)[1].replaceAll("&amp;", "&"),
      "https://example.com",
    );
    assert.equal(
      journalReturnURL(relatedLink.searchParams.get("from"), "de"),
      expected,
      "related articles return to the entry originally opened within those filters",
    );
  }
  assert.equal(journalReturnURL("/journal#unrelated-anchor"), "/journal");
  assert.equal(
    journalReturnURL("https://example.com/journal#edition-a"),
    "/journal",
  );
  assert.equal(journalReturnURL("//example.com/journal#edition-a"), "/journal");
});
