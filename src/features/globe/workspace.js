import {isFix,vesselResult,vesselQuery,preferredReport,mergeFleet,voyageAt,wrappedBounds,FRESH_MS} from "../../domain/globe-voyage.js";
import {voyagePoints} from "./voyage-panel.js";
// World-Leading Multi-INT & Portfolio Constellation 3D Globe Controller:
// - Displays all user portfolio holdings (weighted by EUR value, colocated hub clustering)
// - Allows instant search & deep inspection of ANY global ticker + Multi-Asset Compare (2-3 stocks)
// - Optical-aperture hover cards with dot-to-dot liquid glide, photon leader lines & transient arc preview
// - 24H / 7D / ALL time filter + real subsea fiber-optic cable toggle + perpetual background refresh

import { esc } from "../../shared/format.js";
import { motionStudy } from "../../shared/motion-study.js";
import {
  globeLoadingSkeleton,
  preloadWorldAtlas,
} from "../../shared/globe-skeleton.js";
import { request } from "../../shared/http.js";
import { icon } from "../../shared/ui.js";
import { featuredAssets } from "../../domain/assets.js";
import { globeSymbol, rankGlobeStocks } from "../../domain/globe-search.js";
import { buildMultiAssetComparison } from "../../domain/globe-comparison.js";
import { haversineKm } from "../../domain/globe-geography.js";
import { STRESS_TEST_SCENARIOS } from "../../domain/globe-stress-test.js";
import { CURATED_SATELLITES } from "../../domain/globe-satellites.js";
import {
  STARLINK_GATEWAYS,
  STARLINK_GATEWAY_BY_ID,
} from "../../domain/globe-starlink.js";
import { createGlobeEngine } from "./engine.js";
import {
  computeHoverPlacement,
  intMeta,
  renderDetailModal,
  renderFeedLedger,
  renderHoverCardContent,
  renderInfrastructureDirectory,
  renderInfrastructureDirectoryList,
  renderLayerTelemetryDock,
  renderLeftHUD,
  renderSatLightbox,
  renderSearchDropdown,
  renderTimelineScrubber,
} from "./hud.js";

const DEFAULT_BELLWETHERS = ["NVDA", "AAPL", "XOM", "RHM.DE", "TSM"];
const COMPARE_HEX = [0x4de8b4, 0x5ce1ff, 0xf5a352];
const PINNED_LABEL_IDS = new Set([
  "hormuz",
  "suez",
  "bab-el-mandeb",
  "ukraine-black-sea",
  "taiwan-strait",
  "panama",
  "malacca",
  "us-tariff-corridor",
]);

const INT_FILTERS = [
  ["ALL", "All", "is-all"],
  ["OSINT", "OSINT", "is-osint"],
  ["FININT", "FININT", "is-finint"],
  ["GEOINT", "GEOINT", "is-geoint"],
  ["CYBINT", "CYBINT", "is-cybint"],
  ["HUMINT", "HUMINT", "is-humint"],
];

