import { assetRoute } from "../../app/router.js";
import { journalText, journalTopicsFor } from "./language.js";
import { esc } from "../../shared/format.js";
import { icon } from "../../shared/icons.js";
import { monogram } from "../../shared/ui.js";
import {
  journalCountries,
  journalCountryName,
  journalRegionsFor,
} from "../../domain/journal-geography.js";

const editionDates = Object.fromEntries(
  ["en", "de"].map((language) => [
    language,
    new Intl.DateTimeFormat(language === "de" ? "de-DE" : "en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }),
  ]),
);
export function editionDate(value, language = "en") {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? date.toString()
    : editionDates[language === "de" ? "de" : "en"].format(date);
}

export function assetMarks(
  article,
  language = article.language || "en",
  { showNames = false } = {},
) {
  const [primary, ...related] = (
    article.assets || [{ symbol: article.symbol }]
  ).filter((asset) => asset?.symbol);
  if (!primary) return "";
  const t = (value) => journalText(language, value);
  function tag(asset, role) {
    const title = [asset.name, asset.exchange, t(role)]
      .filter(Boolean)
      .join(" · ");
    const name = showNames && asset.name !== asset.symbol ? asset.name : "";
    return `<span class="journal-asset" title="${esc(title)}">${monogram(asset)}<span class="journal-asset-text">${esc(asset.symbol)}${name ? ` <span class="journal-asset-name">${esc(name)}</span>` : ""}</span></span>`;
  }
  return `<dl class="edition-assets${related.length ? " has-related" : ""}">
    <dt${related.length || showNames ? "" : ' class="sr-only"'}>${t("Primary")}</dt>
    <dd>${tag(primary, "Primary asset")}</dd>
    ${related.length ? `<dt>${t("Related")}</dt><dd>${related.map((asset) => tag(asset, "Related asset")).join(" ")}</dd>` : ""}
  </dl>`;
}

export function editionGeography(
  article,
  language = article.language || "en",
  regionOrder = false,
) {
  const { countries = [], regions = [] } = article.geography || {};
  const names = journalRegionsFor(language);
  const countryRegions = new Set(
    countries.map((code) => journalCountries[code]?.region),
  );
  const countryNames = countries.map((code) =>
    journalCountryName(code, language),
  );
  if (regionOrder && !regions.length)
    return [journalText(language, "Region unspecified"), ...countryNames].join(
      " · ",
    );
  if (regionOrder)
    return [
      ...regions
        .map((id) => names[id])
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, language)),
      ...countryNames,
    ].join(" · ");
  return [
    ...countryNames,
    ...regions.filter((id) => !countryRegions.has(id)).map((id) => names[id]),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function editionPath(slug, revision, returnTo, language = "en") {
  const path = "/journal/" + encodeURIComponent(slug);
  const query = new URLSearchParams();
  if (revision != null) query.set("v", revision);
  if (returnTo) query.set("from", returnTo);
  if (language === "de") query.set("lang", "de");
  return path + (query.size ? "?" + query : "");
}

export function chartAndAnalysis(symbol, language = "en") {
  if (!symbol) return "";
  const t = (value) => journalText(language, value);
  return `<a href="/${esc(assetRoute("explore", symbol, { view: "chart" }))}" aria-label="${esc(symbol)} ${t("chart")}">${t("Chart")} ${icon("arrowUpRight")}</a><a href="/${esc(assetRoute("explore", symbol, { view: "evidence" }))}" aria-label="${esc(symbol)} ${t("research and analysis")}">${t("Analysis")} ${icon("arrowUpRight")}</a>`;
}

export function editionList(
  articles,
  authorName,
  {
    lead = true,
    signedIn = false,
    workspace = false,
    returnTo,
    language = "en",
    regionOrder = false,
  } = {},
) {
  const t = (value) => journalText(language, value);
  if (!articles.length)
    return `<p class="journal-index-empty">${t("No published editions yet.")}</p>`;

  const topics = journalTopicsFor(language);
  const shortDate = new Intl.DateTimeFormat(
    language === "de" ? "de-DE" : "en-GB",
    {
      day: "2-digit",
      month: "short",
      timeZone: "UTC",
    },
  );
  const entries = articles.map((article) => {
    const id = "edition-" + article.slug;
    const archive = returnTo || (workspace ? "#/journal" : "/journal");
    let backTo;
    if (workspace) {
      const queryAt = archive.indexOf("?");
      const path = queryAt < 0 ? archive : archive.slice(0, queryAt);
      const query = new URLSearchParams(
        queryAt < 0 ? "" : archive.slice(queryAt + 1),
      );
      query.set("entry", article.slug);
      backTo = path + "?" + query;
    } else backTo = archive.split("#")[0] + "#" + encodeURIComponent(id);
    return {
      article,
      id,
      href: editionPath(
        article.slug,
        null,
        returnTo || workspace ? backTo : undefined,
        language,
      ),
      date: article.publishedAt == null ? null : new Date(article.publishedAt),
    };
  });

  const index =
    entries.length > 1
      ? `<nav class="edition-index" data-edition-index aria-label="${t("Edition index")}">
        <h2>${t("Edition index")}</h2>
        <div class="edition-index-links">${entries
          .map(({ article, id, href, date }) => {
            const label = [
              date && editionDate(date, language),
              article.symbol,
              article.title,
            ]
              .filter(Boolean)
              .join(" · ");
            return `<a href="${esc(workspace ? href : "#" + id)}" data-edition-jump aria-label="${esc(label)}" title="${esc(article.title)}">
            <span class="edition-index-tick" aria-hidden="true"></span>
            <span class="edition-index-meta"><span>${date ? shortDate.format(date) : t("Edition")}</span><b>${esc(article.symbol || t("Economy & policy"))}</b></span>
            <span class="edition-index-title">${esc(article.title)}</span>
          </a>`;
          })
          .join("")}</div>
      </nav>`
      : "";

  const chipIndex = workspace
    ? -1
    : entries.findIndex(({ article }) =>
        article.categories?.includes("semiconductors"),
      );
  const stops = entries
    .map(({ article: a, id, date, href }, i) => {
      const categories = (a.categories || [])
        .map((key) => topics[key])
        .filter(Boolean);
      const details = [
        a.author || authorName,
        a.revision != null && `${t("Edition")} ${a.revision}`,
        a.minutes && `${a.minutes} ${t("min read")}`,
      ].filter(Boolean);
      const geography = editionGeography(a, language, regionOrder);
      const marks = assetMarks(a, language);
      return `<li class="edition-stop" id="${esc(id)}" data-edition-stop>
      <div class="edition-story">
        <a class="journal-entry-row journal-public-card${lead && i === 0 ? " edition-lead" : ""}" href="${esc(href)}">
          <div class="journal-entry-copy"${i === chipIndex ? " data-chip-story" : ""}>
            <div class="edition-dateline">
              ${date ? `<time datetime="${date.toISOString()}">${editionDate(date, language)}</time>` : ""}
              ${categories.length ? `<span>${esc(categories.join(" · "))}</span>` : ""}
            </div>
            ${geography ? `<p class="edition-geography" aria-label="${t("Geographic coverage")}">${esc(geography)}</p>` : ""}
            <h2>${esc(a.title)}</h2>
            ${a.excerpt ? `<p>${esc(a.excerpt)}</p>` : ""}
            <div class="edition-colophon">${marks}
              ${details.length ? `<span>${details.map(esc).join(" · ")}</span>` : ""}
            </div>
          </div>
          <span class="journal-entry-arrow" aria-hidden="true">${icon("arrowUpRight")}</span>
        </a>
        ${signedIn && a.symbol ? `<nav class="journal-entry-actions" aria-label="${esc(a.symbol)} ${t("Workspace")}"><strong>${esc(a.symbol)}</strong>${chartAndAnalysis(a.symbol, language)}</nav>` : ""}
      </div>
    </li>`;
    })
    .join("");
  return `<div class="edition-timeline">${index}<ol class="edition-list" data-edition-list>${stops}</ol></div>`;
}
