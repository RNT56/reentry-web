import { text } from "../platform/util.js";
import { articleAssets } from "../journal/assets.js";
import {
  articleTranslations,
  journalLanguage,
} from "../journal/translations.js";
import {
  geographyFor,
  resolvedDraftGeography,
  validateGeography,
} from "../journal/geography.js";
import {
  journalCountryName,
  journalRegionsFor,
} from "../../src/domain/journal-geography.js";

// Callers supply an author-owned draft. Geography stays editorial metadata,
// separate from the stored sources that can support factual claims.
export function manuscriptGeography(db, article, value = {}) {
  const language = journalLanguage(value.language ?? value.lang);
  const snapshot = value.manuscript || {};
  const translations = articleTranslations(db, article.id);
  const german =
    snapshot.translations?.de ?? value.translations?.de ?? translations.de;
  const draft = {
    title: text(snapshot.title ?? article.title ?? "", 200, 0),
    body: text(snapshot.body ?? article.body ?? "", 40000, 0),
    symbol: article.symbol,
    assets: article.assets || articleAssets(db, article.id, article.symbol),
    translations: german
      ? {
          de: {
            title: text(german.title ?? "", 200, 0),
            body: text(german.body ?? "", 40000, 0),
          },
        }
      : {},
  };
  if (language === "de") {
    draft.translations.de = {
      title: text(value.title ?? draft.translations.de?.title ?? "", 200, 0),
      body: text(value.body ?? draft.translations.de?.body ?? "", 40000, 0),
    };
  } else {
    draft.title = text(value.title ?? draft.title, 200, 0);
    draft.body = text(value.body ?? draft.body, 40000, 0);
  }
  const manual = Object.hasOwn(value, "geography")
    ? validateGeography(value.geography)
    : geographyFor(db, article.id);
  const geography = resolvedDraftGeography(draft, manual);
  const regions = journalRegionsFor(language);
  return {
    source: manual === undefined ? "inferred" : "manual",
    ...geography,
    labels: [
      ...geography.regions.map((region) => regions[region]),
      ...geography.countries.map((country) =>
        journalCountryName(country, language),
      ),
    ],
    epistemic:
      "Editorial geographic scope only. Inferred labels are suggestions from the manuscript and linked assets, not verified evidence. Author selections also establish scope, not facts about a place.",
  };
}
