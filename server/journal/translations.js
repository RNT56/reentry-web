import { fail, text, safeURL } from "../platform/util.js";
import { validateBranches } from "../ai/contract.js";
import { translatedSources } from "../../src/domain/journal-translations.js";
import {
  articleContainsPassage,
  formatArticle,
} from "../../src/domain/article-format.js";

export function journalLanguage(value = "en") {
  if (!["en", "de"].includes(value)) throw fail("Choose English or German.");
  return value;
}

export function articleTranslations(db, id, edition = false) {
  const table = edition
    ? "journal_edition_translations"
    : "journal_draft_translations";
  const row = db.prepare(`SELECT content FROM ${table} WHERE id=?`).get(id);
  return row ? JSON.parse(row.content) : {};
}

export function saveTranslations(db, id, translations, edition = false) {
  const table = edition
    ? "journal_edition_translations"
    : "journal_draft_translations";
  db.prepare(
    `INSERT INTO ${table}(id,content) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET content=excluded.content`,
  ).run(id, JSON.stringify(translations));
}

export function validateTranslations(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => key !== "de")
  )
    throw fail("Use a German Journal translation.");
  if (!value.de) return {};
  const de = value.de;
  if (typeof de !== "object" || Array.isArray(de))
    throw fail("Invalid German translation.");
  const branches = de.branches ?? [];
  const sources = de.sources ?? [];
  if (
    !Array.isArray(branches) ||
    branches.length > 12 ||
    !Array.isArray(sources) ||
    sources.length > 20
  )
    throw fail("Invalid German translation references.");
  const result = {
    title: text(de.title ?? "", 200, 0),
    body: text(de.body ?? "", 40000, 0),
    branches: branches.map((branch) => {
      if (!branch || typeof branch !== "object" || Array.isArray(branch))
        throw fail("Invalid German scenario reference.");
      return {
        eventKey: text(branch.eventKey, 100),
        title: text(branch.title ?? "", 120, 0),
        condition: text(branch.condition ?? "", 600, 0),
        invalidation: text(branch.invalidation ?? "", 400, 0),
        passage: text(branch.passage ?? "", 2000, 0),
      };
    }),
    sources: sources.map((source) => {
      if (!source || typeof source !== "object" || Array.isArray(source))
        throw fail("Invalid German source reference.");
      return {
        url: text(source.url, 2000),
        title: text(source.title ?? "", 300, 0),
      };
    }),
  };
  if (
    new Set(result.branches.map((b) => b.eventKey)).size !==
    result.branches.length
  )
    throw fail("Each German reference must be unique.");
  return { de: result };
}

export function completeTranslation(translation, branches = [], sources = []) {
  return (
    !!translation?.title?.trim() &&
    translation.body?.trim().length >= 20 &&
    translation.branches?.length === branches.length &&
    branches.every((branch) => {
      const translated = translation.branches.find(
        (item) => item.eventKey === branch.eventKey,
      );
      return (
        translated?.title &&
        translated.condition &&
        (!branch.invalidation || translated.invalidation) &&
        translated.passage &&
        articleContainsPassage(translation.body, translated.passage)
      );
    }) &&
    translation.sources?.length === sources.length &&
    translatedSources(sources, translation.sources).every((item) => item?.title)
  );
}

export function reconcileTranslations(translations, branches, sources) {
  if (!translations.de) return translations;
  return {
    ...translations,
    de: {
      ...translations.de,
      branches: translations.de.branches.filter((item) =>
        branches.some((branch) => branch.eventKey === item.eventKey),
      ),
      sources: translatedSources(sources, translations.de.sources).filter(
        Boolean,
      ),
    },
  };
}

export function requireGermanTranslation(translations, branches, sources) {
  if (!completeTranslation(translations.de, branches, sources))
    throw fail(
      "Complete the German title, article, scenario passages and source titles before publishing.",
    );
}

export function localizeArticle(article, translations, language = "en") {
  const availableLanguages = [
    "en",
    ...(completeTranslation(
      translations.de,
      article.scenario?.branches || [],
      article.sources || [],
    )
      ? ["de"]
      : []),
  ];
  if (language === "de" && !availableLanguages.includes("de"))
    throw fail("This edition's German translation is not available yet.", 404);
  if (language === "en") return { ...article, language, availableLanguages };
  const translated = translations.de;
  const sourceTranslations = translatedSources(
    article.sources,
    translated.sources,
  );
  return {
    ...article,
    title: translated.title,
    body: translated.body,
    language,
    availableLanguages,
    sources: article.sources.map((source, index) => ({
      ...source,
      title: sourceTranslations[index].title,
    })),
    scenario: {
      ...article.scenario,
      title: translated.title,
      branches: article.scenario.branches.map((branch) => ({
        ...branch,
        ...translated.branches.find(
          (item) => item.eventKey === branch.eventKey,
        ),
      })),
    },
  };
}

// Keep locale text optional while an author builds either language first.
// Scenario identities and numeric metadata retain their publication constraints.
export function validateDraftBranches(value) {
  if (!Array.isArray(value) || value.length > 12)
    throw fail("Use at most twelve scenario branches.");
  const branches = value.map((branch) => {
    if (!branch || typeof branch !== "object" || Array.isArray(branch))
      throw fail("Invalid draft scenario.");
    return {
      ...branch,
      title: text(branch.title ?? "", 120, 0),
      condition: text(branch.condition ?? "", 600, 0),
      invalidation: text(branch.invalidation ?? "", 400, 0),
      passage: text(branch.passage ?? "", 2000, 0),
    };
  });
  const checked = validateBranches(
    branches.map((branch) => ({
      ...branch,
      title: branch.title || "Draft",
      condition: branch.condition || "Draft",
    })),
  );
  return checked.map((branch, index) => ({
    ...branch,
    title: branches[index].title,
    condition: branches[index].condition,
  }));
}

export function validateDraftSources(value) {
  if (!Array.isArray(value) || value.length > 20)
    throw fail("Use at most twenty public source references.");
  return value
    .map((source) => {
      if (!source || typeof source !== "object" || Array.isArray(source))
        throw fail("Invalid draft source.");
      return {
        title: text(source.title ?? "", 300, 0),
        url: safeURL(source.url),
      };
    })
    .filter((source) => source.url);
}

export function requireDistinctArticleProse(englishBody, germanBody) {
  const proseWords = (body) =>
    formatArticle(body)
      .blocks.filter((block) => !block.heading)
      .map((block) => block.text)
      .join(" ")
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) || [];
  const english = proseWords(englishBody);
  const german = proseWords(germanBody);
  const prose = english.filter((word) => /\p{L}/u.test(word));
  if (prose.length >= 4 && english.join(" ") === german.join(" "))
    throw fail(
      "Write or generate a complete translation before publishing. The English and German article prose is identical.",
    );
}
