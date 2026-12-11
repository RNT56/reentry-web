import { externalURL } from "../../src/shared/external-url.js";

// Bound the wait, including synchronous provider errors. A late market/connector
// response can still populate its own cache for the next request.
export async function optionalData(load, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(load),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function timestamp(item) {
  const value = item.publishedAt ?? item.published_at;
  return Number.isFinite(value) && value > 0 && value <= 8640000000000000 ? value : null;
}

function distinct(items, limit) {
  const titles = new Set();
  const urls = new Set();
  const result = [];
  for (const item of items.sort((a, b) => (timestamp(b) || 0) - (timestamp(a) || 0))) {
    const title = item.title.trim().replace(/\s+/g, " ").toLowerCase();
    const url = externalURL(item.url);
    if (!title || titles.has(title) || (url && urls.has(url))) continue;
    titles.add(title);
    if (url) urls.add(url);
    result.push({ ...item, url: url || null, publishedAt: timestamp(item) });
    if (result.length >= limit) break;
  }
  return result;
}

function mentionMatcher(symbol, name) {
  const normalize = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  let company = normalize(name).replace(/(?:\s+(?:inc|se|ag|corp|corporation|plc|limited|ltd|holdings|group|sa|nv))+$/, "");
  const pair = symbol.match(/^([A-Z0-9]+)-(USD|EUR|GBP|USDT|CAD|JPY|AUD|CHF)$/);
  if (pair && company.endsWith(" " + pair[2].toLowerCase())) {
    company = company.slice(0, -pair[2].length - 1);
  }
  const terms = [symbol, symbol.split(".")[0], company, pair?.[1]].map(normalize)
    .filter((term) => term.length >= 3 && !/^\d+$/.test(term));
  return (value) => {
    const text = " " + normalize(value) + " ";
    return terms.some((term) => text.includes(" " + term + " "));
  };
}

// Yahoo's symbol-specific RSS channels can include broad market roundups.
// Require a mention in the headline or summary in addition to the channel ID.
export function tickerHeadlines(items, symbol, name) {
  const mentions = mentionMatcher(symbol, name);
  return (items || []).filter((item) => item?.url && (mentions(item.title) || mentions(item.summary)))
    .map(({ title, url, publishedAt, publisher }) => ({
    title, url, publishedAt, publisher, kind: "headline", connector: "ticker-feed",
  }));
}

export function stockSources(sources, symbol, name) {
  // Synthetic summaries from the Globe connector must never feed back into
  // geocoding. A filing from the politics connector isn't an SEC filing either.
  const usable = sources.filter((s) => typeof s?.title === "string" && s.connector !== "globe");
  const mentions = mentionMatcher(symbol, name);
  const candidates = distinct(usable.filter((s) => s.kind === "headline"), 64);
  // Keep the time ordering within each group. A related-ticker tag alone
  // shouldn't turn an unrelated company's location into an asset exposure.
  const ranked = candidates.map((s) => ({
    ...s,
    related: ["news", "ticker-feed"].includes(s.connector) && !mentions(s.title),
  })).sort((a, b) => Number(a.related) - Number(b.related)).slice(0, 16);
  const headlines = ranked.filter((s) => !s.related);
  const filings = distinct(usable.filter((s) => s.kind === "filing" &&
    (!s.connector || s.connector === "sec")), 6);
  const summary = (s) => ({
    title: s.title,
    url: s.url,
    publishedAt: s.publishedAt,
    published_at: s.publishedAt,
    connector: s.connector,
    related: s.related,
    publisher: s.publisher || s.content?.match?.(/Publisher: ([^\n]+?)\. (?:Headline|Name-matched)/)?.[1],
  });
  return { headlines, filings, news: ranked.map(summary), secFilings: filings.map(summary) };
}

export function stockDisclosures(items) {
  return items.filter(Boolean).slice(0, 8).map((item) => {
    let row = item;
    if (typeof item.content === "string") {
      try {
        row = JSON.parse(item.content) || item;
      } catch {
        // Older disclosures may only have a human-readable title.
      }
    }
    return {
      title: item.title,
      member: row.member,
      side: row.type || row.transactionType || row.side,
      amount: row.amount || row.reportedAmountUSD?.label,
      date: row.filed || row.filingDate || row.date,
      publishedAt: timestamp(item),
      url: externalURL(item.url) || null,
    };
  });
}

export function stockEvents(eventStore, profile, news) {
  const sinceMs = Date.now() - 30 * 86_400_000;
  const nodes = new Map(profile.exposures.filter((e) => e.nodeId).map((e) => [e.nodeId, e]));
  // Separate queries ensure a busy hub cannot crowd out issuer-specific events.
  const direct = eventStore.queryFiltered({ symbol: profile.symbol, sinceMs, limit: 12 }).events;
  const regional = nodes.size
    ? eventStore.queryFiltered({ nodeIds: [...nodes.keys()], sinceMs, limit: 30 }).events
        .filter((e) => !e.symbol && nodes.has(e.nodeId))
    : [];
  const related = profile.exposures.flatMap((e) => [
    ...e.headlines.filter((h) => !h.symbol && !h.connector && !h.kind && !e.cyberRefs.length),
    ...e.geointRefs,
  ].map((h) => ({ ...h, nodeId: e.nodeId })));
  const signals = [...direct, ...profile.exposures.flatMap((e) => e.cyberRefs)]
    .filter((e) => timestamp(e) >= sinceMs && timestamp(e) <= Date.now());
  const format = (items, scope) => items.map((e) => ({
    title: String(e.headline || e.title || e.name || ""),
    url: e.url,
    publishedAt: timestamp(e),
    publisher: e.publisher || e.provenance || e.intType,
    node: nodes.get(e.nodeId)?.shortName,
    isHeadline: ["OSINT", "SOCMINT"].includes(e.intType) && !!externalURL(e.url),
    scope,
  }));
  const issuer = distinct(format(signals, "asset"), 10);
  const context = distinct(format([...regional, ...related], "node"), 18)
    .filter((e) => timestamp(e) >= sinceMs && timestamp(e) <= Date.now())
    .filter((e) => ![...issuer, ...news].some((item) =>
      item.title === e.title || (e.url && item.url === e.url)))
    .slice(0, 8);
  return [...issuer, ...context];
}
