import { esc } from "../../src/shared/format.js";
import { icon } from "../../src/shared/icons.js";
import {
  editionDate,
  editionPath,
} from "../../src/features/journal/edition-list.js";
import { journalText } from "../../src/features/journal/language.js";

export function chronologicalContext(returnTo) {
  if (!returnTo) return true;
  if (typeof returnTo !== "string" || !/^\/journal(?:[?#]|$)/.test(returnTo))
    return false;
  const context = new URL(returnTo, "https://journal.invalid");
  return (
    [...context.searchParams.keys()].every(
      (key) => key === "lang" || key === "page",
    ) &&
    (!context.searchParams.has("page") ||
      /^[1-9]\d*$/.test(context.searchParams.get("page")))
  );
}

export function earlierReading(article, language = "en") {
  if (!article) return "";
  const t = (value) => journalText(language, value);
  return `<nav class="journal-continuation" aria-label="${t("Continue through the Journal")}">
    <a href="${esc(editionPath(article.slug, undefined, undefined, language))}">
      <span class="journal-continuation-meta"><span>${t("Earlier in the Journal")}</span><time datetime="${new Date(article.publishedAt).toISOString()}">${editionDate(article.publishedAt, language)}</time></span>
      <span class="journal-continuation-title">${esc(article.title)}</span>
      <span class="journal-continuation-arrow" aria-hidden="true">${icon("arrowRight")}</span>
    </a>
  </nav>`;
}
