import { assetActions } from "../watchlists/asset-actions.js";
import { heatLink } from "../../shared/heat.js";
import { scrollBehavior } from "../../shared/motion.js";
import { workspaceURL, assetRoute } from "../../app/router.js";
import { mountAssetContextDock } from "../portfolio/context-dock.js";
import { request } from "../../shared/http.js";
import { counted, esc } from "../../shared/format.js";
import { icon, monogram, bindLogos, toast } from "../../shared/ui.js";
import { mountPriceChart } from "../charts/price-chart.js";
import { avatar, chamber, party, choosePolitician } from "./people.js";
import { mountPeopleRail } from "./people-rail.js";
import { careerView, powerView } from "./insights.js";
import { disclosureRow, filingDate } from "./disclosures.js";
import { mountReturnEstimate } from "./returns.js";
import {
  capitolLoading,
  peopleLoading,
  resultsLoading,
  capitolFilters,
  sameCapitolFilters,
  disclosureQuery,
} from "./loading.js";

const count = (n) => Number(n || 0).toLocaleString();
function architecture() {
  return `<svg class="capitol-architecture" viewBox="180 12 800 400" fill="none" aria-hidden="true"><defs><radialGradient id="capitol-aura"><stop stop-color="#387e61" stop-opacity=".32"/><stop offset="1" stop-color="#17372b" stop-opacity="0"/></radialGradient><linearGradient id="capitol-lines" x2="0" y2="1"><stop stop-color="#9ac3a7" stop-opacity=".86"/><stop offset="1" stop-color="#568d74" stop-opacity=".34"/></linearGradient></defs><ellipse cx="690" cy="230" rx="380" ry="270" fill="url(#capitol-aura)"/><g stroke="url(#capitol-lines)" stroke-width="1"><path d="M210 392h760M245 380h690M270 367h640M290 350h600M310 338h560M335 320h510M355 280h470M355 275l235-65 235 65M548 210v-32h84v32M542 178h96M548 170c0-63 20-103 42-109 22 6 42 46 42 109M538 170h104M555 160c0-57 17-89 35-99 18 10 35 42 35 99M568 160c0-50 10-86 22-99 12 13 22 49 22 99M578 160l12-99 12 99M580 61V45h20v16M590 45V29m-5 0h10M365 280v40m28-40v40m28-40v40m28-40v40m28-40v40m28-40v40m28-40v40m28-40v40m28-40v40m28-40v40m28-40v40m28-40v40m28-40v40m28-40v40m28-40v40m28-40v40m28-40v40"/><ellipse cx="590" cy="178" rx="48" ry="5"/><ellipse cx="590" cy="170" rx="52" ry="5"/><path d="M80 420 500 220m500 200L680 220M0 400h1000M70 430h930M270 440V320m50 120V300m550 140V300m50 140V320" stroke-dasharray="2 10"/></g><g fill="#8ec8a5"><circle cx="590" cy="29" r="2.5"/><circle cx="310" cy="338" r="2" opacity=".5"/><circle cx="870" cy="338" r="2" opacity=".5"/></g></svg>`;
}
export function mountPolitics(
  root,
  { model, go, writeContext, ready, initialPage },
) {
  const ownerId = model.currentUser.id || model.currentUser.username;
  const memory =
    model.politics ||
    (model.politics = {
      days: 90,
      chamber: "all",
      side: "all",
      scope: "all",
      q: "",
      member: "",
      ticker: "",
    });
  let alive = true,
    epoch = 0,
    controller = null,
    searchTimer,
    chart = null,
    peopleRail = null,
    context = null,
    returnEstimate = null,
    chartTicker = null,
    returnMember = null,
    renderedMember = null,
    appliedFilters = null,
    renderedOnce = false,
    data = null,
    lists = [],
    rows = [],
    firstOffset = 0,
    restoreRow = true,
    more = false,
    resetting = false,
    feedMetadata = null,
    checking = false,
    statusController = null,
    lastClientCheck = 0;
  const setupController = new AbortController();
  const live = () => alive && root.isConnected;
  function routeValues(extra = {}) {
    const values = {
      ...capitolFilters(memory),
      filing: memory.filing,
      view: memory.view,
      band: memory.band,
      ...extra,
    };
    for (const key of ["chamber", "scope", "side"])
      if (values[key] === "all") delete values[key];
    if (values.days === 90) delete values.days;
    return values;
  }
  function changeFilter(replace = false) {
    clearTimeout(searchTimer);
    memory.filing = "";
    writeContext("politics", routeValues(), { replace });
    load();
  }
  function subject(extra) {
    go(workspaceURL("politics", routeValues({ filing: null, ...extra })));
  }
  function investigation() {
    const active = Boolean(
      memory.member ||
      memory.ticker ||
      memory.filing ||
      memory.q ||
      ["chamber", "scope", "side"].some((key) => memory[key] !== "all"),
    );
    root.classList.toggle("is-investigating", active);
    return active;
  }
  investigation();
  const header = `<header class="capitol-hero">${architecture()}<div class="capitol-title"><h1>Capitol<span aria-hidden="true">.</span></h1><div class="capitol-freshness" data-feed-status role="status">Fetching disclosures</div><div class="capitol-sync-row" data-sync-status role="status"></div></div><div class="capitol-stats" data-capitol-stats><div><span>Disclosures</span><b>—</b></div><div><span>Filers</span><b>—</b></div><div><span>Median filing lag</span><b>—</b></div></div></header>`;
  const controls = `<div class="capitol-controls"><div class="capitol-search">${icon("research")}<input type="search" aria-label="Search politicians and assets" placeholder="Person or asset" value="${esc(memory.q)}" autocomplete="off"></div><button class="link capitol-people-button" data-people aria-haspopup="dialog">All people ${icon("chevron")}</button><div class="capitol-filters"><details class="filing-options"><summary>Filters ${icon("chevron")}</summary><div class="filing-fields"><select data-filter="scope" aria-label="Disclosure scope"><option value="all">All disclosures</option><option value="portfolio">My holdings</option></select><select data-filter="chamber" aria-label="Branch or chamber">${[
    ["all", "All chambers"],
    ["house", "House"],
    ["senate", "Senate"],
    ["executive", "Executive"],
  ]
    .map(
      ([v, t]) =>
        `<option value="${v}" ${memory.chamber === v ? "selected" : ""}>${t}</option>`,
    )
    .join(
      "",
    )}</select><select data-filter="side" aria-label="Transaction direction">${[
    ["all", "All transactions"],
    ["buy", "Purchases"],
    ["sell", "Sales"],
    ["exchange", "Exchanges"],
  ]
    .map(
      ([v, t]) =>
        `<option value="${v}" ${memory.side === v ? "selected" : ""}>${t}</option>`,
    )
    .join(
      "",
    )}</select></div></details><div class="capitol-period" aria-label="Filing date window">${[
    [30, "30D"],
    [90, "90D"],
    [365, "1Y"],
    [0, "All"],
  ]
    .map(
      ([v, t]) =>
        `<button data-days="${v}" aria-pressed="${Number(memory.days) === v}">${t}</button>`,
    )
    .join(
      "",
    )}</div></div><div class="capitol-filter-summary" data-filter-summary></div></div><div class="capitol-query-status" data-query-status role="status"></div>`;
  root.innerHTML = header + capitolLoading(memory, controls);
  const peopleSection = root.querySelector("[data-capitol-people]");
  if (memory.scope.startsWith("list:")) {
    root
      .querySelector("[data-filter=scope]")
      .insertAdjacentHTML(
        "beforeend",
        `<option data-pending-list value="${esc(memory.scope)}">Watchlist</option>`,
      );
  }
  root.querySelector("[data-filter=scope]").value = memory.scope;
  root.querySelector("input").oninput = (e) => {
    memory.q = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => changeFilter(true), 250);
  };
  root.querySelectorAll(".capitol-controls select[data-filter]").forEach(
    (s) =>
      (s.onchange = () => {
        memory[s.dataset.filter] = s.value;
        if (!resetting) changeFilter();
      }),
  );
  function photos() {
    bindLogos();
  }
  root.addEventListener(
    "error",
    (event) => {
      if (event.target.matches?.(".political-avatar img"))
        event.target.hidden = true;
    },
    { capture: true, signal: setupController.signal },
  );
  function stats() {
    const s = data.summary;
    root.querySelector("[data-capitol-stats]").innerHTML =
      `<div><span>Disclosures</span><b>${count(s.count)}</b></div><div><span>Filers</span><b>${count(s.people)}</b></div><div><span>Median filing lag</span><b>${Number.isFinite(s.medianLag) ? count(s.medianLag) + "<small>d</small>" : "—"}</b></div>`;
    freshness();
  }
  function freshness() {
    const meta = feedMetadata || data;
    if (!meta || !live()) return;
    const c = meta.coverage;
    const feed = root.querySelector("[data-feed-status]");
    const sync = root.querySelector("[data-sync-status]");
    const focused = document.activeElement;
    const restore = ["data-coverage", "data-refresh", "data-apply-update"].find(
      (attr) =>
        (feed.contains(focused) || sync.contains(focused)) &&
        focused.hasAttribute(attr),
    );
    feed.innerHTML = c
      ? `<span class="capitol-status-dot ${meta.status === "available" ? "" : "delayed"}"></span><span>Filed through ${filingDate(c.through)}${meta.status === "cached" ? " · cached" : meta.status === "stale" ? " · check overdue" : meta.status === "delayed" ? " · source lag" : ""}</span><button class="link" data-coverage>Coverage ${icon("arrow")}</button>`
      : data?.summary?.count
        ? "<span>Filing coverage unavailable</span>"
        : "<span>Disclosures unavailable</span>";
    const age = meta.checkedAt
      ? Math.max(0, Math.floor((Date.now() - meta.checkedAt) / 60000))
      : null;
    const checked =
      age === null
        ? "Check for updates"
        : age < 1
          ? "Checked just now"
          : age < 60
            ? `Checked ${age}m ago`
            : `Checked ${Math.floor(age / 60)}h ago`;
    const pending =
      data?.version && meta.version && meta.version !== data.version;
    sync.innerHTML = `<button class="link capitol-refresh ${checking || meta.refreshing ? "is-checking" : ""}" data-refresh aria-description="Check for new disclosures" aria-disabled="${checking}" title="Automatic checks every 12 hours">${icon("refresh")}<span>${checking || meta.refreshing ? "Checking source" : checked}</span></button>${pending ? '<button class="link capitol-new-filings" data-apply-update>New filings · Show latest ' + icon("arrow") + "</button>" : `<span class="capitol-sync-cadence">Every 12h${meta.historyStatus === "importing" ? " · importing history" : meta.historyStatus === "unavailable" ? " · history unavailable" : meta.historyStatus === "cached" ? " · history cached" : ""}</span>`}`;
    if (restore)
      (
        root.querySelector(`[${restore}]`) ||
        sync.querySelector("[data-refresh]")
      ).focus({ preventScroll: true });
    const fetched = root.querySelector("[data-last-checked]");
    if (fetched)
      fetched.textContent = meta.checkedAt
        ? new Date(meta.checkedAt).toLocaleString()
        : "Not verified yet";
  }
  async function checkUpdates(force = false) {
    if (
      !live() ||
      checking ||
      document.hidden ||
      (!force && Date.now() - lastClientCheck < 10000)
    )
      return;
    checking = true;
    lastClientCheck = Date.now();
    statusController = new AbortController();
    freshness();
    try {
      const next = await request(
        force ? "/api/politics/refresh" : "/api/politics/status",
        force ? "POST" : "GET",
        force ? {} : undefined,
        { signal: statusController.signal, timeout: 30000, ownerId },
      );
      if (!live()) return;
      feedMetadata = next;
      // Never remount an active chart, close an expanded filing, or steal keyboard focus.
      if (
        data &&
        next.version &&
        data.version !== next.version &&
        !chart &&
        !root.querySelector(".disclosure-detail:not([hidden])") &&
        !root.contains(document.activeElement) &&
        !document.querySelector("dialog[open]") &&
        root
          .querySelector("[data-capitol-results]")
          .getAttribute("aria-busy") !== "true"
      )
        await load(false, { quiet: true });
    } catch (e) {
      if (live() && e.name !== "AbortError") {
        if (feedMetadata || data)
          feedMetadata = {
            ...(feedMetadata || data),
            status: "cached",
            refreshing: false,
          };
        if (force) toast(e.message);
      }
    } finally {
      checking = false;
      freshness();
    }
  }

  const tradeRow = (r) => disclosureRow(r, memory.filing === r.id);

  function flow() {
    let bars = data.summary.flow;
    const annual = bars.length > 24;
    if (annual) {
      const years = new Map();
      for (const b of bars) {
        const year = b.date.slice(0, 4),
          v = years.get(year) || { date: year, buys: 0, sells: 0, other: 0 };
        v.buys += b.buys;
        v.sells += b.sells;
        v.other += b.other;
        years.set(year, v);
      }
      bars = [...years.values()];
    }
    if (!bars.length) return "";
    const max = Math.max(...bars.map((b) => b.buys + b.sells + b.other), 1);
    return `<div class="disclosure-flow"><div class="capitol-section-title"><span>Disclosure flow</span><span class="flow-legend"><i></i>Buy<i></i>Sell</span></div><div class="disclosure-flow-bars" role="img" aria-label="${annual ? "Annual" : "Monthly"} disclosed transaction counts">${bars.map((b) => `<div title="${b.date}: ${counted(b.buys, "purchase")}, ${counted(b.sells, "sale")}, ${b.other} other"><span class="flow-bar"><i style="height:${(b.buys / max) * 100}%"></i><i style="height:${(b.sells / max) * 100}%"></i><i style="height:${(b.other / max) * 100}%"></i></span><small>${annual ? b.date.slice(2) : new Date(b.date + "-15").toLocaleDateString("en-GB", { month: "short" })}</small></div>`).join("")}</div></div>`;
  }
  function emptyAction() {
    if (!data.coverage)
      return `<button class="link" data-retry>Retry ${icon("refresh")}</button>`;
    if (memory.member && memory.days)
      return `<button class="link" data-days="0">Show all filing dates ${icon("arrow")}</button>`;
    if (
      memory.member &&
      !memory.q &&
      !memory.ticker &&
      ["scope", "side", "chamber"].every((key) => memory[key] === "all")
    )
      return "<p>This filer has no disclosures in the available records.</p>";
    return `<button class="link" data-reset>Reset filters ${icon("arrow")}</button>`;
  }
  function renderPeople(members, sameQuery) {
    const saved = model.capitolPeoplePosition;
    const position = sameQuery
      ? peopleRail?.position()
      : sameCapitolFilters(saved?.filters, appliedFilters)
        ? saved
        : null;
    peopleRail?.destroy();
    peopleRail = null;
    peopleSection.hidden = Boolean(data.member) || !members.length;
    if (peopleSection.hidden) {
      peopleSection.replaceChildren();
      return;
    }
    peopleRail = mountPeopleRail(peopleSection, members, position);
  }
  function render({ sameQuery = false } = {}) {
    const s = data.summary,
      result = root.querySelector("[data-capitol-results]");
    stats();
    const investigating = investigation();
    filterSummary();
    result.classList.toggle("is-first-reveal", !renderedOnce);
    renderedOnce = true;
    const retainedChart =
      chartTicker === memory.ticker
        ? result.querySelector("[data-capitol-chart]")
        : null;
    const retainedContext = retainedChart
      ? result.querySelector("[data-capitol-context]")
      : null;
    const retainedReturns =
      memory.view === "returns" && returnMember === data.member?.id
        ? result.querySelector(".political-returns")
        : null;
    const retainMember = renderedMember && renderedMember === data.member?.id;
    const retainedFocus = retainMember
      ? result.querySelector(".politician-focus")
      : null;
    const retainedViews = retainMember
      ? result.querySelector(".filer-views")
      : null;
    const overviewOpen = result.querySelector(".capitol-overview")?.open;
    renderPeople(s.members, sameQuery);
    if (!retainedChart) {
      context?.destroy();
      context = null;
      chart?.destroy();
      chart = null;
      chartTicker = null;
    }
    if (!retainedReturns) {
      returnEstimate?.destroy();
      returnEstimate = null;
      returnMember = null;
    }
    const asset = memory.ticker
      ? {
          symbol: memory.ticker,
          name:
            rows.find((r) => r.ticker === memory.ticker)?.asset ||
            memory.ticker,
        }
      : null;
    const from = history.state?.fromRecord;
    const back =
      from?.hash?.startsWith("#/politics?") && (memory.member || memory.ticker)
        ? '<button class="link return-to-filing" data-back-record>' +
          icon("arrowLeft") +
          " Back to filing</button>"
        : "";
    result.innerHTML = `${back}${
      data.member
        ? `<section class="politician-focus">${avatar(data.member, true)}<div><span class="eyebrow">${esc(chamber(data.member.chamber))}${data.member.party ? " · " + party(data.member.party) : ""}</span><h2>${esc(data.member.name)}</h2><p>${esc(data.member.state || data.member.office)}</p><button class="link" data-clear-person>${icon("arrowLeft")} All filers</button></div></section><nav class="section-nav filer-views" aria-label="Filer views"><button data-filer-view="records" aria-current="${memory.view !== "returns" ? "page" : "false"}">Disclosures</button><button data-filer-view="returns" aria-current="${memory.view === "returns" ? "page" : "false"}">Modeled performance</button></nav>${memory.view === "returns" ? '<section class="political-returns"></section>' : ""}${careerView(data.career)}${flow()}`
        : ""
    }
    ${
      asset
        ? `<section class="capitol-asset-focus"><header><div>${monogram(asset)}<h2>${esc(asset.symbol)}</h2><button class="icon-button" data-clear-ticker aria-label="Clear asset filter">${icon("close")}</button></div><span>${assetActions(asset)}<a class="link" href="#/globe?symbol=${encodeURIComponent(asset.symbol)}">${icon("globe")} Globe</a><button class="link" data-research="${esc(asset.symbol)}">Research ${icon("arrow")}</button></span></header><div data-capitol-chart class="price-history"></div><nav data-capitol-context></nav></section>`
        : s.tickers.length
          ? `<section class="disclosure-assets"><div class="capitol-section-title"><h2>Asset activity</h2>${heatLink(
              "capitol",
              "Net buys heatmap",
              s.tickers.map((t) => t.buys - t.sells),
              Math.max(1, ...s.tickers.map((t) => Math.abs(t.buys - t.sells))),
              false,
              capitolFilters(memory),
            )}</div><div class="disclosure-asset-rail">${s.tickers
              .slice(0, 8)
              .map(
                (a) =>
                  `<button data-ticker="${esc(a.symbol)}">${monogram(a)}<span><strong>${esc(a.symbol)}</strong><small>${a.members} ${a.members === 1 ? "filer" : "filers"}</small></span><span class="asset-disclosure-count"><b>${count(a.count)}</b><small><i class="buy">${a.buys}</i> / <i class="sell">${a.sells}</i></small></span></button>`,
              )
              .join("")}</div></section>`
          : ""
    }
    ${asset ? powerView(data.power, asset.symbol, Number(memory.days)) : ""}
    ${(() => {
      const xref = data.globeCrossRefs;
      if (!xref) return "";
      const policies = xref.policyEvents || [];
      const theaters = xref.exposedTheaters || [];
      const catalysts = xref.upcomingCatalysts || [];
      if (!policies.length && !theaters.length && !catalysts.length) return "";
      return `<section class="capitol-globe-crossref"><div class="capitol-section-title"><h2>${asset ? `Policy & Geopolitical Overlap · ${esc(asset.symbol)}` : "Policy & Export-Control Radar"}</h2><a class="link" href="${asset ? `#/globe?symbol=${encodeURIComponent(asset.symbol)}` : "#/globe"}">Open Globe ${icon("globe")}</a></div>${theaters.length ? `<div class="capitol-xref-pills">${theaters.map((t) => `<a class="capitol-xref-pill" href="#/globe?node=${encodeURIComponent(`conflict:${t.id}`)}"><strong>${esc(t.name)}</strong><span>${esc(t.status || "active")}${t.intensity != null ? ` · ${t.intensity}` : ""}</span></a>`).join("")}</div>` : ""}${
        policies.length
          ? `<ul class="capitol-xref-list">${policies
              .slice(0, 5)
              .map(
                (p) =>
                  `<li><a href="${esc(p.url || "https://www.federalregister.gov/")}" target="_blank" rel="noopener noreferrer">${esc(p.title)}</a><small>${esc(p.source || "Federal Register")}${p.publishedAt ? ` · ${filingDate(new Date(p.publishedAt).toISOString().slice(0, 10))}` : ""}</small></li>`,
              )
              .join("")}</ul>`
          : ""
      }${
        catalysts.length && asset
          ? `<div class="capitol-xref-catalysts"><span>Upcoming macro catalysts:</span> ${catalysts
              .slice(0, 4)
              .map(
                (c) =>
                  `<a href="#/globe?node=${encodeURIComponent(c.nodeId || "")}">${esc(c.shortName || c.title)} (${c.daysAway <= 0 ? "today" : `T-${c.daysAway}d`})</a>`,
              )
              .join(" · ")}</div>`
          : ""
      }</section>`;
    })()}
    <section class="disclosure-ledger"><header class="capitol-section-title"><h2>Disclosures <span>${count(s.count)}</span></h2><span ${!s.count ? "hidden" : ""}><i class="buy">${counted(s.buys, "buy")}</i> · <i class="sell">${counted(s.sells, "sell")}</i></span></header><div class="disclosure-columns" aria-hidden="true" ${!rows.length ? "hidden" : ""}><span>Filer</span><span>Asset</span><span>Action</span><span>Range · USD</span><span>Filed</span><span></span></div><button class="link" data-earlier ${firstOffset ? "" : "hidden"}>Previous disclosures</button><div data-trade-rows>${rows.map(tradeRow).join("") || `<div class="capitol-empty"><span>${icon("layers")}</span><h3>${data.coverage ? "No matching disclosures" : "The disclosure feed is unavailable"}</h3>${emptyAction()}</div>`}</div><button class="disclosure-more link" data-more ${data.nextOffset === null ? "hidden" : ""}>Load more ${icon("plus")}</button></section>
    <details class="capitol-coverage"><summary data-tooltip="House Clerk, Senate eFD and Office of Government Ethics filings. Reported USD ranges and filing dates; archive coverage may be partial. Filing date can differ from first publication.">Sources & coverage ${icon("chevron")}</summary><div><p><a href="https://huggingface.co/datasets/austin-starks/congressional-stock-trades" target="_blank" rel="noopener noreferrer">NexusTrade · historical archive ${icon("arrow")}</a></p><p><a href="https://github.com/kadoa-org/congress-trading-monitor" target="_blank" rel="noopener noreferrer">Kadoa · Congress Trading Monitor ${icon("arrow")}</a></p>${data.coverage ? `<dl><div><dt>Available filing history</dt><dd>${filingDate(data.coverage.from)} – ${filingDate(data.coverage.through)}</dd></div><div><dt>Disclosed transactions</dt><dd>${count(data.coverage.rows)}</dd></div><div><dt>Last checked</dt><dd data-last-checked>${data.checkedAt ? new Date(data.checkedAt).toLocaleString() : "Not verified yet"}</dd></div><div><dt>Source published</dt><dd>${data.publishedAt ? new Date(data.publishedAt).toLocaleString() : "—"}</dd></div><div><dt>Automatic checks</dt><dd>Every 12 hours</dd></div></dl>` : ""}${(data.sources || []).map((source) => `<dl><div><dt>${esc(source.name)} · ${esc(source.status)}</dt><dd>Published ${source.publishedAt ? new Date(source.publishedAt).toLocaleString() : "—"}</dd></div><div><dt>Checked</dt><dd>${source.checkedAt ? new Date(source.checkedAt).toLocaleString() : "—"}</dd></div></dl>`).join("")}<p>Portraits: <a href="/people/credits.html" target="_blank" rel="noopener noreferrer">Sources & credits</a></p></div></details>`;
    if (retainedFocus)
      result.querySelector(".politician-focus").replaceWith(retainedFocus);
    if (retainedViews) {
      result.querySelector(".filer-views").replaceWith(retainedViews);
      retainedViews.querySelectorAll("[data-filer-view]").forEach((button) => {
        const selected =
          button.dataset.filerView ===
          (memory.view === "returns" ? "returns" : "records");
        button.setAttribute("aria-current", selected ? "page" : "false");
      });
    }
    renderedMember = data.member?.id || null;
    const ledger = result.querySelector(".disclosure-ledger");
    const views = result.querySelector(".filer-views");
    if (views) {
      if (memory.view !== "returns") {
        const focus = result.querySelector(".capitol-asset-focus");
        views.after(focus || ledger);
        if (focus) focus.after(ledger);
      }
    } else if (asset) {
      const focus = result.querySelector(".capitol-asset-focus");
      if (back) result.querySelector(".return-to-filing").after(focus);
      else result.prepend(focus);
    }
    const overviewSections = result.querySelectorAll(
      ":scope > .disclosure-assets, :scope > .politician-finances, :scope > .disclosure-flow, :scope > .power-struggle, :scope > .capitol-globe-crossref",
    );
    if (overviewSections.length) {
      result.insertAdjacentHTML(
        "beforeend",
        `<details class="capitol-overview" ${sameQuery ? (overviewOpen ? "open" : "") : investigating ? "" : "open"}><summary>Disclosure overview <span>Reported activity and source context</span>${icon("chevron")}</summary><div></div></details>`,
      );
      const overview = result.querySelector(".capitol-overview > div");
      overviewSections.forEach((section) => overview.append(section));
    }
    const host = result.querySelector(".political-returns");
    if (host && data.member) {
      returnMember = data.member.id;
      if (retainedReturns) host.replaceWith(retainedReturns);
      else
        returnEstimate = mountReturnEstimate(host, data.member, {
          ownerId,
          initialVariant: memory.band,
          onVariant: (band) => {
            memory.band = band;
            writeContext("politics", routeValues(), { replace: true });
          },
        });
    }
    if (asset) {
      chartTicker = asset.symbol;
      if (retainedContext)
        root
          .querySelector("[data-capitol-context]")
          .replaceWith(retainedContext);
      else
        context = mountAssetContextDock(
          root.querySelector("[data-capitol-context]"),
          asset,
        );
      if (retainedChart)
        root.querySelector("[data-capitol-chart]").replaceWith(retainedChart);
      else
        chart = mountPriceChart(
          root.querySelector("[data-capitol-chart]"),
          asset,
          {},
          { ownerId },
        );
    }
    photos();
    result.setAttribute("aria-busy", "false");
    result.inert = false;
    if (restoreRow && memory.filing) {
      const row = result.querySelector(
        `[data-disclosure="${CSS.escape(memory.filing)}"]`,
      );
      if (row) {
        const focus = history.state?.filingFocus;
        const selector = [
          "person",
          "ticker",
          "research",
          "estimate-person",
        ].includes(focus?.kind)
          ? `[data-${focus.kind}="${CSS.escape(focus.value)}"]`
          : "[data-details]";
        (
          row.querySelector(selector) || row.querySelector("[data-details]")
        ).focus({ preventScroll: true });
        const offset =
          history.state?.rowTop ??
          (document.querySelector(".app-header")?.offsetHeight || 0) +
            root.querySelector(".capitol-controls").offsetHeight +
            16;
        window.scrollBy({
          top: row.getBoundingClientRect().top - offset,
          behavior: "instant",
        });
      }
    } else ready();
    restoreRow = false;
  }
  async function load(append = false, { quiet = false, initial } = {}) {
    if (!live()) return;
    const operation = ++epoch;
    controller?.abort();
    controller = new AbortController();
    const result = root.querySelector("[data-capitol-results]");
    result.setAttribute("aria-busy", "true");
    const status = root.querySelector("[data-query-status]");
    status.textContent = data ? "Updating disclosures…" : "";
    const requestedFilters = capitolFilters(memory);
    const sameQuery = sameCapitolFilters(appliedFilters, requestedFilters);
    const previousFiling = result
      .querySelector(".disclosure-detail:not([hidden])")
      ?.closest("[data-disclosure]")?.dataset.disclosure;
    result.inert = !sameQuery;
    peopleSection.inert = !sameQuery;
    if (!data && !result.querySelector(".capitol-loading-layout")) {
      peopleSection.hidden = !!memory.member;
      if (!memory.member) peopleSection.innerHTML = peopleLoading();
      result.innerHTML = resultsLoading(memory);
    }
    root.querySelector(".capitol-controls").classList.add("is-loading");
    const page = append && {
      offset:
        append === "earlier" ? Math.max(0, firstOffset - 50) : data.nextOffset,
      version: data.version,
    };
    try {
      const next = await (initial ||
        request(disclosureQuery(memory, page), "GET", undefined, {
          signal: controller.signal,
          timeout: 30000,
        }));
      if (!live() || operation !== epoch) return;
      status.textContent = "";
      appliedFilters = requestedFilters;
      feedMetadata = next;
      if (append) {
        const earlier = append === "earlier";
        rows = earlier ? [...next.rows, ...rows] : [...rows, ...next.rows];
        if (earlier) firstOffset = next.offset;
        else data.nextOffset = next.nextOffset;
        const list = root.querySelector("[data-trade-rows]");
        list.insertAdjacentHTML(
          earlier ? "afterbegin" : "beforeend",
          next.rows.map(tradeRow).join(""),
        );
        root.querySelector("[data-more]").hidden = data.nextOffset === null;
        root.querySelector("[data-earlier]").hidden = firstOffset === 0;
        photos();
      } else {
        data = next;
        firstOffset = next.offset || 0;
        rows = next.rows;
        render({ sameQuery });
      }
    } catch (e) {
      if (!live() || operation !== epoch || e.name === "AbortError") return;
      status.textContent = "";
      if (append && e.status === 409) {
        await load();
        return;
      }
      if (!quiet && data)
        status.innerHTML = `<span>Previous disclosures retained. ${esc(e.message)}</span><button class="link" data-retry>Retry</button>`;
      if (!data) {
        peopleSection.hidden = true;
        root.querySelector("[data-feed-status]").textContent =
          "Disclosures unavailable";
        result.innerHTML =
          '<div class="capitol-empty capitol-load-error" role="alert"><h3>Disclosures unavailable</h3><button class="link" data-retry>Retry</button></div>';
      } else if (!sameQuery && appliedFilters) {
        Object.assign(memory, appliedFilters);
        memory.filing = previousFiling || "";
        syncControls();
        writeContext("politics", routeValues(), { replace: true });
      }
    } finally {
      if (live() && operation === epoch) {
        more = false;
        result.inert = false;
        peopleSection.inert = false;
        result.setAttribute("aria-busy", "false");
        root.querySelector(".capitol-controls").classList.remove("is-loading");
        const b = root.querySelector("[data-more]");
        if (b) b.disabled = false;
      }
    }
  }
  root.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    const filing = b.closest("[data-disclosure]")?.dataset.disclosure;
    if (
      filing &&
      (b.dataset.person ||
        b.dataset.ticker ||
        b.dataset.estimatePerson ||
        b.dataset.research)
    ) {
      memory.filing = filing;
      writeContext("politics", routeValues(), { replace: true });
      const kind = ["person", "ticker", "estimate-person", "research"].find(
        (key) => b.hasAttribute("data-" + key),
      );
      history.replaceState(
        {
          ...history.state,
          filingFocus: { kind, value: b.getAttribute("data-" + kind) },
        },
        "",
      );
    }
    if (b.hasAttribute("data-people")) {
      if (b.hasAttribute("aria-busy")) return;
      b.setAttribute("aria-busy", "true");
      choosePolitician({
        isAlive: live,
        onSelect: selectPerson,
      })
        .catch((e) => {
          if (live()) toast(e.message);
        })
        .finally(() => b.removeAttribute("aria-busy"));
    } else if (b.hasAttribute("data-refresh")) checkUpdates(true);
    else if (b.hasAttribute("data-apply-update")) {
      if (chart?.canLeave?.() === false)
        toast("Your chart is saving. Try again in a moment.");
      else load();
    } else if (b.dataset.days !== undefined) {
      memory.days = Number(b.dataset.days);
      root
        .querySelectorAll(".capitol-period [data-days]")
        .forEach((n) =>
          n.setAttribute(
            "aria-pressed",
            String(n.dataset.days === b.dataset.days),
          ),
        );
      changeFilter();
    } else if (b.dataset.person) {
      selectPerson(b.dataset.person);
    } else if (
      b.hasAttribute("data-back-record") &&
      history.state?.fromRecord
    ) {
      const from = history.state.fromRecord;
      go(from.hash);
      history.replaceState(
        {
          ...history.state,
          rowTop: from.rowTop,
          reentryY: from.y,
          filingFocus: from.filingFocus,
        },
        "",
      );
    } else if (b.dataset.estimatePerson) {
      subject({
        member: b.dataset.estimatePerson,
        ticker: "",
        view: "returns",
      });
    } else if (b.dataset.filerView) {
      const view = b.dataset.filerView === "returns" ? "returns" : null;
      if ((memory.view || null) === view) {
        b.focus({ preventScroll: true });
        return;
      }
      if (chart?.canLeave?.() === false) return;
      memory.view = view;
      writeContext("politics", routeValues());
      render({ sameQuery: true });
      b.focus({ preventScroll: true });
    } else if (b.hasAttribute("data-clear-person")) {
      subject({ member: "", view: null, band: null });
    } else if (b.dataset.ticker) {
      subject({ ticker: b.dataset.ticker });
    } else if (b.hasAttribute("data-clear-ticker")) {
      subject({ ticker: "" });
    } else if (b.dataset.details) {
      const row = b.closest(".disclosure-row"),
        detail = row.querySelector(".disclosure-detail");
      const open = detail.hidden;
      for (const previous of root.querySelectorAll(
        ".disclosure-detail:not([hidden])",
      )) {
        previous.hidden = true;
        const toggle = previous
          .closest(".disclosure-row")
          .querySelector("[data-details]");
        toggle.setAttribute("aria-expanded", "false");
        toggle.innerHTML = icon("plus");
      }
      detail.hidden = !open;
      memory.filing = open ? b.dataset.details : "";
      writeContext("politics", routeValues(), { replace: true });
      b.setAttribute("aria-expanded", String(!detail.hidden));
      b.innerHTML = icon(detail.hidden ? "plus" : "minus");
      investigation();
    } else if (b.dataset.research) {
      go(assetRoute("explore", b.dataset.research, { view: "chart" }));
    } else if (b.hasAttribute("data-earlier") && !more && firstOffset) {
      more = true;
      b.disabled = true;
      load("earlier").finally(() => {
        b.disabled = false;
      });
    } else if (b.hasAttribute("data-more")) {
      if (!more && data?.nextOffset !== null) {
        more = true;
        b.disabled = true;
        load(true);
      }
    } else if (b.hasAttribute("data-retry")) load();
    else if (b.hasAttribute("data-coverage")) {
      const detail = root.querySelector(".capitol-coverage");
      if (detail) {
        detail.open = true;
        detail.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
      }
    } else if (b.dataset.clearFilter) {
      const key = b.dataset.clearFilter;
      memory[key] = ["chamber", "scope", "side"].includes(key)
        ? "all"
        : key === "days"
          ? 90
          : "";
      syncControls();
      changeFilter();
    } else if (b.hasAttribute("data-reset")) {
      resetFilters();
      changeFilter();
    }
  };
  function filterSummary() {
    const labels = {
      q: memory.q ? `Search “${memory.q}”` : "",
      chamber: memory.chamber !== "all" ? chamber(memory.chamber) : "",
      side:
        memory.side !== "all"
          ? { buy: "Purchases", sell: "Sales", exchange: "Exchanges" }[
              memory.side
            ]
          : "",
      scope:
        memory.scope !== "all"
          ? memory.scope === "portfolio"
            ? "My holdings"
            : lists.find((list) => "list:" + list.id === memory.scope)?.name ||
              "Watchlist"
          : "",
      days:
        Number(memory.days) !== 90
          ? Number(memory.days)
            ? `${memory.days}-day filing window`
            : "All filing dates"
          : "",
    };
    root.querySelector("[data-filter-summary]").innerHTML = Object.entries(
      labels,
    )
      .filter(([, label]) => label)
      .map(
        ([key, label]) =>
          `<button class="link" data-clear-filter="${key}" aria-label="Remove filter ${esc(label)}"><span>${esc(label)}</span> ${icon("close")}</button>`,
      )
      .join("");
  }
  function syncControls() {
    root.querySelector("input").value = memory.q;
    resetting = true;
    root
      .querySelectorAll(".capitol-controls select[data-filter]")
      .forEach((n) => {
        n.value = memory[n.dataset.filter];
        n.dispatchEvent(new Event("change", { bubbles: false }));
      });
    resetting = false;
    root
      .querySelectorAll(".capitol-period [data-days]")
      .forEach((n) =>
        n.setAttribute(
          "aria-pressed",
          String(Number(n.dataset.days) === Number(memory.days)),
        ),
      );
  }
  function selectPerson(id) {
    if (chart?.canLeave?.() === false) {
      toast("Your chart is saving. Try again in a moment.");
      return;
    }
    subject({ member: id, view: null, band: null });
  }
  function resetFilters() {
    Object.assign(memory, {
      days: 0,
      scope: "all",
      chamber: "all",
      side: "all",
      q: "",
      member: "",
      ticker: "",
      view: null,
      band: null,
    });
    syncControls();
  }
  const onResume = () => {
    if (!document.hidden) checkUpdates();
  };
  const refreshTimer = setInterval(() => checkUpdates(), 15 * 60000);
  document.addEventListener("visibilitychange", onResume);
  window.addEventListener("focus", onResume);

  // The disclosure feed does not depend on watchlist metadata.
  void load(false, { initial: initialPage });
  (async () => {
    try {
      lists = (
        await request("/api/watchlists", "GET", undefined, {
          signal: setupController.signal,
        })
      ).lists;
      if (!live()) return;
      const select = root.querySelector("[data-filter=scope]");
      select.querySelector("[data-pending-list]")?.remove();
      select.insertAdjacentHTML(
        "beforeend",
        lists
          .map(
            (l) => `<option value="list:${esc(l.id)}">${esc(l.name)}</option>`,
          )
          .join(""),
      );
      if (![...select.options].some((o) => o.value === memory.scope)) {
        memory.scope = "all";
        void load();
      }
      syncControls();
    } catch {
      // Existing holdings/all scopes and the active feed remain usable offline.
    }
  })();
  return {
    canLeave: () => chart?.canLeave?.() !== false,
    destroy() {
      if (peopleRail) {
        model.capitolPeoplePosition = {
          filters: appliedFilters,
          ...peopleRail.position(),
        };
        peopleRail.destroy();
      }
      context?.destroy();
      alive = false;
      epoch++;
      controller?.abort();
      statusController?.abort();
      setupController.abort();
      clearInterval(refreshTimer);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
      clearTimeout(searchTimer);
      chart?.destroy();
      returnEstimate?.destroy();
      chart = null;
      chartTicker = null;
      root.onclick = null;
    },
    get chartSymbol() {
      return chartTicker;
    },
  };
}
