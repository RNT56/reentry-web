import { listingForAction } from "../features/watchlists/asset-actions.js";
import { chooseWatchlists } from "../features/watchlists/controls.js";
import { disclosureQuery } from "../features/politics/loading.js";
import {
  readResearchOverview,
  initialEvidence,
  readAISettings,
  readStudioIndex,
} from "../features/intelligence/page-data.js";
import { applyQuotes, refreshQuotes } from "../features/portfolio/quotes.js";
import {
  holdingView,
  portfolioMetrics,
  pricingStatus,
  taxSummary,
} from "../features/portfolio/view.js";
import {
  holdingValuation,
  portfolioSummary,
  dailyLabel,
  dailyTone,
  plannerQuote,
} from "../features/portfolio/valuation.js";
import {
  installMotion,
  setAnimatedText,
  moveNavigationSelection,
  scrollBehavior,
} from "../shared/motion.js";
import { mountReorder } from "../shared/reorder.js";
import { installControls } from "../shared/controls.js";
import { installArticleMedia } from "../shared/article-media-runtime.js";
import { installTooltips } from "../shared/tooltips.js";
import { installCommandPalette } from "../shared/command-palette.js";
import { prepareDestination, loadRoute } from "./route-modules.js";
import { createSaveQueue } from "../shared/save-queue.js";
import {
  initialRoute,
  parseRoute,
  routeURL,
  routeParams,
  workspaceURL,
  workspaceLabel,
  applyAssetRoute,
} from "./router.js";
import { readJournalPage } from "../features/journal/page-data.js";
import {
  journalLanguage,
  preferredJournalLanguage,
} from "../features/journal/language.js";
import { createWorkspaceModel } from "./model.js";
import { retryScreen } from "../shared/auth-screen.js";
import { workspaceView, positionHeatLink } from "./view.js";
import { emptyPortfolio } from "../domain/portfolio.js";
import { qty, basis } from "../domain/portfolio.js";
import { validatePortfolio as validate } from "../domain/portfolio-validation.js";
import { $, esc, today, money } from "../shared/format.js";
import { preloadWorldAtlas } from "../shared/globe-skeleton.js";
import {
  modal,
  close,
  dismissToast,
  toast,
  associateLabels,
  bindLogos,
} from "../shared/ui.js";
import { request } from "../shared/http.js";
import {
  setChartWorkspaceOwner,
  flushChartAutosaves,
} from "../features/charts/chart-sync.js";
import { createPurchases } from "../features/portfolio/purchases.js";
import { createActivity } from "../features/activity/controller.js";
import { createSettings } from "../features/settings/controller.js";
export function startWorkspace(boot) {
  // Route content mounts asynchronously, so the workspace restores its own position.
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  installControls();
  installArticleMedia();
  installTooltips();
  installMotion();
  const model = createWorkspaceModel();
  installCommandPalette({
    getModel: () => model,
    onNavigate: (href) => go(href),
  });
  const current = () =>
    model.state.holdings.find((h) => h.id === model.selected) ||
    model.state.holdings[0];
  let planner;
  const update = () => planner?.update();
  const destroyPlannerFullscreen = () => planner?.destroyFullscreen();
  const { purchase, manage, demo } = createPurchases(model, {
    save,
    render,
    refresh,
    current,
    portfolioChanged: () => secondary?.portfolioChanged?.(),
    showUpdatedPortfolio: (selected) =>
      go(routeURL("portfolio", selected), { holdingsChanged: true }),
  });
  const { record, rebuy, activity, saleQuote } = createActivity(model, {
    save,
    render,
    current,
    getResult: () => planner.getResult(),
    navigate,
  });
  const { settings, bindSettings, method, updateSaveStatus } = createSettings(
    model,
    {
      save,
      render,
      logout,
      getSync: () => queue.status,
      flushSave: () => flushSave(),
      resolveSync,
    },
  );
  let priceChart = null,
    assetContext = null,
    riskStrip = null,
    buybackChart = null,
    holdingReorder = null,
    intelligence = null,
    researchModule = null,
    secondary = null,
    edition = 0,
    routeRead,
    syncTimer,
    restoreY = 0,
    activeHash = "",
    positionId = "",
    workspacePaths = {};
  const positions = new Map();
  // An intentional interaction takes priority over a delayed route restoration.
  for (const event of ["pointerdown", "keydown", "wheel", "touchmove"])
    window.addEventListener(
      event,
      () => {
        restoreY = 0;
      },
      {
        capture: true,
        passive: true,
      },
    );
  function canLeave() {
    return (
      intelligence?.canLeave() !== false && secondary?.canLeave?.() !== false
    );
  }
  function remember(hash) {
    activeHash = hash;
    if (!history.state?.reentryPosition)
      history.replaceState(
        { ...history.state, reentryPosition: crypto.randomUUID() },
        "",
      );
    positionId = history.state.reentryPosition;
    const { page } = parseRoute(hash);
    workspacePaths[page] = hash;
    try {
      sessionStorage.setItem("reentry:last:" + model.currentUser.id, hash);
    } catch {
      /* Private browsing. */
    }
  }
  function capturePosition() {
    if (
      !model.currentUser ||
      !positionId ||
      activeHash !== location.hash ||
      restoreY
    )
      return;
    const filing = routeParams(activeHash).get("filing");
    const row =
      filing &&
      document.querySelector(`[data-disclosure="${CSS.escape(filing)}"]`);
    const position = {
      reentryY: window.scrollY,
      rowTop: row ? row.getBoundingClientRect().top : null,
    };
    positions.set(positionId, position);
    if (positions.size > 1000) positions.delete(positions.keys().next().value);
    return position;
  }
  function savePosition() {
    const position = capturePosition();
    if (position) history.replaceState({ ...history.state, ...position }, "");
  }
  function savedPosition() {
    return positions.get(positionId)?.reentryY ?? history.state?.reentryY ?? 0;
  }
  let positionTimer;
  window.addEventListener(
    "scroll",
    () => {
      // Capture every scroll before a possible Back action, while bounding history writes.
      capturePosition();
      clearTimeout(positionTimer);
      positionTimer = setTimeout(savePosition, 120);
    },
    { passive: true },
  );
  window.addEventListener("pagehide", savePosition);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && model.currentUser && activeHash === location.hash)
      window.scrollTo({ top: savedPosition(), behavior: "instant" });
  });
  function writeContext(page, values, { replace = false } = {}) {
    if (!model.currentUser || page !== model.page) return;
    const url = workspaceURL(page, values);
    if (url !== location.hash) {
      savePosition();
      if (replace) history.replaceState(history.state, "", url);
      else
        history.pushState(
          {
            ...history.state,
            reentryY: window.scrollY,
            reentryPosition: crypto.randomUUID(),
          },
          "",
          url,
        );
    }
    remember(url);
  }
  function showRoute(url, { resume = false, holdingsChanged = false } = {}) {
    const before = model.page;
    dismissToast();
    const focusedTab = document.activeElement?.closest(
      "[data-workspace-tabs] a",
    );
    const oldSelection = document
      .querySelector(".nav-selection")
      ?.getBoundingClientRect();
    const { page, selected } = parseRoute(url);
    model.page = page;
    if (selected !== null) model.selected = selected;
    applyAssetRoute(model, url);
    remember(url);
    const withinPortfolio = before === "portfolio" && page === "portfolio";
    restoreY = resume ? savedPosition() : 0;
    render({ assetSwitch: withinPortfolio && !holdingsChanged });
    if (before !== page)
      moveNavigationSelection(
        oldSelection,
        document.querySelector(".nav-selection"),
      );
    if (withinPortfolio && !routeParams(url).has("price")) {
      // Keep rail scroll independent of the page. A new holding or estimate
      // starts at its header even if the previous chart was scrolled away.
      if (resume || $(".planner")?.getBoundingClientRect().top < 0)
        window.scrollTo({ top: restoreY, behavior: "instant" });
    }
    if (!withinPortfolio) {
      if (!focusedTab?.isConnected)
        document
          .querySelector("#workspace-content")
          ?.focus({ preventScroll: true });
      window.scrollTo({
        top: restoreY,
        behavior: "instant",
      });
    }
  }
  function go(url, { holdingsChanged = false } = {}) {
    if (!canLeave()) return;
    if (url === activeHash) {
      if (holdingsChanged) render();
      return;
    }
    savePosition();
    const fromRecord =
      model.page === "politics" && routeParams(activeHash).has("filing")
        ? {
            hash: activeHash,
            y: window.scrollY,
            rowTop: history.state?.rowTop,
            filingFocus: history.state?.filingFocus,
          }
        : history.state?.fromRecord;
    const destination = parseRoute(url).page;
    const returningFromSettings =
      model.page === "settings" && url === history.state?.settingsFrom;
    let nextState = null;
    if (destination === "politics" && fromRecord) {
      // A fresh visit to the full feed ends the drill-down from a filing.
      const params = routeParams(url);
      if (params.get("member") || params.get("symbol") || params.get("ticker"))
        nextState = { fromRecord };
    }
    if (destination === "settings") {
      nextState =
        model.page === "settings"
          ? {
              settingsFrom: history.state?.settingsFrom,
              settingsOrigin: history.state?.settingsOrigin,
            }
          : { settingsFrom: activeHash, settingsOrigin: history.state };
    }
    if (returningFromSettings) nextState = history.state.settingsOrigin;
    history.pushState(
      { ...nextState, reentryPosition: crypto.randomUUID() },
      "",
      url,
    );
    showRoute(url, { resume: returningFromSettings, holdingsChanged });
  }
  document.addEventListener("click", (event) => {
    if (
      event.defaultPrevented ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link = event.target.closest('a[href^="#/"],a.workspace-skip');
    if (!link || !model.currentUser || link.target === "_blank") return;
    event.preventDefault();
    if (link.matches(".workspace-skip")) {
      document.querySelector("#workspace-content")?.focus();
      return;
    }
    // Tapping the current destination returns to its top without resetting
    // a selected asset, search or chart when reading further down the page.
    if (link.matches('.nav [aria-current="page"]') && window.scrollY > 8) {
      window.scrollTo({ top: 0, behavior: scrollBehavior() });
      return;
    }
    go(link.getAttribute("href"));
  });
  let hoverTimer;
  function warmLink(event) {
    clearTimeout(hoverTimer);
    const link = event.target.closest?.('a[href^="#/"]');
    if (!link || !model.currentUser || navigator.connection?.saveData) return;
    const url = link.getAttribute("href");
    if (url === activeHash) return;
    const warm = () => prepareDestination(url, model.currentUser);
    if (event.type === "pointerover") {
      if (event.pointerType === "mouse") hoverTimer = setTimeout(warm, 75);
    } else warm();
  }
  for (const event of ["pointerover", "focusin", "pointerdown"])
    document.addEventListener(event, warmLink, { passive: true });
  document.addEventListener("pointerout", () => clearTimeout(hoverTimer));
  const queue = createSaveQueue({
    write: (state, revision) =>
      request("/api/portfolio", "PUT", { state, revision }),
    onChange(status) {
      updateSaveStatus(status);
      syncLabel(
        status.saveProblem
          ? status.saveProblem.status === 409
            ? "Conflict · tap to resolve"
            : "Not saved · retry"
          : status.saving || status.pendingSave
            ? "Saving…"
            : "Synced",
      );
    },
  });
  const flushSave = () => queue.flush();
  window.addEventListener("beforeunload", (e) => {
    if (queue.status.pendingSave || queue.status.saving) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  window.addEventListener("online", flushSave);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) savePosition();
    if (
      model.currentUser &&
      queue.status.pendingSave &&
      navigator.onLine !== false
    )
      void flushSave();
  });
  window.addEventListener("hashchange", () => {
    if (!model.currentUser || activeHash === location.hash) return;
    if (!canLeave()) {
      history.pushState(null, "", activeHash);
      return;
    }
    showRoute(location.hash, { resume: true });
  });
  function navigate(page, selected = model.selected, values) {
    const url = values ? workspaceURL(page, values) : routeURL(page, selected);
    if (url === activeHash && canLeave()) render();
    else go(url);
  }
  function syncLabel(text) {
    clearTimeout(syncTimer);
    const b = $("#sync-status");
    if (b) {
      b.textContent = text;
      b.disabled = !queue.status.saveProblem;
      b.classList.toggle("sync-error", !!queue.status.saveProblem);
      if (text === "Synced")
        syncTimer = setTimeout(() => {
          if (b.isConnected) b.textContent = "";
        }, 1600);
    }
  }
  async function signedIn(user, newAccount = false, portfolio) {
    refreshEpoch++;
    model.busy = false;
    model.intelligence = null;
    dismissToast();
    model.currentUser = user;
    workspacePaths = {};
    model.capitolPeoplePosition = null;
    model.politics = null;
    model.macroSnapshot = null;
    model.pendingMap = null;
    setChartWorkspaceOwner(user.id || user.username);
    try {
      const p = portfolio || (await request("/api/portfolio"));
      model.state = validate(p.state);
      queue.reset(p.revision);
      model.scenario = {};
      model.quotes = {};
      model.selected = null;
      model.percent = 5;
      const start = initialRoute(user, newAccount);
      if (location.hash !== start) history.replaceState(null, "", start);
      Object.assign(model, parseRoute(start));
      applyAssetRoute(model, start);
      remember(start);
      restoreY = savedPosition();
      render();
      // A focused password field can scroll the sign-in page before the workspace mounts.
      if (!restoreY) window.scrollTo({ top: 0, behavior: "instant" });
      if (
        model.state.holdings.length ||
        model.state.sales.some((s) => s.status === "waiting")
      )
        refresh();
    } catch (e) {
      model.currentUser = null;
      destroyPlannerFullscreen();
      holdingReorder?.destroy();
      holdingReorder = null;
      setChartWorkspaceOwner(null);
      throw e;
    }
  }
  async function logout(all) {
    if (!canLeave()) return;
    try {
      await researchModule?.flushResearchOrders(
        model.currentUser.id || model.currentUser.username,
      );
    } catch {
      toast("Research order not synced. Retry in Research before signing out.");
      return;
    }
    try {
      await flushChartAutosaves(
        model.currentUser.id || model.currentUser.username,
      );
    } catch (error) {
      toast(error.message);
      return;
    }
    await flushSave();
    if (queue.status.pendingSave || queue.status.saving) {
      toast("Save or export your changes before signing out.");
      return;
    }
    try {
      await request("/api/auth/" + (all ? "logout-all" : "logout"), "POST", {});
      refreshEpoch++;
      model.busy = false;
      secondary?.destroy?.();
      intelligence?.destroy();
      secondary = intelligence = null;
      edition++;
      routeRead?.abort();
      history.replaceState(null, "", location.pathname);
      model.currentUser = null;
      destroyPlannerFullscreen();
      holdingReorder?.destroy();
      holdingReorder = null;
      setChartWorkspaceOwner(null);
      model.state = emptyPortfolio();
      model.quotes = {};
      model.scenario = {};
      model.capitolPeoplePosition = null;
      model.politics = null;
      clearTimeout(positionTimer);
      positions.clear();
      activeHash = positionId = "";
      close();
      dismissToast();
      await boot();
    } catch (e) {
      toast(e.message);
    }
  }
  function resolveSync() {
    if (queue.status.saveProblem?.status === 401) {
      modal(
        `<h2>Sign in again</h2><p class="sub">Your session ended. Export your unsaved edits, then sign in and import them.</p><div class="actions"><button class="secondary" id="session-export">Export edits</button><button class="primary" id="session-login">Sign in</button></div>`,
      );
      $("#session-export").onclick = exportState;
      $("#session-login").onclick = () => {
        queue.reset(queue.status.revision);
        close();
        boot();
      };
      return;
    }
    if (queue.status.saveProblem?.status === 409) {
      modal(
        `<h2>Changes on another device</h2><p class="sub">Export your current edits before loading the newer portfolio.</p><div class="actions"><button class="secondary" id="conflict-export">Export edits</button><button class="primary" id="conflict-reload">Load latest</button></div>`,
      );
      $("#conflict-export").onclick = exportState;
      $("#conflict-reload").onclick = async () => {
        queue.reset(queue.status.revision);
        close();
        await boot();
      };
    } else flushSave();
  }
  function exportState() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(model.state, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "reentry-backup-" + today() + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function save() {
    validate(model.state);
    queue.enqueue(model.state);
  }
  function render({ assetSwitch = false } = {}) {
    try {
      renderWorkspace(assetSwitch);
    } catch {
      destroyPlannerFullscreen();
      holdingReorder?.destroy();
      holdingReorder = null;
      priceChart?.destroy();
      priceChart = null;
      $("#app").innerHTML = retryScreen(
        "Your portfolio is unchanged. Try again, open your portfolio or export your current data.",
        true,
      );
      $("#retry-view").onclick = render;
      $("#home-view").onclick = () => {
        navigate("portfolio");
      };
      $("#export-view").onclick = exportState;
    }
  }
  function renderWorkspace(assetSwitch = false) {
    const retainedPlanner =
      assetSwitch && current() && $(".shell[data-view=portfolio] .planner");
    if (!retainedPlanner) {
      riskStrip?.destroy();
      riskStrip = null;
    }
    assetContext?.destroy();
    assetContext = null;
    destroyPlannerFullscreen();
    buybackChart?.destroy();
    buybackChart = null;
    holdingReorder?.destroy();
    holdingReorder = null;
    secondary?.destroy?.();
    secondary = null;
    routeRead?.abort();
    routeRead = new AbortController();
    const version = ++edition;
    intelligence?.destroy();
    intelligence = null;
    const previousSelected = model.selected;
    if (model.page === "portfolio") model.selected = current()?.id || null;
    if (
      model.currentUser &&
      model.page === "portfolio" &&
      model.selected !== previousSelected &&
      parseRoute(location.hash).selected === previousSelected
    ) {
      const params = routeParams(location.hash);
      if (model.selected) params.set("asset", model.selected);
      else params.delete("asset");
      writeContext("portfolio", Object.fromEntries(params), { replace: true });
    }
    priceChart?.destroy();
    priceChart = null;
    if (!model.currentUser) return;
    for (const h of model.state.holdings)
      if (h.demo && !model.quotes[h.symbol])
        model.quotes[h.symbol] = { price: 150, time: Date.now() / 1000 };
    const planning = routeParams(location.hash).get("view") === "plan";
    if (retainedPlanner) {
      // Only the position changes. Keep the scrolled list and live exposure panel.
      const template = document.createElement("template");
      template.innerHTML = holdingView(model, current(), planning, quoteInput);
      template.content
        .querySelector(".portfolio-insights")
        .replaceWith(retainedPlanner.querySelector(".portfolio-insights"));
      retainedPlanner.replaceWith(template.content);
      document.querySelectorAll("[data-holding]").forEach((button) => {
        const selected = button.dataset.holding === model.selected;
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
    } else {
      const markup = workspaceView(model, {
        workspacePaths,
        current,
        quoteInput,
        planning,
        activity,
        settings,
        sync: queue.status,
      });
      const shell = document.querySelector("#app > .shell");
      if (shell) {
        const template = document.createElement("template");
        template.innerHTML = markup;
        const destination = template.content.querySelector(".shell");
        shell.className = destination.className;
        shell.dataset.view = destination.dataset.view;
        const tabs = shell.querySelector("[data-workspace-tabs]");
        const nextTabs =
          tabs &&
          destination.querySelector(
            `[data-workspace-tabs="${tabs.dataset.workspaceTabs}"]`,
          );
        const tabFocused = tabs?.contains(document.activeElement);
        const tabScroll = tabs?.scrollLeft || 0;
        if (nextTabs) {
          const nextLinks = new Map(
            [...nextTabs.querySelectorAll("a")].map((link) => [
              link.getAttribute("href"),
              link,
            ]),
          );
          for (const link of tabs.querySelectorAll("a")) {
            const next = nextLinks.get(link.getAttribute("href"));
            if (next.hasAttribute("aria-current"))
              link.setAttribute(
                "aria-current",
                next.getAttribute("aria-current"),
              );
            else link.removeAttribute("aria-current");
            if (link.innerHTML !== next.innerHTML)
              link.innerHTML = next.innerHTML;
          }
          nextTabs.replaceWith(tabs);
        }
        shell
          .querySelector("#workspace-content")
          .replaceWith(destination.querySelector("#workspace-content"));
        if (nextTabs) {
          tabs.scrollLeft = tabScroll;
          if (tabFocused)
            tabs
              .querySelector('[aria-current="page"]')
              ?.focus({ preventScroll: true });
        }
        // Keep sticky and fixed navigation mounted across page and tab switches.
        for (const link of shell.querySelectorAll(".nav [data-page]")) {
          const next = destination.querySelector(
            `.nav [data-page="${link.dataset.page}"]`,
          );
          link.href = next.getAttribute("href");
          link.className = next.className;
          if (next.hasAttribute("aria-current"))
            link.setAttribute(
              "aria-current",
              next.getAttribute("aria-current"),
            );
          else link.removeAttribute("aria-current");
          link.querySelector(".nav-selection")?.remove();
          const marker = next.querySelector(".nav-selection");
          if (marker) link.prepend(marker);
        }
        const account = shell.querySelector(".account-username");
        const current = destination.querySelector(".account-username");
        if (current.hasAttribute("aria-current"))
          account.setAttribute(
            "aria-current",
            current.getAttribute("aria-current"),
          );
        else account.removeAttribute("aria-current");
      } else $("#app").innerHTML = markup;
    }
    document.title = workspaceLabel(model.page) + " · Reentry";
    const h = current();
    associateLabels($("#app"));
    bindLogos();
    document.querySelectorAll("[data-holding]").forEach(
      (b) =>
        (b.onclick = () => {
          const selector = document.querySelector(".holdings-toggle");
          const compact =
            selector?.getAttribute("aria-expanded") === "true" &&
            selector.offsetWidth > 0;
          if (compact) selector.setAttribute("aria-expanded", "false");
          navigate("portfolio", b.dataset.holding);
          if (compact) selector.focus({ preventScroll: true });
        }),
    );
    document.querySelectorAll("[data-manage-holding]").forEach((button) => {
      button.onclick = () => manage(button.dataset.manageHolding);
    });
    document.querySelectorAll("[data-refresh-quotes]").forEach((button) => {
      button.onclick = refresh;
    });
    const coverage = $("[data-show-coverage]");
    if (coverage)
      coverage.onclick = () => {
        const details = $("#valuation");
        details.open = true;
        details.querySelector("summary").focus({ preventScroll: true });
        details.scrollIntoView({ block: "center" });
      };
    const chooseHolding = document.querySelector(".holdings-toggle");
    if (chooseHolding)
      chooseHolding.onclick = () => {
        const open = chooseHolding.getAttribute("aria-expanded") !== "true";
        chooseHolding.setAttribute("aria-expanded", String(open));
        if (open)
          document
            .querySelector(".holdings-list [aria-pressed=true]")
            ?.focus({ preventScroll: true });
      };
    const holdingList = document.querySelector(".holdings-list");
    if (holdingList)
      holdingList.onkeydown = (event) => {
        if (
          event.key === "Escape" &&
          !event.defaultPrevented &&
          chooseHolding?.getAttribute("aria-expanded") === "true"
        ) {
          chooseHolding.setAttribute("aria-expanded", "false");
          chooseHolding.focus();
        }
      };
    if (holdingList)
      holdingReorder = mountReorder(holdingList, {
        itemSelector: ".holding-shell",
        key: (item) => item.querySelector("[data-holding]").dataset.holding,
        activationSelector: ".holding",
        axis: () => "y",
        onReorder: async (ids) => {
          const holdings = new Map(
            model.state.holdings.map((asset) => [asset.id, asset]),
          );
          if (
            ids.length !== holdings.size ||
            new Set(ids).size !== ids.length ||
            ids.some((id) => !holdings.has(id))
          )
            return;
          model.state.holdings = ids.map((id) => holdings.get(id));
          save();
          await flushSave();
          if (queue.status.saveProblem)
            toast("Order not synced", {
              actionLabel: "Retry",
              onAction: resolveSync,
            });
        },
      });
    ["add", "add-second", "empty-add"].forEach((id) => {
      if ($("#" + id))
        $("#" + id).onclick = () => {
          if (!intelligence || intelligence.canLeave()) purchase();
        };
    });
    if ($("#demo")) $("#demo").onclick = demo;
    if ($("#refresh")) $("#refresh").onclick = refresh;
    if ($("#manage")) $("#manage").onclick = () => manage();
    if ($("#method")) $("#method").onclick = method;
    if ($("#sync-status")) $("#sync-status").onclick = resolveSync;
    if ($("#sellqty")) {
      ["sellqty", "sellprice", "sf", "bf", "allowance", "losses"].forEach(
        (id) => {
          $("#" + id).oninput = () => {
            if (id === "sellprice") $("#sellprice").dataset.userEdited = "true";
            update();
          };
        },
      );
      $("#slider").oninput = () => {
        $("#sellqty").value = Number(
          ((qty(h) * Number($("#slider").value)) / 100).toFixed(8),
        );
        update();
      };
      document.querySelectorAll("[data-portion]").forEach(
        (b) =>
          (b.onclick = () => {
            $("#sellqty").value = Number(
              ((qty(h) * Number(b.dataset.portion)) / 100).toFixed(8),
            );
            update();
          }),
      );
      $("#usequote").onclick = () => {
        $("#sellprice").dataset.userEdited = "true";
        $("#sellprice").value = quoteInput(h);
        update();
      };
      update();
      if (routeParams(location.hash).get("price") === "manual") {
        $("#sellprice").focus({ preventScroll: true });
        $("#sellprice").select();
        $("#sellprice").scrollIntoView({
          block: "center",
          behavior: "instant",
        });
      }
    }
    const params = routeParams(location.hash);
    const ready = () => {
      if (edition !== version || !restoreY) return;
      // Form controls and sticky rails finish enhancing after feature markup mounts.
      requestAnimationFrame(() => {
        if (edition !== version || !restoreY) return;
        window.scrollTo({ top: restoreY, behavior: "instant" });
        restoreY = 0;
      });
    };
    async function mountDestination() {
      const live = () => edition === version;
      const shared = { model, navigate, go, writeContext, params, ready };
      const signal = routeRead.signal;
      $("#workspace-content").addEventListener(
        "click",
        async (event) => {
          const button = event.target.closest("[data-save-asset]");
          if (!button) return;
          event.stopPropagation();
          const listing = listingForAction(button, model.state.holdings);
          if (button.dataset.saveAsset === "portfolio") {
            purchase(null, listing);
            return;
          }
          try {
            await chooseWatchlists(listing, {
              ownerId: model.currentUser.id,
              signal,
              onChange: () =>
                live() && (intelligence || secondary)?.watchlistsChanged?.(),
            });
          } catch (error) {
            if (live()) toast(error.message);
          }
        },
        { capture: true, signal },
      );
      function duringImport(promise) {
        // A superseded route may never mount to consume the result.
        promise.catch(() => {});
        return promise;
      }
      const read = (url) =>
        duringImport(request(url, "GET", undefined, { signal }));
      if (model.page === "portfolio" && h) {
        const planning = !!$("#sellqty");
        const [price, context, riskStripMod, plan] = await Promise.all([
          !h.demo && import("../features/charts/price-chart.js"),
          $("#asset-context") &&
            import("../features/portfolio/asset-context.js"),
          !riskStrip &&
            $("#portfolio-risk-strip") &&
            import("../features/portfolio/risk-strip.js"),
          planning && !planner && import("../features/planner/controller.js"),
        ]);
        if (!live()) return;
        if (
          riskStripMod &&
          $("#portfolio-risk-strip") &&
          !$("#portfolio-risk-strip").dataset.mounted
        ) {
          $("#portfolio-risk-strip").dataset.mounted = "1";
          riskStrip = riskStripMod.mountPortfolioRiskStrip(
            $("#portfolio-risk-strip"),
          );
        }
        if (context)
          assetContext = context.mountAssetContext($("#asset-context"), h);
        if (price)
          priceChart = price.mountPriceChart(
            $("#price-history"),
            h,
            {},
            {
              ownerId: model.currentUser.id || model.currentUser.username,
            },
          );
        if (plan)
          planner = plan.createPlanner(model, {
            current,
            getChart: () => priceChart,
            record,
          });
        if (planning) update();
        else refreshReadouts();
        ready();
      } else if (model.page === "activity" && model.state.sales.length) {
        const { mountBuybackChart } =
          await import("../features/activity/chart.js");
        if (!live()) return;
        buybackChart = mountBuybackChart($("#buyback-chart"), {
          ownerId: model.currentUser.id || model.currentUser.username,
          sales: model.state.sales,
          saleId: routeParams(location.hash).get("sale"),
          onAssetChange: (sale) => {
            navigate("activity", null, { sale: sale.id });
            const tab = document.querySelector(
              '.buyback-chart-assets [aria-pressed="true"]',
            );
            tab?.focus({ preventScroll: true });
            tab?.scrollIntoView({ block: "nearest", behavior: "instant" });
          },
          whole: model.state.settings.whole,
          quotes: model.quotes,
        });
        ready();
      } else if (model.page === "explore") {
        const initialPage = duringImport(
          readResearchOverview(model.intelligence?.watchlistId, signal),
        );
        const evidence = initialEvidence(model.intelligence, signal);
        researchModule = await loadRoute("explore");
        if (live())
          intelligence = researchModule.mountIntelligence($("#intelligence"), {
            ...shared,
            initialPage,
            evidence,
          });
      } else if (model.page === "markets" && params.get("view") === "heatmap") {
        const { mountHeatmaps } = await loadRoute("heatmaps");
        if (live()) secondary = mountHeatmaps($("#heatmaps"), shared);
      } else if (model.page === "markets") {
        const fresh =
          model.macroSnapshot &&
          Date.now() - model.macroSnapshot.checkedAt < 60_000;
        const initialPage = fresh ? undefined : read("/api/macro");
        const { mountMacro } = await loadRoute("markets");
        if (live())
          secondary = mountMacro($("#macro-workspace"), {
            ...shared,
            initialPage,
          });
      } else if (model.page === "globe") {
        const initialPage = read("/api/globe/overview");
        preloadWorldAtlas().catch(() => {});
        const { mountGlobe } = await loadRoute("globe");
        if (live())
          secondary = mountGlobe($("#globe-workspace"), {
            ...shared,
            initialPage,
          });
      } else if (model.page === "politics") {
        const initialPage = duringImport(
          request(disclosureQuery(model.politics), "GET", undefined, {
            signal,
            timeout: 30_000,
          }),
        );
        const { mountPolitics } = await loadRoute("politics");
        if (live())
          secondary = mountPolitics($("#capitol-workspace"), {
            ...shared,
            initialPage,
          });
      } else if (model.page === "journal") {
        const lang = journalLanguage(
          params.get("lang") || preferredJournalLanguage(),
        );
        const initialPage = duringImport(readJournalPage(params, lang, signal));
        const { mountJournal } = await loadRoute("journal");
        if (live())
          secondary = mountJournal($("#journal-workspace"), {
            ...shared,
            initialPage,
          });
      } else if (model.page === "studio" && model.currentUser.author) {
        const initialIndex = duringImport(
          readStudioIndex(params.get("draft"), signal),
        );
        const { createStudio } = await loadRoute("studio");
        if (!live()) return;
        const editor = createStudio({
          root: $("#author-studio"),
          initialIndex,
          initialId: params.get("draft"),
          initialLanguage: params.get("lang"),
          onSelect: (draft, replace, lang) =>
            writeContext("studio", { draft, lang }, { replace }),
          onMapped: async (id) => {
            const job = await request(
              "/api/research/jobs/" + encodeURIComponent(id),
            );
            if (live())
              go(workspaceURL("explore", { symbol: job.symbol, job: id }));
          },
          refreshJournal: () => {},
          ready,
        });
        secondary = {
          destroy: editor.destroy,
          canLeave: () => {
            if (!editor.isDirty()) return true;
            toast("Save the article draft before leaving Studio.");
            return false;
          },
        };
        if (model.pendingMap) {
          const job = model.pendingMap;
          model.pendingMap = null;
          await editor.apply(job);
        } else if (model.pendingDraft) {
          const seed = model.pendingDraft;
          model.pendingDraft = null;
          await editor.createFromSeed(seed);
        }
      } else if (model.page === "owner" && model.currentUser.author) {
        const initialPage = read("/api/admin");
        const { mountAdmin } = await loadRoute("owner");
        if (live())
          secondary = mountAdmin($("#owner-workspace"), {
            initialPage,
            onStudio: () => go("#/studio"),
            navigate: (page, _symbol, params) => {
              if (page === "explore") go("#/explore");
              else if (page === "settings" && params?.section)
                go(`#/settings?section=${encodeURIComponent(params.section)}`);
              else go("#/settings?section=ai");
            },
            ready,
          });
      } else if (model.page === "settings") {
        bindSettings();
        if ($("#ai-settings")) {
          const initialPage = duringImport(readAISettings("load", signal));
          const { mountAISettings } = await loadRoute("ai");
          if (live())
            secondary = mountAISettings($("#ai-settings"), {
              ready,
              showClients: routeParams(location.hash).get("view") === "clients",
              initialPage,
            });
        } else ready();
      } else ready();
    }
    mountDestination().catch((error) => {
      if (edition !== version) return;
      const footer = document.querySelector("#workspace-content > .foot");
      if (!footer) return;
      document
        .querySelectorAll(
          "#workspace-content > section > :is(.workspace-opening, .loading-surface), #workspace-content .globe-loader",
        )
        .forEach((placeholder) => placeholder.remove());
      footer.insertAdjacentHTML(
        "beforebegin",
        `<section class="workspace-load-error" role="alert">
        <h2>Couldn’t open ${esc(workspaceLabel(model.page))}</h2>
        <p>${esc(error.message || "The workspace could not be loaded.")}</p>
        <button class="secondary" type="button" data-retry-workspace>Retry</button>
        <button class="link" type="button" data-reload-workspace>Reload workspace</button>
      </section>`,
      );
      footer.previousElementSibling.querySelector(
        "[data-retry-workspace]",
      ).onclick = () => render();
      footer.previousElementSibling.querySelector(
        "[data-reload-workspace]",
      ).onclick = () => location.reload();
      ready();
    });
    if (model.page === "activity") {
      const saleId = params.get("sale");
      if (saleId)
        requestAnimationFrame(() => {
          if (edition !== version) return;
          const row = document.querySelector(
            `[data-sale-id="${CSS.escape(saleId)}"]`,
          );
          if (row && row.getBoundingClientRect().top > window.innerHeight / 2)
            row.scrollIntoView({ block: "start", behavior: "instant" });
        });
    }
    if (model.page === "activity")
      document
        .querySelectorAll("[data-rebuy]")
        .forEach((b) => (b.onclick = () => rebuy(b.dataset.rebuy)));
  }
  function quoteInput(h) {
    const p = holdingValuation(h, model.quotes).price;
    return p ? Number(p.toFixed(h.assetType === "CRYPTOCURRENCY" ? 8 : 2)) : "";
  }
  let quoteSignature = "";
  function quoteBusy() {
    for (const extra of document.querySelectorAll("[data-refresh-quotes]")) {
      extra.disabled = model.busy;
      extra.setAttribute("aria-busy", String(model.busy));
    }
    const button = $("#refresh");
    if (button) {
      button.disabled = model.busy;
      button.classList.toggle("spinning", model.busy);
      button.setAttribute("aria-busy", String(model.busy));
    }
  }
  // Quotes update retained readouts instead of replacing the active workspace and inputs.
  function refreshReadouts() {
    const positionMap = $("[data-position-map]");
    if (positionMap) {
      const strip = positionMap.querySelector(".heat-strip");
      const next = document.createElement("template");
      next.innerHTML = positionHeatLink(model);
      if (strip) strip.replaceWith(next.content.querySelector(".heat-strip"));
    }
    if (model.page === "activity") {
      for (const sale of model.state.sales.filter(
        (s) => s.status === "waiting",
      )) {
        const reading = document.querySelector(
          `[data-sale-quote="${CSS.escape(sale.id)}"]`,
        );
        if (reading) reading.textContent = saleQuote(sale);
      }
      return;
    }
    if (model.page !== "portfolio" || !$("[data-portfolio-value]")) return;
    const holdings = model.state.holdings;
    const snapshot = portfolioSummary(model);
    // Only the non-interactive figures change. Leave forms, disclosure
    // state, the scrolled list and the user's focus in place.
    $("[data-portfolio-metrics]").innerHTML = portfolioMetrics(snapshot);
    const status = $("[data-portfolio-status]");
    status.textContent = pricingStatus(snapshot);
    status.classList.toggle(
      "incomplete",
      !snapshot.full || snapshot.retained > 0,
    );
    $("[data-tax-summary]").innerHTML = taxSummary(snapshot);
    $("[data-coverage-count]").textContent =
      `${snapshot.priced} of ${snapshot.total} priced`;
    for (const holding of holdings) {
      const reading = holdingValuation(holding, model.quotes);
      const button = document.querySelector(
        `[data-holding="${CSS.escape(holding.id)}"]`,
      );
      setAnimatedText(
        button?.querySelector("[data-holding-value]"),
        reading.priced ? money(reading.value) : "Unpriced",
      );
      setAnimatedText(
        button?.querySelector("[data-holding-price]"),
        reading.priced ? money(reading.price) : "—",
      );
      const change = button?.querySelector("[data-holding-daily]");
      if (change) {
        change.textContent = dailyLabel(reading);
        change.className = dailyTone(reading);
      }
      const source = button?.querySelector("[data-holding-source]");
      if (source)
        source.textContent = reading.retained
          ? "Last known quote · refresh unavailable"
          : reading.source;
      const coverage = document.querySelector(
        `[data-coverage-holding="${CSS.escape(holding.id)}"]`,
      );
      if (coverage) {
        coverage.querySelector("[data-coverage-value]").textContent =
          reading.priced ? money(reading.value) : "Unpriced";
        coverage.querySelector("[data-coverage-source]").textContent =
          reading.source;
        coverage.querySelector("[data-coverage-detail]").textContent =
          reading.detail;
        coverage.querySelector("[data-coverage-manual]").hidden =
          reading.priced;
      }
    }
    const h = current(),
      quote = h && model.quotes[h.symbol];
    if (!h) return;
    if (!$("#sellprice")) {
      const reading = holdingValuation(h, model.quotes);
      setAnimatedText(
        $("[data-position-value]"),
        reading.priced ? money(reading.value) : "Unpriced",
        { animate: false },
      );
      setAnimatedText(
        $("[data-position-price]"),
        reading.priced ? money(reading.price) : "—",
        { animate: false },
      );
      const selectedValue = $("[data-selected-value]");
      if (selectedValue)
        selectedValue.textContent = reading.priced
          ? money(reading.value)
          : "Unpriced";
      const source = $("[data-position-source]");
      if (source) source.textContent = reading.source;
      const detail = $("[data-position-detail]");
      if (detail) detail.textContent = reading.detail;
      priceChart?.setLevels({ buyIn: basis(h) / qty(h), quote });
      return;
    }
    const priceInput = $("#sellprice");
    const {
      available: quoteAvailable,
      caption,
      title,
    } = plannerQuote(h, model.quotes);
    if (
      quoteAvailable &&
      priceInput.value === "" &&
      !priceInput.dataset.userEdited
    ) {
      priceInput.value = quoteInput(h);
    }
    const useQuote = $("#usequote");
    if (useQuote) useQuote.disabled = !quoteAvailable;
    const label = $(".quote-line > span");
    if (label) {
      label.title = title;
      label.textContent = caption;
    }
    const error = $(".quote-error");
    if (error) error.textContent = quote?.error || "";
    // Refresh overlays independently; an edited sale price stays the user's price.
    const signature = [
      h.id,
      quote?.time,
      quote?.price,
      quote?.error,
      model.busy,
    ].join(":");
    if (signature !== quoteSignature) {
      quoteSignature = signature;
      update();
    }
  }
  let refreshEpoch = 0,
    lastQuoteCheck = 0;
  async function refresh() {
    if (model.busy || navigator.onLine === false) return;
    lastQuoteCheck = Date.now();
    const user = model.currentUser,
      portfolio = model.state,
      epoch = ++refreshEpoch;
    const valid = () =>
      model.currentUser === user &&
      model.state === portfolio &&
      epoch === refreshEpoch;
    model.busy = true;
    quoteBusy();
    refreshReadouts();
    const symbols = [
      ...new Set(
        [
          ...portfolio.holdings,
          ...portfolio.sales.filter((s) => s.status === "waiting"),
        ]
          .filter((h) => !h.demo)
          .map((h) => h.symbol),
      ),
    ];
    await refreshQuotes(symbols, request, valid, (entries) => {
      applyQuotes(model.quotes, entries);
    });
    if (epoch !== refreshEpoch) return;
    model.busy = false;
    quoteBusy();
    if (
      model.currentUser === user &&
      (model.state !== portfolio ||
        model.state.holdings.some(
          (h) => !h.demo && !symbols.includes(h.symbol),
        ))
    ) {
      await refresh();
      return;
    }
    if (valid()) refreshReadouts();
  }

  function refreshVisiblePortfolio() {
    if (
      model.currentUser &&
      !document.hidden &&
      ["portfolio", "activity"].includes(model.page) &&
      !$("#modal").open &&
      (model.state.holdings.length ||
        model.state.sales.some((s) => s.status === "waiting"))
    )
      refresh();
  }
  setInterval(refreshVisiblePortfolio, 300000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastQuoteCheck >= 300000)
      refreshVisiblePortfolio();
  });
  window.addEventListener("online", refreshVisiblePortfolio);
  return signedIn;
}
