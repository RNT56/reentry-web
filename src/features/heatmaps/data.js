import { observationLabel } from "../../domain/macro-period.js";
import { commodity } from "../../domain/commodities.js";
import { request } from "../../shared/http.js";
import { money } from "../../shared/format.js";
import { workspaceURL } from "../../app/router.js";
import { journalTopics } from "../../domain/journal-topics.js";
import {
  positionReadings,
  priceReading,
  rangePosition,
  windows,
} from "../../domain/heatmaps.js";
import { stocks, sectors, assets, marketListing } from "./catalog.js";

const count = (label, max) => ({ label, max: Math.max(1, max), type: "count" });
const date = (time) =>
  time
    ? new Date(time * 1000).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "";
const url = (page, values, label) => [label, workspaceURL(page, values)];
const assetLinks = (symbol, list) => [
  url("explore", { symbol, view: "chart", list }, "Research"),
  url("globe", { symbol }, "Globe"),
  url("politics", { symbol }, "Capitol"),
  url("journal", { symbol }, "Journal"),
];

export function priceMap(map, listings, history, offset, list) {
  const rows = listings.map(({ symbol, name, group, assetType, isin }) => {
    const data = history[symbol.toUpperCase()];
    const sector = map === "stocks" && sectors.find((s) => s.name === group);
    const links = assetLinks(symbol, list);
    if (sector)
      links.unshift(
        url(
          "markets",
          { view: "heatmap", map: "sectors", tile: sector.symbol },
          "View sector ETF",
        ),
      );
    if (map === "sectors")
      links.unshift(
        url(
          "markets",
          { view: "heatmap", map: "stocks", group: name },
          "Explore stocks",
        ),
      );
    const { last, points, changes } = priceReading(data, offset);
    const spec = commodity(symbol);
    const price = last
      ? last.price.toLocaleString(undefined, { maximumSignificantDigits: 6 }) +
        " " +
        data.currency +
        (spec ? "/" + spec.unit : "")
      : "";
    const turnover = last?.volume * last?.price;
    const stale = last && !offset && Date.now() / 1000 - last.time > 7 * 86400;
    return {
      id: symbol,
      asset: {
        symbol,
        name: spec?.name || name,
        isin,
        assetType:
          assetType || spec?.assetType || marketListing(symbol)?.assetType,
      },
      label: symbol,
      name: spec?.name || name,
      sublabel: spec
        ? [spec.name, price].filter(Boolean).join(" · ")
        : undefined,
      group:
        group ||
        stocks.find((s) => s.symbol === symbol)?.group ||
        assetType ||
        "Other",
      values: changes,
      bars: data?.points.length || 0,
      trace: points.map((p) => p.price),
      // Bounded activity tiers keep quieter stocks legible. Never mix currencies.
      weight:
        map === "stocks" && data?.currency === "USD" && turnover > 0
          ? 1 +
            0.5 *
              (Number(turnover >= 1e9) +
                Number(turnover >= 5e9) +
                Number(turnover >= 10e9))
          : 1,
      detail: last
        ? `${price} · ${date(last.time)}${stale ? " · Stale" : ""}`
        : data === undefined
          ? "Waiting for history"
          : "No daily observation",
      note: last
        ? [
            data.source,
            map === "stocks" && turnover > 0
              ? (turnover / 1e9).toFixed(2) +
                "B " +
                data.currency +
                " traded (est.)"
              : "",
            points.length + " daily bars",
          ]
            .filter(Boolean)
            .join(" · ")
        : "",
      links,
      stale,
    };
  });
  const coverage = {
    stocks: "US stock sample",
    sectors: "US sector ETF proxies",
    assets: "Funds, commodities, FX and crypto",
    watchlist: "Research listings",
  };
  return {
    rows,
    replay: true,
    size: map === "stocks" ? "Activity" : null,
    metrics: windows.map((n, i) => ({ label: n + "D", max: [3, 7, 15][i] })),
    title: coverage[map],
    showNames: map === "assets" || map === "sectors",
    method:
      "Native price change over 1, 5 or 21 daily bars. Each listing follows its own calendar. The newest bar may be partial. Replay steps back by observations. Lines show up to 22 bars." +
      (map === "stocks"
        ? " Activity uses four size tiers by estimated turnover (close × volume), split at $1B, $5B and $10B. Missing volume uses the smallest tier."
        : map === "assets"
          ? " Precious metals use USD per troy ounce, LME copper cash uses USD per metric tonne and EIA oil spot prices use USD per barrel. Published dates vary. DBA is an agriculture fund."
          : ""),
    empty: "No assets on this list.",
    action: url("explore", { list }, "Open Research"),
  };
}

