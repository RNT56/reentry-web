import { mountAssetContext } from "../features/portfolio/asset-context.js";
import {
  installMotion,
  setAnimatedText,
  moveNavigationSelection,
} from "../shared/motion.js";
import { mountReorder } from "../shared/reorder.js";
import { mountViewport } from "../shared/viewport.js";
import { createSaveQueue } from "../shared/save-queue.js";
import {
  parseRoute,
  routeURL,
  routeParams,
  workspaceURL,
  applyAssetRoute,
} from "./router.js";
import { createWorkspaceModel } from "./model.js";
import { workspaceView } from "./view.js";
import { emptyPortfolio } from "../domain/portfolio.js";
import { qty, basis } from "../domain/portfolio.js";
import { validatePortfolio as validate } from "../domain/portfolio-validation.js";
import { $, esc, today, money } from "../shared/format.js";
import {
  modal,
  close,
  toast,
  associateLabels,
  bindLogos,
} from "../shared/ui.js";
import { request } from "../shared/http.js";
import { showAuth } from "../features/identity/session.js";
import { mountPriceChart } from "../features/charts/price-chart.js";
import {
  setChartWorkspaceOwner,
  flushChartAutosaves,
} from "../features/charts/chart-sync.js";
import { createPlanner } from "../features/planner/controller.js";
import { createPurchases } from "../features/portfolio/purchases.js";
import { mountBuybackChart } from "../features/activity/chart.js";
import { createActivity } from "../features/activity/controller.js";
import { createSettings } from "../features/settings/controller.js";
export function startWorkspace() {
  mountViewport($("#app"));
  installMotion();
  const model = createWorkspaceModel();
  const current = () =>
    model.state.holdings.find((h) => h.id === model.selected) ||
    model.state.holdings[0];
  const {
    update,
    getResult,
    destroyFullscreen: destroyPlannerFullscreen,
  } = createPlanner(model, {
    current,
    getChart: () => priceChart,
    record: (...a) => record(...a),
  });
  const { purchase, manage, demo, removeHolding } = createPurchases(model, {
    save,
    render,
    refresh,
    navigate,
    current,
  });
  const { record, rebuy, activity, saleQuote } = createActivity(model, {
    save,
    render,
    current,
    getResult,
    navigate,
  });
  const { settings, bindSettings, method } = createSettings(model, {
    save,
    render,
    logout,
  });
  let priceChart = null,
    assetContext = null,
    buybackChart = null,
    holdingReorder = null,
    intelligence = null,
    researchModule = null,
    secondary = null,
    edition = 0,
    syncTimer,
    activeHash = "",
    workspacePaths = {};
  function canLeave() {
    return (
      intelligence?.canLeave() !== false && secondary?.canLeave?.() !== false
    );
  }
  function remember(hash) {
    activeHash = hash;
    const { page } = parseRoute(hash);
    workspacePaths[page] = hash;
    try {
      sessionStorage.setItem("reentry:last:" + model.currentUser.id, hash);
    } catch {
      /* Private browsing. */
    }
  }
  function savePosition() {
    if (activeHash !== location.hash) return;
    const filing = routeParams(activeHash).get("filing");
    const row =
      filing &&
      document.querySelector(`[data-disclosure="${CSS.escape(filing)}"]`);
    history.replaceState(
      {
        ...history.state,
        reentryY: window.scrollY,
        rowTop: row ? row.getBoundingClientRect().top : null,
      },
      "",
    );
  }
  function writeContext(page, values, { replace = false } = {}) {
    if (!model.currentUser || page !== model.page) return;
    const url = workspaceURL(page, values);
    if (url !== location.hash) {
      savePosition();
      if (replace) history.replaceState(history.state, "", url);
      else
        history.pushState(
          { ...history.state, reentryY: window.scrollY },
          "",
          url,
        );
    }
    remember(url);
  }
  function showRoute(url, resume = false) {
    const before = model.page;
    const oldSelection = document
      .querySelector(".nav-selection")
      ?.getBoundingClientRect();
    const { page, selected } = parseRoute(url);
    model.page = page;
    if (selected !== null) model.selected = selected;
    applyAssetRoute(model, url);
    remember(url);
    const withinPortfolio = before === "portfolio" && page === "portfolio";
    render({ assetSwitch: withinPortfolio });
    if (before !== page)
      moveNavigationSelection(
        oldSelection,
        document.querySelector(".nav-selection"),
      );
    if (!withinPortfolio) {
      document
        .querySelector("#workspace-content")
        ?.focus({ preventScroll: true });
      window.scrollTo({
        top: resume ? history.state?.reentryY || 0 : 0,
        behavior: "instant",
      });
    }
  }
  function go(url) {
    if (!canLeave() || url === activeHash) return;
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
    let nextState = null;
    if (destination === "politics" && fromRecord) nextState = { fromRecord };
    if (destination === "settings") {
      const settingsFrom =
        model.page === "settings"
          ? history.state?.settingsFrom
          : routeParams(url).get("section") === "ai" &&
              ["explore", "studio", "owner"].includes(model.page)
            ? activeHash
            : null;
      if (settingsFrom) nextState = { settingsFrom };
    }
    history.pushState(nextState, "", url);
    showRoute(url);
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
    let url = link.getAttribute("href");
    const page = link.dataset.page;
    if (
      page &&
      model.page !== page &&
      workspacePaths[page] &&
      page !== "journal"
    )
      url = workspacePaths[page];
    go(url);
  });
  const queue = createSaveQueue({
    write: (state, revision) =>
      request("/api/portfolio", "PUT", { state, revision }),
    onChange(status) {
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
  window.addEventListener("online", () => queue.flush());
  window.addEventListener("hashchange", () => {
    if (!model.currentUser) return;
    if (!canLeave()) {
      history.pushState(null, "", activeHash);
      return;
    }
    showRoute(location.hash, true);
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
      b.classList.toggle("sync-error", !!queue.status.saveProblem);
      if (text === "Synced")
        syncTimer = setTimeout(() => {
          if (b.isConnected) b.textContent = "";
        }, 1600);
    }
  }
  async function signedIn(user, newAccount = false) {
    refreshEpoch++;
    model.busy = false;
    model.intelligence = null;
    model.currentUser = user;
    workspacePaths = {};
    model.politics = null;
    model.pendingMap = null;
    setChartWorkspaceOwner(user.id || user.username);
    try {
      const p = await request("/api/portfolio");
      model.state = validate(p.state);
      queue.reset(p.revision);
      model.scenario = {};
      model.quotes = {};
      model.selected = null;
      model.percent = 5;
      let start = location.hash;
      if (!start && !newAccount) {
        try {
          start = sessionStorage.getItem("reentry:last:" + user.id);
        } catch {
          /* Optional resume. */
        }
      }
      start = start?.startsWith("#/") ? start : "#/portfolio";
      if (location.hash !== start) history.replaceState(null, "", start);
      Object.assign(model, parseRoute(start));
      applyAssetRoute(model, start);
      remember(start);
      render();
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
      showAuth(signedIn);
      toast(e.message);
    }
  }
  async function boot() {
    try {
      const r = await request("/api/auth/me");
      if (r.user) await signedIn(r.user);
      else {
        setChartWorkspaceOwner(null);
        showAuth(signedIn, r.registration);
      }
    } catch (e) {
      $("#app").innerHTML =
        '<main class="auth-shell"><section class="auth-card"><h1>Connection paused.</h1><p class="sub">' +
        esc(e.message) +
        '</p><button class="primary" id="retry-start">Retry</button></section></main>';
      $("#retry-start").onclick = boot;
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
      history.replaceState(null, "", location.pathname);
      model.currentUser = null;
      destroyPlannerFullscreen();
      holdingReorder?.destroy();
      holdingReorder = null;
      setChartWorkspaceOwner(null);
      model.state = emptyPortfolio();
      model.quotes = {};
      model.scenario = {};
      close();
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
        await signedIn(model.currentUser);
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
      $("#app").innerHTML =
        '<main class="auth-shell"><section class="auth-card"><h1>This view paused.</h1><p class="sub">Your portfolio has not been replaced. Retry the view, return to your portfolio, or export your current data.</p><div class="actions"><button class="primary" id="retry-view">Retry</button><button class="secondary" id="home-view">Portfolio</button><button class="secondary" id="export-view">Export data</button></div></section></main>';
      $("#retry-view").onclick = render;
      $("#home-view").onclick = () => {
        navigate("portfolio");
      };
      $("#export-view").onclick = exportState;
    }
  }
  function renderWorkspace(assetSwitch = false) {
    assetContext?.destroy();
    assetContext = null;
    destroyPlannerFullscreen();
    buybackChart?.destroy();
    buybackChart = null;
    holdingReorder?.destroy();
    holdingReorder = null;
    secondary?.destroy?.();
    secondary = null;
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
    const markup = workspaceView(model, {
      current,
      quoteInput,
      quoteLabel,
      planning: routeParams(location.hash).get("view") === "plan",
      activity,
      settings,
      sync: queue.status,
    });
    const retainedPlanner =
      assetSwitch && $(".shell[data-view=portfolio] .planner");
    if (retainedPlanner && current()) {
      // Keep navigation, portfolio totals and the scrolled holdings rail mounted.
      const template = document.createElement("template");
      template.innerHTML = markup;
      retainedPlanner.replaceWith(template.content.querySelector(".planner"));
      document.querySelectorAll("[data-holding]").forEach((button) => {
        const selected = button.dataset.holding === model.selected;
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
    } else $("#app").innerHTML = markup;
    document.title =
      {
        portfolio: "Portfolio",
        activity: "Buybacks",
        explore: "Research",
        markets: "Markets",
        politics: "Capitol",
        journal: "Journal",
        studio: "Studio",
        owner: "Owner",
        settings: "Account",
      }[model.page] + " · Reentry";
    const h = current();
    if (model.page === "portfolio" && h && $("#asset-context"))
      assetContext = mountAssetContext($("#asset-context"), {
        symbol: h.symbol,
        name: h.name,
      });
    if (model.page === "portfolio" && h)
      priceChart = mountPriceChart(
        $("#price-history"),
        h,
        {},
        { ownerId: model.currentUser.id || model.currentUser.username },
      );
    if (model.page === "portfolio" && h && !$("#sellqty")) refreshReadouts();
    if (model.page === "activity" && model.state.sales.length)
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
    associateLabels($("#app"));
    bindLogos();
    document.querySelectorAll("button[data-page]").forEach(
      (b) =>
        (b.onclick = () => {
          navigate(b.dataset.page);
        }),
    );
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
    document.querySelectorAll("[data-remove-holding]").forEach((button) => {
      button.onclick = () => removeHolding(button.dataset.removeHolding);
    });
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
      holdingReorder = mountReorder(holdingList, {
        itemSelector: ".holding-shell",
        key: (item) => item.querySelector("[data-holding]").dataset.holding,
        activationSelector: ".holding",
        axis: () =>
          window.matchMedia("(max-width: 850px)").matches ? "x" : "y",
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
    if ($("#manage")) $("#manage").onclick = manage;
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
    }
    const params = routeParams(location.hash);
    const initialY = history.state?.reentryY;
    const ready = () => {
      if (edition === version && initialY > 0 && window.scrollY === 0)
        window.scrollTo({ top: initialY, behavior: "instant" });
    };
    async function mountDestination() {
      const live = () => edition === version;
      const shared = { model, navigate, go, writeContext, params, ready };
      if (model.page === "explore") {
        researchModule = await import("../features/intelligence/workspace.js");
        if (live())
          intelligence = researchModule.mountIntelligence(
            $("#intelligence"),
            shared,
          );
      } else if (model.page === "markets") {
        const { mountMacro } = await import("../features/macro/workspace.js");
        if (live()) secondary = mountMacro($("#macro-workspace"), shared);
      } else if (model.page === "politics") {
        const { mountPolitics } = await import(
          "../features/politics/workspace.js"
        );
        if (live()) secondary = mountPolitics($("#capitol-workspace"), shared);
      } else if (model.page === "journal") {
        const { mountJournal } = await import(
          "../features/journal/workspace.js"
        );
        if (live()) secondary = mountJournal($("#journal-workspace"), shared);
      } else if (model.page === "studio" && model.currentUser.author) {
        const { createStudio } = await import(
          "../features/intelligence/studio.js"
        );
        if (!live()) return;
        const editor = createStudio({
          root: $("#author-studio"),
          initialId: params.get("draft"),
          onSelect: (draft, replace) =>
            writeContext("studio", { draft }, { replace }),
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
        }
      } else if (model.page === "owner" && model.currentUser.author) {
        const { mountAdmin } = await import("../features/admin/workspace.js");
        if (live())
          secondary = mountAdmin($("#owner-workspace"), {
            onStudio: () => go("#/studio"),
            navigate: () => go("#/settings?section=ai"),
          });
      } else if (model.page === "settings") {
        bindSettings();
        if ($("#ai-settings")) {
          const { mountAISettings } = await import(
            "../features/intelligence/settings.js"
          );
          if (live()) secondary = mountAISettings($("#ai-settings"));
        }
      }
    }
    mountDestination().catch((error) => {
      if (edition !== version) return;
      toast(error.message, { actionLabel: "Retry", onAction: render });
    });
    if (model.page === "activity") {
      const saleId = params.get("sale");
      if (saleId)
        requestAnimationFrame(() => {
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
    const p = model.quotes[h.symbol]?.price;
    return p ? Number(p.toFixed(h.assetType === "CRYPTOCURRENCY" ? 8 : 2)) : "";
  }
  function quoteLabel(h) {
    const q = model.quotes[h.symbol];
    if (h.demo) return "Illustrative demo prices · not market data";
    if (q?.error) return esc(q.error);
    if (!q) return "Quote not loaded · enter a EUR price";
    return `${esc(q.source || "Yahoo Finance")} · ${esc(q.exchange || "")} · ${esc(new Date(q.time * 1000).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }))}`;
  }
  let quoteSignature = "";
  function quoteBusy() {
    const button = $("#refresh");
    if (button) {
      button.disabled = model.busy;
      button.classList.toggle("spinning", model.busy);
      button.setAttribute("aria-busy", String(model.busy));
    }
  }
  // Quotes update retained readouts instead of replacing the active workspace and inputs.
  function refreshReadouts() {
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
    const totalBasis = holdings.reduce((sum, h) => sum + basis(h), 0);
    const valued = holdings.filter((h) =>
      Number.isFinite(model.quotes[h.symbol]?.price),
    );
    const full = holdings.length > 0 && valued.length === holdings.length;
    const totalValue = valued.reduce(
      (sum, h) => sum + model.quotes[h.symbol].price * qty(h),
      0,
    );
    setAnimatedText(
      $("[data-portfolio-value]"),
      valued.length ? money(totalValue) : "—",
    );
    $("[data-value-label]").textContent =
      valued.length && !full ? "Priced subtotal" : "Portfolio value";
    setAnimatedText($("[data-portfolio-invested]"), money(totalBasis));
    const unrealized = $("[data-portfolio-unrealized]");
    setAnimatedText(unrealized, full ? money(totalValue - totalBasis) : "—");
    unrealized?.classList.toggle("positive", full && totalValue >= totalBasis);
    unrealized?.classList.toggle("negative", full && totalValue < totalBasis);
    setAnimatedText(
      $("[data-portfolio-return]"),
      full && totalBasis
        ? `${totalValue >= totalBasis ? "+" : ""}${((totalValue / totalBasis - 1) * 100).toFixed(2)}% return`
        : "Before tax",
    );
    setAnimatedText(
      $("[data-portfolio-status]"),
      holdings.length
        ? valued.length +
            " of " +
            holdings.length +
            " holdings priced" +
            (holdings.some((h) => h.demo) ? " · includes demo" : "")
        : "No holdings yet",
      { animate: false },
    );
    for (const button of document.querySelectorAll("[data-holding]")) {
      const holding = holdings.find((h) => h.id === button.dataset.holding);
      const quote = holding && model.quotes[holding.symbol];
      setAnimatedText(
        button.querySelector(".holding-values b"),
        quote?.price ? money(quote.price) : "—",
      );
    }
    const h = current(),
      quote = h && model.quotes[h.symbol];
    if (!h) return;
    if (!$("#sellprice")) {
      setAnimatedText(
        $("[data-position-price]"),
        quote?.price ? money(quote.price) : "—",
        { animate: false },
      );
      const source = $("[data-position-source]");
      if (source)
        source.textContent = h.demo
          ? "Illustrative demo price"
          : quote?.error ||
            (quote?.time
              ? (quote.source || "Quote") +
                " · " +
                new Date(quote.time * 1000).toLocaleString()
              : "Awaiting EUR quote");
      priceChart?.setLevels({ buyIn: basis(h) / qty(h), quote });
      return;
    }
    const priceInput = $("#sellprice");
    const quoteAvailable = Number.isFinite(quote?.price);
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
      label.title = quoteLabel(h).replace(/&[^;]+;/g, " ");
      label.textContent = h.demo
        ? "Demo price"
        : quoteAvailable
          ? `${quote.exchange || "Quote"}${quote.converted ? " · " + quote.originalCurrency + "→EUR" : ""} · ${new Date(quote.time * 1000).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}`
          : "Manual price";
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
  let refreshEpoch = 0;
  async function refresh() {
    if (model.busy) return;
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
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(4, symbols.length) }, async () => {
        while (next < symbols.length) {
          const symbol = symbols[next++];
          if (!valid()) return;
          try {
            const data = await request(
              "/api/quote?symbol=" + encodeURIComponent(symbol),
            );
            if (valid()) {
              model.quotes[symbol] = data;
              refreshReadouts();
            }
          } catch (error) {
            if (valid())
              model.quotes[symbol] = {
                ...model.quotes[symbol],
                error: error.message,
              };
            if (valid()) refreshReadouts();
          }
        }
      }),
    );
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

  boot();
  setInterval(() => {
    if (
      model.currentUser &&
      !document.hidden &&
      ["portfolio", "activity"].includes(model.page) &&
      !$("#modal").open &&
      (model.state.holdings.length ||
        model.state.sales.some((s) => s.status === "waiting"))
    )
      refresh();
  }, 300000);
}
