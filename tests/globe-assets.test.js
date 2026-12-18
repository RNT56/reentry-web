import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../server/store.js";
import { migratePlatform } from "../server/platform/schema.js";
import { createGlobeService } from "../server/globe/service.js";
import { createIntelFeeds } from "../server/globe/intel-feeds.js";
import { stockSources, tickerHeadlines } from "../server/globe/stock-evidence.js";
import { createGlobeEventStore } from "../server/globe/event-store.js";
import { createConnectors } from "../server/intelligence/connectors.js";
import { createMarketService } from "../server/market/service.js";
import { yahooProvider } from "../server/market/yahoo.js";
import { pricePerformance } from "../src/features/globe/asset-dossier.js";
import { globeSymbol } from "../src/domain/globe-search.js";
import { buildStockGlobalProfile } from "../src/domain/globe-simulation.js";
import { renderDetailModal, renderSearchDropdown } from "../src/features/globe/hud.js";
import { mountGlobe } from "../src/features/globe/workspace.js";

function fixture(t, options = {}) {
  const db = openStore(":memory:");
  migratePlatform(db);
  t.after(() => db.close());
  return {
    db,
    globe: createGlobeService({ db, enableLiveFeeds: false, ...options }),
    archive: createGlobeEventStore(db),
  };
}

