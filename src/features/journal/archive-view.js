import { esc } from "../../shared/format.js";
import { icon } from "../../shared/icons.js";
import { journalLanguage, journalText, journalTopicsFor } from "./language.js";
import {
  journalCountryName,
  journalRegionsFor,
} from "../../domain/journal-geography.js";
import {
  chartAndAnalysis,
  editionDate,
  editionList,
  editionPath,
} from "./edition-list.js";

export function archiveURL(filters = {}, workspace = false) {
  const values = new URLSearchParams();
  for (const key of [
    "q",
    "symbol",
    "category",
    "region",
    "country",
    "sort",
    "portfolio",
    "page",
    "lang",
    "entry",
  ]) {
    const v = filters[key];
    if (
      v &&
      !(key === "page" && Number(v) === 1) &&
      !(key === "sort" && v === "relevance") &&
      !(key === "lang" && v !== "de")
    )
      values.set(key, key === "portfolio" ? "1" : v);
  }
  return (
    (workspace ? "#/journal" : "/journal") + (values.size ? "?" + values : "")
  );
}

export function journalReturnURL(value, language) {
  if (typeof value !== "string") return "/journal";
  const match = /^(\/journal|#\/journal)(?:\?([^#]*))?(#edition-[^#]*)?$/.exec(
    value,
  );
  if (!match) return "/journal";
  const filters = Object.fromEntries(new URLSearchParams(match[2] || ""));
  if (language !== undefined) filters.lang = journalLanguage(language);
  const path = archiveURL(filters, match[1].startsWith("#"));
  return (path.startsWith("#") ? "/" + path : path) + (match[3] || "");
}

export function assetReadingLinks(
  article,
  language = article.language || "en",
) {
  const assets = (article.assets || [{ symbol: article.symbol }]).filter(
    (asset) => asset.symbol,
  );
  if (!assets.length) return "";
  const t = (value) => journalText(language, value);
  return `<nav class="journal-asset-actions" aria-label="${t("Asset charts and analysis")}"><h2>${t("Explore in Reentry")}</h2><ul>${assets.map((a) => `<li><strong>${esc(a.symbol)}</strong>${chartAndAnalysis(a.symbol, language)}</li>`).join("")}</ul></nav>`;
}

export function relatedReading(articles, { returnTo, language = "en" } = {}) {
  const t = (value) => journalText(language, value);
  if (!articles?.length) return "";
  return `<nav class="journal-related" aria-label="${t("Related reading")}"><h2>${t("Related reading")}</h2>${articles.map((a) => `<a href="${esc(editionPath(a.slug, null, returnTo, language))}"><small>${[a.symbol, a.minutes && `${a.minutes} ${t("min read")}`].filter(Boolean).map(esc).join(" · ")}</small><span>${esc(a.title)} ${icon("arrowUpRight")}</span></a>`).join("")}</nav>`;
}

export function archiveCover(language, category, newest, pending = false) {
  const t = (value) => journalText(language, value);
  const journalTopics = journalTopicsFor(language);
  // The 3:1 artwork covers a roughly 200px-tall mobile frame before cropping.
  return `<header class="journal-frontispiece">
    <img src="/journal-tide.webp" srcset="/journal-tide-640.webp 640w, /journal-tide-1200.webp 1200w, /journal-tide-1440.webp 1440w, /journal-tide.webp 1920w" sizes="(max-width: 760px) max(600px, 92vw), (max-width: 1380px) calc(100vw - clamp(36px, 8vw, 104px)), 1276px" alt="" width="1920" height="640" fetchpriority="high">
    <div class="journal-frontispiece-copy">
      <p class="journal-imprint">${t("Independent investment research")}</p>
      <h1>${Object.hasOwn(journalTopics, category) ? esc(journalTopics[category]) : "Reentry <em>Journal</em>"}</h1>
      ${pending ? `<p class="journal-cover-date" role="status">${t("Loading editions…")}</p>` : newest != null ? `<p class="journal-cover-date">${t("Latest publication")} <time datetime="${new Date(newest).toISOString()}">${editionDate(newest, language)}</time></p>` : ""}
    </div>
  </header>`;
}