export function mountGlobe(
  root,
  {
    model,
    go,
    initialPage,
    params,
    writeContext,
    ready,
    authenticated = true,
    onSignIn = null,
  } = {},
) {
  const isAuthor = Boolean(model?.currentUser?.author);
  let destroyed = false;
  let engine = null;
  let overview = null;

  let viewMode = "global"; // "global" | "portfolio"
  let stockProfile = null;
  let compareProfiles = [];
  let loadingStock = null;
  let stockRequest = null;
  const dossierViews = new Map();
  let inspectedSymbol = "";

  let activeIntFilter = "ALL";
  let timeWindow = "ALL"; // "24H" | "7D" | "ALL"
  const layers = {
    weather: false,
    satellites: false,
    conflicts: false,
    subsea: false,
    energy: false,
    chokepoints: false,
    vessels: false,
    refineries: false,
    fabs: false,
    cloud: false,
    catalysts: false,
  };
  let satSummary = null;
  let satOrbits = null;
  let satLoading = false;
  let satPollTimer = null;
  let satFollowUpTimer = null;
  let starlinkPayload = null;
  let starlinkLoading = false;
  let starlinkLoadedAt = 0;
  let starlinkFollowUpTimer = null;
  let savedNonStarlinkToggles = null;
  let satPlaying = false;
  let satPlayRaf = 0;
  let satPlayLastTs = 0;
  let followSatId = null;
  let lastSatTelemetry = null;
  let satLightbox = null;
  let satAutoSurface = false;
  let pendingSatFocusId = null;
  let satPassesDetail = null;
  let satPassesLoading = false;
  let satPassesToken = 0;
  const satConfig = {
    mode: "clouds", // "clouds" | "viirs-day" | "thermal" | "viirs-night" | "orbits" | "starlink"
    showOrbits: true,
    showSwaths: true,
    showTerminator: true,
    showThermal: true,
    showStarlink: false,
    starlinkFilter: "all", // "all" | "dtc" | "core53" | "gen43" | "polar" | "low33" | "raising"
    showStarlinkTrails: true,
    showStarlinkTrain: true,
    showStarlinkCone: true,
    showStarlinkBeams: true,
    showStarlinkGateways: false,
    roleFilter: "all", // "all" | "optical" | "sar" | "geo" | "station"
    thermalFilter: "all", // "all" | "conflict" | "industrial" | "mine" | "wildfire"
    framePos: 0,
    viirsDateOffset: 1, // 1 = yesterday (full global), 0 = today (NRT swath)
    selectedSatId: "sat-s2c",
    selectedStarlinkId: null,
    selectedGatewayId: null,
  };
  let weatherSummary = null;
  let weatherLoading = false;
  let weatherFollowUpTimer = null;
  let weatherPollTimer = null;
  let weatherPointDetail = null;
  let weatherPointLoading = false;
  let weatherPointToken = 0;
  let weatherPlaying = false;
  let weatherPlayRaf = 0;
  let weatherPlayLastTs = 0;
  const weatherConfig = {
    layer: "composite", // composite | wind | jet | precip | temp | clouds
    showIsobars: true,
    showClouds: true,
    showStreams: true,
    showCenters: true,
    showTerminator: false,
    forecastPos: 0,
  };
  const conflictConfig = {
    filter: "all", // "all" | "wars" | "insurgencies" | "flashpoints"
    showUnrest: false, // Domestic civil unrest / protests (Non-War) is OFF by default!
  };
  let surfaceMode = "obsidian"; // "obsidian" | "terrain" | "physical"
  let terrainTilt = true;
  let activeDockTab = null;
  let dockCollapsed = false;
  let lastTerrainTelemetry = null;
  let lastTerrainHudMs = 0;
  let layersMenuOpen = false;
  let activeDirectory = null; // "chokepoints" | "cloud" | "energy" | "subsea" | null
  let dirSubTab = "";
  let dirQuery = "";
  let dirSort = "";
  let dirLimit = 120;
  let lastDirFrameKey = "";
  let timelineOpen = false;
  let historyDays = 30;
  let historyData = null;
  let timelineScrubPct = 100;
  let selection = null;
  let entityDetail = null;
  let entityLoading = false;
  let entityToken = 0;
  let voyageRequest=null, replayBase=null, followShip=false, staleTimer=null;
  let historyToken=0;

  let autoOrbit = !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  let refreshingFeeds = false;
  let autoRefreshTimer = null;
  let vesselPollTimer = null;
  let vesselPollBusy = false;
  let vesselLiveSync = { lastSyncAt: 0, movedCount: 0, polls: 0 };

  // Interactive pointer-safe hover card state with dot-to-dot liquid glide
  let activeHoverMarker = null;
  let hoveredStackById = new Map();
  let hoverCardLocked = false;
  let hoverGraceActive = false;
  let hoverLeaveTimer = null;
  let hoverClearTimer = null;
  let hoverShowRaf = 0;
  let glideTimer = null;
  let dossierCloseTimer = null;
  let directoryCloseTimer = null;
  let searchCloseTimer = null;
  let revealSafetyTimer = null;
  let loaderCleanupTimer = null;
  let lastRenderedModalId = null;
  let lastDockMounted = false;
  let lastDirMounted = false;
  let lastSearchMounted = false;
  let globeRevealed = false;
  const labelNodes = new Map();

  let searchOpen = false;
  let searchQuery = "";
  let searchResults = null;
  let searchTimer = null;
  let searchRequest = null;
  let searchTask = null;
  let searchHighlight = "";
  let comparing = false;

  let solarLighting = false;
  let rulerActive = false;
  let rulerPoints = [];
  let mobileDrawerOpen = false;
  let aviationEnabled = false;
  let aviationPollTimer = null;

  function renderRulerBar() {
    const bar = root.querySelector("#globe-ruler-bar");
    if (!bar) return;
    if (!rulerActive) {
      bar.hidden = true;
      bar.innerHTML = "";
      return;
    }
    let totalKm = 0;
    for (let i = 0; i < rulerPoints.length - 1; i++) {
      totalKm += haversineKm(rulerPoints[i], rulerPoints[i + 1]);
    }
    const nm = totalKm / 1.852;
    const flightHr = totalKm / 870;
    const seaDays = nm / (14 * 24);
    bar.hidden = false;
    bar.innerHTML =
      rulerPoints.length < 2
        ? `<span class="globe-ruler-hint">Ruler active · Click ${rulerPoints.length === 0 ? "two points" : "a second point"} on the globe to measure distance &amp; transit</span><button type="button" data-ruler-clear>Clear</button>`
        : `<span><strong>${Math.round(totalKm).toLocaleString()} km</strong> · ${Math.round(nm).toLocaleString()} nm · Flight ${flightHr.toFixed(1)}h · 14 kt direct ~${seaDays.toFixed(1)}d</span><button type="button" data-ruler-clear>Clear</button>`;
  }

  function applyPreset(preset) {
    if (preset === "portfolio") {
      layers.chokepoints = true;
      layers.energy = false;
      layers.vessels = false;
      layers.conflicts = true;
      layers.subsea = false;
      layers.weather = false;
      layers.satellites = false;
      layers.cloud = false;
      layers.refineries = false;
      layers.fabs = false;
    } else if (preset === "energy") {
      layers.energy = true;
      layers.chokepoints = true;
      layers.vessels = true;
      layers.refineries = true;
      layers.conflicts = false;
      layers.subsea = false;
      layers.cloud = false;
      layers.fabs = false;
      syncVesselPoller();
    } else if (preset === "warroom") {
      layers.conflicts = true;
      layers.chokepoints = true;
      layers.vessels = true;
      layers.weather = false;
      layers.subsea = false;
      layers.energy = false;
      layers.cloud = false;
      if (!aviationEnabled) toggleAviationLayer();
      syncVesselPoller();
    } else if (preset === "tech") {
      layers.subsea = true;
      layers.cloud = true;
      layers.fabs = true;
      layers.chokepoints = true;
      layers.energy = false;
      layers.vessels = false;
      layers.conflicts = false;
      layers.refineries = false;
    } else if (preset === "orbit") {
      layers.weather = true;
      layers.satellites = true;
      activeDockTab = "satellites";
    } else if (preset === "maritime") {
      if (activeStockProfiles().length) clearStock();
      layers.vessels = true;
      layers.chokepoints = true;
      activeDockTab = "vessels";
      activeDirectory = null;
      dockCollapsed = false;
      timelineOpen = false;
      updateTimeButtons();
    }
    syncWeatherPoller();
    syncSatPoller();
    syncVesselPoller();
    updateLayerControls();
    syncScene();
  }

  async function refreshAviation() {
    if (!aviationEnabled || destroyed) return;
    try {
      const data = await request("/api/globe/layers/aviation");
      if (destroyed || !aviationEnabled) return;
      engine?.setAviation?.(data?.aircraft || []);
      const badge = root.querySelector("[data-aviation-badge]");
      if (badge) badge.textContent = data?.count ? `${data.count} LIVE` : "ON";
    } catch {
      const badge = root.querySelector("[data-aviation-badge]");
      if (badge) badge.textContent = "ERR";
    }
  }

  function toggleAviationLayer() {
    aviationEnabled = !aviationEnabled;
    clearInterval(aviationPollTimer);
    aviationPollTimer = null;
    const badge = root.querySelector("[data-aviation-badge]");
    if (!aviationEnabled) {
      engine?.setAviation?.([]);
      if (badge) badge.textContent = "OFF";
      return;
    }
    if (badge) badge.textContent = "…";
    refreshAviation();
    aviationPollTimer = setInterval(() => {
      if (!document.hidden && !destroyed && aviationEnabled) refreshAviation();
    }, 45_000);
  }

  // Keep the focused controls stable. A closed or replaced panel owns its
  // old result node, so a late request can never reopen it or overwrite a newer one.
  function openTool(title, loading, tabs = "") {
    const slot = root.querySelector("#globe-tools-modal-slot");
    slot.innerHTML = `<div class="globe-tools-modal${tabs ? " is-wide" : ""}" role="dialog" aria-label="${esc(title)}">
      <div class="globe-tools-head">
        <h3>${esc(title)}</h3>
        <button type="button" data-close-tools-modal aria-label="Close">×</button>
      </div>
      ${tabs ? `<div class="globe-stress-tabs">${tabs}</div>` : ""}
      <div data-tool-result aria-busy="true"><p class="globe-tools-sub" role="status">${esc(loading)}</p></div>
    </div>`;
    const panel = slot.firstElementChild;
    panel.querySelector(tabs ? '[aria-pressed="true"]' : "[data-close-tools-modal]")
      ?.focus({ preventScroll: true });
    return panel;
  }

  function closeTool() {
    root.querySelector("#globe-tools-modal-slot")?.replaceChildren();
    const trigger = [...root.querySelectorAll("[data-toggle-layers-menu]")]
      .find((button) => button.getClientRects().length);
    trigger?.focus({ preventScroll: true });
  }

  async function openHydroGaugesModal() {
    const panel = openTool("River and canal gauges", "Checking water levels on the Rhine and Mississippi…");
    const result = panel.querySelector("[data-tool-result]");
    try {
      const data = await request("/api/globe/layers/hydro-gauges");
      if (destroyed || !panel.isConnected) return;
      const rows = (data?.gauges || [])
        .map(
          (g) => `<div class="globe-tool-row is-${esc(g.status || "normal")}">
            <div>
              <strong>${esc(g.shortName || g.name)}</strong>
              <small>${esc(g.thresholdNote || "")} · ${esc(g.provenance || "")}</small>
            </div>
            <div class="globe-tool-metric">
              <b>${esc(String(g.value))} ${esc(g.unit)}</b>
              <button type="button" data-stress-fly="${g.lat},${g.lon},1.45">Locate</button>
            </div>
          </div>`,
        )
        .join("");
      result.innerHTML = `<div class="globe-tool-list">${rows || '<p class="globe-tools-sub">No water levels available.</p>'}</div>`;
    } catch {
      result.innerHTML = '<p class="globe-tools-sub" role="alert">Water levels are unavailable. Try again later.</p>';
    } finally {
      result.removeAttribute("aria-busy");
    }
  }

  async function openStressTestModal(scenarioId = "hormuz-30d") {
    const tabs = STRESS_TEST_SCENARIOS.map(
      (s) => `<button type="button" class="globe-stress-tab ${s.id === scenarioId ? "is-active" : ""}" aria-pressed="${s.id === scenarioId}" data-stress-scenario="${esc(s.id)}">${esc(s.shortTitle)}</button>`,
    ).join("");
    const panel = openTool("Portfolio stress test", "Estimating exposure by holding…", tabs);
    const result = panel.querySelector("[data-tool-result]");
    try {
      const res = await request(`/api/globe/stress-test/${encodeURIComponent(scenarioId)}`);
      if (destroyed || !panel.isConnected) return;
      const sc = res.scenario;
      const imp = res.portfolioImpact || {};
      const fmtEur = new Intl.NumberFormat("de-DE", {
        style: "currency",
        currency: "EUR",
        maximumFractionDigits: 0,
        signDisplay: "exceptZero",
      }).format;
      const fmtPct = (n) => `${n >= 0 ? "+" : ""}${Number(n || 0).toFixed(1)}%`;
      const holdingRows = (res.impactedHoldings || [])
        .map(
          (h) => `<div class="globe-tool-row is-${h.direction === "tailwind" ? "normal" : "elevated"}">
            <div>
              <strong>${esc(h.symbol)} <small>(${h.weightPct}%)</small></strong>
              <small>${esc(h.name)}${h.directCorridorHit ? " · Direct corridor linkage" : " · Sector transmission"}</small>
            </div>
            <div class="globe-tool-metric">
              <b>${fmtPct(h.basePct)} (${fmtEur(h.baseImpactEur)})</b>
              <small>Band: ${fmtPct(h.lowPct)} to ${fmtPct(h.stressPct)}</small>
            </div>
          </div>`,
        )
        .join("");
      const priced = res.hasPortfolio && res.totalValueEur > 0;
      const impact = priced
        ? `<div class="globe-stress-kpis">
            <div><span>Exposed weight</span><strong>${res.exposedWeightPct}%</strong></div>
            <div><span>Concentration</span><strong class="is-${esc(res.spofRating)}">${res.spofScore}/100</strong></div>
            <div><span>Base impact</span><strong>${fmtPct(imp.basePct)}<small>${fmtEur(imp.baseEur)}</small></strong></div>
            <div><span>Stress range</span><strong>${fmtPct(imp.lowPct)}<small>to ${fmtPct(imp.stressPct)}</small></strong></div>
          </div>`
        : !isSignedIn()
          ? '<button type="button" class="globe-mini-pill" data-globe-signin>Sign in to estimate portfolio impact</button>'
          : `<p class="globe-tools-sub">${res.hasPortfolio ? "Waiting for portfolio prices." : "Add a holding to estimate portfolio impact."} <a href="#/portfolio">View portfolio</a></p>`;
      panel.querySelector("h3").textContent = sc.title;
      result.innerHTML = `
        <button type="button" class="globe-stress-fly" data-stress-fly="${sc.center.lat},${sc.center.lon},${sc.center.distance}">Show on map ${icon("arrowRight")}</button>
        ${impact}
        <div class="globe-stress-macro">
          <span><b>Oil:</b> ${esc(sc.macroShocks?.brentUsdDelta || "—")}</span>
          <span><b>Gas:</b> ${esc(sc.macroShocks?.euGasPct || "—")}</span>
          <span><b>Freight:</b> ${esc(sc.macroShocks?.freightPct || "—")}</span>
          ${sc.rerouteDeltaDays ? `<span><b>Reroute:</b> +${sc.rerouteDeltaDays}d transit</span>` : ""}
        </div>
        <p class="globe-tools-sub">${esc(sc.rerouteNote || "")}</p>
        ${priced ? `<div class="globe-tool-list">${holdingRows || '<p class="globe-tools-sub">No holdings match this scenario.</p>'}</div>` : ""}
        <div class="globe-stress-hedges"><span>Illustrative Hedge Basket:</span> ${(res.hedgeCandidates || []).map((sym) => `<code>${esc(sym)}</code>`).join(" ")}</div>
        <p class="globe-tools-disclaimer">${esc(res.disclaimer || "")}</p>`;
    } catch {
      result.innerHTML = '<p class="globe-tools-sub" role="alert">Unable to run this scenario. Select a scenario to retry.</p>';
    } finally {
      result.removeAttribute("aria-busy");
    }
  }

  async function copyExactPermalink() {
    const cam = engine?.getCameraState?.();
    const qs = new URLSearchParams();
    if (cam) {
      qs.set("lat", String(cam.lat));
      qs.set("lon", String(cam.lon));
      qs.set("d", String(cam.distance));
    }
    const enabled = Object.keys(layers).filter((k) => layers[k]);
    if (enabled.length) qs.set("layers", enabled.join(","));
    if (layers.satellites) {
      qs.set("mode", "satellites");
      qs.set("satMode", satConfig.mode);
    }
    if (timeWindow !== "ALL") qs.set("window", timeWindow);
    if (activeDockTab && layers[activeDockTab]) qs.set("deck", activeDockTab);
    if (cam?.pitchDeg) qs.set("pitch", String(cam.pitchDeg));
    if (cam?.headingDeg) qs.set("heading", String(cam.headingDeg));
    if (!terrainTilt) qs.set("tilt", "0");
    if (surfaceMode !== "obsidian") qs.set("ground", surfaceMode);
    if (solarLighting) qs.set("solar", "1");
    if (selection?.type === "vessel") qs.set("node", selection.id);
    else if (stockProfile?.symbol) qs.set("symbol", stockProfile.symbol);
    const url = `${location.origin}/#/globe?${qs.toString()}`;
    try {
      await navigator.clipboard.writeText(url);
      const badge = root.querySelector("[data-permalink-badge]");
      if (badge) {
        badge.textContent = "Copied!";
        setTimeout(() => {
          if (!destroyed && badge.isConnected) badge.textContent = "Link";
        }, 1800);
      }
    } catch {
      const slot = root.querySelector("#globe-tools-modal-slot");
      slot.innerHTML = `<div class="globe-tools-modal" role="dialog" aria-label="Copy globe view">
          <div class="globe-tools-head"><h3>Copy globe view</h3><button type="button" data-close-tools-modal aria-label="Close">×</button></div>
          <input aria-label="Globe link" readonly value="${esc(url)}" style="width:100%"></div>`;
      slot.querySelector("input").select();
    }
  }

  // Preserve any pre-mounted orbital skeleton node so its CSS animations keep running with zero stutter
  const preservedLoader = root.querySelector("#globe-loader");
  if (preservedLoader) preservedLoader.remove();

  root.innerHTML = `<div class="globe-shell is-booting">
    <div class="globe-stage" id="globe-stage"></div>
    <div class="globe-recovery" role="status">Restoring the 3D view. Search and dossiers remain available.</div>
    <div class="globe-labels-layer" id="globe-labels" aria-hidden="true"></div>
    <div class="globe-wx-probe" id="globe-wx-probe" aria-hidden="true"></div>

    <div class="globe-hover-layer" id="globe-hover-layer">
      <svg class="globe-leader-svg" id="globe-leader-svg" aria-hidden="true">
        <polyline id="globe-leader-line" fill="none" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" />
        <circle id="globe-leader-ring" r="7.5" fill="none" stroke-width="1" />
        <circle id="globe-leader-dot" r="3.4" />
        <circle id="globe-leader-end" r="2.2" />
      </svg>
      <div class="globe-hover-card" id="globe-hover-card" aria-hidden="true"></div>
    </div>

    <div class="globe-top-left">
      <div class="globe-brand-block" id="globe-brand">
        <div class="globe-brand-title">Global Intelligence</div>
        <div class="globe-brand-sub">Initializing Multi-INT feeds...</div>
      </div>
      <div class="globe-stock-rail" id="globe-stock-rail" aria-label="Portfolio & quick asset focus"></div>
    </div>

    <div class="globe-top-right">
      <div class="globe-search-box" id="globe-search-box">
        ${icon("research", "globe-search-icon")}
        <input id="globe-search-input" type="text" role="combobox" aria-expanded="false" aria-controls="globe-search-list" aria-autocomplete="list" placeholder="Search stocks, ships, ports or events" autocomplete="off" spellcheck="false" aria-label="Search any stock, vessel, MMSI, IMO, port or event" />
        <kbd class="globe-kbd" aria-hidden="true">/</kbd>
      </div>
      <div class="globe-int-bar" id="globe-int-bar" role="tablist" aria-label="Intelligence discipline filter">
        ${INT_FILTERS.map(
          ([id, label, cls]) =>
            `<button type="button" role="tab" class="globe-int-tab ${cls} ${id === "ALL" ? "is-active" : ""}" data-int-filter="${id}">${label}</button>`,
        ).join("")}
      </div>
      <div id="globe-search-dropdown-slot"></div>
    </div>

    <div id="globe-left-slot"></div>
    <div id="globe-modal-slot"></div>
    <div id="globe-timeline-slot"></div>
    <div id="globe-layer-dock-slot"></div>
    <div id="globe-directory-slot"></div>
    <div id="globe-sat-lightbox-slot"></div>
    <div id="globe-tools-modal-slot"></div>
    <div class="globe-ruler-bar" id="globe-ruler-bar" hidden></div>

    <div class="globe-bottom-center" role="toolbar" aria-label="Globe camera, time window, and infrastructure controls">
      <div class="globe-compact-bar">
        <button type="button" data-tray="layers" aria-expanded="false">Layers</button>
        <button type="button" data-toggle-layers-menu data-map-tools aria-controls="globe-layers-popover" aria-expanded="false">Map tools</button>
        <button type="button" data-close-tray hidden>Done</button>
      </div>
      <div class="globe-layers-popover" id="globe-layers-popover" aria-hidden="true" inert>
        <div class="globe-quick-actions">
          <button type="button" data-tray="view" aria-expanded="false">View</button>
          <button type="button" data-toggle-layer="vessels" aria-pressed="false">Ships</button>
          <button type="button" data-mobile-drawer aria-expanded="false">Feed</button>
        </div>
        <div class="globe-layers-head">OBSERVATORY PRESETS</div>
        <div class="globe-preset-row">
          <button type="button" class="globe-preset-chip" data-preset="portfolio">Portfolio</button>
          <button type="button" class="globe-preset-chip" data-preset="energy">Energy</button>
          <button type="button" class="globe-preset-chip" data-preset="warroom">War Room</button>
          <button type="button" class="globe-preset-chip" data-preset="tech">Tech</button>
          <button type="button" class="globe-preset-chip" data-preset="maritime">Maritime</button>
          <button type="button" class="globe-preset-chip" data-preset="orbit">Orbit</button>
        </div>
        <div class="globe-layers-head">ADDITIONAL OVERLAYS &amp; TOOLS</div>
        <button type="button" class="globe-layer-item" data-open-directory="macro"><span class="globe-layer-dot" style="background:#f3cf74"></span><span>Central Banks &amp; Macro Matrix</span><em data-macro-matrix-badge>Matrix</em></button>
        <button type="button" class="globe-layer-item" data-toggle-layer="fabs"><span class="globe-layer-dot" style="background:#c696ff"></span><span>Fabs &amp; Critical Minerals</span><em>OFF</em></button>
        <button type="button" class="globe-layer-item" data-toggle-layer="catalysts"><span class="globe-layer-dot" style="background:#ffe17d"></span><span>Macro Catalyst Calendar</span><em>OFF</em></button>
        <button type="button" class="globe-layer-item" data-toggle-aviation><span class="globe-layer-dot" style="background:#ff7b42"></span><span>Live Military / VIP Aviation (ADS-B)</span><em data-aviation-badge>OFF</em></button>
        <button type="button" class="globe-layer-item" data-open-hydro-gauges><span class="globe-layer-dot" style="background:#4de8b4"></span><span>River &amp; Canal Hydro Gauges</span><em>Live</em></button>
        ${authenticated ? `<a class="globe-layer-item" href="#/markets?view=heatmap&amp;map=globe"><span class="globe-layer-dot" style="background:#ffc75a"></span><span>Global hub heatmap</span><em>Markets</em></a>` : ""}
        <button type="button" class="globe-layer-item" data-open-stress-test><span class="globe-layer-dot" style="background:#ff5c7a"></span><span>Portfolio Supply-Chain Stress Test</span><em>Sim</em></button>
        <button type="button" class="globe-layer-item" data-copy-permalink><span class="globe-layer-dot" style="background:#5ce1ff"></span><span>Copy Globe View Link</span><em data-permalink-badge>Link</em></button>
        <button type="button" class="globe-layer-item" data-globe-snapshot><span class="globe-layer-dot" style="background:#a78bfa"></span><span>${isAuthor ? "Capture Snapshot (PNG + Studio)" : "Download High-Res PNG Snapshot"}</span><em data-snapshot-badge>PNG</em></button>
      </div>
      <div class="globe-control-pill">
        <button type="button" data-zoom="0.34" title="Zoom out (-)" aria-label="Zoom out">${icon("minus")}</button>
        <button type="button" data-zoom="-0.34" title="Zoom in (+)" aria-label="Zoom in">${icon("plus")}</button>
        <button type="button" data-reset-cam title="Reset view" aria-label="Reset view">${icon("refresh")}</button>
        <button type="button" data-compass-reset class="globe-compass-btn" title="Compass North / Reset tilt (N)" aria-label="Reset North and tilt"><span class="globe-compass-needle" id="globe-compass-needle">N</span></button>
        <button type="button" data-toggle-solar title="Toggle Live Solar Day/Night Terminator" aria-label="Toggle Live Solar Day/Night">☀</button>
        <button type="button" data-toggle-ruler title="Measure direct great-circle distance" aria-label="Measure distance">⌖</button>
        <button type="button" data-toggle-orbit class="is-active" title="Toggle auto-orbit" aria-label="Toggle auto-orbit">${icon("compass")}</button>
      </div>
      <div class="globe-ground-pill" role="group" aria-label="Ground surface display mode">
        <span class="globe-ground-label">GROUND</span>
        <button type="button" class="is-active" data-surface-mode="obsidian" title="Dark Obsidian observatory base">Obsidian</button>
        <button type="button" data-surface-mode="terrain" title="Tactical 3D Topography: DEM ridges, Swiss hillshade, contours, 4K & live OSM HD rivers & lakes">Topo</button>
        <button type="button" data-surface-mode="physical" title="High-Fidelity 3D Earth: satellite imagery + Swiss hillshade + 3D relief + surface-integrated rivers & lakes">3D Earth</button>
      </div>
      <div class="globe-layer-pill" role="group" aria-label="Intelligence layers and timeline">
        <button type="button" class="globe-dock-layer-btn is-weather" data-toggle-layer="weather" title="Toggle Global Weather Intel mode: live 0.25° NOAA GFS winds, 2K NASA/EUMETSAT satellite IR & 3-layer volumetric clouds, precipitation, isobars, cyclones & 72h forecast"><i></i>Weather</button>
        <button type="button" class="globe-dock-layer-btn is-satellite" data-toggle-layer="satellites" title="Toggle Orbital GEOINT: seamless 10-min 5-satellite IR cloud motion ring, single-sensor 375m VIIRS daily & Night Lights, 60fps SGP4 orbits, NASA FIRMS thermal anomalies & 10m Copernicus optical/SAR passes"><i></i>Live Sat</button>
        <button type="button" class="globe-dock-layer-btn is-conflicts" data-toggle-layer="conflicts" title="Toggle Global Conflicts intel mode: real-time theaters, sovereign borders, involved nations & live wires"><i></i>Conflicts</button>
        <span class="globe-pill-sep" aria-hidden="true"></span>
        <button type="button" class="globe-dock-layer-btn is-subsea" data-toggle-layer="subsea" title="Toggle live TeleGeography subsea fiber cables & coastal landing stations"><i></i>Subsea</button>
        <button type="button" class="globe-dock-layer-btn is-energy" data-toggle-layer="energy" title="Toggle strategic oil/gas/HVDC pipelines, live GIE gas sites, EU power grids & energy hubs"><i></i>Energy</button>
        <button type="button" class="globe-dock-layer-btn is-cloud" data-toggle-layer="cloud" title="Toggle hyperscale cloud/AI regions, live PeeringDB data centers & live PCH IXPs"><i></i>Cloud & AI</button>
        <button type="button" class="globe-dock-layer-btn is-chokepoint" data-toggle-layer="chokepoints" title="Toggle IMF PortWatch maritime chokepoints & live daily AIS transits"><i></i>Straits</button>
        <button type="button" class="globe-dock-layer-btn is-vessels" data-toggle-layer="vessels" title="Explore the AIS vessel sample and select a ship to inspect its track"><i></i>Vessels</button>
        <button type="button" class="globe-dock-layer-btn is-refineries" data-toggle-layer="refineries" title="Toggle global Oil, Gas/LNG, Petrochem, Rare Earths & Critical Metals refineries (Climate TRACE + flagship I/O profiles)"><i></i>Refineries</button>
        <span class="globe-pill-sep" aria-hidden="true"></span>
        <button type="button" data-toggle-layers-menu>More</button>
        <span class="globe-pill-sep" aria-hidden="true"></span>
        <button type="button" data-time-window="24H">24H</button>
        <button type="button" data-time-window="7D">7D</button>
        <button type="button" data-time-window="ALL" class="is-active">All</button>
        <button type="button" data-toggle-timeline>Timeline</button>
      </div>
    </div>

    <div id="globe-bottom-right-slot"></div>
  </div>`;

  const shellEl = root.querySelector(".globe-shell");
  if (preservedLoader) {
    shellEl.append(preservedLoader);
  } else {
    shellEl.insertAdjacentHTML(
      "beforeend",
      globeLoadingSkeleton("Syncing Multi-INT feeds & world atlas…", 36),
    );
  }
  let loaderEl = shellEl.querySelector("#globe-loader");

  function setLoaderStage(text, pct) {
    if (!loaderEl || globeRevealed) return;
    const statusEl = loaderEl.querySelector("[data-globe-loader-status]");
    const barEl = loaderEl.querySelector("[data-globe-loader-progress]");
    if (statusEl && text) statusEl.textContent = text;
    if (barEl && Number.isFinite(pct)) barEl.style.setProperty("--gl-pct", `${pct}%`);
  }

  function revealGlobe() {
    if (globeRevealed || destroyed) return;
    globeRevealed = true;
    clearTimeout(revealSafetyTimer);
    setLoaderStage("Telemetry online", 100);
    shellEl.classList.remove("is-booting");
    shellEl.classList.add("is-ready");
    if (loaderEl) {
      const node = loaderEl;
      node.classList.add("is-leaving");
      node.setAttribute("aria-hidden", "true");
      clearTimeout(loaderCleanupTimer);
      loaderCleanupTimer = setTimeout(() => {
        node.remove();
        if (loaderEl === node) loaderEl = null;
      }, 480);
    }
  }

  setLoaderStage("Syncing Multi-INT feeds & world atlas…", 42);

  const stageEl = root.querySelector("#globe-stage");
  const labelsEl = root.querySelector("#globe-labels");
  const wxProbeEl = root.querySelector("#globe-wx-probe");
  const hoverLayerEl = root.querySelector("#globe-hover-layer");
  const leaderSvg = root.querySelector("#globe-leader-svg");
  const leaderLine = root.querySelector("#globe-leader-line");
  const leaderRing = root.querySelector("#globe-leader-ring");
  const leaderDot = root.querySelector("#globe-leader-dot");
  const leaderEnd = root.querySelector("#globe-leader-end");
  const hoverCardEl = root.querySelector("#globe-hover-card");
  const brandEl = root.querySelector("#globe-brand");
  const stockRailEl = root.querySelector("#globe-stock-rail");
  const leftSlot = root.querySelector("#globe-left-slot");
  const modalSlot = root.querySelector("#globe-modal-slot");
  const timelineSlot = root.querySelector("#globe-timeline-slot");
  const layerDockSlot = root.querySelector("#globe-layer-dock-slot");
  const directorySlot = root.querySelector("#globe-directory-slot");
  const satLightboxSlot = root.querySelector("#globe-sat-lightbox-slot");
  const layersPopover = root.querySelector("#globe-layers-popover");
  const bottomRightSlot = root.querySelector("#globe-bottom-right-slot");
  const searchInput = root.querySelector("#globe-search-input");
  const searchDropdownSlot = root.querySelector("#globe-search-dropdown-slot");

  let markerById = new Map();

  function timelineCutoffMs() {
    if (!timelineOpen || timelineScrubPct >= 100) return Date.now();
    const spanMs = historyDays * 86_400_000;
    const startMs = historyData?.sinceMs??Date.now() - spanMs;
    return startMs + (spanMs * timelineScrubPct) / 100;
  }

  function passesTimeWindow(ts) {
    if (!ts) return true;
    if (timelineOpen) {
      const cutoff = timelineCutoffMs();
      const startMs = historyData?.sinceMs??Date.now() - historyDays * 86_400_000;
      return ts >= startMs && ts <= cutoff;
    }
    if (timeWindow === "ALL") return true;
    const ms = timeWindow === "24H" ? 24 * 3_600_000 : 7 * 86_400_000;
    return Date.now() - ts <= ms;
  }

  function matchesIntFilter(intType, filter = activeIntFilter) {
    if (filter === "ALL") return true;
    if (intType === "ORIGIN") return true;
    if (intType === "PORTFOLIO") return filter === "ALL";
    if (filter === "CYBINT")
      return intType === "CYBINT" || intType === "TECHINT";
    if (filter === "GEOINT")
      return intType === "GEOINT" || intType === "MASINT";
    if (filter === "OSINT")
      return intType === "OSINT" || intType === "SOCMINT";
    return intType === filter;
  }

  function nodeMatchesIntFilter(node, exp = null, filter = activeIntFilter) {
    if (filter === "ALL") return true;
    // When inspecting a stock, match strictly against the stock's own exposure discipline
    if (exp) {
      return matchesIntFilter(exp.intType || "OSINT", filter);
    }
    const primaryInt = node.intType || "OSINT";
    if (matchesIntFilter(primaryInt, filter)) return true;
    if (filter === "OSINT") return (node.liveHeadlines?.length || 0) > 0;
    if (filter === "FININT")
      return (
        (node.macroMetrics?.length || 0) > 0 ||
        (node.capitolFilings?.length || 0) > 0
      );
    if (filter === "GEOINT") return (node.nearbyGeoint?.length || 0) > 0;
    if (filter === "CYBINT") return (node.relatedCyber?.length || 0) > 0;
    if (filter === "HUMINT") return (node.journalRefs?.length || 0) > 0;
    return false;
  }

  function activeStockProfiles() {
    if (compareProfiles.length >= 2) return compareProfiles;
    if (stockProfile) return [stockProfile];
    return [];
  }

  function countSignalsForFilter(filter) {
    const activeProfiles = activeStockProfiles();
    if (activeProfiles.length) {
      const seen = new Set();
      let total = 0;
      for (const p of activeProfiles) {
        for (const e of p.exposures || []) {
          const key = e.nodeId || e.id;
          if (seen.has(key)) continue;
          if (!matchesIntFilter(e.intType || "OSINT", filter)) continue;
          seen.add(key);
          total += 1;
        }
      }
      return total;
    }
    if (!overview) return 0;
    const count = (arr, defaultType) =>
      (arr || []).filter(
        (item) =>
          matchesIntFilter(item?.intType || defaultType, filter) &&
          passesTimeWindow(item?.publishedAt),
      ).length;
    return (
      count(overview.seismicEvents, "GEOINT") +
      count(overview.earthEvents, "GEOINT") +
      count(overview.stormTracks, "GEOINT") +
      count(overview.volcanoEvents, "GEOINT") +
      count(overview.cyberEvents, "CYBINT") +
      count(overview.icsEvents, "CYBINT") +
      count(overview.cloudIncidents, "CYBINT") +
      count(overview.iodaOutages, "CYBINT") +
      count(overview.osintEvents, "OSINT") +
      count(overview.centralBankEvents, "FININT") +
      count(overview.policyEvents, "FININT") +
      count(overview.maritimeEvents, "GEOINT") +
      count(overview.sec8kEvents, "FININT") +
      count(overview.socmintEvents, "SOCMINT") +
      (matchesIntFilter("HUMINT", filter) ? overview.journalPins?.length || 0 : 0)
    );
  }

  function buildAllMarkers() {
    const activeProfiles = activeStockProfiles();
    const stockFocused = activeProfiles.length > 0;
    const activeSymbols = new Set(activeProfiles.map((p) => p.symbol));
    const exposedIds = new Set(
      activeProfiles.flatMap((p) =>
        (p.exposures || []).map((e) => e.nodeId || e.id),
      ),
    );
    const primaryExpById = new Map(
      (stockProfile?.exposures || []).map((e) => [e.nodeId || e.id, e]),
    );
    const pf = overview?.portfolio;
    const filteredDiscipline = activeIntFilter !== "ALL";

    const list = [];
    const addedNodeIds = new Set();

    // 1. Canonical strategic nodes (when a stock is selected, ONLY show its exposed nodes!)
    for (const n of overview?.nodes || []) {
      const exp =
        primaryExpById.get(n.id) ||
        (stockFocused
          ? activeProfiles
              .flatMap((p) => p.exposures || [])
              .find((e) => (e.nodeId || e.id) === n.id) || null
          : null);
      const isExposed = exposedIds.has(n.id);
      if (stockFocused && !isExposed) continue;
      const isPfShared =
        !stockFocused && viewMode === "portfolio" && !!pf?.portfolioByNodeId?.[n.id];
      if (!nodeMatchesIntFilter(n, exp)) continue;
      const intType =
        filteredDiscipline
          ? activeIntFilter
          : exp?.intType || n.intType || "OSINT";
      addedNodeIds.add(n.id);
      list.push({
        id: n.id,
        type: "node",
        intType,
        severity:
          n.status === "critical"
            ? "critical"
            : n.status === "elevated"
              ? "elevated"
              : "normal",
        name: n.name,
        shortName: n.shortName,
        subtitle: n.connection,
        lat: n.lat,
        lon: n.lon,
        highlighted: isExposed || isPfShared || filteredDiscipline,
        stockChannel: exp ? `${exp.direction.toUpperCase()} · ${exp.channel}` : "",
        pinLabel:
          isExposed ||
          isPfShared ||
          filteredDiscipline ||
          (!stockFocused && PINNED_LABEL_IDS.has(n.id)),
        data: n,
      });
    }

    // 1b. Stock-specific dynamic exposure nodes not in canonical overview.nodes (direct CISA CVE / Journal / OSINT nodes)
    if (stockFocused) {
      for (const p of activeProfiles) {
        for (const exp of p.exposures || []) {
          const key = exp.nodeId || exp.id;
          if (addedNodeIds.has(key)) continue;
          if (!matchesIntFilter(exp.intType || "OSINT")) continue;
          addedNodeIds.add(key);
          list.push({
            id: key,
            type: exp.kind === "cybint" ? "cyber" : exp.kind === "journal" ? "journal" : "node",
            intType: exp.intType || "OSINT",
            severity: exp.status === "critical" ? "critical" : exp.status === "elevated" ? "elevated" : "normal",
            name: exp.name,
            shortName: exp.shortName || exp.name,
            subtitle: exp.channel,
            lat: exp.lat,
            lon: exp.lon,
            highlighted: true,
            stockChannel: `${exp.direction.toUpperCase()} · ${exp.channel}`,
            pinLabel: true,
            data: {
              ...exp,
              liveHeadlines: exp.headlines || [],
              relatedCyber: exp.cyberRefs || [],
              nearbyGeoint: exp.geointRefs || [],
              capitolFilings: exp.disclosures || [],
            },
          });
        }
      }
    }

    // 2. Portfolio Constellation Hub Beacons (Global/Portfolio observatory only)
    if (!stockFocused && !filteredDiscipline && pf?.holdingHubs?.length) {
      for (const hub of pf.holdingHubs) {
        const first = hub.members[0];
        list.push({
          id: hub.id,
          type: "portfolio-hub",
          intType: "PORTFOLIO",
          severity: "normal",
          weightPct: hub.totalWeightPct,
          name:
            hub.members.length === 1
              ? `${first.symbol} · ${first.name}`
              : `${hub.members.length} Portfolio Holdings`,
          shortName:
            hub.members.length === 1
              ? first.symbol
              : `${first.symbol} +${hub.members.length - 1}`,
          subtitle: `${hub.totalWeightPct}% of portfolio · ${hub.label}`,
          lat: hub.lat,
          lon: hub.lon,
          pinLabel: true,
          data: hub,
        });
      }
    }

    // 3. Live GEOINT (USGS Seismic + NASA EONET) — global observatory only (in stock mode, proximate alerts attach inside the stock's exposed node dossiers so zero unrelated wildfires/quakes clutter the stock map)
    if (!stockFocused) {
      for (const [idx, q] of (overview?.seismicEvents || []).entries()) {
        if (!matchesIntFilter("GEOINT") || !passesTimeWindow(q.publishedAt)) continue;
        list.push({
          id: q.id,
          type: "seismic",
          intType: "GEOINT",
          severity: q.severity,
          name: q.name,
          shortName: q.shortName,
          subtitle: q.subType,
          lat: q.lat,
          lon: q.lon,
          magnitude: q.magnitude,
          publishedAt: q.publishedAt,
          liveEvent: true,
          pinLabel: q.magnitude >= 5.8 || (activeIntFilter === "GEOINT" && idx < 4),
          data: q,
        });
      }
      for (const [idx, e] of (overview?.earthEvents || []).entries()) {
        if (!matchesIntFilter("GEOINT") || !passesTimeWindow(e.publishedAt)) continue;
        list.push({
          id: e.id,
          type: "earth",
          intType: "GEOINT",
          severity: e.severity,
          name: e.name,
          shortName: e.shortName,
          subtitle: e.subType,
          lat: e.lat,
          lon: e.lon,
          publishedAt: e.publishedAt,
          liveEvent: true,
          pinLabel: activeIntFilter === "GEOINT" && idx < 3,
          data: e,
        });
      }
    }

    // 4. Live CYBINT (US CISA KEV) — when stock is selected, ONLY CVEs directly tied to this stock!
    for (const [idx, c] of (overview?.cyberEvents || []).entries()) {
      const relevant = c.symbol && activeSymbols.has(c.symbol);
      if (stockFocused && !relevant) continue;
      if (!matchesIntFilter("CYBINT") || !passesTimeWindow(c.publishedAt)) continue;
      if (addedNodeIds.has(`cybint-${c.cveId}`)) continue;
      list.push({
        id: c.id,
        type: "cyber",
        intType: "CYBINT",
        severity: c.severity,
        name: c.name,
        shortName: c.shortName,
        subtitle: c.subType,
        lat: c.lat,
        lon: c.lon,
        publishedAt: c.publishedAt,
        liveEvent: true,
        highlighted: relevant || activeIntFilter === "CYBINT",
        pinLabel: relevant || (activeIntFilter === "CYBINT" && idx < 6),
        data: c,
      });
    }

    // 5. Live OSINT, Central Bank FININT & SOCMINT Dispatches (global observatory only; stock OSINT lives on its exposed nodes)
    if (!stockFocused) {
      for (const [idx, cb] of (overview?.centralBankEvents || []).slice(0, 6).entries()) {
        if (!matchesIntFilter("FININT") || !passesTimeWindow(cb.publishedAt)) continue;
        list.push({
          id: cb.id,
          type: "central-bank",
          intType: "FININT",
          severity: cb.severity,
          name: cb.name,
          shortName: cb.shortName,
          subtitle: cb.subType,
          lat: cb.lat,
          lon: cb.lon,
          publishedAt: cb.publishedAt,
          liveEvent: true,
          highlighted: activeIntFilter === "FININT",
          pinLabel: activeIntFilter === "FININT" && idx < 4,
          data: cb,
        });
      }
      for (const [idx, o] of (overview?.osintEvents || []).slice(0, 12).entries()) {
        if (!matchesIntFilter("OSINT") || !passesTimeWindow(o.publishedAt)) continue;
        list.push({
          id: o.id,
          type: "osint",
          intType: "OSINT",
          severity: o.severity,
          name: o.name,
          shortName: o.shortName,
          subtitle: o.subType,
          lat: o.lat,
          lon: o.lon,
          publishedAt: o.publishedAt,
          liveEvent: true,
          pinLabel: activeIntFilter === "OSINT" && idx < 5,
          data: o,
        });
      }
      for (const [idx, s] of (overview?.socmintEvents || []).slice(0, 5).entries()) {
        if (!matchesIntFilter("OSINT") || !passesTimeWindow(s.publishedAt)) continue;
        list.push({
          id: s.id,
          type: "socmint",
          intType: "SOCMINT",
          severity: s.severity,
          name: s.name,
          shortName: s.shortName,
          subtitle: s.subType,
          lat: s.lat,
          lon: s.lon,
          publishedAt: s.publishedAt,
          liveEvent: true,
          pinLabel: activeIntFilter === "OSINT" && idx < 2,
          data: s,
        });
      }
    }

    // 6. HUMINT (Published Reentry Journal Editions) — strictly linked to stock when selected
    for (const j of overview?.journalPins || []) {
      const linked = (j.symbols || []).some((sym) => activeSymbols.has(sym));
      if (stockFocused && !linked) continue;
      if (!matchesIntFilter("HUMINT")) continue;
      list.push({
        id: `journal:${j.id}`,
        type: "journal",
        intType: "HUMINT",
        severity: "normal",
        name: j.title,
        shortName: "Journal",
        subtitle: `Reentry Journal · ${j.place}`,
        lat: j.lat,
        lon: j.lon,
        publishedAt: j.publishedAt,
        highlighted: linked || activeIntFilter === "HUMINT",
        pinLabel: linked || activeIntFilter === "HUMINT",
        data: j,
      });
    }

    // 6b. Tier-1 Official Policy, Maritime/Energy, Active Storms, Volcanoes, Cloud Outages, IODA BGP, CISA ICS & SEC 8-K
    if (!stockFocused) {
      const addLiveBatch = (arr, defaultType, defaultInt, maxItems = 8, pinFirst = 2) => {
        let added = 0;
        for (const item of arr || []) {
          const iType = item.intType || defaultInt;
          if (!matchesIntFilter(iType) || !passesTimeWindow(item.publishedAt)) continue;
          list.push({
            id: item.id,
            type: item.type || defaultType,
            intType: iType,
            severity: item.severity || "normal",
            name: item.name,
            shortName: item.shortName || defaultInt,
            subtitle: item.subType || item.provenance,
            lat: item.lat,
            lon: item.lon,
            publishedAt: item.publishedAt,
            liveEvent: true,
            highlighted: item.severity === "critical" || activeIntFilter !== "ALL",
            pinLabel:
              item.severity === "critical" ||
              (activeIntFilter !== "ALL" && added < pinFirst),
            data: item,
          });
          added++;
          if (added >= maxItems) break;
        }
      };

      addLiveBatch(overview?.stormTracks, "storm", "GEOINT", 6, 4);
      addLiveBatch(overview?.volcanoEvents, "volcano", "GEOINT", 8, 2);
      addLiveBatch(overview?.policyEvents, "policy", "FININT", 8, 2);
      addLiveBatch(overview?.maritimeEvents, "maritime", "GEOINT", 8, 2);
      addLiveBatch(overview?.cloudIncidents, "cloud-incident", "CYBINT", 8, 3);
      addLiveBatch(overview?.iodaOutages, "ioda-outage", "CYBINT", 6, 3);
      addLiveBatch(overview?.icsEvents, "ics", "CYBINT", 6, 2);
      addLiveBatch(overview?.sec8kEvents, "sec-8k", "FININT", 6, 2);

      // Archived historical events from SQLite when Timeline Scrubber is active
      if (timelineOpen && historyData?.events?.length) {
        const existingIds = new Set(list.map((m) => m.id));
        for (const ev of historyData.events) {
          if (existingIds.has(ev.id)) continue;
          if (!matchesIntFilter(ev.intType || "OSINT") || !passesTimeWindow(ev.publishedAt))
            continue;
          existingIds.add(ev.id);
          list.push({
            id: ev.id,
            type: ev.type || "osint",
            intType: ev.intType || "OSINT",
            severity: ev.severity || "normal",
            name: ev.name || ev.headline || "Archived Signal",
            shortName: ev.shortName || ev.intType || "Signal",
            subtitle: ev.subType || ev.provenance || "Archived Multi-INT",
            lat: ev.lat,
            lon: ev.lon,
            publishedAt: ev.publishedAt,
            liveEvent: true,
            pinLabel: false,
            data: ev,
          });
        }
      }
    } else {
      // In stock focus mode, ALSO surface any direct Cloud Incidents, CISA ICS, or SEC 8-K matching this exact stock!
      const directStockLive = [
        ...(overview?.cloudIncidents || []),
        ...(overview?.icsEvents || []),
        ...(overview?.sec8kEvents || []),
      ].filter(
        (ev) =>
          ev.symbol &&
          activeSymbols.has(ev.symbol) &&
          matchesIntFilter(ev.intType || "FININT") &&
          passesTimeWindow(ev.publishedAt),
      );
      for (const ev of directStockLive) {
        list.push({
          id: ev.id,
          type: ev.type || "sec-8k",
          intType: ev.intType || "FININT",
          severity: ev.severity || "elevated",
          name: ev.name,
          shortName: ev.shortName || ev.symbol,
          subtitle: ev.subType || ev.provenance,
          lat: ev.lat,
          lon: ev.lon,
          publishedAt: ev.publishedAt,
          liveEvent: true,
          highlighted: true,
          pinLabel: true,
          data: ev,
        });
      }
    }

    // 6c. Toggleable Physical Infrastructure & Macro Catalyst Layers
    // (When a stock is selected, ONLY show infrastructure/catalysts directly linked to that stock!)
    const matchesSelectedStock = (item) => {
      if (!stockFocused) return true;
      if ((item.symbols || []).some((sym) => activeSymbols.has(sym))) return true;
      if (item.nodeId && exposedIds.has(item.nodeId)) return true;
      return false;
    };

    if (layers.chokepoints) {
      for (const cp of overview?.maritimeChokepoints || []) {
        if (!matchesSelectedStock(cp)) continue;
        // Canonical strategic chokepoints already have enriched liveTransit attached; render all remaining global straits cleanly
        if (cp.canonicalNodeId && addedNodeIds.has(cp.canonicalNodeId)) continue;
        list.push({
          id: cp.id,
          type: "chokepoint",
          intType: "CHOKEPOINT",
          severity:
            Number.isFinite(cp.deltaVsBaselinePct) && cp.deltaVsBaselinePct <= -20
              ? "elevated"
              : "normal",
          name: cp.name,
          shortName: cp.shortName,
          subtitle: cp.tradeShare,
          lat: cp.lat,
          lon: cp.lon,
          highlighted: true,
          pinLabel:
            ["cp-gibraltar", "cp-dover", "cp-bosporus", "cp-cape-good-hope", "cp-oresund", "cp-luzon", "cp-lombok", "cp-korea-strait", "cp-kerch", "cp-bering"].includes(cp.id) ||
            stockFocused,
          data: cp,
        });
      }
    }
    if (layers.subsea) {
      for (const hub of overview?.subseaLandings || []) {
        if (!matchesSelectedStock(hub)) continue;
        list.push({
          id: hub.id,
          type: "subsea-landing",
          intType: "SUBSEA",
          severity: "normal",
          name: hub.name,
          shortName: hub.shortName,
          subtitle: hub.subType,
          lat: hub.lat,
          lon: hub.lon,
          highlighted: true,
          pinLabel: hub.cablesCount >= 14 || stockFocused,
          data: hub,
        });
      }
    }
    if (layers.energy) {
      for (const term of overview?.energyTerminals || []) {
        if (!matchesSelectedStock(term)) continue;
        list.push({
          id: term.id,
          type: "infra-energy",
          intType: "ENERGY",
          severity: "normal",
          name: term.name,
          shortName: term.shortName,
          subtitle: term.subType,
          lat: term.lat,
          lon: term.lon,
          highlighted: true,
          pinLabel: true,
          data: term,
        });
      }
    }
    if (layers.fabs && stockFocused) {
      for (const hub of overview?.fabMinerals || []) {
        if (!hub.flagship || !matchesSelectedStock(hub)) continue;
        list.push({
          id: hub.id,
          type: "infra-fab",
          intType: hub.category === "fab" ? "FABS" : hub.category === "battery" ? "MIN_BATTERY" : "MIN_REE_U",
          severity: "normal",
          name: hub.name,
          shortName: hub.shortName,
          subtitle: hub.subType,
          lat: hub.lat,
          lon: hub.lon,
          highlighted: true,
          pinLabel: true,
          data: hub,
        });
      }
    }
    if (layers.cloud) {
      for (const reg of overview?.cloudRegions || []) {
        if (!matchesSelectedStock(reg)) continue;
        list.push({
          id: reg.id,
          type: "infra-cloud",
          intType: reg.isAiSupercluster ? "AI" : "CLOUD",
          powerGw: reg.powerGw || 0.4,
          severity: reg.status === "critical" ? "critical" : reg.status === "elevated" ? "elevated" : "normal",
          name: reg.name,
          shortName: reg.shortName,
          subtitle: reg.subType,
          lat: reg.lat,
          lon: reg.lon,
          highlighted: true,
          pinLabel: !!reg.isAiSupercluster || reg.powerGw >= 1.1 || stockFocused,
          data: reg,
        });
      }
      // Surface Top 16 Live Global PCH IXPs (with measured Tbps throughput!) in global Cloud & AI mode
      if (!stockFocused) {
        for (const [idx, ix] of (overview?.topIxps || []).slice(0, 16).entries()) {
          list.push({
            id: ix.id,
            type: "ixp",
            intType: "IXP",
            severity: "normal",
            name: ix.name,
            shortName: `${ix.shortName.split(/\s+/)[0]} ${ix.peakTbps.toFixed(1)}T`,
            subtitle: `${ix.city}, ${ix.country} · ${ix.peakTbps.toFixed(2)} Tbps peak · ${ix.peers} ASNs`,
            lat: ix.lat,
            lon: ix.lon,
            highlighted: idx < 6,
            pinLabel: idx < 5,
            data: ix,
          });
        }
      }
    }
    if (layers.conflicts) {
      const filteredTheaters = (overview?.conflictTheaters || []).filter((t) => {
        if (conflictConfig.filter === "wars") return t.status === "war";
        if (conflictConfig.filter === "insurgencies") {
          return t.status === "active" || t.status === "emerging";
        }
        if (conflictConfig.filter === "flashpoints") {
          return t.status === "flashpoint" || t.status === "escalated";
        }
        return true;
      });
      for (const t of filteredTheaters) {
        const statusLabel =
          t.status === "war"
            ? "ACTIVE WAR"
            : t.status === "active"
              ? "ARMED CONFLICT"
              : t.status === "emerging"
                ? "EMERGING CRISIS"
                : t.status === "escalated"
                  ? "ESCALATED FLASHPOINT"
                  : "FLASHPOINT (NO WAR)";
        const idxLbl = t.indexLabel || (t.status === "flashpoint" || t.status === "escalated" ? "Tension" : "Intensity");
        list.push({
          id: `conflict:${t.id}`,
          type: "conflict-theater",
          intType:
            t.status === "war" || t.status === "active" || t.status === "emerging"
              ? "CONFLICT"
              : "FLASHPOINT",
          severity: t.severity || "critical",
          name: t.name,
          shortName: t.shortName,
          subtitle: `${statusLabel} · ${t.region} · ${idxLbl} ${t.intensity}/100`,
          lat: t.lat,
          lon: t.lon,
          highlighted: t.status === "war",
          pinLabel: t.status === "war" || t.intensity >= 74,
          data: t,
        });
      }
    }
    if (layers.weather) {
      for (const a of (weatherSummary?.alerts || []).slice(0, stockFocused ? 8 : 24)) {
        if (stockFocused && a.code !== "TC" && a.severity !== "critical") continue;
        list.push({
          id: a.id,
          type: "weather-alert",
          intType: "WEATHER",
          severity: a.severity || "elevated",
          name: a.name,
          shortName: a.shortName || a.name.slice(0, 16),
          subtitle: `${a.provenance} · ${a.category}`,
          lat: a.lat,
          lon: a.lon,
          publishedAt: a.publishedAt,
          liveEvent: true,
          highlighted: a.code === "TC" || a.severity === "critical",
          pinLabel: a.code === "TC" || a.severity === "critical",
          data: a,
        });
      }
      if (weatherConfig.showCenters && !stockFocused) {
        for (const c of weatherSummary?.pressureCenters || []) {
          list.push({
            id: c.id,
            type: "weather-center",
            intType: "WEATHER",
            severity: c.severity || "normal",
            name: c.name,
            shortName: c.shortName,
            subtitle: `${c.kind === "L" ? "Low-Pressure Cyclone" : "High-Pressure Ridge"} · ${c.hpa} hPa · Max ${c.maxWindKt} kt`,
            lat: c.lat,
            lon: c.lon,
            highlighted: c.kind === "L" && c.hpa <= 980,
            pinLabel: false, // Rendered as dedicated meteorological H/L glyphs in handleFrame
            data: c,
          });
        }
      }
    }
    if (layers.catalysts) {
      for (const cat of overview?.macroCatalysts || []) {
        if (!matchesSelectedStock(cat)) continue;
        list.push({
          id: cat.id,
          type: "catalyst",
          intType: "CATALYST",
          severity: cat.daysAway <= 3 ? "elevated" : "normal",
          name: cat.title,
          shortName: `${cat.shortName} · ${cat.daysAway}d`,
          subtitle: `${cat.category} · ${cat.city}`,
          lat: cat.lat,
          lon: cat.lon,
          highlighted: true,
          pinLabel: true,
          data: cat,
        });
      }
    }

    // 7. Focused Stock / Compare HQ Origin Beacons
    for (const [idx, p] of activeProfiles.entries()) {
      if (!p.origin) continue;
      list.push({
        id: `stock-origin:${p.symbol}`,
        type: "stock-origin",
        intType: "ORIGIN",
        severity: "normal",
        colorHex: activeProfiles.length >= 2 ? COMPARE_HEX[idx % 3] : 0xffffff,
        name: `${p.symbol} · ${p.name}`,
        shortName: p.symbol,
        subtitle: p.origin.label,
        lat: p.origin.lat,
        lon: p.origin.lon,
        pinLabel: true,
        data: p,
      });
    }

    if (selection?.type === "port" && isFix(selection))
      list.push({...selection, shortName:selection.name, pinLabel:true, highlighted:true});
    markerById = new Map(list.map((m) => [m.id, m]));
    return list;
  }

  function buildActiveArcs() {
    if (compareProfiles.length >= 2) {
      return compareProfiles.flatMap((p, idx) =>
        (p.arcs || [])
          .filter((a) => matchesIntFilter(a.intType))
          .map((a) => ({ ...a, colorHex: COMPARE_HEX[idx % 3] })),
      );
    }
    if (stockProfile) {
      return (stockProfile.arcs || []).filter((a) =>
        matchesIntFilter(a.intType),
      );
    }
    return [];
  }

  function totalLiveSignalCount() {
    return countSignalsForFilter(activeIntFilter);
  }

  function isSignedIn() {
    return authenticated && overview?.authenticated !== false;
  }

  function renderBrandAndRail() {
    const pf = overview?.portfolio;
    const hasPortfolio = isSignedIn() && (pf?.holdingCount || 0) > 0;

    if (compareProfiles.length >= 2) {
      brandEl.innerHTML = `<div class="globe-brand-title">Asset Compare <span>${compareProfiles.map((p) => esc(p.symbol)).join(" vs ")}</span></div>
        <div class="globe-brand-sub">Shared vulnerabilities & geopolitical hedges</div>
        <div class="globe-brand-actions">
          <button type="button" class="globe-mini-pill" data-clear-stock>${icon("close")} Exit Compare</button>
          ${compareProfiles.length < 3 ? '<button type="button" class="globe-mini-pill" data-start-compare>Add asset</button>' : ""}
          ${compareProfiles.map((p) => `<button type="button" class="globe-mini-pill" data-open-dossier="${esc(p.symbol)}">${esc(p.symbol)}</button>`).join("")}
        </div>`;
    } else if (stockProfile) {
      brandEl.innerHTML = `<div class="globe-brand-title">${esc(stockProfile.symbol)} <span>Global Intelligence</span></div>
        <div class="globe-brand-sub">${esc(stockProfile.name)} · ${esc(stockProfile.origin.label)}</div>
        <div class="globe-brand-actions">
          <button type="button" class="globe-mini-pill" data-clear-stock>${icon("close")} Back</button>
          ${selection?.type !== "stock-origin" ? '<button type="button" class="globe-mini-pill" data-open-dossier>Dossier</button>' : ""}
          <button type="button" class="globe-mini-pill" data-start-compare="${esc(stockProfile.symbol)}">${icon("plus")} Compare</button>
          ${isSignedIn() ? `<a class="globe-mini-pill" href="#/explore?symbol=${encodeURIComponent(stockProfile.symbol)}">Research ${icon("arrowRight")}</a>` : ""}
          ${isAuthor ? `<button type="button" class="globe-mini-pill" data-draft-in-studio="stock">${icon("plus")} Draft in Studio</button>` : ""}
        </div>`;
    } else {
      const liveCount = Object.values(overview?.feeds || {}).filter(
        (v) => v === "live",
      ).length;
      const newCount = overview?.visit?.newSinceLastVisit || 0;
      brandEl.innerHTML = `<div class="globe-brand-title">Global Intelligence</div>
        <div class="globe-brand-sub"><span class="globe-live-dot"></span>${totalLiveSignalCount()} live signals · ${liveCount} active INT feeds${newCount > 0 ? ` <span class="globe-new-pill">+${newCount} new</span>` : ""}</div>
        ${
          hasPortfolio
            ? `<div class="globe-mode-switch" role="tablist" aria-label="Observatory mode">
                <button type="button" role="tab" class="${viewMode === "global" ? "is-active" : ""}" data-view-mode="global">Global</button>
                <button type="button" role="tab" class="${viewMode === "portfolio" ? "is-active" : ""}" data-view-mode="portfolio">My Portfolio (${pf.holdingCount})</button>
              </div>`
            : !isSignedIn() && onSignIn
              ? `<div class="globe-brand-actions">
                  <button type="button" class="globe-mini-pill" data-globe-signin>Sign in to map portfolio ${icon("arrowRight")}</button>
                </div>`
              : ""
        }`;
    }

    // Show user's actual portfolio holdings FIRST in the quick rail (with % weights!),
    // padded with global bellwethers only if the user has <5 holdings
    const pfChips = (pf?.holdings || []).slice(0, 6).map((h) => ({
      symbol: h.symbol,
      weightPct: h.weightPct,
      inPortfolio: true,
    }));
    const chips = [
      ...pfChips,
      ...DEFAULT_BELLWETHERS.filter(
        (sym) => !pfChips.some((c) => c.symbol === sym),
      )
        .slice(0, Math.max(0, 5 - pfChips.length))
        .map((symbol) => ({ symbol, weightPct: null, inPortfolio: false })),
    ];

    stockRailEl.innerHTML = chips
      .map(
        (c) =>
          `<button type="button" class="globe-rail-chip ${c.inPortfolio ? "is-pf" : ""} ${stockProfile?.symbol === c.symbol || compareProfiles.some((p) => p.symbol === c.symbol) ? "is-active" : ""}" data-select-stock="${esc(c.symbol)}" data-preview-stock="${esc(c.symbol)}">${esc(c.symbol)}${c.weightPct ? ` <em>${Math.round(c.weightPct)}%</em>` : ""}</button>`,
      )
      .join("");
  }

  // ── Optical-Aperture Hover Card with Dot-to-Dot Liquid Glide ──────────────

  function activeFlagshipDockCount() {
    if (timelineOpen) return 0;
    if (activeStockProfiles().length > 0) return Number(layers.weather);
    return (
      Number(layers.weather) +
      Number(layers.conflicts) +
      Number(surfaceMode !== "obsidian") +
      Number(layers.subsea) +
      Number(layers.energy) +
      Number(layers.cloud) +
      Number(layers.chokepoints) +
      Number(layers.vessels) +
      Number(layers.refineries) +
      Number(layers.fabs)
    );
  }

  function bottomDockClearance() {
    if (timelineOpen) return 168;
    if (
      activeDirectory &&
      (!activeStockProfiles().length ||
        activeDirectory === "weather" ||
        activeDirectory === "satellites" ||
        activeDirectory === "macro")
    )
      return 426;
    const n = activeFlagshipDockCount();
    if (n === 0) return 78;
    if (dockCollapsed) return 112;
    if (layers.weather && (activeDockTab === "weather" || !activeDockTab || activeStockProfiles().length > 0)) {
      return 238;
    }
    return 186;
  }

  function getOverlaySize() {
    return {
      width: hoverLayerEl?.clientWidth || shellEl?.clientWidth || stageEl.clientWidth || 1,
      height: hoverLayerEl?.clientHeight || shellEl?.clientHeight || stageEl.clientHeight || 1,
    };
  }

  function positionHoverVisuals(
    screenX,
    screenY,
    marker,
    { animateDraw = false, preserveSide = false } = {},
  ) {
    const rect = getOverlaySize();
    const measuredW = hoverCardEl.offsetWidth || null;
    const measuredH = hoverCardEl.offsetHeight || 310;
    const preferLeft =
      preserveSide && hoverCardEl.dataset.side
        ? hoverCardEl.dataset.side === "left"
        : null;
    const { cardX, cardY, kneeX, kneeY, anchorX, anchorY, goLeft } =
      computeHoverPlacement(screenX, screenY, rect.width, rect.height, measuredH, {
        bottomClearance: bottomDockClearance(),
        rightClearance: selection ? 384 : 18,
        preferLeft,
        measuredWidth: measuredW,
      });
    const im = intMeta(marker.intType, marker.severity);

    hoverCardEl.style.transform = `translate3d(${cardX}px,${cardY}px,0)`;
    hoverCardEl.dataset.side = goLeft ? "left" : "right";

    leaderLine.setAttribute(
      "points",
      `${screenX.toFixed(1)},${screenY.toFixed(1)} ${kneeX.toFixed(1)},${kneeY.toFixed(1)} ${anchorX.toFixed(1)},${anchorY.toFixed(1)}`,
    );
    leaderLine.setAttribute("stroke", im.color);
    const seg1 = Math.hypot(kneeX - screenX, kneeY - screenY);
    const seg2 = Math.hypot(anchorX - kneeX, anchorY - kneeY);
    leaderLine.style.setProperty("--line-len", `${Math.max(10, seg1 + seg2).toFixed(1)}`);

    if (animateDraw) {
      leaderSvg.classList.remove("is-visible");
      void leaderSvg.getBoundingClientRect();
      leaderSvg.classList.add("is-visible");
    }

    leaderRing.setAttribute("cx", screenX.toFixed(1));
    leaderRing.setAttribute("cy", screenY.toFixed(1));
    leaderRing.setAttribute("stroke", im.color);
    leaderDot.setAttribute("cx", screenX.toFixed(1));
    leaderDot.setAttribute("cy", screenY.toFixed(1));
    leaderDot.setAttribute("fill", im.color);
    leaderEnd.setAttribute("cx", anchorX.toFixed(1));
    leaderEnd.setAttribute("cy", anchorY.toFixed(1));
    leaderEnd.setAttribute("fill", im.color);
  }

  function previewHoldingArcs(symbol) {
    const pfHolding = overview?.portfolio?.holdings?.find(
      (h) => h.symbol === symbol,
    );
    if (pfHolding?.arcs?.length) {
      engine?.setPreviewArcs(pfHolding.arcs);
    }
  }

  function syncNationHighlight(targetMarker = null) {
    const src =
      targetMarker &&
      (targetMarker.type === "conflict-theater" || targetMarker.type === "conflict-event")
        ? targetMarker
        : selection &&
            (selection.type === "conflict-theater" || selection.type === "conflict-event")
          ? selection
          : null;
    if (src?.data?.involvedNations?.length) {
      engine?.setHighlightedNations?.(src.data.involvedNations, {
        lat: src.lat ?? src.data.lat,
        lon: src.lon ?? src.data.lon,
      });
    } else {
      engine?.setHighlightedNations?.([], null);
    }
  }

  function showHoverCard(marker) {
    clearTimeout(hoverLeaveTimer);
    clearTimeout(hoverClearTimer);
    cancelAnimationFrame(hoverShowRaf);
    hoverGraceActive = false;
    if (!marker) return;
    const wasVisible = hoverCardEl.classList.contains("is-visible");
    const switched = activeHoverMarker?.id !== marker.id;

    // Illuminate sovereign nations involved whenever hovering a conflict theater or live conflict event!
    syncNationHighlight(marker);

    // If hovering a Portfolio Hub, transiently illuminate its holdings' exposure arcs!
    if (marker.type === "portfolio-hub" && marker.data?.members?.length) {
      const syms = new Set(marker.data.members.map((m) => m.symbol));
      const arcs = (overview?.portfolio?.holdings || [])
        .filter((h) => syms.has(h.symbol))
        .flatMap((h) => h.arcs || [])
        .slice(0, 12);
      engine?.setPreviewArcs(arcs);
    } else if (!stockProfile && compareProfiles.length < 2) {
      engine?.setPreviewArcs([]);
    }

    if (switched) {
      activeHoverMarker = marker;
      hoveredStackById = new Map(
        (marker.nearbyMarkers || []).map((nm) => [nm.id, nm]),
      );
      // Enable smooth liquid glide ONLY for the 190ms dot-to-dot transition, then lock 1:1 to 60fps
      clearTimeout(glideTimer);
      hoverCardEl.classList.toggle("is-gliding", wasVisible);
      if (wasVisible) {
        glideTimer = setTimeout(() => {
          hoverCardEl.classList.remove("is-gliding");
        }, 205);
      } else {
        hoverCardEl.classList.remove("is-visible");
      }
      const localWeather =
        layers.weather && Number.isFinite(marker.lat) && Number.isFinite(marker.lon)
          ? engine?.sampleWeatherAt?.(marker.lat, marker.lon)
          : null;
      hoverCardEl.innerHTML = renderHoverCardContent(marker, { localWeather, overview });
    }
    engine?.setExternalHover(marker.id);
    if (Number.isFinite(marker.screenX) && Number.isFinite(marker.screenY)) {
      positionHoverVisuals(marker.screenX, marker.screenY, marker, {
        animateDraw: switched,
        preserveSide: !switched && wasVisible,
      });
    }
    if (!wasVisible) {
      // Force starting optical-aperture state to commit before toggling .is-visible
      void hoverCardEl.offsetWidth;
    }
    hoverShowRaf = requestAnimationFrame(() => {
      hoverShowRaf = 0;
      if (destroyed || activeHoverMarker?.id !== marker.id) return;
      hoverCardEl.classList.add("is-visible");
      hoverCardEl.setAttribute("aria-hidden", "false");
      leaderSvg.classList.add("is-visible");
    });
  }

  function scheduleHideHover(immediate = false, delayMs = 270) {
    clearTimeout(hoverLeaveTimer);
    clearTimeout(hoverClearTimer);
    if (immediate) cancelAnimationFrame(hoverShowRaf);
    if (hoverCardLocked && !immediate) return;
    const hideNow = () => {
      cancelAnimationFrame(hoverShowRaf);
      hoverShowRaf = 0;
      hoverCardLocked = false;
      hoverGraceActive = false;
      hoverCardEl.classList.remove("is-visible", "is-gliding");
      hoverCardEl.setAttribute("aria-hidden", "true");
      leaderSvg.classList.remove("is-visible");
      engine?.setExternalHover(null);
      engine?.setPreviewArcs([]);
      syncNationHighlight(null);
      hoverClearTimer = setTimeout(() => {
        if (!hoverCardEl.classList.contains("is-visible")) {
          activeHoverMarker = null;
        }
      }, 210);
    };
    if (immediate) {
      hideNow();
    } else if (activeHoverMarker) {
      // Keep the projected anchor & pause auto-orbit during the pointer-to-card bridge
      hoverGraceActive = true;
      engine?.setExternalHover(activeHoverMarker.id);
      hoverLeaveTimer = setTimeout(hideNow, delayMs);
    }
  }

  hoverCardEl.addEventListener("pointerenter", () => {
    hoverCardLocked = true;
    hoverGraceActive = false;
    clearTimeout(hoverLeaveTimer);
    clearTimeout(hoverClearTimer);
    if (activeHoverMarker) engine?.setExternalHover(activeHoverMarker.id);
  });
  hoverCardEl.addEventListener("pointerleave", () => {
    hoverCardLocked = false;
    scheduleHideHover(false, 165);
  });

  let lastDockHtml = null;
  function renderLayerPanels() {
    const stockFocused = activeStockProfiles().length > 0;
    if (
      activeDirectory &&
      ((activeDirectory !== "macro" && !layers[activeDirectory]) ||
        timelineOpen ||
        (stockFocused &&
          activeDirectory !== "weather" &&
          activeDirectory !== "satellites" &&
          activeDirectory !== "macro"))
    ) {
      activeDirectory = null;
    }
    const dockHtml =
      !timelineOpen && !activeDirectory && (!stockFocused || layers.weather || layers.satellites)
        ? renderLayerTelemetryDock({
            layers: stockFocused ? { weather: layers.weather, satellites: layers.satellites } : layers,
            overview,
            vesselLiveSync,
            surfaceMode,
            terrainTilt,
            terrainTelemetry: lastTerrainTelemetry,
            weatherSummary,
            weatherConfig,
            weatherPlaying,
            weatherLoading,
            satSummary,
            satConfig,
            satPlaying,
            satLoading,
            starlinkLoading,
            satTelemetry: lastSatTelemetry,
            conflictConfig,
            followSatId,
            activeDockTab: stockFocused ? (layers.satellites ? "satellites" : "weather") : activeDockTab,
            dockCollapsed,
            animate: !lastDockMounted,
          })
        : "";
    if (dockHtml !== lastDockHtml) {
      lastDockHtml = dockHtml;
      layerDockSlot.innerHTML = dockHtml;
      const tabs = layerDockSlot.querySelector(".globe-deck-tabs");
      const active = tabs?.querySelector(".is-active");
      if (active) tabs.scrollLeft = active.offsetLeft - (tabs.clientWidth - active.clientWidth) / 2;
    }
    lastDockMounted = Boolean(dockHtml);

    if (
      activeDirectory &&
      !timelineOpen &&
      (!stockFocused ||
        activeDirectory === "weather" ||
        activeDirectory === "satellites" ||
        activeDirectory === "macro")
    ) {
      clearTimeout(directoryCloseTimer);
      const starlinkMatches =
        activeDirectory === "satellites" &&
        (dirSubTab === "starlink" || (!dirSubTab && satConfig.mode === "starlink"))
          ? engine?.searchStarlinks?.(dirQuery, { limit: 120, filter: "all" }) || []
          : null;
      const frameKey = `${activeDirectory}|${dirSubTab}|${dirSort}`;
      const existingList = directorySlot.querySelector("#globe-dir-list");
      if (existingList && frameKey === lastDirFrameKey) {
        const prevScroll = existingList.scrollTop;
        existingList.innerHTML = renderInfrastructureDirectoryList({
          layer: activeDirectory,
          subTab: dirSubTab,
          query: dirQuery,
          sortBy: dirSort,
          pageSize: dirLimit,
          overview,
          weatherSummary,
          satSummary,
          satTelemetry: lastSatTelemetry,
          starlinkMatches,
          selectedId: selection?.id || null,
        });
        existingList.scrollTop = prevScroll;
      } else {
        lastDirFrameKey = frameKey;
        directorySlot.innerHTML = renderInfrastructureDirectory({
          layer: activeDirectory,
          subTab: dirSubTab,
          query: dirQuery,
          sortBy: dirSort,
          pageSize: dirLimit,
          overview,
          weatherSummary,
          satSummary,
          satTelemetry: lastSatTelemetry,
          starlinkMatches,
          selectedId: selection?.id || null,
          animate: !lastDirMounted,
        });
      }
      lastDirMounted = true;
    } else {
      lastDirFrameKey = "";
      lastDirMounted = false;
      directorySlot.innerHTML = "";
    }
  }
  function renderInspector() {
    saveDossierPosition();
    shellEl.classList.toggle("has-dossier", Boolean(selection));
    const folded = selection?.type === "vessel" && !!selection.data?.folded;
    shellEl.classList.toggle("voyage-folded", folded);
    engine?.setInspectorActive?.(Boolean(selection), folded);
    if (selection) {
      clearTimeout(dossierCloseTimer);
      const existingModal = modalSlot.querySelector(".globe-modal:not(.is-closing)");
      const sameModal = Boolean(existingModal && lastRenderedModalId === selection.id);
      const focusVoyage = sameModal && document.activeElement?.dataset?.voyage;
      const evidenceOpen = sameModal && existingModal.querySelector(".voyage details")?.open;
      const activeTab = sameModal && document.activeElement?.dataset?.assetJump;
      const prevBodyScroll = sameModal
        ? existingModal.querySelector(".globe-modal-body")?.scrollTop || 0
        : 0;
      const slTel = engine?.getStarlinkTelemetry?.() || lastSatTelemetry?.starlink || null;
      const slCov =
        layers.satellites &&
        (satConfig.mode === "starlink" || satConfig.showStarlink || satConfig.showStarlinkGateways) &&
        slTel?.groundCoverage &&
        Number.isFinite(selection.lat) &&
        Math.abs(slTel.groundCoverage.lat - selection.lat) < 0.05 &&
        Math.abs(slTel.groundCoverage.lon - selection.lon) < 0.05
          ? slTel.groundCoverage
          : null;
      const portScene = selection.type === "node" && selection.data?.kind === "hub" && selection.data?.cargoMix?.containers > 0
        ? (sameModal && existingModal.querySelector("reentry-world")) || motionStudy("port")
        : null;
      modalSlot.innerHTML = renderDetailModal({
        selection,
        entityDetail: selection.type === "vessel" ? selection.data : entityDetail,
        entityLoading,
        weatherPointDetail,
        weatherPointLoading,
        satPassesDetail,
        satPassesLoading,
        starlinkTelemetry: slTel,
        starlinkCoverage: slCov,
        followSatId,
        countriesGeo: engine?.countriesGeo,
        corridors: overview?.corridors || [],
        stockProfile: stockProfile || compareProfiles.find((p) => p.symbol === inspectedSymbol),
        trackedStocks: overview?.trackedStocks || [],
        overview,
        authenticated: isSignedIn(),
        isAuthor,
        animate: !sameModal,
      });
      if (portScene) {
        const anchor = modalSlot.querySelector(".globe-kpi-3") || modalSlot.querySelector(".globe-modal-sub");
        anchor?.after(portScene);
      }
      if (selection.profile && selection.type === "stock-origin") {
        restoreDossierPosition();
        if (activeTab) modalSlot.querySelector('[aria-selected="true"]')?.focus({ preventScroll: true });
      } else if (sameModal && prevBodyScroll > 0) {
        const newBody = modalSlot.querySelector(".globe-modal-body");
        if (newBody) newBody.scrollTop = prevBodyScroll;
      }
      if (evidenceOpen && modalSlot.querySelector(".voyage details"))
        modalSlot.querySelector(".voyage details").open = true;
      if (focusVoyage)
        modalSlot.querySelector('[data-voyage="' + focusVoyage + '"]')?.focus({ preventScroll: true });
      lastRenderedModalId = selection.id;
    } else {
      lastRenderedModalId = null;
      modalSlot.innerHTML = "";
    }
  }

  function fleetForDisplay(stockFocused = activeStockProfiles().length > 0) {
    const ships = layers.vessels && !stockFocused ? overview?.vessels || [] : [];
    if (selection?.type !== "vessel" || !layers.vessels) return ships;
    const active = selection.data;
    const rest = ships.filter((v) => v.id !== selection.id);
    if (isFix(active) && active.replay == null) rest.push(active);
    return rest;
  }

  function updateVoyageOverlay() {
    let ship = layers.vessels && selection?.type === "vessel" ? selection.data : null;
    clearTimeout(staleTimer);
    if (ship?.seenAt && ship.replay == null) {
      const remaining = ship.seenAt + FRESH_MS - Date.now();
      if (remaining >= 0)
        staleTimer = setTimeout(() => {
          if (
            destroyed ||
            selection?.type !== "vessel" ||
            selection.data.replay != null ||
            selection.data.seenAt !== ship.seenAt
          )
            return;
          if (entityDetail) entityDetail = { ...entityDetail, route: null, live: false };
          showReport({ ...selection.data, route: null, live: false });
        }, remaining + 1);
      else if (ship.route) {
        ship = { ...ship, route: null, live: false };
        selection.data = ship;
      }
    }
    engine?.setVoyage?.(ship);
    shellEl.classList.toggle("has-voyage", !!ship);
  }

  function showReport(next, move = false, rerender = true) {
    if (selection?.type !== "vessel") return;
    const data = {
      ...next,
      follow: followShip,
      localChart: selection.data?.localChart || false,
      folded: selection.data?.folded || false,
    };
    const id = data.mmsi ? "ais:" + data.mmsi : selection.id;
    data.id = id;
    selection = {
      ...selection,
      id,
      name: data.name || selection.name,
      lat: data.lat,
      lon: data.lon,
      data,
    };
    engine?.setSelectedId?.(id);
    updateVoyageOverlay();
    if (!replayBase || !scrubbing) engine?.updateVesselsLive?.(fleetForDisplay());
    if ((move || followShip) && isFix(data)) engine?.flyTo(data.lat, data.lon, move ? 1.26 : null);
    if (rerender) renderInspector();
  }

  function reconcileShip(data) {
    const current = entityDetail || selection?.data;
    const freshest = overview?.vessels?.find((v) => v.mmsi === data.mmsi);
    const latest = preferredReport(preferredReport(data, current), freshest);
    const changed = latest && latest !== data;
    const merged = { ...current, ...data, kind: "vessel" };
    if (latest?.conflict === "Identity conflict")
      return { ...current, conflict: latest.conflict, route: null, live: false };
    if (data.unresolved) return { ...current, conflict: "Identity unavailable", route: null, live: false };
    const previousEnd = current?.segments?.at(-1)?.at(-1)?.seenAt;
    const incomingEnd = data.segments?.at(-1)?.at(-1)?.seenAt;
    if (
      (!data.historyAvailable || (previousEnd && previousEnd > (incomingEnd || 0))) &&
      current?.segments?.length
    ) {
      for (const field of [
        "segments",
        "trackDistanceNm",
        "trackPointsCount",
        "track",
        "departure",
        "simplified",
        "truncated",
      ])
        merged[field] = current[field];
    }
    if (changed) {
      for (const field of [
        "lat",
        "lon",
        "sog",
        "heading",
        "cog",
        "seenAt",
        "source",
        "conflict",
        "navStatus",
      ])
        merged[field] = latest[field];
      if (latest.destination !== merged.destination) {
        merged.destination = latest.destination;
        merged.eta = latest.eta;
        merged.nextCall = null;
        merged.route = null;
        if (merged.departure?.status === "Declared") merged.departure = null;
      }
      if (latest.lat !== data.lat || latest.lon !== data.lon) {
        merged.route = null;
        merged.nearestTerminal = null;
        merged.nearestChokepoint = null;
      }
    }
    if (!merged.seenAt || Date.now() - merged.seenAt > FRESH_MS || merged.conflict) merged.route = null;
    for (const field of ["name", "flag", "callsign", "imo", "vesselClass", "mmsi"])
      if (!merged[field] || (field === "name" && merged.name.startsWith("MMSI ")))
        merged[field] = current?.[field] || merged[field];
    merged.live = !!merged.seenAt && !merged.conflict && Date.now() - merged.seenAt <= FRESH_MS;
    return merged;
  }

  async function loadVoyage({ initial = false } = {}) {
    if (selection?.type !== "vessel") return;
    const requested = selection.id;
    const token = ++entityToken;
    voyageRequest?.abort();
    voyageRequest = new AbortController();
    const before = isFix(selection) || selection.keepCamera;
    entityLoading = true;
    if (!replayBase && initial) renderInspector();
    try {
      const data = await request(
        "/api/globe/entity/vessel/" + encodeURIComponent(requested.slice(4)),
        "GET",
        undefined,
        { signal: voyageRequest.signal, timeout: 18000 },
      );
      if (destroyed || token !== entityToken || selection?.id !== requested) return;
      entityLoading = false;
      entityDetail = reconcileShip(data);
      if (!replayBase) showReport(entityDetail, initial && !before);
    } catch {
      if (destroyed || token !== entityToken || selection?.id !== requested) return;
      entityLoading = false;
      entityDetail = {
        ...(entityDetail || selection.data),
        route: null,
        live: false,
        conflict: "Refresh unavailable",
      };
      if (!replayBase) showReport(entityDetail);
    } finally {
      if (token === entityToken) voyageRequest = null;
    }
  }

  let scrubbing = false;
  function replayReport(index, commit = true) {
    if (!(replayBase || entityDetail)?.segments?.length || selection?.type !== "vessel") return;
    replayBase ??= entityDetail;
    const reports = replayBase.trackPointsCount;
    const state = voyageAt(replayBase, Math.max(0, Math.min(index, reports - 1)));
    showReport({ ...state, reports }, false, commit);
    scrubbing = !commit;
    if (!commit) {
      const label = modalSlot.querySelector(".voyage-status span");
      if (label) label.textContent = "Replay";
      const clock = modalSlot.querySelector(".voyage time");
      if (clock) {
        clock.textContent = state.seenAt
          ? new Date(state.seenAt).toISOString().slice(5, 16).replace("T", " ") + " UTC"
          : "Time unknown";
        modalSlot
          .querySelector('[data-voyage="report"]')
          ?.setAttribute("aria-valuetext", clock.textContent);
      }
      const distance = modalSlot.querySelector(".voyage-miles b");
      if (distance) distance.textContent = state.trackDistanceNm.toFixed(1) + " nm";
    }
  }

  let sceneInputs = [];
  function syncScene({ preserveTimelineSlider = false } = {}) {
    updateVoyageOverlay();
    const markers = buildAllMarkers();
    const comparison = compareProfiles.length >= 2 ? buildMultiAssetComparison(compareProfiles) : null;

    const activeProfiles = activeStockProfiles();
    const stockFocused = activeProfiles.length > 0;
    const exposedIds = new Set(
      activeProfiles.flatMap((p) => (p.exposures || []).map((e) => e.nodeId || e.id)),
    );
    const activeSectors = new Set(activeProfiles.map((p) => p.sector));

    const showCorridors = activeIntFilter === "ALL" || activeIntFilter === "GEOINT";
    const visibleCorridors = !showCorridors
      ? []
      : stockFocused
        ? (overview?.corridors || []).filter(
            (c) =>
              exposedIds.has(c.from) ||
              exposedIds.has(c.to) ||
              c.chokepoints?.some((id) => exposedIds.has(id)),
          )
        : overview?.corridors || [];

    const showFiber =
      (layers.subsea || activeIntFilter === "CYBINT") &&
      (!stockFocused ||
        activeSectors.has("cloud") ||
        activeSectors.has("tech") ||
        activeSectors.has("semis"));
    const showPipes = layers.energy && (!stockFocused || activeSectors.has("energy"));
    const activeStorms = (() => {
      const base =
        !stockFocused && (activeIntFilter === "ALL" || activeIntFilter === "GEOINT")
          ? overview?.stormTracks || []
          : [];
      if (!layers.weather) return base;
      const globalTracks = weatherSummary?.cycloneTracks || [];
      const seenTrack = new Set(base.map((s) => s.id));
      return [...base, ...globalTracks.filter((t) => !seenTrack.has(t.id))];
    })();

    const energyFacilities =
      layers.energy && !stockFocused
        ? [
            ...(overview?.gieLngTerminals || []).map((t) => ({
              ...t,
              facilityKind: "lng",
            })),
            ...(overview?.gieStorageFacilities || []).map((f) => ({
              ...f,
              facilityKind: "storage",
            })),
          ]
        : [];

    // Keep GPU buffers when only a drawer, probe or playback control changed.
    // Marker membership can change between overview revisions as events age out.
    const inputs = [
      engine,
      overview,
      viewMode,
      activeIntFilter,
      timeWindow,
      historyData,
      timelineOpen,
      timelineScrubPct,
      selection?.id,
      ...activeProfiles,
      weatherSummary,
      satSummary,
      JSON.stringify(layers),
      JSON.stringify(conflictConfig),
      markers.map((m) => [m.id, m.lat, m.lon, m.severity, m.intType].join("/")).join("|"),
    ];
    if (inputs.length !== sceneInputs.length || inputs.some((item, i) => item !== sceneInputs[i])) {
      sceneInputs = inputs;
      engine?.setData({
        markers,
        corridors: visibleCorridors,
        subseaCables: showFiber ? overview?.subseaCables || [] : [],
        subseaLandingPoints: layers.subsea && !stockFocused ? overview?.subseaLandingPoints || [] : [],
        dcFacilities: layers.cloud && !stockFocused ? overview?.dcFacilities || [] : [],
        ixpPoints: layers.cloud && !stockFocused ? (overview?.topIxps || []).slice(16) : [],
        energyFacilities,
        refineries: layers.refineries && !stockFocused ? overview?.refineries || [] : [],
        fabMinerals: layers.fabs && !stockFocused ? overview?.fabMinerals || [] : [],
        vessels: fleetForDisplay(stockFocused),
        pipelines: showPipes ? overview?.pipelines || [] : [],
        stormTracks: activeStorms,
        conflictTheaters:
          layers.conflicts && !stockFocused
            ? (overview?.conflictTheaters || []).filter((t) => {
                if (conflictConfig.filter === "wars") return t.status === "war";
                if (conflictConfig.filter === "insurgencies") {
                  return t.status === "active" || t.status === "emerging";
                }
                if (conflictConfig.filter === "flashpoints") {
                  return t.status === "flashpoint" || t.status === "escalated";
                }
                return true;
              })
            : [],
        conflictEvents:
          layers.conflicts && !stockFocused
            ? (overview?.conflictEvents || []).filter((e) => {
                if (conflictConfig.filter === "all") return true;
                const isFlash = e.eventCategory === "flashpoint_activity";
                if (conflictConfig.filter === "flashpoints") return isFlash;
                if (isFlash) return false;
                const linked = (overview?.conflictTheaters || []).find((t) => t.id === e.theaterId);
                if (conflictConfig.filter === "wars") return !linked || linked.status === "war";
                if (conflictConfig.filter === "insurgencies") {
                  return !linked || linked.status === "active" || linked.status === "emerging";
                }
                return true;
              })
            : [],
        conflictUnrestEvents:
          layers.conflicts && !stockFocused && conflictConfig.showUnrest
            ? overview?.conflictUnrestEvents || []
            : [],
        conflictArcs:
          layers.conflicts && !stockFocused
            ? (overview?.conflictArcs || []).filter((a) => {
                if (conflictConfig.filter === "all") return true;
                if (conflictConfig.filter === "flashpoints") return a.kind === "flashpoint";
                if (conflictConfig.filter === "wars") return a.kind !== "flashpoint";
                return false;
              })
            : [],
        stockArcs: buildActiveArcs(),
        selectedMarkerId: selection?.id || null,
        dimCorridors: stockFocused || selection?.type === "vessel",
      });
    }

    engine?.setWeatherConfig?.({
      active: layers.weather,
      ...weatherConfig,
    });
    if (!layers.weather && wxProbeEl) {
      wxProbeEl.classList.remove("is-visible");
    }

    engine?.setSatConfig?.({
      enabled: layers.satellites,
      ...satConfig,
      viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
    });
    if (layers.satellites && engine?.getStarlinkTelemetry) {
      const freshSlTel = engine.getStarlinkTelemetry();
      if (freshSlTel) {
        lastSatTelemetry = { ...(lastSatTelemetry || {}), starlink: freshSlTel };
      }
    }
    syncLiveTileImagerySource();
    renderSatLightboxSlot();

    engine?.setBorderMode?.(
      layers.conflicts ? "conflicts" : surfaceMode !== "obsidian" ? "terrain" : "obsidian",
    );
    syncNationHighlight(activeHoverMarker);

    updateIntTabs();
    updateLayerControls();
    renderBrandAndRail();
    const cutoffDateLabel =
      timelineScrubPct >= 100 ? "Live Now" : new Date(timelineCutoffMs()).toISOString().slice(0, 10);
    const liveMatchedCount = markers.filter((m) => m.liveEvent).length;
    const totalArchived = historyData?.total ?? 0;
    if (preserveTimelineSlider && timelineSlot.querySelector("#globe-timeline-range")) {
      const titleStrong = timelineSlot.querySelector(".globe-timeline-title strong");
      const metaEl = timelineSlot.querySelector(".globe-timeline-meta");
      if (titleStrong) titleStrong.textContent = cutoffDateLabel;
      if (metaEl)
        metaEl.textContent = `${liveMatchedCount} signals shown · ${totalArchived} archived (${historyDays}D window)`;
    } else {
      timelineSlot.innerHTML = renderTimelineScrubber({
        open: timelineOpen,
        days: historyDays,
        buckets: historyData?.buckets || [],
        scrubPct: timelineScrubPct,
        cutoffDateLabel,
        matchedCount: liveMatchedCount,
        totalArchived,
      });
    }
    renderLayerPanels();
    leftSlot.innerHTML = renderLeftHUD({
      overview,
      viewMode,
      stockProfile,
      compareProfiles,
      comparison,
      loadingStock: stockProfile ? null : loadingStock,
      activeIntFilter,
      timeWindow,
    });
    renderInspector();
    bottomRightSlot.innerHTML = renderFeedLedger({
      feeds: overview?.feeds,
      totalSignals: totalLiveSignalCount(),
      wireCount: overview?.wireCount || 0,
      refreshedAt: overview?.refreshedAt || overview?.generatedAt,
      refreshing: refreshingFeeds,
      scopeLabel:
        compareProfiles.length >= 2
          ? compareProfiles.map((p) => p.symbol).join(" vs ")
          : stockProfile?.symbol || "",
    });
    renderSearchSlot();
  }

  function handleFrame({
    labels,
    hoveredPos,
    landformLabels = [],
    nationLabels = [],
    weatherCenters = [],
    terrainTelemetry = null,
    satLabels = [],
    satTelemetry = null,
    headingDeg = 0,
  }) {
    const needle = root.querySelector("#globe-compass-needle");
    if (needle) {
      needle.style.transform = `rotate(${(-headingDeg).toFixed(1)}deg)`;
    }
    if ((layers.weather || layers.satellites) && performance.now() - lastClockUpdate > 250) {
      if (layers.weather && !weatherPlaying) updateWeatherLiveHud();
      if (layers.satellites && satConfig.mode === "clouds" && !satPlaying) updateSatLiveHud();
      lastClockUpdate = performance.now();
    }
    if (satTelemetry) {
      lastSatTelemetry = satTelemetry;
    }
    if (terrainTelemetry) {
      lastTerrainTelemetry = terrainTelemetry;
      const nowMs = performance.now();
      if (surfaceMode !== "obsidian" && nowMs - lastTerrainHudMs > 160) {
        lastTerrainHudMs = nowMs;
        const altEl = root.querySelector("#globe-terrain-alt");
        const lodEl = root.querySelector("#globe-terrain-lod");
        const tabBadgeEl = root.querySelector(".globe-deck-tab.is-terrain em");
        if (altEl) altEl.textContent = `${terrainTelemetry.altitudeKm.toLocaleString("en-US")} km`;
        if (tabBadgeEl) tabBadgeEl.textContent = `z${terrainTelemetry.tileZoom || 3}`;
        if (lodEl) {
          const rCnt = (terrainTelemetry.riverCount || 8673).toLocaleString("en-US");
          const lCnt = (terrainTelemetry.lakeCount || 3143).toLocaleString("en-US");
          const lfCnt = (terrainTelemetry.landformCount || 619).toLocaleString("en-US");
          const hydroTag = terrainTelemetry.liveHydroTiles > 0 ? " · OSM HD Hydro" : "";
          lodEl.textContent = `${terrainTelemetry.detailLabel} · ${rCnt} rivers · ${lCnt} lakes · ${lfCnt} landforms${hydroTag}${
            terrainTelemetry.activeTiles > 0 ? ` · ${terrainTelemetry.activeTiles} 3D tiles` : ""
          }`;
        }
      }
    }
    if (activeHoverMarker && hoveredPos && hoveredPos.id === activeHoverMarker.id) {
      positionHoverVisuals(hoveredPos.screenX, hoveredPos.screenY, activeHoverMarker, {
        preserveSide: true,
      });
    } else if (activeHoverMarker && !hoveredPos && !hoverCardLocked && !hoverGraceActive) {
      scheduleHideHover(true);
    }

    if (!labelsEl) return;
    const rect = getOverlaySize();
    const sorted = [...labels].sort(
      (a, b) =>
        Number(b.isSelected || b.intType === "ORIGIN" || b.intType === "PORTFOLIO") -
          Number(a.isSelected || a.intType === "ORIGIN" || a.intType === "PORTFOLIO") ||
        Number(b.severity === "critical") - Number(a.severity === "critical"),
    );
    const bottomClamp = bottomDockClearance() + 6;
    const placed = [];
    for (const p of sorted) {
      if (selection?.type === "vessel" && p.severity !== "critical" && !p.isSelected) continue;
      if (placed.length >= 10) break;
      if (
        p.screenX < 42 ||
        p.screenX > rect.width - 120 ||
        p.screenY < 54 ||
        p.screenY > rect.height - bottomClamp ||
        (rect.width > 900 && p.screenX < 312) ||
        (rect.width > 900 && p.screenX > rect.width - 420 && (p.screenY < 118 || selection)) ||
        (rect.width <= 900 && (p.screenY < 70 || (selection && p.screenY > rect.height * 0.4)))
      )
        continue;
      if (activeHoverMarker && p.id === activeHoverMarker.id) continue;
      const collides = placed.some(
        (q) =>
          Math.abs(q.screenX - p.screenX) < 126 &&
          Math.abs(q.screenY - p.screenY) < 22,
      );
      if (collides) continue;
      placed.push(p);
    }
    // Append illuminated sovereign nation role labels when hovering/inspecting a conflict
    for (const nl of nationLabels) {
      if (
        nl.screenX < 44 ||
        nl.screenX > rect.width - 130 ||
        nl.screenY < 56 ||
        nl.screenY > rect.height - bottomClamp
      ) {
        continue;
      }
      const collides = placed.some(
        (q) =>
          Math.abs(q.screenX - nl.screenX) < 124 &&
          Math.abs(q.screenY - nl.screenY) < 22,
      );
      if (collides) continue;
      placed.push({
        id: nl.id,
        shortName: nl.name,
        nationRole: nl.role,
        screenX: nl.screenX,
        screenY: nl.screenY,
      });
    }
    // Append zoom-adaptive real landform/mountain/plain/river labels in Terrain mode
    for (const lf of landformLabels) {
      if (
        lf.screenX < 48 ||
        lf.screenX > rect.width - 110 ||
        lf.screenY < 58 ||
        lf.screenY > rect.height - bottomClamp ||
        (lf.screenX < 350 && lf.screenY < 145) ||
        (lf.screenX > rect.width - 420 && lf.screenY < 118)
      ) {
        continue;
      }
      const collides = placed.some(
        (q) =>
          Math.abs(q.screenX - lf.screenX) < 102 &&
          Math.abs(q.screenY - lf.screenY) < 22,
      );
      if (collides) continue;
      placed.push({
        id: lf.id,
        shortName: lf.name,
        landformKind: lf.kind,
        screenX: lf.screenX,
        screenY: lf.screenY,
      });
    }
    // Append crisp meteorological H / L synoptic pressure center glyphs in Weather mode
    for (const wc of weatherCenters) {
      if (
        wc.screenX < 38 ||
        wc.screenX > rect.width - 78 ||
        wc.screenY < 58 ||
        wc.screenY > rect.height - bottomClamp ||
        (wc.screenX < 360 && wc.screenY < 148) ||
        (wc.screenX > rect.width - 430 && wc.screenY < 130) ||
        (selection && wc.screenX > rect.width - 410)
      ) {
        continue;
      }
      placed.push({
        id: `wx-glyph:${wc.id}`,
        shortName: `${wc.kind} ${wc.hpa}`,
        wxCenterKind: wc.kind,
        screenX: wc.screenX - 14,
        screenY: wc.screenY,
      });
    }
    // Append glowing orbital spacecraft badges when Live Sat mode is active
    for (const sl of satLabels) {
      if (
        sl.screenX < 36 ||
        sl.screenX > rect.width - 110 ||
        sl.screenY < 46 ||
        sl.screenY > rect.height - bottomClamp
      ) {
        continue;
      }
      placed.push({
        id: `sat-lbl:${sl.id}`,
        shortName: sl.shortName,
        satRole: sl.role,
        isSelected: sl.isSelected,
        screenX: sl.screenX,
        screenY: sl.screenY,
      });
    }
    // Zero-trash keyed DOM label reconciler (eliminates 60fps innerHTML text morphing & GC)
    const activeIds = new Set();
    for (const p of placed) {
      if (!p.isSelected && rect.width>900 && (p.screenX<308 || (selection && p.screenX>rect.width-395))) continue;
      if (selection?.type==="vessel" && p.severity!=="critical" && !p.isSelected && !p.satRole) continue;
      activeIds.add(p.id);
      let el = labelNodes.get(p.id);
      const cls = p.satRole
        ? `is-sat-label is-sat-${p.satRole}`
        : p.wxCenterKind
        ? `is-wx-center is-wx-${p.wxCenterKind === "L" ? "low" : "high"}`
        : p.nationRole
          ? `is-nation is-nat-${p.nationRole}`
          : p.landformKind
            ? `is-landform is-lf-${p.landformKind}`
            : p.intType === "ORIGIN"
              ? "is-origin"
              : p.intType === "PORTFOLIO"
                ? "is-portfolio"
                : p.severity === "critical"
                  ? "is-critical"
                  : "";
      const fullClass = `globe-pin-label ${cls} ${p.isSelected ? "is-selected" : ""}`;
      if (!el) {
        el = document.createElement("span");
        el.className = fullClass;
        el.textContent = p.shortName;
        labelsEl.append(el);
        labelNodes.set(p.id, el);
      } else {
        if (el.className !== fullClass) el.className = fullClass;
        if (el.textContent !== p.shortName) el.textContent = p.shortName;
      }
      el.style.transform = `translate3d(${(p.screenX + 14).toFixed(1)}px,${(p.screenY - 7).toFixed(1)}px,0)`;
      el.style.opacity = "1";
    }
    for (const [id, el] of labelNodes) {
      if (!activeIds.has(id)) {
        el.remove();
        labelNodes.delete(id);
      }
    }
  }

  function nearestLandingSlug(lat, lon) {
    let best = null;
    let bestD = Infinity;
    for (const lp of overview?.subseaLandingPoints || []) {
      if (!lp?.id) continue;
      const d = Math.hypot(lp.lat - lat, lp.lon - lon);
      if (d < bestD && d < 2.2) {
        bestD = d;
        best = lp.id;
      }
    }
    return best;
  }

  async function hydrateEntityDetail(sel) {
    if(sel.type==="vessel")return loadVoyage({initial:true});
    const token = ++entityToken;
    entityDetail = null;
    entityLoading = false;

    let kind = null;
    let slug = null;
    if (sel.type === "peering-dc") {
      kind = "dc";
      slug = String(sel.data?.id || sel.id || "").replace(/^dc:/, "");
    } else if (sel.type === "tg-landing") {
      kind = "landing";
      slug = String(sel.data?.id || sel.id || "").replace(/^tg-lp:/, "");
    } else if (sel.type === "subsea-landing") {
      kind = "landing";
      slug = nearestLandingSlug(sel.lat, sel.lon);
    } else if (sel.type === "tg-cable") {
      kind = "cable";
      slug = String(sel.data?.slug || sel.data?.id || sel.id || "").replace(/^tg:/, "");
    }

    if (!kind || !slug) {
      engine?.setVesselTrack?.([]);
      return;
    }
    entityLoading = true;
    syncScene();
    try {
      const data = await request(
        `/api/globe/entity/${encodeURIComponent(kind)}/${encodeURIComponent(slug)}`,
      );
      if (destroyed || token !== entityToken) return;
      entityDetail = data;
      entityLoading = false;
      engine?.setVesselTrack?.([]);
      syncScene();
    } catch {
      if (destroyed || token !== entityToken) return;
      entityLoading = false;
      syncScene();
    }
  }

  function openMarker(marker, { preserveZoom = false } = {}) {
    if (!marker) return;
    voyageRequest?.abort();voyageRequest=null;replayBase=null;followShip=false;scrubbing=false;
    clearTimeout(dossierCloseTimer);
    scheduleHideHover(true);
    closeSearchSmooth(true);
    searchQuery = "";
    searchInput.value = "";
    searchInput.blur();
    if (layersMenuOpen) {
      layersMenuOpen = false;
      updateLayerControls();
    }
    autoOrbit = false;
    engine?.setAutoOrbit(false);
    updateOrbitBtn();

    if (marker.type === "portfolio-hub") {
      const first = marker.data?.members?.[0];
      if (first?.symbol) selectStock(first.symbol, first.name, { preserveZoom });
      return;
    }

    leavePendingStock();
    if (marker.type === "stock-origin") {
      showStockDossier(marker.data);
      engine?.flyTo(marker.lat, marker.lon, preserveZoom ? null : 2.5);
      return;
    }

    selection = {
      keepCamera: preserveZoom && !isFix(marker),
      id: marker.id,
      type: marker.type,
      intType: marker.intType,
      severity: marker.severity,
      name: marker.name,
      lat: marker.lat,
      lon: marker.lon,
      data: marker.data,
    };
    entityDetail = null;
    entityLoading = false;
    weatherPointDetail = null;
    weatherPointLoading = false;
    satPassesDetail = null;
    satPassesLoading = false;
    engine?.setSatStacFootprint?.(null);
    if (marker.type === "satellite") {
      satConfig.selectedSatId = marker.id;
      satConfig.selectedStarlinkId = null;
      satConfig.selectedGatewayId = null;
      engine?.setStarlinkGroundTarget?.(null);
      engine?.setSatConfig?.({
        enabled: layers.satellites,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
    } else if (marker.type === "starlink") {
      satConfig.selectedStarlinkId = marker.id;
      satConfig.selectedGatewayId = null;
      engine?.setStarlinkGroundTarget?.(null);
      engine?.setSatConfig?.({
        enabled: layers.satellites,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
    } else if (marker.type === "starlink-gateway") {
      satConfig.selectedGatewayId = marker.id;
      satConfig.selectedStarlinkId = null;
      satConfig.showStarlinkGateways = true;
      engine?.setSatConfig?.({
        enabled: layers.satellites,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
      if (starlinkPayload?.tuples?.length) {
        engine?.setStarlinkGroundTarget?.({
          lat: marker.lat,
          lon: marker.lon,
          label: marker.name,
          gatewayId: marker.id,
        });
      } else {
        loadStarlinkData({ force: false });
      }
    } else if (
      layers.satellites &&
      (satConfig.mode === "starlink" || satConfig.showStarlink) &&
      satConfig.showStarlinkBeams &&
      Number.isFinite(marker.lat) &&
      Number.isFinite(marker.lon)
    ) {
      satConfig.selectedStarlinkId = null;
      satConfig.selectedGatewayId = null;
      engine?.setStarlinkGroundTarget?.({
        lat: marker.lat,
        lon: marker.lon,
        label: marker.name,
      });
    }
    engine?.setVesselTrack?.([]);
    if(Number.isFinite(marker.lat)&&Number.isFinite(marker.lon))engine?.flyTo(
      marker.lat,
      marker.lon,
      preserveZoom ? null : marker.type === "vessel" ? 1.72 : marker.type === "starlink" ? 1.88 : 2.42,
    );
    syncScene();
    hydrateEntityDetail(selection);
    if(!Number.isFinite(marker.lat)||!Number.isFinite(marker.lon))return;
    if (
      layers.satellites &&
      marker.type !== "satellite" &&
      marker.type !== "starlink" &&
      Number.isFinite(marker.lat) &&
      Number.isFinite(marker.lon)
    ) {
      hydrateSatPasses(marker.lat, marker.lon);
    }
    if (
      layers.weather ||
      marker.type === "weather-probe" ||
      marker.type === "weather-center" ||
      marker.type === "weather-alert"
    ) {
      hydrateWeatherPoint(marker.lat, marker.lon);
    }
  }

  // ── Global Weather Intelligence Controller (NOAA GFS 0.25° + 2K Satellite IR + 72h Player) ──

  async function loadWeatherSummary({ force = false } = {}) {
    if (weatherLoading && !force) return;
    weatherLoading = true;
    syncScene();
    try {
      const data = await request(
        force ? "/api/globe/weather/summary?refresh=1" : "/api/globe/weather/summary",
      );
      if (destroyed) return;
      weatherSummary = data;
      engine?.setWeatherSummary?.(data);
      // If forecast frames (+6h..+72h) are still baking in the background on cold start, poll once more
      clearTimeout(weatherFollowUpTimer);
      const targetFrames = data?.framesTotal || 6;
      if (data?.status === "live" && (data.frames?.length || 0) < targetFrames) {
        weatherFollowUpTimer = setTimeout(() => {
          if (!destroyed && layers.weather) loadWeatherSummary({ force: false });
        }, 9000);
      }
    } catch {
      // Keep previous cached summary if present
    } finally {
      if (!destroyed) {
        weatherLoading = false;
        syncScene();
      }
    }
  }

  function syncWeatherPoller() {
    clearInterval(weatherPollTimer);
    weatherPollTimer = null;
    if (!layers.weather) {
      stopWeatherPlayback();
      return;
    }
    loadWeatherSummary({ force: false });
    weatherPollTimer = setInterval(() => {
      if (!document.hidden && !destroyed && layers.weather) {
        loadWeatherSummary({ force: false });
      }
    }, 10 * 60_000);
  }

  async function hydrateWeatherPoint(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const token = ++weatherPointToken;
    weatherPointLoading = true;
    syncScene();
    try {
      const data = await request(
        `/api/globe/weather/point?lat=${encodeURIComponent(lat.toFixed(3))}&lon=${encodeURIComponent(lon.toFixed(3))}`,
      );
      if (destroyed || token !== weatherPointToken) return;
      weatherPointDetail = data;
      weatherPointLoading = false;
      syncScene();
    } catch {
      if (destroyed || token !== weatherPointToken) return;
      weatherPointLoading = false;
      syncScene();
    }
  }

  function openWeatherProbe({ lat, lon, name = "", dist = 1.85, weather = null }) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    if (wxProbeEl) wxProbeEl.classList.remove("is-visible");
    const coordLabel = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? "E" : "W"}`;
    const cur = weather || engine?.sampleWeatherAt?.(lat, lon) || null;
    scheduleHideHover(true);
    autoOrbit = false;
    engine?.setAutoOrbit(false);
    updateOrbitBtn();
    leavePendingStock();
    selection = {
      id: `wx-probe:${lat.toFixed(2)}:${lon.toFixed(2)}`,
      type: "weather-probe",
      intType: "WEATHER",
      severity: cur?.riskLevel === "critical" ? "critical" : cur?.riskLevel === "elevated" ? "elevated" : "normal",
      name: name || `Atmospheric Probe · ${coordLabel}`,
      lat,
      lon,
      data: {
        subType: "Live NOAA GFS Synoptic Column & 72h Forecast",
        current: cur,
      },
    };
    entityDetail = null;
    entityLoading = false;
    weatherPointDetail = null;
    if (dist) engine?.flyTo(lat, lon, dist);
    syncScene();
    hydrateWeatherPoint(lat, lon);
  }

  // Use the time of the loaded texture pair, even while the next frame is downloading.
  let lastClockUpdate = 0;
  function refreshFrameLabel(selector, requested, displayed) {
    const el = root.querySelector(selector);
    if (!el || !requested?.validUtcIso) return;
    const label = Number.isFinite(displayed)
      ? new Date(displayed).toISOString().slice(5, 16).replace("T", " ") + "Z"
      : "Loading frame…";
    if (el.textContent !== label) el.textContent = label;
    el.title = "Requested " + requested.validUtcIso;
  }

  function updateWeatherLiveHud() {
    const frames = weatherSummary?.frames || [];
    const maxPos = Math.max(0, frames.length - 1);
    const curIdx = Math.min(maxPos, Math.round(weatherConfig.forecastPos));
    const curFrame = frames[curIdx];
    refreshFrameLabel("#globe-wx-valid",curFrame,engine?.weatherTime?.());
    const slider = root.querySelector("#globe-wx-forecast-range");
    if (slider) slider.value = String(Math.round(weatherConfig.forecastPos * 100));
    root.querySelectorAll("[data-wx-step]").forEach((btn) => {
      btn.classList.toggle("is-active", Number(btn.dataset.wxStep) === curIdx);
    });
  }

  function stopWeatherPlayback() {
    weatherPlaying = false;
    if (weatherPlayRaf) {
      cancelAnimationFrame(weatherPlayRaf);
      weatherPlayRaf = 0;
    }
  }

  function startWeatherPlayback() {
    const count = weatherSummary?.frames?.length || 0;
    if (count < 2) return;
    weatherPlaying = true;
    weatherPlayLastTs = performance.now();
    const maxPos = count - 1;
    const step = (ts) => {
      if (!weatherPlaying || destroyed || !layers.weather) {
        weatherPlayRaf = 0;
        return;
      }
      const dt = Math.min(0.08, Math.max(0.001, (ts - weatherPlayLastTs) / 1000));
      weatherPlayLastTs = ts;
      weatherConfig.forecastPos = (weatherConfig.forecastPos + dt * 0.42) % (maxPos + 0.0001);
      engine?.setWeatherConfig?.({ active: true, ...weatherConfig });
      updateWeatherLiveHud();
      weatherPlayRaf = requestAnimationFrame(step);
    };
    weatherPlayRaf = requestAnimationFrame(step);
  }

  // ── Orbital GEOINT & Live Satellite Data Controller (5-Sat IR Clouds, VIIRS, SGP4, FIRMS & STAC) ──

  function resolveViirsDateStr(offsetDays = 1) {
    const off = Math.max(0, Math.min(30, Number(offsetDays) || 0));
    return new Date(Date.now() - off * 86_400_000).toISOString().slice(0, 10);
  }

  function syncLiveTileImagerySource() {
    if (!engine?.setImagerySource) return;
    if (layers.satellites && satConfig.mode === "viirs-day") {
      // Auto-upgrade Obsidian -> 3D Earth ONLY for VIIRS True Color so zooming loads 375m daily tiles
      if (surfaceMode === "obsidian") {
        surfaceMode = "physical";
        satAutoSurface = true;
        engine.setSurfaceMode?.("physical");
      }
      engine.setImagerySource("viirs-day", resolveViirsDateStr(satConfig.viirsDateOffset));
    } else if (layers.satellites && satConfig.mode === "viirs-night") {
      if (satAutoSurface && surfaceMode === "physical") {
        surfaceMode = "obsidian";
        satAutoSurface = false;
        engine.setSurfaceMode?.("obsidian");
      }
      engine.setImagerySource("viirs-night", resolveViirsDateStr(satConfig.viirsDateOffset));
    } else {
      if (satAutoSurface && surfaceMode === "physical") {
        surfaceMode = "obsidian";
        satAutoSurface = false;
        engine.setSurfaceMode?.("obsidian");
      }
      engine.setImagerySource("imagery", "");
    }
  }

  function renderSatLightboxSlot() {
    if (!satLightboxSlot) return;
    satLightboxSlot.innerHTML = renderSatLightbox(satLightbox);
  }

  function openSatReconProbe({ lat, lon }) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const coordLabel = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? "E" : "W"}`;
    const isStarlinkActive =
      satConfig.mode === "starlink" || satConfig.showStarlink || satConfig.showStarlinkGateways;
    scheduleHideHover(true);
    autoOrbit = false;
    engine?.setAutoOrbit(false);
    updateOrbitBtn();
    satConfig.selectedStarlinkId = null;
    satConfig.selectedGatewayId = null;
    if (isStarlinkActive && satConfig.showStarlinkBeams) {
      engine?.setStarlinkGroundTarget?.({ lat, lon, label: coordLabel });
    } else {
      engine?.setStarlinkGroundTarget?.(null);
    }
    leavePendingStock();
    selection = {
      id: `sat-probe:${lat.toFixed(2)}:${lon.toFixed(2)}`,
      type: "sat-probe",
      intType: "SATELLITE",
      severity: "normal",
      name: isStarlinkActive
        ? `Starlink Overhead & Recon · ${coordLabel}`
        : `Orbital Recon · ${coordLabel}`,
      lat,
      lon,
      data: {
        subType: isStarlinkActive
          ? "Live ≥25° Starlink Overhead Beams + Copernicus 10m Recon Probe"
          : "On-Demand Copernicus 10m Optical & SAR Reconnaissance Probe",
      },
    };
    entityDetail = null;
    entityLoading = false;
    weatherPointDetail = null;
    weatherPointLoading = false;
    satPassesDetail = null;
    satPassesLoading = false;
    engine?.setSatStacFootprint?.(null);
    syncScene();
    hydrateSatPasses(lat, lon);
  }

  async function loadStarlinkData({ force = false } = {}) {
    if (starlinkLoading && !force) return;
    if (
      !force &&
      starlinkPayload?.tuples?.length > 0 &&
      Date.now() - starlinkLoadedAt < 3 * 3600_000
    ) {
      return;
    }
    starlinkLoading = true;
    syncScene();
    try {
      const data = await request(
        force ? "/api/globe/sat/starlink?refresh=1" : "/api/globe/sat/starlink",
      );
      if (destroyed) return;
      if (data && Array.isArray(data.tuples)) {
        starlinkPayload = data;
        if (data.tuples.length > 0) {
          starlinkLoadedAt = Date.now();
          engine?.setStarlinkPayload?.(data);
          // Recompute overhead beams if a gateway or ground probe is currently open
          if (
            selection &&
            (selection.type === "starlink-gateway" || selection.type === "sat-probe") &&
            Number.isFinite(selection.lat) &&
            Number.isFinite(selection.lon)
          ) {
            engine?.setStarlinkGroundTarget?.({
              lat: selection.lat,
              lon: selection.lon,
              label: selection.name,
              gatewayId: selection.type === "starlink-gateway" ? selection.id : null,
            });
          }
          clearTimeout(starlinkFollowUpTimer);
        } else if (data.status === "warming" && layers.satellites) {
          clearTimeout(starlinkFollowUpTimer);
          starlinkFollowUpTimer = setTimeout(() => {
            if (!destroyed && layers.satellites) loadStarlinkData({ force: false });
          }, 7000);
        }
      }
    } catch {
      // Keep last cached client constellation
    } finally {
      if (!destroyed) {
        starlinkLoading = false;
        syncScene();
      }
    }
  }

  async function loadSatData({ force = false } = {}) {
    if (satLoading && !force) return;
    satLoading = true;
    syncScene();
    try {
      const [sumRes, orbRes] = await Promise.allSettled([
        request(force ? "/api/globe/sat/summary?refresh=1" : "/api/globe/sat/summary"),
        !satOrbits || force ? request("/api/globe/sat/orbits") : Promise.resolve(satOrbits),
      ]);
      if (destroyed) return;
      if (sumRes.status === "fulfilled" && sumRes.value) {
        satSummary = sumRes.value;
        const count = satSummary.frames?.length || 0;
        if (count > 0 && !satPlaying) {
          satConfig.framePos = count - 1;
        }
        engine?.setSatSummary?.(satSummary);
        clearTimeout(satFollowUpTimer);
        if (count < 6 && layers.satellites) {
          satFollowUpTimer = setTimeout(() => {
            if (!destroyed && layers.satellites) loadSatData({ force: false });
          }, 10_000);
        }
      }
      if (orbRes.status === "fulfilled" && orbRes.value) {
        satOrbits = orbRes.value;
        engine?.setSatOrbits?.(satOrbits);
        if (pendingSatFocusId) {
          const targetId = pendingSatFocusId;
          pendingSatFocusId = null;
          requestAnimationFrame(() => {
            if (!destroyed) focusMarkerById(targetId);
          });
        }
      }
      if (
        satConfig.mode === "starlink" ||
        satConfig.showStarlink ||
        satConfig.showStarlinkGateways
      ) {
        loadStarlinkData({ force: false });
      }
    } catch {
      // Keep last cached satellite state
    } finally {
      if (!destroyed) {
        satLoading = false;
        syncScene();
      }
    }
  }

  function syncSatPoller() {
    clearInterval(satPollTimer);
    satPollTimer = null;
    if (!layers.satellites) {
      clearTimeout(starlinkFollowUpTimer);
      stopSatPlayback();
      followSatId = null;
      satConfig.selectedStarlinkId = null;
      satConfig.selectedGatewayId = null;
      engine?.setSatFollow?.(null);
      engine?.setStarlinkGroundTarget?.(null);
      if (satLightbox) {
        satLightbox = null;
        renderSatLightboxSlot();
      }
      return;
    }
    loadSatData({ force: false });
    satPollTimer = setInterval(() => {
      if (!document.hidden && !destroyed && layers.satellites) {
        loadSatData({ force: false });
      }
    }, 8 * 60_000);
  }

  function updateSatLiveHud() {
    const frames = satSummary?.frames || [];
    const maxPos = Math.max(0, frames.length - 1);
    const curIdx = Math.min(maxPos, Math.round(satConfig.framePos ?? maxPos));
    const curFrame = frames[curIdx];
    if(satConfig.mode==="clouds") refreshFrameLabel("#globe-sat-valid",curFrame,engine?.satelliteTime?.());
    const slider = root.querySelector("#globe-sat-frame-range");
    if (slider) slider.value = String(Math.round((satConfig.framePos ?? maxPos) * 100));
    root.querySelectorAll("[data-sat-step]").forEach((btn) => {
      btn.classList.toggle("is-active", Number(btn.dataset.satStep) === curIdx);
    });
  }

  function stopSatPlayback() {
    satPlaying = false;
    if (satPlayRaf) {
      cancelAnimationFrame(satPlayRaf);
      satPlayRaf = 0;
    }
  }

  function startSatPlayback() {
    const count = satSummary?.frames?.length || 0;
    if (count < 2) return;
    satPlaying = true;
    satPlayLastTs = performance.now();
    const maxPos = count - 1;
    const step = (ts) => {
      if (!satPlaying || destroyed || !layers.satellites) {
        satPlayRaf = 0;
        return;
      }
      const dt = Math.min(0.08, Math.max(0.001, (ts - satPlayLastTs) / 1000));
      satPlayLastTs = ts;
      satConfig.framePos = (satConfig.framePos + dt * 0.65) % (maxPos + 0.0001);
      engine?.setSatConfig?.({
        enabled: true,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
      updateSatLiveHud();
      satPlayRaf = requestAnimationFrame(step);
    };
    satPlayRaf = requestAnimationFrame(step);
  }

  async function hydrateSatPasses(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const token = ++satPassesToken;
    satPassesLoading = true;
    syncScene();
    try {
      const data = await request(
        `/api/globe/sat/passes?lat=${encodeURIComponent(lat.toFixed(3))}&lon=${encodeURIComponent(lon.toFixed(3))}`,
      );
      if (destroyed || token !== satPassesToken) return;
      satPassesDetail = data;
      satPassesLoading = false;
      const optBox = data?.optical?.bbox || null;
      const sarBox = data?.sar?.bbox || null;
      engine?.setSatStacFootprint?.(
        optBox || sarBox ? { optical: optBox, sar: sarBox } : null,
      );
      syncScene();
    } catch {
      if (destroyed || token !== satPassesToken) return;
      satPassesLoading = false;
      syncScene();
    }
  }

  function handleSurfaceHover(info) {
    if (!wxProbeEl) return;
    if (!info || !layers.weather || !info.weather || activeHoverMarker || searchOpen || layersMenuOpen) {
      wxProbeEl.classList.remove("is-visible");
      return;
    }
    const w = info.weather;
    const rect = getOverlaySize();
    const probeW = Math.max(220, wxProbeEl.offsetWidth || 268);
    const rightBound = selection ? rect.width - 396 - probeW : rect.width - probeW - 16;
    if (selection && info.screenX > rect.width - 396) {
      wxProbeEl.classList.remove("is-visible");
      return;
    }
    const px = Math.min(Math.max(14, rightBound), Math.max(14, info.screenX + 18));
    const minTop = px < 386 ? 118 : px + probeW > rect.width - 424 ? 108 : 22;
    const py = Math.min(
      Math.max(minTop, rect.height - bottomDockClearance() - 56),
      Math.max(minTop, info.screenY - 18),
    );
    const coord = `${Math.abs(info.lat).toFixed(1)}°${info.lat >= 0 ? "N" : "S"} ${Math.abs(info.lon).toFixed(1)}°${info.lon >= 0 ? "E" : "W"}`;
    const precipTag =
      w.precipMmh >= 0.1
        ? `<em class="${w.precipPhase === "Snow" ? "is-snow" : "is-rain"}">${esc(w.precipPhase === "Snow" ? "Snow" : "Rain")} ${w.precipMmh.toFixed(1)} mm/h</em>`
        : `<em>${w.rhPct ?? "—"}% RH</em>`;
    wxProbeEl.innerHTML = `<span class="globe-wx-probe-coord">${esc(coord)}</span>
      <strong>${w.tempC > 0 ? "+" : ""}${w.tempC}°C</strong>
      <span>${Math.round(w.windKt)} kt ${esc(w.windCompass)}${w.windArrow ? ` ${w.windArrow}` : ""}</span>
      <span>${Math.round(w.mslpHpa)} hPa</span>
      ${precipTag}`;
    wxProbeEl.style.transform = `translate3d(${px.toFixed(0)}px,${py.toFixed(0)}px,0)`;
    wxProbeEl.classList.add("is-visible");
  }

  function openVesselMmsi(mmsi, name = "", opts = {}) {
    const key = vesselQuery(mmsi);
    if (!key) return;
    const matches = (overview?.vessels || []).filter((v) => String(v[key.type.toLowerCase()]) === key.id);
    const known = matches.length === 1 ? matches[0] : null;
    const clean = known?.mmsi || key.id;
    const label = known?.name || name || key.type + " " + clean;
    layers.vessels = true;
    syncVesselPoller();
    timelineOpen = false;
    updateTimeButtons();
    const vClass = known?.vesselClass || "vessel";
    openMarker(
      {
        id: `ais:${clean}`,
        type: "vessel",
        intType: vClass === "lng" ? "LNG" : vClass === "tanker" ? "TANKER" : "VESSEL",
        severity: known?.draught >= 12 ? "elevated" : "normal",
        name: label,
        lat: known?.lat ?? null,
        lon: known?.lon ?? null,
        data: known || { [key.type.toLowerCase()]: clean, name: label },
      },
      opts,
    );
  }

  function openSubseaCable(cableSlug, cableName = "", opts = {}) {
    const known = (overview?.subseaCables || []).find(
      (c) => c.slug === cableSlug || c.id === `tg:${cableSlug}`,
    );
    const firstSeg = known?.segments?.[0];
    const midPt = firstSeg ? firstSeg[Math.floor(firstSeg.length / 2)] : null;
    openMarker(
      {
        id: `tg:${cableSlug}`,
        type: "tg-cable",
        intType: "SUBSEA",
        severity: "normal",
        name: cableName || known?.name || cableSlug,
        lat: midPt ? midPt[0] : selection?.lat ?? 20,
        lon: midPt ? midPt[1] : selection?.lon ?? 12,
        data: known || { slug: cableSlug, name: cableName || cableSlug },
      },
      opts,
    );
  }

  function openLandingSlug(lpSlug, lpName = "", opts = {}) {
    const known = (overview?.subseaLandingPoints || []).find((p) => p.id === lpSlug);
    layers.subsea = true;
    timelineOpen = false;
    openMarker(
      {
        id: `tg-lp:${lpSlug}`,
        type: "tg-landing",
        intType: "SUBSEA",
        severity: "normal",
        name: lpName || known?.name || lpSlug,
        lat: known?.lat ?? selection?.lat ?? 20,
        lon: known?.lon ?? selection?.lon ?? 12,
        data: known || { id: lpSlug, name: lpName || lpSlug },
      },
      opts,
    );
  }

  function focusMarkerById(id, { preserveZoom = false } = {}) {
    const openOpts = { preserveZoom };
    if(typeof id!=="string")return;
    if(id.startsWith("vessel:"))id="ais:"+id.slice(7);
    if(id.startsWith("port:")){
      const port=searchResults?.nodes?.find(n=>n.id===id)?.port;
      if(port)openMarker({id,name:port.name,type:"port",intType:"PORT",lat:port.lat,lon:port.lon,
        data:{...port,region:[port.country,port.code,"Port reference · NGA WPI"].filter(Boolean).join(" · ")}},openOpts);
      return;
    }
    if (!markerById.has(id) && activeStockProfiles().some((profile) =>
      profile.exposures.some((e) => (e.nodeId || e.id) === id))) {
      activeIntFilter = "ALL";
      syncScene();
    }
    const existing = markerById.get(id);
    if (existing) {
      openMarker(existing, openOpts);
      return;
    }
    if (String(id || "").startsWith("starlink:")) {
      layers.satellites = true;
      activeDockTab = "satellites";
      timelineOpen = false;
      updateTimeButtons();
      if (satConfig.mode !== "starlink" && !satConfig.showStarlink) {
        satConfig.mode = "starlink";
        savedNonStarlinkToggles = {
          showOrbits: satConfig.showOrbits,
          showThermal: satConfig.showThermal,
        };
        satConfig.showOrbits = false;
        satConfig.showThermal = false;
      }
      satConfig.selectedStarlinkId = id;
      satConfig.selectedGatewayId = null;
      const posInfo = engine?.getSatPosition?.(id);
      if (posInfo?.state) {
        openMarker(
          {
            id: posInfo.state.id,
            type: "starlink",
            intType: "SATELLITE",
            severity: posInfo.state.isDtc ? "elevated" : "normal",
            name: posInfo.state.name,
            shortName: posInfo.state.shortName,
            lat: posInfo.state.lat,
            lon: posInfo.state.lon,
            data: posInfo.state,
          },
          openOpts,
        );
        if (!preserveZoom) engine?.flyTo(posInfo.state.lat, posInfo.state.lon, 1.88);
      } else {
        loadStarlinkData({ force: false });
      }
      syncSatPoller();
      syncScene();
      return;
    }
    if (String(id || "").startsWith("gw-")) {
      const gw = STARLINK_GATEWAY_BY_ID.get(id);
      if (gw) {
        layers.satellites = true;
        activeDockTab = "satellites";
        timelineOpen = false;
        updateTimeButtons();
        if (satConfig.mode !== "starlink" && !satConfig.showStarlink) {
          satConfig.showStarlink = true;
        }
        satConfig.showStarlinkGateways = true;
        satConfig.showStarlinkBeams = true;
        satConfig.selectedGatewayId = gw.id;
        satConfig.selectedStarlinkId = null;
        openMarker(
          {
            id: gw.id,
            type: "starlink-gateway",
            intType: "SATELLITE",
            severity: "normal",
            name: gw.name,
            shortName: gw.shortName,
            lat: gw.lat,
            lon: gw.lon,
            data: gw,
          },
          openOpts,
        );
        if (!preserveZoom) engine?.flyTo(gw.lat, gw.lon, 1.92);
        syncSatPoller();
        syncScene();
      }
      return;
    }
    // Live Orbital Spacecraft & NASA FIRMS Thermal Anomaly focus (from global search or links)
    if (String(id || "").startsWith("sat-")) {
      layers.satellites = true;
      activeDockTab = "satellites";
      timelineOpen = false;
      updateTimeButtons();
      satConfig.selectedSatId = id;
      const satList = lastSatTelemetry?.satellites || engine?.getSatTelemetry?.()?.satellites || [];
      const found = satList.find((s) => s.id === id);
      if (found) {
        followSatId = null;
        engine?.setSatFollow?.(null);
        openMarker(
          {
            id: found.id,
            type: "satellite",
            intType: found.role === "sar" ? "MASINT" : "SATELLITE",
            severity: found.role === "sar" ? "elevated" : "normal",
            name: found.name,
            shortName: found.shortName,
            lat: found.lat,
            lon: found.lon,
            data: found,
          },
          { preserveZoom: true },
        );
        engine?.flyTo(found.lat, found.lon, found.role === "geo" ? 2.55 : 1.9);
      } else {
        pendingSatFocusId = id;
        syncSatPoller();
      }
      syncScene();
      return;
    }
    if (String(id || "").startsWith("firms:")) {
      const allPts = [
        ...(satSummary?.firms?.thermalHubAlerts || []),
        ...(satSummary?.firms?.thermalPoints || []),
      ];
      const pt = allPts.find((p) => p.id === id);
      if (pt) {
        layers.satellites = true;
        activeDockTab = "satellites";
        timelineOpen = false;
        updateTimeButtons();
        openMarker(
          {
            id: pt.id,
            type: "firms-thermal",
            intType: "GEOINT",
            severity: pt.severity || "elevated",
            name: pt.nearHub
              ? `Thermal Anomaly · ${pt.nearHub.name}`
              : `VIIRS 375m Thermal · ${pt.region}`,
            shortName: pt.nearHub ? `${pt.nearHub.name} · ${pt.maxFrp}MW` : `${pt.maxFrp}MW`,
            lat: pt.lat,
            lon: pt.lon,
            data: pt,
          },
          { preserveZoom: true },
        );
        if (!preserveZoom) engine?.flyTo(pt.lat, pt.lon, 1.55);
        return;
      }
    }
    // Auto-enable physical infrastructure or catalyst layers when focused from search or telemetry dock
    const wxAlertMatch = (weatherSummary?.alerts || []).find((a) => a.id === id);
    if (wxAlertMatch) {
      layers.weather = true;
      activeDockTab = "weather";
      timelineOpen = false;
      updateTimeButtons();
      syncScene();
      openMarker(
        {
          id: wxAlertMatch.id,
          type: "weather-alert",
          intType: "WEATHER",
          severity: wxAlertMatch.severity || "elevated",
          name: wxAlertMatch.name,
          shortName: wxAlertMatch.shortName,
          lat: wxAlertMatch.lat,
          lon: wxAlertMatch.lon,
          data: wxAlertMatch,
        },
        openOpts,
      );
      if (!preserveZoom) engine?.flyTo(wxAlertMatch.lat, wxAlertMatch.lon, 1.62);
      return;
    }
    const wxCenterMatch = (weatherSummary?.pressureCenters || []).find((c) => c.id === id);
    if (wxCenterMatch) {
      layers.weather = true;
      activeDockTab = "weather";
      timelineOpen = false;
      updateTimeButtons();
      syncScene();
      openMarker(
        {
          id: wxCenterMatch.id,
          type: "weather-center",
          intType: "WEATHER",
          severity: wxCenterMatch.severity || "normal",
          name: wxCenterMatch.name,
          shortName: wxCenterMatch.shortName,
          lat: wxCenterMatch.lat,
          lon: wxCenterMatch.lon,
          data: wxCenterMatch,
        },
        openOpts,
      );
      if (!preserveZoom) engine?.flyTo(wxCenterMatch.lat, wxCenterMatch.lon, 1.88);
      return;
    }
    const conflictTheaterMatch = (overview?.conflictTheaters || []).find(
      (t) => `conflict:${t.id}` === id || t.id === id,
    );
    if (conflictTheaterMatch) {
      layers.conflicts = true;
      if (conflictConfig.filter !== "all") {
        conflictConfig.filter = "all";
      }
      timelineOpen = false;
      updateTimeButtons();
      syncScene();
      const m = markerById.get(`conflict:${conflictTheaterMatch.id}`);
      if (m) {
        openMarker(m, openOpts);
        if (!preserveZoom) engine?.flyTo(conflictTheaterMatch.lat, conflictTheaterMatch.lon, 1.65);
      }
      return;
    }
    const conflictEventMatch =
      (overview?.conflictEvents || []).find((e) => e.id === id) ||
      (overview?.conflictUnrestEvents || []).find((e) => e.id === id);
    if (conflictEventMatch) {
      const isUnrest =
        conflictEventMatch.eventCategory === "civil_unrest" ||
        conflictEventMatch.conflictKind === "civil_unrest";
      layers.conflicts = true;
      if (isUnrest) {
        conflictConfig.showUnrest = true;
      } else if (conflictConfig.filter !== "all") {
        conflictConfig.filter = "all";
      }
      timelineOpen = false;
      updateTimeButtons();
      syncScene();
      openMarker(
        {
          id: conflictEventMatch.id,
          type: "conflict-event",
          intType: isUnrest
            ? "UNREST"
            : conflictEventMatch.eventCategory === "flashpoint_activity"
              ? "FLASHPOINT"
              : "CONFLICT",
          severity: isUnrest ? "normal" : conflictEventMatch.severity || "critical",
          name: conflictEventMatch.name,
          lat: conflictEventMatch.lat,
          lon: conflictEventMatch.lon,
          data: conflictEventMatch,
        },
        openOpts,
      );
      if (!preserveZoom && Number.isFinite(conflictEventMatch.lat) && Number.isFinite(conflictEventMatch.lon)) {
        engine?.flyTo(conflictEventMatch.lat, conflictEventMatch.lon, 1.48);
      }
      return;
    }
    const cpMatch = (overview?.maritimeChokepoints || []).find((c) => c.id === id);
    if (cpMatch) {
      layers.chokepoints = true;
      timelineOpen = false;
      syncScene();
      const m =
        markerById.get(id) ||
        (cpMatch.canonicalNodeId ? markerById.get(cpMatch.canonicalNodeId) : null);
      if (m) openMarker(m, openOpts);
      return;
    }
    if ((overview?.subseaLandings || []).some((t) => t.id === id)) {
      layers.subsea = true;
      timelineOpen = false;
      syncScene();
      const m = markerById.get(id);
      if (m) openMarker(m, openOpts);
      return;
    }
    if ((overview?.energyTerminals || []).some((t) => t.id === id)) {
      layers.energy = true;
      timelineOpen = false;
      syncScene();
      const m = markerById.get(id);
      if (m) openMarker(m, openOpts);
      return;
    }
    const fabMatch = (overview?.fabMinerals || []).find((t) => t.id === id);
    if (fabMatch) {
      layers.fabs = true;
      timelineOpen = false;
      updateTimeButtons();
      syncScene();
      const intType =
        fabMatch.category === "fab"
          ? "FABS"
          : fabMatch.category === "battery"
            ? "MIN_BATTERY"
            : fabMatch.category === "ree_uranium"
              ? "MIN_REE_U"
              : fabMatch.category === "copper"
                ? "MIN_COPPER"
                : "MIN_ORE";
      openMarker(
        {
          id: fabMatch.id,
          type: "infra-fab",
          intType,
          severity: fabMatch.category === "fab" && fabMatch.flagship ? "elevated" : "normal",
          name: fabMatch.name,
          lat: fabMatch.lat,
          lon: fabMatch.lon,
          data: fabMatch,
        },
        openOpts,
      );
      return;
    }
    if (
      (overview?.cloudRegions || []).some((t) => t.id === id) ||
      (overview?.topIxps || []).some((t) => t.id === id)
    ) {
      layers.cloud = true;
      timelineOpen = false;
      syncScene();
      const m = markerById.get(id);
      if (m) {
        openMarker(m, openOpts);
        return;
      }
      const ix = (overview?.topIxps || []).find((x) => x.id === id);
      if (ix) {
        openMarker(
          {
            id: ix.id,
            type: "ixp",
            intType: "IXP",
            severity: "normal",
            name: ix.name,
            lat: ix.lat,
            lon: ix.lon,
            data: ix,
          },
          openOpts,
        );
      }
      return;
    }
    const refMatch = (overview?.refineries || []).find((r) => r.id === id);
    if (refMatch) {
      layers.refineries = true;
      timelineOpen = false;
      syncScene();
      openMarker(
        {
          id: refMatch.id,
          type: "refinery",
          intType:
            refMatch.category === "ree"
              ? "REF_REE"
              : refMatch.category === "metals"
                ? "REF_METALS"
                : refMatch.category === "gas"
                  ? "REF_GAS"
                  : "REF_OIL",
          severity: refMatch.flagship && refMatch.category === "ree" ? "elevated" : "normal",
          name: refMatch.name,
          lat: refMatch.lat,
          lon: refMatch.lon,
          data: refMatch,
        },
        openOpts,
      );
      return;
    }
    const dcMatch = (overview?.dcFacilities || []).find((d) => d.id === id);
    if (dcMatch) {
      layers.cloud = true;
      timelineOpen = false;
      syncScene();
      openMarker(
        {
          id: dcMatch.id,
          type: "peering-dc",
          intType: "CLOUD",
          severity: "normal",
          name: dcMatch.name,
          lat: dcMatch.lat,
          lon: dcMatch.lon,
          data: dcMatch,
        },
        openOpts,
      );
      return;
    }
    const pipeMatch = (overview?.pipelines || []).find((p) => p.id === id);
    if (pipeMatch) {
      layers.energy = true;
      timelineOpen = false;
      syncScene();
      const mid = pipeMatch.waypoints[Math.floor(pipeMatch.waypoints.length / 2)];
      openMarker(
        {
          id: pipeMatch.id,
          type: "pipeline",
          intType: "ENERGY",
          severity: "normal",
          name: pipeMatch.name,
          lat: mid[0],
          lon: mid[1],
          data: pipeMatch,
        },
        openOpts,
      );
      return;
    }
    const gieLngMatch = (overview?.gieLngTerminals || []).find((t) => t.id === id);
    if (gieLngMatch) {
      layers.energy = true;
      timelineOpen = false;
      syncScene();
      openMarker(
        {
          id: gieLngMatch.id,
          type: "gie-lng",
          intType: "ENERGY",
          severity: "normal",
          name: gieLngMatch.name,
          lat: gieLngMatch.lat,
          lon: gieLngMatch.lon,
          data: gieLngMatch,
        },
        openOpts,
      );
      return;
    }
    const gieStorageMatch = (overview?.gieStorageFacilities || []).find((f) => f.id === id);
    if (gieStorageMatch) {
      layers.energy = true;
      timelineOpen = false;
      syncScene();
      openMarker(
        {
          id: gieStorageMatch.id,
          type: "gie-storage",
          intType: "ENERGY",
          severity: "normal",
          name: gieStorageMatch.name,
          lat: gieStorageMatch.lat,
          lon: gieStorageMatch.lon,
          data: gieStorageMatch,
        },
        openOpts,
      );
      return;
    }
    if (id.startsWith("ais:")) {
      openVesselMmsi(id.slice(4), "", openOpts);
      return;
    }
    if (id.startsWith("tg-lp:")) {
      openLandingSlug(id.slice(6), "", openOpts);
      return;
    }
    if (id.startsWith("tg:")) {
      openSubseaCable(id.slice(3), "", openOpts);
      return;
    }
    if ((overview?.macroCatalysts || []).some((t) => t.id === id)) {
      layers.catalysts = true;
      syncScene();
      const m = markerById.get(id);
      if (m) openMarker(m, openOpts);
      return;
    }
    const node = (overview?.nodes || []).find((n) => n.id === id);
    if (node) {
      activeIntFilter = "ALL";
      updateIntTabs();
      syncScene();
      const m = markerById.get(id);
      if (m) openMarker(m, openOpts);
      return;
    }
    const sig = (overview?.breakingSignals || []).find((s) => s.id === id);
    if (sig) {
      activeIntFilter = "ALL";
      timeWindow = "ALL";
      updateIntTabs();
      updateTimeButtons();
      syncScene();
      const m = markerById.get(id);
      if (m) openMarker(m, openOpts);
    }
  }

  function focusCorridorById(corridorId) {
    const c = (overview?.corridors || []).find((item) => item.id === corridorId);
    if (!c) return;
    scheduleHideHover(true);
    leavePendingStock();
    closeSearchSmooth(true);
    const mid = c.waypoints[Math.floor(c.waypoints.length / 2)];
    selection = {
      id: c.id,
      type: "corridor",
      intType: "GEOINT",
      severity: "normal",
      name: c.name,
      lat: mid[0],
      lon: mid[1],
      data: c,
    };
    autoOrbit = false;
    engine?.setAutoOrbit(false);
    updateOrbitBtn();
    engine?.flyTo(mid[0], mid[1], 2.58);
    syncScene();
  }

  function cancelStockRequest() {
    stockRequest?.abort();
    stockRequest = null;
    loadingStock = null;
  }

  function leavePendingStock() {
    if (selection?.type === "stock-origin" && !selection.profile) {
      cancelStockRequest();
      if (!selection.compare) writeContext?.("globe", {}, { replace: true });
    }
  }

  async function fetchStockProfile(symbol, name, signal, snapshot = false) {
    const qs = new URLSearchParams();
    if (snapshot) qs.set("snapshot", "1");
    if (name && name !== symbol) qs.set("name", name);
    const profile = await request(
      `/api/globe/stock/${encodeURIComponent(symbol)}${qs.size ? "?" + qs : ""}`,
      "GET", undefined, { signal, timeout: 10000 },
    );
    if (profile?.symbol !== symbol || !Number.isFinite(profile.origin?.lat) ||
        !Number.isFinite(profile.origin?.lon) || !Array.isArray(profile.exposures) ||
        profile.exposures.some((e) => !e?.id || typeof e.direction !== "string")) {
      throw Error("Incomplete asset response");
    }
    return profile;
  }

  function saveDossierPosition() {
    const active = modalSlot.querySelector('.globe-asset [role="tab"][aria-selected="true"]');
    if (!active || !lastRenderedModalId?.startsWith("stock-origin:")) return;
    const symbol = lastRenderedModalId.slice("stock-origin:".length);
    const view = dossierViews.get(symbol);
    if (view) view.scroll[active.dataset.assetJump] = modalSlot.querySelector(".globe-modal-body").scrollTop;
  }

  function restoreDossierPosition() {
    const active = modalSlot.querySelector('.globe-asset [role="tab"][aria-selected="true"]');
    if (!active) return;
    const view = dossierViews.get(selection.symbol);
    modalSlot.querySelector(".globe-modal-body").scrollTop = view?.scroll[active.dataset.assetJump] || 0;
  }

  function switchAssetTab(button) {
    if (!button || !selection?.profile) return;
    saveDossierPosition();
    const tab = button.dataset.assetJump;
    selection.tab = tab;
    dossierViews.get(selection.symbol).tab = tab;
    for (const item of modalSlot.querySelectorAll("[data-asset-jump]")) {
      item.setAttribute("aria-selected", String(item === button));
      item.tabIndex = item === button ? 0 : -1;
    }
    for (const panel of modalSlot.querySelectorAll("[data-asset-section]")) {
      panel.hidden = panel.dataset.assetSection !== tab;
    }
    restoreDossierPosition();
    button.focus({ preventScroll: true });
  }

  function assetSelection(profile) {
    inspectedSymbol = profile.symbol;
    if (!dossierViews.has(profile.symbol)) dossierViews.set(profile.symbol, { scroll: {} });
    return {
      id: `stock-origin:${profile.symbol}`, type: "stock-origin",
      tab: dossierViews.get(profile.symbol).tab,
      symbol: profile.symbol, name: profile.name, profile,
      lat: profile.origin.lat, lon: profile.origin.lon,
    };
  }

  function prepareStockDossier() {
    clearTimeout(dossierCloseTimer);
    entityToken++;
    weatherPointToken++;
    satPassesToken++;
    engine?.setVesselTrack?.([]);
    engine?.setSatStacFootprint?.(null);
    engine?.setStarlinkGroundTarget?.(null);
  }

  function showStockDossier(profile) {
    prepareStockDossier();
    selection = assetSelection(profile);
    syncScene();
  }

  async function selectStock(symbol, name = "", { preserveZoom = false } = {}) {
    const clean = globeSymbol(symbol);
    if (!preserveZoom) dossierViews.clear();
    cancelStockRequest();
    prepareStockDossier();
    stockProfile = null;
    compareProfiles = [];
    closeSearchSmooth(true);
    searchQuery = "";
    searchInput.value = "";
    searchInput.blur();
    hoverCardLocked = false;
    scheduleHideHover(true);
    autoOrbit = false;
    engine?.setAutoOrbit(false);
    updateOrbitBtn();

    const pending = {
      id: `stock-origin:${clean}`, type: "stock-origin",
      symbol: clean || "Asset", name,
    };
    selection = pending;
    writeContext?.("globe", { symbol: clean }, { replace: true });
    if (!clean) {
      pending.invalid = true;
      pending.error = "Invalid symbol. Search for a ticker or company name.";
      syncScene();
      return;
    }
    stockRequest = new AbortController();
    const { signal } = stockRequest;
    loadingStock = clean;
    syncScene();

    // Avoid a second round-trip for fast lookups. A slow provider shouldn't
    // prevent inspection of the locally available footprint and event archive.
    const previewTimer = setTimeout(async () => {
      const preview = await fetchStockProfile(clean, name, signal, true).catch(() => null);
      if (!preview || signal.aborted || selection !== pending || loadingStock !== clean) return;
      if (!preview.coverage?.identified) return;
      stockProfile = preview;
      Object.assign(pending, assetSelection(preview), { loading: true });
      syncScene();
    }, 400);

    let profile;
    try {
      profile = await fetchStockProfile(clean, name, signal);
    } catch (error) {
      if (signal.aborted) return;
      pending.error = error.status === 400
        ? "Invalid symbol. Check the ticker or select a search result."
        : "Couldn’t load the latest data. Try again or search for another asset.";
    } finally {
      clearTimeout(previewTimer);
    }
    if (signal.aborted) return;
    loadingStock = null;
    stockRequest = null;
    pending.loading = false;
    if (profile?.coverage?.identified === false) {
      // An unknown ticker should not acquire a fictional location or footprint.
      stockProfile = null;
      if (selection === pending) {
        delete pending.profile;
        pending.error = "Couldn’t verify this ticker. Check the symbol or retry when market data is available.";
      }
      syncScene();
      return;
    }
    if (profile) {
      stockProfile = profile;
      if (selection?.type === "stock-origin" && selection.symbol === clean) {
        selection = assetSelection(profile);
        engine?.flyTo(profile.origin.lat, profile.origin.lon, preserveZoom ? null : 2.75);
      }
    }
    syncScene();
  }

  async function addToCompare(symbol, name = "") {
    const clean = globeSymbol(symbol);
    if (!clean) return;
    const base = compareProfiles.length ? compareProfiles : stockProfile ? [stockProfile] : [];
    if (base.some((p) => p.symbol === clean) || base.length >= 3) return;
    if (!base.length) {
      await selectStock(clean, name);
      if (!destroyed && stockProfile?.symbol === clean) searchInput.focus();
      return;
    }
    closeSearchSmooth(true);
    searchQuery = "";
    searchInput.value = "";
    searchInput.blur();
    scheduleHideHover(true);
    cancelStockRequest();
    stockRequest = new AbortController();
    const { signal } = stockRequest;
    let profile;
    try {
      profile = await fetchStockProfile(clean, name, signal);
    } catch {
      if (signal.aborted) return;
      stockRequest = null;
      selection = { type: "stock-origin", id: `stock-origin:${clean}`, symbol: clean,
        name, error: "Couldn’t add this asset to the comparison.", compare: true };
      syncScene();
      return;
    }
    if (signal.aborted) return;
    stockRequest = null;
    if (profile.coverage?.identified === false) {
      selection = { type: "stock-origin", id: `stock-origin:${clean}`, symbol: clean,
        name, error: "Couldn’t verify this ticker for comparison.", compare: true };
      syncScene();
      return;
    }
    compareProfiles = [...base, profile];
    stockProfile = null;
    selection = null;
    engine?.resetView();
    syncScene();
  }

  function removeFromCompare(symbol) {
    cancelStockRequest();
    dossierViews.delete(symbol);
    compareProfiles = compareProfiles.filter((p) => p.symbol !== symbol);
    selection = null;
    if (compareProfiles.length === 1) {
      stockProfile = compareProfiles[0];
      compareProfiles = [];
      writeContext?.("globe", { symbol: stockProfile.symbol }, { replace: true });
      showStockDossier(stockProfile);
      return;
    }
    syncScene();
  }

  function clearStock() {
    cancelStockRequest();
    dossierViews.clear();
    inspectedSymbol = "";
    clearTimeout(dossierCloseTimer);
    stockProfile = null;
    compareProfiles = [];
    selection = null;
    closeSearchSmooth(true);
    searchQuery = "";
    searchInput.value = "";
    scheduleHideHover(true);
    writeContext?.("globe", {}, { replace: true });
    engine?.resetView();
    syncScene();
  }

  function updateOrbitBtn() {
    const btn = root.querySelector("[data-toggle-orbit]");
    if (btn) {
      btn.classList.toggle("is-active", autoOrbit);
      btn.setAttribute("aria-pressed", String(autoOrbit));
    }
  }

  function updateIntTabs() {
    root.querySelectorAll("[data-int-filter]").forEach((btn) => {
      const id = btn.dataset.intFilter;
      const active = id === activeIntFilter;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
      const meta = INT_FILTERS.find(([fId]) => fId === id);
      const baseLabel = meta ? meta[1] : id;
      const cnt = overview && id !== "ALL" ? countSignalsForFilter(id) : null;
      btn.innerHTML =
        cnt !== null && cnt > 0
          ? `${esc(baseLabel)} <em>${cnt}</em>`
          : esc(baseLabel);
    });
  }

  function updateTimeButtons() {
    root.querySelectorAll("[data-time-window]").forEach((btn) => {
      btn.classList.toggle(
        "is-active",
        !timelineOpen && btn.dataset.timeWindow === timeWindow,
      );
    });
    const tlBtn = root.querySelector("[data-toggle-timeline]");
    if (tlBtn) tlBtn.classList.toggle("is-active", timelineOpen);
  }

  function updateLayerControls() {
    updateOrbitBtn();
    root.querySelector("[data-toggle-solar]")?.setAttribute("aria-pressed", String(solarLighting));
    root.querySelector("[data-toggle-ruler]")?.setAttribute("aria-pressed", String(rulerActive));
    const extraCount = Number(layers.fabs) + Number(layers.catalysts);
    for (const layersBtn of root.querySelectorAll("[data-toggle-layers-menu]")) {
      layersBtn.setAttribute("aria-expanded", String(layersMenuOpen));
      layersBtn.classList.toggle("is-active", layersMenuOpen || extraCount > 0);
      const label = layersBtn.hasAttribute("data-map-tools") ? "Map tools" : "More";
      layersBtn.textContent = extraCount > 0 ? `${label} (${extraCount})` : label;
    }
    root.querySelectorAll("[data-toggle-layer]").forEach((btn) => {
      const key = btn.dataset.toggleLayer;
      const on = !!layers[key];
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      const em = btn.querySelector("em");
      if (em) em.textContent = on ? "ON" : "OFF";
    });
    root.querySelectorAll("[data-surface-mode]").forEach((btn) => {
      const active = btn.dataset.surfaceMode === surfaceMode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    root.querySelector(".globe-shell")?.classList.toggle(
      "is-terrain-active",
      surfaceMode !== "obsidian",
    );
    if (layersPopover) {
      layersPopover.classList.toggle("is-open", layersMenuOpen);
      layersPopover.inert = !layersMenuOpen;
      shellEl.classList.toggle("has-map-tools", layersMenuOpen);
      layersPopover.setAttribute("aria-hidden", layersMenuOpen ? "false" : "true");
    }
    if (overview) {
      const cbCnt = overview.macroAnalytics?.centralBankMatrix?.length || 0;
      const macroBadge = root.querySelector("[data-macro-matrix-badge]");
      if (macroBadge && cbCnt > 0) macroBadge.textContent = `G${cbCnt}`;

      const setTip = (layerKey, text) => {
        const el = root.querySelector(`.globe-dock-layer-btn[data-toggle-layer="${layerKey}"]`);
        if (el) el.title = text;
      };
      const cablesCnt = overview.subseaMeta?.renderedCount || overview.subseaCables?.length || 0;
      const lpCnt = overview.subseaMeta?.totalLandingPoints || overview.subseaLandingPoints?.length || 0;
      setTip(
        "subsea",
        overview.subseaMeta?.live
          ? `Toggle live TeleGeography ${cablesCnt.toLocaleString("en-US")} subsea cables & ${lpCnt.toLocaleString("en-US")} coastal landing stations`
          : `Toggle subsea fiber layer (static fallback: ${cablesCnt} cables · TeleGeography offline)`,
      );
      const pipeCnt = overview.pipelines?.length || 0;
      const gieCnt = (overview.gieLngTerminals?.length || 0) + (overview.gieStorageFacilities?.length || 0);
      const hubCnt = overview.energyTerminals?.length || 0;
      setTip(
        "energy",
        `Toggle ${pipeCnt} strategic oil/gas/HVDC pipelines, ${hubCnt} energy hubs & ${gieCnt} live GIE gas sites`,
      );
      const cloudCnt = overview.cloudRegions?.length || 0;
      const dcCnt = overview.dcFacilities?.length || 0;
      const ixpCnt = overview.topIxps?.length || 0;
      const dcSrc = overview.peeringMeta?.dcLive ? "live PeeringDB" : "fallback catalog";
      setTip(
        "cloud",
        `Toggle ${cloudCnt} cloud/AI regions, ${dcCnt.toLocaleString("en-US")} DCs (${dcSrc}) & ${ixpCnt.toLocaleString("en-US")} live PCH IXPs`,
      );
      const cpCnt = overview.maritimeChokepoints?.length || 0;
      setTip(
        "chokepoints",
        `Toggle ${cpCnt} IMF PortWatch maritime chokepoints & live daily AIS transits`,
      );
      const refCnt = overview.refineries?.length || 0;
      const ctYr = overview.refineriesMeta?.inventoryYear ? ` (${overview.refineriesMeta.inventoryYear})` : "";
      setTip(
        "refineries",
        `Toggle ${refCnt.toLocaleString("en-US")} global Oil, Gas/LNG, Petrochem, REE & Metal refineries (Climate TRACE${ctYr} + curated flagship I/O)`,
      );
    }
  }

  async function loadHistory(days = historyDays, cutoff = null) {
    historyDays = days;
    const token = ++historyToken;
    try {
      const data = await request(
        `/api/globe/history?days=${days}` + (cutoff ? "&untilMs=" + Math.round(cutoff) : ""),
      );
      if (destroyed || token !== historyToken) return;
      if (!timelineOpen) return;
      historyData = cutoff && historyData?.days === days ? { ...historyData, events: data.events } : data;
      syncScene({ preserveTimelineSlider: cutoff != null });
    } catch {
      // Retain existing view if history fetch fails
    }
  }

  function localSearchSnapshot(q) {
    const ql = String(q || "")
      .trim()
      .toLowerCase();
    const vessel=!comparing&&vesselResult(q,overview?.vessels);
    if(vessel)return {query:q,nodes:[vessel],stocks:[],corridors:[]};
    const infraHits = [
      ...(overview?.maritimeChokepoints || []).map((cp) => ({
        id: cp.id,
        title: cp.name,
        subtitle: `${cp.tradeShare}${Number.isFinite(cp.avg7dTotal) ? ` · ${cp.avg7dTotal} transits/d` : ""}`,
        intType: "CHOKEPOINT",
        status: "open",
        hay: `${cp.name} ${cp.shortName} ${cp.region} ${cp.tradeShare} ${(cp.commodities || []).join(" ")} chokepoint strait canal`.toLowerCase(),
      })),
      ...(overview?.vessels || []).map((v) => ({
        id: v.id,
        title: v.name,
        subtitle: `${v.vesselClass.toUpperCase()} · ${v.corridor || "AIS"}${Number.isFinite(v.sog) ? ` · ${v.sog} kt` : ""}${v.destination ? ` -> ${v.destination}` : ""}`,
        intType: v.vesselClass === "lng" ? "LNG" : v.vesselClass === "tanker" ? "TANKER" : "VESSEL",
        status: "open",
        hay: `${v.name} ${v.mmsi} ${v.imo} ${v.flag} ${v.destination} ${v.corridor} ${v.vesselClass} ship vessel tanker`.toLowerCase(),
      })),
      ...(overview?.subseaLandings || []).map((t) => ({
        id: t.id,
        title: t.name,
        subtitle: t.subType,
        intType: "SUBSEA",
        status: "open",
        hay: `${t.name} ${t.shortName} ${t.region} ${t.subType} subsea cable landing ${(t.symbols || []).join(" ")}`.toLowerCase(),
      })),
      ...(overview?.refineries || []).map((r) => ({
        id: r.id,
        title: r.name,
        subtitle: `${r.capacity || "Refinery"} · ${r.operator} (${r.country})`,
        intType:
          r.category === "ree"
            ? "REF_REE"
            : r.category === "metals"
              ? "REF_METALS"
              : r.category === "gas"
                ? "REF_GAS"
                : "REF_OIL",
        status: "open",
        hay: `${r.name} ${r.shortName} ${r.operator} ${r.country} ${r.region} ${r.category} ${r.subCategory} ${(r.inputs || []).join(" ")} ${(r.outputs || []).join(" ")} refinery rare earth`.toLowerCase(),
      })),
      ...(overview?.energyTerminals || []).map((t) => ({
        id: t.id,
        title: t.name,
        subtitle: t.subType,
        intType: "ENERGY",
        status: "open",
        hay: `${t.name} ${t.shortName} ${t.region} ${t.subType} ${(t.symbols || []).join(" ")}`.toLowerCase(),
      })),
      ...(overview?.fabMinerals || []).map((t) => ({
        id: t.id,
        title: t.name,
        subtitle: t.subType,
        intType: "FABS",
        status: "open",
        hay: `${t.name} ${t.shortName} ${t.region} ${t.subType} ${(t.symbols || []).join(" ")}`.toLowerCase(),
      })),
      ...(overview?.cloudRegions || []).map((t) => ({
        id: t.id,
        title: t.name,
        subtitle: `${t.code} · ${t.subType}`,
        intType: t.isAiSupercluster ? "AI" : "CLOUD",
        status: t.status || "open",
        hay: `${t.name} ${t.code} ${t.region} ${t.subType} ${t.gpuSpec || ""} ${(t.providers || []).join(" ")}`.toLowerCase(),
      })),
      ...(overview?.topIxps || []).map((ix) => ({
        id: ix.id,
        title: ix.name,
        subtitle: `${ix.city}, ${ix.country} · ${ix.peakTbps >= 1 ? `${ix.peakTbps.toFixed(2)} Tbps` : `${Math.round(ix.peakTbps * 1000)} Gbps`} peak`,
        intType: "IXP",
        status: "open",
        hay: `${ix.name} ${ix.city} ${ix.country} ixp tbps peering`.toLowerCase(),
      })),
      ...(overview?.dcFacilities || []).map((dc) => ({
        id: dc.id,
        title: dc.name,
        subtitle: `${dc.org} · ${dc.city}, ${dc.country} (${dc.nets} ASNs)`,
        intType: "CLOUD",
        status: "open",
        hay: `${dc.name} ${dc.org} ${dc.city} ${dc.country} datacenter colocation`.toLowerCase(),
      })),
      ...(overview?.pipelines || []).map((p) => ({
        id: p.id,
        title: p.name,
        subtitle: `${p.capacity} · ${p.route || p.commodity}`,
        intType: "ENERGY",
        status: "open",
        hay: `${p.name} ${p.code} ${p.commodity} ${p.operator || ""} ${p.route || ""} pipeline hvdc`.toLowerCase(),
      })),
      ...(overview?.subseaCables || []).map((c) => ({
        id: c.id,
        title: c.name,
        subtitle: `${c.capacityTbps ? `${c.capacityTbps} Tbps · ` : ""}Subsea Cable${c.owners ? ` · ${c.owners.slice(0, 36)}` : ""}`,
        intType: "SUBSEA",
        status: "open",
        hay: `${c.name} ${c.owners || ""} subsea cable`.toLowerCase(),
      })),
      ...(overview?.gieLngTerminals || []).map((t) => ({
        id: t.id,
        title: t.name,
        subtitle: `${t.operator} (${t.countryCode}) · ${t.sendOutGwh ?? "—"} GWh/d`,
        intType: "ENERGY",
        status: "open",
        hay: `${t.name} ${t.operator} ${t.countryCode} lng terminal`.toLowerCase(),
      })),
      ...(overview?.gieStorageFacilities || []).map((f) => ({
        id: f.id,
        title: f.name,
        subtitle: `${f.operator} (${f.countryCode}) · ${f.fullPct}% full`,
        intType: "ENERGY",
        status: "open",
        hay: `${f.name} ${f.operator} ${f.countryCode} gas storage ugs`.toLowerCase(),
      })),
      ...(overview?.subseaLandingPoints || []).map((lp) => ({
        id: `tg-lp:${lp.id}`,
        title: lp.name,
        subtitle: "TeleGeography Submarine Cable Landing Station",
        intType: "SUBSEA",
        status: "open",
        hay: `${lp.name} landing cls subsea`.toLowerCase(),
      })),
      ...(overview?.macroCatalysts || []).map((c) => ({
        id: c.id,
        title: c.title,
        subtitle: `${c.category} · ${c.city} (in ${c.daysAway}d)`,
        intType: "CATALYST",
        status: c.daysAway <= 3 ? "elevated" : "open",
        hay: `${c.title} ${c.shortName} ${c.city} ${c.category}`.toLowerCase(),
      })),
      ...CURATED_SATELLITES.map((s) => ({
        id: s.id,
        title: s.name,
        subtitle: `${s.agency} · ${s.sensor} (${s.resolution})`,
        intType: s.role === "sar" ? "MASINT" : "SATELLITE",
        status: "open",
        hay: `${s.name} ${s.shortName} ${s.agency} ${s.sensor} ${s.role} ${s.noradId} satellite orbit`.toLowerCase(),
      })),
      ...STARLINK_GATEWAYS.map((gw) => ({
        id: gw.id,
        title: gw.name,
        subtitle: `Starlink ${gw.kind === "pop" ? "Backbone PoP" : "Ka-Band Gateway"} · ${gw.region} (${gw.authority})`,
        intType: "SATELLITE",
        status: "open",
        hay: `starlink gateway pop ${gw.name} ${gw.shortName} ${gw.region} ${gw.country} ${gw.authority}`.toLowerCase(),
      })),
      ...(ql && engine?.searchStarlinks
        ? engine.searchStarlinks(ql, { limit: 4 }).map((sl) => ({
            id: sl.id,
            title: sl.name,
            subtitle: `NORAD ${sl.noradId} · ${sl.shellLabel}${sl.isDtc ? " · Direct-to-Cell" : ""} (~${sl.meanAltKm} km)`,
            intType: "SATELLITE",
            status: sl.isDtc ? "elevated" : "open",
            hay: `starlink ${sl.name} ${sl.noradId} ${sl.objectId} ${sl.shellLabel} ${sl.isDtc ? "dtc" : ""}`.toLowerCase(),
          }))
        : []),
      ...(satSummary?.firms?.thermalHubAlerts || []).slice(0, 24).map((t) => ({
        id: t.id,
        title: t.nearHub ? `Thermal · ${t.nearHub.name}` : `Thermal · ${t.region}`,
        subtitle: `${t.maxFrp} MW · ${t.count} VIIRS 375m hits · ${t.nearHub?.category || t.region}`,
        intType: "GEOINT",
        status: t.severity === "critical" ? "elevated" : "open",
        hay: `${t.nearHub?.name || ""} ${t.nearHub?.category || ""} ${t.region} ${(t.nearHub?.symbols || []).join(" ")} firms thermal fire`.toLowerCase(),
      })),
    ]
      .filter((item) => ql && item.hay.includes(ql))
      .slice(0, 6)
      .map(({ id, title, subtitle, intType, status }) => ({
        type: "node",
        id,
        title,
        subtitle,
        intType,
        status,
      }));

    const nodes = [
      ...(overview?.nodes || [])
        .filter(
          (n) =>
            !ql ||
            n.name.toLowerCase().includes(ql) ||
            n.region.toLowerCase().includes(ql) ||
            n.connection.toLowerCase().includes(ql) ||
            n.keywords?.some((kw) => kw.includes(ql)),
        )
        .slice(0, 8)
        .map((n) => ({
          type: "node",
          id: n.id,
          title: n.name,
          subtitle: n.connection,
          intType: n.intType,
          status: n.status,
        })),
      ...infraHits,
    ].slice(0, 10);
    const corridors = (overview?.corridors || [])
      .filter(
        (c) =>
          !ql ||
          c.name.toLowerCase().includes(ql) ||
          c.code.toLowerCase().includes(ql),
      )
      .slice(0, 6)
      .map((c) => ({
        type: "corridor",
        id: c.id,
        title: c.name,
        subtitle: `${c.code} · ${c.lengthKm.toLocaleString("en-US")} km`,
      }));
    const pfHoldings = overview?.portfolio?.holdings || [];
    const knownStocks = [
      ...pfHoldings.map((h) => ({
        type: "stock",
        symbol: h.symbol,
        name: h.name,
        title: h.symbol,
        subtitle: `${h.name} · ${h.weightPct}% of portfolio`,
        inPortfolio: true,
      })),
      ...(overview?.trackedStocks || [])
        .filter((s) => !pfHoldings.some((p) => p.symbol === s.symbol))
        .map((s) => ({
          type: "stock",
          symbol: s.symbol,
          name: s.name,
          title: s.symbol,
          subtitle: `${s.name} · Tracked`,
          tracked: true,
        })),
      ...featuredAssets.map((a) => ({
        type: "stock",
        symbol: a.symbol,
        title: a.symbol,
        name: a.name,
        isin: a.isin,
        subtitle: `${a.name} · ${a.exchange}`,
        tracked: false,
      })),
      ...DEFAULT_BELLWETHERS.filter(
        (sym) =>
          !pfHoldings.some((p) => p.symbol === sym) &&
          !(overview?.trackedStocks || []).some((t) => t.symbol === sym),
      ).map((sym) => ({
        type: "stock",
        symbol: sym,
        title: sym,
        subtitle: "Global Stock",
        tracked: false,
      })),
    ].filter(
      (s) =>
        !ql ||
        s.symbol.toLowerCase().includes(ql) ||
        s.isin?.toLowerCase() === ql ||
        s.name?.toLowerCase().includes(ql),
    );
    return { query: q, stocks: knownStocks, nodes, corridors };
  }

  function searchOptionKey(row) {
    const { selectStock, focusMarker, focusCorridor } = row.dataset;
    return selectStock ? "asset:" + selectStock : focusMarker ? "marker:" + focusMarker : "corridor:" + focusCorridor;
  }

  function highlightOption(step = 0) {
    const rows = [...searchDropdownSlot.querySelectorAll(".globe-search-row")];
    if (!rows.length) return;
    const current = rows.findIndex((row) => searchOptionKey(row) === searchHighlight);
    const index = step ? (current === -1 && step < 0 ? rows.length - 1
      : (current + step + rows.length) % rows.length) : current;
    const active = rows[index];
    rows.forEach((row, i) => {
      row.id = "globe-result-" + i;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(i === index));
    });
    if (active) {
      searchHighlight = searchOptionKey(active);
      searchInput.setAttribute("aria-activedescendant", active.id);
      active.scrollIntoView({ block: "nearest" });
    } else {
      searchInput.removeAttribute?.("aria-activedescendant");
    }
  }

  function renderSearchSlot() {
    clearTimeout(searchCloseTimer);
    if (!searchOpen) {
      lastSearchMounted = false;
      searchDropdownSlot.innerHTML = "";
      return;
    }
    searchDropdownSlot.innerHTML = renderSearchDropdown({
      open: true,
      query: searchQuery,
      results: searchResults,
      comparing,
      activeSymbols: activeStockProfiles().map((p) => p.symbol),
      trackedStocks: overview?.trackedStocks || [],
      portfolioHoldings: overview?.portfolio?.holdings || [],
      animate: !lastSearchMounted,
    });
    highlightOption();
    lastSearchMounted = true;
  }

  function closeSearchSmooth(immediate = false) {
    clearTimeout(searchTimer);
    searchRequest?.abort();
    clearTimeout(searchCloseTimer);
    searchOpen = false;
    comparing = false;
    searchHighlight = "";
    searchInput.setAttribute("aria-expanded", "false");
    searchInput.removeAttribute?.("aria-activedescendant");
    const dd = searchDropdownSlot.querySelector(".globe-search-dropdown");
    if (immediate || !dd) {
      lastSearchMounted = false;
      searchDropdownSlot.innerHTML = "";
      return;
    }
    dd.classList.add("is-closing");
    searchCloseTimer = setTimeout(() => {
      if (destroyed || searchOpen) return;
      lastSearchMounted = false;
      searchDropdownSlot.innerHTML = "";
    }, 150);
  }

  function runSearch(q, debounce = false) {
    clearTimeout(searchTimer);
    searchRequest?.abort();
    searchRequest = new AbortController();
    searchTask = null;
    searchHighlight = "";
    searchInput.setAttribute("aria-expanded", "true");
    searchQuery = q;
    searchOpen = true;
    searchResults = localSearchSnapshot(q);
    renderSearchSlot();
    if (debounce) searchTimer = setTimeout(startMarketSearch, 150);
    else startMarketSearch();
  }

  function startMarketSearch() {
    clearTimeout(searchTimer);
    const q = searchQuery;
    if(!comparing&&vesselResult(q,overview?.vessels))return;
    const { signal } = searchRequest;
    searchTask = request("/api/globe/search?" + new URLSearchParams({ q }),
      "GET", undefined, { signal, timeout: 5000 }).then((data) => {
      if (destroyed || signal.aborted || !searchOpen || q !== searchQuery) return;
      const mergedNodes = [...(data.nodes || []), ...searchResults.nodes];
      const highlighted = searchResults.stocks.find((s) => "asset:" + s.symbol === searchHighlight);
      const mergedStocks = rankGlobeStocks(q, [...(data.stocks || []), ...searchResults.stocks]);
      if (highlighted && !mergedStocks.slice(0, 6).some((s) => s.symbol === highlighted.symbol)) {
        mergedStocks.splice(5, 0, highlighted);
      }
      searchResults = {
        ...searchResults,
        ...data,
        nodes: [...new Map(mergedNodes.map((n) => [n.id, n])).values()].slice(0, 12),
        stocks: mergedStocks,
      };
      renderSearchSlot();
    }).catch(() => {
      // Instant local results and explicit symbol lookup remain available.
    });
  }

  async function submitSearch() {
    const q = searchInput.value;
    if (searchOpen && q === searchQuery && searchHighlight) {
      const chosen = searchDropdownSlot.querySelector('.globe-search-row[aria-selected="true"]');
      if (chosen) chosen.click();
      return;
    }
    if (!q.trim()) return;
    if (!searchOpen || q !== searchQuery) runSearch(q);
    const { signal } = searchRequest;
    const exactVessel=!comparing&&vesselResult(q,overview?.vessels);
    if(exactVessel){focusMarkerById(exactVessel.id);return;}
    const symbol = globeSymbol(q);
    // Exact local tickers never have to wait. For company names, submit the
    // current query immediately even if the debounce hasn't fired yet.
    if (!searchResults.stocks.some((s) => s.symbol === symbol)) {
      if (!searchTask) startMarketSearch();
      await searchTask;
    }
    if (destroyed || signal.aborted || q !== searchQuery || !searchOpen) return;
    const stock = rankGlobeStocks(q, searchResults.stocks).find((s) =>
      !comparing || !activeStockProfiles().some((p) => p.symbol === s.symbol));
    const node = searchResults.nodes?.[0];
    const corridor = searchResults.corridors?.[0];
    if (!stock && !node && !corridor && !symbol) return;
    const choose = comparing ? addToCompare : selectStock;
    if (comparing && activeStockProfiles().some((p) => p.symbol === symbol)) return;
    closeSearchSmooth(true);
    searchInput.blur();
    const exactPort=!comparing&&searchResults.nodes?.find(n=>n.port&&(n.port.code===q.toUpperCase().replace(/\s/g,"") || /^port\s+/i.test(q) || n.port.name.toLowerCase()===q.trim().toLowerCase()));
    if(exactPort){
      focusMarkerById(exactPort.id);
    } else if (stock && (stock.symbol === symbol || symbol.length !== 1)) {
      choose(stock.symbol, stock.name);
    } else if (node?.id && symbol.length !== 1) {
      focusMarkerById(node.id);
    } else if (corridor?.id && symbol.length !== 1) {
      focusCorridorById(corridor.id);
    } else if (symbol) {
      choose(symbol);
    }
  }

  function closeDossierSmooth() {
    ++entityToken;voyageRequest?.abort();voyageRequest=null;replayBase=null;followShip=false;
    saveDossierPosition();
    if (loadingStock && selection?.type === "stock-origin") {
      clearStock();
      return;
    }
    leavePendingStock();
    clearTimeout(dossierCloseTimer);
    engine?.setVesselTrack?.([]);
    engine?.setSatStacFootprint?.(null);
    engine?.setStarlinkGroundTarget?.(null);
    satConfig.selectedStarlinkId = null;
    satConfig.selectedGatewayId = null;
    engine?.setSatConfig?.({
      enabled: layers.satellites,
      ...satConfig,
      viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
    });
    const modalEl = modalSlot.querySelector(".globe-modal");
    // Close logically before animating. A simultaneous refresh must not
    // remount the dismissed selection while the old panel is fading out.
    selection = null;
    lastRenderedModalId = null;
    entityDetail = null;
    entityLoading = false;
    if (!modalEl) {
      syncScene();
      return;
    }
    modalEl.classList.add("is-closing");
    dossierCloseTimer = setTimeout(() => {
      if (!destroyed && !selection) syncScene();
    }, 165);
  }

  function closeDirectorySmooth() {
    clearTimeout(directoryCloseTimer);
    const dirEl = directorySlot.querySelector(".globe-directory-drawer");
    if (!dirEl) {
      activeDirectory = null;
      lastDirMounted = false;
      syncScene();
      return;
    }
    dirEl.classList.add("is-closing");
    directoryCloseTimer = setTimeout(() => {
      if (destroyed) return;
      activeDirectory = null;
      lastDirMounted = false;
      syncScene();
    }, 165);
  }

  async function pollLiveVessels() {
    if (destroyed || document.hidden || !layers.vessels || vesselPollBusy || !overview) {
      return;
    }
    vesselPollBusy = true;
    try {
      const data = await request("/api/globe/vessels");
      if (destroyed || !layers.vessels || !Array.isArray(data?.vessels)) return;
      const newer =
        (data.vesselsMeta?.lastSuccessAt || data.checkedAt || 0) >=
        (overview.vesselsMeta?.lastSuccessAt || 0);
      if (newer && (data.vessels.length || data.status === "live")) {
        overview = {
          ...overview,
          vessels: mergeFleet(overview.vessels, data.vessels),
          vesselsMeta: data.vesselsMeta || overview.vesselsMeta,
        };
      }
      const res = engine?.updateVesselsLive?.(fleetForDisplay());
      vesselLiveSync = {
        lastSyncAt: data.checkedAt || 0,
        movedCount: res?.movedCount || 0,
        polls: vesselLiveSync.polls + 1,
      };
      if (selection?.type === "vessel" && !voyageRequest) loadVoyage();
      if (
        activeDirectory === "vessels" ||
        (!activeDirectory && !timelineOpen && !activeStockProfiles().length)
      ) {
        renderLayerPanels();
      }
    } catch {
      if (selection?.type === "vessel" && !voyageRequest) loadVoyage();
    } finally {
      vesselPollBusy = false;
    }
  }

  function onResume() {
    if (document.hidden || destroyed || !layers.vessels) return;
    if (selection?.type === "vessel" && !replayBase && Date.now() - selection.data.seenAt > FRESH_MS)
      showReport({ ...selection.data, live: false, route: null });
    pollLiveVessels();
  }

  function syncVesselPoller() {
    if (layers.vessels && !destroyed) {
      if (!vesselLiveSync.lastSyncAt) {
        vesselLiveSync = {
          lastSyncAt: overview?.refreshedAt || Date.now(),
          movedCount: 0,
          polls: 0,
        };
      }
      if (!vesselPollTimer) {
        vesselPollTimer = setInterval(() => {
          pollLiveVessels();
        }, 45_000);
      }
    } else if (vesselPollTimer) {
      clearInterval(vesselPollTimer);
      vesselPollTimer = null;
    }
  }

  async function refreshOverview({ force = false } = {}) {
    if (destroyed || refreshingFeeds) return;
    refreshingFeeds = true;
    bottomRightSlot.innerHTML = renderFeedLedger({
      feeds: overview?.feeds,
      totalSignals: totalLiveSignalCount(),
      wireCount: overview?.wireCount || 0,
      refreshedAt: overview?.refreshedAt || overview?.generatedAt,
      refreshing: true,
    });
    try {
      const next = await request(
        `/api/globe/overview${force ? "?refresh=1" : ""}`,
      );
      if (destroyed) return;
      if (next) {
        const keep = !Array.isArray(next.vessels) ||
          (overview?.vesselsMeta?.lastSuccessAt || 0) > (next.vesselsMeta?.lastSuccessAt || 0);
        overview = {
          ...next,
          vessels: keep ? overview?.vessels || [] : mergeFleet(overview?.vessels, next.vessels),
          vesselsMeta: keep ? overview?.vesselsMeta : next.vesselsMeta,
        };
      }
      // Refresh the focused dossier too, without reopening a dismissed panel,
      // stealing the camera from a node or losing a good response on failure.
      if (stockProfile && !stockRequest) {
        const previous = stockProfile;
        stockRequest = new AbortController();
        const { signal } = stockRequest;
        const updated = await fetchStockProfile(previous.symbol, previous.name, signal).catch(() => null);
        if (signal.aborted) return;
        stockRequest = null;
        if (stockProfile !== previous) return;
        if (!updated || updated.coverage?.identified === false) {
          if (selection?.profile === previous) {
            selection.error = "Refresh failed. Showing the last available data.";
          }
          return;
        }
        stockProfile = updated;
        if (selection?.profile === previous) selection = assetSelection(updated);
      }
    } catch {
      // Keep last known good state.
    } finally {
      refreshingFeeds = false;
      if (!destroyed) syncScene();
    }
  }

  function showTrayClose() {
    const done = root.querySelector("[data-close-tray]");
    if (done) done.hidden = !mobileDrawerOpen && shellEl.dataset.tray !== "view";
  }
  function setTray(name = "") {
    if (name) shellEl.dataset.tray = name;
    else delete shellEl.dataset.tray;
    showTrayClose();
    for (const button of root.querySelectorAll("button[data-tray]"))
      button.setAttribute("aria-expanded", String(name === button.dataset.tray));
  }

  function setFeed(open) {
    mobileDrawerOpen = open;
    showTrayClose();
    shellEl.classList.toggle("is-mobile-drawer", open);
    root.querySelector("[data-mobile-drawer]")?.setAttribute("aria-expanded", String(open));
  }

  function onRootClick(e) {
    if (e.target.closest("[data-close-tray]")) {
      setTray();
      setFeed(false);
      root.querySelector("[data-map-tools]")?.focus({preventScroll:true});
      return;
    }
    if (e.target.closest(".globe-quick-actions button")) {
      layersMenuOpen = false;
      updateLayerControls();
      root.querySelector("[data-map-tools]")?.focus({preventScroll:true});
    }
    if (mobileDrawerOpen && !e.target.closest("[data-mobile-drawer], .globe-int-bar, .globe-hud-left input")) setFeed(false);
    const tray = e.target.closest("button[data-tray]")?.dataset.tray;
    if (tray) {
      layersMenuOpen = false;
      updateLayerControls();
      setTray(tray === shellEl.dataset.tray ? "" : tray);
      return;
    }
    if (shellEl.dataset?.tray && !e.target.closest("[data-zoom], [data-toggle-solar], [data-toggle-orbit]"))
      setTray();

    const action = e.target.closest("[data-voyage]")?.dataset.voyage;
    if (action && selection?.type === "vessel") {
      const v = selection.data;
      if (action === "fold") {
        selection.data = { ...v, folded: !v.folded };
        renderInspector();
      } else if (action === "chart") {
        selection.data = { ...v, localChart: !v.localChart };
        renderInspector();
      } else if (action === "latest") {
        if (replayBase) {
          replayBase = null;
          scrubbing = false;
          showReport(entityDetail);
        } else loadVoyage();
      } else if (action === "follow") {
        followShip = !followShip;
        if (followShip) {
          autoOrbit = false;
          engine?.setAutoOrbit(false);
          updateOrbitBtn();
        }
        showReport(v);
      } else if (action === "fit") {
        const b = wrappedBounds(voyagePoints(v));
        if (b) {
          followShip = false;
          if (shellEl.clientWidth <= 900 && shellEl.clientHeight < 665) {
            selection.data = { ...v, folded: true };
          }
          showReport(v);
          if (selection.data.folded)
            modalSlot.querySelector("[data-voyage=fold]")?.focus({ preventScroll: true });
          const size = Math.max(b.north - b.south, b.span * Math.cos((b.lat * Math.PI) / 180));
          const room = shellEl.clientWidth <= 900 ? 0.15 : 0.215;
          const safeWidth =
            shellEl.clientWidth <= 900 ? shellEl.clientWidth - 48 : Math.max(185, shellEl.clientWidth - 765);
          const extent = Math.max(
            size,
            (b.span * Math.cos((b.lat * Math.PI) / 180) * shellEl.clientHeight * room * 2) / safeWidth,
          );
          engine?.flyTo(
            b.lat,
            b.lon,
            Math.max(1.035, 1 + (extent * Math.PI) / (360 * Math.tan((19 * Math.PI) / 180) * room * 2)),
            { allowZoomOut: true },
          );
        }
      } else if (action === "back" || action === "next") {
        replayReport((v.replay ?? v.trackPointsCount - 1) + (action === "back" ? -1 : 1));
      } else if (action === "from" || action === "to") {
        followShip = false;
        showReport(v);
        const port = action === "from" ? v.departure : v.nextCall;
        const p = port.approach || port;
        engine?.flyTo(p.lat, p.lon, 1.065);
      }
      return;
    }

    if (
      layersMenuOpen &&
      !e.target.closest(".globe-layers-popover") &&
      !e.target.closest("[data-toggle-layers-menu]")
    ) {
      layersMenuOpen = false;
      updateLayerControls();
    }
    if (searchOpen && !e.target.closest(".globe-top-right")) {
      closeSearchSmooth();
    }
    if (e.target.closest("[data-globe-signin]")) {
      onSignIn?.();
      return;
    }
    if (e.target.closest("[data-refresh-feeds]")) {
      refreshOverview({ force: true });
      return;
    }
    if (e.target.closest("[data-retry-stock]") && selection?.type === "stock-origin") {
      if (selection.compare) addToCompare(selection.symbol, selection.name);
      else selectStock(selection.symbol, selection.name, { preserveZoom: true });
      return;
    }
    const reopen = e.target.closest("[data-open-dossier]");
    if (reopen) {
      const profile = stockProfile || compareProfiles.find((p) => p.symbol === (reopen.dataset.openDossier || inspectedSymbol));
      if (profile) showStockDossier(profile);
      return;
    }
    const jump = e.target.closest("[data-asset-jump]");
    if (jump) {
      switchAssetTab(jump);
      return;
    }
    if (e.target.closest("[data-close-modal]")) {
      closeDossierSmooth();
      return;
    }
    if (e.target.closest("[data-globe-snapshot]")) {
      const badge = root.querySelector("[data-snapshot-badge]");
      void (async () => {
        try {
          const dataUrl = engine?.captureSnapshot?.({ width: 1920, height: 1080 });
          if (!dataUrl) return;
          const a = document.createElement("a");
          a.href = dataUrl;
          a.download = `reentry-globe-${new Date().toISOString().slice(0, 10)}.png`;
          a.click();
          if (isAuthor) {
            const base64 = dataUrl.split(",")[1];
            if (base64) {
              if (badge) badge.textContent = "Saving…";
              await request("/api/journal/media/upload", "POST", {
                data: base64,
                symbol: stockProfile?.symbol || "",
                name: stockProfile
                  ? `${stockProfile.symbol} Globe Snapshot`
                  : `Reentry Globe Snapshot (${new Date().toISOString().slice(0, 10)})`,
                provenanceKind: "globe",
              });
              if (badge) badge.textContent = "Saved";
            }
          } else if (badge) {
            badge.textContent = "Done";
          }
          setTimeout(() => {
            if (badge) badge.textContent = "PNG";
          }, 2500);
        } catch {
          if (badge) badge.textContent = "Err";
        }
      })();
      return;
    }
    if (e.target.closest("[data-clear-stock]")) {
      clearStock();
      return;
    }
    const draftBtn = e.target.closest("[data-draft-in-studio]");
    if (draftBtn && isAuthor && model) {
      const mode = draftBtn.dataset.draftInStudio;
      if (mode === "stock" && stockProfile) {
        const exposedNodes = (stockProfile.exposures || [])
          .map((x) => x.nodeId || x.id)
          .filter(Boolean)
          .slice(0, 6);
        model.pendingDraft = {
          coverage: "asset",
          symbol: stockProfile.symbol,
          assets: [
            {
              symbol: stockProfile.symbol,
              name: stockProfile.name || stockProfile.symbol,
              exchange: stockProfile.origin?.exchange || "",
            },
          ],
          title: `${stockProfile.name || stockProfile.symbol}: Global Supply-Chain & Geopolitical Exposure`,
          body: "",
          globe: exposedNodes.length ? { nodes: exposedNodes, theaters: [] } : null,
          sources: (stockProfile.secFilings || [])
            .filter((s) => s.url)
            .slice(0, 6)
            .map((s) => ({ title: s.title || "Filing", url: s.url })),
        };
      } else if (selection) {
        const d = selection.data || {};
        const isConflict = selection.type === "conflict" || String(selection.id || "").startsWith("conflict:");
        const theaterId = isConflict ? String(d.id || selection.id || "").replace(/^conflict:/, "") : "";
        const nodeId = !isConflict && d.canonicalNodeId ? d.canonicalNodeId : !isConflict ? String(selection.id || "") : "";
        const srcUrl = entityDetail?.sourceUrl || d.url || "";
        model.pendingDraft = {
          coverage: "macro",
          symbol: "",
          assets: [],
          title: `${selection.name || d.name || "Global Intelligence"}: Impact Brief`,
          body: "",
          globe: {
            nodes: nodeId && overview?.nodes?.some((n) => n.id === nodeId) ? [nodeId] : [],
            theaters: theaterId ? [theaterId] : [],
          },
          sources: srcUrl && srcUrl.startsWith("https://")
            ? [{ title: selection.name || "Primary source", url: srcUrl }]
            : [],
        };
      }
      if (model.pendingDraft) {
        if (typeof go === "function") go("#/studio");
        else location.hash = "#/studio";
      }
      return;
    }
    if (e.target.closest("[data-open-hovered]") && activeHoverMarker) {
      openMarker(activeHoverMarker, { preserveZoom: true });
      return;
    }
    const stackedBtn = e.target.closest("[data-open-stacked]");
    if (stackedBtn) {
      const sid = stackedBtn.dataset.openStacked;
      const target = hoveredStackById.get(sid);
      if (target) {
        openMarker(target, { preserveZoom: true });
      } else if (sid) {
        focusMarkerById(sid, { preserveZoom: true });
      }
      return;
    }
    const modeBtn = e.target.closest("[data-view-mode]");
    if (modeBtn) {
      viewMode = modeBtn.dataset.viewMode;
      syncScene();
      return;
    }
    const startCmp = e.target.closest("[data-start-compare]");
    if (startCmp) {
      comparing = true;
      searchInput.value = "";
      searchInput.focus();
      return;
    }
    const addCmp = e.target.closest("[data-add-compare]");
    if (addCmp) {
      addToCompare(addCmp.dataset.addCompare, addCmp.dataset.stockName);
      return;
    }
    const remCmp = e.target.closest("[data-remove-compare]");
    if (remCmp) {
      removeFromCompare(remCmp.dataset.removeCompare);
      return;
    }
    const stockBtn = e.target.closest("[data-select-stock]");
    if (stockBtn) {
      const choose = comparing ? addToCompare : selectStock;
      choose(stockBtn.dataset.selectStock, stockBtn.dataset.stockName);
      return;
    }
    const vesselBtn = e.target.closest("[data-open-vessel]");
    if (vesselBtn) {
      openVesselMmsi(vesselBtn.dataset.openVessel, vesselBtn.dataset.vesselName || "");
      return;
    }
    const cableBtn = e.target.closest("[data-open-cable]");
    if (cableBtn) {
      openSubseaCable(cableBtn.dataset.openCable, cableBtn.dataset.cableName || "");
      return;
    }
    const landingBtn = e.target.closest("[data-open-landing]");
    if (landingBtn) {
      openLandingSlug(landingBtn.dataset.openLanding, landingBtn.dataset.landingName || "");
      return;
    }
    const markerBtn = e.target.closest("[data-focus-marker]");
    if (markerBtn) {
      focusMarkerById(markerBtn.dataset.focusMarker);
      return;
    }
    const corridorBtn = e.target.closest("[data-focus-corridor]");
    if (corridorBtn) {
      focusCorridorById(corridorBtn.dataset.focusCorridor);
      return;
    }
    const intBtn = e.target.closest("[data-int-filter]");
    if (intBtn) {
      activeIntFilter = intBtn.dataset.intFilter;
      scheduleHideHover(true);
      syncScene();
      if (activeIntFilter !== "ALL") {
        // Gently orient toward the lead signal of this discipline so the change is unmistakable
        const lead =
          [...markerById.values()].find((m) => m.liveEvent) ||
          [...markerById.values()].find((m) => m.type === "journal") ||
          [...markerById.values()].find((m) => m.type === "node");
        if (lead && Number.isFinite(lead.lat) && Number.isFinite(lead.lon)) {
          engine?.flyTo(lead.lat, lead.lon, 2.85);
        }
      }
      return;
    }
    const timeBtn = e.target.closest("[data-time-window]");
    if (timeBtn) {
      timelineOpen = false;
      timelineScrubPct = 100;
      timeWindow = timeBtn.dataset.timeWindow;
      updateTimeButtons();
      syncScene();
      return;
    }
    const openDirBtn = e.target.closest("[data-open-directory]");
    if (openDirBtn) {
      const targetLayer = openDirBtn.dataset.openDirectory;
      if (targetLayer === "macro" || targetLayer in layers) {
        const wasOn = targetLayer in layers ? layers[targetLayer] : true;
        if (targetLayer in layers) layers[targetLayer] = true;
        if (!wasOn && targetLayer === "satellites") syncSatPoller();
        if (!wasOn && targetLayer === "weather") syncWeatherPoller();
        timelineOpen = false;
        layersMenuOpen = false;
        updateTimeButtons();
        if (activeDirectory !== targetLayer) {
          dirSubTab = targetLayer === "satellites" && satConfig.mode === "starlink" ? "starlink" : "";
          dirLimit = 120;
          dirQuery = "";
          dirSort = "";
        }
        activeDirectory = targetLayer;
        if (targetLayer === "satellites" && (dirSubTab === "starlink" || dirSubTab === "gateways")) {
          loadStarlinkData({ force: false });
        }
        scheduleHideHover(true);
        syncScene();
      }
      return;
    }
    if (e.target.closest("[data-close-directory]")) {
      closeDirectorySmooth();
      return;
    }
    if (e.target.closest("[data-dir-more]")) {
      dirLimit += 120;
      renderLayerPanels();
      return;
    }
    const dirTabBtn = e.target.closest("[data-dir-tab]");
    if (dirTabBtn) {
      dirLimit = 120;
      dirSubTab = dirTabBtn.dataset.dirTab;
      if (activeDirectory === "satellites" && (dirSubTab === "starlink" || dirSubTab === "gateways")) {
        loadStarlinkData({ force: false });
      }
      syncScene();
      return;
    }
    const dirSortBtn = e.target.closest("[data-dir-sort]");
    if (dirSortBtn) {
      dirLimit = 120;
      dirSort = dirSortBtn.dataset.dirSort;
      syncScene();
      return;
    }
    if (e.target.closest("[data-toggle-timeline]")) {
      timelineOpen = !timelineOpen;
      if (timelineOpen) activeDirectory = null;
      layersMenuOpen = false;
      updateTimeButtons();
      if (timelineOpen) {
        timelineScrubPct = 100;
        syncScene();
        loadHistory(historyDays);
      } else {
        syncScene();
      }
      return;
    }
    if (e.target.closest("[data-close-timeline]")) {
      timelineOpen = false;
      timelineScrubPct = 100;
      updateTimeButtons();
      syncScene();
      return;
    }
    const histDayBtn = e.target.closest("[data-history-days]");
    if (histDayBtn) {
      timelineScrubPct = 100;
      loadHistory(Number(histDayBtn.dataset.historyDays) || 30);
      return;
    }
    if (e.target.closest("[data-toggle-layers-menu]")) {
      layersMenuOpen = !layersMenuOpen;
      updateLayerControls();
      return;
    }
    const dockTabBtn = e.target.closest("[data-dock-tab]");
    if (dockTabBtn) {
      activeDockTab = dockTabBtn.dataset.dockTab;
      dockCollapsed = false;
      syncScene();
      return;
    }
    if (e.target.closest("[data-toggle-dock-collapse]")) {
      dockCollapsed = !dockCollapsed;
      syncScene();
      return;
    }
    const surfaceModeBtn = e.target.closest("[data-surface-mode]");
    if (surfaceModeBtn) {
      const next = surfaceModeBtn.dataset.surfaceMode;
      if (next === "obsidian" || next === "terrain" || next === "physical") {
        surfaceMode = next;
        satAutoSurface = false;
        engine?.setSurfaceMode?.(surfaceMode);
        if (surfaceMode !== "obsidian") {
          if (!layers.weather) {
            activeDockTab = "terrain";
          }
          timelineOpen = false;
          updateTimeButtons();
        }
        syncScene();
      }
      return;
    }
    const tiltBtn = e.target.closest("[data-toggle-tilt]");
    if (tiltBtn) {
      terrainTilt = !terrainTilt;
      engine?.setTerrainTilt?.(terrainTilt);
      syncScene();
      return;
    }
    const flyTerrainBtn = e.target.closest("[data-fly-terrain]");
    if (flyTerrainBtn) {
      const [latS, lonS, distS] = String(flyTerrainBtn.dataset.flyTerrain || "").split(",");
      const lat = Number(latS);
      const lon = Number(lonS);
      const dist = Number(distS) || 1.12;
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        if (surfaceMode === "obsidian") {
          surfaceMode = "terrain";
          engine?.setSurfaceMode?.(surfaceMode);
        }
        autoOrbit = false;
        engine?.setAutoOrbit(false);
        updateOrbitBtn();
        engine?.flyTo(lat, lon, dist);
        syncScene();
      }
      return;
    }
    const inspectTerrainBtn = e.target.closest("[data-inspect-terrain]");
    if (inspectTerrainBtn) {
      const [latS, lonS] = String(inspectTerrainBtn.dataset.inspectTerrain || "").split(",");
      const lat = Number(latS);
      const lon = Number(lonS);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        surfaceMode = surfaceMode === "obsidian" ? "terrain" : surfaceMode;
        engine?.setSurfaceMode?.(surfaceMode);
        selection = null;
        activeDirectory = null;
        autoOrbit = false;
        engine?.setAutoOrbit(false);
        updateOrbitBtn();
        engine?.flyTo(lat, lon, 1.12);
        syncScene();
      }
      return;
    }
    const wxLayerBtn = e.target.closest("[data-wx-layer]");
    if (wxLayerBtn) {
      weatherConfig.layer = wxLayerBtn.dataset.wxLayer || "composite";
      engine?.setWeatherConfig?.({ active: layers.weather, ...weatherConfig });
      syncScene();
      return;
    }
    const wxToggleBtn = e.target.closest("[data-wx-toggle]");
    if (wxToggleBtn) {
      const k = wxToggleBtn.dataset.wxToggle;
      if (k in weatherConfig) {
        weatherConfig[k] = !weatherConfig[k];
        engine?.setWeatherConfig?.({ active: layers.weather, ...weatherConfig });
        syncScene();
      }
      return;
    }
    const wxStepBtn = e.target.closest("[data-wx-step]");
    if (wxStepBtn) {
      stopWeatherPlayback();
      weatherConfig.forecastPos = Number(wxStepBtn.dataset.wxStep) || 0;
      engine?.setWeatherConfig?.({ active: layers.weather, ...weatherConfig });
      syncScene();
      return;
    }
    if (e.target.closest("[data-wx-play]")) {
      if (weatherPlaying) stopWeatherPlayback();
      else startWeatherPlayback();
      syncScene();
      return;
    }
    const wxFlyBtn = e.target.closest("[data-wx-fly]");
    if (wxFlyBtn) {
      const [latS, lonS, distS, ...nameParts] = String(wxFlyBtn.dataset.wxFly || "").split(",");
      const lat = Number(latS);
      const lon = Number(lonS);
      const dist = Number(distS) || 1.72;
      const label = nameParts.join(",").trim();
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        activeDirectory = null;
        if (!layers.weather) {
          layers.weather = true;
          activeDockTab = "weather";
          syncWeatherPoller();
        }
        openWeatherProbe({ lat, lon, name: label, dist });
      }
      return;
    }
    const satModeBtn = e.target.closest("[data-sat-mode]");
    if (satModeBtn) {
      stopSatPlayback();
      const prevMode = satConfig.mode;
      const nextMode = satModeBtn.dataset.satMode || "clouds";
      satConfig.mode = nextMode;
      // Cleanly focus Starlink mode by hiding curated EO/FIRMS noise unless the user turns them back on,
      // while preserving full mode/overlay combinability when switching back or toggling overlays explicitly.
      if (nextMode === "starlink" && prevMode !== "starlink") {
        savedNonStarlinkToggles = {
          showOrbits: satConfig.showOrbits,
          showThermal: satConfig.showThermal,
        };
        satConfig.showOrbits = false;
        satConfig.showThermal = false;
        loadStarlinkData({ force: false });
      } else if (prevMode === "starlink" && nextMode !== "starlink" && savedNonStarlinkToggles) {
        satConfig.showOrbits = savedNonStarlinkToggles.showOrbits;
        satConfig.showThermal =
          nextMode === "thermal" ? true : savedNonStarlinkToggles.showThermal;
        savedNonStarlinkToggles = null;
      }
      engine?.setSatConfig?.({
        enabled: layers.satellites,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
      syncScene();
      return;
    }
    const satToggleBtn = e.target.closest("[data-sat-toggle]");
    if (satToggleBtn) {
      const k = satToggleBtn.dataset.satToggle;
      if (k in satConfig) {
        satConfig[k] = !satConfig[k];
        if (
          (k === "showStarlink" || k === "showStarlinkGateways") &&
          satConfig[k] &&
          !starlinkPayload?.tuples?.length
        ) {
          loadStarlinkData({ force: false });
        }
        if (k === "showStarlinkBeams" && !satConfig.showStarlinkBeams) {
          engine?.setStarlinkGroundTarget?.(null);
        }
        engine?.setSatConfig?.({
          enabled: layers.satellites,
          ...satConfig,
          viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
        });
        syncScene();
      }
      return;
    }
    const starlinkFilterBtn = e.target.closest("[data-starlink-filter]");
    if (starlinkFilterBtn) {
      const nextFilter = starlinkFilterBtn.dataset.starlinkFilter || "all";
      satConfig.starlinkFilter =
        satConfig.starlinkFilter === nextFilter && nextFilter !== "all" ? "all" : nextFilter;
      engine?.setSatConfig?.({
        enabled: layers.satellites,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
      syncScene();
      return;
    }
    const starlinkJumpBtn = e.target.closest("[data-starlink-jump]");
    if (starlinkJumpBtn) {
      const slId = starlinkJumpBtn.dataset.starlinkJump;
      if (!layers.satellites) {
        layers.satellites = true;
        activeDockTab = "satellites";
        syncSatPoller();
      }
      if (satConfig.mode !== "starlink" && !satConfig.showStarlink) {
        satConfig.showStarlink = true;
      }
      satConfig.selectedStarlinkId = slId;
      satConfig.selectedGatewayId = null;
      activeDirectory = null;
      engine?.setSatConfig?.({
        enabled: true,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
      const posInfo = engine?.getSatPosition?.(slId);
      if (posInfo?.state) {
        followSatId = null;
        engine?.setSatFollow?.(null);
        openMarker(
          {
            id: posInfo.state.id,
            type: "starlink",
            intType: "SATELLITE",
            severity: posInfo.state.isDtc ? "elevated" : "normal",
            name: posInfo.state.name,
            shortName: posInfo.state.shortName,
            lat: posInfo.state.lat,
            lon: posInfo.state.lon,
            data: posInfo.state,
          },
          { preserveZoom: true },
        );
        engine?.flyTo(posInfo.state.lat, posInfo.state.lon, 1.88);
      } else {
        loadStarlinkData({ force: false });
      }
      syncScene();
      return;
    }
    const starlinkGwBtn = e.target.closest("[data-starlink-gateway]");
    if (starlinkGwBtn) {
      const gwId = starlinkGwBtn.dataset.starlinkGateway;
      const gw = STARLINK_GATEWAY_BY_ID.get(gwId);
      if (gw) {
        if (!layers.satellites) {
          layers.satellites = true;
          activeDockTab = "satellites";
          syncSatPoller();
        }
        if (satConfig.mode !== "starlink" && !satConfig.showStarlink) {
          satConfig.showStarlink = true;
        }
        satConfig.showStarlinkGateways = true;
        satConfig.showStarlinkBeams = true;
        satConfig.selectedGatewayId = gw.id;
        satConfig.selectedStarlinkId = null;
        activeDirectory = null;
        followSatId = null;
        engine?.setSatFollow?.(null);
        engine?.setSatConfig?.({
          enabled: true,
          ...satConfig,
          viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
        });
        openMarker(
          {
            id: gw.id,
            type: "starlink-gateway",
            intType: "SATELLITE",
            severity: "normal",
            name: gw.name,
            shortName: gw.shortName,
            lat: gw.lat,
            lon: gw.lon,
            data: gw,
          },
          { preserveZoom: true },
        );
        engine?.flyTo(gw.lat, gw.lon, 1.92);
        syncScene();
      }
      return;
    }
    const satRoleBtn = e.target.closest("[data-sat-role-filter]");
    if (satRoleBtn) {
      satConfig.roleFilter = satRoleBtn.dataset.satRoleFilter || "all";
      engine?.setSatConfig?.({
        enabled: layers.satellites,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
      syncScene();
      return;
    }
    const satThermalFilterBtn = e.target.closest("[data-sat-thermal-filter]");
    if (satThermalFilterBtn) {
      satConfig.thermalFilter = satThermalFilterBtn.dataset.satThermalFilter || "all";
      engine?.setSatConfig?.({
        enabled: layers.satellites,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
      syncScene();
      return;
    }
    const conflictFilterBtn = e.target.closest("[data-conflict-filter]");
    if (conflictFilterBtn) {
      conflictConfig.filter = conflictFilterBtn.dataset.conflictFilter || "all";
      syncScene();
      return;
    }
    const conflictToggleBtn = e.target.closest("[data-conflict-toggle]");
    if (conflictToggleBtn) {
      const key = conflictToggleBtn.dataset.conflictToggle;
      if (key === "showUnrest") {
        conflictConfig.showUnrest = !conflictConfig.showUnrest;
        syncScene();
      }
      return;
    }
    const satStepBtn = e.target.closest("[data-sat-step]");
    if (satStepBtn) {
      stopSatPlayback();
      satConfig.framePos = Number(satStepBtn.dataset.satStep) || 0;
      engine?.setSatConfig?.({
        enabled: layers.satellites,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
      syncScene();
      return;
    }
    if (e.target.closest("[data-sat-play]")) {
      if (satPlaying) stopSatPlayback();
      else startSatPlayback();
      syncScene();
      return;
    }
    const satViirsBtn = e.target.closest("[data-sat-viirs-offset]");
    if (satViirsBtn) {
      satConfig.viirsDateOffset = Number(satViirsBtn.dataset.satViirsOffset) || 0;
      syncScene();
      return;
    }
    const satLightboxBtn = e.target.closest("[data-sat-lightbox]");
    if (satLightboxBtn) {
      satLightbox = {
        url: satLightboxBtn.dataset.satLightbox,
        title: satLightboxBtn.dataset.satLightboxTitle || "Sentinel-2 · 10m Optical",
        subtitle: satLightboxBtn.dataset.satLightboxSub || "",
      };
      renderSatLightboxSlot();
      return;
    }
    if (
      e.target.closest("[data-close-sat-lightbox]") &&
      (!e.target.closest("[data-sat-lightbox-inner]") ||
        e.target.closest(".globe-sat-lightbox-close"))
    ) {
      satLightbox = null;
      renderSatLightboxSlot();
      return;
    }
    const satFollowBtn = e.target.closest("[data-sat-follow]");
    if (satFollowBtn) {
      const targetSat = satFollowBtn.dataset.satFollow || "sat-s2c";
      if (!layers.satellites) {
        layers.satellites = true;
        activeDockTab = "satellites";
        syncSatPoller();
      }
      followSatId = followSatId === targetSat ? null : targetSat;
      if (String(targetSat).startsWith("starlink:")) {
        satConfig.selectedStarlinkId = targetSat;
      } else {
        satConfig.selectedSatId = targetSat;
      }
      autoOrbit = false;
      engine?.setAutoOrbit(false);
      updateOrbitBtn();
      engine?.setSatConfig?.({
        enabled: true,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
      engine?.setSatFollow?.(followSatId, 1.82);
      syncScene();
      return;
    }
    const satJumpBtn = e.target.closest("[data-sat-jump]");
    if (satJumpBtn) {
      const satId = satJumpBtn.dataset.satJump;
      satConfig.selectedSatId = satId;
      if (!layers.satellites) {
        layers.satellites = true;
        activeDockTab = "satellites";
        syncSatPoller();
      }
      activeDirectory = null;
      engine?.setSatConfig?.({
        enabled: true,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
      const satList = lastSatTelemetry?.satellites || engine?.getSatTelemetry?.()?.satellites || [];
      const found = satList.find((s) => s.id === satId);
      if (found) {
        followSatId = null;
        engine?.setSatFollow?.(null);
        openMarker(
          {
            id: found.id,
            type: "satellite",
            intType: found.role === "sar" ? "MASINT" : "SATELLITE",
            severity: found.role === "sar" ? "elevated" : "normal",
            name: found.name,
            shortName: found.shortName,
            lat: found.lat,
            lon: found.lon,
            data: found,
          },
          { preserveZoom: true },
        );
        engine?.flyTo(found.lat, found.lon, found.role === "geo" ? 2.55 : 1.9);
      } else {
        pendingSatFocusId = satId;
      }
      syncScene();
      return;
    }
    const satThermalBtn = e.target.closest("[data-sat-open-thermal]");
    if (satThermalBtn) {
      const tid = satThermalBtn.dataset.satOpenThermal;
      const allPts = [
        ...(satSummary?.firms?.thermalHubAlerts || []),
        ...(satSummary?.firms?.thermalPoints || []),
      ];
      const pt = allPts.find((p) => p.id === tid);
      if (pt) {
        activeDirectory = null;
        if (!layers.satellites) {
          layers.satellites = true;
          activeDockTab = "satellites";
          syncSatPoller();
        }
        followSatId = null;
        engine?.setSatFollow?.(null);
        openMarker(
          {
            id: pt.id,
            type: "firms-thermal",
            intType: "GEOINT",
            severity: pt.severity || "elevated",
            name: pt.nearHub
              ? `Thermal Anomaly · ${pt.nearHub.name}`
              : `VIIRS 375m Thermal · ${pt.region}`,
            shortName: pt.nearHub ? `${pt.nearHub.name} · ${pt.maxFrp}MW` : `${pt.maxFrp}MW`,
            lat: pt.lat,
            lon: pt.lon,
            data: pt,
          },
          { preserveZoom: true },
        );
        engine?.flyTo(pt.lat, pt.lon, 1.55);
      }
      return;
    }
    const satFlyBtn = e.target.closest("[data-sat-fly]");
    if (satFlyBtn) {
      const [laS, loS, dS] = String(satFlyBtn.dataset.satFly || "").split(",");
      const la = Number(laS);
      const lo = Number(loS);
      if (Number.isFinite(la) && Number.isFinite(lo)) {
        followSatId = null;
        engine?.setSatFollow?.(null);
        engine?.flyTo(la, lo, Number(dS) || 1.6);
      }
      return;
    }
    const loadPassBtn = e.target.closest("[data-load-sat-passes]");
    if (loadPassBtn) {
      const [laS, loS] = String(loadPassBtn.dataset.loadSatPasses || "").split(",");
      const la = Number(laS);
      const lo = Number(loS);
      if (Number.isFinite(la) && Number.isFinite(lo)) {
        hydrateSatPasses(la, lo);
      }
      return;
    }
    const layerBtn = e.target.closest("[data-toggle-layer]");
    if (layerBtn) {
      const key = layerBtn.dataset.toggleLayer;
      if (key in layers) {
        layers[key] = !layers[key];
        if (layers[key]) {
          activeDockTab = key;
        }
        if (
          layers[key] &&
          (key === "weather" ||
            key === "satellites" ||
            key === "conflicts" ||
            key === "subsea" ||
            key === "energy" ||
            key === "cloud" ||
            key === "chokepoints" ||
            key === "vessels" ||
            key === "refineries" ||
            key === "fabs")
        ) {
          timelineOpen = false;
          updateTimeButtons();
        }
        if (!layers[key] && key === "vessels") {
          if (selection?.type === "vessel") closeDossierSmooth();
          engine?.setVesselTrack?.([]);
        }
        if (key === "vessels") {
          syncVesselPoller();
        }
        if (key === "weather") {
          syncWeatherPoller();
        }
        if (key === "satellites") {
          syncSatPoller();
        }
        if (!layers[key] && activeDirectory === key) {
          activeDirectory = null;
        }
        syncScene();
      }
      return;
    }
    if (layersMenuOpen && !e.target.closest(".globe-bottom-center")) {
      layersMenuOpen = false;
      updateLayerControls();
    }
    const zoomBtn = e.target.closest("[data-zoom]");
    if (zoomBtn) {
      engine?.zoomBy(Number(zoomBtn.dataset.zoom));
      return;
    }
    if (e.target.closest("[data-reset-cam]")) {
      engine?.resetView();
      return;
    }
    if (e.target.closest("[data-compass-reset]")) {
      engine?.resetOrientation?.();
      return;
    }
    if (e.target.closest("[data-toggle-solar]")) {
      solarLighting = !solarLighting;
      engine?.setLightingMode?.(solarLighting ? "solar" : "eclipse");
      e.target.closest("[data-toggle-solar]").classList.toggle("is-active", solarLighting);
      e.target.closest("[data-toggle-solar]").setAttribute("aria-pressed", String(solarLighting));
      return;
    }
    if (e.target.closest("[data-toggle-ruler]")) {
      rulerActive = !rulerActive;
      if (!rulerActive) {
        rulerPoints = [];
        engine?.setRulerPoints?.([]);
      }
      e.target.closest("[data-toggle-ruler]").classList.toggle("is-active", rulerActive);
      e.target.closest("[data-toggle-ruler]").setAttribute("aria-pressed", String(rulerActive));
      renderRulerBar();
      return;
    }
    if (e.target.closest("[data-ruler-clear]")) {
      rulerPoints = [];
      engine?.setRulerPoints?.([]);
      renderRulerBar();
      return;
    }
    if (e.target.closest("[data-mobile-drawer]")) {
      setFeed(!mobileDrawerOpen);
      return;
    }
    const presetBtn = e.target.closest("[data-preset]");
    if (presetBtn) {
      applyPreset(presetBtn.dataset.preset);
      layersMenuOpen = false;
      updateLayerControls();
      return;
    }
    if (e.target.closest("[data-toggle-aviation]")) {
      toggleAviationLayer();
      return;
    }
    if (e.target.closest("[data-open-hydro-gauges]")) {
      layersMenuOpen = false;
      updateLayerControls();
      openHydroGaugesModal();
      return;
    }
    if (e.target.closest("[data-open-stress-test]")) {
      layersMenuOpen = false;
      updateLayerControls();
      openStressTestModal("hormuz-30d");
      return;
    }
    const stressScenarioBtn = e.target.closest("[data-stress-scenario]");
    if (stressScenarioBtn) {
      openStressTestModal(stressScenarioBtn.dataset.stressScenario);
      return;
    }
    const stressFlyBtn = e.target.closest("[data-stress-fly]");
    if (stressFlyBtn) {
      const [la, lo, d] = stressFlyBtn.dataset.stressFly.split(",").map(Number);
      if (Number.isFinite(la) && Number.isFinite(lo)) {
        closeTool();
        engine?.flyTo(la, lo, Number.isFinite(d) ? d : 1.9, { allowZoomOut: true });
      }
      return;
    }
    if (e.target.closest("[data-close-tools-modal]")) {
      closeTool();
      return;
    }
    if (e.target.closest("[data-copy-permalink]")) {
      copyExactPermalink();
      return;
    }
    if (e.target.closest("[data-toggle-orbit]")) {
      autoOrbit = !autoOrbit;
      if (autoOrbit && followShip) {
        followShip = false;
        showReport(selection.data);
      }
      engine?.setAutoOrbit(autoOrbit);
      updateOrbitBtn();
      return;
    }
    if (searchOpen && !e.target.closest(".globe-top-right")) {
      closeSearchSmooth();
    }
  }

  function onRootPointerOver(e) {
    const row = e.target.closest("[data-hover-marker]");
    if (row) engine?.setExternalHover(row.dataset.hoverMarker);
    const prev = e.target.closest("[data-preview-stock]");
    if (prev && !stockProfile && compareProfiles.length < 2) {
      previewHoldingArcs(prev.dataset.previewStock);
    }
    const conflictTarget = e.target.closest('[data-focus-marker^="conflict:"]');
    if (conflictTarget) {
      const tid = conflictTarget.dataset.focusMarker.replace(/^conflict:/, "");
      const theater = (overview?.conflictTheaters || []).find((t) => t.id === tid);
      if (theater?.involvedNations?.length) {
        engine?.setHighlightedNations?.(theater.involvedNations, {
          lat: theater.lat,
          lon: theater.lon,
        });
      }
    }
  }

  function onRootPointerOut(e) {
    const row = e.target.closest("[data-hover-marker]");
    if (row && !hoverCardLocked) engine?.setExternalHover(null);
    const prev = e.target.closest("[data-preview-stock]");
    if (prev && !hoverCardLocked) engine?.setPreviewArcs([]);
    const conflictTarget = e.target.closest('[data-focus-marker^="conflict:"]');
    if (conflictTarget && !hoverCardLocked) {
      syncNationHighlight(null);
    }
  }

  function onKeyDown(e) {
    if (e.defaultPrevented || e.target?.closest?.("dialog[open]")) return;
    if (e.target?.shadowRoot?.querySelector("dialog[open]")) return;
    if (e.target?.dataset?.assetJump && ["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      const tabs = [...modalSlot.querySelectorAll("[data-asset-jump]")];
      const index = tabs.indexOf(e.target);
      const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1
        : (index + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      switchAssetTab(tabs[next]);
      return;
    }
    if (e.key === "Escape" && root.querySelector("#globe-tools-modal-slot")?.querySelector(".globe-tools-modal")) {
      closeTool();
      return;
    }
    if (e.key === "Escape" && (shellEl.dataset?.tray || mobileDrawerOpen)) {
      const trigger = shellEl.dataset.tray === "layers" ? '[data-tray="layers"]' : "[data-map-tools]";
      setTray();
      setFeed(false);
      root.querySelector(trigger)?.focus({preventScroll:true});
      return;
    }
    if (e.key !== "Escape" && e.target?.closest?.(".globe-asset")) return;
    if (
      e.key === "/" &&
      document.activeElement !== searchInput &&
      !e.metaKey &&
      !e.ctrlKey
    ) {
      const tag = document.activeElement?.tagName;
      if (tag !== "INPUT" && tag !== "TEXTAREA") {
        e.preventDefault();
        searchInput.focus();
      }
    } else if (e.key === "Escape" || e.code === "Escape") {
      if (satLightbox) {
        satLightbox = null;
        renderSatLightboxSlot();
      } else if (layersMenuOpen) {
        layersMenuOpen = false;
        updateLayerControls();
      } else if (searchOpen) {
        e.preventDefault();
        closeSearchSmooth();
        searchInput.blur();
      } else if (selection) {
        closeDossierSmooth();
      } else if (activeDirectory) {
        closeDirectorySmooth();
      } else if (timelineOpen) {
        timelineOpen = false;
        timelineScrubPct = 100;
        updateTimeButtons();
        syncScene();
      } else if (activeHoverMarker) {
        hoverCardLocked = false;
        scheduleHideHover(true);
      } else if (stockProfile || compareProfiles.length) {
        clearStock();
      }
    } else if (layers.weather && activeDockTab !== "satellites" && (e.code === "Space" || e.key === "[" || e.key === "]") &&
      !e.target?.closest?.("button,a,summary") && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const frameCount = weatherSummary?.frames?.length || 0;
      if (e.code === "Space" && frameCount >= 2) {
        e.preventDefault();
        if (weatherPlaying) stopWeatherPlayback();
        else startWeatherPlayback();
        syncScene();
      } else if ((e.key === "[" || e.key === "]") && frameCount >= 2) {
        e.preventDefault();
        stopWeatherPlayback();
        const cur = Math.round(weatherConfig.forecastPos);
        const next =
          e.key === "]"
            ? Math.min(frameCount - 1, cur + 1)
            : Math.max(0, cur - 1);
        weatherConfig.forecastPos = next;
        engine?.setWeatherConfig?.({ active: true, ...weatherConfig });
        syncScene();
      }
    } else if (layers.satellites && satConfig.mode === "clouds" &&
      (e.code === "Space" || e.key === "[" || e.key === "]") && !e.target?.closest?.("button,a,summary") && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const frameCount = satSummary?.frames?.length || 0;
      if (e.code === "Space" && frameCount >= 2) {
        e.preventDefault();
        if (satPlaying) stopSatPlayback();
        else startSatPlayback();
        syncScene();
      } else if ((e.key === "[" || e.key === "]") && frameCount >= 2) {
        e.preventDefault();
        stopSatPlayback();
        const cur = Math.round(satConfig.framePos);
        const next =
          e.key === "]"
            ? Math.min(frameCount - 1, cur + 1)
            : Math.max(0, cur - 1);
        satConfig.framePos = next;
        engine?.setSatConfig?.({
          enabled: true,
          ...satConfig,
          viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
        });
        syncScene();
      }
    } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
      const active = document.activeElement;
      const tag = active?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || active?.isContentEditable) {
        return;
      }
      if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
        e.preventDefault();
        engine?.panBy?.(6, 0);
      } else if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") {
        e.preventDefault();
        engine?.panBy?.(-6, 0);
      } else if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        e.preventDefault();
        engine?.panBy?.(0, -8);
      } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        e.preventDefault();
        engine?.panBy?.(0, 8);
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        engine?.zoomBy?.(-0.28);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        engine?.zoomBy?.(0.28);
      } else if (e.key === "q" || e.key === "Q") {
        e.preventDefault();
        engine?.rotateHeading?.(-15);
      } else if (e.key === "e" || e.key === "E") {
        e.preventDefault();
        engine?.rotateHeading?.(15);
      } else if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        engine?.resetOrientation?.();
      }
    }
  }

  searchInput.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!searchOpen) runSearch(searchInput.value);
      highlightOption(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Escape" || e.code === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeSearchSmooth();
      searchInput.blur();
    } else if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      submitSearch();
    }
  });
  searchInput.addEventListener("focus", () => runSearch(searchInput.value));
  searchInput.addEventListener("input", () => runSearch(searchInput.value, true));

  function onRangeChange(e) {
    if (e.target.id === "globe-timeline-range")
      loadHistory(historyDays, timelineScrubPct < 100 ? timelineCutoffMs() : null);
    if(e.target.dataset?.voyage==="report")replayReport(Number(e.target.value));
  }
  function onRootInput(e) {
    if(e.target.dataset?.voyage==="report"){replayReport(Number(e.target.value),false);return;}
    if (e.target?.id === "globe-sat-frame-range") {
      stopSatPlayback();
      satConfig.framePos = (Number(e.target.value) || 0) / 100;
      engine?.setSatConfig?.({
        enabled: layers.satellites,
        ...satConfig,
        viirsDate: resolveViirsDateStr(satConfig.viirsDateOffset),
      });
      updateSatLiveHud();
      const playBtn = root.querySelector("[data-sat-play]");
      if (playBtn) {
        playBtn.classList.remove("is-playing");
        playBtn.textContent = "▶ Play 2h";
      }
      return;
    }
    if (e.target?.id === "globe-wx-forecast-range") {
      stopWeatherPlayback();
      weatherConfig.forecastPos = (Number(e.target.value) || 0) / 100;
      engine?.setWeatherConfig?.({ active: layers.weather, ...weatherConfig });
      updateWeatherLiveHud();
      const playBtn = root.querySelector("[data-wx-play]");
      if (playBtn) {
        playBtn.classList.remove("is-playing");
        playBtn.textContent = "▶ Play 72h";
      }
      return;
    }
    if (e.target?.id === "globe-timeline-range") {
      historyToken++;
      timelineScrubPct = Number(e.target.value);
      syncScene({ preserveTimelineSlider: true });
    } else if (e.target?.id === "globe-dir-search") {
      dirLimit = 120;
      dirQuery = e.target.value;
      const listEl = directorySlot.querySelector("#globe-dir-list");
      if (listEl && activeDirectory) {
        const starlinkMatches =
          activeDirectory === "satellites" &&
          (dirSubTab === "starlink" || (!dirSubTab && satConfig.mode === "starlink"))
            ? engine?.searchStarlinks?.(dirQuery, { limit: 120, filter: "all" }) || []
            : null;
        listEl.innerHTML = renderInfrastructureDirectoryList({
          layer: activeDirectory,
          subTab: dirSubTab,
          query: dirQuery,
          sortBy: dirSort,
          pageSize: dirLimit,
          overview,
          weatherSummary,
          satSummary,
          satTelemetry: lastSatTelemetry,
          starlinkMatches,
          selectedId: selection?.id || null,
        });
        listEl.scrollTop = 0;
      }
    }
  }
  function onDocumentPointerDown(e) {
    if (shellEl.dataset?.tray && !e.target.closest?.(".globe-bottom-center")) setTray();
    if (
      layersMenuOpen &&
      !e.target.closest?.(".globe-layers-popover") &&
      !e.target.closest?.("[data-toggle-layers-menu]")
    ) {
      layersMenuOpen = false;
      updateLayerControls();
    }
    if (searchOpen && !e.target.closest?.(".globe-top-right")) {
      closeSearchSmooth();
    }
  }

  const intro = shellEl.querySelector(".globe-top-left");
  const layoutObserver = typeof ResizeObserver === "function" && new ResizeObserver(() => {
    shellEl.style.setProperty("--globe-intro", intro.offsetHeight + "px");
    if (shellEl.clientWidth > 900 && mobileDrawerOpen) setFeed(false);
    if (shellEl.clientWidth > 900 && selection?.data?.folded) {
      selection.data={...selection.data,folded:false};
      renderInspector();
    }
    if (shellEl.clientWidth > 1260 && shellEl.dataset.tray) setTray();
  });
  if (layoutObserver) {
    layoutObserver.observe(intro);
    layoutObserver.observe(shellEl);
  }
  root.addEventListener("change", onRangeChange);
  root.addEventListener("input", onRootInput);
  root.addEventListener("click", onRootClick);
  root.addEventListener("pointerover", onRootPointerOver);
  root.addEventListener("pointerout", onRootPointerOut);
  document.addEventListener("visibilitychange", onResume);
  document.addEventListener("pointerdown", onDocumentPointerDown, true);
  window.addEventListener("keydown", onKeyDown, true);

  function bootGlobe() {
    Promise.all([
      initialPage || request("/api/globe/overview"),
      preloadWorldAtlas(),
    ])
      .then(([data, topology]) => {
        if (destroyed) return;
        overview = data;
        setLoaderStage("Igniting 3D Earth shaders…", 82);
        // Default to Portfolio Constellation view automatically when the user has holdings
        if ((data.portfolio?.holdingCount || 0) > 0 && !params?.get("symbol") && !params?.get("node")) {
          viewMode = "portfolio";
        }

        engine = createGlobeEngine(stageEl, {
          topology,
          onHover: (marker, { immediate } = {}) => {
            if (marker) {
              if (wxProbeEl) wxProbeEl.classList.remove("is-visible");
              showHoverCard(marker);
            } else {
              scheduleHideHover(immediate);
            }
          },
          onSelect: (marker) => openMarker(marker, { preserveZoom: true }),
          onSurfaceHover: handleSurfaceHover,
          measuring: () => rulerActive,
          onSurfaceClick: (surf) => {
            if (rulerActive && surf) {
              rulerPoints = [...rulerPoints.slice(-5), { lat: surf.lat, lon: surf.lon }];
              engine?.setRulerPoints?.(rulerPoints);
              renderRulerBar();
              return;
            }
            if (layers.weather && surf) {
              openWeatherProbe({ lat: surf.lat, lon: surf.lon, dist: null, weather: surf.weather });
            } else if (layers.satellites && surf) {
              openSatReconProbe({ lat: surf.lat, lon: surf.lon });
            }
          },
          onCanvasPointerDown: () => {
            if(autoOrbit){autoOrbit=false;engine?.setAutoOrbit(false);updateOrbitBtn();}
            if(followShip&&selection?.type==="vessel"){followShip=false;showReport(selection.data);}
            if (layersMenuOpen) {
              layersMenuOpen = false;
              updateLayerControls();
            }
            if (searchOpen) {
              closeSearchSmooth();
              searchInput.blur();
            }
          },
          onEmptyClick: () => {
            if (activeHoverMarker && !hoverCardLocked) {
              scheduleHideHover(true);
            }
          },
          onFollowRelease: () => {
            if (followSatId) {
              followSatId = null;
              syncScene();
            }
          },
          onFirstRender: () => {
            requestAnimationFrame(() => revealGlobe());
          },
          onFrame: handleFrame,
        });

        shellEl.classList.toggle("is-fallback", !!engine.isFallback);
        engine?.setAutoOrbit(autoOrbit);
        const initialSymbol = params?.get("symbol");
        const initialNode = params?.get("node");
        const initialMode = params?.get("mode");
        const initialGround = params?.get("ground");
        const initialPreset = params?.get("preset");
        const initialSolar = params?.get("solar");
        const enabledLayers = new Set((params?.get("layers") || "").split(","));
        for (const key of Object.keys(layers)) if (enabledLayers.has(key)) layers[key] = true;
        if (layers.weather) syncWeatherPoller();
        if (layers.vessels) syncVesselPoller();
        if (layers.satellites && !initialMode) syncSatPoller();
        if (["24H", "7D"].includes(params?.get("window"))) {
          timeWindow = params.get("window");
          updateTimeButtons();
        }
        if (params?.get("tilt") === "0") {
          terrainTilt = false;
          engine?.setTerrainTilt?.(false);
        }
        const initialLat = params?.get("lat")?.trim() ? Number(params.get("lat")) : NaN;
        const initialLon = params?.get("lon")?.trim() ? Number(params.get("lon")) : NaN;
        const initialDist = params?.get("d")?.trim() ? Number(params.get("d")) : NaN;
        if (initialSolar === "1") {
          solarLighting = true;
          engine?.setLightingMode?.("solar");
          root.querySelector("[data-toggle-solar]")?.classList.add("is-active");
        }
        if (initialPreset) {
          applyPreset(initialPreset);
        }
        if (initialGround === "terrain" || initialGround === "physical" || initialGround === "obsidian") {
          surfaceMode = initialGround;
          engine?.setSurfaceMode?.(surfaceMode);
        }
        const restoreView =
          Number.isFinite(initialLat) &&
          Number.isFinite(initialLon) &&
          Math.abs(initialLat) <= 90 &&
          Math.abs(initialLon) <= 180;
        if (initialMode === "weather") {
          layers.weather = true;
          activeDockTab = "weather";
          syncWeatherPoller();
        } else if (initialMode === "satellites" || initialMode === "sat") {
          layers.satellites = true;
          activeDockTab = "satellites";
          const initialSatMode = params?.get("satMode");
          if (
            ["clouds", "viirs-day", "thermal", "viirs-night", "orbits", "starlink"].includes(
              initialSatMode || "",
            )
          ) {
            satConfig.mode = initialSatMode;
            if (initialSatMode === "starlink") {
              savedNonStarlinkToggles = { showOrbits: true, showThermal: true };
              satConfig.showOrbits = false;
              satConfig.showThermal = false;
            }
          }
          syncSatPoller();
        }
        const deck = params?.get("deck");
        if (deck && Object.hasOwn(layers, deck) && layers[deck]) activeDockTab = deck;
        syncScene();
        ready?.();

        // Safety fallback in case tab begins backgrounded and rAF is paused by the browser
        revealSafetyTimer = setTimeout(() => revealGlobe(), 2400);

        autoRefreshTimer = setInterval(() => {
          if (!document.hidden && !destroyed) refreshOverview({ force: false });
        }, 90_000);

        if (initialSymbol) {
          selectStock(initialSymbol);
        } else if (initialNode) {
          focusMarkerById(initialNode, { preserveZoom: restoreView });
        }
        if (restoreView) {
          autoOrbit = false;
          engine?.setAutoOrbit(false);
          updateOrbitBtn();
          engine?.setOrientation?.(Number(params.get("pitch")), Number(params.get("heading")));
          engine?.flyTo?.(
            initialLat,
            initialLon,
            Number.isFinite(initialDist) && initialDist >= 1.018 ? initialDist : 2.1,
            { allowZoomOut: true },
          );
        }

      })
      .catch((err) => {
        if (destroyed) return;
        revealGlobe();
        stageEl.innerHTML = `<div class="globe-error">
          <h2>Couldn’t initialize Global Intelligence</h2>
          <p>${esc(err.message || "Unable to load globe assets.")}</p>
          <button type="button" class="globe-error-retry" id="globe-retry-init">Retry observatory</button>
        </div>`;
        const retryBtn = stageEl.querySelector("#globe-retry-init");
        if (retryBtn) {
          retryBtn.onclick = () => {
            stageEl.innerHTML = "";
            globeRevealed = false;
            shellEl.classList.remove("is-ready");
            shellEl.classList.add("is-booting");
            shellEl.insertAdjacentHTML(
              "beforeend",
              globeLoadingSkeleton("Reconnecting orbital telemetry…", 30),
            );
            loaderEl = shellEl.querySelector("#globe-loader");
            bootGlobe();
          };
        }
        ready?.();
      });
  }

  bootGlobe();

  return {
    destroy() {
      destroyed = true;
      cancelStockRequest();
      searchRequest?.abort();
      clearTimeout(searchTimer);
      clearTimeout(hoverLeaveTimer);
      clearTimeout(hoverClearTimer);
      cancelAnimationFrame(hoverShowRaf);
      clearTimeout(glideTimer);
      clearTimeout(dossierCloseTimer);
      clearTimeout(directoryCloseTimer);
      clearTimeout(searchCloseTimer);
      clearTimeout(revealSafetyTimer);
      clearTimeout(loaderCleanupTimer);
      clearInterval(autoRefreshTimer);
      clearInterval(aviationPollTimer);
      clearInterval(vesselPollTimer);
      clearTimeout(staleTimer);
      voyageRequest?.abort();
      clearInterval(weatherPollTimer);
      clearTimeout(weatherFollowUpTimer);
      stopWeatherPlayback();
      clearInterval(satPollTimer);
      clearTimeout(satFollowUpTimer);
      clearTimeout(starlinkFollowUpTimer);
      stopSatPlayback();
      labelNodes.clear();
      if (layoutObserver) layoutObserver.disconnect();
      root.removeEventListener("change", onRangeChange);
      root.removeEventListener("input", onRootInput);
      root.removeEventListener("click", onRootClick);
      root.removeEventListener("pointerover", onRootPointerOver);
      root.removeEventListener("pointerout", onRootPointerOut);
      document.removeEventListener("visibilitychange", onResume);
      document.removeEventListener("pointerdown", onDocumentPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      engine?.destroy();
    },
  };
}
