import { esc } from "../../shared/format.js";
import { icon } from "../../shared/icons.js";
import { journalTopics } from "../../domain/journal-topics.js";
import { chartAndAnalysis, editionList, editionPath } from "./edition-list.js";

export function archiveURL(filters = {}, workspace = false) {
  const values = new URLSearchParams();
  for (const key of ["q", "symbol", "category", "sort", "portfolio", "page"]) {
    const v = filters[key];
    if (
      v &&
      !(key === "page" && Number(v) === 1) &&
      !(key === "sort" && v === "relevance")
    )
      values.set(key, key === "portfolio" ? "1" : v);
  }
  return (
    (workspace ? "#/journal" : "/journal") + (values.size ? "?" + values : "")
  );
}

export function journalReturnURL(value) {
  if (typeof value !== "string") return "/journal";
  const match = /^(\/journal|#\/journal)(?:\?([^#]*))?$/.exec(value);
  if (!match) return "/journal";
  const filters = Object.fromEntries(new URLSearchParams(match[2] || ""));
  const path = archiveURL(filters, match[1].startsWith("#"));
  return path.startsWith("#") ? "/" + path : path;
}

export function assetReadingLinks(article) {
  return `<nav class="journal-asset-actions" aria-label="Asset charts and analysis"><h2>Explore in Reentry</h2><ul>${(article.assets || [{ symbol: article.symbol }]).map((a) => `<li><strong>${esc(a.symbol)}</strong>${chartAndAnalysis(a.symbol)}</li>`).join("")}</ul></nav>`;
}

export function relatedReading(articles, { returnTo } = {}) {
  if (!articles?.length) return "";
  return `<nav class="journal-related" aria-label="Related reading"><h2>Related reading</h2>${articles.map((a) => `<a href="${esc(editionPath(a.slug, a.revision, returnTo))}"><small>${esc(a.symbol)} · ${a.minutes} min read</small><span>${esc(a.title)} ${icon("arrowUpRight")}</span></a>`).join("")}</nav>`;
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
    pages = 1,
    countBeforeCategory = total,
  } = data;
  const {
    q = "",
    category = "",
    symbol = "",
    portfolio = false,
    sort = "relevance",
    page = 1,
  } = filters;
  const href = (changes) =>
    esc(archiveURL({ ...filters, page: 1, ...changes }, workspace));
  const active = q || category || symbol || portfolio || sort !== "relevance";
  const sortOptions = [
    ["relevance", "Best match"],
    ["newest", "Newest first"],
    ["oldest", "Oldest first"],
  ];
  const hidden = (name, val) =>
    val ? `<input type="hidden" name="${name}" value="${esc(val)}">` : "";
  const search = `<form class="journal-search" action="/journal" method="get" role="search" aria-label="Search articles" data-journal-search>${hidden("category", category)}${hidden("symbol", symbol)}${hidden("sort", sort !== "relevance" && sort)}${hidden("portfolio", portfolio && "1")}<label for="journal-query">Search the Journal</label><div>${icon("research")}<input type="search" id="journal-query" name="q" value="${esc(q)}" maxlength="160" placeholder="Ticker or keyword"><button type="submit">Search</button></div></form>`;
  const categoryLink = (id, label, n) =>
    `<a href="${href({ category: id })}"${category === id ? ' aria-current="true"' : ""}>${esc(label)} <small>${n || 0}</small></a>`;
  const categories = `<nav aria-label="Journal categories" class="journal-categories">${categoryLink("", "All categories", countBeforeCategory)}${Object.entries(
    journalTopics,
  )
    .filter(([id]) => facets[id] || id === category)
    .map(([id, label]) => categoryLink(id, label, facets[id]))
    .join("")}</nav>`;
  const portfolioLink = signedIn
    ? `<a href="${href({ portfolio: !portfolio })}" class="journal-holdings-filter" ${portfolio ? 'aria-current="true"' : ""}>${icon(portfolio ? "check" : "portfolio")} My holdings</a>`
    : "";
  const sorting = `<form class="journal-sort" action="/journal" method="get" data-journal-search data-journal-sort>${hidden("q", q)}${hidden("category", category)}${hidden("symbol", symbol)}${hidden("portfolio", portfolio && "1")}<label for="journal-order">Sort</label><select name="sort" id="journal-order">${sortOptions.map(([v, label]) => `<option value="${v}" ${sort === v ? "selected" : ""}>${label}</option>`).join("")}</select><button type="submit">Apply</button></form>`;
  const summary = `${total} ${total === 1 ? "article" : "articles"}${category ? " · " + esc(journalTopics[category] || category) : ""}${sort !== "relevance" ? " · " + esc(sortOptions.find(([value]) => value === sort)?.[1] || sort) : ""}${q ? ` for “${esc(q)}”` : ""}${symbol ? ` · ${esc(symbol)}` : ""}${portfolio ? " · My holdings" : ""}`;
  const results = articles.length
    ? editionList(articles, authorName, {
        lead: !active && page === 1,
        signedIn,
        returnTo:
          workspace || active || page > 1
            ? archiveURL(filters, workspace)
            : undefined,
      })
    : active
      ? `<div class="journal-no-matches"><h2>${portfolio && !signedIn ? "Sign in to browse your holdings" : "No matching articles"}</h2><p>${portfolio && !signedIn ? "Your portfolio filter is available in your workspace." : portfolio ? "Try browsing all editions or removing a search term. Holdings match the primary and related assets on each edition by ticker or ISIN." : "Try another company, ticker or keyword, or clear the filters."}</p><a href="${portfolio && !signedIn ? "/" + esc(archiveURL(filters, true)) : esc(archiveURL({}, workspace))}">${portfolio && !signedIn ? "Sign in to Reentry" : "Browse all articles"} ${icon("arrowRight")}</a></div>`
      : editionList([]);
  const pagination =
    pages > 1
      ? `<nav class="journal-pages" aria-label="Journal pages">${page > 1 ? `<a rel="prev" href="${href({ page: page - 1 })}">← Previous</a>` : ""}<span>Page ${page} of ${pages}</span>${page < pages ? `<a rel="next" href="${href({ page: page + 1 })}">Next →</a>` : ""}</nav>`
      : "";
  return `<div class="journal-library"><div class="journal-library-top">${workspace ? "" : '<header class="journal-cover"><h1>Reentry <em>Journal</em></h1></header>'}</div><section class="journal-filter-bar" aria-label="Find Journal articles">${search}<details class="journal-filter-options"><summary>Filters${[category, symbol, portfolio].filter(Boolean).length ? ` · ${[category, symbol, portfolio].filter(Boolean).length} active` : ""}</summary><div class="journal-filters">${categories}${portfolioLink}</div></details>${sorting}</section><div class="journal-results-bar"><p role="status">${summary}</p>${active ? `<a class="journal-clear" href="${esc(archiveURL({}, workspace))}">Clear filters</a>` : ""}</div><div id="journal-results">${results}</div>${pagination}</div>`;
}

export function bindArchive(root, navigate) {
  const sort = root.querySelector("[data-journal-sort]");
  if (!sort) return;
  if (navigate) {
    for (const form of root.querySelectorAll("[data-journal-search]"))
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        navigate(archiveURL(Object.fromEntries(new FormData(form)), true));
      });
  }
  sort.querySelector("button").hidden = true;
  sort
    .querySelector("select")
    .addEventListener("change", () => sort.requestSubmit());
}
