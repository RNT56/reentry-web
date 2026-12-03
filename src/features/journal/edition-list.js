import { assetRoute } from "../../app/router.js";
import { journalText, journalTopicsFor } from "./language.js";
import { esc } from "../../shared/format.js";
import { icon } from "../../shared/icons.js";

export const editionDate = (value, language = "en") =>
  new Date(value).toLocaleDateString(language === "de" ? "de-DE" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

const mark = (symbol) =>
  `<span class="journal-asset"><img src="https://assets.parqet.com/logos/symbol/${encodeURIComponent(symbol)}?format=png&amp;size=128" alt="" loading="lazy"><span>${esc(symbol)}</span></span>`;
export const assetMarks = (article, language = article.language || "en") =>
  (article.assets || [{ symbol: article.symbol }])
    .map(
      (asset, index) =>
        `<span class="journal-linked-asset" title="${esc([asset.name, asset.exchange, journalText(language, index ? "Related asset" : "Primary asset")].filter(Boolean).join(" · "))}">${mark(asset.symbol)}${index ? `<small>${journalText(language, "Related")}</small>` : ""}</span>`,
    )
    .join("");

export function editionPath(slug, revision, returnTo, language = "en") {
  const path = "/journal/" + encodeURIComponent(slug);
  const query = new URLSearchParams();
  if (revision != null) query.set("v", revision);
  if (returnTo) query.set("from", returnTo);
  if (language === "de") query.set("lang", "de");
  return path + (query.size ? "?" + query : "");
}

export function chartAndAnalysis(symbol, language = "en") {
  const t = (value) => journalText(language, value);
  return `<a href="/${esc(assetRoute("explore", symbol, { view: "chart" }))}" aria-label="${esc(symbol)} ${t("chart")}">${t("Chart")} ${icon("arrowUpRight")}</a><a href="/${esc(assetRoute("explore", symbol, { view: "evidence" }))}" aria-label="${esc(symbol)} ${t("research and analysis")}">${t("Analysis")} ${icon("arrowUpRight")}</a>`;
}

export function editionList(
  articles,
  authorName,
  { lead = true, signedIn = false, returnTo, language = "en" } = {},
) {
  const t = (value) => journalText(language, value);
  const journalTopics = journalTopicsFor(language);
  if (!articles.length)
    return `<p class="journal-index-empty">${t("No published editions yet.")}</p>`;
  return `<div class="edition-list">${articles
    .map((a, index) => {
      const author = a.author || authorName;
      const card = `<a class="journal-entry-row journal-public-card${lead && index === 0 ? " edition-lead" : ""}" href="${esc(editionPath(a.slug, a.revision, returnTo, language))}"><div class="journal-entry-copy"><div class="journal-entry-meta">${a.categories?.length ? `<span class="journal-entry-category">${a.categories.map((k) => esc(journalTopics[k])).join(" · ")}</span>` : ""}${a.publishedAt != null ? `<time datetime="${new Date(a.publishedAt).toISOString()}">${editionDate(a.publishedAt, language)}</time>` : ""}${author ? `<span>${esc(author)}</span>` : ""}${a.revision != null ? `<span>${t("Edition")} ${esc(a.revision)}${a.minutes ? ` · ${esc(a.minutes)} ${t("min read")}` : ""}</span>` : ""}</div><h2>${esc(a.title)}</h2>${a.excerpt ? `<p>${esc(a.excerpt)}</p>` : ""}<div class="edition-assets">${assetMarks(a, language)}</div></div><span class="journal-entry-arrow" aria-hidden="true">${icon("arrow")}</span></a>`;
      return signedIn
        ? `<div class="journal-archive-entry">${card}<nav class="journal-entry-actions" aria-label="${esc(a.symbol)} workspace"><strong>${esc(a.symbol)}</strong>${chartAndAnalysis(a.symbol, language)}</nav></div>`
        : card;
    })
    .join("")}</div>`;
}

export function bindEditionLogos(root) {
  root.querySelectorAll(".journal-asset img").forEach((img) => {
    img.addEventListener(
      "error",
      () => {
        img.hidden = true;
      },
      { once: true },
    );
    if (img.complete && !img.naturalWidth) img.hidden = true;
  });
}
