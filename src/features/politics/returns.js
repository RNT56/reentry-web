import { mountPoliticalPerformance } from "./performance-chart.js";
import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { icon } from "../../shared/ui.js";
const money = (n, signed = false) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2,
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(n);
const exact = (n) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n);
const day = (v) =>
  new Date(v + "T12:00:00Z").toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const count = (n) => Number(n).toLocaleString();
const percent = (n) =>
  new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  }).format(n) + "%";
export function returnView(r, variant = "mid", { detailsOnly = false } = {}) {
  if (!r) return "";
  const v = r.variants[variant],
    c = r.coverage,
    salary = r.salary?.total,
    max = Math.max(Math.abs(v.gain), salary || 0, 1),
    negative = v.gain < 0,
    descriptions = {
      low: "Lower amount bands",
      mid: "Amount-band midpoints",
      high: "Upper amount bands",
    };
  const assumptions = `<details class="return-method" data-estimate-detail="method"><summary><span>Method, benchmarks & gaps <b>${count(c.purchases)} purchases · ${count(c.assets)} assets</b></span>${icon("chevron")}</summary><div class="return-method-body"><dl><div><dt>Record</dt><dd>${count(c.total)} disclosures</dd></div><div><dt>Priced trades</dt><dd>${count(c.modeled)}</dd></div><div><dt>Matched sales</dt><dd>${count(v.matchedSales)}</dd></div><div><dt>Unmatched sale value · estimate</dt><dd>${money(v.unmatchedSales)}</dd></div><div><dt>Owners</dt><dd>${esc(c.owners.join(" · ") || "—")}</dd></div><div><dt>Price dates</dt><dd>${c.priceFrom ? day(c.priceFrom) + (c.priceThrough !== c.priceFrom ? " – " + day(c.priceThrough) : "") : "Unavailable"}</dd></div></dl>${c.reasons.length ? `<div class="return-exclusions">${c.reasons.map((x) => `<span>${esc(x.label)}<b>${count(x.count)}</b></span>`).join("")}</div>` : ""}<div class="return-method-explanations"><section><h3>Estimate</h3><p>FIFO model using ${esc(descriptions[variant])}. Lower and upper amounts are sensitivity assumptions, not confidence bounds. Owners are modeled separately; accounts within each owner are pooled. Same-day sales run first. Unmatched sale proceeds carry no assumed gain.</p><p>Split-adjusted closes before dividends, taxes and fees. Non-trading dates shift to the next close within four days (${count(c.shiftedDates)} trades). Cutoff values use a close within seven days.</p></section><section><h3>Benchmark</h3><p>${r.performance ? "Cumulative dollar gains are rebased at the selected start date. USD price-index benchmarks use the same purchase dates and matched sale fractions. Sale proceeds remain uninvested. Existing holdings carry into shorter periods." : "Investment gains and salary are compared over the same modeled period."}</p>${r.salary ? `<p>Salary uses ${esc(exact(r.salary.annual))} annual ${r.salary.year} ${esc(r.salary.role)} pay × ${count(r.salary.days)} days ÷ 365.2425. This constant-rate benchmark covers the officeholder; investment estimates may include household trades.</p><a href="${esc(r.salary.source)}" target="_blank" rel="noopener noreferrer">Salary source ${icon("arrow")}</a>` : "<p>Salary benchmark unavailable for this record.</p>"}${r.performance ? r.performance.benchmarks.map((b) => `<a href="${esc(b.source)}" target="_blank" rel="noopener noreferrer">${esc(b.label)} source ${icon("arrow")}</a>`).join("") : ""}</section><section><h3>Gaps</h3><p>${count(c.modeled)} of ${count(c.total)} disclosures are priced; ${count(c.excluded)} are excluded. Missing prices, options and incomplete amounts are excluded from the estimate. Missing daily valuations remain gaps in the chart. Each series identifies unavailable history beside its value.</p><p>Modeled gains use transaction dates and historical prices. Disclosures were filed later, so the path describes the reported activity retrospectively.</p></section></div>${r.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label)} ${icon("arrow")}</a>`).join("")}</div></details>`;
  if (!r.available)
    return `<div class="return-empty"><span>${icon("layers")}</span><h3>Not enough priced purchases</h3><p>${count(c.excluded)} disclosures excluded</p></div>${assumptions}`;
  const contributions = `    <details class="return-assets" data-estimate-detail="assets"><summary><span>Record contributions <b>${count(v.assets.length)}</b></span>${icon("chevron")}</summary><div class="return-asset-scroll"><div class="return-asset-head"><span>Asset</span><span>Modeled buys</span><span>Gain · estimate</span></div>${v.assets.map((a) => `<button data-ticker="${esc(a.symbol)}"><span>${esc(a.symbol)} ${icon("arrow")}</span><span title="${esc(exact(a.purchases))}">${money(a.purchases)}</span><b class="${a.gain < 0 ? "is-loss" : ""}" title="${esc(exact(a.gain))}">${money(a.gain, true)}</b></button>`).join("")}</div></details>`;
  if (detailsOnly) return contributions + assumptions;
  // Both bars use one linear dollar scale. A real zero origin makes a loss
  // visually different from a smaller positive return, including on mobile.
  const zero = negative ? 50 : 0,
    span = negative ? 50 : 100,
    gainWidth = (Math.abs(v.gain) / max) * span,
    salaryWidth = ((salary || 0) / max) * span;
  return `<div class="return-readout"><div><span>Investment gain · estimate</span><strong data-number class="${negative ? "is-loss" : ""}" title="${esc(exact(v.gain))}">${money(v.gain, true)}</strong><small>${percent(v.gainOnBuys)} <span>gain / modeled purchases</span></small></div><div class="return-period"><span>${day(r.from)}</span><i></i><span>${day(r.through)}</span><small>USD · ${esc(descriptions[variant])}</small></div></div>
    <div class="return-comparison" role="img" aria-label="Estimated investment gain ${esc(exact(v.gain))}; salary benchmark over the same period ${salary === undefined ? "unavailable" : esc(exact(salary))}">
      <div class="return-bar-label"><span>Investment <em>estimate</em></span><b data-number>${money(v.gain, true)}</b></div><div class="return-track" style="--zero:${zero}%"><i class="return-gain ${negative ? "is-loss" : ""}" style="left:${negative ? zero - gainWidth : zero}%;width:${gainWidth}%"></i></div>
      <div class="return-bar-label"><span>Salary benchmark <em>same period</em></span><b>${salary === undefined ? "Unavailable" : money(salary)}</b></div><div class="return-track" style="--zero:${zero}%"><i class="return-salary" style="left:${zero}%;width:${salaryWidth}%"></i></div>
    </div><div class="return-breakdown"><div><span>Realized gain · estimate</span><b data-number>${money(v.realized, true)}</b></div><div><span>Unrealized gain · estimate</span><b data-number>${money(v.open, true)}</b></div><div><span>${negative ? "Loss" : "Gain"} / salary benchmark</span><b data-number>${salary > 0 ? (Math.abs(v.gain) / salary).toLocaleString(undefined, { maximumFractionDigits: 2 }) + "×" : "—"}</b></div></div>
    ${contributions}${assumptions}`;
}
export function mountReturnEstimate(
  root,
  member,
  { ownerId, initialVariant, onVariant = () => {} },
) {
  let performanceChart = null;
  let alive = true,
    timer,
    controller,
    result = null,
    variant = ["low", "high"].includes(initialVariant) ? initialVariant : "mid",
    lastStamp,
    revision = "",
    loading = false;
  root.innerHTML = `<header class="return-heading"><div><span class="eyebrow">DISCLOSED TRADES → HISTORICAL PRICES</span><h2 data-tooltip="Modeled gains from available disclosures since 2012, using your selected transaction-amount assumption and historical prices. Coverage and calculation methods are available below.">Investment return <span>Estimate</span></h2></div><div class="return-heading-tools"><button class="secondary small-button" data-return-method disabled>Method ${icon("layers")}</button><div class="return-assumptions" role="group" aria-label="Disclosed transaction amount assumption">${[
    ["low", "Lower"],
    ["mid", "Midpoint"],
    ["high", "Upper"],
  ]
    .map(
      ([id, label]) =>
        `<button data-return-variant="${id}" aria-pressed="${id === variant}" disabled>${label}</button>`,
    )
    .join(
      "",
    )}</div></div></header><p class="return-scope">Models this filer’s available record from 2012 onward. The disclosure filters apply to the ledger below.</p><dl class="return-context" data-return-context></dl><div class="return-performance-host" hidden></div><div class="return-body"><div class="return-placeholder" aria-hidden="true"><i></i><i></i><i></i></div></div><footer class="return-footer"><span data-return-status role="status">Preparing estimate</span><span>Daily closes · USD</span></footer>`;
  function render() {
    root.querySelector(".return-heading .eyebrow").textContent =
      `${count(result.coverage.purchases)} PRICED PURCHASES · ${count(result.coverage.assets)} ASSETS`;
    root.querySelector("[data-return-context]").innerHTML =
      `<div><dt>Amount assumption</dt><dd>${{ low: "Lower reported bands", mid: "Reported band midpoints", high: "Upper reported bands" }[variant]}</dd></div><div><dt>Priced coverage</dt><dd>${count(result.coverage.modeled)} / ${count(result.coverage.total)} disclosures · ${count(result.coverage.excluded)} excluded</dd></div>`;
    const body = root.querySelector(".return-body"),
      open = [...body.querySelectorAll("details[open]")].map(
        (d) => d.dataset.estimateDetail,
      );
    const hasPerformance = Boolean(result.performance?.dates?.length);
    root.classList.toggle("has-performance", hasPerformance);
    const host = root.querySelector(".return-performance-host");
    host.hidden = !hasPerformance;
    if (hasPerformance) {
      if (performanceChart)
        performanceChart.update(result.performance, variant, result.coverage);
      else
        performanceChart = mountPoliticalPerformance(host, member, {
          ownerId,
          performance: result.performance,
          variant,
          coverage: result.coverage,
        });
    } else {
      performanceChart?.destroy();
      performanceChart = null;
    }
    body.innerHTML = returnView(result, variant, {
      detailsOnly: hasPerformance,
    });
    open.forEach((id) =>
      body
        .querySelector(`[data-estimate-detail="${id}"]`)
        ?.setAttribute("open", ""),
    );
    root.querySelector("[data-return-method]").disabled = false;
    root.querySelectorAll("[data-return-variant]").forEach((b) => {
      b.disabled = !result?.available;
      b.setAttribute(
        "aria-pressed",
        String(b.dataset.returnVariant === variant),
      );
    });
  }
  root.onclick = (e) => {
    if (e.target.closest("[data-return-method]")) {
      e.stopPropagation();
      const detail = root.querySelector('[data-estimate-detail="method"]');
      if (detail) {
        detail.open = true;
        detail.querySelector("summary").focus({ preventScroll: true });
        detail.scrollIntoView({ block: "start", behavior: "instant" });
        const controls = root
          .closest(".capitol-workspace")
          ?.querySelector(".capitol-controls");
        window.scrollBy({
          top:
            -12 -
            (document.querySelector(".app-header")?.offsetHeight || 0) -
            (controls?.offsetHeight || 0),
          behavior: "instant",
        });
      }
      return;
    }
    const button = e.target.closest("[data-return-variant]");
    if (!button || button.disabled || button.dataset.returnVariant === variant)
      return;
    e.stopPropagation();
    variant = button.dataset.returnVariant;
    onVariant(variant);
    render();
  };
  async function load() {
    if (!alive || loading || document.hidden) return;
    clearTimeout(timer);
    loading = true;
    controller = new AbortController();
    let wait = 60000;
    try {
      const data = await request(
        "/api/politics/returns?member=" +
          encodeURIComponent(member.id) +
          (revision ? "&revision=" + encodeURIComponent(revision) : ""),
        "GET",
        undefined,
        { signal: controller.signal, ownerId },
      );
      if (!alive) return;
      if (
        data.result &&
        (data.revision
          ? data.revision !== revision
          : data.result.computedAt !== lastStamp)
      ) {
        result = data.result;
        lastStamp = result.computedAt;
        revision = data.revision || "";
        render();
      }
      const busy = ["queued", "calculating", "busy"].includes(data.status);
      root.querySelector("[data-return-status]").textContent = busy
        ? data.status === "busy"
          ? "Waiting for estimate slot"
          : data.status === "queued"
            ? "Estimate queued"
            : `Pricing assets${data.progress?.total ? ` · ${data.progress.done} / ${data.progress.total}` : ""}`
        : result
          ? `${data.status === "stale" ? "Cached estimate" : data.status === "partial" ? "Partial estimate" : "Updated"} · ${new Date(result.computedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
          : "Prices temporarily unavailable";
      if (!result && !busy)
        root.querySelector(".return-body").innerHTML =
          '<div class="return-empty"><h3>Prices temporarily unavailable</h3><p>The estimate will retry automatically.</p></div>';
      wait = busy
        ? data.status === "busy"
          ? 15000
          : 2500
        : Math.max(
            60000,
            (data.nextCheckAt || Date.now() + 3600000) - Date.now(),
          );
    } catch (e) {
      if (alive && e.name !== "AbortError") {
        root.querySelector("[data-return-status]").textContent =
          "Estimate temporarily offline";
        if (!result)
          root.querySelector(".return-body").innerHTML =
            '<div class="return-empty"><h3>Estimate unavailable</h3><button class="link" data-return-retry>Retry</button></div>';
        const retry = root.querySelector("[data-return-retry]");
        if (retry) retry.onclick = () => load();
      }
    } finally {
      loading = false;
      if (alive) timer = setTimeout(load, Math.min(wait, 2147483647));
    }
  }
  const resume = () => {
    if (!document.hidden) load();
  };
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("focus", resume);
  load();
  return {
    destroy() {
      performanceChart?.destroy();
      alive = false;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
      root.onclick = null;
    },
  };
}
