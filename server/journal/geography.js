import {
  inferJournalGeography,
  validateJournalGeography,
} from "../../src/domain/journal-geography.js";
import { formatArticle } from "../../src/domain/article-format.js";
import { inferJournalDraftGeography } from "../../src/domain/journal-draft-geography.js";
import { fail } from "../platform/util.js";

export function geographyFor(db, id, edition = false) {
  const table = edition
    ? "journal_edition_geography"
    : "journal_draft_geography";
  const row = db.prepare(`SELECT geography FROM ${table} WHERE id=?`).get(id);
  return row ? JSON.parse(row.geography) : undefined;
}

export function validateGeography(
  value,
  { includeCountryRegions = false } = {},
) {
  if (value === null || value === undefined) return undefined;
  try {
    return validateJournalGeography(value, { includeCountryRegions });
  } catch (error) {
    throw fail(error.message);
  }
}

export function saveGeography(db, id, value, edition = false) {
  const table = edition
    ? "journal_edition_geography"
    : "journal_draft_geography";
  if (value === undefined) {
    db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
    return;
  }
  db.prepare(
    `INSERT INTO ${table}(id,geography) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET geography=excluded.geography`,
  ).run(id, JSON.stringify(value));
}

export function resolvedArticleGeography(db, id, article, edition = false) {
  const manual = geographyFor(db, id, edition);
  return manual
    ? validateJournalGeography(manual)
    : suggestedArticleGeography(article);
}

export function suggestedArticleGeography(article) {
  return inferJournalGeography({
    ...article,
    sections: article.sections ?? formatArticle(article.body).sections,
  });
}

export function resolvedDraftGeography(draft, geography = draft.geography) {
  return geography
    ? validateJournalGeography(geography)
    : inferJournalDraftGeography(draft);
}

export function articleCoverage(symbol) {
  return symbol ? "asset" : "macro";
}

export function validateArticleCoverage(value, fallback = "asset") {
  const coverage = value ?? fallback;
  if (!["asset", "macro"].includes(coverage))
    throw fail("Choose asset research or economic research.");
  return coverage;
}
