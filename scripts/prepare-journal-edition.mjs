import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  validateBranches,
  validatePublicSources,
} from "../server/ai/contract.js";
import { publicDocument } from "../server/journal/public.js";
import {
  articleMedia,
  articleContainsPassage,
  formatArticle,
} from "../src/domain/article-format.js";
import { inferJournalDraftGeography } from "../src/domain/journal-draft-geography.js";
import { validateMedia } from "../src/domain/article-media.js";
import { validateArticleAssets } from "../server/journal/assets.js";
import {
  validateTranslations,
  requireGermanTranslation,
  localizeArticle,
} from "../server/journal/translations.js";

// Validates authored content and prepares a private review bundle. No DB writes.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const editionPath = path.resolve(
  process.argv[2] || path.join(root, "content/journal/2026-11-15/edition.json"),
);
const output = path.resolve(process.argv[3] || "/tmp/reentry-journal-review");
const edition = JSON.parse(await readFile(editionPath, "utf8"));
assert.equal(edition.formatVersion, 1);
assert.equal(edition.status, "private-draft");
assert.equal(edition.articles.length, 3);
const date = Date.parse(edition.researchDate + "T12:00:00Z");
const seen = new Set();
const articles = [];

for (const entry of edition.articles) {
  assert(!seen.has(entry.slug), "Duplicate article slug");
  seen.add(entry.slug);
  assert.match(entry.slug, /^[a-z0-9-]+$/);
  const raw = await readFile(
    path.resolve(path.dirname(editionPath), entry.bodyFile),
    "utf8",
  );
  assert(!/[\u2014\u2015]/u.test(raw), "Em dash in manuscript");
  assert(raw.startsWith(`# ${entry.title}\n\n`), "Title mismatch");
  const [prose, references] = raw.split("\n\n## Sources\n\n");
  assert(references, "Source section missing");
  const body = prose.slice(prose.indexOf("\n\n") + 2).trim();
  assert(body.length <= 40000, "Article exceeds studio limit");
  assert(!body.includes("<!-- media:"), "Unresolved figure placeholder");
  const media = articleMedia(body);
  assert.equal(media.length, 5, "Five complete figures per article");
  media.forEach(validateMedia);
  const branches = validateBranches(entry.branches);
  assert.equal(branches.length, 1, "Exactly one scenario per article");
  const branch = branches[0];
  assert(body.includes(branch.passage), "Mapped passage missing");
  assert(
    articleContainsPassage(body, branch.passage),
    "Unrenderable mapped passage",
  );
  assert.equal(
    body.split(branch.passage).length,
    2,
    "Ambiguous mapped passage",
  );
  assert.equal(branch.currency, "USD");
  assert.equal(branch.horizonDays, 365);
  const sources = validatePublicSources(entry.sources);
  assert.equal(sources.length, entry.sources.length);
  sources.forEach((source, i) => {
    assert(
      references.includes(`${i + 1}. [${source.title}](${source.url})`),
      "Source order or URL differs from manuscript",
    );
  });
  for (const match of body.matchAll(/\[([\d, ]+)\]/g)) {
    for (const number of match[1].split(",").map(Number)) {
      assert(number >= 1 && number <= sources.length, "Missing citation");
    }
  }
  const v = entry.valuation;
  const bridge = media.find(
    (m) => m.title === "The conditional earnings bridge",
  );
  assert(bridge, "Valuation figure missing");
  assert.deepEqual([bridge.rows[0][1], bridge.rows[0][3]], v.revenueBillions);
  assert.deepEqual([bridge.rows[6][1], bridge.rows[6][3]], v.priceRange);
  assert.equal(bridge.rows[3][1], v.dilutedSharesBillions);
  const sourceURLs = new Set(sources.map((s) => s.url));
  media.forEach((m) => m.sources.forEach((s) => assert(sourceURLs.has(s.url))));
  const prices = [0, 1].map(
    (i) =>
      (v.revenueBillions[i] *
        v.normalisedNetMargin[i] *
        v.earningsMultiple[i]) /
      v.dilutedSharesBillions,
  );
  assert.deepEqual(prices.map(Math.round), [branch.low, branch.high]);
  assert.deepEqual(v.priceRange, [branch.low, branch.high]);
  assert(branch.passage.includes(`USD ${branch.low} to USD ${branch.high}`));
  assert(!/[\u2014\u2015]/u.test(JSON.stringify(entry)));
  const german = entry.translations?.de;
  assert(german?.bodyFile, "German manuscript missing");
  const germanRaw = await readFile(
    path.resolve(path.dirname(editionPath), german.bodyFile),
    "utf8",
  );
  assert(
    germanRaw.startsWith(`# ${german.title}\n\n`),
    "German title mismatch",
  );
  const [germanProse, germanReferences] = germanRaw.split("\n\n## Quellen\n\n");
  assert(germanReferences, "German source section missing");
  const translations = validateTranslations({
    de: {
      ...german,
      body: germanProse.slice(germanProse.indexOf("\n\n") + 2).trim(),
    },
  });
  requireGermanTranslation(translations, branches, sources);
  assert(!/[\u2014\u2015]/u.test(germanRaw), "Em dash in German manuscript");
  assert(
    !translations.de.body.includes("<!-- media:"),
    "Unresolved German figure",
  );
  const germanMedia = articleMedia(translations.de.body);
  assert.equal(germanMedia.length, media.length, "German figures missing");
  germanMedia.forEach(validateMedia);
  const numericValues = (value) => {
    if (typeof value === "number") return [value];
    if (Array.isArray(value)) return value.flatMap(numericValues);
    if (value && typeof value === "object")
      return Object.values(value).flatMap(numericValues);
    return [];
  };
  assert.deepEqual(numericValues(germanMedia), numericValues(media));
  germanMedia.forEach((figure, index) => {
    assert.equal(figure.type, media[index].type, "German figure type changed");
    assert.deepEqual(
      figure.sources.map((source) => source.url),
      media[index].sources.map((source) => source.url),
      "German figure source changed",
    );
  });
  translations.de.sources.forEach((source, i) => {
    assert(
      germanReferences.includes(`${i + 1}. [${source.title}](${source.url})`),
      "German source order or URL differs from manuscript",
    );
  });
  for (const translatedBranch of translations.de.branches) {
    assert.equal(
      translations.de.body.split(translatedBranch.passage).length,
      2,
      "Ambiguous German mapped passage",
    );
  }
  articles.push({
    slug: entry.slug,
    symbol: entry.symbol,
    assets: validateArticleAssets(entry.assets, entry.symbol),
    title: entry.title,
    body,
    branches,
    sources,
    translations,
  });
}