export function archiveView(
  data,
  { signedIn = false, workspace = false } = {},
) {
  const {
    articles,
    authorName,
    filters = {},
    total,
    facets = {},
    regionFacets = {},
    countryFacets = {},
    pages = 1,
    countBeforeCategory = total,
    countBeforeRegion = total,
  } = data;
  const language = journalLanguage(filters.lang);
  const t = (value) => journalText(language, value);
  const journalTopics = journalTopicsFor(language);
  const regions = journalRegionsFor(language);
  const {
    q = "",
    category = "",
    region = "",
    country = "",
    symbol = "",
    portfolio = false,
    sort = "relevance",
    page = 1,
  } = filters;
  const href = (changes) =>
    esc(archiveURL({ ...filters, page: 1, ...changes }, workspace));
  const active =
    q ||
    category ||
    region ||
    country ||
    symbol ||
    portfolio ||
    sort !== "relevance";
  const sortOptions = [
    ["relevance", t("Best match")],
    ["newest", t("Newest first")],
    ["oldest", t("Oldest first")],
    ["region", t("Region A–Z")],
  ];
  const hidden = (name, val) =>
    val ? `<input type="hidden" name="${name}" value="${esc(val)}">` : "";
  const search = `<form class="journal-search" action="/journal" method="get" role="search" aria-label="${t("Search articles")}" data-journal-search>${hidden("lang", language === "de" && language)}${hidden("category", category)}${hidden("region", region)}${hidden("country", country)}${hidden("symbol", symbol)}${hidden("sort", sort !== "relevance" && sort)}${hidden("portfolio", portfolio && "1")}<label for="journal-query">${t("Search the Journal")}</label><div>${icon("research")}<input type="search" id="journal-query" name="q" value="${esc(q)}" maxlength="160" placeholder="${t("Search articles")}"><button type="submit">${t("Search")}</button></div></form>`;
  const categoryLink = (id, label, n) =>
    `<a href="${href({ category: id })}"${category === id ? ' aria-current="true"' : ""}>${esc(label)} <small>${n || 0}</small></a>`;
  const categories = `<nav aria-label="${t("Journal categories")}" class="journal-categories">${categoryLink("", t("All categories"), countBeforeCategory)}${Object.entries(
    journalTopics,
  )
    .filter(([id]) => facets[id] || id === category)
    .map(([id, label]) => categoryLink(id, label, facets[id]))
    .join("")}</nav>`;
  const regionLink = (id, label, count) =>
    `<a href="${href({ region: id, country: undefined })}"${region === id ? ' aria-current="true"' : ""}>${esc(label)} <small>${count || 0}</small></a>`;
  const geography = `<div class="journal-geography"><nav class="journal-regions" aria-label="${t("Article regions")}"><p class="journal-filter-label">${t("Region")}</p><div>${regionLink("", t("All regions"), countBeforeRegion)}${Object.entries(
    regions,
  )
    .map(([id, label]) => regionLink(id, label, regionFacets[id]))
    .join(
      "",
    )}</div><p class="journal-geography-note">${t("Central & South America includes Mexico and the Caribbean.")}</p></nav>
    <form class="journal-geography-form" action="/journal" method="get" data-journal-search>${hidden("lang", language === "de" && language)}${hidden("category", category)}${hidden("region", region)}${hidden("symbol", symbol)}${hidden("sort", sort !== "relevance" && sort)}${hidden("portfolio", portfolio && "1")}<input type="hidden" name="q" value="${esc(q)}"><label for="journal-country">${t("Country or territory")}</label><div><select id="journal-country" name="country" data-native><option value="">${t("All countries and territories")}</option>${[
      ...new Set([
        ...Object.keys(countryFacets),
        ...(country ? [country] : []),
      ]),
    ]
      .sort((a, b) =>
        journalCountryName(a, language).localeCompare(
          journalCountryName(b, language),
          language,
        ),
      )
      .map(
        (code) =>
          `<option value="${esc(code)}"${country === code ? " selected" : ""}>${esc(journalCountryName(code, language))} (${countryFacets[code] || 0})</option>`,
      )
      .join(
        "",
      )}</select><button type="submit">${t("Apply")}</button></div></form></div>`;
  const portfolioLink = signedIn
    ? `<a href="${href({ portfolio: !portfolio })}" class="journal-holdings-filter" ${portfolio ? 'aria-current="true"' : ""}>${icon(portfolio ? "check" : "portfolio")} ${t("My holdings")}</a>`
    : "";
  const sorting = `<form class="journal-sort" action="/journal" method="get" data-journal-search data-journal-sort>${hidden("q", q)}${hidden("lang", language === "de" && language)}${hidden("category", category)}${hidden("region", region)}${hidden("country", country)}${hidden("symbol", symbol)}${hidden("portfolio", portfolio && "1")}<label for="journal-order">${t("Sort")}</label><select name="sort" id="journal-order">${sortOptions.map(([v, label]) => `<option value="${v}" ${sort === v ? "selected" : ""}>${label}</option>`).join("")}</select><button type="submit">${t("Apply")}</button></form>`;
  const summary = `${total} ${t(total === 1 ? "article" : "articles")}${category ? " · " + esc(journalTopics[category] || category) : ""}${region ? " · " + esc(regions[region] || region) : ""}${country ? " · " + esc(journalCountryName(country, language)) : ""}${sort !== "relevance" ? " · " + esc(sortOptions.find(([value]) => value === sort)?.[1] || sort) : ""}${q ? ` ${language === "de" ? "für" : "for"} “${esc(q)}”` : ""}${symbol ? ` · ${esc(symbol)}` : ""}${portfolio ? " · " + t("My holdings") : ""}`;
  const results = articles.length
    ? editionList(articles, authorName, {
        lead: !active && page === 1,
        signedIn,
        workspace,
        language,
        regionOrder: sort === "region",
        returnTo:
          workspace || active || page > 1
            ? archiveURL(filters, workspace)
            : undefined,
      })
    : active
      ? `<div class="journal-no-matches"><h2>${portfolio && !signedIn ? t("Sign in to browse your holdings") : t("No matching articles")}</h2><p>${portfolio && !signedIn ? t("Your portfolio filter is available in your workspace.") : portfolio ? t("Try browsing all editions or removing a search term. Holdings match the primary and related assets on each edition by ticker or ISIN.") : t("Try another company, ticker or keyword, or clear the filters.")}</p><a href="${portfolio && !signedIn ? "/" + esc(archiveURL(filters, true)) : esc(archiveURL({ lang: language }, workspace))}">${portfolio && !signedIn ? t("Sign in to Reentry") : t("Browse all articles")} ${icon("arrowRight")}</a></div>`
      : editionList([], undefined, { language });
  const pagination =
    pages > 1
      ? `<nav class="journal-pages" aria-label="${t("Journal pages")}">${page > 1 ? `<a rel="prev" href="${href({ page: page - 1 })}">← ${t("Previous")}</a>` : ""}<span>${t("Page")} ${page} ${t("of")} ${pages}</span>${page < pages ? `<a rel="next" href="${href({ page: page + 1 })}">${t("Next")} →</a>` : ""}</nav>`
      : "";
  const newest = !active && page === 1 ? articles[0]?.publishedAt : undefined;
  const cover = archiveCover(language, category, newest);
  return `<div class="journal-library" lang="${language}">${cover}
    <section class="journal-filter-bar" aria-label="${t("Find Journal articles")}">
      ${search}
      <details class="journal-filter-options"><summary>${t("Filters")}${[category, region, country, symbol, portfolio].filter(Boolean).length ? ` · ${[category, region, country, symbol, portfolio].filter(Boolean).length} ${t("active")}` : ""}</summary><div class="journal-filters">${categories}${geography}${portfolioLink}</div></details>
      ${sorting}
    </section>
    <div class="journal-results-bar">
      <h2>${t(sort === "region" ? "Articles by region" : q && sort === "relevance" ? "Search results" : "Publication timeline")}</h2>
      <p role="status">${summary}</p>
      ${active ? `<a class="journal-clear" href="${esc(archiveURL({ lang: language }, workspace))}">${t("Clear filters")}</a>` : ""}
    </div>
    <div id="journal-results">${results}</div>${pagination}</div>`;
}