export function personalMap(state, quotes, buybacks) {
  const readings = positionReadings(state, quotes, buybacks);
  const total = readings.reduce((sum, r) => sum + r.cost, 0);
  const rows = readings.map(
    ({ record: r, change, cost, value, limit, time, price }) => {
      const stale = !!time && Date.now() / 1000 - time > 7 * 86400;
      return {
        id: r.id,
        asset: r,
        label: r.symbol,
        sublabel: buybacks ? r.date : r.broker,
        name: r.name,
        group: r.broker,
        stale,
        values: [change, total > 0 ? (cost / total) * 100 : null],
        weight: cost,
        detail: r.demo
          ? "Demo · price excluded"
          : price === null
            ? time
              ? "Quote before sale"
              : "EUR quote unavailable"
            : money(price) + " · " + date(time) + (stale ? " · Stale" : ""),
        note: buybacks
          ? `Sold ${r.date} · ${money(cost)} cash · Target ${money(limit)}`
          : `${money(cost)} invested${value === null ? "" : " · " + money(value) + " value"}`,
        links: [
          buybacks
            ? url("activity", { sale: r.id }, "View buyback")
            : url("portfolio", { asset: r.id }, "View holding"),
          ...(!r.demo ? assetLinks(r.symbol) : []),
        ],
      };
    },
  );
  return {
    rows,
    size: buybacks ? "Cash" : "Cost",
    title: buybacks ? "Open buybacks" : "Holdings by depot",
    metrics: [
      { label: buybacks ? "Target gap" : "Gain", max: buybacks ? 10 : 25 },
      {
        label: buybacks ? "Cash share" : "Cost share",
        type: "share",
        max: 100,
      },
    ],
    method:
      (buybacks
        ? "Target gap is (target − quote) ÷ quote. Positive means the quote is below the recorded plan’s ceiling. Cash share includes all open plans."
        : "Unrealized gain compares EUR value with purchase cost including fees, before tax. Cost share uses all holdings across depots.") +
      " Demo records count towards shares of cost or cash only.",
    empty: buybacks ? "No open buybacks." : "No holdings yet.",
    action: url("portfolio", {}, "Open Portfolio"),
  };
}

export function macroMap(data) {
  const rows = data.indicators.map((i) => {
    const trace = i.points.slice(-52).map((p) => p.value);
    const last = i.points.at(-1),
      stale = i.status === "stale";
    return {
      id: i.id,
      label: i.label,
      name: i.region,
      sublabel: [i.region, i.id].filter(Boolean).join(" · "),
      group: i.group,
      trace,
      stale,
      values: [rangePosition(trace), rangePosition(trace.slice(-12))],
      detail: last
        ? last.value.toLocaleString(undefined, {
            maximumSignificantDigits: 6,
          }) +
          " " +
          i.unit +
          " · " +
          observationLabel(i.id, last.date) +
          (stale ? " · Stale" : "")
        : "Unavailable",
      note: [i.id, i.provider, trace.length + " observations"]
        .filter(Boolean)
        .join(" · "),
      links: [url("markets", { series: i.id }, "Inspect indicator")],
    };
  });
  return {
    rows,
    descriptive: true,
    title: "Position in range",
    metrics: [52, 12].map((n) => ({
      label: n + " obs.",
      type: "share",
      max: 100,
    })),
    method:
      "Latest value within each series’ own low–high range, using up to 52 or 12 observations. Frequencies vary. Flat or missing ranges have no score.",
  };
}

export function globeMap(data) {
  const states = ["open", "elevated", "critical"];
  const rows = data.nodes.map((n) => {
    const state = states.indexOf(n.status);
    return {
      id: n.id,
      label: n.shortName || n.name,
      name: n.name,
      sublabel: n.region,
      group: n.kind,
      values: [state < 0 ? null : state, n.liveHeadlines?.length ?? null],
      detail: n.region + " · " + n.statusSource,
      note: n.summary,
      links: [url("globe", { node: n.id }, "Locate on Globe")],
    };
  });
  return {
    rows,
    descriptive: true,
    title: "Global hubs",
    metrics: [
      { label: "Status", type: "risk", max: 2 },
      count("Headlines", Math.max(...rows.map((r) => r.values[1]))),
    ],
    method:
      "Globe status combines curated baselines with available signals. Headlines count the stories attached to each hub in this snapshot.",
  };
}

