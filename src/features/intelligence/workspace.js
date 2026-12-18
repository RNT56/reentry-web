import { scenarioTimeline } from "./scenario-timeline.js";
import { researchHeading, researchTabs } from "./research-header.js";
import { marketListing } from "../heatmaps/catalog.js";
import { featuredAssets } from "../../domain/assets.js";
import { commodity } from "../../domain/commodities.js";
import {
  readEvidence,
  readResearchAssets,
  readResearchOverview,
} from "./page-data.js";
import { scrollBehavior } from "../../shared/motion.js";
import { mountAssetContextDock } from "../portfolio/context-dock.js";
import { watchlistBar, editWatchlists } from "../watchlists/controls.js";
import { request } from "../../shared/http.js";
import { mountChartFullscreen } from "../../shared/chart-fullscreen.js";
import { esc } from "../../shared/format.js";
import { mountReorder, reorderHandle } from "../../shared/reorder.js";
import {
  icon,
  modal,
  close,
  toast,
  monogram,
  bindLogos,
  associateLabels,
} from "../../shared/ui.js";
import { mountAnalysisChart } from "../charts/analysis-chart.js";
import { mountAIAnalysis } from "../charts/ai-analysis.js";
import { mountSourceMonitor, monitorMatches } from "./source-monitor.js";
import { editPrivateScenario } from "./scenario-editor.js";
import { mountStrategies } from "../strategies/workspace.js";
import { workspaceURL } from "../../app/router.js";
import {
  bindSourcePanel,
  reportedMetrics,
  briefEvidence,
  citedSourceIds,
  sourcePanelMarkup,
  replaceSourcePanel,
  sourceCollectionBusy,
} from "./source-panel.js";
import {
  usd,
  when,
  empty,
  loading,
  download,
  action,
  sourceLinks,
} from "./shared.js";
const researchOrderPool = new Map();
const researchOrderErrors = new Set();
function trackResearchOrder(ownerId, promise) {
  const pool = researchOrderPool.get(ownerId) || new Set();
  researchOrderPool.set(ownerId, pool);
  pool.add(promise);
  const done = () => {
    pool.delete(promise);
    if (!pool.size) researchOrderPool.delete(ownerId);
  };
  promise.then(done, done);
  return promise;
}
export async function flushResearchOrders(ownerId) {
  while (researchOrderPool.get(ownerId)?.size)
    await Promise.all([...researchOrderPool.get(ownerId)]);
  if (researchOrderErrors.has(ownerId))
    throw Error(
      "Research order is not synced. Open Research to retry before signing out.",
    );
}
export function mountIntelligence(
  root,
  { model, go, writeContext, ready, initialPage, evidence },
) {
  let contextDock = null,
    contextSymbol = null;
  const memory =
    model.intelligence ||
    (model.intelligence = {
      tab: "research",
      view: "chart",
      symbol: null,
      jobId: null,
    });
  let alive = true,
    info,
    assets = [],
    watchlists = [],
    jobs = [],
    sets = [],
    scenarioIssue = false,
    scenarioCursor = null,
    sources = [],
    evidenceSymbol = null,
    sourceIssue = false,
    coverage = [],
    collection = null,
    sourcePoll,
    sourceRequest = null,
    sourceGeneration = 0,
    assetLoads = 0,
    nextSourceCheck = 0,
    job = null,
    chart = null,
    aiAnalysis = null,
    sourceMonitor = null,
    sourceSignals = null,
    sourceSnapshot = null,
    sourceConnections = [],
    chartSymbol = null,
    contextualAsset = null,
    renderedAssets = "",
    renderedWatchlists = "",
    strategies = null,
    poll,
    searchTimer,
    searchEpoch = 0,
    navigationEpoch = 0,
    loadGeneration = 0,
    assetListGeneration = 0,
    assetMutation = 0,
    orderRevision = 0,
    pendingOrder = null,
    orderSaving = false,
    orderReconciling = false,
    orderStatus = "",
    orderStatusTimer,
    membershipBusy = 0,
    reorder = null,
    scenarioFullscreens = [],
    orderDrain = null,
    orderUnsynced = false;
  const hiddenAssets = new Set(),
    removingAssets = new Set();
  const ownerId = model.currentUser.id || model.currentUser.username;
  if (!root.firstElementChild?.classList.contains("loading-surface"))
    root.innerHTML = loading();
  const requestAssets = () => readResearchAssets(memory.watchlistId);
  const active = () =>
    assets.find((a) => a.symbol === memory.symbol) ||
    (contextualAsset?.symbol === memory.symbol ? contextualAsset : null);
  const live = () => alive && root.isConnected;
  const canLeave = () => chart?.canLeave?.() !== false;
  const choice = () =>
    memory.tab === "research" && memory.view === "chart" ? "chart" : memory.tab;
  function routeValues() {
    return {
      symbol: memory.symbol,
      tab: memory.tab === "research" ? null : memory.tab,
      view: memory.tab === "research" ? memory.view : null,
      list: memory.watchlistId,
      ...(memory.tab === "strategies" ? memory.comparison : {}),
      scenario: memory.tab === "scenarios" ? memory.focusSetId : null,
      branch: memory.aiEventKey,
      analysis: memory.aiJobId,
      job: memory.jobId,
      monitor: memory.monitorJobId,
      change: memory.monitorChange,
    };
  }
  function destroyChildren(
    keepChart = false,
    keepScenario = null,
    keepMonitor = false,
  ) {
    scenarioFullscreens.forEach((entry) => {
      if (entry !== keepScenario) entry.fullscreen.destroy();
    });
    scenarioFullscreens = keepScenario ? [keepScenario] : [];
    strategies?.destroy();
    strategies = null;
    if (!keepMonitor) {
      sourceMonitor?.destroy();
      sourceMonitor = null;
    }
    if (!keepChart) {
      aiAnalysis?.destroy();
      aiAnalysis = null;
      chart?.destroy();
      chart = null;
      chartSymbol = null;
    }
  }
  function assetChips() {
    return assets
      .map(
        (a) =>
          `<span class="research-asset-item ${a.symbol === memory.symbol ? "is-selected" : ""}" data-order-symbol="${esc(a.symbol)}">${assets.length > 1 ? reorderHandle("Reorder " + a.symbol) : ""}<button type="button" class="asset-chip ${a.symbol === memory.symbol ? "selected" : ""}" data-research-asset="${esc(a.symbol)}" aria-current="${a.symbol === memory.symbol ? "true" : "false"}" ${removingAssets.has(a.symbol) ? "disabled" : ""}>${monogram(a)}<span>${esc(a.symbol)}</span>${a.automatic ? '<i class="auto-dot"></i>' : ""}</button><button type="button" class="research-asset-remove" data-reorder-ignore data-remove-research="${esc(a.symbol)}" aria-label="${memory.watchlistId ? "Remove " + esc(a.symbol) + " from this watchlist" : "Hide " + esc(a.symbol) + " from Research and stop its automation"}" title="${memory.watchlistId ? "Remove from this list" : "Hide from Research · automation stops"}" ${removingAssets.has(a.symbol) ? 'disabled aria-busy="true"' : ""}><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="m5 5 6 6m0-6-6 6"/></svg></button></span>`,
      )
      .join("");
  }
  function bindWatchlistSelect() {
    const select = root.querySelector("[data-watchlist-select]");
    if (select)
      select.onchange = () =>
        switchWatchlist(select.value === "all" ? null : select.value).catch(
          (e) => toast(e.message),
        );
  }
  const watchlistSignature = () =>
    JSON.stringify([watchlists, memory.watchlistId]);
  const membershipScope = () =>
    !assets.length
      ? ""
      : memory.watchlistId
        ? "Removing an asset only affects this watchlist."
        : "Hiding an asset stops its automatic briefs and source watch.";
  function resetSearch() {
    clearTimeout(searchTimer);
    searchEpoch++;
    root.querySelector("#research-search").value = "";
    root.querySelector("#research-search-results").replaceChildren();
  }
  function setPickerOpen(open, returnFocus = false) {
    const trigger = root.querySelector(".research-switcher");
    if (!trigger) return;
    const picker = root.querySelector(".research-picker");
    if (!open && picker.hidden) return;
    picker.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    if (open) {
      const rail = picker.querySelector(".research-assets");
      const selected = rail.querySelector(".is-selected");
      if (selected)
        rail.scrollLeft =
          selected.offsetLeft - (rail.clientWidth - selected.offsetWidth) / 2;
    } else {
      resetSearch();
      if (returnFocus) trigger.focus({ preventScroll: true });
    }
  }
  function pickerMarkup() {
    return `<section class="research-picker" id="research-picker" aria-label="Choose an asset" ${active() ? "hidden" : ""}>
      <div class="research-picker-tools">
        <div class="research-search">
          ${icon("research")}
          <input id="research-search" type="search" autocomplete="off" placeholder="Find an asset" aria-label="Search assets to research">
          <div id="research-search-results" class="research-search-results" aria-live="polite"></div>
        </div>
        ${watchlistBar(watchlists, memory.watchlistId)}
      </div>
      <div class="research-asset-bar">
        <div class="research-assets">${assetChips()}</div>
        <span class="research-order-state"><span data-research-order-state role="status">${esc(orderStatus)}</span><button type="button" data-research-order-retry ${!orderUnsynced ? "hidden" : ""}>Retry</button></span>
      </div>
      <p class="research-membership-scope">${esc(membershipScope())}</p>
    </section>`;
  }
  const heatmapURL = () =>
    workspaceURL("markets", {
      view: "heatmap",
      map: "watchlist",
      list: memory.watchlistId || "all",
      tile: memory.symbol,
    });
  function patchAssetChips(focusSymbol = null) {
    const heatmap = root.querySelector("[data-watchlist-map]");
    if (heatmap) heatmap.href = heatmapURL();
    const scopeNote = root.querySelector(".research-membership-scope");
    if (scopeNote) scopeNote.textContent = membershipScope();
    const bar = root.querySelector(".watchlist-bar");
    if (bar) {
      const signature = watchlistSignature();
      if (renderedWatchlists !== signature) {
        bar.outerHTML = watchlistBar(watchlists, memory.watchlistId);
        bindWatchlistSelect();
      }
      renderedWatchlists = signature;
    }
    const rail = root.querySelector(".research-assets");
    if (!rail) return;
    const signature = JSON.stringify(assets);
    if (renderedAssets !== signature) {
      reorder?.destroy();
      reorder = null;
      const scroll = rail.scrollLeft;
      rail.innerHTML = assetChips();
      rail.scrollLeft = scroll;
      renderedAssets = signature;
      bindLogos();
      mountAssetReorder();
    } else {
      for (const item of rail.querySelectorAll(".research-asset-item")) {
        const selected = item.dataset.orderSymbol === memory.symbol;
        item.classList.toggle("is-selected", selected);
        const button = item.querySelector("[data-research-asset]");
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-current", String(selected));
        item.querySelector("[data-remove-research]").disabled =
          removingAssets.has(item.dataset.orderSymbol);
      }
    }
    if (focusSymbol)
      rail
        .querySelector(`[data-research-asset="${CSS.escape(focusSymbol)}"]`)
        ?.focus({ preventScroll: true });
  }
  function orderFeedback(value = "") {
    orderStatus = value;
    const label = root.querySelector("[data-research-order-state]");
    if (label) label.textContent = value;
    const retry = root.querySelector("[data-research-order-retry]");
    if (retry) retry.hidden = !orderUnsynced;
  }
  function syncReorderHandles() {
    root
      .querySelectorAll(".research-assets [data-reorder-handle]")
      .forEach((handle) => {
        handle.disabled = !!(
          removingAssets.size ||
          membershipBusy ||
          orderReconciling ||
          orderUnsynced ||
          assets.length < 2
        );
      });
  }
  function adoptAssets(response, canonical = false) {
    if (memory.watchlistId !== response.selectedId) orderRevision = 0;
    memory.watchlistId = response.selectedId || null;
    watchlists = response.watchlists || watchlists;
    if (
      Number.isSafeInteger(response.orderRevision) &&
      response.orderRevision < orderRevision
    )
      return false;
    const incoming = response.assets.filter(
      (a) => memory.watchlistId || !hiddenAssets.has(a.symbol),
    );
    if (Number.isSafeInteger(response.orderRevision))
      orderRevision = Math.max(orderRevision, response.orderRevision);
    if (!canonical && (orderSaving || pendingOrder)) {
      const bySymbol = new Map(incoming.map((a) => [a.symbol, a]));
      assets = [
        ...assets.map((a) => bySymbol.get(a.symbol)).filter(Boolean),
        ...incoming.filter(
          (a) => !assets.some((current) => current.symbol === a.symbol),
        ),
      ];
    } else assets = incoming;
    if (!orderSaving && !pendingOrder) researchOrderErrors.delete(ownerId);
    return true;
  }
  function mountAssetReorder() {
    reorder?.destroy();
    reorder = null;
    const rail = root.querySelector(".research-assets");
    if (!rail || assets.length < 2) return;
    reorder = mountReorder(rail, {
      itemSelector: ".research-asset-item",
      key: (item) => item.dataset.orderSymbol,
      axis: "x",
      activationSelector: ".asset-chip",
      disabled: () =>
        !!(
          removingAssets.size ||
          membershipBusy ||
          orderReconciling ||
          orderUnsynced
        ),
      onReorder: (symbols) => {
        const bySymbol = new Map(assets.map((a) => [a.symbol, a]));
        if (
          symbols.length !== assets.length ||
          new Set(symbols).size !== assets.length ||
          symbols.some((symbol) => !bySymbol.has(symbol))
        ) {
          patchAssetChips();
          return;
        }
        assets = symbols.map((symbol) => bySymbol.get(symbol));
        assetMutation++;
        pendingOrder = [...symbols];
        clearTimeout(orderStatusTimer);
        orderFeedback("Saving…");
        if (!orderSaving)
          orderDrain = trackResearchOrder(ownerId, persistAssetOrder());
      },
    });
    syncReorderHandles();
  }
  async function persistAssetOrder() {
    if (orderSaving) return;
    orderSaving = true;
    try {
      while (
        pendingOrder &&
        (model.currentUser?.id || model.currentUser?.username) === ownerId
      ) {
        const wanted = pendingOrder;
        pendingOrder = null;
        const currentSymbols = new Set(assets.map((a) => a.symbol));
        const symbols = [
          ...wanted.filter((symbol) => currentSymbols.has(symbol)),
          ...assets
            .map((a) => a.symbol)
            .filter((symbol) => !wanted.includes(symbol)),
        ];
        const reply = await request("/api/research/order", "PUT", {
          symbols,
          revision: orderRevision,
          listId: memory.watchlistId || undefined,
        });
        orderRevision = Math.max(orderRevision, reply.revision);
      }
      if (
        live() &&
        (model.currentUser?.id || model.currentUser?.username) === ownerId
      ) {
        researchOrderErrors.delete(ownerId);
        orderFeedback("Saved");
        orderStatusTimer = setTimeout(() => {
          if (live()) orderFeedback();
        }, 1600);
      } else if (
        (model.currentUser?.id || model.currentUser?.username) === ownerId
      )
        window.dispatchEvent(
          new CustomEvent("reentry:research-order-saved", {
            detail: { ownerId },
          }),
        );
    } catch (error) {
      pendingOrder = null;
      orderReconciling = true;
      assetMutation++;
      if ((model.currentUser?.id || model.currentUser?.username) === ownerId) {
        let restored = false;
        try {
          restored = await readCanonicalOrder();
        } catch {
          /* Keep the failed order actionable until a canonical read succeeds. */
        }
        orderUnsynced = !restored;
        if (restored) researchOrderErrors.delete(ownerId);
        else researchOrderErrors.add(ownerId);
        if (live()) orderFeedback(restored ? "" : "Order not synced");
        if ((model.currentUser?.id || model.currentUser?.username) === ownerId)
          toast(
            restored
              ? error.status === 409
                ? "Research order changed elsewhere. Latest order restored."
                : error.message
              : "Research order is not synced.",
            restored ? {} : { actionLabel: "Retry", onAction: retryOrderSync },
          );
      }
    } finally {
      orderSaving = false;
      orderReconciling = false;
      if (live()) syncReorderHandles();
      else window.removeEventListener("beforeunload", warnOrderUnload);
    }
  }
  async function readCanonicalOrder() {
    if ((model.currentUser?.id || model.currentUser?.username) !== ownerId)
      return false;
    if (live()) return refreshAssetList({ canonical: true });
    const response = await requestAssets();
    if (
      (model.currentUser?.id || model.currentUser?.username) !== ownerId ||
      !Array.isArray(response.assets) ||
      !Number.isSafeInteger(response.orderRevision) ||
      response.orderRevision < orderRevision
    )
      return false;
    orderRevision = Math.max(orderRevision, response.orderRevision);
    window.dispatchEvent(
      new CustomEvent("reentry:research-order-saved", { detail: { ownerId } }),
    );
    return true;
  }
  async function retryOrderSync() {
    if (orderSaving || orderReconciling) return;
    orderReconciling = true;
    if (live()) {
      syncReorderHandles();
      orderFeedback("Syncing…");
    }
    try {
      if (!(await readCanonicalOrder()))
        throw Error("Research order is not synced. Retry when connected.");
      orderUnsynced = false;
      researchOrderErrors.delete(ownerId);
      if (live()) orderFeedback();
    } catch (error) {
      orderUnsynced = true;
      researchOrderErrors.add(ownerId);
      if (live()) orderFeedback("Order not synced");
      throw error;
    } finally {
      orderReconciling = false;
      if (live()) syncReorderHandles();
    }
  }
  const warnOrderUnload = (event) => {
    if (
      (model.currentUser?.id || model.currentUser?.username) === ownerId &&
      (orderSaving || pendingOrder || (live() && orderUnsynced))
    ) {
      event.preventDefault();
      event.returnValue = "";
    }
  };
  window.addEventListener("beforeunload", warnOrderUnload);
  async function withMembershipChange(fn) {
    membershipBusy++;
    reorder?.cancel();
    if (live()) syncReorderHandles();
    try {
      await orderDrain;
      if ((model.currentUser?.id || model.currentUser?.username) !== ownerId)
        throw Error("Sign in to update this research list.");
      return await fn();
    } finally {
      membershipBusy--;
      if (live()) syncReorderHandles();
    }
  }
  function clearAssetSelection(symbol) {
    memory.symbol = symbol;
    memory.entrySymbol = null;
    evidenceSymbol = null;
    sets = [];
    scenarioIssue = false;
    scenarioCursor = null;
    sourceIssue = false;
    contextualAsset = null;
    memory.jobId =
      memory.aiJobId =
      memory.aiEventKey =
      memory.monitorJobId =
      memory.monitorChange =
      memory.focusSetId =
        null;
    coverage = [];
    sources = [];
    collection = null;
    job = null;
    sourceSignals = null;
    sourceConnections = [];
    sourceSnapshot = null;
  }
  async function refreshAssetList({ canonical = false } = {}) {
    const generation = ++assetListGeneration,
      mutation = assetMutation;
    const response = await requestAssets();
    if (
      !live() ||
      generation !== assetListGeneration ||
      mutation !== assetMutation
    )
      return false;
    if (adoptAssets(response, canonical) === false) return false;
    if (
      !active() &&
      assets.length &&
      ["research", "strategies", "scenarios"].includes(memory.tab)
    ) {
      const operation = ++navigationEpoch;
      clearAssetSelection(assets[0].symbol);
      await loadAsset();
      if (live() && operation === navigationEpoch) render();
    } else patchAssetChips();
    return true;
  }
  const onResearchAssetRestored = (event) => {
    if (!live() || event.detail?.ownerId !== ownerId) return;
    hiddenAssets.delete(event.detail.symbol);
    assetMutation++;
    membershipBusy++;
    reorder?.cancel();
    syncReorderHandles();
    refreshAssetList()
      .catch((e) => live() && toast(e.message))
      .finally(() => {
        membershipBusy--;
        if (live()) syncReorderHandles();
      });
  };
  window.addEventListener(
    "reentry:research-asset-restored",
    onResearchAssetRestored,
  );
  const onOrderSaved = (event) => {
    if (live() && event.detail?.ownerId === ownerId)
      refreshAssetList().catch(() => {});
  };
  window.addEventListener("reentry:research-order-saved", onOrderSaved);
  async function removeResearchAsset(symbol) {
    const removedFromList = memory.watchlistId;
    const removed = assets.find((a) => a.symbol === symbol);
    if (!removed || removingAssets.has(symbol)) return;
    const wasActive = memory.symbol === symbol;
    if (wasActive && !canLeave()) return;
    if (wasActive) navigationEpoch++;
    const oldIndex = assets.findIndex((a) => a.symbol === symbol);
    const hadFocus =
      root.querySelector(`[data-remove-research="${CSS.escape(symbol)}"]`) ===
      document.activeElement;
    removingAssets.add(symbol);
    membershipBusy++;
    assetMutation++;
    patchAssetChips();
    try {
      await orderDrain;
      if ((model.currentUser?.id || model.currentUser?.username) !== ownerId)
        return;
      await request(
        (memory.watchlistId
          ? "/api/watchlists/" + memory.watchlistId + "/assets/"
          : "/api/research/assets/") + encodeURIComponent(symbol),
        "DELETE",
      );
      if ((model.currentUser?.id || model.currentUser?.username) !== ownerId)
        return;
      if (!memory.watchlistId) hiddenAssets.add(symbol);
      assetMutation++;
      assets = assets.filter((a) => a.symbol !== symbol);
      removingAssets.delete(symbol);
      const nearest =
        assets[Math.min(oldIndex, assets.length - 1)]?.symbol || null;
      if (live()) {
        const focusStillAvailable =
          hadFocus &&
          (!root.contains(document.activeElement) ||
            document.activeElement === document.body);
        if (memory.symbol === symbol) {
          const operation = ++navigationEpoch;
          const assetPage = ["research", "strategies", "scenarios"].includes(
            memory.tab,
          );
          clearAssetSelection(nearest);
          if (!nearest && assetPage) memory.tab = "research";
          try {
            await loadAsset();
          } catch (e) {
            if (live()) toast(e.message);
          }
          if (live() && operation === navigationEpoch) {
            if (assetPage) {
              render();
              if (nearest) patchAssetChips(nearest);
              else
                root
                  .querySelector("#research-search")
                  ?.focus({ preventScroll: true });
            } else patchAssetChips();
          }
        } else patchAssetChips(focusStillAvailable ? nearest : null);
      }
      toast(
        symbol +
          (removedFromList
            ? " removed from watchlist"
            : " removed from research"),
        {
          actionLabel: "Undo",
          onAction: () =>
            withMembershipChange(async () => {
              await orderDrain;
              if (
                (model.currentUser?.id || model.currentUser?.username) !==
                ownerId
              )
                throw Error("Sign in to restore this asset.");
              if (!removedFromList && !hiddenAssets.has(symbol)) return;
              await request(
                "/api/research/assets/" + encodeURIComponent(symbol),
                "PUT",
                {
                  watchlistId: removedFromList || undefined,
                  name: removed.name,
                  assetType: removed.assetType,
                  isin: removed.isin,
                  automatic: false,
                  intervalHours: removed.interval_hours || 24,
                },
              );
              hiddenAssets.delete(symbol);
              window.dispatchEvent(
                new CustomEvent("reentry:research-asset-restored", {
                  detail: { ownerId, symbol },
                }),
              );
            }),
        },
      );
    } catch (e) {
      if (live()) {
        removingAssets.delete(symbol);
        patchAssetChips();
        toast(e.message);
      }
    } finally {
      if (live()) {
        try {
          if (await refreshAssetList({ canonical: orderUnsynced })) {
            orderUnsynced = false;
            if (!orderSaving) orderFeedback();
          }
        } catch {
          /* Retry the account's list on its next successful load. */
        }
      }
      membershipBusy--;
      if (live()) syncReorderHandles();
    }
  }
  async function readSets(after) {
    const symbol = memory.symbol;
    const response = await request(
      "/api/scenarios?" +
        new URLSearchParams({ symbol, ...(after ? { after } : {}) }),
    );
    if (!live() || symbol !== memory.symbol) return { sets };
    scenarioCursor = response.next;
    scenarioIssue = false;
    return response;
  }
  const latestScenario = (id) =>
    request("/api/scenarios/" + encodeURIComponent(id) + "?latest=1");
  async function load(initial) {
    const generation = ++loadGeneration,
      mutation = assetMutation;
    const data = await (initial || readResearchOverview(memory.watchlistId));
    if (!live() || generation !== loadGeneration || mutation !== assetMutation)
      return;
    [info] = data;
    adoptAssets(data[1]);
    jobs = data[2].jobs.filter((j) =>
      ["research", "map-article"].includes(j.kind),
    );

    if (
      memory.entrySymbol &&
      memory.entrySymbol === memory.symbol &&
      !assets.some((a) => a.symbol === memory.symbol)
    ) {
      const holding = model.state.holdings.find(
        (h) => h.symbol === memory.symbol,
      );
      const listing =
        holding ||
        commodity(memory.symbol) ||
        featuredAssets.find((a) => a.symbol === memory.symbol) ||
        marketListing(memory.symbol);
      contextualAsset = {
        symbol: memory.symbol,
        name: listing?.name || memory.symbol,
        assetType: listing?.assetType,
        isin: listing?.isin,
        automatic: false,
        contextual: true,
      };
    }
    if (
      memory.focusSetId &&
      !sets.some((set) => set.id === memory.focusSetId)
    ) {
      const linkedSet = await latestScenario(memory.focusSetId);
      if (!live() || generation !== loadGeneration) return;
      if (linkedSet.symbol === memory.symbol) {
        if (linkedSet.id !== memory.focusSetId) memory.aiEventKey = null;
        memory.focusSetId = linkedSet.id;
        if (!sets.some((set) => set.id === linkedSet.id)) sets.push(linkedSet);
      }
    }
    if (!active()) memory.symbol = assets[0]?.symbol || null;
    await loadAsset(initial ? evidence : undefined);
    if (live() && generation === loadGeneration && mutation === assetMutation) {
      render();
      ready();
      if (memory.entryPending) {
        memory.entryPending = false;
        const target =
          memory.tab === "scenarios" && memory.focusSetId
            ? root.querySelector(
                `[data-scenario-set="${CSS.escape(memory.focusSetId)}"]${memory.aiEventKey ? ` [data-scenario-key="${CSS.escape(memory.aiEventKey)}"]` : ""}`,
              )
            : memory.jobId
              ? root.querySelector(".brief-panel")
              : null;
        target?.scrollIntoView({ block: "start", behavior: "instant" });
      }
    }
  }
  const needsEvidence = () => ["research", "scenarios"].includes(choice());
  async function loadAsset(prefetched) {
    if (!needsEvidence()) return;
    if (!active()) {
      sources = [];
      coverage = [];
      collection = null;
      job = null;
      return;
    }
    const selected = memory.symbol,
      generation = ++sourceGeneration;
    sourceRequest?.abort();
    const controller = new AbortController();
    sourceRequest = controller;
    assetLoads++;
    try {
      const wanted =
        (memory.jobId ? { id: memory.jobId } : null) ||
        jobs.find((j) => j.id === memory.jobId && j.symbol === selected) ||
        jobs.find(
          (j) =>
            j.symbol === selected &&
            j.kind === "research" &&
            j.status === "completed",
        );
      const read = (url) =>
        request(url, "GET", undefined, { signal: controller.signal });
      const [[data, monitored, scenarios], detail] = await Promise.all([
        prefetched?.symbol === selected
          ? prefetched.result
          : readEvidence(selected, controller.signal),
        wanted
          ? read("/api/research/jobs/" + encodeURIComponent(wanted.id))
          : null,
      ]);
      if (
        !live() ||
        selected !== memory.symbol ||
        generation !== sourceGeneration
      )
        return;
      if (scenarios) {
        const linked = sets.find(
          (s) => s.id === memory.focusSetId && s.symbol === selected,
        );
        sets = scenarios.sets;
        scenarioCursor = scenarios.next;
        if (linked && !sets.some((s) => s.id === linked.id)) sets.push(linked);
      }
      scenarioIssue = !scenarios;
      if (data) applySources(data);
      else {
        if (evidenceSymbol !== selected) {
          sources = [];
          coverage = [];
          collection = null;
        }
        sourceIssue = true;
      }
      evidenceSymbol = selected;
      sourceSignals = monitored?.latest || null;
      sourceConnections = monitored?.signals || [];
      sourceSnapshot = monitored;
      job = detail?.symbol === selected ? detail : null;
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      if (sourceRequest === controller) sourceRequest = null;
      assetLoads--;
    }
  }
  function applySources(data) {
    sourceIssue = false;
    sources = data.sources || [];
    collection = data.collection || null;
    coverage = collection?.coverage || data.coverage || [];
    nextSourceCheck =
      Date.now() + (sourceCollectionBusy(collection) ? 5000 : 60000);
  }
  function sourcePanel() {
    return sourcePanelMarkup({
      sources,
      coverage,
      collection,
      connectors: info.connectors,
      cited: citedSourceIds(job?.result),
      unavailable: sourceIssue,
      loading: evidenceSymbol !== memory.symbol,
    });
  }
  async function refreshSources() {
    if (!live() || !active() || assetLoads || choice() !== "research") return;
    const selected = memory.symbol,
      generation = ++sourceGeneration;
    sourceRequest?.abort();
    const controller = new AbortController();
    sourceRequest = controller;
    try {
      const data = await request(
        "/api/research/sources?" + new URLSearchParams({ symbol: selected }),
        "GET",
        undefined,
        { signal: controller.signal },
      );
      if (
        !live() ||
        selected !== memory.symbol ||
        generation !== sourceGeneration ||
        choice() !== "research"
      )
        return;
      const previous = JSON.stringify({
        sources,
        collection,
        coverage,
        sourceIssue,
      });
      applySources(data);
      if (
        previous !==
        JSON.stringify({ sources, collection, coverage, sourceIssue })
      ) {
        const metrics = root.querySelector("[data-research-metrics]");
        const markup = metricsPanel();
        if (metrics && metrics.innerHTML !== markup) metrics.innerHTML = markup;
        replaceSourcePanel(root.querySelector(".source-panel"), sourcePanel());
      }
    } finally {
      if (sourceRequest === controller) sourceRequest = null;
    }
  }
  function resultPanel() {
    if (!job) return "";
    if (!job.result)
      return empty(
        job.status === "failed"
          ? "This run paused."
          : job.status === "completed"
            ? "Research complete."
            : "Research in progress.",
        job.error || "Sources → model → evidence checks → private brief",
      );
    const r = job.result,
      counts = { positive: 0, neutral: 0, negative: 0, mixed: 0 };
    r.sentiment.forEach((s) => counts[s.label]++);
    const total = r.sentiment.length;
    return `<section class="panel brief-panel" tabindex="-1">
      <div class="section-line"><h2>${job.kind === "map-article" ? "Article mapping" : "Private brief"}</h2><span class="small">${esc(job.model)} · ${esc(when(job.createdAt))}</span></div>
      <p class="brief-summary">${esc(r.summary)}</p>
      <details class="brief-analysis" ${memory.jobId === job.id ? "open" : ""}><summary class="disclosure-summary">Review claims & sources</summary>
      ${
        total
          ? `<div class="sentiment-block"><div class="section-line"><span class="eyebrow">SOURCE SENTIMENT</span><span class="small">${total} sources</span></div><div class="sentiment-bar" role="img" aria-label="${Object.entries(
              counts,
            )
              .map(([k, n]) => n + " " + k)
              .join(", ")}">${Object.entries(counts)
              .map(([k, n]) =>
                n
                  ? `<span class="${k}" style="flex:${n}" title="${k}: ${n}"></span>`
                  : "",
              )
              .join("")}</div><div class="sentiment-key">${Object.entries(
              counts,
            )
              .map(
                ([k, n]) => `<span class="${k}"><i></i>${k} <b>${n}</b></span>`,
              )
              .join(
                "",
              )}</div><details><summary class="disclosure-summary">Inspect sentiment evidence</summary>${r.sentiment.map((s) => `<p class="small"><b>${esc(s.label)}</b> · ${esc(s.rationale)} ${sourceLinks([s.sourceId], job.sources)}</p>`).join("")}</details></div>`
          : ""
      }<div class="claim-grid">${r.claims.map((c) => `<article class="claim"><span class="eyebrow">${c.kind === "fact" ? "REPORTED" : "INFERENCE"}</span><p>${esc(c.text)}</p>${sourceLinks(c.sourceIds, job.sources)}</article>`).join("")}</div>${r.eventMatches?.length ? `<div class="event-suggestions"><span class="eyebrow">POSSIBLE CONDITION MATCHES / REVIEW REQUIRED</span>${r.eventMatches.map((m, i) => `<div><p>${esc(m.rationale)}</p>${sourceLinks(m.sourceIds, job.sources)} <button class="secondary small-button" data-match="${i}">Review event ${icon("arrow")}</button></div>`).join("")}</div>` : ""}${job.kind === "map-article" && info.author ? `<div class="inline-notice">${r.scenarios.length} branches mapped to article passages.<button class="primary small-button" data-apply-map>Review in studio ${icon("arrow")}</button></div>` : r.scenarios.length ? `<button class="secondary" data-tab="scenarios">View ${r.scenarios.length} scenario branches ${icon("arrow")}</button>` : ""}${briefEvidence(job)}</details></section>`;
  }
  function metricsPanel() {
    const source = sources.find((s) => s.kind === "fundamentals");
    if (!source) return "";
    const metrics = reportedMetrics(source);
    if (!metrics.length) return "";
    const format = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      notation: "compact",
      maximumFractionDigits: 2,
    });
    return `<section class="fundamentals-strip" aria-label="Reported financial metrics">${metrics
      .map(
        ({ name, amount, period, filing }) =>
          `<div><span class="eyebrow">${esc(name)}</span><strong>${esc(format.format(amount))}</strong><small>${esc(period)}<br>${esc(filing)}</small></div>`,
      )
      .join(
        "",
      )}<span class="small">SEC filings · Reporting periods may differ. Figures are shown as filed.</span></section>`;
  }
  function research() {
    if (!active()) return empty("Choose a listing to start researching", "");
    const a = active(),
      pending = jobs.find(
        (j) =>
          j.symbol === a.symbol && ["queued", "running"].includes(j.status),
      );
    if (memory.view === "chart")
      return '<div id="research-chart" class="research-chart"></div>';
    const briefIssue =
      !info.workerEnabled || !info.vaultAvailable
        ? "Brief generation is unavailable on this server."
        : !info.credentials?.some(
              (credential) => credential.provider === info.preferences.provider,
            )
          ? "Connect your provider key to generate a brief."
          : !info.preferences.enabled
            ? "Enable AI to generate a brief."
            : !info.pricesValid
              ? "Model pricing needs an update before generating a brief."
              : info.spending.spent + info.spending.held >=
                  info.preferences.monthlyLimit
                ? "Your monthly AI budget is fully spent or reserved."
                : "";
    const monitor = '<section id="source-monitor"></section>';
    const history = jobs.filter((j) => j.symbol === a.symbol);

    return `${sourcePanel()}${resultPanel()}<div data-research-metrics>${metricsPanel()}</div>
      <details class="research-monitor" ${memory.monitorJobId || pending || root.querySelector(".research-monitor")?.open ? "open" : ""}><summary class="disclosure-summary">Source monitoring &amp; analysis</summary>${monitor}</details>
      <details class="brief-settings" ${pending || a.automatic ? "open" : ""}><summary class="disclosure-summary">Brief & automatic analysis <span>${pending ? esc(pending.status) : a.automatic ? "Scheduled" : "On demand"}</span></summary>
      <div class="research-run-scope" aria-label="Brief scope and spending"><span>Scope <b>${esc(a.symbol)} · collected sources</b></span><span>Model <b>${esc(info.preferences.model)}</b></span><span>Maximum per run <b>${usd(info.preferences.runLimit)}</b></span><span>Available this month <b>${usd(Math.max(0, info.preferences.monthlyLimit - info.spending.spent - info.spending.held))}</b></span></div><section class="research-actions"><div class="research-controls"><label class="automation-control"><span>Auto brief</span><select id="research-schedule" aria-label="Automatic research frequency"><option value="0" ${!a.automatic ? "selected" : ""}>Off</option>${[
        [6, "Every 6 hours"],
        [24, "Daily"],
        [168, "Weekly"],
      ]
        .map(
          ([h, l]) =>
            `<option value="${h}" ${a.automatic && a.interval_hours === h ? "selected" : ""}>${l}</option>`,
        )
        .join(
          "",
        )}</select></label>${briefIssue && !pending ? `<button class="secondary" data-brief-settings>AI & spending settings ${icon("arrow")}</button>` : `<button class="primary" data-run ${pending ? "disabled" : ""}>${icon("sparkles")}${pending ? (pending.status === "running" ? "Researching…" : "Queued…") : "Run brief"}</button>`}</div></section>${briefIssue ? `<p class="research-brief-issue" role="status">${esc(briefIssue)}</p>` : ""}${a.automatic ? `<div class="automation-note small">${info.preferences.enabled ? "Next automatic brief: " + esc(when(a.next_run)) : "Automation paused · enable AI in settings"}</div>` : ""}${pending ? `<div class="job-progress" role="status"><i></i><span>${pending.status === "running" ? "Researching…" : "Queued"}</span>${pending.status === "queued" ? `<button class="link" data-cancel-job="${esc(pending.id)}">Cancel</button>` : ""}</div>` : ""}</details>${
        history.length
          ? `<details class="run-history"><summary class="disclosure-summary">Research history · ${history.length}</summary>${history
              .slice(0, 20)
              .map(
                (j) =>
                  `<button class="run-row" data-job="${esc(j.id)}"><span>${esc(j.kind)}<small>${esc(when(j.created_at))}</small></span><span>${esc(j.status)} ${icon("arrow")}</span></button>`,
              )
              .join("")}</details>`
          : ""
      }`;
  }
  function updateScenario(data) {
    if (!live() || data.symbol !== memory.symbol) return;
    sets = sets.map((item) => (item.id === data.id ? data : item));
    render();
  }
  function scenarios() {
    return scenarioTimeline(sets, memory, {
      loading: active() && evidenceSymbol !== memory.symbol,
      failed: scenarioIssue,
      next: scenarioCursor,
      expanded: new Map(
        [...root.querySelectorAll(".timeline-entry")].map((panel) => [
          panel.dataset.scenarioSet,
          panel
            .querySelector("[data-toggle-thesis]")
            ?.getAttribute("aria-expanded") === "true",
        ]),
      ),
    });
  }
  function mountScenarioFullscreens() {
    for (const panel of root.querySelectorAll(".live-scenario")) {
      const retained = scenarioFullscreens.find(
        (entry) => entry.panel === panel,
      );
      if (!panel.querySelector(":scope > .scenario-fs-canvas")) {
        const canvas = document.createElement("div"),
          layout = document.createElement("div"),
          metadata = panel.querySelector(".scenario-set-meta");
        canvas.className = "scenario-fs-canvas";
        layout.className = "scenario-fs-layout";
        for (const child of [...panel.children])
          if (
            child !== metadata &&
            !child.classList.contains("chart-fs-header")
          )
            layout.append(child);
        canvas.append(layout);
        panel.append(canvas);
      }
      panel.style.setProperty(
        "--scenario-fs-branches",
        String(Math.max(1, panel.querySelectorAll(".scenario-node").length)),
      );
      if (retained) {
        retained.fullscreen.refresh();
        continue;
      }
      const fullscreen = mountChartFullscreen(panel, {
        label: () => {
          const scenario = sets.find(
            (set) => set.id === panel.dataset.scenarioSet,
          );
          return `${scenario?.symbol || memory.symbol} · ${scenario?.title || "Scenarios"}`;
        },
        buttonHost: () => panel.querySelector(".scenario-set-tools"),
        native: true,
      });
      panel.addEventListener(
        "click",
        (event) => {
          if (event.target.closest("a[href]")) fullscreen.close();
        },
        true,
      );
      scenarioFullscreens.push({ panel, fullscreen });
    }
  }
  function render() {
    if (!live()) return;
    reorder?.destroy();
    reorder = null;
    const openBranches = [
      ...root.querySelectorAll(".timeline-details[open]"),
    ].map((node) => [
      node.closest("[data-scenario-set]").dataset.scenarioSet,
      node.closest("[data-scenario-key]").dataset.scenarioKey,
    ]);
    const retainedScenario =
      memory.tab === "scenarios"
        ? scenarioFullscreens.find(
            (entry) =>
              entry.fullscreen.isActive() &&
              sets.some(
                (set) =>
                  set.branches?.length &&
                  set.id === entry.panel.dataset.scenarioSet &&
                  (!memory.symbol || set.symbol === memory.symbol),
              ),
          )
        : null;
    const scenarioViewport = retainedScenario
      ? {
          top:
            retainedScenario.panel.querySelector(".scenario-fs-canvas")
              ?.scrollTop || 0,
          left:
            retainedScenario.panel.querySelector(".scenario-fs-canvas")
              ?.scrollLeft || 0,
          details: [
            ...retainedScenario.panel.querySelectorAll(".scenario-node"),
          ].map((node) => ({
            key: node.dataset.scenarioKey,
            open: [...node.querySelectorAll("details")].map(
              (details) => details.open,
            ),
          })),
          eventsOpen: !!retainedScenario.panel.querySelector(
            ".timeline-contents > details[open]",
          ),
        }
      : null;
    const contextAsset = ["research", "strategies", "scenarios"].includes(
      memory.tab,
    )
      ? active()
      : null;
    const retainedContext =
      contextAsset?.symbol === contextSymbol
        ? root.querySelector("[data-research-context]")
        : null;
    if (!retainedContext) {
      contextDock?.destroy();
      contextDock = null;
      contextSymbol = null;
    }
    const retainedChart =
      choice() === "chart" && chartSymbol === memory.symbol
        ? root.querySelector("#research-chart")
        : null;
    const previousPanel =
      root.dataset.renderedSymbol === memory.symbol
        ? root.querySelector(".source-panel")
        : null;
    const retainedMonitor =
      choice() === "research" && root.dataset.renderedSymbol === memory.symbol
        ? root.querySelector("#source-monitor")
        : null;
    const focusedChartField =
      retainedChart?.contains(document.activeElement) ||
      retainedMonitor?.contains(document.activeElement)
        ? document.activeElement
        : null;
    destroyChildren(!!retainedChart, retainedScenario, !!retainedMonitor);
    const selectedView = choice();
    root.dataset.researchView = selectedView;
    const asset = active();
    const keepShell = root.querySelector("#intelligence-content");
    const picker = root.querySelector(".research-picker");
    const markup = `${researchHeading(asset, picker?.hidden === false)}
      ${keepShell ? "" : pickerMarkup() + researchTabs(selectedView, heatmapURL())}
      <div id="intelligence-content">${memory.tab === "scenarios" ? scenarios() : memory.tab === "strategies" && asset ? '<div id="strategy-workspace"></div>' : research()}</div>
      <div class="intelligence-footer"><button class="link" data-export-research>Export my research ${icon("download")}</button></div>`;
    if (keepShell) {
      const template = document.createElement("template");
      template.innerHTML = markup;
      const content = template.content.querySelector("#intelligence-content");
      if (
        selectedView === "research" &&
        root.dataset.renderedTab !== selectedView
      )
        content.classList.add("evidence-enter");
      keepShell.replaceWith(content);
      const heading = root.querySelector(".research-heading");
      const nextHeading = template.content.querySelector(".research-heading");
      if (!heading.isEqualNode(nextHeading)) heading.replaceWith(nextHeading);
      root
        .querySelectorAll(".intelligence-tabs [data-tab]")
        .forEach((button) => {
          button.setAttribute(
            "aria-current",
            button.dataset.tab === selectedView ? "page" : "false",
          );
        });
      patchAssetChips();
      if (root.dataset.renderedSymbol !== (memory.symbol || "")) {
        resetSearch();
        if (!asset) picker.hidden = false;
      }
    } else {
      root.innerHTML = markup;
      root.querySelector(".research-picker").onkeydown = (event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        if (root.querySelector("#research-search").value) {
          event.preventDefault();
          resetSearch();
          root.querySelector("#research-search").focus();
        } else setPickerOpen(false, true);
      };
    }
    if (contextAsset) {
      const dock = retainedContext || document.createElement("nav");
      dock.setAttribute("data-research-context", "");
      root.querySelector("#intelligence-content").append(dock);
      if (!retainedContext)
        contextDock = mountAssetContextDock(dock, contextAsset);
      contextSymbol = contextAsset.symbol;
    }
    renderedAssets = JSON.stringify(assets);
    renderedWatchlists = watchlistSignature();
    writeContext("explore", routeValues(), {
      replace: !root.dataset.renderedTab,
    });
    root.dataset.renderedTab = selectedView;
    root.dataset.renderedSymbol = memory.symbol || "";
    bindWatchlistSelect();
    if (memory.tab === "strategies" && active())
      strategies = mountStrategies(root.querySelector("#strategy-workspace"), {
        symbol: memory.symbol,
        currency: "EUR",
        initial: memory.comparison,
        onSelection: (comparison) => {
          memory.comparison = comparison;
          writeContext("explore", routeValues(), { replace: true });
        },
        ownerId: model.currentUser.id || model.currentUser.username,
      });
    if (choice() === "chart" && active()) {
      if (retainedChart) {
        root.querySelector("#research-chart").replaceWith(retainedChart);
        chart.refreshFullscreen?.();
        focusedChartField?.focus({ preventScroll: true });
      } else {
        chart = mountAnalysisChart(
          root.querySelector("#research-chart"),
          active(),
          {
            ownerId: model.currentUser.id || model.currentUser.username,
            onContextChange: () => aiAnalysis?.updateContext(),
            onAISelect: (eventKey) => aiAnalysis?.setSelection(eventKey),
            onAITree: () => aiAnalysis?.openScenario(),
          },
        );
        chartSymbol = memory.symbol;
        const aiRoot = document.createElement("section");
        aiRoot.className = "ai-analysis";
        const aiBody = document.createElement("aside");
        aiBody.className = "ai-analysis-detail";
        aiBody.hidden = true;
        aiBody.setAttribute("aria-label", "AI chart evidence and scenarios");
        root.querySelector(".ta-caption").after(aiRoot);
        root.querySelector("#research-chart").append(aiBody);
        aiAnalysis = mountAIAnalysis(aiRoot, {
          asset: active(),
          bodyRoot: aiBody,
          getChartContext: () =>
            chart?.getContext() || { range: "1y", currency: "EUR" },
          onLayer: (layer) => chart?.setAILayer(layer),
          initialJobId: memory.aiJobId,
          initialEventKey: memory.aiEventKey,
          onSettings: () => go("#/settings?section=ai"),
          onComplete: () => {
            if (live())
              root.querySelector(".ta-heading")?.scrollIntoView({
                block: "start",
                behavior: scrollBehavior(),
              });
          },
          onScenario: async ({ setId, eventKey, jobId }) => {
            const selectedSymbol = memory.symbol,
              operation = ++navigationEpoch;
            try {
              const [response, selectedSet] = await Promise.all([
                readSets(),
                request("/api/scenarios/" + encodeURIComponent(setId)),
              ]);
              if (
                !live() ||
                operation !== navigationEpoch ||
                memory.tab !== "research" ||
                memory.symbol !== selectedSymbol
              )
                return;
              sets = [
                selectedSet,
                ...response.sets.filter((s) => s.id !== setId),
              ];
              memory.focusSetId = setId;
              memory.aiEventKey = eventKey;
              memory.aiJobId = jobId;
              memory.tab = "scenarios";
              render();
              root
                .querySelector(`[data-scenario-set="${CSS.escape(setId)}"]`)
                ?.scrollIntoView({
                  block: "start",
                  behavior: scrollBehavior(),
                });
            } catch (e) {
              toast(e.message);
            }
          },
        });
      }
    }
    if (choice() === "research" && active()) {
      bindSourcePanel(root.querySelector(".source-panel"), previousPanel);
      if (retainedMonitor)
        root.querySelector("#source-monitor").replaceWith(retainedMonitor);
      else {
        const monitoredSymbol = memory.symbol;
        sourceMonitor = mountSourceMonitor(
          root.querySelector("#source-monitor"),
          {
            asset: active(),
            initialData: sourceSnapshot,
            initialJobId: memory.monitorJobId,
            initialChange: memory.monitorChange ?? null,
            onSettings: () => go("#/settings?section=ai"),
            onTree: openSourceTree,
            onVerify: async ({
              setId,
              eventKey,
              suggestion,
              sources: evidenceSources,
            }) => {
              const operation = ++navigationEpoch;
              try {
                const selectedSet = await request(
                  "/api/scenarios/" + encodeURIComponent(setId),
                );
                if (
                  !live() ||
                  operation !== navigationEpoch ||
                  memory.symbol !== monitoredSymbol
                )
                  return;
                await verify(
                  setId,
                  eventKey,
                  suggestion,
                  evidenceSources,
                  selectedSet,
                );
              } catch (e) {
                if (live()) toast(e.message);
              }
            },
            onSignals: (connections) => {
              if (live() && memory.symbol === monitoredSymbol)
                sourceConnections = connections;
            },
            onUpdate: (detail) => {
              if (
                !live() ||
                memory.symbol !== monitoredSymbol ||
                detail?.status !== "completed"
              )
                return;
              if (
                !sourceSignals ||
                sourceSignals.symbol !== monitoredSymbol ||
                detail.createdAt >= sourceSignals.createdAt
              )
                sourceSignals = detail;
            },
          },
        );
      }
      focusedChartField?.focus({ preventScroll: true });
    }
    if (memory.tab === "scenarios") {
      if (retainedScenario) {
        const replacement = root.querySelector(
          `[data-scenario-set="${CSS.escape(retainedScenario.panel.dataset.scenarioSet)}"]`,
        );
        retainedScenario.panel.classList.toggle(
          "is-focused",
          replacement.classList.contains("is-focused"),
        );
        retainedScenario.panel.replaceChildren(...replacement.childNodes);
        replacement.replaceWith(retainedScenario.panel);
      }
      for (const [id, key] of openBranches) {
        const node = root.querySelector(
          `[data-scenario-set="${CSS.escape(id)}"] [data-scenario-key="${CSS.escape(key)}"] .timeline-details`,
        );
        if (node) node.open = true;
      }
      attachSourceSignals();
      mountScenarioFullscreens();
      if (retainedScenario && scenarioViewport) {
        const panel = retainedScenario.panel,
          canvas = panel.querySelector(".scenario-fs-canvas");
        for (const saved of scenarioViewport.details) {
          const node = panel.querySelector(
            `[data-scenario-key="${CSS.escape(saved.key)}"]`,
          );
          node?.querySelectorAll("details").forEach((details, index) => {
            details.open = saved.open[index] || false;
          });
        }
        const events = panel.querySelector(".timeline-contents > details");
        if (events) events.open = scenarioViewport.eventsOpen;
        canvas.scrollTop = scenarioViewport.top;
        canvas.scrollLeft = scenarioViewport.left;
      }
    }
    associateLabels(root);
    bindLogos();
    mountAssetReorder();
    const tabs = root.querySelector(".intelligence-tabs"),
      selectedTab = tabs.querySelector('[aria-current="page"]');
    if (selectedTab && !keepShell)
      tabs.scrollLeft = Math.max(
        0,
        selectedTab.offsetLeft - tabs.offsetLeft - 16,
      );
    const input = root.querySelector("#research-search");
    if (input)
      input.oninput = () => {
        clearTimeout(searchTimer);
        const epoch = ++searchEpoch,
          q = input.value.trim();
        const list = root.querySelector("#research-search-results");
        if (q.length < 2) {
          list.innerHTML = "";
          return;
        }
        searchTimer = setTimeout(async () => {
          try {
            const r = await request(
              "/api/search?" + new URLSearchParams({ q }),
            );
            if (!live() || epoch !== searchEpoch || !list.isConnected) return;
            list.innerHTML =
              r.results
                .slice(0, 8)
                .map(
                  (a) =>
                    `<button data-add-asset="${esc(a.symbol)}" data-name="${esc(a.name)}" data-asset-type="${esc(a.assetType || "EQUITY")}" data-isin="${esc(a.isin || "")}">${monogram(a)}<span><b>${esc(a.symbol)}</b><small>${esc(a.name)}</small></span></button>`,
                )
                .join("") || '<p class="small">No matching assets.</p>';
            bindLogos();
          } catch (e) {
            if (epoch === searchEpoch && list.isConnected)
              list.textContent = e.message;
          }
        }, 250);
      };
    const schedule = root.querySelector("#research-schedule");
    if (schedule)
      schedule.onchange = () =>
        action(schedule, async () => {
          const a = active(),
            hours = Number(schedule.value);
          await request(
            "/api/research/assets/" + encodeURIComponent(a.symbol),
            "PUT",
            { name: a.name, automatic: hours > 0, intervalHours: hours || 24 },
          );
          await load();
          toast(
            hours
              ? "Automatic research scheduled."
              : "Automatic research paused.",
          );
        });
  }
  async function openSourceTree({ setId, eventKey, jobId, changeIndex }) {
    if (jobId) {
      memory.monitorJobId = jobId;
      memory.monitorChange = changeIndex;
      writeContext("explore", routeValues(), { replace: true });
    }
    const selectedSymbol = memory.symbol,
      operation = ++navigationEpoch;
    try {
      const selectedSet = await latestScenario(setId);
      if (
        !live() ||
        operation !== navigationEpoch ||
        memory.symbol !== selectedSymbol
      )
        return;
      if (selectedSet.symbol !== selectedSymbol) return;
      sets = [
        selectedSet,
        ...sets.filter((s) => s.id !== selectedSet.id && s.id !== setId),
      ];
      memory.focusSetId = selectedSet.id;
      memory.aiEventKey = selectedSet.id === setId ? eventKey : null;
      memory.aiJobId = null;
      memory.tab = "scenarios";
      render();
      root
        .querySelector(`[data-scenario-set="${CSS.escape(selectedSet.id)}"]`)
        ?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
    } catch (e) {
      if (live()) toast(e.message);
    }
  }
  function attachSourceSignals() {
    const connections = sourceConnections.length
      ? sourceConnections
      : sourceSignals?.symbol === memory.symbol
        ? monitorMatches(sourceSignals).map((match) => ({
            ...match,
            jobId: sourceSignals.id,
            createdAt: sourceSignals.createdAt,
            title: sourceSignals.result?.changes?.[match.changeIndex]?.title,
          }))
        : [];
    for (const match of connections) {
      const node = root.querySelector(
        `[data-scenario-set="${CSS.escape(match.setId)}"] [data-scenario-key="${CSS.escape(match.eventKey)}"]`,
      );
      if (!node || !match.title) continue;
      let container = node.querySelector(".sm-branch-signals");
      if (!container) {
        container = document.createElement("div");
        container.className = "sm-branch-signals";
        node.append(container);
      }
      const row = document.createElement("div");
      row.className = "sm-branch-signal signal-" + match.signal;
      row.innerHTML = `<i></i><button data-monitor-open="${esc(match.jobId)}" data-monitor-change="${match.changeIndex}" title="${esc(when(match.createdAt))}"><small>AI · ${esc({ supports: "Supports", challenges: "Challenges", invalidates: "Invalidates", context: "Context" }[match.signal])}${match.createdAt ? " · " + esc(new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(match.createdAt)) : ""}</small>${esc(match.title)}</button>`;
      if (container.querySelectorAll(":scope > .sm-branch-signal").length < 2)
        container.append(row);
      else {
        let history = container.querySelector(".sm-branch-history");
        if (!history) {
          history = document.createElement("details");
          history.className = "sm-branch-history";
          history.innerHTML = "<summary></summary><div></div>";
          container.append(history);
        }
        history.querySelector("div").append(row);
        history.querySelector("summary").textContent =
          "Earlier signals · " +
          history.querySelectorAll(".sm-branch-signal").length;
      }
    }
  }
  async function verify(
    setId,
    eventKey,
    suggestion = null,
    evidenceSources = job?.sources || [],
    set = sets.find((s) => s.id === setId),
  ) {
    if (!set) throw Error("Scenario not found. Refresh the workspace.");
    const branch = set.branches.find(
        (b) =>
          eventKey === b.eventKey || eventKey === b.eventKey + "-invalidated",
      ),
      evidence = suggestion
        ? evidenceSources.find(
            (s) => suggestion.sourceIds.includes(s.id) && s.url,
          )
        : null;
    if (!branch)
      throw Error("This branch is unavailable. Refresh the workspace.");
    modal(
      `<span class="eyebrow">HUMAN VERIFICATION / ${esc(set.symbol)}</span><h2>${eventKey.endsWith("-invalidated") ? "Invalidate this branch" : "Verify this condition"}</h2><p class="sub">${esc(eventKey.endsWith("-invalidated") ? branch.invalidation : branch.condition)}</p>${suggestion ? `<p class="inline-notice">${esc(suggestion.rationale)}</p>` : ""}<form id="verify-event"><div class="field"><label for="event-title">What confirms it?</label><input id="event-title" name="title" maxlength="300" value="${esc(evidence?.title || "")}" required></div><div class="field"><label for="event-url">Evidence link · HTTPS</label><input id="event-url" name="url" type="url" maxlength="2000" value="${esc(evidence?.url || "")}" required></div><div class="field"><label for="event-when">When did it happen? · your local time</label><input id="event-when" name="occurred" type="datetime-local" required></div><label class="consent-line"><input name="verified" type="checkbox" required> I checked the event occurrence time and this evidence against the exact condition.</label><button class="primary">${eventKey.endsWith("-invalidated") ? "Record invalidation" : "Record verification"}</button></form>`,
    );
    document.querySelector("#verify-event").onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      action(
        f.querySelector('button[type="submit"],button:not([type])'),
        async () => {
          const updated = await request(
            "/api/scenarios/" + setId + "/events",
            "POST",
            {
              eventKey,
              title: f.elements.namedItem("title").value,
              url: f.elements.namedItem("url").value,
              occurredAt: new Date(
                f.elements.namedItem("occurred").value,
              ).getTime(),
              verified: f.elements.namedItem("verified").checked,
            },
          );
          close();
          updateScenario(updated);
          toast(
            eventKey.endsWith("-invalidated")
              ? "Invalidation recorded."
              : "Condition verified and recorded.",
          );
        },
      );
    };
  }
  async function switchWatchlist(id) {
    if (!canLeave()) {
      render();
      return;
    }
    await withMembershipChange(async () => {
      await request("/api/watchlists/selection", "PUT", { id }, { ownerId });
      if (!live()) return;
      navigationEpoch++;
      assetMutation++;
      orderRevision = 0;
      memory.watchlistId = id;
      clearAssetSelection(null);
      await load();
    });
  }
  root.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    if (b.hasAttribute("data-toggle-thesis")) {
      b.setAttribute(
        "aria-expanded",
        String(b.getAttribute("aria-expanded") !== "true"),
      );
      return;
    }
    if (b.dataset.olderScenarios) {
      const current = navigationEpoch;
      action(b, async () => {
        const response = await readSets(b.dataset.olderScenarios);
        if (!live() || current !== navigationEpoch || !b.isConnected) return;
        const earlier = response.sets.filter(
          (s) => !sets.some((entry) => entry.id === s.id),
        );
        sets = sets.concat(earlier);
        render();
        if (earlier[0])
          root
            .querySelector(
              `[data-scenario-set="${CSS.escape(earlier[0].id)}"] [data-toggle-thesis]`,
            )
            ?.focus();
      });
      return;
    }
    if (b.hasAttribute("data-retry-timeline")) {
      action(b, async () => {
        await loadAsset();
        if (live()) render();
      });
      return;
    }
    if (
      b.hasAttribute("data-watchlist-create") ||
      b.hasAttribute("data-watchlist-manage")
    ) {
      editWatchlists({
        selectedId: memory.watchlistId,
        create: b.hasAttribute("data-watchlist-create"),
        onChange: switchWatchlist,
        ownerId,
      }).catch((e) => toast(e.message));
      return;
    }
    if (b.matches(".research-switcher")) {
      const open = b.getAttribute("aria-expanded") !== "true";
      setPickerOpen(open);
      if (open && (e.detail === 0 || matchMedia("(pointer: fine)").matches))
        root.querySelector("#research-search").focus({ preventScroll: true });
      return;
    }
    if (b.dataset.tab) {
      if (b.dataset.tab !== choice() && !canLeave()) return;
      setPickerOpen(false);
      if (b.dataset.tab === choice()) {
        b.focus({ preventScroll: true });
        return;
      }
      navigationEpoch++;
      memory.tab = b.dataset.tab === "chart" ? "research" : b.dataset.tab;
      memory.view = b.dataset.tab === "chart" ? "chart" : "evidence";
      memory.aiEventKey =
        memory.aiJobId =
        memory.monitorJobId =
        memory.monitorChange =
        memory.focusSetId =
        memory.jobId =
          null;
      render();
      if (needsEvidence() && active() && evidenceSymbol !== memory.symbol) {
        const operation = navigationEpoch;
        loadAsset()
          .then(() => {
            if (live() && navigationEpoch === operation) render();
          })
          .catch((error) => {
            if (live() && navigationEpoch === operation) toast(error.message);
          });
      }
      root
        .querySelector(`[data-tab="${CSS.escape(b.dataset.tab)}"]`)
        ?.focus({ preventScroll: true });
    }
    if (b.hasAttribute("data-focus-search")) {
      setPickerOpen(true);
      root.querySelector("#research-search").focus();
    }
    if (b.hasAttribute("data-research-order-retry")) {
      retryOrderSync().catch((error) => toast(error.message));
      return;
    }
    if (b.dataset.removeResearch) {
      removeResearchAsset(b.dataset.removeResearch);
      return;
    }
    if (b.dataset.addAsset)
      action(b, () =>
        withMembershipChange(async () => {
          const operation = ++navigationEpoch;
          await orderDrain;
          if (!live() || operation !== navigationEpoch) return;
          await request(
            "/api/research/assets/" + encodeURIComponent(b.dataset.addAsset),
            "PUT",
            {
              watchlistId: memory.watchlistId || undefined,
              name: b.dataset.name,
              assetType: b.dataset.assetType,
              isin: b.dataset.isin,
              automatic: !!assets.find((a) => a.symbol === b.dataset.addAsset)
                ?.automatic,
              intervalHours:
                assets.find((a) => a.symbol === b.dataset.addAsset)
                  ?.interval_hours || 24,
            },
          );
          hiddenAssets.delete(b.dataset.addAsset);
          assetMutation++;
          if (!live() || operation !== navigationEpoch) return;
          memory.symbol = b.dataset.addAsset;
          memory.jobId = null;
          memory.aiJobId = null;
          memory.aiEventKey = null;
          memory.monitorJobId = null;
          memory.monitorChange = null;
          await load();
          if (live() && operation === navigationEpoch)
            setPickerOpen(false, true);
        }),
      );
    if (b.dataset.researchAsset)
      action(b, async () => {
        if (b.dataset.researchAsset === memory.symbol && !assetLoads) {
          setPickerOpen(false, true);
          return;
        }
        const operation = ++navigationEpoch;
        const previousSymbol = chartSymbol || root.dataset.renderedSymbol;
        const previousData = {
          sources,
          coverage,
          collection,
          job,
          sourceSignals,
          sourceSnapshot,
          sourceConnections,
        };
        const content = root.querySelector("#intelligence-content");
        content.inert = true;
        content.setAttribute("aria-busy", "true");
        memory.focusSetId = null;
        memory.symbol = b.dataset.researchAsset;
        memory.jobId = null;
        memory.aiJobId = null;
        memory.aiEventKey = null;
        memory.monitorJobId = null;
        memory.monitorChange = null;
        coverage = [];
        sources = [];
        collection = job = sourceSignals = sourceSnapshot = null;
        sourceConnections = [];
        try {
          await loadAsset();
          if (live() && operation === navigationEpoch) {
            render();
            setPickerOpen(false, true);
          }
        } catch (error) {
          if (live() && operation === navigationEpoch) {
            memory.symbol = previousSymbol;
            ({
              sources,
              coverage,
              collection,
              job,
              sourceSignals,
              sourceSnapshot,
              sourceConnections,
            } = previousData);
          }
          throw error;
        } finally {
          if (live() && operation === navigationEpoch && content.isConnected) {
            content.inert = false;
            content.removeAttribute("aria-busy");
          }
        }
      });
    if (b.hasAttribute("data-brief-settings")) go("#/settings?section=ai");
    if (b.hasAttribute("data-return-evidence")) {
      memory.tab = "research";
      memory.view = "evidence";
      render();
      root
        .querySelector("#source-monitor")
        ?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
    }
    if (b.hasAttribute("data-retry-sources")) action(b, refreshSources);
    if (b.hasAttribute("data-collect"))
      action(b, async () => {
        if (assetLoads) return;
        const selected = memory.symbol,
          operation = navigationEpoch;
        await request(
          "/api/research/collect",
          "POST",
          { symbol: selected },
          { timeout: 45000 },
        );
        if (
          !live() ||
          memory.symbol !== selected ||
          operation !== navigationEpoch ||
          memory.tab !== "research"
        )
          return;
        await refreshSources();
      });
    if (b.hasAttribute("data-run"))
      action(b, async () => {
        const r = await request("/api/research/jobs", "POST", {
          symbol: memory.symbol,
          requestKey: crypto.randomUUID(),
        });
        memory.jobId = r.id;
        await load();
        toast("Research queued.");
      });
    if (b.dataset.job)
      action(b, async () => {
        const operation = ++navigationEpoch;
        const detail = await request("/api/research/jobs/" + b.dataset.job);
        if (
          !live() ||
          operation !== navigationEpoch ||
          detail.symbol !== memory.symbol
        )
          return;
        memory.jobId = detail.id;
        memory.view = "evidence";
        job = detail;
        render();
        const result = root.querySelector(
          ".brief-panel, #intelligence-content > .research-empty",
        );
        result?.focus({ preventScroll: true });
        result?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
      });
    if (b.dataset.cancelJob)
      action(b, async () => {
        await request("/api/research/jobs/" + b.dataset.cancelJob, "DELETE");
        await load();
      });
    if (b.hasAttribute("data-add-source")) {
      modal(
        '<span class="eyebrow">PRIVATE EVIDENCE</span><h2>Add a source.</h2><form id="add-research-source"><div class="field"><label for="source-title">Title</label><input id="source-title" name="title" maxlength="300" required></div><div class="field"><label for="source-url">Source link · optional</label><input id="source-url" name="url" type="url" placeholder="https://…" maxlength="2000"></div><div class="field"><label for="source-content">Source text / your notes</label><textarea id="source-content" name="content" maxlength="15000" rows="8" required></textarea></div><button class="primary">Save private source</button></form>',
      );
      document.querySelector("#add-research-source").onsubmit = (e) => {
        e.preventDefault();
        const f = e.target;
        action(
          f.querySelector('button[type="submit"],button:not([type])'),
          async () => {
            await request("/api/research/sources", "POST", {
              symbol: memory.symbol,
              title: f.elements.namedItem("title").value,
              url: f.elements.namedItem("url").value,
              content: f.elements.namedItem("content").value,
            });
            close();
            await loadAsset();
            render();
          },
        );
      };
    }
    if (b.dataset.deleteSource)
      action(b, async () => {
        await request(
          "/api/research/sources/" + b.dataset.deleteSource,
          "DELETE",
        );
        await loadAsset();
        render();
      });
    if (b.dataset.reviseSet)
      editPrivateScenario(
        sets.find((s) => s.id === b.dataset.reviseSet),
        async (id) => {
          sets = (await readSets()).sets;
          memory.focusSetId = id;
          render();
          root
            .querySelector(`[data-scenario-set="${CSS.escape(id)}"]`)
            ?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
          toast("Private revision saved.");
        },
      );
    if (b.dataset.aiChart) {
      go(
        workspaceURL("explore", {
          symbol: b.dataset.aiSymbol,
          view: "chart",
          analysis: b.dataset.aiChart,
          branch: b.dataset.eventKey,
        }),
      );
      return;
    }
    if (b.dataset.monitorOpen) {
      navigationEpoch++;
      memory.monitorJobId = b.dataset.monitorOpen;
      memory.monitorChange = Number(b.dataset.monitorChange);
      memory.view = "evidence";
      memory.tab = "research";
      render();
      root
        .querySelector("#source-monitor")
        ?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
    }
    if (b.dataset.checkSet)
      action(b, async () => {
        const updated = await request(
          "/api/scenarios/" + b.dataset.checkSet + "/check",
          "POST",
          {},
        );
        updateScenario(updated);
      });
    if (b.dataset.verify)
      verify(b.dataset.verify, b.dataset.key).catch((e) => toast(e.message));
    if (b.dataset.match !== undefined) {
      const m = job.result.eventMatches[Number(b.dataset.match)];
      verify(m.setId, m.eventKey, m).catch((e) => toast(e.message));
    }
    if (b.dataset.retract)
      action(b, async () => {
        await request(
          "/api/scenarios/" + b.dataset.set + "/events/" + b.dataset.retract,
          "DELETE",
        );
        updateScenario(
          await request("/api/scenarios/" + encodeURIComponent(b.dataset.set)),
        );
      });
    if (b.hasAttribute("data-apply-map") && model.currentUser.author && job) {
      model.pendingMap = job;
      go(workspaceURL("studio", { draft: job.article?.id }));
    }
    if (b.hasAttribute("data-export-research"))
      action(b, async () =>
        download(
          await request("/api/research/export"),
          "reentry-private-research.json",
        ),
      );
    if (b.hasAttribute("data-retry-intelligence"))
      action(b, () => load().catch(showLoadError));
  };
  function showLoadError(e) {
    if (live()) {
      root.innerHTML = empty(
        "Research is temporarily unavailable.",
        e.message,
        '<button class="secondary" data-retry-intelligence>Retry</button>',
      );
      ready();
    }
  }
  load(initialPage).catch(showLoadError);
  sourcePoll = setInterval(async () => {
    if (
      !live() ||
      document.hidden ||
      choice() !== "research" ||
      !active() ||
      sourceRequest ||
      assetLoads ||
      Date.now() < nextSourceCheck
    )
      return;
    nextSourceCheck = Date.now() + 60000;
    try {
      await refreshSources();
    } catch {
      /* Retain cached evidence until the next check. */
    }
  }, 5000);
  poll = setInterval(async () => {
    if (
      !live() ||
      document.hidden ||
      choice() !== "research" ||
      !jobs.some((j) => ["queued", "running"].includes(j.status))
    )
      return;
    const operation = navigationEpoch,
      selectedSymbol = memory.symbol;
    try {
      const previous = JSON.stringify(jobs);
      const nextJobs = (await request("/api/research/jobs")).jobs.filter((j) =>
        ["research", "map-article"].includes(j.kind),
      );
      if (
        !live() ||
        navigationEpoch !== operation ||
        memory.symbol !== selectedSymbol ||
        choice() !== "research"
      )
        return;
      jobs = nextJobs;
      if (
        previous !== JSON.stringify(jobs) &&
        !root.querySelector("#research-search")?.value
      ) {
        await loadAsset();
        if (
          choice() === "research" &&
          live() &&
          navigationEpoch === operation &&
          memory.symbol === selectedSymbol
        ) {
          const nextInfo = await request("/api/intelligence");
          if (
            !live() ||
            navigationEpoch !== operation ||
            memory.symbol !== selectedSymbol ||
            choice() !== "research"
          )
            return;
          info = nextInfo;
          render();
        }
      }
    } catch {
      /* A failed poll leaves the last known state visible. */
    }
  }, 5000);
  return {
    canLeave,
    async watchlistsChanged() {
      const currentAsset = active();
      if (currentAsset) {
        hiddenAssets.delete(currentAsset.symbol);
        contextualAsset = { ...currentAsset, contextual: true };
      }
      await refreshAssetList();
    },
    async flushPendingOrder() {
      await orderDrain;
      return !orderSaving && !pendingOrder && !orderUnsynced;
    },
    destroy() {
      contextDock?.destroy();
      alive = false;
      reorder?.destroy();
      reorder = null;
      clearTimeout(orderStatusTimer);
      window.removeEventListener("reentry:research-order-saved", onOrderSaved);
      if (!orderSaving && !pendingOrder)
        window.removeEventListener("beforeunload", warnOrderUnload);
      clearInterval(poll);
      clearInterval(sourcePoll);
      sourceGeneration++;
      loadGeneration++;
      assetListGeneration++;
      window.removeEventListener(
        "reentry:research-asset-restored",
        onResearchAssetRestored,
      );
      sourceRequest?.abort();
      clearTimeout(searchTimer);
      destroyChildren();
      root.onclick = null;
    },
  };
}
