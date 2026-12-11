import { formatArticle } from "../../src/domain/article-format.js";
import {
  journalTopics,
  suggestedTopics,
} from "../../src/domain/journal-topics.js";
import {
  articleTranslations,
  journalLanguage,
  localizeArticle,
} from "./translations.js";
import { journalTopicsFor } from "../../src/features/journal/language.js";
import { articleAssets } from "./assets.js";
import { articleCoverage, resolvedArticleGeography } from "./geography.js";
import { resolvedEditionGlobe } from "./globe-tags.js";
import { globeTagTerms } from "../../src/domain/journal-globe.js";
import {
  geographyTerms,
  journalCountries,
  journalRegions,
  journalRegionsFor,
} from "../../src/domain/journal-geography.js";
import { fail, integer, symbol, text } from "../platform/util.js";

export const JOURNAL_PAGE_SIZE = 12;

export function validateTopics(value) {
  if (
    !Array.isArray(value) ||
    value.length > Object.keys(journalTopics).length ||
    value.some((t) => typeof t !== "string" || !Object.hasOwn(journalTopics, t))
  )
    throw fail("Choose a Journal category from the list.");
  return [...new Set(value)];
}
export function topicsFor(db, id, edition = false) {
  const table = edition ? "journal_edition_topics" : "journal_draft_topics";
  return JSON.parse(
    db.prepare(`SELECT topics FROM ${table} WHERE id=?`).get(id)?.topics ||
      "[]",
  );
}
export function saveTopics(db, id, topics, edition = false) {
  const table = edition ? "journal_edition_topics" : "journal_draft_topics";
  db.prepare(
    `INSERT INTO ${table}(id,topics) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET topics=excluded.topics`,
  ).run(id, JSON.stringify(topics));
}
export function archiveFilters(query) {
  const q = text(query.q ?? "", 160, 0).replace(/\s+/gu, " ");
  const category = query.category || "",
    sort = query.sort || "relevance",
    region = query.region || "";
  if (
    typeof region !== "string" ||
    (region && !Object.hasOwn(journalRegions, region))
  )
    throw fail("Unknown Journal region.");
  if (query.country !== undefined && typeof query.country !== "string")
    throw fail("Unknown Journal country.");
  const country = (query.country || "").toUpperCase();
  if (country && !Object.hasOwn(journalCountries, country))
    throw fail("Unknown Journal country.");
  if (
    typeof category !== "string" ||
    (category && !Object.hasOwn(journalTopics, category))
  )
    throw fail("Unknown Journal category.");
  if (!["relevance", "newest", "oldest", "region"].includes(sort))
    throw fail("Unknown Journal sort.");
  if (query.portfolio !== undefined && !["0", "1"].includes(query.portfolio))
    throw fail("Invalid portfolio filter.");
  return {
    q,
    lang: journalLanguage(query.lang),
    category,
    region,
    country,
    sort,
    symbol: query.symbol ? symbol(query.symbol) : "",
    portfolio: query.portfolio === "1",
    page: integer(Number(query.page ?? 1), 1, 100000),
  };
}

const words = (s) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) || [];
const field = (s) => " " + words(s).join(" ") + " ";
function score(doc, terms) {
  let total = 0;
  for (const term of terms) {
    const prefix = " " + term;
    const hit = doc.fields.find(([, value]) => value.includes(prefix));
    if (!hit) return 0;
    total += hit[0] + (hit[1].includes(prefix + " ") ? 2 : 0);
  }
  return total || 1;
}
function matchExcerpt(blocks, terms, fallback) {
  if (!terms.length || terms.every((t) => field(fallback).includes(" " + t)))
    return fallback;
  let best = "",
    count = 0;
  for (const block of blocks) {
    const normalized = field(block);
    const hits = terms.filter((t) => normalized.includes(" " + t)).length;
    if (hits > count) {
      best = block;
      count = hits;
    }
    if (hits === terms.length) break;
  }
  if (!best) return fallback;
  const tokens = best.split(/\s+/);
  const at = tokens.findIndex((w) =>
    words(w).some((word) => terms.some((t) => word.startsWith(t))),
  );
  const start = Math.max(0, at - 8),
    end = Math.min(tokens.length, start + 31);
  return (
    (start ? "… " : "") +
    tokens.slice(start, end).join(" ") +
    (end < tokens.length ? " …" : "")
  );
}