export function capitolMap(data, filters) {
  const rows = data.summary.tickers.map((t) => ({
    id: t.symbol,
    asset: { symbol: t.symbol, name: t.name },
    label: t.symbol,
    name: t.name,
    group: "Disclosures",
    weight: t.count,
    values: [t.buys - t.sells, t.count, t.members],
    detail: `${t.buys} purchases · ${t.sells} sales`,
    note: `${t.count} transactions · ${t.members} filers`,
    links: [
      url("politics", { ...filters, ticker: t.symbol }, "View filings"),
      ...assetLinks(t.symbol).slice(0, 2),
    ],
  }));
  const max = (i) => Math.max(1, ...rows.map((r) => Math.abs(r.values[i])));
  return {
    rows,
    title: "Most disclosed tickers",
    size: "Transactions",
    metrics: [
      { label: "Net buys", type: "net", max: max(0) },
      count("Trades", max(1)),
      count("Filers", max(2)),
    ],
    method: [
      "Up to ten tickers by transaction count. Net buys counts purchases minus sales, irrespective of reported amounts. Filing window",
      filters.days === "0" ? "all dates" : (filters.days || 90) + " days",
      ...Object.values(filters).slice(1),
    ].join(" · "),
    empty: "No disclosed tickers in this window.",
    action: url("politics", {}, "Open Capitol"),
  };
}

export function journalMap(data, lang) {
  const rows = Object.entries(journalTopics).map(([id, label]) => ({
    id,
    label,
    name: "Journal",
    group: "Topics",
    values: [data.facets[id] || 0],
    detail:
      (data.facets[id] || 0) +
      (data.facets[id] === 1 ? " edition" : " editions"),
    note: "An edition may cover multiple topics.",
    links: [url("journal", { category: id, lang }, "Browse topic")],
  }));
  return {
    rows,
    descriptive: true,
    title: "Journal coverage",
    metrics: [count("Editions", Math.max(...rows.map((r) => r.values[0])))],
    method:
      "Published editions by editorial topic. An edition can appear in more than one topic.",
  };
}

export async function loadMap(map, { model, params, signal, progress }) {
  const read = (path) =>
    request(path, "GET", undefined, {
      signal,
      timeout: 30000,
      ownerId: model.currentUser.id,
    });
  if (map === "macro") return macroMap(await read("/api/macro"));
  if (map === "globe") return globeMap(await read("/api/globe/overview"));
  if (map === "journal") {
    const lang = params.get("lang") === "de" ? "de" : "en";
    return journalMap(
      await read("/api/journal-reader/archive?lang=" + lang),
      lang,
    );
  }
  if (map === "capitol") {
    const filters = { days: params.get("days") || "90" };
    for (const key of ["chamber", "side", "scope", "member", "q"])
      if (params.get(key) && params.get(key) !== "all")
        filters[key] = params.get(key);
    return capitolMap(
      await read("/api/politics?members=cards&" + new URLSearchParams(filters)),
      filters,
    );
  }
  const personal = ["portfolio", "buybacks"].includes(map);
  let listings = { stocks, sectors, assets, marketListing }[map],
    lists,
    list;
  if (map === "watchlist") {
    const data = await read(
      "/api/research/assets?list=" +
        encodeURIComponent(params.get("list") || "all"),
    );
    listings = data.assets;
    lists = data.watchlists;
    list = data.selectedId || "all";
  } else if (personal) {
    listings = (
      map === "portfolio"
        ? model.state.holdings
        : model.state.sales.filter((s) => s.status === "waiting")
    ).filter((r) => !r.demo);
  }
  const symbols = [
    ...new Set(
      listings
        .map((r) => r.symbol.toUpperCase())
        .filter((s) => /^[A-Z0-9.^=-]{1,32}$/.test(s)),
    ),
  ];
  const values = Object.create(null);
  // Load a deep-linked selection first so it can be inspected before other groups arrive.
  const focus = params.get("tile"),
    group = params.get("group");
  const priority = new Set(
    listings
      .filter(
        (r) =>
          r.group === group ||
          r.broker === group ||
          (r.id || r.symbol) === focus,
      )
      .map((r) => r.symbol.toUpperCase()),
  );
  symbols.sort((a, b) => Number(priority.has(b)) - Number(priority.has(a)));
  const snapshot = (offset) => {
    if (personal) return personalMap(model.state, values, map === "buybacks");
    const result = priceMap(map, listings, values, offset, list);
    const held = new Set(
      model.state.holdings
        .filter((r) => !r.demo)
        .map((r) => r.symbol.toUpperCase()),
    );
    for (const row of result.rows) row.held = held.has(row.id.toUpperCase());
    return { ...result, lists, list };
  };
  for (let i = 0; i < symbols.length; i += 8) {
    signal.throwIfAborted();
    if (i === 0 || symbols.length <= 80 || i % 80 === 0)
      progress(snapshot, i, symbols.length);
    const batch = symbols.slice(i, i + 8);
    try {
      const result = await read(
        (personal ? "/api/quotes" : "/api/heatmaps") +
          "?symbols=" +
          encodeURIComponent(batch.join(",")),
      );
      Object.assign(values, personal ? result.quotes : result.series);
    } catch (error) {
      if (signal.aborted || [401, 403, 429].includes(error.status)) throw error;
      for (const symbol of batch) values[symbol] = null;
    }
  }
  return snapshot;
}
