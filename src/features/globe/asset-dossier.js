import { assetActions } from "../watchlists/asset-actions.js";
import { assetRoute } from "../../app/router.js";
import { esc } from "../../shared/format.js";
import { externalURL } from "../../shared/external-url.js";
import { icon } from "../../shared/ui.js";
import { renderSparklineSVG } from "./sparkline.js";

export function pricePerformance(history = []) {
  const first = history[0], last = history.at(-1);
  const days = Math.round((last?.time - first?.time) / 86400);
  const pct = first?.price > 0 && last?.price > 0 && history.length > 1
    ? (last.price / first.price - 1) * 100 : null;
  return { pct, period: days >= 360 ? "1Y" : days > 0 ? days + "D" : "Available" };
}

export function formatPrice(quote) {
  if (!quote) return "—";
  const original = Number.isFinite(quote.originalPrice) && quote.originalCurrency;
  const price = original ? quote.originalPrice : quote.price;
  if (!Number.isFinite(price)) return "—";
  const unit = original || quote.currency;
  const index = quote.assetType === "INDEX" || quote.symbol?.startsWith("^");
  const fx = quote.assetType === "CURRENCY" || quote.symbol?.endsWith("=X");
  const prefix = index || fx || !unit ? "" : unit === "EUR" ? "€" :
    unit === "GBP" ? "£" : unit === "USD" ? "$" : unit + " ";
  return prefix + price.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(price) < 1 ? 8 : fx ? 5 : 2,
  });
}

function dateLabel(ms, timeZone = "UTC") {
  if (!Number.isFinite(ms) || ms <= 0 || ms > 8640000000000000) return "";
  const options = { day: "numeric", month: "short", year: "numeric" };
  try {
    return new Date(ms).toLocaleDateString("en-GB", { ...options, timeZone });
  } catch {
    return new Date(ms).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
  }
}

function row(title, details, { url, marker, internal } = {}) {
  const meta = details.filter(Boolean).join(" · ");
  const copy = `<strong>${esc(title)}</strong>${meta ? `<span>${esc(meta)}</span>` : ""}`;
  if (marker) {
    return `<button type="button" class="globe-evidence-item" data-focus-marker="${esc(marker)}" data-hover-marker="${esc(marker)}">
      ${copy}${icon("arrowRight")}</button>`;
  }
  const link = externalURL(url);
  return link || internal
    ? `<a class="globe-evidence-item" href="${esc(internal || link)}" ${link ? 'target="_blank" rel="noopener noreferrer"' : ""}>${copy}${icon(link ? "arrowUpRight" : "arrowRight")}</a>`
    : `<div class="globe-evidence-item">${copy}</div>`;
}

function section(title, rows, { empty, note } = {}) {
  if (!rows.length && !empty) return "";
  return `<section class="globe-asset-section">
    <h3>${esc(title)}</h3>
    ${note ? `<p>${esc(note)}</p>` : ""}
    ${rows.length ? `<div class="globe-evidence-list">${rows.join("")}</div>` : `<p>${esc(empty)}</p>`}
  </section>`;
}

function priceStrip({ quote, history = [] }) {
  const change = quote?.previousClose > 0
    ? ((quote.originalPrice ?? quote.price) / quote.previousClose - 1) * 100 : null;
  const { pct, period } = pricePerformance(history);
  const delta = Number.isFinite(change) && !quote.historical
    ? `<small class="${change < 0 ? "down" : "up"}" title="Change since previous close">${change > 0 ? "+" : ""}${change.toFixed(2)}%</small>` : "";
  const chart = pct === null ? "" : `<div class="globe-asset-chart" aria-label="${period} price change ${pct.toFixed(1)}%">
    ${renderSparklineSVG(history.map((p) => p.price), {
      width: 178, height: 28, accent: pct < 0 ? "#ff8c76" : "#4de8b4", prefix: "asset",
    })}
    <span>${period} · ${pct > 0 ? "+" : ""}${pct.toFixed(1)}%</span>
  </div>`;
  return { delta, chart };
}

