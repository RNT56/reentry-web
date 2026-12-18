import { formatArticle } from "../../domain/article-format.js";
import { esc } from "../../shared/format.js";
import { icon } from "../../shared/ui.js";

function reviewText(job, context, blocked) {
  const { content, title } = job.result;
  if (!content) return "";
  const selection = job.writing.selection || context?.text;
  const original = selection || job.article.body;
  const language = job.article.language === "de" ? "de" : "en";
  const article = (text) =>
    formatArticle(text, { language }).html.replace(/ id="passage-\d+"/g, "");
  const apply = (mode, label, primary = false) =>
    `<button type="button" class="${primary ? "primary" : "secondary"}" data-writing-apply="${mode}" ${blocked ? "disabled" : ""}>${label}</button>`;
  const selected = !!context?.text;
  return `<div class="writing-apply-actions">
    ${context ? apply("selection", selected ? "Replace selection" : "Insert at cursor", selected) : ""}
    ${job.article.body ? apply("append", "Append to article", !selected) : ""}
    ${apply("replace", job.article.body ? "Replace article" : "Use as article", !job.article.body)}
    <button type="button" class="link" data-writing-copy>Copy suggestion</button>
  </div>
  ${title ? `<div class="writing-suggested-title"><span>Suggested title</span><b lang="${language}">${esc(title)}</b><button type="button" class="link" data-writing-title ${blocked ? "disabled" : ""}>Use title</button></div>` : ""}
  <div class="writing-compare" lang="${language}">
    ${original ? `<details class="writing-original"><summary lang="en" class="disclosure-summary">Compare with original ${selection ? "passage" : "article"}</summary><div class="writing-proposal-text">${selection ? `<p class="writing-original-selection">${esc(selection)}</p>` : article(original)}</div></details>` : ""}
    <article><h3 class="suggestion-label" lang="en">Suggestion</h3><div class="writing-proposal-text">${article(content)}</div></article>
  </div>`;
}
export function writingReview(job, { context, stale, applied, task }) {
  const result = job.result;
  const issues = result.issues || [];
  const notice = applied
    ? '<p class="writing-review-clear">Applied to your draft. Use Undo in the editor to revert.</p>'
    : stale
      ? '<p class="writing-stale">This request used an earlier draft. You can copy the suggestion or run a new task on the current text.</p>'
      : "";
  return `<section class="writing-proposal">
    <div class="writing-result-heading"><span class="eyebrow">${esc(task)}</span><span>${esc(job.model)}</span></div>
    <p class="writing-result-summary">${esc(result.summary)}</p>${notice}
    ${reviewText(job, context, stale || applied)}
    ${issues.length ? `<div class="writing-review-issues">${issues.map((issue, i) => `<article class="writing-review-issue"><span class="eyebrow">${esc(issue.category)}</span>${issue.quote ? `<blockquote>${esc(issue.quote)}</blockquote>` : ""}<p>${esc(issue.explanation)}</p>${issue.replacement ? `<div class="writing-correction">${esc(issue.replacement)}</div><button type="button" class="link" data-writing-correct="${i}" ${stale ? "disabled" : ""}>Apply correction ${icon("arrow")}</button>` : ""}</article>`).join("")}</div>` : !result.content ? '<p class="writing-review-clear">No outstanding corrections.</p>' : ""}
    <footer><button type="button" class="link" data-inspect-writing-job="${esc(job.id)}">Inspect request and context</button>
    <button type="button" class="link" data-return-writing>Back to manuscript ${icon("arrow")}</button></footer>
  </section>`;
}
