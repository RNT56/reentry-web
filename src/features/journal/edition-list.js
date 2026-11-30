import { esc } from "../../shared/format.js";
import { icon } from "../../shared/icons.js";

export const editionDate = (value) =>
  new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

const mark = (symbol) =>
  `<span class="journal-asset"><img src="https://assets.parqet.com/logos/symbol/${encodeURIComponent(symbol)}?format=png&amp;size=128" alt="" loading="lazy"><span>${esc(symbol)}</span></span>`;
export const assetMarks = (article) =>
  (article.assets || [{ symbol: article.symbol }])
    .map(
      (asset, index) =>
        `<span class="journal-linked-asset" title="${esc([asset.name, asset.exchange, index ? "Related asset" : "Primary asset"].filter(Boolean).join(" · "))}">${mark(asset.symbol)}${index ? "<small>Related</small>" : ""}</span>`,
    )
    .join("");

export function editionPath(slug, revision) {
  const path = "/journal/" + encodeURIComponent(slug);
  return revision == null ? path : path + "?v=" + encodeURIComponent(revision);
}

export function editionList(articles, authorName) {
  if (!articles.length)
    return '<p class="journal-index-empty">No published editions yet.</p>';
  return `<div class="edition-list">${articles
    .map((a, index) => {
      const author = a.author || authorName;
      return `<a class="journal-entry-row journal-public-card${index === 0 ? " edition-lead" : ""}" href="${esc(editionPath(a.slug, a.revision))}"><div class="journal-entry-copy"><div class="journal-entry-meta">${a.publishedAt != null ? `<time datetime="${new Date(a.publishedAt).toISOString()}">${editionDate(a.publishedAt)}</time>` : ""}${author ? `<span>${esc(author)}</span>` : ""}${a.revision != null ? `<span>Edition ${esc(a.revision)}</span>` : ""}</div><h2>${esc(a.title)}</h2>${a.excerpt ? `<p>${esc(a.excerpt)}</p>` : ""}<div class="edition-assets">${assetMarks(a)}</div></div><span class="journal-entry-arrow" aria-hidden="true">${icon("arrow")}</span></a>`;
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
