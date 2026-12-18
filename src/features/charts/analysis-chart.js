import { mountRangePicker } from "./range-picker.js";
import { commodity } from "../../domain/commodities.js";
import { attachReturnHeatmap } from "./return-heatmap.js";
import { mountChartHelp } from "./chart-help.js";
import { chartWorkspaceSync } from "./chart-sync.js";
import { chartStateVersion as versionOf } from "./chart-autosave.js";
import { mergeChartStates } from "../../domain/chart-merge.js";
import { savedChartViewport } from "../../domain/chart-viewport.js";
import { scalePriceRange } from "../../domain/chart-axis.js";
import { download } from "../intelligence/shared.js";
import { mountChartFullscreen } from "../../shared/chart-fullscreen.js";
import { esc } from "../../shared/format.js";
import { modal, close, toast, icon } from "../../shared/ui.js";
import { setAnimatedText } from "../../shared/motion.js";
import {
  fetchPriceHistory,
  loadChartHistory,
  historyOutside,
  fullHistoryViewport,
} from "./history-data.js";
import { mountHistoryBrowser } from "./history-browser.js";
import {
  MAX_CHART_DRAWINGS,
  validateChartWorkspaceState,
} from "../../domain/chart-workspace.js";
import { convertDrawingCurrency } from "../../domain/chart-currency.js";
import { technicalIndicators } from "../../domain/technical-analysis.js";
import { aiOverlayDrawings, renderAIOverlays } from "./ai-overlays.js";
import {
  fetchGlobeChartMarkers,
  renderGlobeChartMarkers,
} from "./globe-markers.js";
import {
  chartControlsMarkup,
  chartSyncMarkup,
  chartControlIcon,
  drawingListMarkup,
} from "./analysis-controls.js";
import {
  mountChartGestures,
  zoomChartView,
  panChartView,
  panChartPlane,
  sameChartView,
} from "./chart-gestures.js";
import {
  chartGeometry,
  renderAnalysisPlot,
  renderDrawings,
  chartNumber,
  toolLabels,
} from "./analysis-render.js";