await mkdir(output, { recursive: true });
await cp(path.join(root, "dist/public"), output, { recursive: true });
await mkdir(path.join(output, "journal"), { recursive: true });
await writeFile(
  path.join(output, "drafts.json"),
  JSON.stringify(
    {
      researchDate: edition.researchDate,
      reviewDeadline: edition.reviewDeadline,
      articles,
    },
    null,
    2,
  ) + "\n",
);

const preview = (html) =>
  html
    .replaceAll("<span>—</span>", "<span>to</span>")
    .replaceAll("THE PUBLIC JOURNAL", "PRIVATE DRAFT REVIEW")
    .replaceAll("1 scenarios", "1 scenario")
    .replaceAll('aria-label="Published editions"', 'aria-label="Draft version"')
    .replaceAll("<span>Editions</span>", "<span>Private draft</span>")
    .replaceAll(
      "<span>Edition 1</span>",
      "<span>Private draft · " + edition.researchDate + "</span>",
    )
    .replaceAll('href="/journal?lang=de', 'href="/journal/index.de.html')
    .replaceAll('href="/"', 'href="/journal"');

for (const article of articles) {
  for (const language of ["en", "de"]) {
    const localized = localizeArticle(
      {
        ...article,
        author: edition.author,
        revision: 1,
        publishedAt: date,
        scenario: {
          branches: article.branches.map((branch) => ({
            ...branch,
            status: { status: "watching", evidence: [] },
          })),
          observations: [],
        },
        editions: [{ revision: 1, published_at: date }],
      },
      article.translations,
      language,
    );
    localized.geography = inferJournalDraftGeography(article);
    const html = preview(
      publicDocument({
        authorName: edition.author,
        preview: true,
        article: localized,
      }),
    );
    assert.equal((html.match(/class="journal-scenario"/g) || []).length, 1);
    assert(html.includes('href="#passage-'));
    assert.equal((html.match(/data-article-media=/g) || []).length, 5);
    assert(!html.includes("Invalid media block"));
    assert(!/[\u2014\u2015]/u.test(html), "Em dash in rendered draft");
    assert(html.includes(`<html lang="${language}">`));
    await writeFile(
      path.join(
        output,
        "journal",
        article.slug + (language === "de" ? ".de.html" : ".html"),
      ),
      html,
    );
  }
}
for (const language of ["en", "de"]) {
  const suffix = language === "de" ? ".de.html" : ".html";
  const cards = articles.map((article) => {
    const manuscript = language === "de" ? article.translations.de : article;
    return {
      ...article,
      title: manuscript.title,
      author: edition.author,
      excerpt: manuscript.body.split("\n\n")[0],
      publishedAt: date,
      revision: 1,
      geography: inferJournalDraftGeography(article),
    };
  });
  let html = preview(
    publicDocument({
      authorName: edition.author,
      language,
      archive: {
        articles: cards,
        total: cards.length,
        authorName: edition.author,
        language,
      },
      preview: true,
    }),
  );
  for (const article of articles) {
    html = html.replace(
      new RegExp('href="/journal/' + article.slug + '(?:\\?[^"]*)?"', "g"),
      'href="/journal/' + article.slug + suffix + '"',
    );
  }
  await writeFile(path.join(output, "journal", "index" + suffix), html);
}
console.log(
  JSON.stringify(
    {
      output,
      articles: articles.map((article) => ({
        symbol: article.symbol,
        words: formatArticle(article.body).plainText.split(/\s+/).length,
        germanWords: formatArticle(
          article.translations.de.body,
        ).plainText.split(/\s+/).length,
        visuals: articleMedia(article.body).length,
        scenarios: article.branches.length,
        sources: article.sources.length,
        range: [article.branches[0].low, article.branches[0].high],
      })),
    },
    null,
    2,
  ),
);
