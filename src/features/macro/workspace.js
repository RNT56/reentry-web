import { observationDate, observationLabel } from "../../domain/macro-period.js";
import { heatLink } from "../../shared/heat.js";
import { rangePosition } from "../../domain/heatmaps.js";
import { icon } from "../../shared/ui.js";
import { loadingSurface, revealChart } from "../../shared/motion.js";
import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { mountChartFullscreen } from "../../shared/chart-fullscreen.js";
import {
  chartInkPaths,
  renderChartInk,
  newChartInkId,
} from "../../shared/chart-ink.js";
const units = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});
const number = (n) => units.format(Number(n));
export function macroChartInk(
  points,
  {
    spark = false,
    id = newChartInkId("macro"),
    width = 800,
    height = 250,
  } = {},
) {
  const values = points.map((p) => p.value).filter(Number.isFinite);
  const low = values.length ? Math.min(...values) : 0,
    high = values.length ? Math.max(...values) : 0,
    range = high - low || 1;
  const options = {
    id,
    x: (i) => (i / (points.length - 1 || 1)) * width,
    y: (value) => height - 16 - ((value - low) / range) * (height - 32),
    value: (point) => point.value,
    className: "macro-path",
    baseline: height - 16,
    endpoint: true,
  };
  if (spark) {
    // Decimate long daily histories (up to ~1,500 pts) to <= 96 evenly-sampled
    // sparkline vertices, preserving first/last and local extrema per bucket.
    let sparkPoints = points;
    if (points.length > 96) {
      const bucketCount = 46;
      const stride = (points.length - 2) / bucketCount;
      const sampled = [points[0]];
      for (let b = 0; b < bucketCount; b++) {
        const start = 1 + Math.floor(b * stride);
        const end = Math.min(points.length - 1, 1 + Math.floor((b + 1) * stride));
        let lo = points[start];
        let hi = points[start];
        for (let j = start + 1; j < end; j++) {
          if (points[j].value < lo.value) lo = points[j];
          if (points[j].value > hi.value) hi = points[j];
        }
        if (lo === hi) sampled.push(lo);
        else if (lo.date <= hi.date) sampled.push(lo, hi);
        else sampled.push(hi, lo);
      }
      sampled.push(points.at(-1));
      sparkPoints = sampled;
    }
    const sparkOptions = {
      ...options,
      x: (i) => (i / (sparkPoints.length - 1 || 1)) * width,
    };
    const { linePath } = chartInkPaths(sparkPoints, sparkOptions);
    return {
      low,
      high,
      defs: "",
      markup: `<path d="${linePath}" class="macro-spark"/>`,
    };
  }
  return { low, high, ...renderChartInk(points, options) };
}
export function macroView() {
  return '<section id="macro-workspace" class="macro-workspace"></section>';
}
export function mountMacro(
  root,
  {
    model,
    initialPage,
    params = new URLSearchParams(),
    writeContext = () => {},
    ready = () => {},
  } = {},
) {
  let alive = true,
    data,
    selected = params.get("series") || "CPIAUCSL",
    filter = params.get("group") || "All",
    observed = params.get("date"),
    shownSeries = null,
    shownData = null,
    shownFilter,
    plot = null,
    fullscreen = null,
    loading = false,
    requestController = null;
  const categorySelections = new Map();
  const inkId = newChartInkId("macro-focus");
  const activeSeries = () =>
    data.indicators.find((item) => item.id === selected);
  const filteredSeries = () =>
    data.indicators.filter((item) => filter === "All" || item.group === filter);
  function remember(replace = false) {
    writeContext(
      "markets",
      {
        group: filter === "All" ? null : filter,
        series: selected,
        date: observed,
      },
      { replace },
    );
  }
  function reading() {
    const active = activeSeries(),
      points = active.points;
    const at = points.findIndex((point) => point.date === observed);
    const index = at < 0 ? points.length - 1 : at;
    return {
      active,
      points,
      index,
      point: points[index],
      previous: points[index - 1],
    };
  }
  function updateReading() {
    const { active, points, index, point, previous } = reading();
    root.querySelector(".macro-large [data-number]").textContent = point
      ? number(point.value)
      : "—";
    root.querySelector("[data-observation-date]").textContent = point
      ? observationLabel(active.id, point.date)
      : "No observation available";
    root.querySelector("[data-observation-mode]").textContent = observed
      ? "Historical observation"
      : "Latest observation";
    const compare = root.querySelector("[data-prior]");
    if (previous) {
      const difference = point.value - previous.value;
      const unit =
        active.unit.includes("%") || active.unit === "pp"
          ? "percentage points"
          : active.unit;
      compare.innerHTML = `<div><dt>Previous · <time>${esc(observationLabel(active.id, previous.date))}</time></dt><dd>${number(previous.value)} <small>${esc(active.unit)}</small></dd></div><div><dt>Change from previous</dt><dd>${difference > 0 ? "+" : ""}${number(difference)} <small>${esc(unit)}</small></dd></div>`;
    } else
      compare.innerHTML =
        "<div><dt>Previous observation</dt><dd>Unavailable</dd></div>";
    const latest = root.querySelector("[data-latest-observation]");
    if (!latest) return;
    latest.hidden = !observed;
    latest.onclick = () => {
      observed = null;
      updateReading();
      remember();
      slider.focus({ preventScroll: true });
    };
    const slider = root.querySelector("[data-observation]");
    if (slider) {
      slider.value = index;
      slider.setAttribute(
        "aria-valuetext",
        `${observationLabel(active.id, point.date)}, ${number(point.value)} ${active.unit}`,
      );
      slider.oninput = () => {
        observed = points[Number(slider.value)].date;
        updateReading();
      };
      slider.onchange = () => remember();
    }
    positionGuide(point, index);
  }
  function positionGuide(point, index) {
    if (!plot) return;
    const { guide, width, height, low, high, points } = plot;
    const show = observed && Number.isFinite(point?.value);
    guide.setAttribute("visibility", show ? "visible" : "hidden");
    if (!show) return;
    const x = (index / (points.length - 1 || 1)) * width;
    const y =
      height - 16 - ((point.value - low) / (high - low || 1)) * (height - 32);
    guide.setAttribute("transform", `translate(${x} 0)`);
    guide
      .querySelectorAll("circle")
      .forEach((dot) => dot.setAttribute("cy", y));
  }
  const resize = new ResizeObserver(() => resizePlot());
  function resizePlot() {
    if (!alive || !root.isConnected) return;
    const svg = root.querySelector(".macro-chart > svg"),
      active = data && activeSeries();
    if (!svg || !active) {
      plot = null;
      return;
    }
    const width = Math.max(1, svg.clientWidth),
      height = Math.max(33, svg.clientHeight);
    if (plot?.svg === svg && plot.width === width && plot.height === height)
      return;
    const ink = macroChartInk(active.points, { id: inkId, width, height });
    svg.parentElement.style.setProperty("--macro-plot-height", `${height}px`);
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.innerHTML = `<defs>${ink.defs}</defs><path d="M0 ${height - 16}H${width} M0 ${height / 2}H${width} M0 16H${width}" class="macro-grid"/>${ink.markup}<g class="macro-observation-guide" aria-hidden="true" visibility="hidden"><line y1="16" y2="${height - 16}"/><circle class="macro-observation-halo" r="7"/><circle class="macro-observation-dot" r="3.5"/></g>`;
    plot = {
      svg,
      guide: svg.querySelector(".macro-observation-guide"),
      points: active.points,
      width,
      height,
      low: ink.low,
      high: ink.high,
    };
    const { point, index } = reading();
    positionGuide(point, index);
  }
  function chooseSeries(id) {
    if (!fullscreen?.isActive()) root.querySelector(".macro-stage").scrollTop = 0;
    selected = id;
    observed = null;
    categorySelections.set(activeSeries().group, id);
    remember();
    render();
  }
  if (!root.firstElementChild?.classList.contains("loading-surface"))
    root.innerHTML = loadingSurface("macro");
  root.setAttribute("aria-busy", "true");
  function render() {
    const active = activeSeries(),
      points = active.points;
    if (!root.querySelector(".macro-stage-content")) {
      root.innerHTML = `<header class="macro-heading"><div data-macro-map></div><button class="secondary" type="button" data-macro-refresh>${icon("refresh")} Refresh<span> indicators</span></button></header><p class="macro-refresh-status" data-macro-status role="status"></p><nav class="macro-filters" aria-label="Market indicator categories">${["All", ...new Set(data.indicators.map((item) => item.group))].map((group) => `<button type="button" data-filter="${esc(group)}" aria-pressed="${filter === group}">${esc(group)}</button>`).join("")}</nav><div class="macro-board"><div class="macro-stage"><div class="macro-stage-tools"><label class="macro-series-picker"><span>Indicator</span><select aria-label="Market indicator"></select></label></div><div class="macro-stage-content"></div><div class="macro-analytics-slot" data-macro-analytics></div></div><section class="macro-indicator-list" aria-label="Indicators in selected category"><h2 data-category-heading></h2><div class="macro-tape"></div></section></div>`;
      const stage = root.querySelector(".macro-stage");
      fullscreen = mountChartFullscreen(stage, {
        native: true,
        label: () => activeSeries()?.label || "Markets",
        buttonHost: stage.querySelector(".macro-stage-tools"),
        onChange: () => requestAnimationFrame(resizePlot),
      });
      stage.querySelector("select").onchange = (event) =>
        chooseSeries(event.target.value);
      root.querySelector("[data-macro-refresh]").onclick = () => load(null, true);
    }
    const analyticsSlot = root.querySelector("[data-macro-analytics]");
    if (analyticsSlot && shownData !== data) {
      root.querySelector("[data-macro-map]").innerHTML = heatLink(
        "macro", "Range heatmap",
        data.indicators.map(i => rangePosition(i.points.slice(-52).map(p => p.value))), 100, true,
      );
      const banks = (data.analytics?.centralBanks || []).filter(
        (b) => Number.isFinite(b.policyRate),
      );
      const ecb = data.analytics?.ecbPulse || null;
      const spreads = data.analytics?.spreads || {};
      const catalysts = Array.isArray(data.catalysts) ? data.catalysts.slice(0, 8) : [];
      const physical = data.physical || null;
      const fmtRate = (v) =>
        Number.isFinite(v) ? `${v.toFixed(2)}%` : "—";
      const fmtReal = (v) =>
        Number.isFinite(v) ? `${v >= 0 ? "+" : ""}${v.toFixed(2)}%` : "—";
      const cbMarkup = banks.length
        ? `<details class="macro-cb-deck"><summary>Global Central Bank Matrix (${banks.length} banks)${ecb && Number.isFinite(ecb.depositRate) ? ` · ECB ${ecb.depositRate.toFixed(2)}%` : ""}${Number.isFinite(spreads.usEu10yBps) ? ` · US–EU 10Y ${spreads.usEu10yBps >= 0 ? "+" : ""}${Math.round(spreads.usEu10yBps)} bps` : ""}</summary><div class="macro-cb-grid">${banks
            .map(
              (b) => `<div class="macro-cb-card">
                <div class="macro-cb-head"><strong>${esc(b.shortName || b.bank)}</strong><span class="macro-cb-stance">${esc(b.stance || b.regime || "Policy")}</span></div>
                <div class="macro-cb-metrics">
                  <span>Policy <b>${fmtRate(b.policyRate)}</b></span>
                  <span>CPI <b>${fmtRate(b.cpi)}</b></span>
                  <span>Real <b>${fmtReal(b.realRate)}</b></span>
                </div>
                ${b.nodeId ? `<a class="link" href="#/globe?node=${encodeURIComponent(b.nodeId)}">Globe ${icon("globe")}</a>` : ""}
              </div>`,
            )
            .join("")}</div></details>`
        : "";
      const catalystMarkup = catalysts.length
        ? `<details class="macro-cb-deck macro-catalyst-deck"><summary>Upcoming Macro Catalysts (${catalysts.length}) · Next: ${esc(catalysts[0].shortName || catalysts[0].title)} in ${catalysts[0].daysAway <= 0 ? "today" : `${catalysts[0].daysAway}d`}</summary><div class="macro-catalyst-rail">${catalysts
            .map(
              (c) => `<a class="macro-catalyst-chip" href="#/globe?node=${encodeURIComponent(c.nodeId || "")}"><strong>${esc(c.shortName || c.title)}</strong><span>${c.daysAway <= 0 ? "Today" : `T-${c.daysAway}d`} · ${esc(c.city || c.category || "")}</span></a>`,
            )
            .join("")}</div></details>`
        : "";
      const physItems = [];
      if (physical?.euGas && Number.isFinite(physical.euGas.fillPct)) {
        physItems.push(
          `<a class="macro-catalyst-chip" href="#/globe?node=rotterdam-gas"><strong>EU Gas Storage</strong><span>${physical.euGas.fillPct.toFixed(1)}% full</span></a>`,
        );
      }
      for (const cp of (physical?.chokepoints || []).slice(0, 4)) {
        const sign = cp.deltaVsBaselinePct >= 0 ? "+" : "";
        physItems.push(
          `<a class="macro-catalyst-chip" href="#/globe?node=${encodeURIComponent(cp.nodeId || cp.id || "")}"><strong>${esc(cp.name)}</strong><span>7d transit ${sign}${cp.deltaVsBaselinePct.toFixed(1)}%</span></a>`,
        );
      }
      for (const wx of (physical?.weatherIndices || []).slice(0, 3)) {
        physItems.push(
          `<a class="macro-catalyst-chip" href="#/globe?mode=weather"><strong>${esc(wx.name)}</strong><span>Risk ${wx.score ?? "—"}/100 · ${esc(wx.level || "low")}</span></a>`,
        );
      }
      const physicalMarkup = physItems.length
        ? `<details class="macro-cb-deck macro-physical-deck"><summary>Physical Economy Telemetry (${physItems.length} live feeds)</summary><div class="macro-catalyst-rail">${physItems.join("")}</div></details>`
        : "";
      analyticsSlot.innerHTML = cbMarkup + catalystMarkup + physicalMarkup;
    }
    const indicators = filteredSeries();
    root.querySelector("[data-category-heading]").textContent =
      `${filter === "All" ? "All indicators" : filter} · ${indicators.length}`;
    const picker = root.querySelector(".macro-series-picker select");
    picker.innerHTML = indicators
      .map(
        (item) =>
          `<option value="${esc(item.id)}">${esc(item.label)} · ${esc(item.region)}</option>`,
      )
      .join("");
    picker.value = selected;
    if (filter !== shownFilter || data !== shownData) {
      root.querySelector(".macro-tape").innerHTML = indicators
        .map(
          (item) =>
            `<button type="button" class="macro-row" data-series="${esc(item.id)}" aria-pressed="${selected === item.id}"><span class="macro-identity"><small>${esc(item.region)}${item.provider ? ` · ${esc(item.provider)}` : ""}</small><b>${esc(item.label)}</b></span><svg viewBox="0 0 800 250" aria-hidden="true">${macroChartInk(item.points, { spark: true }).markup}</svg><span class="macro-reading"><strong>${item.latest ? number(item.latest.value) : "—"}</strong><small>${esc(item.unit)}</small></span><span class="macro-observed">${item.latest ? esc(observationLabel(item.id, item.latest.date, "Observed " + item.latest.date)) : "No observations"}${item.status === "stale" ? " · Stale" : item.status === "unavailable" ? " · Unavailable" : ""}</span></button>`,
        )
        .join("");
      shownFilter = filter;
    } else {
      for (const button of root.querySelectorAll("[data-series]"))
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.series === selected),
        );
    }
    if (selected !== shownSeries || data !== shownData) {
      const values = points.map((point) => point.value).filter(Number.isFinite);
      const low = values.length ? Math.min(...values) : 0,
        high = values.length ? Math.max(...values) : 0;
      root.querySelector(".macro-stage-content").innerHTML =
        `<div class="macro-focus"><span class="eyebrow">${esc(active.region)} / ${esc(active.group)}</span><h2>${esc(active.label)}</h2><span class="macro-observation-mode" data-observation-mode></span><div class="macro-large"><span data-number>—</span><small>${esc(active.unit)}</small></div><p class="macro-observation-date" data-observation-date></p><dl class="macro-comparison" data-prior></dl>${active.status === "stale" || !points.length ? `<div class="macro-series-issue"><p>${points.length ? "Stale series. The last available dated observations are shown." : "This indicator has no available observations."}</p><button class="secondary" type="button" data-series-retry>Retry indicator data ${icon("refresh")}</button></div>` : ""}</div><div class="macro-chart">${points.length ? `<div class="macro-y-axis" aria-hidden="true"><span>${number(high)}</span><span>${number((low + high) / 2)}</span><span>${number(low)}</span></div><svg viewBox="0 0 800 250" role="img" aria-label="${esc(active.label)} historical observations in ${esc(active.unit)}"></svg><div class="macro-axis"><span>${esc(observationDate(active.id, points[0].date))}</span><span>${esc(observationDate(active.id, points.at(-1).date))}</span></div><div class="macro-inspection-label"><label for="macro-history">Inspect history</label><button type="button" class="link" data-latest-observation aria-label="Return to latest observation" hidden>Latest ${icon("arrowRight")}</button></div><input id="macro-history" class="observation-slider" type="range" min="0" max="${points.length - 1}" aria-label="Inspect historical observation" data-observation>` : '<div class="macro-unavailable">History unavailable</div>'}</div><details class="macro-source-details"><summary>Source & retrieval details ${icon("chevron")}</summary><dl><div><dt>Provider</dt><dd>${esc(active.provider || data.provider || "FRED")}</dd></div><div><dt>Series</dt><dd><a href="${esc(active.source)}" target="_blank" rel="noopener noreferrer">${esc(active.id)} · Original source ${icon("arrow")}</a></dd></div><div><dt>Retrieved</dt><dd>${new Date(active.fetchedAt || data.fetchedAt).toLocaleString()}</dd></div>${active.checkedAt ? `<div><dt>Last source check</dt><dd>${new Date(active.checkedAt).toLocaleString()}</dd></div>` : ""}<div><dt>Unit</dt><dd>${esc(active.unit)}</dd></div></dl></details>`;
      root
        .querySelector("[data-series-retry]")
        ?.addEventListener("click", () => load());
      resize.disconnect();
      plot = null;
      resize.observe(root.querySelector(".macro-chart"));
      resizePlot();
      revealChart(root.querySelector(".macro-chart .macro-path"));
    }
    updateReading();
    shownSeries = selected;
    shownData = data;
    fullscreen?.refresh();
    root.querySelectorAll("[data-filter]").forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.filter === filter),
      );
      button.onclick = () => {
        const scroll = root.querySelector(".macro-filters").scrollLeft;
        categorySelections.set(activeSeries().group, selected);
        filter = button.dataset.filter;
        if (filter !== "All" && activeSeries().group !== filter) {
          const candidates = filteredSeries();
          selected =
            candidates.find(
              (item) => item.id === categorySelections.get(filter),
            )?.id || candidates[0].id;
          observed = null;
        }
        remember();
        render();
        root.querySelector(".macro-filters").scrollLeft = scroll;
        root.querySelectorAll("[data-filter]").forEach((item) => {
          if (item.dataset.filter === filter)
            item.focus({ preventScroll: true });
        });
      };
    });
    root.querySelectorAll("[data-series]").forEach((button) => {
      button.onclick = () => {
        chooseSeries(button.dataset.series);
        root
          .querySelector(`[data-series="${selected}"]`)
          ?.focus({ preventScroll: true });
        if (
          !fullscreen?.isActive() &&
          !window.matchMedia("(min-width: 1100px) and (min-height: 700px)").matches
        )
          root.querySelector(".macro-stage").scrollIntoView({
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
              .matches
              ? "instant"
              : "smooth",
            block: "start",
          });
      };
    });
    updateLoading();
  }
  function updateLoading() {
    root.setAttribute("aria-busy", String(loading));
    root
      .querySelectorAll("[data-macro-refresh],[data-series-retry]")
      .forEach((button) => {
        button.disabled = loading;
      });
  }
  function showSnapshot() {
    if (
      filter !== "All" &&
      !data.indicators.some((item) => item.group === filter)
    )
      filter = "All";
    if (
      !activeSeries() ||
      (filter !== "All" && activeSeries().group !== filter)
    )
      selected = filteredSeries()[0].id;
    if (!activeSeries().points.some((point) => point.date === observed))
      observed = null;
    categorySelections.set(activeSeries().group, selected);
    remember(true);
    render();
    ready();
  }
  async function load(initial, force = false) {
    if (loading) return;
    loading = true;
    updateLoading();
    const status = root.querySelector("[data-macro-status]");
    if (status)
      status.textContent =
        "Checking indicators. Dated observations remain visible.";
    requestController = new AbortController();
    try {
      const result = await (initial ||
        request(force ? "/api/macro?refresh=1" : "/api/macro", "GET", undefined, {
          signal: requestController.signal,
        }));
      if (!alive || !root.isConnected) return;
      if (!result.indicators?.length)
        throw Error("No market indicators are available.");
      data = result;
      if (model) model.macroSnapshot = { data, checkedAt: Date.now() };
      showSnapshot();
      root.querySelector("[data-macro-status]").textContent =
        force ? "Indicator check complete." : "";
    } catch (error) {
      if (!alive || !root.isConnected) return;
      if (data) {
        root.querySelector("[data-macro-status]").textContent =
          `Unable to refresh. Previous dated observations remain visible. ${error.message}`;
      } else {
        root.innerHTML = `<div class="macro-load-error"><p role="alert">${esc(error.message)}</p><button class="secondary" type="button" data-retry>Retry market data ${icon("refresh")}</button></div>`;
        root.querySelector("[data-retry]").onclick = () => load();
        ready();
      }
    } finally {
      loading = false;
      requestController = null;
      if (alive) updateLoading();
    }
  }
  if (model?.macroSnapshot) {
    data = model.macroSnapshot.data;
    showSnapshot();
    root.removeAttribute("aria-busy");
  }
  if (!data || initialPage) load(initialPage);
  return {
    destroy() {
      alive = false;
      requestController?.abort();
      fullscreen?.destroy();
      resize.disconnect();
    },
  };
}
