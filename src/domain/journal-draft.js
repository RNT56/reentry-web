import { translatedSources } from "./journal-translations.js";

export const journalDraftTitle = (draft) =>
  draft.title || draft.translations?.de?.title || "Untitled article";

export const journalDraftLanguage = (draft) =>
  !draft.title &&
  !draft.body &&
  (draft.translations?.de?.title || draft.translations?.de?.body)
    ? "de"
    : "en";

export function journalDraftInLanguage(draft, language) {
  if (language === "en") return draft;
  const translated = draft.translations?.de || {};
  const sources = translatedSources(draft.sources, translated.sources);
  return {
    ...draft,
    title: translated.title || "",
    body: translated.body || "",
    branches: draft.branches.map((branch) => ({
      ...branch,
      title: "",
      condition: "",
      invalidation: "",
      passage: "",
      ...translated.branches?.find((item) => item.eventKey === branch.eventKey),
    })),
    sources: draft.sources.map((source, index) => ({
      ...source,
      title: sources[index]?.title || "",
    })),
  };
}

// Numbers, event keys and source URLs belong to both language versions.
export function updateJournalDraftLanguage(draft, edited, language) {
  if (language === "en") return edited;
  const sources = translatedSources(edited.sources, draft.sources);
  return {
    ...edited,
    title: draft.title,
    body: draft.body,
    branches: edited.branches.map((branch) => {
      const english = draft.branches.find(
        (item) => item.eventKey === branch.eventKey,
      );
      return {
        ...branch,
        title: english?.title || "",
        condition: english?.condition || "",
        invalidation: english?.invalidation || "",
        passage: english?.passage || "",
      };
    }),
    sources: edited.sources.map((source, index) => ({
      ...source,
      title: sources[index]?.title || "",
    })),
    translations: {
      ...draft.translations,
      de: {
        title: edited.title,
        body: edited.body,
        branches: edited.branches.map(
          ({ eventKey, title, condition, invalidation, passage }) => ({
            eventKey,
            title,
            condition,
            invalidation,
            passage,
          }),
        ),
        sources: edited.sources,
      },
    },
  };
}