const instances = new Map();
const clone = (value) => structuredClone(value);
const localDate = (time) => {
  const d = new Date(time * 1000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
export function mountAnalysisChart(
  root,
  asset,
  {
    ownerId = "session",
    onContextChange = () => {},
    onAISelect = () => {},
    onAITree = () => {},
  } = {},
) {
  const owner = String(ownerId),
    key = owner + ":" + asset.symbol,
    instance = Symbol(key);
  instances.set(key, instance);
  root.analysisChartInstance = instance;
  const sync = chartWorkspaceSync(owner, asset.symbol);
  let slot = sync.selected,
    state = sync.get(slot).state,
    slots = Array.from({ length: 3 }, (_, i) => ({
      slot: i + 1,
      revision: 0,
      state: null,
    })),
    dirty = sync.get(slot).dirty,
    ready = false,
    disposed = false,
    busy = false,
    managing = false,
    toolsOpen = false,
    fullscreen = null,
    fullscreenSettings = false,
    fullscreenPlacements = [],
    gestureBefore = null,
    gestureActive = false,
    conflict = false,
    data = null,
    indicators = null,
    geometry = null,
    selected = null,
    tool = "inspect",
    pendingAnchor = null,
    drag = null,
    hoverIndex = 0,
    fetchGeneration = 0,
    storageGeneration = 0,
    resizeFrame = 0;
  let historyBrowser = null;
  let releaseRemote = null,
    remoteSlot = null,
    editorOpen = false,
    releaseQueued = false;
  let undo = [],
    redo = [],
    aiLayer = null,
    aiVersion = "null",
    globeEventsVisible = false,
    globeMarkers = null,
    selectionMarkup = "",
    contextVersion = "";
  const chartContext = () => ({
    range: data?.range || state.range,
    currency: data?.currency || state.currency,
  });
  const live = () =>
    !disposed &&
    root.isConnected &&
    instances.get(key) === instance &&
    root.analysisChartInstance === instance;
  const editable = () => live() && ready && !busy && !managing;
  const interactionActive = () =>
    busy ||
    managing ||
    drag ||
    gestureBefore ||
    gestureActive ||
    pendingAnchor ||
    editorOpen ||
    document.activeElement === root.querySelector(".ta-name");
  function protectInteraction() {
    if (!live()) return;
    if (releaseRemote && remoteSlot !== slot) {
      const release = releaseRemote;
      releaseRemote = null;
      release();
    }
    if (interactionActive() && !releaseRemote) {
      remoteSlot = slot;
      releaseRemote = sync.hold(slot);
    } else if (!interactionActive() && releaseRemote && !releaseQueued) {
      releaseQueued = true;
      queueMicrotask(() => {
        releaseQueued = false;
        if (!interactionActive() && releaseRemote) {
          const release = releaseRemote;
          releaseRemote = null;
          release();
        }
      });
    }
  }
  const remember = () => {
    if (disposed || !ready || instances.get(key) !== instance) return;
    sync.update(slot, state);
    dirty = sync.get(slot).dirty;
  };
  const status = (message, error = false) => {
    if (!live()) return;
    const el = root.querySelector("[data-ta-status]");
    el.textContent = message;
    el.classList.toggle("is-error", error);
  };
  function mark() {
    dirty = true;
    remember();
    updateChrome();
  }
  function reconcileDirty() {
    remember();
  }
  function checkpoint() {
    undo.push(clone(state));
    if (undo.length > 30) undo.shift();
    redo = [];
  }
  const drawerId = "ta-tools-" + crypto.randomUUID();
  const fullscreenPanelId = "ta-workspace-" + crypto.randomUUID();
  root.classList.add("analysis-chart");
  root.innerHTML = `
    <div class="ta-heading"><div class="ta-readout"><span class="ta-subject">${esc(asset.symbol)} · Observed price</span><div class="ta-price"><span data-ta-price data-number>—</span> <small data-ta-unit></small></div><div class="ta-change" data-number>—</div></div><div class="ta-heading-actions"><button type="button" class="ta-fullscreen-settings" data-ta-fullscreen-settings aria-label="AI analysis settings" aria-controls="${fullscreenPanelId}" aria-expanded="false">${icon("sliders")}<span>AI analysis</span></button></div></div>
    <div class="ta-workspaces"><div class="ta-analysis-identity"><input class="ta-name" value="${esc(state.name)}" maxlength="40" aria-label="Analysis name" title="Rename this saved analysis"><div class="ta-slots" role="group" aria-label="Your saved analyses">${[1, 2, 3].map((n) => `<button type="button" data-ta-slot="${n}" aria-label="Analysis slot ${n}" aria-pressed="${n === slot}"><span>0${n}</span><b>Analysis ${n}</b></button>`).join("")}</div></div><div class="ta-save">${chartSyncMarkup}<button class="icon-button" data-ta-manage aria-label="Manage saved analysis">${icon("sliders")}</button></div></div>
    ${chartControlsMarkup(state, drawerId)}
    <div class="ta-sync-notice" role="status" hidden><span data-ta-sync-message></span><button type="button" data-ta-sync-action>Review</button></div>
    <div class="ta-ohlc" aria-label="Selected candle values"><span data-ta-time>—</span><span data-ta-ohlc></span></div>
    <div class="ta-plot" tabindex="0" role="slider" aria-label="${esc(asset.symbol)} chart. Arrow keys inspect, Shift and arrows pan, plus and minus zoom, zero fits both axes. Open Help for all chart controls." aria-valuemin="0" aria-valuemax="1" aria-valuenow="0" aria-busy="true"><div class="ta-loading" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div></div>
    <div class="ta-active-row" hidden><span data-ta-guide></span><div data-ta-selected></div></div>
    <div class="ta-caption"><div class="chart-layer-key" aria-label="Chart layers"><span><i></i>Observed price</span><span data-ta-manual-key hidden><i class="is-manual"></i>Your drawings</span><span data-ta-ai-key hidden><i class="is-ai"></i>AI levels</span></div><span data-ta-source>Market history</span><button type="button" data-ta-open-drawings data-ta-count>0 / ${MAX_CHART_DRAWINGS} drawings</button></div>
    <div class="ta-message" role="status"></div>`;
  const priceValue = root.querySelector("[data-ta-price]");
  const priceUnit = root.querySelector("[data-ta-unit]");
  const spot=commodity(asset.symbol);
  if(spot){
    root.querySelector(".ta-subject").textContent=spot.name+" · per "+spot.unit;
    root.querySelectorAll('[data-ta-range="1d"],[data-ta-range="1wk"]').forEach(button=>button.remove());
  }
  const updateRange = mountRangePicker(root, "ta");
  root.querySelector("[data-saved-analyses]").replaceWith(root.querySelector(".ta-analysis-identity"));
  const returns = attachReturnHeatmap(root, selectPoint);
  const plot = root.querySelector(".ta-plot");
  const chartHelp = mountChartHelp(root, plot, {
    onOpen: () => {
      if (fullscreenSettings) setFullscreenSettings(false);
      updateChrome();
    },
    onTouchChange: () => {
      gestures.finish();
      finishDrag();
      tool = "inspect";
      pendingAnchor = null;
      if (data) draw();
    },
  });
  document.addEventListener("keydown", onChartKeydown, true);
  document.addEventListener("pointerdown", onOutsideTools, true);
  const fullscreenPanel = document.createElement("section");
  fullscreenPanel.className = "ta-fullscreen-panel";
  fullscreenPanel.id = fullscreenPanelId;
  fullscreenPanel.hidden = true;
  fullscreenPanel.setAttribute("role", "region");
  fullscreenPanel.setAttribute("aria-label", "AI analysis settings");
  fullscreenPanel.innerHTML = `<header><span>AI analysis</span><button type="button" class="icon-button" data-ta-fullscreen-settings-close aria-label="Close AI analysis settings">${icon("close")}</button></header><div class="ta-fullscreen-panel-body"></div>`;
  root.append(fullscreenPanel);
  function setFullscreenSettings(open) {
    fullscreenSettings = !!(open && fullscreen?.isActive());
    fullscreenPanel.hidden = !fullscreenSettings;
    root
      .querySelector("[data-ta-fullscreen-settings]")
      .setAttribute("aria-expanded", String(fullscreenSettings));
    if (fullscreenSettings) {
      toolsOpen = false;
      updateChrome();
      fullscreenPanel
        .querySelector("button:not(:disabled),input:not(:disabled),summary")
        ?.focus({ preventScroll: true });
    }
  }
  function placeFullscreenSettings(active) {
    if (active && !fullscreenPlacements.length) {
      const body = fullscreenPanel.querySelector(".ta-fullscreen-panel-body");
      for (const node of root.querySelectorAll(
        ":scope > .ai-analysis,:scope > .ai-analysis-detail",
      )) {
        const marker = document.createComment(
          "Chart workspace control position",
        );
        node.before(marker);
        fullscreenPlacements.push({ node, marker });
        body.append(node);
      }
    } else if (!active) {
      for (const { node, marker } of fullscreenPlacements) {
        marker.replaceWith(node);
      }
      fullscreenPlacements = [];
      fullscreenPanel.hidden = true;
      fullscreenSettings = false;
      root
        .querySelector("[data-ta-fullscreen-settings]")
        .setAttribute("aria-expanded", "false");
    }
  }

  const aiRail = document.createElement("div");
  aiRail.className = "ta-ai-rail";
  aiRail.setAttribute("role", "group");
  aiRail.setAttribute("aria-label", "AI chart scenario focus");
  root.querySelector(".ta-toolbar").append(aiRail);
  function revealPlot() {
    plot.focus({ preventScroll: true });
    if (fullscreen?.isActive()) return;
    plot.scrollIntoView({
      block: "center",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }
  function updateAIRail() {
    const layer =
      aiLayer?.visible && aiLayer.currency === data?.currency ? aiLayer : null;
    const html = layer
      ? `<span>AI</span><div><button data-ta-ai-scenario="" aria-pressed="${!layer.selectedKey}">All levels</button>${(layer.scenarios || []).map((b) => `<button data-ta-ai-scenario="${esc(b.eventKey)}" aria-pressed="${layer.selectedKey === b.eventKey}">${esc(b.title)}</button>`).join("")}</div>${layer.setId ? `<button class="ta-ai-tree" data-ta-ai-tree aria-label="Open AI scenario tree">Tree ${icon("arrow")}</button>` : ""}`
      : "";
    if (aiRail.innerHTML === html) return;
    const focused = aiRail.contains(document.activeElement)
      ? document.activeElement.dataset.taAiScenario
      : undefined;
    aiRail.innerHTML = html;
    if (focused !== undefined)
      aiRail
        .querySelector(`[data-ta-ai-scenario="${CSS.escape(focused)}"]`)
        ?.focus({ preventScroll: true });
  }
  function updateChrome() {
    if (!live()) return;
    const locked = !ready || busy || managing;
    updateRange(state.range, locked);
    root.querySelector(".ta-name").disabled = locked;
    root
      .querySelectorAll(
        "[data-ta-range],[data-ta-tool],[data-ta-indicator],[data-ta-currency],[data-ta-type],[data-ta-scale],[data-ta-pan],[data-ta-zoom],[data-ta-fit]",
      )
      .forEach((control) => (control.disabled = locked));
    root.querySelectorAll("[data-ta-slot]").forEach((b) => {
      const n = Number(b.dataset.taSlot),
        saved = slots[n - 1];
      b.setAttribute("aria-pressed", String(n === slot));
      b.querySelector("b").textContent =
        n === slot
          ? state.name || "Analysis " + n
          : saved.state?.name || "New analysis";
      b.setAttribute(
        "aria-label",
        `Analysis slot ${n}, ${b.querySelector("b").textContent}`,
      );
      b.classList.toggle("has-save", !!saved.state);
      b.disabled = locked;
    });
    root.querySelector("[data-ta-manage]").disabled = locked;
    root.querySelector("[data-ta-manage]").title = conflict
      ? "Review concurrent chart edits"
      : "Manage saved analysis";
    root.querySelector("[data-ta-currency]").textContent = state.currency;
    root
      .querySelector("[data-ta-type]")
      .setAttribute("aria-pressed", String(state.chartType === "candle"));
    root
      .querySelector("[data-ta-scale]")
      .setAttribute("aria-pressed", String(state.scale === "log"));
    root
      .querySelectorAll("[data-ta-range]")
      .forEach((b) =>
        b.setAttribute(
          "aria-pressed",
          String(state.range === b.dataset.taRange),
        ),
      );
    root
      .querySelectorAll("[data-ta-indicator]")
      .forEach(
        (b) => (b.checked = state.indicators.includes(b.dataset.taIndicator)),
      );
    root.querySelector("[data-ta-undo]").disabled = locked || !undo.length;
    root.querySelector("[data-ta-redo]").disabled = locked || !redo.length;
    root.querySelector("[data-ta-count]").textContent =
      state.drawings.length + " / " + MAX_CHART_DRAWINGS + " drawings";
    root.querySelector("[data-ta-manual-key]").hidden = !state.drawings.length;
    root.querySelector("[data-ta-ai-key]").hidden =
      !aiLayer?.visible || aiLayer.currency !== data?.currency;
    const selectedDrawing = state.drawings.find((d) => d.id === selected);
    const selection = root.querySelector("[data-ta-selected]");
    const selectionHTML = selectedDrawing
      ? `<span>${esc(selectedDrawing.text || toolLabels[selectedDrawing.type])}</span><button data-ta-edit>Edit</button><button data-ta-delete aria-label="Delete selected drawing">${chartControlIcon("trash")}<span>Delete</span></button>`
      : "";
    // Save acknowledgments must not replace focused editing controls.
    if (selectionMarkup !== selectionHTML) {
      selection.innerHTML = selectionHTML;
      selectionMarkup = selectionHTML;
    }
    root.querySelector(".ta-active-row").hidden =
      tool === "inspect" && !selectedDrawing;
    root
      .querySelector("[data-ta-tools-toggle]")
      .setAttribute("aria-expanded", String(toolsOpen));
    root.querySelector(".ta-tool-drawer").hidden = !toolsOpen;
    root.querySelector("[data-ta-library-count]").textContent = String(
      state.drawings.length,
    );
    const drawingList = root.querySelector("[data-ta-drawings]");
    const listHTML = drawingListMarkup(
      state.drawings,
      selected,
      state.currency,
      locked,
    );
    if (drawingList.innerHTML !== listHTML) {
      const focused = drawingList.contains(document.activeElement)
        ? {
            id:
              document.activeElement.dataset.taSelectDrawing ||
              document.activeElement.dataset.taEditDrawing ||
              document.activeElement.dataset.taDeleteDrawing,
            action: document.activeElement.hasAttribute(
              "data-ta-delete-drawing",
            )
              ? "delete"
              : document.activeElement.hasAttribute("data-ta-edit-drawing")
                ? "edit"
                : "select",
          }
        : null;
      drawingList.innerHTML = listHTML;
      if (focused?.id)
        drawingList
          .querySelector(
            `[data-ta-${focused.action}-drawing="${CSS.escape(focused.id)}"]`,
          )
          ?.focus({ preventScroll: true });
    }
    root
      .querySelectorAll("[data-ta-tool]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(tool === b.dataset.taTool)),
      );
    plot.classList.toggle("is-drawing", tool !== "inspect");
    root.querySelector("[data-ta-guide]").textContent =
      tool === "inspect"
        ? ""
        : toolLabels[tool] +
          (pendingAnchor ? " · End point" : " · Start point");
    root
      .querySelectorAll("[data-ta-edit],[data-ta-delete]")
      .forEach((b) => (b.disabled = locked));
    const savingState = sync.get(slot);
    dirty = savingState.dirty;
    conflict = savingState.phase === "conflict";
    const phase = !ready
      ? "loading"
      : managing
        ? "saving"
        : savingState.phase === "saved" &&
            savingState.connection === "reconnecting"
          ? "reconnecting"
          : savingState.phase;
    const labels = {
      loading: "Loading…",
      pending: "Saving…",
      saving: "Saving…",
      saved: "Saved",
      retrying: "Retrying…",
      reconnecting: "Connecting…",
      error: "Not synced",
      conflict: "Review",
    };
    status(labels[phase] || "Saved", ["error", "conflict"].includes(phase));
    const syncUI = root.querySelector(".ta-sync"),
      retry = root.querySelector("[data-ta-sync-retry]");
    syncUI.dataset.phase = phase;
    syncUI.title =
      savingState.error ||
      (phase === "saved"
        ? "All chart changes saved"
        : phase === "reconnecting"
          ? "Reconnecting live chart updates"
          : "Saving chart changes");
    retry.hidden = !["error", "retrying", "conflict"].includes(phase);
    retry.setAttribute(
      "aria-label",
      phase === "conflict" ? "Resolve chart conflict" : "Retry chart autosave",
    );
    const notice = root.querySelector(".ta-sync-notice");
    notice.hidden = !["error", "conflict", "retrying"].includes(phase);
    root.querySelector("[data-ta-sync-message]").textContent =
      phase === "conflict"
        ? "This analysis changed elsewhere. Review both versions before continuing."
        : "Changes are kept on this device while account sync reconnects.";
    root.querySelector("[data-ta-sync-action]").textContent =
      phase === "conflict" ? "Review versions" : "Retry sync";
    const context = chartContext(),
      nextContext = JSON.stringify(context);
    if (contextVersion !== nextContext) {
      contextVersion = nextContext;
      onContextChange(context);
    }
    updateAIRail();
    protectInteraction();
  }
  const view = () =>
    geometry && data
      ? {
          ...geometry,
          from: geometry.start,
          to: geometry.end,
          length: data.points.length,
          priceRange: state.priceRange ?? null,
        }
      : null;
  function applyViewport(next) {
    state.viewport =
      savedChartViewport(data.points, next) || fullHistoryViewport(data);
  }
  const gestures = mountChartGestures(plot, {
    getView: view,
    touchEnabled: chartHelp.touchEnabled,
    enabled: () => editable() && !!geometry && tool === "inspect" && !drag,
    axesEnabled: () => editable() && !!geometry && !drag && !pendingAnchor,
    onResetAxis: (axis) => resetAxes(axis),
    onInteraction: (active) => {
      gestureActive = active;
      protectInteraction();
    },
    onStart: () => {
      gestureBefore = clone(state);
      protectInteraction();
    },
    onChange: (next) => {
      applyViewport(next);
      if (Object.hasOwn(next, "priceRange")) state.priceRange = next.priceRange;
      draw();
    },
    onEnd: ({ cancelled }) => {
      if (!gestureBefore) return;
      if (cancelled) state = gestureBefore;
      else if (versionOf(state) !== versionOf(gestureBefore)) {
        undo.push(gestureBefore);
        if (undo.length > 30) undo.shift();
        redo = [];
      }
      gestureBefore = null;
      reconcileDirty();
      draw();
    },
  });
  historyBrowser = mountHistoryBrowser(root, {
    read: () => ({
      key: slot,
      data,
      state,
      geometry,
      busy: !ready || busy || managing,
      interacting: interactionActive(),
    }),
    apply: (next, viewport) => {
      data = next;
      state.viewport = viewport;
      indicators = technicalIndicators(data.points);
      reconcileDirty();
      draw();
    },
  });
  fullscreen = mountChartFullscreen(root, {
    label: () => asset.symbol,
    buttonHost: root.querySelector(".ta-toolbar-expand"),
    native: true,
    beforeOpen: () => {
      gestures.finish();
      finishDrag();
    },
    onChange: (active) => {
      gestures.finish();
      finishDrag();
      toolsOpen = false;
      chartHelp.close();
      placeFullscreenSettings(active);
      updateChrome();
      cancelAnimationFrame(resizeFrame);
      resizeFrame = 0;
      root.style.setProperty(
        "--ta-fs-toolbar-height",
        root.querySelector(".ta-toolbar").offsetHeight + "px",
      );
      // Fullscreen changes the SVG's aspect ratio. Recalculate before paint.
      if (live() && data) draw();
    },
  });
  function message(value = "") {
    if (live()) root.querySelector(".ta-message").textContent = value;
  }
  function draw() {
    if (!data || !live()) return;
    const width = plot.clientWidth;
    const activeAI =
      aiLayer?.visible && aiLayer.currency === data.currency ? aiLayer : null;
    // AI geometry is a transient display layer, never part of a personal workspace.
    const displayed = activeAI
      ? {
          ...state,
          drawings: [...state.drawings, ...aiOverlayDrawings(activeAI)],
        }
      : state;
    geometry = chartGeometry(
      data,
      displayed,
      indicators,
      width,
      plot.clientHeight,
    );
    returns(data, geometry);
    plot.style.setProperty("--ta-fs-main-height", geometry.H + "px");
    plot.style.setProperty("--ta-fs-pane-height", geometry.paneHeight + "px");
    const result = renderAnalysisPlot(
      data,
      state,
      indicators,
      geometry,
      selected,
      renderAIOverlays(activeAI, geometry),
      globeEventsVisible ? renderGlobeChartMarkers(globeMarkers, geometry) : "",
    );
    plot.innerHTML = result.html;
    plot.setAttribute("aria-busy", "false");
    plot.classList.remove("is-loading");
    plot.setAttribute("aria-valuemax", String(data.points.length - 1));
    if (state.chartType === "candle" && !result.candleAvailable)
      message("Candles unavailable · showing closes");
    else message();
    root.querySelector("[data-ta-source]").textContent =
      data.source +
      " · " +
      state.currency + (spot ? "/"+spot.unit : "") +
      " · " +
      (geometry.visibleTo - geometry.visibleFrom + 1 < data.points.length
        ? `${geometry.visibleTo - geometry.visibleFrom + 1} / ${data.points.length}`
        : data.points.length) +
      " bars";
    selectPoint(data.points.length - 1, false);
    updateChrome();
    queueMicrotask(() => historyBrowser?.update());
  }
  function selectPoint(index, exploring = true) {
    if (!data || !geometry) return;
    hoverIndex = Math.max(
      geometry.visibleFrom,
      Math.min(geometry.visibleTo, index),
    );
    const p = data.points[hoverIndex],
      first = data.points[geometry.visibleFrom].price,
      change = p.price - first;
    setAnimatedText(priceValue, chartNumber(p.price));
    if (priceUnit.textContent !== data.currency) priceUnit.textContent = data.currency;
    setAnimatedText(
      root.querySelector(".ta-change"),
      `${change >= 0 ? "+" : ""}${chartNumber(change)} · ${change >= 0 ? "+" : ""}${((change / first) * 100).toFixed(2)}%`,
    );
    root.querySelector(".ta-change").classList.toggle("is-down", change < 0);
    root.querySelector("[data-ta-time]").textContent = new Intl.DateTimeFormat(
      "en-GB",
      {
        day: "numeric",
        month: "short",
        year: "numeric",
        ...(["1d", "1wk"].includes(state.range)
          ? { hour: "2-digit", minute: "2-digit" }
          : {}),
        timeZone: data.timeZone || "UTC",
      },
    ).format(p.time * 1000);
    root.querySelector("[data-ta-ohlc]").textContent = Number.isFinite(p.open)
      ? `O ${chartNumber(p.open)}  H ${chartNumber(p.high)}  L ${chartNumber(p.low)}  C ${chartNumber(p.close)}`
      : "";
    const cross = plot.querySelector(".ta-crosshair");
    if (cross) {
      cross.setAttribute("opacity", exploring ? "1" : "0");
      cross
        .querySelector(".ta-cross-v")
        .setAttribute(
          "d",
          `M${geometry.x(hoverIndex)} ${geometry.T}V${geometry.B}`,
        );
      cross
        .querySelector(".ta-cross-h")
        .setAttribute(
          "d",
          `M${geometry.L} ${geometry.y(p.price)}H${geometry.R}`,
        );
      const dot = cross.querySelector("circle");
      dot.setAttribute("cx", geometry.x(hoverIndex));
      dot.setAttribute("cy", geometry.y(p.price));
    }
    plot.setAttribute("aria-valuenow", String(hoverIndex));
    plot.setAttribute(
      "aria-valuetext",
      chartNumber(p.price) +
        " " +
        state.currency +
        ", " +
        root.querySelector("[data-ta-time]").textContent,
    );
  }
  async function loadHistory({ rollback = null, remote = false } = {}) {
    const generation = ++fetchGeneration;
    if (!data) {
      geometry = null;
      setAnimatedText(priceValue, "—", { animate: false });
      priceUnit.textContent = "";
      setAnimatedText(root.querySelector(".ta-change"), "—", {
        animate: false,
      });
      root.querySelector("[data-ta-time]").textContent = "—";
      root.querySelector("[data-ta-ohlc]").textContent = "";
      root.querySelector("[data-ta-source]").textContent = "Market history";
    }
    const retainedData = data,
      retainedIndicators = indicators;
    const retained = data
      ? {
          range: data.range,
          currency: data.currency,
          viewport: geometry ? savedChartViewport(data.points, view()) : null,
        }
      : null;
    busy = true;
    updateChrome();
    plot.classList.add("is-loading");
    plot.setAttribute("aria-busy", "true");
    try {
      const result = await loadChartHistory(
        asset.symbol,
        state,
        () => live() && generation === fetchGeneration,
      );
      if (!live() || generation !== fetchGeneration) return false;
      if (result.currency !== state.currency)
        throw Error(state.currency + " history unavailable.");
      if (result.points.length < 2) throw Error("Not enough observations.");
      data = result;
      indicators = technicalIndicators(data.points);
      busy = false;
      if (!remote) remember();
      draw();
      return true;
    } catch (e) {
      if (!live() || generation !== fetchGeneration) return false;
      busy = false;
      plot.setAttribute("aria-busy", "false");
      plot.classList.remove("is-loading");
      if (remote) {
        data = null;
        returns(null, null);
        geometry = null;
      } else if (retained) {
        data = retainedData;
        indicators = retainedIndicators;
        if (rollback) state = clone(rollback);
        else Object.assign(state, retained);
        root.querySelector(".ta-name").value = state.name;
        reconcileDirty();
        draw();
      }
      if (!data)
        plot.innerHTML = `<div class="ta-load-error"><span>${esc(e.message)}</span><button class="secondary" data-ta-retry>Retry</button></div>`;
      else message(e.message + " · previous chart retained");
      updateChrome();
      return false;
    }
  }
  async function switchSlot(next) {
    if (next === slot || !editable()) return;
    remember();
    void sync.flush(slot);
    slot = next;
    sync.select(slot);
    state = sync.get(slot).state;
    dirty = sync.get(slot).dirty;
    conflict = sync.get(slot).phase === "conflict";
    undo = [];
    redo = [];
    selected = null;
    pendingAnchor = null;
    tool = "inspect";
    data = null;
    returns(null, null);
    root.querySelector(".ta-name").value = state.name;
    plot.innerHTML =
      '<div class="ta-loading" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>';
    remember();
    updateChrome();
    await loadHistory();
  }
  async function changeCurrency() {
    if (!editable() || !data) return;
    const previous = clone(state),
      source = data,
      previousIndicators = indicators,
      previousDirty = dirty,
      previousUndo = [...undo],
      previousRedo = [...redo],
      nextCurrency = state.currency === "EUR" ? "USD" : "EUR",
      generation = ++fetchGeneration;
    busy = true;
    updateChrome();
    plot.classList.add("is-loading");
    plot.setAttribute("aria-busy", "true");
    try {
      const result = await loadChartHistory(
        asset.symbol,
        { ...previous, currency: nextCurrency },
        () => live() && generation === fetchGeneration,
      );
      if (!live() || generation !== fetchGeneration) return;
      if (result.currency !== nextCurrency || result.points.length < 2)
        throw Error(nextCurrency + " history unavailable.");
      let sourcePoints = source.points,
        targetPoints = result.points;
      if (previous.drawings.length && previous.range !== "5y") {
        const first = Math.max(sourcePoints[0].time, targetPoints[0].time),
          last = Math.min(sourcePoints.at(-1).time, targetPoints.at(-1).time);
        if (
          previous.drawings.some((d) =>
            d.anchors.some((a) => a.time < first || a.time > last),
          )
        ) {
          const [extendedSource, extendedTarget] = await Promise.all([
            fetchPriceHistory(asset.symbol, "5y", previous.currency),
            fetchPriceHistory(asset.symbol, "5y", nextCurrency),
          ]);
          if (!live() || generation !== fetchGeneration) return;
          if (
            extendedSource.currency !== previous.currency ||
            extendedTarget.currency !== nextCurrency
          )
            throw Error("Historical currency conversion unavailable.");
          sourcePoints = extendedSource.points;
          targetPoints = extendedTarget.points;
        }
      }
      const drawings = convertDrawingCurrency(
        previous.drawings,
        sourcePoints,
        targetPoints,
      );
      const next = validateChartWorkspaceState({
        ...previous,
        currency: nextCurrency,
        priceRange: null,
        drawings,
      });
      if (!live() || generation !== fetchGeneration) return;
      checkpoint();
      state = next;
      pendingAnchor = null;
      selected = null;
      tool = "inspect";
      data = result;
      indicators = technicalIndicators(result.points);
      busy = false;
      mark();
      draw();
    } catch (e) {
      if (!live() || generation !== fetchGeneration) return;
      state = previous;
      data = source;
      indicators = previousIndicators;
      dirty = previousDirty;
      undo = previousUndo;
      redo = previousRedo;
      remember();
      busy = false;
      plot.classList.remove("is-loading");
      plot.setAttribute("aria-busy", "false");
      updateChrome();
      message(e.message + " · " + previous.currency + " retained");
    }
  }
  function preciseEditor(drawing) {
    if (!editable() || !drawing) return;
    const editSlot = slot;
    const d = clone(drawing),
      two = d.anchors.length === 2,
      displayedPrices = d.anchors.map((a) =>
        a.price.toLocaleString("en-US", {
          useGrouping: false,
          maximumSignificantDigits: 8,
        }),
      ),
      displayedTimes = d.anchors.map((a) => localDate(a.time));
    modal(
      `<h2>${toolLabels[d.type]}</h2><form id="ta-drawing-form"><div class="field"><label for="ta-drawing-label">Label</label><input id="ta-drawing-label" name="text" maxlength="120" value="${esc(d.text || "")}" ${d.type === "note" ? "required" : ""}></div>${d.anchors.map((a, i) => `<div class="form-row"><div class="field"><label for="ta-drawing-time-${i}">${two ? (i ? "End" : "Start") : "Anchor"} date</label><input id="ta-drawing-time-${i}" type="datetime-local" name="time${i}" value="${displayedTimes[i]}" min="${localDate(0)}" max="${localDate(4102444800)}" required></div><div class="field"><label for="ta-drawing-price-${i}">Price · ${state.currency}</label><input id="ta-drawing-price-${i}" name="price${i}" type="number" inputmode="decimal" min="0.0000000001" max="1000000000000" step="any" value="${displayedPrices[i]}" required></div></div>`).join("")}<div class="field"><label for="ta-drawing-color">Color</label><select id="ta-drawing-color" name="color">${[
        ["#a4dec0", "Mint"],
        ["#d5b97a", "Gold"],
        ["#8ab9d9", "Blue"],
        ["#c5a1e3", "Lavender"],
        ["#e3a295", "Coral"],
      ]
        .map(
          ([v, l]) =>
            `<option value="${v}" ${v === (d.color || "#a4dec0") ? "selected" : ""}>${l}</option>`,
        )
        .join(
          "",
        )}</select></div><div class="error" role="alert" id="ta-edit-error"></div><div class="actions"><button class="primary">Apply</button></div></form>`,
    );
    editorOpen = true;
    protectInteraction();
    document.querySelector("#modal").addEventListener(
      "close",
      () => {
        editorOpen = false;
        protectInteraction();
      },
      { once: true },
    );
    document.querySelector("#ta-drawing-form").onsubmit = (e) => {
      e.preventDefault();
      if (!editable() || slot !== editSlot) return;
      const f = new FormData(e.target),
        anchors = d.anchors.map((original, i) => ({
          time:
            String(f.get("time" + i)) === displayedTimes[i]
              ? original.time
              : new Date(String(f.get("time" + i))).getTime() / 1000,
          price:
            String(f.get("price" + i)) === displayedPrices[i]
              ? original.price
              : Number(f.get("price" + i)),
        }));
      const nextDrawing = {
        ...d,
        anchors,
        text: String(f.get("text") || ""),
        color: String(f.get("color")),
      };
      try {
        validateChartWorkspaceState({
          ...state,
          name: state.name.trim() || "Analysis " + slot,
          drawings: state.drawings.map((x) =>
            x.id === d.id ? nextDrawing : x,
          ),
        });
      } catch (error) {
        document.querySelector("#ta-edit-error").textContent = error.message;
        return;
      }
      checkpoint();
      state.drawings = state.drawings.map((x) =>
        x.id === d.id ? nextDrawing : x,
      );
      mark();
      draw();
      close();
    };
  }
  function addAnchor(anchor) {
    if (!editable()) return;
    if (state.drawings.length >= MAX_CHART_DRAWINGS) {
      message("40 drawings reached. Remove one to continue.");
      return;
    }
    if (tool === "inspect") return;
    if (["horizontal", "note"].includes(tool) || pendingAnchor) {
      checkpoint();
      const d = {
        id: crypto.randomUUID(),
        type: tool,
        anchors: pendingAnchor ? [pendingAnchor, anchor] : [anchor],
        color: "#a4dec0",
      };
      if (tool === "note") d.text = "Note";
      state.drawings.push(d);
      selected = d.id;
      pendingAnchor = null;
      tool = "inspect";
      mark();
      draw();
      if (d.type === "note") preciseEditor(d);
    } else {
      pendingAnchor = anchor;
      updateChrome();
    }
  }
  function locate(e) {
    const r = plot.querySelector(".ta-canvas")?.getBoundingClientRect();
    if (!r) return null;
    return {
      x: ((e.clientX - r.left) / r.width) * geometry.W,
      y: ((e.clientY - r.top) / r.height) * geometry.H,
    };
  }
  plot.onpointerdown = (e) => {
    if (
      !editable() ||
      !geometry ||
      e.button !== 0 ||
      !chartHelp.allowsPointer(e)
    )
      return;
    const aiTarget = e.target.closest("[data-ai-scenario]");
    if (tool === "inspect" && aiTarget) {
      e.preventDefault();
      onAISelect(aiTarget.dataset.aiScenario);
      return;
    }
    const point = locate(e);
    if (
      !point ||
      point.y > geometry.B ||
      point.y < geometry.T ||
      point.x < geometry.L ||
      point.x > geometry.R
    )
      return;
    const target = e.target.closest("[data-drawing]");
    if (tool === "inspect" && target) {
      gestures.finish();
      e.preventDefault();
      plot.focus({ preventScroll: true });
      selected = target.dataset.drawing;
      if (e.target.hasAttribute("data-anchor")) {
        drag = {
          id: selected,
          index: Number(e.target.dataset.anchor),
          before: clone(state),
        };
        plot.setPointerCapture(e.pointerId);
      }
      draw();
      return;
    }
    if (tool !== "inspect") {
      e.preventDefault();
      plot.focus({ preventScroll: true });
      addAnchor(geometry.anchor(point.x, point.y));
    } else {
      plot.focus({ preventScroll: true });
      const hadSelection = selected !== null;
      selected = null;
      if (hadSelection) draw();
      else updateChrome();
      selectPoint(geometry.at(point.x));
    }
  };
  plot.onpointermove = (e) => {
    if (
      !editable() ||
      !geometry ||
      gestures.isActive() ||
      !chartHelp.allowsPointer(e)
    )
      return;
    const p = locate(e);
    if (
      !p ||
      (!drag &&
        (p.y > geometry.B ||
          p.y < geometry.T ||
          p.x < geometry.L ||
          p.x > geometry.R))
    )
      return;
    if (drag) {
      const drawing = state.drawings.find((d) => d.id === drag.id);
      drawing.anchors[drag.index] = geometry.anchor(p.x, p.y);
      plot.querySelector(".ta-drawings").innerHTML = renderDrawings(
        state.drawings,
        geometry,
        selected,
      );
      return;
    }
    selectPoint(geometry.at(p.x));
    if (pendingAnchor) {
      plot.querySelector(".ta-preview").innerHTML = renderDrawings(
        [
          {
            id: "preview",
            type: tool,
            anchors: [pendingAnchor, geometry.anchor(p.x, p.y)],
            color: "#a4dec0",
          },
        ],
        geometry,
        null,
        true,
      );
    }
  };
  function finishDrag() {
    if (!drag || !editable()) return;
    if (versionOf(state) !== versionOf(drag.before)) {
      undo.push(drag.before);
      if (undo.length > 30) undo.shift();
      redo = [];
    }
    drag = null;
    reconcileDirty();
    draw();
  }
  plot.onpointerup = finishDrag;
  plot.onpointercancel = () => {
    if (drag) {
      state = drag.before;
      drag = null;
      draw();
    }
  };
  plot.onlostpointercapture = plot.onpointercancel;
  plot.onpointerleave = () => {
    if (!drag && !gestures.isActive() && !pendingAnchor && data)
      selectPoint(data.points.length - 1, false);
  };
  plot.onkeydown = (e) => {
    if (!data || !editable()) return;
    if (
      e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
    ) {
      e.preventDefault();
      gestures.finish();
      const next = panChartPlane(
        view(),
        e.key === "ArrowRight" ? 32 : e.key === "ArrowLeft" ? -32 : 0,
        e.key === "ArrowDown" ? 32 : e.key === "ArrowUp" ? -32 : 0,
      );
      checkpoint();
      applyViewport(next);
      if (next.priceRange) state.priceRange = next.priceRange;
      mark();
      draw();
    } else if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      selectPoint(
        e.key === "Home"
          ? geometry.visibleFrom
          : e.key === "End"
            ? geometry.visibleTo
            : hoverIndex + (e.key === "ArrowRight" ? 1 : -1),
      );
    } else if (e.key === "Enter" && tool !== "inspect") {
      e.preventDefault();
      addAnchor({
        time: data.points[hoverIndex].time,
        price: data.points[hoverIndex].price,
      });
    } else if (e.key === "Escape") {
      cancelDrawing();
    } else if ((e.key === "Delete" || e.key === "Backspace") && selected) {
      e.preventDefault();
      removeDrawing(selected);
    } else if (e.altKey && ["ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      gestures.finish();
      checkpoint();
      state.priceRange = scalePriceRange(
        geometry,
        e.key === "ArrowDown" ? 1.5 : 0.65,
      );
      mark();
      draw();
    } else if (["+", "=", "-", "0"].includes(e.key)) {
      e.preventDefault();
      gestures.finish();
      if (e.key === "0") resetAxes();
      else zoom(e.key === "-" ? 1.5 : 0.65);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      gestures.finish();
      root
        .querySelector(e.shiftKey ? "[data-ta-redo]" : "[data-ta-undo]")
        .click();
    }
  };
  root.querySelector(".ta-name").oninput = (e) => {
    gestures.finish();
    if (!editable()) {
      e.target.value = state.name;
      return;
    }
    state.name = e.target.value;
    mark();
  };
  root.onchange = (e) => {
    if (e.target.dataset.taIndicator) {
      const checked = e.target.checked;
      gestures.finish();
      if (!editable()) {
        e.target.checked = state.indicators.includes(
          e.target.dataset.taIndicator,
        );
        return;
      }
      checkpoint();
      const id = e.target.dataset.taIndicator;
      state.indicators = checked
        ? [...state.indicators, id]
        : state.indicators.filter((x) => x !== id);
      reconcileDirty();
      draw();
    }
  };
  function closeTools() {
    toolsOpen = false;
    chartHelp.close();
    root.querySelectorAll(".ta-tool-drawer details[open]").forEach((detail) => {
      detail.open = false;
    });
    updateChrome();
  }
  function onOutsideTools(event) {
    if (
      toolsOpen &&
      !event.target.closest?.("dialog[open], .select-menu") &&
      !root.querySelector(".ta-tool-drawer").contains(event.target) &&
      !root.querySelector("[data-ta-tools-toggle]").contains(event.target)
    )
      closeTools();
  }
  function onChartKeydown(e) {
    if (
      e.key !== "Escape" ||
      document.querySelector("dialog[open]") ||
      (!root.contains(e.target) && !fullscreen?.isActive())
    )
      return;
    if (fullscreenSettings) {
      e.preventDefault();
      e.stopImmediatePropagation();
      setFullscreenSettings(false);
      root
        .querySelector("[data-ta-fullscreen-settings]")
        .focus({ preventScroll: true });
      return;
    }
    if (toolsOpen) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeTools();
      root
        .querySelector("[data-ta-tools-toggle]")
        .focus({ preventScroll: true });
      return;
    }
    if (
      fullscreen?.isActive() &&
      (tool !== "inspect" || pendingAnchor || drag || gestureActive)
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      cancelDrawing();
    }
  }
  function cancelDrawing() {
    gestures.cancel();
    if (drag) {
      state = drag.before;
      drag = null;
    }
    pendingAnchor = null;
    tool = "inspect";
    selected = null;
    draw();
  }
  function resetAxes(axis = "both") {
    if (!geometry || !editable()) return;
    const price = axis !== "time" && state.priceRange;
    const time = axis !== "price" && state.viewport;
    if (!price && !time) return;
    checkpoint();
    if (axis !== "time") state.priceRange = null;
    if (axis !== "price") state.viewport = fullHistoryViewport(data);
    mark();
    draw();
  }
  function setViewport(next) {
    if (!geometry || !editable() || sameChartView(view(), next)) return;
    checkpoint();
    applyViewport(next);
    reconcileDirty();
    draw();
  }
  function zoom(factor, pan = 0) {
    if (!geometry || !editable()) return;
    setViewport(
      pan
        ? panChartView(view(), pan * (geometry.to - geometry.from) * 0.35)
        : zoomChartView(view(), factor),
    );
  }
  async function removeDrawing(id) {
    if (!editable() || !state.drawings.some((d) => d.id === id)) return;
    checkpoint();
    state.drawings = state.drawings.filter((d) => d.id !== id);
    if (selected === id) selected = null;
    reconcileDirty();
    draw();
  }
  function manage() {
    if (!editable()) return;
    const managedSlot = slot;
    if (sync.get(slot).phase === "conflict") {
      const local = sync.get(slot);
      modal(
        `<h2>Concurrent edits</h2><div class="ta-conflict-fields">${local.conflicts.map((field) => `<span>${esc(field)}</span>`).join("")}</div><div class="actions"><button class="secondary" id="ta-use-latest">Use latest</button><button class="primary" id="ta-keep-both">Keep both</button></div><button class="link" id="ta-export-draft">Download my version ${icon("download")}</button><div class="error" id="ta-conflict-error" role="alert"></div>`,
      );
      document.querySelector("#ta-export-draft").onclick = () =>
        download(
          {
            symbol: asset.symbol,
            slot: managedSlot,
            state: sync.get(managedSlot).state,
          },
          asset.symbol + "-analysis-draft.json",
        );
      const resolve = async (both) => {
        managing = true;
        updateChrome();
        document
          .querySelectorAll("#ta-use-latest,#ta-keep-both")
          .forEach((b) => (b.disabled = true));
        try {
          const result = both
            ? await sync.keepBoth(managedSlot)
            : await sync.reset(managedSlot);
          if (!live()) return;
          slot = result.slot;
          sync.select(slot);
          state = result.state;
          undo = [];
          redo = [];
          selected = null;
          pendingAnchor = null;
          root.querySelector(".ta-name").value = state.name;
          close();
          managing = false;
          await loadHistory({ remote: true });
        } catch (error) {
          const node = document.querySelector("#ta-conflict-error");
          if (node) node.textContent = error.message;
        } finally {
          managing = false;
          if (live()) updateChrome();
          document
            .querySelectorAll("#ta-use-latest,#ta-keep-both")
            .forEach((b) => (b.disabled = false));
        }
      };
      document.querySelector("#ta-use-latest").onclick = () => resolve(false);
      document.querySelector("#ta-keep-both").onclick = () => resolve(true);
      return;
    }
    async function applyAction(action, control) {
      if (!editable() || slot !== managedSlot) return;
      managing = true;
      updateChrome();
      document
        .querySelectorAll("#ta-reload,#ta-remove,#ta-confirm-clear")
        .forEach((b) => (b.disabled = true));
      try {
        const result = await sync.reset(managedSlot, action === "clear");
        if (!live()) return;
        slots = sync.slots();
        state = result.state;
        dirty = result.dirty;
        conflict = false;
        undo = [];
        redo = [];
        selected = null;
        pendingAnchor = null;
        drag = null;
        tool = "inspect";
        data = null;
        returns(null, null);
        geometry = null;
        root.querySelector(".ta-name").value = state.name;
        if (control?.isConnected) close();
        managing = false;
        await loadHistory();
      } catch (error) {
        if (live()) toast(error.message);
      } finally {
        if (live()) {
          managing = false;
          updateChrome();
          document
            .querySelectorAll("#ta-reload,#ta-remove,#ta-confirm-clear")
            .forEach((b) => (b.disabled = false));
        }
      }
    }
    modal(
      `<h2>${esc(state.name || "Analysis " + slot)}</h2><div class="actions"><button class="secondary" id="ta-reload">Reload saved</button><button class="danger" id="ta-remove">Clear slot ${managedSlot}</button></div>`,
    );
    document.querySelector("#ta-reload").onclick = (event) =>
      applyAction("reload", event.currentTarget);
    document.querySelector("#ta-remove").onclick = () => {
      if (!editable() || slot !== managedSlot) return;
      const count = state.drawings.length;
      modal(
        `<h2>Clear analysis ${managedSlot}?</h2><p class="sub">${count} ${count === 1 ? "drawing" : "drawings"}</p><div class="actions"><button class="secondary" id="ta-cancel-clear">Keep analysis</button><button class="danger" id="ta-confirm-clear">Clear analysis</button></div>`,
      );
      document.querySelector("#ta-cancel-clear").onclick = close;
      document.querySelector("#ta-confirm-clear").onclick = (event) =>
        applyAction("clear", event.currentTarget);
    };
  }
  root.onclick = async (e) => {
    const b = e.target.closest("button");
    if (!b || !root.contains(b)) return;
    gestures.finish();
    if (b.hasAttribute("data-ta-fullscreen-settings")) {
      chartHelp.close();
      setFullscreenSettings(!fullscreenSettings);
      return;
    }
    if (b.hasAttribute("data-ta-fullscreen-settings-close")) {
      setFullscreenSettings(false);
      root
        .querySelector("[data-ta-fullscreen-settings]")
        .focus({ preventScroll: true });
      return;
    }
    if (b.hasAttribute("data-ta-open-drawings")) {
      toolsOpen = true;
      root.querySelector(".ta-drawing-library").open = true;
      updateChrome();
      root
        .querySelector(".ta-drawing-library summary")
        .focus({ preventScroll: true });
      return;
    }
    if (b.hasAttribute("data-ta-sync-action")) {
      if (sync.get(slot).phase === "conflict") manage();
      else await sync.retry(slot);
      return;
    }
    if (b.hasAttribute("data-ta-tools-toggle")) {
      chartHelp.close();
      if (fullscreenSettings) setFullscreenSettings(false);
      toolsOpen = !toolsOpen;
      if (!toolsOpen && tool !== "inspect") {
        tool = "inspect";
        pendingAnchor = null;
        draw();
      } else updateChrome();
      return;
    }
    if (b.hasAttribute("data-ta-ai-scenario")) {
      onAISelect(b.dataset.taAiScenario || null);
      return;
    }
    if (b.hasAttribute("data-ta-ai-tree")) {
      onAITree();
      return;
    }
    if (b.hasAttribute("data-ta-globe-events")) {
      globeEventsVisible = !globeEventsVisible;
      b.setAttribute("aria-pressed", String(globeEventsVisible));
      if (globeEventsVisible && !globeMarkers) {
        try {
          globeMarkers = await fetchGlobeChartMarkers(asset.symbol);
        } catch {
          globeMarkers = { events: [], catalysts: [] };
        }
      }
      if (live() && data && !busy) draw();
      return;
    }
    if (b.dataset.taSlot) {
      await switchSlot(Number(b.dataset.taSlot));
      return;
    }
    if (b.hasAttribute("data-ta-sync-retry")) {
      if (sync.get(slot).phase === "conflict") manage();
      else await sync.retry(slot);
      return;
    }
    if (b.hasAttribute("data-ta-manage")) {
      manage();
      return;
    }
    if (b.hasAttribute("data-ta-storage-retry")) {
      await loadWorkspaces();
      return;
    }
    if (b.hasAttribute("data-ta-retry")) {
      await loadHistory();
      return;
    }
    if (!data || !editable()) return;
    if (b.dataset.taTool) {
      chartHelp.enableTouch();
      tool = b.dataset.taTool;
      toolsOpen = false;
      pendingAnchor = null;
      selected = null;
      draw();
      revealPlot();
      return;
    }
    if (b.hasAttribute("data-ta-edit-drawing")) {
      selected = b.dataset.taEditDrawing;
      preciseEditor(state.drawings.find((d) => d.id === selected));
      return;
    }
    if (b.hasAttribute("data-ta-select-drawing")) {
      selected = b.dataset.taSelectDrawing;
      tool = "inspect";
      pendingAnchor = null;
      draw();
      revealPlot();
      return;
    }
    if (b.hasAttribute("data-ta-delete-drawing")) {
      const index = state.drawings.findIndex(
        (d) => d.id === b.dataset.taDeleteDrawing,
      );
      await removeDrawing(b.dataset.taDeleteDrawing);
      if (!live()) return;
      const next = root.querySelectorAll("[data-ta-select-drawing]");
      (
        next[Math.min(index, next.length - 1)] ||
        root.querySelector(".ta-drawing-library summary")
      ).focus({ preventScroll: true });
      return;
    }
    if (b.hasAttribute("data-ta-edit")) {
      preciseEditor(state.drawings.find((d) => d.id === selected));
      return;
    }
    if (b.hasAttribute("data-ta-delete")) {
      await removeDrawing(selected);
      if (!live()) return;
      plot.focus({ preventScroll: true });
      return;
    }
    if (b.hasAttribute("data-ta-undo") && undo.length) {
      const previous = clone(state),
        previousUndo = [...undo],
        previousRedo = [...redo];
      redo.push(clone(state));
      state = undo.pop();
      pendingAnchor = null;
      selected = null;
      root.querySelector(".ta-name").value = state.name;
      updateChrome();
      if (data.range !== state.range || data.currency !== state.currency) {
        if (!(await loadHistory({ rollback: previous })) && live()) {
          undo = previousUndo;
          redo = previousRedo;
          updateChrome();
        }
      } else draw();
      reconcileDirty();
      return;
    }
    if (b.hasAttribute("data-ta-redo") && redo.length) {
      const previous = clone(state),
        previousUndo = [...undo],
        previousRedo = [...redo];
      undo.push(clone(state));
      state = redo.pop();
      pendingAnchor = null;
      selected = null;
      root.querySelector(".ta-name").value = state.name;
      updateChrome();
      if (data.range !== state.range || data.currency !== state.currency) {
        if (!(await loadHistory({ rollback: previous })) && live()) {
          undo = previousUndo;
          redo = previousRedo;
          updateChrome();
        }
      } else draw();
      reconcileDirty();
      return;
    }
    if (b.dataset.taZoom) {
      zoom(Number(b.dataset.taZoom));
      return;
    }
    if (b.dataset.taPan) {
      zoom(1, Number(b.dataset.taPan));
      return;
    }
    if (b.hasAttribute("data-ta-fit")) {
      resetAxes();
      return;
    }
    if (b.hasAttribute("data-ta-currency")) {
      await changeCurrency();
      return;
    }
    if (
      !b.hasAttribute("data-ta-range") &&
      !b.hasAttribute("data-ta-type") &&
      !b.hasAttribute("data-ta-scale")
    )
      return;
    if (b.dataset.taRange === state.range) return;
    const previous = clone(state),
      previousUndo = [...undo],
      previousRedo = [...redo];
    checkpoint();
    if (b.dataset.taRange) {
      state.range = b.dataset.taRange;
      state.viewport = null;
      state.priceRange = null;
      pendingAnchor = null;
      selected = null;
      tool = "inspect";
      if (!(await loadHistory({ rollback: previous })) && live()) {
        undo = previousUndo;
        redo = previousRedo;
        updateChrome();
      }
    } else if (b.hasAttribute("data-ta-type")) {
      state.chartType = state.chartType === "line" ? "candle" : "line";
      mark();
      draw();
    } else if (b.hasAttribute("data-ta-scale")) {
      state.scale = state.scale === "linear" ? "log" : "linear";
      state.priceRange = null;
      mark();
      draw();
    } else undo.pop();
  };
  const resize = new ResizeObserver(() => {
    gestures.finish();
    finishDrag();
    const toolbarHeight = root.querySelector(".ta-toolbar").offsetHeight + "px";
    if (root.style.getPropertyValue("--ta-fs-toolbar-height") !== toolbarHeight)
      root.style.setProperty("--ta-fs-toolbar-height", toolbarHeight);
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      if (live() && data && !busy) draw();
    });
  });
  resize.observe(plot);
  resize.observe(root.querySelector(".ta-toolbar"));
  async function loadWorkspaces() {
    if (!live()) return;
    const generation = ++storageGeneration;
    ready = false;
    updateChrome();
    plot.setAttribute("aria-busy", "true");
    try {
      await sync.load();
      if (!live() || generation !== storageGeneration) return;
      slots = sync.slots();
      slot = sync.selected;
      state = sync.get(slot).state;
      dirty = sync.get(slot).dirty;
      conflict = sync.get(slot).phase === "conflict";
      ready = true;
      root.querySelector(".ta-name").value = state.name;
      remember();
      updateChrome();
      await loadHistory();
    } catch (e) {
      if (!live() || generation !== storageGeneration) return;
      ready = false;
      updateChrome();
      status(e.message, true);
      plot.innerHTML =
        '<div class="ta-load-error"><span>Saved analyses unavailable</span><button class="secondary" data-ta-storage-retry>Retry</button></div>';
      plot.setAttribute("aria-busy", "false");
    }
  }
  const unsubscribe = sync.subscribe((event) => {
    if (!live()) return;
    slots = sync.slots();
    if (
      event.type === "remote" &&
      event.slot === slot &&
      ready &&
      !busy &&
      !managing
    ) {
      const next = sync.get(slot).state;
      const rebase = (history) =>
        history
          .map((entry) => mergeChartStates(state, entry, next, slot))
          .filter((result) => !result.conflicts.length)
          .map((result) => result.state);
      undo = rebase(undo);
      redo = rebase(redo);
      state = next;
      if (!state.drawings.some((d) => d.id === selected)) selected = null;
      const input = root.querySelector(".ta-name");
      if (input.value !== state.name) input.value = state.name;
      if (
        !data ||
        data.range !== state.range ||
        data.currency !== state.currency ||
        historyOutside(data, state.viewport)
      )
        void loadHistory({ remote: true });
      else draw();
    }
    updateChrome();
  });
  root.querySelector(".ta-name").addEventListener("focus", protectInteraction);
  root
    .querySelector(".ta-name")
    .addEventListener("blur", () => queueMicrotask(protectInteraction));
  updateChrome();
  loadWorkspaces();
  return {
    refreshFullscreen: () => fullscreen.refresh(),
    getContext: chartContext,
    setAILayer(layer) {
      if (!live()) return;
      const nextVersion = versionOf(layer);
      if (aiVersion === nextVersion) return;
      aiVersion = nextVersion;
      aiLayer = layer ? clone(layer) : null;
      if (data && !busy) draw();
    },
    setEventMarkers(markers) {
      if (!live()) return;
      globeMarkers = markers || null;
      if (globeEventsVisible && data && !busy) draw();
    },
    isDirty: () => dirty,
    canLeave: () => true,
    destroy() {
      chartHelp.destroy();
      document.removeEventListener("keydown", onChartKeydown, true);
      document.removeEventListener("pointerdown", onOutsideTools, true);
      historyBrowser?.destroy();
      fullscreen?.destroy();
      gestures.finish();
      finishDrag();
      remember();
      unsubscribe();
      releaseRemote?.();
      releaseRemote = null;
      void sync.flush(slot);
      gestures.destroy();
      disposed = true;
      if (instances.get(key) === instance) instances.delete(key);
      storageGeneration++;
      fetchGeneration++;
      resize.disconnect();
      cancelAnimationFrame(resizeFrame);
      if (root.analysisChartInstance === instance) {
        root.analysisChartInstance = null;
        root.onclick = null;
        root.onchange = null;
        root.onkeydown = null;
      }
    },
  };
}