function actionRow(action, profile) {
  const date = dateLabel(action.time * 1000, profile.marketTimeZone);
  const title = action.type === "split" ? `Stock split · ${action.numerator} for ${action.denominator}`
    : `${action.type === "capital-gain" ? "Capital gain" : "Ex-dividend"} · ${action.amount.toLocaleString("en-US", { maximumFractionDigits: 8 })} ${action.currency} per share`;
  return row(title, [date, profile.marketSource],
    profile.marketSource === "Yahoo Finance"
      ? { url: `https://finance.yahoo.com/quote/${encodeURIComponent(profile.symbol)}/history/` } : {});
}

function linkedFacilities(overview, symbol) {
  const rows = [];
  for (const key of ["fabMinerals", "energyTerminals", "refineries", "cloudRegions", "subseaLandings"]) {
    for (const hub of overview?.[key] || []) {
      if (!hub.symbols?.includes(symbol)) continue;
      rows.push(row(hub.name, [hub.subType || hub.category, hub.region], { marker: hub.id }));
      if (rows.length === 8) return rows;
    }
  }
  return rows;
}

export function renderAssetDossier({ selection, overview, authenticated, animate }) {
  const { symbol, name, profile, error, loading } = selection;
  const { delta, chart } = profile ? priceStrip(profile) : { delta: "", chart: "" };
  const retry = selection.invalid ? "" : '<button type="button" class="globe-mini-pill" data-retry-stock>Retry</button>';
  const opening = `<aside class="globe-modal globe-asset${animate ? "" : " is-static"}" role="dialog" aria-label="${esc(symbol)} asset dossier">
    <header class="globe-asset-header">
      <button type="button" class="globe-modal-close" data-close-modal aria-label="Close dossier">${icon("close")}</button>
      <div class="globe-hud-kicker">Asset dossier${profile?.exchange ? " · " + esc(profile.exchange) : ""}</div>
      <h2>${esc(symbol)} ${profile ? `<span>${esc(formatPrice(profile.quote))}</span>${delta}` : ""}</h2>
      ${name && name !== symbol ? `<div class="globe-asset-name" title="${esc(name)}">${esc(name)}</div>` : ""}
      ${authenticated && !selection.invalid ? assetActions({symbol,name}) : ""}`;
  if (!profile) {
    return `${opening}</header><div class="globe-modal-body" role="status">
      <p class="globe-modal-copy">${esc(error || "Loading market data, news and exposure…")}</p>
      ${error ? `<div>${retry}</div>` : '<div class="globe-asset-loading" aria-hidden="true"></div>'}
    </div></aside>`;
  }

  const { news = [], recentEvents = [], marketActions = [], journalArticles = [], secFilings = [],
    politicalDisclosures = [], exposures, coverage = {} } = profile;
  const direct = recentEvents.filter((e) => e.scope === "asset");
  const newsRow = (n) => row(n.title, [
    n.publisher || (["news", "ticker-feed"].includes(n.connector) ? "Yahoo Finance" : n.connector),
    n.connector === "gdelt" && "Name match", n.connector === "ticker-feed" && "Ticker feed", dateLabel(n.publishedAt),
  ], { url: n.url });
  const regionalNews = recentEvents.filter((e) => e.scope === "node" && e.isHeadline);
  const context = recentEvents.filter((e) => e.scope === "node" && !e.isHeadline);
  const nodes = new Set(exposures.map((e) => e.nodeId).filter(Boolean));
  const upcoming = (overview?.macroCatalysts || []).filter((c) =>
    (c.symbols?.includes(symbol) || nodes.has(c.nodeId)) && c.scheduledAt >= Date.now())
    .sort((a, b) => a.scheduledAt - b.scheduledAt);
  const eventRow = (e) => row(e.title, [e.node, e.publisher, dateLabel(e.publishedAt)], { url: e.url });
  const scenarios = authenticated ? profile.scenarios || [] : [];
  const facilities = linkedFacilities(overview, symbol);
  const references = secFilings.length + politicalDisclosures.length + journalArticles.length + scenarios.length;
  const tabs = [
    ["news", "News", news.length + regionalNews.length],
    ["events", "Events", direct.length + context.length + upcoming.length + marketActions.length],
    ["supply", "Supply chain", exposures.length + facilities.length],
    ...(references ? [["sources", "Records", references]] : []),
  ];
  const active = tabs.some(([id]) => id === selection.tab) ? selection.tab
    : !loading && !tabs[0][2] ? (tabs[1][2] ? "events" : "supply") : "news";
  const panel = (id, body) => `<div id="globe-panel-${id}" class="globe-asset-panel" data-asset-section="${id}"
    role="tabpanel" aria-labelledby="globe-tab-${id}" tabindex="0"${active === id ? "" : " hidden"}>${body}</div>`;
  const quoteDate = dateLabel(profile.quote?.time * 1000, profile.marketTimeZone);
  const missing = [
    (!profile.quote || coverage.quote === false) && "quote",
    coverage.history === false && "price history",
    coverage.news === false && "news feed",
  ].filter(Boolean);
  const notice = error || (loading ? "Updating market data and news…" :
    missing.length ? `Unavailable · ${missing.join(", ")}` : "");
  const channels = exposures.filter((e) => e.isStaticModel);
  const mapped = exposures.filter((e) => !e.isStaticModel);
  const exposureRow = (e) => row(e.name,
    [e.channel, e.isStaticModel ? profile.modelLabel : e.provenanceLabel],
    { marker: e.nodeId || e.id });
  const marketDate = quoteDate && (profile.quote.historical ? "Last close " : "As of ") + quoteDate;
  return `${opening}
      <div class="globe-asset-meta">${esc([profile.origin?.label, marketDate].filter(Boolean).join(" · "))}</div>
      ${chart}
    </header>
    <div class="globe-asset-jumps" role="tablist" aria-label="Dossier sections">${tabs.map(([id, label, count]) =>
      `<button type="button" role="tab" id="globe-tab-${id}" aria-selected="${active === id}" aria-controls="globe-panel-${id}" tabindex="${active === id ? 0 : -1}" data-asset-jump="${id}">${label} <b>${count}</b></button>`).join("")}</div>
    ${notice ? `<div class="globe-asset-notice" role="status"><span>${esc(notice)}</span>${loading ? "" : retry}</div>` : ""}
    <div class="globe-modal-body">
      ${panel("news",
        section("Asset news", news.filter((n) => !n.related).map(newsRow), {
          empty: loading ? "Checking headlines…" : coverage.news === false
            ? "No saved headlines for this symbol." : "No direct headlines found for " + symbol + ".",
        }) +
        section("Related market coverage", news.filter((n) => n.related).map(newsRow), {
          note: "The provider linked these stories to " + symbol + " through tags or article summaries.",
        }) +
        section("News near exposure nodes", regionalNews.map(eventRow), {
          note: "These stories concern locations on the map and may have no direct link to " + symbol + ".",
        }))}
      ${panel("events",
        section("Asset events · 30 days", direct.map(eventRow), {
          empty: marketActions.length ? "" : "No recorded events for this symbol.",
        }) +
        section("Corporate actions · past year", marketActions.map((action) => actionRow(action, profile))) +
        section("Upcoming macro events", upcoming.map((c) => row(c.title, [
          dateLabel(c.scheduledAt), c.city, c.scheduleSource === "estimated-rule" && "Estimated",
        ], { marker: c.id }))) +
        section("Events near exposure nodes", context.map(eventRow)))}
      ${panel("supply",
        section("Supply chain & market exposure", channels.map(exposureRow), {
          empty: "No modeled exposures.",
          note: "Model links indicate possible exposure. They do not confirm a supplier relationship.",
        }) +
        section("Locations in the evidence", mapped.map(exposureRow)) +
        section("Linked infrastructure", facilities))}
      ${references ? panel("sources",
        section("SEC filings", secFilings.map((s) => row(s.title, ["EDGAR", dateLabel(s.publishedAt ?? s.published_at)], { url: s.url }))) +
        section("Capitol disclosures", politicalDisclosures.map((d) => row(d.member || d.title,
          [d.side, d.amount, d.date || dateLabel(d.publishedAt)], { url: d.url }))) +
        section("Reentry Journal", journalArticles.map((j) => row(j.title, [j.author, dateLabel(j.publishedAt)],
          { internal: j.slug && (authenticated ? "#/journal?article=" : "/journal/") + encodeURIComponent(j.slug) }))) +
        section("Your scenarios", scenarios.map((s) => row(s.title, [dateLabel(s.updatedAt)],
          { internal: assetRoute("explore", symbol, { tab: "scenarios", scenario: s.id }) })))) : ""}
      ${authenticated ? `<a class="globe-cta-secondary" href="#/explore?symbol=${encodeURIComponent(symbol)}">Open ${esc(symbol)} in Research</a>` : ""}
    </div>
  </aside>`;
}