test("dossier preserves unmapped news and owner evidence, separating ticker events from node context", async (t) => {
  let calls = 0;
  const now = Date.now();
  const { db, globe, archive } = fixture(t, {
    connectors: {
      async collect() {
        calls++;
        return { sources: [
          { kind: "headline", title: "Issuer <update>", url: "https://example.org/new", published_at: now },
          { kind: "headline", title: "issuer  <UPDATE>", published_at: now - 1000 },
          { kind: "headline", title: "Hsinchu expansion", url: "javascript:alert(1)" },
          { kind: "geoint", title: "Suez", connector: "globe" },
          { kind: "filing", title: "10-Q", connector: "sec" },
          { kind: "filing", title: "Other disclosure", connector: "politics" },
          null,
        ] };
      },
    },
    politics: {
      evidence: async () => [{ title: "Disclosure", content: JSON.stringify({
        member: "A. Member", type: "Sale", filed: "2026-10-12",
      }) }],
    },
  });
  db.prepare("INSERT INTO users(id,username,password_hash,recovery_hash,created_at) VALUES('u','owner','p','r',0)").run();
  db.prepare(`INSERT INTO scenario_sets
    (id,user_id,symbol,title,branches,created_at,updated_at)
    VALUES('sc1','u','NVDA','Private scenario','[]',0,?)`).run(now);
  const save = db.prepare(`INSERT INTO research_sources
    (id,user_id,symbol,kind,title,content,hash,fetched_at,connector)
    VALUES(?,'u','NVDA','headline',?,'',?,?,'news')`);
  for (let i = 0; i < 5; i++) save.run(String(i), "Private " + i, String(i), now - i);
  const event = { type: "osint", lat: 24, lon: 119, publishedAt: now - 1000 };
  archive.recordEvents([
    { ...event, id: "1", name: "Issuer event", symbol: "nvda" },
    { ...event, id: "2", name: "Regional event", nodeId: "taiwan-strait" },
    { ...event, id: "3", name: "Unrelated issuer", symbol: "AAPL", nodeId: "taiwan-strait" },
    { ...event, id: "4", name: "Unrelated region", nodeId: "suez" },
    { ...event, id: "5", name: "Old event", symbol: "NVDA", publishedAt: now - 32 * 86400000 },
  ]);
  const snapshot = await globe.stockFocus("u", "NVDA", "", { snapshot: true });
  assert.equal(calls, 0);
  assert.equal(snapshot.news.length, 5);
  assert.equal(snapshot.recentEvents.length, 2);

  const profile = await globe.stockFocus("u", "nvda");
  assert.equal(calls, 1);
  assert.equal(profile.news.length, 7);
  assert.equal(profile.geocodedNews.length, 1);
  assert.ok(!profile.exposures.some((e) => e.id === "suez"));
  assert.deepEqual(profile.secFilings.map((s) => s.title), ["10-Q"]);
  assert.deepEqual(profile.recentEvents.map((e) => [e.title, e.scope]), [
    ["Issuer event", "asset"], ["Regional event", "node"],
  ]);
  assert.equal(profile.politicalDisclosures[0].member, "A. Member");
  const guest = await globe.stockFocus(null, "NVDA");
  assert.doesNotMatch(JSON.stringify(guest), /Private/);

  const html = renderDetailModal({
    selection: { type: "stock-origin", symbol: "NVDA", profile },
    authenticated: false,
    overview: {
      fabMinerals: [{ id: "hub", symbols: ["NVDA"], name: "Linked fab" }],
      macroCatalysts: [{ id: "next", title: "Rate decision", symbols: ["NVDA"], scheduledAt: now + 86400000 }],
    },
  });
  for (const label of ["Issuer &lt;update&gt;", "Issuer event", "Regional event", "Linked fab",
    "Rate decision", "10-Q", "A. Member", "Structural model", 'data-focus-marker="hsinchu-tsmc"']) {
    assert.ok(html.includes(label), label);
  }
  assert.doesNotMatch(html, /javascript:|<update>|#\/explore|Private scenario/);
  const signed = renderDetailModal({
    selection: { type: "stock-origin", symbol: "NVDA", profile },
    authenticated: true,
  });
  assert.match(signed, /Private scenario/);
  assert.match(signed, /scenario=sc1/);
});

test("annual pricing carries dated corporate actions and a clearly marked last close through a quote outage", async (t) => {
  const time = Math.floor(Date.now() / 1000) - 86400;
  const market = createMarketService({
    provider: yahooProvider({
      fetcher: async (url) => {
        const query = new URL(url).searchParams;
        if (query.get("range") === "1d") throw Error("quote offline");
        assert.equal(query.get("events"), "div,splits,capitalGains");
        return Response.json({ chart: { result: [{
          meta: { symbol: "VOD.L", currency: "GBp", exchangeTimezoneName: "Europe/London" },
          timestamp: [time - 86400, time],
          indicators: { quote: [{ close: [100, 105] }] },
          events: {
            dividends: { a: { amount: 2.5, date: time }, b: { amount: -1, date: time - 86400 } },
            splits: { a: { numerator: 3, denominator: 2, date: time - 86400 },
              b: { numerator: 1, denominator: 0, date: time } },
            capitalGains: { future: { amount: 100, date: time + 86400 * 10 } },
          },
        }] } });
      },
    }),
  });
  const { globe } = fixture(t, { market });
  const profile = await globe.stockFocus(null, "VOD.L");
  assert.equal(profile.marketActions.length, 2);
  assert.equal(profile.coverage.quote, false);
  assert.equal(profile.quote.price, 1.05);
  assert.equal(profile.quote.historical, true);
  assert.equal(pricePerformance(profile.history).period, "1D");
  const html = renderDetailModal({
    selection: { symbol: profile.symbol, type: "stock-origin", profile },
  });
  assert.match(html, /Last close/);
  assert.match(html, /Ex-dividend · 0.025 GBP per share/);
  assert.match(html, /Stock split · 3 for 2/);
  assert.match(html, /id="globe-tab-events" aria-selected="true"/);
  assert.match(html, /data-retry-stock/);
  assert.doesNotMatch(html, /Capital gain/);
});

test("a chosen dossier tab survives fresh headlines and distinguishes coverage at mapped hubs", () => {
  const profile = {
    ...buildStockGlobalProfile({ symbol: "VWCE.DE" }),
    news: [{ title: "Fund news", publisher: "Publisher" }],
    recentEvents: [{ scope: "node", isHeadline: true, title: "Regional story", node: "Frankfurt" }],
  };
  const html = renderDetailModal({
    selection: { symbol: profile.symbol, type: "stock-origin", profile, tab: "supply" },
  });
  assert.match(html, /id="globe-tab-supply" aria-selected="true"/);
  assert.match(html, /id="globe-tab-news" aria-selected="false"/);
  assert.match(html, /Asset news[\s\S]+Fund news[\s\S]+News near exposure nodes[\s\S]+Regional story/);
  assert.doesNotMatch(html, /63% US/);
});

test("direct headlines win over market roundups and crypto matching understands quoted currency pairs", () => {
  const tickerFeed = tickerHeadlines([
    { title: "Bitcoin market update", url: "https://example.org/1" },
    { title: "BTC weekly flows", url: "https://example.org/2" },
    { title: "USD rallies", url: "https://example.org/3" },
    { title: "Semiconductors in Taiwan", summary: "Bitcoin mentioned in passing", url: "https://example.org/4" },
  ], "BTC-USD", "Bitcoin USD");
  const { news, headlines } = stockSources([
    { kind: "headline", title: "Stock market wrap", connector: "news", publishedAt: Date.now() },
    ...tickerFeed,
  ], "BTC-USD", "Bitcoin USD");
  assert.deepEqual(news.map((n) => n.title), [
    "Bitcoin market update", "BTC weekly flows", "Stock market wrap", "Semiconductors in Taiwan",
  ]);
  assert.deepEqual(news.map((n) => n.related), [false, false, true, true]);
  assert.equal(headlines.length, 2);
  const profile = buildStockGlobalProfile({ symbol: "BTC-USD", sources: headlines });
  assert.equal(profile.geocodedNews.length, 0);
  const html = renderDetailModal({
    selection: { symbol: profile.symbol, type: "stock-origin", profile: { ...profile, news } },
  });
  assert.match(html, /Bitcoin market update[\s\S]+Related market coverage[\s\S]+Stock market wrap/);
});

test("international news fallback requires the exact feed and a matching company or ticker mention", async () => {
  let calls = 0;
  const feeds = createIntelFeeds({
    fetcher: async (url) => {
      calls++;
      assert.equal(new URL(url).hostname, "feeds.finance.yahoo.com");
      return new Response(`<rss><channel><description>Latest Financial News for VOW3.DE</description>
        <item><title>Volkswagen reports quarterly results</title><link>https://example.org/vw</link></item>
        <item><title>VOW3 expands</title><link>https://example.org/ex</link></item>
        <item><title>Markets close up</title><link>https://example.org/market</link></item>
        <item><title>VOW33 update</title><link>https://example.org/other</link></item>
        <item><title>Volkswagen</title><link>javascript:void(0)</link></item>
        </channel></rss>`);
    },
  });
  const items = await feeds.readStockHeadlines("VOW3.DE");
  assert.deepEqual(tickerHeadlines(items, "VOW3.DE", "Volkswagen AG").map((n) => n.title),
    ["Volkswagen reports quarterly results", "VOW3 expands"]);
  await feeds.readStockHeadlines("VOW3.DE");
  assert.equal(calls, 1);
  assert.deepEqual(await feeds.readStockHeadlines("VOW.DE"), []);
  feeds.stop();
});

test("slow connectors cannot hide fast headlines, and failed providers recover on retry", async (t) => {
  const never = () => new Promise(() => {});
  const connectors = createConnectors({
    secAgent: "",
    fetcher: async (url) => {
      if (url.includes("gdelt")) return never();
      return Response.json({ news: [
        { relatedTickers: ["SAP.DE"], title: "Annual meeting", link: "https://example.org/a" },
        { relatedTickers: ["SAP"], title: "Different listing" },
      ] });
    },
  });
  let retry = false;
  const { globe } = fixture(t, {
    stockTimeoutMs: 35, connectors,
    market: {
      rawQuote: () => {
        if (!retry) throw Error("offline");
        return { symbol: "SAP.DE", price: 109, currency: "EUR" };
      },
      history: never,
    },
  });
  const result = await globe.stockFocus(null, "SAP.DE");
  assert.equal(result.quote, null);
  assert.deepEqual(result.news.map((n) => n.title), ["Annual meeting"]);
  assert.equal(result.coverage.news, true);
  assert.equal(result.coverage.filings, "not-configured");
  assert.ok(result.exposures.length > 0);
  retry = true;
  assert.equal((await globe.stockFocus(null, "SAP.DE")).quote.price, 109);
  await assert.rejects(globe.stockFocus(null, "../"), { statusCode: 400 });
});

test("globe accepts international listings, funds, crypto, benchmarks, FX and futures without changing ordinary market search", async (t) => {
  const market = createMarketService({
    provider: yahooProvider({
      fetcher: async () => Response.json({
        quotes: [
          { quoteType: "EQUITY", symbol: "VIXY", shortname: "Vixy" },
          { quoteType: "INDEX", symbol: "^VIX", shortname: "Volatility", exchange: "CBOE" },
        ],
      }),
    }),
  });
  const { globe } = fixture(t, { market });
  assert.deepEqual((await market.search("^vix")).results.map((s) => s.symbol), ["VIXY"]);
  const results = await globe.search(null, "^vix");
  assert.equal(results.stocks[0].symbol, "^VIX");
  assert.equal(results.stocks[0].name, "Volatility");
  const dropdown = renderSearchDropdown({ open: true, query: "^vix", results });
  assert.match(dropdown, /data-select-stock="\^VIX" data-stock-name="Volatility"/);
  for (const symbol of ["^VIX", "EURUSD=X", "0700.HK", "BTC-USD", "BZ=F", "BRK-B", "VWCE.DE", "F"]) {
    assert.equal(globeSymbol(symbol.toLowerCase()), symbol);
    assert.ok(renderSearchDropdown({ open: true, query: symbol, results: {} }).includes(`data-select-stock="${symbol}"`));
  }
  const history = Array.from({ length: 252 }, (_, i) => ({ price: i + 1 }));
  const fund = buildStockGlobalProfile({ symbol: "VWCE.DE", history });
  assert.equal(fund.history[0].price, 1);
  assert.equal(fund.sector, "etf");
  assert.equal(fund.exposures[0].provenance, "etf-basket");
  assert.equal(buildStockGlobalProfile({ symbol: "BTC-USD" }).modelLabel, "Macro context");
  assert.equal(buildStockGlobalProfile({ symbol: "CL=F" }).sector, "energy");
});

// Exercise the actual delegated handlers without constructing a Three.js scene.
// Hold the atlas request open while the controller processes input and responses.
function mountGlobeControls(t) {
  const elements = new Map();
  function element() {
    return {
      events: {}, value: "", innerHTML: "",
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener(event, handler) { this.events[event] = handler; },
      removeEventListener() {}, insertAdjacentHTML() {}, setAttribute() {}, blur() {},
      querySelector: () => null,
      querySelectorAll: () => [],
    };
  }
  const root = element();
  root.querySelector = (key) => {
    if (key === "#globe-loader") return null;
    if (!elements.has(key)) elements.set(key, element());
    return elements.get(key);
  };
  let work;
  t.after(() => work?.destroy());
  const globals = { document: element(), window: element(), cancelAnimationFrame() {} };
  for (const [key, value] of Object.entries(globals)) {
    const previous = globalThis[key];
    globalThis[key] = value;
    t.after(() => {
      if (previous === undefined) delete globalThis[key];
      else globalThis[key] = previous;
    });
  }
  const pending = [];
  t.mock.method(globalThis, "fetch", (path, options) => {
    if (path.startsWith("/data/")) return new Promise(() => {});
    return new Promise((resolve) => pending.push({
      path, signal: options.signal,
      reply: (data, status) => resolve(Response.json(data, { status })),
    }));
  });
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const click = (key, dataset = {}) => root.events.click({
    target: { closest: (query) => query === "[data-" + key + "]" ? { dataset } : null },
  });
  work = mountGlobe(root, { initialPage: {}, authenticated: false });
  return { root, pending, flush, click };
}

test("quick selection, Enter during debounce, close, retry and stale responses share one dossier lifecycle", async (t) => {
  const { root, pending, flush, click } = mountGlobeControls(t);
  const modal = root.querySelector("#globe-modal-slot");
  const input = root.querySelector("#globe-search-input");
  click("select-stock", { selectStock: "NVDA" });
  assert.match(modal.innerHTML, /NVDA asset dossier/);
  const stale = pending.shift();
  input.value = "Volkswagen";
  input.events.input();
  input.events.keydown({ key: "Enter", preventDefault() {} });
  const search = pending.shift();
  assert.match(search.path, /search\?q=Volkswagen/);
  search.reply({ stocks: [{ symbol: "VOW3.DE", name: "Volkswagen", subtitle: "Volkswagen · XETRA" }] });
  await flush();
  const current = pending.shift();
  assert.equal(current.path, "/api/globe/stock/VOW3.DE?name=Volkswagen");
  assert.ok(stale.signal.aborted);
  current.reply(buildStockGlobalProfile({ symbol: "VOW3.DE", name: "Volkswagen" }));
  stale.reply(buildStockGlobalProfile({ symbol: "NVDA" }));
  await flush();
  assert.match(modal.innerHTML, /VOW3.DE asset dossier/);
  assert.match(modal.innerHTML, /Supply chain/);
  assert.doesNotMatch(modal.innerHTML, /NVDA/);
  click("refresh-feeds");
  pending.shift().reply(null);
  await flush();
  pending.shift().reply({
    ...buildStockGlobalProfile({ symbol: "VOW3.DE", name: "Unverified replacement" }),
    coverage: { identified: false },
  });
  await flush();
  assert.match(modal.innerHTML, /Refresh failed/);
  assert.match(modal.innerHTML, /Volkswagen/);
  assert.doesNotMatch(modal.innerHTML, /Unverified replacement/);
  click("close-modal");
  assert.equal(modal.innerHTML, "");
  click("open-dossier");
  assert.match(modal.innerHTML, /VOW3.DE asset dossier/);
  click("select-stock", { selectStock: "AAPL" });
  pending.shift().reply({}, 503);
  await flush();
  assert.match(modal.innerHTML, /data-retry-stock/);
  click("retry-stock");
  const retry = pending.shift();
  assert.match(retry.path, /stock\/AAPL/);
  click("close-modal");
  assert.ok(retry.signal.aborted);
  retry.reply(buildStockGlobalProfile({ symbol: "AAPL" }));
  await flush();
  assert.equal(modal.innerHTML, "");
  click("select-stock", { selectStock: "BOGUS" });
  pending.shift().reply({
    ...buildStockGlobalProfile({ symbol: "BOGUS" }),
    coverage: { identified: false },
  });
  await flush();
  assert.match(modal.innerHTML, /Couldn’t verify this ticker/);
  assert.match(modal.innerHTML, /data-retry-stock/);
  assert.doesNotMatch(modal.innerHTML, /data-focus-marker/);
});

test("late Globe tool results cannot replace another scenario or reopen a dismissed panel", async (t) => {
  const { root, pending, flush, click } = mountGlobeControls(t);
  const slot = root.querySelector("#globe-tools-modal-slot");
  slot.replaceChildren = () => {
    if (slot.firstElementChild) slot.firstElementChild.isConnected = false;
    slot.firstElementChild = null;
  };
  Object.defineProperty(slot, "innerHTML", {
    set(html) {
      slot.replaceChildren();
      if (!html) return;
      const result = { innerHTML: "", removeAttribute() {} };
      const title = {};
      slot.firstElementChild = {
        isConnected: true,
        querySelector(key) {
          if (key === "h3") return title;
          if (key === "[data-tool-result]") return result;
          return null;
        },
      };
    },
  });
  click("open-hydro-gauges");
  const gauges = pending.shift();
  click("close-tools-modal");
  gauges.reply({ gauges: [] });
  await flush();
  assert.equal(slot.firstElementChild, null);

  click("open-stress-test");
  const prior = pending.shift();
  click("stress-scenario", { stressScenario: "taiwan-strait" });
  const active = pending.shift();
  const panel = slot.firstElementChild;
  active.reply({ scenario: { title: "Taiwan Strait", center: {} }, hasPortfolio: false });
  await flush();
  prior.reply({}, 503);
  await flush();
  assert.equal(slot.firstElementChild, panel);
  assert.equal(panel.querySelector("h3").textContent, "Taiwan Strait");
  const output = panel.querySelector("[data-tool-result]").innerHTML;
  assert.match(output, /Sign in to estimate portfolio impact/);
  assert.doesNotMatch(output, /globe-stress-kpis|Unable to run/);
});