export function createJournalArchive(db) {
  // Edition IDs are immutable. Re-read the live publication pointers on every request
  // so an unpublish or external Studio update takes effect immediately.
  const current = db.prepare(
    `SELECT r.id, a.slug, (t.id IS NOT NULL) AS hasGerman
     FROM articles a JOIN article_revisions r ON r.article_id = a.id AND r.revision = a.published_revision
     LEFT JOIN journal_edition_translations t ON t.id = r.id
     ORDER BY r.published_at DESC, a.slug`,
  );
  const edition = db.prepare("SELECT * FROM article_revisions WHERE id=?");
  const docs = new Map();
  function entries(language = "en") {
    // Validate translation availability through the cached English projection first.
    // Older editions can have a translation row whose required text is incomplete.
    if (language === "de") entries("en");
    const topicNames = journalTopicsFor(language);
    const regionNames = journalRegionsFor(language);
    const rows = current.all();
    const visible = new Set(rows.map((r) => r.id));
    for (const [key, doc] of docs) if (!visible.has(doc.id)) docs.delete(key);
    return rows
      .filter(
        ({ id }) =>
          language !== "de" ||
          docs.get(id + ":en")?.card.availableLanguages.includes("de"),
      )
      .map(({ id, slug, hasGerman }) => {
        const key = id + ":" + language;
        const cached = docs.get(key);
        if (cached?.hasGerman === hasGerman) return cached;
        const original = edition.get(id);
        const r = localizeArticle(
          {
            ...original,
            sources: JSON.parse(original.sources),
            scenario: { branches: JSON.parse(original.branches) },
          },
          hasGerman ? articleTranslations(db, id, true) : {},
          language,
        );
        const formatted = formatArticle(r.body, { language });
        const assets = articleAssets(db, id, r.symbol, true);
        const englishSections =
          language === "en"
            ? formatted.sections
            : formatArticle(original.body).sections;
        const geography = resolvedArticleGeography(
          db,
          id,
          { ...original, assets, sections: englishSections },
          true,
        );
        const manual = topicsFor(db, id, true);
        const categories = manual.length
          ? manual
          : suggestedTopics({
              ...original,
              sections: englishSections,
            });
        const globe = resolvedEditionGlobe(
          db,
          id,
          { ...original, assets },
          geography,
        );
        const card = {
          slug,
          symbol: r.symbol,
          coverage: articleCoverage(r.symbol),
          assets,
          categories,
          geography,
          globe,
          title: r.title,
          language: r.language,
          availableLanguages: r.availableLanguages,
          author: r.author,
          excerpt: formatted.excerpt,
          minutes: formatted.minutes,
          revision: r.revision,
          publishedAt: r.published_at,
        };
        const paragraphs = formatted.blocks
          .filter((b) => !b.heading && b.text)
          .map((b) => b.text);
        const fields = [
          [18, assets.map((a) => a.symbol).join(" ")],
          [12, r.title],
          [9, assets.map((a) => a.name).join(" ")],
          [7, `${geographyTerms(geography, language)} ${globeTagTerms(globe)}`.trim()],
          [6, categories.map((k) => topicNames[k]).join(" ")],
          [5, formatted.sections.map((s) => s.text).join(" ")],
          [2, formatted.plainText],
          [
            1,
            r.author +
              " " +
              r.sources.map((s) => s.title).join(" ") +
              " " +
              r.scenario.branches
                .map((b) => b.title + " " + b.condition)
                .join(" "),
          ],
        ].map(([w, s]) => [w, field(s)]);
        const regionSort = geography.regions
          .map((region) => regionNames[region])
          .sort((a, b) => a.localeCompare(b, language))[0];
        const doc = { id, hasGerman, card, fields, paragraphs, regionSort };
        docs.set(key, doc);
        return doc;
      });
  }
  return {
    cards(language = "en") {
      return entries(language).map(({ card }) => card);
    },
    search(filters, { holdings, pageSize = JOURNAL_PAGE_SIZE } = {}) {
      const terms = [...new Set(words(filters.q))];
      const facets = {},
        regionFacets = {},
        countryFacets = {},
        matches = [];
      let countBeforeCategory = 0,
        countBeforeRegion = 0,
        countBeforeCountry = 0;
      for (const doc of entries(filters.lang)) {
        const { card } = doc;
        if (
          filters.symbol &&
          !card.assets.some((a) => a.symbol === filters.symbol)
        )
          continue;
        if (
          filters.portfolio &&
          !card.assets.some(
            (a) =>
              holdings?.has(a.symbol) ||
              (a.isin && holdings?.has("isin:" + a.isin)),
          )
        )
          continue;
        const relevance = filters.q && !terms.length ? 0 : score(doc, terms);
        if (!relevance) continue;
        const matchesCategory =
          !filters.category || card.categories.includes(filters.category);
        const matchesRegion =
          !filters.region || card.geography.regions.includes(filters.region);
        const matchesCountry =
          !filters.country ||
          card.geography.countries.includes(filters.country);
        if (matchesRegion && matchesCountry) {
          countBeforeCategory++;
          for (const category of card.categories)
            facets[category] = (facets[category] || 0) + 1;
        }
        // Region links clear the selected country, so their counts include
        // every country under the remaining search, category and asset filters.
        if (matchesCategory) {
          countBeforeRegion++;
          for (const region of card.geography.regions)
            regionFacets[region] = (regionFacets[region] || 0) + 1;
        }
        if (matchesCategory && matchesRegion) {
          countBeforeCountry++;
          for (const country of card.geography.countries)
            countryFacets[country] = (countryFacets[country] || 0) + 1;
        }
        if (matchesCategory && matchesRegion && matchesCountry)
          matches.push({ doc, relevance });
      }
      matches.sort(
        (a, b) =>
          (filters.sort === "relevance" ? b.relevance - a.relevance : 0) ||
          (filters.sort === "region"
            ? (a.doc.regionSort || "\uffff").localeCompare(
                b.doc.regionSort || "\uffff",
                filters.lang,
              )
            : 0) ||
          (filters.sort === "oldest" ? 1 : -1) *
            (a.doc.card.publishedAt - b.doc.card.publishedAt) ||
          a.doc.card.slug.localeCompare(b.doc.card.slug),
      );
      const offset = (filters.page - 1) * pageSize;
      if (filters.page > 1 && offset >= matches.length)
        throw fail("Journal page not found.", 404);
      return {
        filters,
        total: matches.length,
        pages: Math.ceil(matches.length / pageSize),
        facets,
        regionFacets,
        countryFacets,
        countBeforeCategory,
        countBeforeRegion,
        countBeforeCountry,
        articles: matches.slice(offset, offset + pageSize).map(({ doc }) => ({
          ...doc.card,
          excerpt: matchExcerpt(doc.paragraphs, terms, doc.card.excerpt),
        })),
      };
    },
    categories(language = "en") {
      return [
        ...new Set(entries(language).flatMap(({ card }) => card.categories)),
      ].sort();
    },
    readingPosition(article) {
      const published = entries(article.language);
      const index = published.findIndex(
        ({ card }) => card.slug === article.slug,
      );
      const current =
        article.currentRevision == null ||
        article.revision === article.currentRevision;
      return {
        archivePage: index < 0 ? 1 : Math.floor(index / JOURNAL_PAGE_SIZE) + 1,
        earlier: index >= 0 && current ? published[index + 1]?.card : undefined,
      };
    },
    related(article) {
      const symbols = new Set(article.assets.map((a) => a.symbol));
      const nodes = new Set(article.globe?.nodes || []);
      const theaters = new Set(article.globe?.theaters || []);
      const countries = new Set(article.geography?.countries || []);
      const regions = new Set(
        (article.geography?.regions || []).filter((r) => r !== "global"),
      );
      return entries(article.language)
        .filter(({ card }) => card.slug !== article.slug)
        .map(({ card }) => ({
          card,
          rank:
            card.assets.filter((a) => symbols.has(a.symbol)).length * 5 +
            ((card.globe?.nodes || []).filter((n) => nodes.has(n)).length +
              (card.globe?.theaters || []).filter((t) => theaters.has(t)).length) *
              4 +
            (card.geography?.countries || []).filter((c) => countries.has(c))
              .length *
              2 +
            (card.geography?.regions || []).filter((r) => regions.has(r))
              .length +
            card.categories.filter((c) => article.categories.includes(c))
              .length,
        }))
        .filter((x) => x.rank)
        .sort((a, b) => b.rank - a.rank || (b.card.publishedAt || 0) - (a.card.publishedAt || 0))
        .slice(0, 2)
        .map((x) => x.card);
    },
  };
}
