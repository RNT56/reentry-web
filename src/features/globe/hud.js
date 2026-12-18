import { observationLabel } from "../../domain/macro-period.js";
import { commodities } from "../../domain/commodities.js";
import {voyagePanel,voyageChart} from "./voyage-panel.js";
import {ageLabel,isFix,vesselQuery,FRESH_MS} from "../../domain/globe-voyage.js";
// World-leading Multi-INT & Portfolio Constellation HUD renderers:
// - Optical-aperture hover cards with animated sparklines, cross-asset market proxies,
//   multi-wire corroboration, and live "Your Portfolio Exposure" indicators
// - Portfolio Constellation HUD (weighted regional concentration & shared chokepoint risks)
// - Multi-Asset Compare HUD (shared exposures & natural headwind/tailwind hedges)
// - In-depth Multi-INT Glass Dossier modals (OSINT, FININT, GEOINT, MASINT, CYBINT, TECHINT, HUMINT)

import { esc } from "../../shared/format.js";
import { globeSymbol, rankGlobeStocks } from "../../domain/globe-search.js";
import { renderSparklineSVG } from "./sparkline.js";
export { renderSparklineSVG };
import { formatPrice, renderAssetDossier, pricePerformance } from "./asset-dossier.js";
import {
  renderMaritimeFlagSvg,
  resolveVesselFlag,
} from "../../shared/maritime-flags.js";
import { icon } from "../../shared/ui.js";
import { renderMiniMapSVG } from "./minimap.js";
import {
  CURATED_SATELLITES,
  formatPassEta,
} from "../../domain/globe-satellites.js";
import {
  STARLINK_GATEWAYS,
  findNearestStarlinkGateways,
} from "../../domain/globe-starlink.js";

export function renderProvenanceChip(kind, label, title = "") {
  if (!label) return "";
  return `<span class="globe-prov-chip is-${esc(kind)}"${title ? ` title="${esc(title)}"` : ""}><i></i>${esc(label)}</span>`;
}

export function resolveEntityProvenance(type, d = {}, overview = null) {
  if (type === "vessel") {
    if (d.replay != null) return { kind: "curated", label: "REPLAY", title: "Historical AIS report" };
    if (d.conflict) return { kind: "fallback", label: "CHECK", title: d.conflict };
    if (!isFix(d)) return { kind: "fallback", label: "NO FIX" };
    if (!d.seenAt || Date.now() - d.seenAt > FRESH_MS)
      return { kind: "fallback", label: "LAST KNOWN", title: ageLabel(d.seenAt) };
    return { kind: "live", label: "AIS", title: ageLabel(d.seenAt) };
  }
  if (type === "port") return { kind: "curated", label: "PORT REFERENCE" };
  if (type === "catalyst") {
    if (d.scheduleSource === "live-official") {
      return {
        kind: "live",
        label: "OFFICIAL LIVE",
        title: "Release date fetched live from official central bank / BLS schedule",
      };
    }
    if (d.scheduleSource === "official-schedule") {
      return {
        kind: "curated",
        label: "PUBLISHED SCHED.",
        title: "Anchored to published official central bank schedule (offline fallback)",
      };
    }
    return {
      kind: "est",
      label: "EST. SCHEDULE",
      title: "Estimated calendar rule (live BLS/CB schedule unavailable)",
    };
  }
  if (type === "pipeline") {
    if (d.liveAlertCount > 0 || d.liveThermalCount > 0) {
      return {
        kind: "hybrid",
        label: "LIVE + SPEC",
        title: "Curated pipeline engineering specs enriched with live wire alerts / FIRMS thermal detections",
      };
    }
    return {
      kind: "curated",
      label: "CURATED SPEC",
      title: "Curated physical pipeline route & engineering specification (static reference)",
    };
  }
  if (type === "corridor") {
    if (d.telemetrySource === "live-imf+intel") {
      return {
        kind: "hybrid",
        label: "LIVE + ROUTE",
        title: "Curated maritime corridor geometry enriched with live IMF PortWatch chokepoint flow & hazard telemetry",
      };
    }
    return {
      kind: "curated",
      label: "CURATED ROUTE",
      title: "Curated shipping corridor reference distance & transit baseline",
    };
  }
  if (type === "subsea-landing") {
    return {
      kind: "curated",
      label: "CURATED HUB",
      title: "Curated flagship cable landing hub (click to inspect live TeleGeography cable roster)",
    };
  }
  if (type === "peering-dc") {
    if (overview?.peeringMeta?.dcLive === false) {
      return {
        kind: "fallback",
        label: "STATIC FALLBACK",
        title: "PeeringDB live API offline — showing curated flagship colocation fallback catalog",
      };
    }
    return { kind: "live", label: "PEERINGDB LIVE", title: "Live PeeringDB colocation facility record" };
  }
  if (type === "tg-cable") {
    if (overview?.subseaMeta?.live === false) {
      return {
        kind: "fallback",
        label: "STATIC FALLBACK",
        title: "TeleGeography live feed offline — showing curated fallback subsea cable",
      };
    }
    return { kind: "hybrid", label: "TG LIVE + SPEC", title: "Live TeleGeography cable geometry enriched with published capacity specs" };
  }
  if (type === "refinery") {
    if (d.dataProvenance === "live-climatetrace" || (d.climateTrace && !d.flagship)) {
      return { kind: "live", label: "CLIMATE TRACE", title: "Live Climate TRACE v6 satellite-verified facility inventory" };
    }
    if (d.dataProvenance === "live-wikidata" || (!d.flagship && !d.climateTrace)) {
      return { kind: "live", label: "WIKIDATA REG.", title: "Live Wikidata operating refinery registry" };
    }
    if (d.climateTraceEnriched || d.liveThermalCount > 0) {
      return { kind: "hybrid", label: "LIVE + REF", title: "Curated flagship I/O profile enriched with live Climate TRACE / NASA FIRMS telemetry" };
    }
    return { kind: "curated", label: "CURATED REF", title: "Curated flagship refinery capacity & Input/Output reference profile" };
  }
  if (type === "infra-fab") {
    if (d.climateTrace) {
      return { kind: "live", label: "CLIMATE TRACE", title: "Live Climate TRACE v6 satellite-verified operating mine" };
    }
    if (d.liveThermalCount > 0) {
      return { kind: "hybrid", label: "LIVE + REF", title: "Curated flagship profile enriched with live NASA FIRMS thermal detection" };
    }
    return { kind: "curated", label: "CURATED REF", title: "Curated flagship semiconductor fab / critical mineral reference profile" };
  }
  if (type === "infra-cloud") {
    return {
      kind: "hybrid",
      label: "LIVE + EST. GW",
      title: "Live provider health, PCH IXP throughput & PeeringDB DCs paired with curated estimated regional power capacity",
    };
  }
  if (type === "infra-energy") {
    if (Number.isFinite(d.storageFillPct) || Number.isFinite(d.gridTotalGw)) {
      return { kind: "hybrid", label: "LIVE + REF", title: "Curated terminal capacity paired with live EU GIE gas storage & power grid telemetry" };
    }
    return { kind: "curated", label: "CURATED REF", title: "Curated global energy hub capacity & strategic role profile" };
  }
  if (type === "chokepoint") {
    if (Number.isFinite(d.avg7dTotal)) {
      return { kind: "hybrid", label: "IMF LIVE + REF", title: "Live IMF PortWatch AIS transits paired with curated trade-share & bypass reference" };
    }
    return { kind: "curated", label: "CURATED REF", title: "Curated chokepoint profile (IMF PortWatch live transit awaiting sync)" };
  }
  if (type === "conflict-theater") {
    if (d.isDynamic) {
      return { kind: "live", label: "LIVE EMERGING", title: "Dynamically synthesized from live verified security wires" };
    }
    return {
      kind: "hybrid",
      label: d.liveEventCount > 0 ? "LIVE + BASELINE" : "CURATED THEATER",
      title: "Live GDELT/wire dispatches & UCDP/ACLED stats layered onto curated theater footprint & actor baseline",
    };
  }
  if (type === "node") {
    if (d.statusSource === "live-telemetry") {
      return { kind: "hybrid", label: "LIVE STATUS", title: "Operational status elevated by live IMF/conflict/GEOINT/CYBINT telemetry" };
    }
    if (d.liveHeadlines?.length || d.macroMetrics?.length || d.proxyQuotes?.length || d.chokepointTransit?.avg7dTotal != null) {
      return { kind: "hybrid", label: "LIVE + REF", title: "Live macro, market & wire feeds attached to curated strategic hub profile" };
    }
    return { kind: "curated", label: "CURATED HUB", title: "Curated strategic global hub baseline profile" };
  }
  if (type === "satellite") {
    return { kind: "hybrid", label: "SGP4 LIVE + SPEC", title: "Live CelesTrak SGP4 orbital propagation paired with curated sensor specs" };
  }
  if (type === "starlink") {
    const src = d.sourceLabel || "CelesTrak SupGP / 18 SDS";
    return {
      kind: d.stale ? "fallback" : "live",
      label: d.stale ? "STARLINK CACHED" : d.isDtc ? "STARLINK · DTC" : "STARLINK SGP4",
      title: `Live client SGP4 tracking sourced from ${src}`,
    };
  }
  if (type === "starlink-gateway") {
    return {
      kind: "hybrid",
      label: "CURATED + LIVE BEAMS",
      title: "FCC / ACMA / SUBTEL / Starlink PNI documented ground station paired with live overhead Starlink SGP4 links",
    };
  }
  if (
    [
      "vessel",
      "seismic",
      "cyber",
      "earth",
      "storm",
      "volcano",
      "conflict-event",
      "cloud-incident",
      "ioda-outage",
      "ics",
      "sec-8k",
      "ixp",
      "tg-landing",
      "gie-lng",
      "gie-storage",
      "firms-thermal",
      "weather-probe",
      "weather-center",
      "weather-alert",
      "sat-probe",
      "osint",
      "socmint",
      "central-bank",
      "policy",
      "maritime",
      "energy",
      "journal",
    ].includes(type)
  ) {
    return { kind: "live", label: "LIVE", title: "Real-time feed or database-backed telemetry" };
  }
  return null;
}

export function intMeta(intType, severity = "normal") {
  if (intType === "ORIGIN")
    return { label: "HQ / LISTING", cls: "is-origin", color: "#ffffff" };
  if (intType === "PORTFOLIO")
    return { label: "PORTFOLIO", cls: "is-humint", color: "#4de8b4" };
  if (severity === "critical")
    return {
      label: `${intType || "ALERT"} · CRITICAL`,
      cls: "is-critical",
      color: "#ff493b",
    };
  switch (intType) {
    case "CYBINT":
      return { label: "CYBINT", cls: "is-cybint", color: "#5ce1ff" };
    case "TECHINT":
      return { label: "TECHINT", cls: "is-cybint", color: "#74d4ff" };
    case "SUBSEA":
      return { label: "SUBSEA CLS", cls: "is-subsea", color: "#38e4ff" };
    case "IXP":
      return { label: "GLOBAL IXP", cls: "is-ixp", color: "#2cf2d6" };
    case "AI":
      return { label: "GW AI CAMPUS", cls: "is-ai", color: "#a882ff" };
    case "CLOUD":
      return { label: "CLOUD / AI", cls: "is-cybint", color: "#42d8ff" };
    case "FABS":
      return { label: "FAB / MINERAL", cls: "is-socmint", color: "#c696ff" };
    case "ENERGY":
      return { label: "ENERGY / LNG", cls: "is-finint", color: "#ffbe55" };
    case "CHOKEPOINT":
      return { label: "CHOKEPOINT", cls: "is-chokepoint", color: "#ffa940" };
    case "LNG":
      return { label: "LNG CARRIER", cls: "is-lng", color: "#ff62c8" };
    case "TANKER":
      return { label: "TANKER · AIS", cls: "is-tanker", color: "#ff7d2e" };
    case "VESSEL":
      return { label: "CARGO · AIS", cls: "is-subsea", color: "#38e4ff" };
    case "REF_OIL":
      return { label: "OIL REFINERY", cls: "is-tanker", color: "#ff7d2e" };
    case "REF_GAS":
      return { label: "GAS / LNG PLANT", cls: "is-finint", color: "#ffd66b" };
    case "REF_PETRO":
      return { label: "PETROCHEM / CHEM", cls: "is-subsea", color: "#38e4ff" };
    case "REF_REE":
      return { label: "RARE EARTHS", cls: "is-ree", color: "#e066ff" };
    case "REF_METALS":
      return { label: "METALS / SMELTER", cls: "is-humint", color: "#4de8b4" };
    case "MIN_BATTERY":
      return { label: "BATTERY MINERAL", cls: "is-humint", color: "#4de8b4" };
    case "MIN_REE_U":
      return { label: "REE / URANIUM", cls: "is-lng", color: "#ff62c8" };
    case "MIN_COPPER":
      return { label: "COPPER MINE", cls: "is-tanker", color: "#ff8f3a" };
    case "MIN_ORE":
      return { label: "BAUXITE / IRON", cls: "is-finint", color: "#ffd66b" };
    case "CATALYST":
      return { label: "CATALYST", cls: "is-finint", color: "#ffe17d" };
    case "CONFLICT":
      return { label: "ARMED CONFLICT", cls: "is-critical", color: "#ff4236" };
    case "FLASHPOINT":
      return { label: "FLASHPOINT", cls: "is-osint", color: "#f5b041" };
    case "UNREST":
      return { label: "CIVIL UNREST", cls: "is-socmint", color: "#b38cff" };
    case "WEATHER":
      return { label: "WEATHER INTEL", cls: "is-weather", color: "#38d9ff" };
    case "SATELLITE":
      return { label: "ORBITAL SAT", cls: "is-satellite", color: "#4de8b4" };
    case "GEOINT":
    case "MASINT":
      return { label: "GEOINT", cls: "is-geoint", color: "#ff7b42" };
    case "HUMINT":
      return { label: "HUMINT", cls: "is-humint", color: "#4de8b4" };
    case "FININT":
      return { label: "FININT", cls: "is-finint", color: "#f3cf74" };
    case "SOCMINT":
      return { label: "SOCMINT", cls: "is-socmint", color: "#c696ff" };
    case "OSINT":
    default:
      return { label: "OSINT", cls: "is-osint", color: "#f5a352" };
  }
}

function formatNationRoleMeta(n = {}) {
  const role = n.role || "mentioned";
  const isRuAid = role === "material_support" && n.side === "russia";
  const cls = isRuAid ? "material_support-ru" : role;
  const tag =
    role === "belligerent"
      ? "Combatant"
      : role === "standoff"
        ? "Standoff"
        : role === "deployed"
          ? "Deployed"
          : isRuAid
            ? "RU · Arms / Dual-Use"
            : role === "material_support"
              ? "Aid · Non-Combat"
              : role === "mentioned"
                ? "Reported Area"
                : "Diplomatic";
  return { role, cls, tag, isRuAid };
}

function formatConflictStatusBadge(status = "") {
  if (status === "war") return "ACTIVE WAR";
  if (status === "active") return "ARMED CONFLICT";
  if (status === "emerging") return "EMERGING CRISIS";
  if (status === "escalated") return "ESCALATED FLASHPOINT";
  return "FLASHPOINT · NO WAR";
}

function formatConflictVerificationBadge(d = {}) {
  const tier = d.verificationTier || "";
  const count = Number(d.corroboratingSources || d.corroboratingWires || d.numSources || 1);
  if (tier === "registry_verified" || d.registryVerified) {
    return { cls: "is-registry", label: "REGISTRY · UCDP/ACLED" };
  }
  if (tier === "multi_wire" || count >= 2) {
    return { cls: "is-multiwire", label: `CORROBORATED · ${Math.max(2, count)} WIRES` };
  }
  return { cls: "is-singlewire", label: "SINGLE WIRE" };
}

function formatGeoPrecisionBadge(geoPrecision = "") {
  if (geoPrecision === "exact_site") return { cls: "is-exact", label: "Exact Site" };
  if (geoPrecision === "theater_area") return { cls: "is-area", label: "~Theater Area" };
  if (geoPrecision === "country_centroid") return { cls: "is-approx", label: "~Approx. Country" };
  return null;
}

function resolveConflictIndexLabel(d = {}) {
  if (d.indexLabel) return d.indexLabel;
  if (d.status === "flashpoint" || d.status === "escalated" || d.conflictDomain === "military_flashpoint") {
    return "Tension Index";
  }
  if (d.status === "emerging" || d.isDynamic) return "Signal Velocity";
  return "Combat Intensity";
}

function resolveConflictActorsLabel(d = {}) {
  if (d.actorsLabel) return d.actorsLabel;
  if (d.status === "flashpoint" || d.status === "escalated" || d.conflictDomain === "military_flashpoint") {
    return "Standoff Parties";
  }
  if (d.status === "emerging" || d.isDynamic) return "Reported Actors (Unverified)";
  return "Belligerents";
}

function formatProxyVal(p) {
  if (!p) return "—";
  const val = Number.isFinite(p.value) ? p.value : p.price;
  if (!Number.isFinite(val)) return "—";
  if (p.unit === "%") return `${val.toFixed(2)}%`;
  if (p.unit === "FX") return val.toFixed(4);
  if (p.unit === "FX2") return val.toFixed(2);
  if (p.unit === "idx") {
    return val >= 1000
      ? Math.round(val).toLocaleString("en-US")
      : val.toFixed(1);
  }
  const sym =
    p.unit === "EUR"
      ? "€"
      : p.unit === "GBP"
        ? "£"
        : p.unit === "HKD"
          ? "HK$"
          : p.unit === "JPY"
            ? "¥"
            : "$";
  return `${sym}${val >= 1000 ? Math.round(val).toLocaleString("en-US") : val.toFixed(2)}`;
}

function renderProxyDelta(p) {
  if (!p || !Number.isFinite(p.changePct)) return "";
  const sign = p.changePct > 0 ? "+" : "";
  const cls = p.changePct > 0 ? "is-pos" : p.changePct < 0 ? "is-neg" : "";
  return `<em class="globe-proxy-chg ${cls}">${sign}${p.changePct.toFixed(1)}%</em>`;
}

function formatMacroVal(mm) {
  if (!mm || !Number.isFinite(mm.value)) return "—";
  const v = Number(mm.value);
  const u = String(mm.unit || "").trim();
  if (u === "%") return `${v.toFixed(2)}%`;
  if (u === "% YoY") return `${v.toFixed(2)}%`;
  if (u === "pp") return `${v > 0 ? "+" : ""}${v.toFixed(2)} pp`;
  if (u === "net %") return `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
  if (u === "USD tn") return `$${v.toFixed(2)}T`;
  if (u === "EUR tn") return `€${v.toFixed(2)}T`;
  if (u === "USD / barrel") return `$${v.toFixed(2)}`;
  if (u === "index") return v.toFixed(2);
  return u ? `${v.toFixed(2)} ${u}` : v.toFixed(2);
}

function formatMacroDelta(mm) {
  if (!mm || !Number.isFinite(mm.change) || Math.abs(mm.change) < 0.005) return "";
  const c = Number(mm.change);
  const sign = c > 0 ? "+" : "";
  const u = String(mm.unit || "").trim();
  if (u === "%" || u === "% YoY" || u === "pp") {
    const bps = Math.round(c * 100);
    if (Math.abs(bps) >= 1 && Math.abs(bps) <= 999) return `${bps > 0 ? "+" : ""}${bps}bp`;
  }
  return `${sign}${c.toFixed(2)}`;
}

function shortProviderLabel(provider = "") {
  const s = String(provider || "").trim();
  if (!s) return "Macro";
  if (/ecb/i.test(s)) return "ECB";
  if (/eurostat/i.test(s)) return "Eurostat";
  if (/bank of england/i.test(s)) return "BoE";
  if (/uk ons/i.test(s)) return "ONS";
  if (/japan mof/i.test(s)) return "MOF JP";
  if (/ny fed/i.test(s)) return "NY Fed";
  if (/us treasury ofr/i.test(s)) return "OFR";
  if (/us treasury/i.test(s)) return "Treasury";
  if (/us bls/i.test(s)) return "BLS";
  if (/us bea/i.test(s)) return "BEA";
  if (/sloos/i.test(s)) return "SLOOS";
  if (/h\.4\.1/i.test(s)) return "Fed H.4.1";
  if (/h\.6/i.test(s)) return "Fed H.6";
  if (/h\.10/i.test(s)) return "Fed H.10";
  if (/cboe/i.test(s)) return "CBOE";
  if (/bis/i.test(s)) return "BIS";
  if (/fred/i.test(s)) return "FRED";
  return s.slice(0, 12);
}

function formatObsDate(dateStr) {
  if (!dateStr) return "";
  const s = String(dateStr);
  if (s.endsWith("-01") && s.length === 10) return s.slice(0, 7);
  return s;
}

function stanceBadgeClass(stance = "") {
  if (/restrictive/i.test(stance)) return "is-restrictive";
  if (/accommodative/i.test(stance)) return "is-accommodative";
  return "is-neutral";
}

export function formatRelativeTime(ts) {
  if (!ts || !Number.isFinite(ts)) return "";
  const diffM = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (diffM < 60) return `${Math.max(1, diffM)}m ago`;
  const diffH = Math.round(diffM / 60);
  if (diffH < 24) return `${diffH}h ago`;
  const days = Math.round(diffH / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toISOString().slice(0, 10);
}

function formatCoords(lat, lon) {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(2)}°${ns} ${Math.abs(lon).toFixed(2)}°${ew}`;
}

function matchesDiscipline(intType, activeIntFilter = "ALL") {
  if (activeIntFilter === "ALL") return true;
  if (activeIntFilter === "CYBINT")
    return intType === "CYBINT" || intType === "TECHINT";
  if (activeIntFilter === "GEOINT")
    return intType === "GEOINT" || intType === "MASINT";
  if (activeIntFilter === "OSINT")
    return intType === "OSINT" || intType === "SOCMINT";
  return intType === activeIntFilter;
}

// ── Left Borderless Signal HUD ───────────────────────────────────────────────

export function renderLeftHUD({
  overview,
  viewMode = "global",
  stockProfile,
  compareProfiles = [],
  comparison = null,
  loadingStock,
  activeIntFilter = "ALL",
  timeWindow = "ALL",
}) {
  if (loadingStock) {
    const wireText = overview?.wireCount
      ? `${overview.wireCount} live wires`
      : "live global wires";
    return `<div class="globe-hud-left">
      <div class="globe-hud-kicker">Loading asset</div>
      <div class="globe-hud-big">${esc(loadingStock)}</div>
      <p class="globe-hud-sub">Linking live quote, 1Y history, SEC EDGAR, CISA CYBINT, USGS/NASA GEOINT, ${esc(wireText)} & Journal coverage...</p>
    </div>`;
  }

  // 1. Multi-Asset Compare Mode (2-3 pinned stocks)
  if (compareProfiles.length >= 2 && comparison) {
    const compareColors = ["#4de8b4", "#5ce1ff", "#f5a352"];
    return `<div class="globe-hud-left">
      <div class="globe-hud-kicker">MULTI-ASSET EXPOSURE COMPARE</div>
      <div class="globe-compare-pills">
        ${compareProfiles
          .map(
            (p, i) => `<span class="globe-compare-badge" style="--cmp:${compareColors[i % 3]}">
              <i></i><button type="button" data-open-dossier="${esc(p.symbol)}" aria-label="Open ${esc(p.symbol)} dossier">${esc(p.symbol)}</button>
              <button type="button" data-remove-compare="${esc(p.symbol)}" aria-label="Remove ${esc(p.symbol)}">${icon("close")}</button>
            </span>`,
          )
          .join("")}
      </div>
      <div class="globe-hud-section-title">Shared Global Exposures & Hedges${activeIntFilter !== "ALL" ? ` · ${esc(activeIntFilter)}` : ""}</div>
      <div class="globe-signal-list">
        ${(() => {
          const filteredShared = comparison.sharedNodes.filter((n) =>
            activeIntFilter === "ALL"
              ? true
              : n.assets.some((a) =>
                  matchesDiscipline(
                    (a.channel || "").split("·")[0].trim(),
                    activeIntFilter,
                  ),
                ),
          );
          return filteredShared.length
            ? filteredShared
                .slice(0, 6)
                .map(
                  (n) => `<button type="button" class="globe-signal-row" data-focus-marker="${esc(n.nodeId)}" data-hover-marker="${esc(n.nodeId)}">
                    <span class="globe-sig-dot" style="background:${n.isHedge ? "#4de8b4" : "#f5a352"}"></span>
                    <span class="globe-sig-body">
                      <strong>${esc(n.shortName || n.name)}</strong>
                      <span>${n.assets.map((a) => `${a.symbol} (${a.direction})`).join(" · ")}</span>
                    </span>
                    <span class="globe-dir-tag ${n.isHedge ? "is-tailwind" : "is-mixed"}">${n.isHedge ? "HEDGE" : "SHARED"}</span>
                  </button>`,
                )
                .join("")
            : `<p class="globe-hud-sub">No shared ${activeIntFilter !== "ALL" ? esc(activeIntFilter) + " " : ""}exposure nodes across these assets.</p>`;
        })()}
      </div>
    </div>`;
  }

  // 2. Single-Asset Deep Focus Mode
  if (stockProfile) {
    const histPrices = (stockProfile.history || []).map((p) => p.price);
    const { pct, period } = pricePerformance(stockProfile.history);
    const accent = pct !== null && pct >= 0 ? "#4de8b4" : "#ff6b4a";
    const own = stockProfile.ownership?.status;
    const ownBadge =
      own === "portfolio"
        ? `<span class="globe-int-pill is-humint">IN PORTFOLIO</span>`
        : own === "watchlist"
          ? `<span class="globe-int-pill is-cybint">WATCHLIST</span>`
          : `<span class="globe-int-pill is-finint">EXTERNAL</span>`;

    return `<div class="globe-hud-left is-asset">
      <div class="globe-hud-kicker-row">
        <span class="globe-hud-kicker">${stockProfile.quote?.historical ? "LAST CLOSE" : "FININT"} · ${esc(stockProfile.symbol)}</span>
        ${ownBadge}
      </div>
      <div class="globe-hud-metric-row">
        <span class="globe-hud-big">${esc(formatPrice(stockProfile.quote))}</span>
        ${
          pct !== null
            ? `<span class="globe-hud-delta ${pct >= 0 ? "is-pos" : "is-neg"}">${pct >= 0 ? "+" : ""}${pct.toFixed(1)}% ${period}</span>`
            : ""
        }
      </div>
      <div class="globe-hud-meta-line">
        <span>${esc(stockProfile.origin.label)}</span>
        <span>${esc(stockProfile.modelLabel || "Exposure model")}</span>
      </div>
      ${
        histPrices.length >= 2
          ? `<div class="globe-spark-wrap">
              ${renderSparklineSVG(histPrices, { accent, animate: true })}
              <div class="globe-spark-axis"><span>${period} price history</span><span>${esc(stockProfile.marketSource || "")}</span></div>
            </div>`
          : ""
      }
      ${
        stockProfile.filingGeoSplits?.length
          ? `<div class="globe-filing-geo">
              <div class="globe-hud-section-title">Filing-Cited Geographic Mix</div>
              <div class="globe-region-legend">
                ${stockProfile.filingGeoSplits
                  .slice(0, 3)
                  .map(
                    (g, i) =>
                      `<span><i style="background:${["#4de8b4", "#5ce1ff", "#f5a352"][i % 3]}"></i>${esc(g.region)} <strong>${g.pct}%</strong></span>`,
                  )
                  .join("")}
              </div>
            </div>`
          : ""
      }
      <div class="globe-hud-section-title">${activeIntFilter !== "ALL" ? `${esc(activeIntFilter)} ` : "Global "}Exposure Nodes</div>
      <div class="globe-signal-list">
        ${(() => {
          const exps = (stockProfile.exposures || []).filter((e) =>
            matchesDiscipline(e.intType, activeIntFilter),
          );
          if (!exps.length) {
            return `<p class="globe-hud-sub">No direct ${esc(activeIntFilter)} exposure nodes for ${esc(stockProfile.symbol)}. Switch to All to view full footprint.</p>`;
          }
          return exps
            .slice(0, 6)
            .map((e) => {
              const im = intMeta(e.intType, e.status);
              const count = [e.headlines, e.journalRefs, e.disclosures, e.cyberRefs, e.geointRefs]
                .reduce((n, items) => n + (items?.length || 0), 0);
              return `<button type="button" class="globe-signal-row" data-focus-marker="${esc(e.id)}" data-hover-marker="${esc(e.id)}">
                <span class="globe-sig-dot" style="background:${im.color}"></span>
                <span class="globe-sig-body">
                  <strong>${esc(e.shortName || e.name)}</strong>
                  <span>${esc(e.channel)}</span>
                </span>
                <span class="globe-dir-tag is-${esc(e.direction)}">${count > 0 ? `${count} refs` : esc(e.direction)}</span>
              </button>`;
            })
            .join("");
        })()}
      </div>
    </div>`;
  }

  // 3. Portfolio Constellation Mode (multi-asset weighted exposure across all holdings)
  const pf = overview?.portfolio;
  if (viewMode === "portfolio" && pf?.holdingCount > 0) {
    const regColors = ["#4de8b4", "#5ce1ff", "#f5a352", "#c696ff"];
    const cutoff =
      timeWindow === "24H"
        ? Date.now() - 24 * 3_600_000
        : timeWindow === "7D"
          ? Date.now() - 7 * 86_400_000
          : 0;
    const filteredShared = pf.sharedExposures.filter((exp) =>
      matchesDiscipline(exp.intType, activeIntFilter),
    );
    const liveDisciplineSignals =
      activeIntFilter !== "ALL"
        ? (overview?.breakingSignals || [])
            .filter(
              (sig) =>
                (!cutoff || !sig.publishedAt || sig.publishedAt >= cutoff) &&
                matchesDiscipline(sig.intType, activeIntFilter),
            )
            .slice(0, 5)
        : [];
    const showLiveStream = activeIntFilter !== "ALL";

    const cbLiveCount = overview?.macroAnalytics?.summary?.banksLive || 0;
    return `<div class="globe-hud-left">
      <div class="globe-hud-kicker-row">
        <div class="globe-hud-kicker">${showLiveStream ? `${esc(activeIntFilter)} · PORTFOLIO &amp; LIVE SIGNALS` : "PORTFOLIO GLOBAL CONSTELLATION"}</div>
        <button type="button" class="globe-hud-macro-btn" data-open-directory="macro" title="Open Global Central Banks &amp; Sovereign Macro Observatory">
          ${cbLiveCount ? `G${cbLiveCount} Macro` : "Macro"} ${icon("arrowRight")}
        </button>
      </div>
      <div class="globe-hud-metric-row">
        <span class="globe-hud-big">${showLiveStream ? liveDisciplineSignals.length || filteredShared.length : pf.holdingCount}</span>
        <span class="globe-hud-unit">${showLiveStream ? `${esc(activeIntFilter)} signals` : "assets mapped"}</span>
      </div>
      <div class="globe-hud-meta-line">
        <span>${pf.holdingHubs.length} global hubs · ${filteredShared.length} ${activeIntFilter !== "ALL" ? `${esc(activeIntFilter)} ` : ""}shared nodes</span>
      </div>
      ${
        !showLiveStream && pf.regionalWeights.length
          ? `<div class="globe-region-bar" aria-label="Geographic concentration">
              ${pf.regionalWeights
                .map(
                  (r, i) =>
                    `<i style="width:${r.pct}%;background:${regColors[i % 4]}" title="${esc(r.region)} ${r.pct}%"></i>`,
                )
                .join("")}
            </div>
            <div class="globe-region-legend">
              ${pf.regionalWeights
                .slice(0, 3)
                .map(
                  (r, i) =>
                    `<span><i style="background:${regColors[i % 4]}"></i>${esc(r.region)} <strong>${r.pct}%</strong></span>`,
                )
                .join("")}
              ${pf.usesEtfBenchmarkSplit ? renderProvenanceChip("est", "ETF Est.", "ETF holdings use benchmark regional weight estimates") : ""}
            </div>`
          : ""
      }
      <div class="globe-hud-section-title">${
        showLiveStream
          ? `Live ${esc(activeIntFilter)} Intelligence Stream${timeWindow !== "ALL" ? ` · ${timeWindow}` : ""}`
          : "Top Shared Portfolio Risks (Hover to Preview)"
      }</div>
      <div class="globe-signal-list">
        ${
          showLiveStream
            ? liveDisciplineSignals.length
              ? liveDisciplineSignals
                  .map((sig) => {
                    const im = intMeta(sig.intType, sig.severity);
                    return `<button type="button" class="globe-signal-row" data-focus-marker="${esc(sig.id)}" data-hover-marker="${esc(sig.id)}">
                      <span class="globe-sig-dot" style="background:${im.color}"></span>
                      <span class="globe-sig-body">
                        <strong>${esc(sig.name)}</strong>
                        <span>${esc(sig.subType || sig.provenance)}${sig.publishedAt ? ` · ${formatRelativeTime(sig.publishedAt)}` : ""}</span>
                      </span>
                    </button>`;
                  })
                  .join("")
              : filteredShared.length
                ? filteredShared
                    .slice(0, 5)
                    .map((exp) => {
                      const im = intMeta(exp.intType, "normal");
                      const syms = exp.holdings
                        .slice(0, 3)
                        .map((h) => h.symbol)
                        .join(", ");
                      return `<button type="button" class="globe-signal-row" data-focus-marker="${esc(exp.nodeId)}" data-hover-marker="${esc(exp.nodeId)}">
                        <span class="globe-sig-dot" style="background:${im.color}"></span>
                        <span class="globe-sig-body">
                          <strong>${esc(exp.shortName || exp.name)}</strong>
                          <span>${esc(syms)}${exp.holdings.length > 3 ? ` +${exp.holdings.length - 3}` : ""}</span>
                        </span>
                        <span class="globe-dir-tag is-mixed">${exp.totalWeightPct}%</span>
                      </button>`;
                    })
                    .join("")
                : `<p class="globe-hud-sub">No active ${esc(activeIntFilter)} signals in this window.</p>`
            : pf.sharedExposures
                .slice(0, 5)
                .map((exp) => {
                  const im = intMeta(exp.intType, "normal");
                  const syms = exp.holdings
                    .slice(0, 3)
                    .map((h) => h.symbol)
                    .join(", ");
                  return `<button type="button" class="globe-signal-row" data-focus-marker="${esc(exp.nodeId)}" data-hover-marker="${esc(exp.nodeId)}">
                    <span class="globe-sig-dot" style="background:${im.color}"></span>
                    <span class="globe-sig-body">
                      <strong>${esc(exp.shortName || exp.name)}</strong>
                      <span>${esc(syms)}${exp.holdings.length > 3 ? ` +${exp.holdings.length - 3}` : ""}</span>
                    </span>
                    <span class="globe-dir-tag is-mixed">${exp.totalWeightPct}%</span>
                  </button>`;
                })
                .join("")
        }
      </div>
    </div>`;
  }

  // 4. Global Real-Time Observatory HUD (FININT Benchmarks + Multi-INT Live Stream)
  const macro = overview?.macro || {};
  const macroAnalytics = overview?.macroAnalytics || {};
  const spreads = macroAnalytics.spreads || {};
  const bench = overview?.benchmarks || {};
  const sw = overview?.spaceWeather;
  const brentFutures = Number.isFinite(bench.brentFutures?.value);
  const brentVal = brentFutures ? bench.brentFutures.value : macro.brent?.value ?? null;
  const brentPoints =
    (brentFutures ? bench.brentSeries : macro.brent?.points) || [];
  const vixVal = bench.vixLive?.value ?? macro.vix?.value ?? null;
  const us10yVal = macro.us10y?.value ?? bench.us10yLive?.value ?? null;
  const eu10yVal = macro.eu10y?.value ?? null;
  const fedVal = macro.fedFunds?.value ?? null;
  const ecbVal = macro.ecbRate?.value ?? null;
  const boeVal = macro.boeRate?.value ?? null;
  const bojVal = macro.bojRate?.value ?? null;
  const spotRows=commodities.map(c=>{
    const item=bench[c.key];
    if(!Number.isFinite(item?.value)||item.symbol!==c.symbol||item.unit!=="USD")return "";
    const date=Number.isFinite(item.time)&&item.time>0&&item.time<4102444800?new Date(item.time*1000).toISOString().slice(0,10):"";
    return `<a href="#/markets?view=heatmap&amp;map=assets&amp;group=Commodities&amp;tile=${c.symbol}"><span>${esc(c.name)}<small>${date} · ${esc(c.source)}</small></span><strong>$${item.value.toLocaleString("en-US",{maximumFractionDigits:3})} / ${esc(c.unit)}</strong></a>`;
  }).join("");
  const eurusdVal = bench.eurusd?.value ?? null;
  const cbLiveCount = macroAnalytics.summary?.banksLive || 0;

  const cutoff =
    timeWindow === "24H"
      ? Date.now() - 24 * 3_600_000
      : timeWindow === "7D"
        ? Date.now() - 7 * 86_400_000
        : 0;

  const matchFilter = (sig) => {
    if (cutoff && sig.publishedAt && sig.publishedAt < cutoff) return false;
    if (activeIntFilter === "ALL") return true;
    if (activeIntFilter === "CYBINT")
      return sig.intType === "CYBINT" || sig.intType === "TECHINT";
    if (activeIntFilter === "GEOINT")
      return sig.intType === "GEOINT" || sig.intType === "MASINT";
    if (activeIntFilter === "OSINT")
      return sig.intType === "OSINT" || sig.intType === "SOCMINT";
    return sig.intType === activeIntFilter;
  };
  const breaking = (overview?.breakingSignals || [])
    .filter(matchFilter)
    .slice(0, 5);

  return `<div class="globe-hud-left">
    <div class="globe-hud-kicker-row">
      <div class="globe-hud-kicker">FININT · GLOBAL BENCHMARKS</div>
      <button type="button" class="globe-hud-macro-btn" data-open-directory="macro" title="Open Global Central Banks &amp; Sovereign Macro Observatory">
        ${cbLiveCount ? `G${cbLiveCount} Macro` : "Macro Matrix"} ${icon("arrowRight")}
      </button>
    </div>
    <div class="globe-hud-metric-row">
      <span class="globe-hud-big">${brentVal !== null ? `$${Number(brentVal).toFixed(2)}` : "Live"}</span>
      <span class="globe-hud-unit">Brent ${brentFutures ? "futures" : "spot"} / bbl</span>
      ${
        Number.isFinite(bench.brentFutures?.changePct)
          ? `<span class="globe-hud-delta ${bench.brentFutures.changePct >= 0 ? "is-neg" : "is-pos"}">${bench.brentFutures.changePct >= 0 ? "+" : ""}${bench.brentFutures.changePct.toFixed(1)}%</span>`
          : !brentFutures && Number.isFinite(macro.brent?.change)
            ? `<span class="globe-hud-delta ${macro.brent.change >= 0 ? "is-neg" : "is-pos"}">${macro.brent.change >= 0 ? "+" : ""}${macro.brent.change.toFixed(2)}</span>`
            : ""
      }
    </div>
    ${
      brentPoints.length >= 2
        ? `<div class="globe-spark-wrap">
            ${renderSparklineSVG(brentPoints, { accent: "#f5a352", height: 38, animate: true })}
            <div class="globe-spark-axis"><span>${!brentFutures ? `${esc(shortProviderLabel(macro.brent.provider))} Brent Spot` : "Brent Futures · 3M"}</span><span>${esc(brentFutures ? "Futures" : macro.brent?.date || "")}</span></div>
          </div>`
        : ""
    }
    <div class="globe-macro-bar">
      ${fedVal !== null ? `<div><span>Fed</span><strong>${Number(fedVal).toFixed(2)}%</strong></div>` : ""}
      ${ecbVal !== null ? `<div><span>ECB</span><strong>${Number(ecbVal).toFixed(2)}%</strong></div>` : ""}
      ${boeVal !== null ? `<div><span>BoE</span><strong>${Number(boeVal).toFixed(2)}%</strong></div>` : ""}
      ${bojVal !== null ? `<div><span>BoJ</span><strong>${Number(bojVal).toFixed(2)}%</strong></div>` : ""}
      ${us10yVal !== null ? `<div><span>US 10Y</span><strong>${Number(us10yVal).toFixed(2)}%</strong></div>` : ""}
      ${eu10yVal !== null ? `<div><span>EU 10Y</span><strong>${Number(eu10yVal).toFixed(2)}%</strong></div>` : ""}
      ${eurusdVal !== null ? `<div><span>EUR/USD</span><strong>${Number(eurusdVal).toFixed(4)}</strong></div>` : ""}
      ${vixVal !== null ? `<div><span>VIX</span><strong>${Number(vixVal).toFixed(1)}</strong></div>` : ""}
    </div>
    ${spotRows?`<details class="globe-spots"><summary>Commodity spot prices · USD</summary>${spotRows}</details>`:""}
    ${
      spreads.fedEcbBps != null || spreads.usEu10yBps != null || macro.euCpi?.value != null || sw?.kp != null
        ? `<div class="globe-spread-ribbon">
            ${spreads.fedEcbBps != null ? `<span>Fed–ECB <strong>${spreads.fedEcbBps >= 0 ? "+" : ""}${spreads.fedEcbBps} bp</strong></span>` : ""}
            ${spreads.usEu10yBps != null ? `<span>US–EU 10Y <strong>${spreads.usEu10yBps >= 0 ? "+" : ""}${spreads.usEu10yBps} bp</strong></span>` : ""}
            ${macro.euCpi?.value != null ? `<span>EA HICP <strong>${Number(macro.euCpi.value).toFixed(1)}%</strong></span>` : ""}
            ${sw?.kp != null ? `<span>Kp <strong>${sw.kp.toFixed(1)} ${esc(sw.scale)}</strong></span>` : ""}
          </div>`
        : ""
    }
    <div class="globe-hud-section-title">Live ${activeIntFilter !== "ALL" ? `${esc(activeIntFilter)} ` : "Multi-INT "}Signal Feed${timeWindow !== "ALL" ? ` · ${timeWindow}` : ""}</div>
    <div class="globe-signal-list">
      ${
        breaking.length
          ? breaking
              .map((sig) => {
                const im = intMeta(sig.intType, sig.severity);
                return `<button type="button" class="globe-signal-row" data-focus-marker="${esc(sig.id)}" data-hover-marker="${esc(sig.id)}">
                  <span class="globe-sig-dot" style="background:${im.color}"></span>
                  <span class="globe-sig-body">
                    <strong>${esc(sig.name)}</strong>
                    <span>${esc(sig.subType || sig.provenance)}${sig.publishedAt ? ` · ${formatRelativeTime(sig.publishedAt)}` : ""}</span>
                  </span>
                </button>`;
              })
              .join("")
          : `<p class="globe-hud-sub">No active ${esc(activeIntFilter)} signals in this window.</p>`
      }
    </div>
  </div>`;
}

function formatMetricTons(tons) {
  if (!Number.isFinite(tons) || tons <= 0) return "—";
  if (tons >= 1_000_000) return `${(tons / 1_000_000).toFixed(2)}M t/d`;
  if (tons >= 1_000) return `${Math.round(tons / 1_000)}k t/d`;
  return `${Math.round(tons)} t/d`;
}

function renderChokepointTransitBlock(cp, { compact = false } = {}) {
  if (!cp) return "";
  const mix = cp.vesselMixPct || null;
  const delta = cp.deltaVsBaselinePct;
  const deltaBadge = Number.isFinite(delta)
    ? `<em class="globe-cp-delta ${delta <= -10 ? "is-drop" : delta >= 10 ? "is-surge" : ""}">${delta >= 0 ? "+" : ""}${delta}% vs baseline</em>`
    : "";
  const comms = Array.isArray(cp.commodities) ? cp.commodities : [];
  const spark = Array.isArray(cp.sparkline) && cp.sparkline.length >= 4
    ? renderSparklineSVG(cp.sparkline, { accent: "#ffa940", height: compact ? 24 : 32, width: 316, animate: true })
    : "";

  return `<div class="globe-cp-block ${compact ? "is-compact" : "is-dossier"}">
    ${
      comms.length
        ? `<div class="globe-cp-commodities">
            ${comms.slice(0, compact ? 4 : 6).map((c) => `<span>${esc(c)}</span>`).join("")}
          </div>`
        : ""
    }
    ${
      mix && Number.isFinite(cp.avg7dTotal)
        ? `<div class="globe-cp-mix">
            <div class="globe-cp-mix-head">
              <span>IMF PORTWATCH AIS · <strong>${cp.avg7dTotal} transits/d</strong>${cp.avg7dTons ? ` · ${formatMetricTons(cp.avg7dTons)}` : ""}</span>
              ${deltaBadge}
            </div>
            <div class="globe-cp-mix-bar" title="Live 7-day vessel class mix (Tankers / Containers / Dry Bulk / Other)">
              <i class="is-tanker" style="width:${mix.tanker}%"></i>
              <i class="is-container" style="width:${mix.container}%"></i>
              <i class="is-bulk" style="width:${mix.dryBulk}%"></i>
              <i class="is-other" style="width:${mix.other}%"></i>
            </div>
            <div class="globe-cp-mix-legend">
              <span class="is-tanker"><i></i>${cp.avg7dTanker ?? 0} Tankers (${mix.tanker}%)</span>
              <span class="is-container"><i></i>${cp.avg7dContainer ?? 0} Cont. (${mix.container}%)</span>
              <span class="is-bulk"><i></i>${cp.avg7dDryBulk ?? 0} Bulk (${mix.dryBulk}%)</span>
            </div>
          </div>`
        : ""
    }
    ${spark ? `<div class="globe-cp-spark"><div class="globe-cp-spark-cap"><span>14-Day AIS Daily Transits</span><em>${esc(cp.latestDate || "Live")}</em></div>${spark}</div>` : ""}
    ${
      !compact
        ? `<div class="globe-hover-spec-bar is-dossier" style="margin-top:6px">
            ${cp.tradeShare ? `<div class="globe-spec-line"><strong>Global Trade Role</strong><span>${esc(cp.tradeShare)}</span></div>` : ""}
            ${cp.industries?.length ? `<div class="globe-spec-line"><strong>IMF Top Cargo</strong><span>${esc(cp.industries.join(", "))}</span></div>` : ""}
            ${cp.bypassRoute ? `<div class="globe-spec-line"><strong>Strategic Bypass</strong><span>${esc(cp.bypassRoute)}</span></div>` : ""}
          </div>`
        : ""
    }
  </div>`;
}

// ── Optical-Aperture Interactive Hover Card ──────────────────────────────────

export function computeHoverPlacement(
  x,
  y,
  width,
  height,
  measuredHeight = 310,
  {
    bottomClearance = 78,
    rightClearance = 18,
    topClearance = 20,
    preferLeft = null,
    measuredWidth = null,
  } = {},
) {
  const defaultCardW = Math.min(352, Math.max(260, width - 36));
  const cardW =
    Number.isFinite(measuredWidth) && measuredWidth >= 200
      ? Math.min(measuredWidth, Math.max(200, width - 36))
      : defaultCardW;
  const maxRight = Math.max(cardW + 24, width - rightClearance);
  const availH = Math.max(180, height - Math.max(24, topClearance) - bottomClearance);
  const cardH = Math.max(160, Math.min(measuredHeight || 310, availH));

  // Side selection with hysteresis so gentle orbital drift never oscillates left ↔ right
  const fitsRight = x + 52 + cardW <= maxRight;
  const fitsLeft = x - 52 - cardW >= 18;
  let goLeft;
  if (preferLeft === true) {
    goLeft = fitsLeft || !fitsRight;
  } else if (preferLeft === false) {
    goLeft = !fitsRight && fitsLeft;
  } else {
    goLeft = (x > maxRight * 0.56 && fitsLeft) || (!fitsRight && fitsLeft);
  }

  const goUp = y > (height - bottomClearance) * 0.56;
  const rawKneeX = Math.max(12, Math.min(width - 12, x + (goLeft ? -36 : 36)));
  const rawKneeY = Math.max(20, Math.min(height - bottomClearance - 16, y + (goUp ? -28 : -20)));
  const cardX = Math.round(
    Math.max(
      18,
      Math.min(maxRight - cardW, goLeft ? rawKneeX - cardW - 14 : rawKneeX + 14),
    ),
  );

  // Respect top-left brand rail and top-right search bar when the card aligns horizontally with them
  let effectiveTop = topClearance;
  if (cardX < 386) effectiveTop = Math.max(effectiveTop, 118);
  if (cardX + cardW > width - 424) effectiveTop = Math.max(effectiveTop, 108);
  const maxCardY = Math.max(topClearance, height - cardH - bottomClearance);
  const minCardY = Math.min(effectiveTop, maxCardY);
  const cardY = Math.round(Math.max(minCardY, Math.min(maxCardY, rawKneeY - 26)));

  const anchorX = goLeft ? cardX + cardW : cardX;
  const anchorY = Math.max(cardY + 20, Math.min(cardY + cardH - 22, rawKneeY));
  // Keep the callout elbow outside the card border and horizontally flush with anchorY
  const kneeX = goLeft
    ? Math.max(anchorX, Math.min(x, rawKneeX))
    : Math.min(anchorX, Math.max(x, rawKneeX));
  const kneeY = anchorY;
  return { cardX, cardY, kneeX, kneeY, anchorX, anchorY, goLeft };
}

function formatHeadingCardinal(deg) {
  if (!Number.isFinite(deg)) return "";
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return `${Math.round(deg)} deg ${dirs[idx]}`;
}

function renderVesselFlagCallsign(flagRaw, mmsi, callsign = "") {
  const flagInfo = resolveVesselFlag(flagRaw, mmsi);
  const cs = String(callsign || "").trim();
  if (!flagInfo && !cs) return "";
  const flagLabel =
    flagInfo && flagInfo.name !== flagInfo.code
      ? `${flagInfo.name} (${flagInfo.code})`
      : flagInfo?.code || "";
  return `<span class="globe-flag-value" title="${esc([flagLabel, cs].filter(Boolean).join(" · "))}">${
    flagInfo
      ? `${renderMaritimeFlagSvg(flagInfo.code, flagInfo.name)}<span class="globe-flag-name">${esc(flagLabel)}</span>`
      : ""
  }${flagInfo && cs ? `<span class="globe-flag-sep" aria-hidden="true">·</span>` : ""}${
    cs ? `<span class="globe-callsign-code">${esc(cs)}</span>` : ""
  }</span>`;
}

export function renderHoverCardContent(marker, { localWeather = null, overview = null } = {}) {
  const im = intMeta(marker.intType, marker.severity);
  const d = marker.data || {};
  const recency = formatRelativeTime(marker.publishedAt || d.publishedAt);
  const wireCount = Array.isArray(d.wireSources) ? d.wireSources.length : 0;

  // Special rich layout for Portfolio Constellation Hub Cluster (1 or N colocated holdings!)
  if (marker.type === "portfolio-hub") {
    const members = d.members || [];
    return `<div class="globe-hover-card-inner" style="--card-accent:${im.color}">
      <div class="globe-hover-rim" aria-hidden="true"></div>
      <div class="globe-hover-glint" aria-hidden="true"></div>
      <div class="globe-hover-top globe-stagger" style="--stagger:0">
        <div class="globe-hover-tag-wrap">
          <span class="globe-hover-led" aria-hidden="true"></span>
          <span class="globe-int-pill is-humint">PORTFOLIO HUB</span>
          <span class="globe-corrob-pill">${d.totalWeightPct}% WEIGHT</span>
        </div>
        <span class="globe-hover-time">${esc(formatCoords(marker.lat, marker.lon))}</span>
      </div>
      <div class="globe-hover-header globe-stagger" style="--stagger:1">
        <div class="globe-hover-title">${esc(members.length === 1 ? `${members[0].symbol} · ${members[0].name}` : `${members.length} Portfolio Holdings`)}</div>
        <div class="globe-hover-sub">${esc(d.label || "Portfolio Location")}</div>
      </div>
      <div class="globe-pf-hub-list globe-stagger" style="--stagger:2">
        ${members
          .slice(0, 6)
          .map(
            (m) => `<button type="button" class="globe-pf-hub-row" data-select-stock="${esc(m.symbol)}" data-preview-stock="${esc(m.symbol)}">
              <strong>${esc(m.symbol)}</strong>
              <span>${esc(m.name)}</span>
              <em>${m.weightPct}%</em>
            </button>`,
          )
          .join("")}
      </div>
      <div class="globe-hover-foot globe-stagger" style="--stagger:3">
        <span class="globe-hover-coord-foot">Click any holding to map global links</span>
        <button type="button" class="globe-hover-open" data-select-stock="${esc(members[0]?.symbol || "")}">Focus ${esc(members[0]?.symbol || "")} ${icon("arrowRight")}</button>
      </div>
    </div>`;
  }

  // Structured key-value telemetry cells
  const cells = [];
  if (marker.type === "satellite" || marker.type === "starlink") {
    cells.push({
      k: "Altitude",
      v: Number.isFinite(d.altKm)
        ? d.altKm > 2000
          ? `${Math.round(d.altKm).toLocaleString("en-US")} km`
          : `${d.altKm.toFixed(1)} km`
        : "—",
    });
    cells.push({
      k: "Velocity",
      v: Number.isFinite(d.velKmh) ? `${d.velKmh.toLocaleString("en-US")} km/h` : "—",
    });
    cells.push({
      k: marker.type === "starlink" ? "Shell" : "Lighting",
      v:
        marker.type === "starlink"
          ? d.isDtc
            ? `${d.shellLabel || "LEO"} · DTC`
            : d.isRaising
              ? "Raising / Train"
              : d.shellLabel || "Starlink LEO"
          : d.sunlight?.label
            ? d.sunlight.label.split("/")[0].trim()
            : "Orbital",
    });
  } else if (marker.type === "starlink-gateway") {
    cells.push({ k: "Station", v: d.kind === "pop" ? "Backbone PoP" : "Ka-Band GW" });
    cells.push({ k: "Region", v: d.region || "Global" });
    cells.push({ k: "Registry", v: (d.authority || "Public").slice(0, 14) });
  } else if (marker.type === "firms-thermal") {
    cells.push({ k: "Peak FRP", v: `${d.maxFrp ?? "—"} MW` });
    cells.push({ k: "Hotspots", v: `${d.count || 1} VIIRS 375m` });
    cells.push({
      k: "Class",
      v:
        d.kind === "conflict-thermal"
          ? "Conflict Zone"
          : d.kind === "industrial-flare"
            ? "Refinery / Hub"
            : d.kind === "mine-thermal"
              ? "Mine / Industrial"
              : "Wildfire / Burn",
    });
  } else if (marker.type === "seismic") {
    cells.push({ k: "Magnitude", v: `M${d.magnitude}` });
    cells.push({ k: "Depth", v: d.depthKm != null ? `${d.depthKm} km` : "—" });
    cells.push({
      k: d.nearestNode ? "Proximity" : "Tsunami",
      v: d.nearestNode ? `${d.nearestNode.km} km` : d.tsunami ? "Alert" : "None",
    });
  } else if (marker.type === "cyber") {
    cells.push({ k: "CVE ID", v: d.cveId || "KEV" });
    cells.push({ k: "Vendor", v: (d.vendor || "Global").slice(0, 14) });
    cells.push({ k: "Ransomware", v: d.ransomware ? "Active" : "Tracked" });
  } else if (marker.type === "earth") {
    cells.push({ k: "Class", v: (d.category || "Earth").slice(0, 14) });
    cells.push({
      k: "Nearest Hub",
      v: d.nearestNode ? `${d.nearestNode.km} km` : "Remote",
    });
    cells.push({ k: "Source", v: "NASA" });
  } else if (marker.type === "journal") {
    cells.push({ k: "Author", v: d.author || "RNT" });
    cells.push({ k: "Coverage", v: (d.place || "Global").slice(0, 14) });
    cells.push({ k: "Edition", v: `Rev ${d.revision || 1}` });
  } else if (marker.type === "node") {
    if (d.liveHeadlines?.length)
      cells.push({ k: "OSINT Live", v: `${d.liveHeadlines.length} reports` });
    if (d.macroMetrics?.[0]?.value != null) {
      const mm = d.macroMetrics[0];
      cells.push({ k: mm.label.slice(0, 14), v: formatMacroVal(mm) });
    } else if (d.globalSharePct) {
      cells.push({ k: "Global Share", v: `${d.globalSharePct}%` });
    }
    if (d.nearbyGeoint?.length)
      cells.push({ k: "GEOINT", v: `${d.nearbyGeoint.length} alerts` });
    else if (d.capitolFilings?.length)
      cells.push({ k: "Capitol", v: `${d.capitolFilings.length} filings` });
    else if (d.region)
      cells.push({ k: "Region", v: d.region.slice(0, 14) });
  } else if (marker.type === "storm") {
    cells.push({ k: "Winds", v: d.windKt ? `${d.windKt} kt` : "Active" });
    cells.push({ k: "Pressure", v: d.pressureMb ? `${d.pressureMb} mb` : "—" });
    cells.push({ k: "Source", v: "NOAA NHC" });
  } else if (marker.type === "volcano") {
    cells.push({ k: "Hazard", v: "Eruption" });
    cells.push({
      k: "Nearest Hub",
      v: d.nearestNode ? `${d.nearestNode.km} km` : "Remote",
    });
    cells.push({ k: "Source", v: "Smithsonian" });
  } else if (marker.type === "conflict-theater") {
    cells.push({ k: resolveConflictIndexLabel(d), v: `${d.intensity || 60}/100` });
    cells.push({ k: "24H Signals", v: `${d.recent24hCount ?? d.liveEventCount ?? 0} live` });
    cells.push({
      k: "Nations",
      v: `${d.involvedNations?.length || d.belligerents?.length || 0} involved`,
    });
  } else if (marker.type === "conflict-event") {
    const isUnrest = d.eventCategory === "civil_unrest" || d.conflictKind === "civil_unrest";
    const isFlash = d.eventCategory === "flashpoint_activity";
    cells.push({
      k: "Class",
      v: isUnrest ? "NON-WAR UNREST" : isFlash ? "FLASHPOINT" : (d.conflictKind || "kinetic").toUpperCase(),
    });
    const gp = formatGeoPrecisionBadge(d.geoPrecision);
    cells.push({ k: gp ? "Precision" : "Theater", v: gp ? gp.label : (d.theaterName || "Global").slice(0, 14) });
    cells.push({ k: "Source", v: (d.provenance || "OSINT").slice(0, 14) });
  } else if (marker.type === "cloud-incident") {
    cells.push({ k: "Provider", v: (d.provider || "Cloud").slice(0, 14) });
    cells.push({ k: "Region", v: (d.regionCode || "Global").slice(0, 14) });
    cells.push({ k: "Status", v: d.active ? "ACTIVE" : "Resolved" });
  } else if (marker.type === "ioda-outage") {
    cells.push({ k: "Country", v: d.countryCode || "Global" });
    cells.push({ k: "Telemetry", v: "IODA BGP" });
    cells.push({ k: "Status", v: recency || "Alert" });
  } else if (marker.type === "ics") {
    cells.push({ k: "Sector", v: "Grid / ICS" });
    cells.push({ k: "Agency", v: "CISA ICS" });
    cells.push({ k: "Status", v: recency || "Live" });
  } else if (marker.type === "sec-8k") {
    cells.push({ k: "Form", v: "SEC 8-K" });
    cells.push({ k: "Issuer", v: d.symbol || "US Filing" });
    cells.push({ k: "Filed", v: recency || "Live" });
  } else if (marker.type === "chokepoint") {
    cells.push({
      k: "Transits / Day",
      v: Number.isFinite(d.avg7dTotal) ? `${d.avg7dTotal} /d` : "Tracked",
    });
    cells.push({
      k: "Cargo / Day",
      v: formatMetricTons(d.avg7dTons),
    });
    cells.push({
      k: "Annual Traffic",
      v: d.annualTotal ? `${(d.annualTotal / 1000).toFixed(1)}k /yr` : (d.region || "Global").slice(0, 14),
    });
  } else if (marker.type === "vessel") {
    const hdgStr = formatHeadingCardinal(d.cog);
    cells.push({
      k: "Speed / Course",
      v: `${Number.isFinite(d.sog) ? `${d.sog} kt` : "—"}${hdgStr ? ` · ${hdgStr}` : ""}`,
    });
    cells.push({
      k: "Draught",
      v: Number.isFinite(d.draught) ? `${d.draught}m` : "—",
    });
    cells.push({
      k: "Destination",
      v: (d.destination || "Undeclared").slice(0, 14),
    });
  } else if (marker.type === "refinery") {
    cells.push({
      k: "Capacity",
      v: (d.capacity || "Active").slice(0, 15),
    });
    cells.push({
      k: "Operator",
      v: (d.operator || "Industrial").slice(0, 15),
    });
    cells.push({
      k: "Country",
      v: (d.country || d.region || "Global").slice(0, 14),
    });
  } else if (marker.type === "ixp") {
    const fmtFlow = (v) =>
      !Number.isFinite(v) || v <= 0
        ? "—"
        : v >= 1
          ? `${v.toFixed(2)} Tbps`
          : `${Math.round(v * 1000)} Gbps`;
    cells.push({ k: "Peak Flow", v: fmtFlow(d.peakTbps) });
    cells.push({ k: "Avg Flow", v: fmtFlow(d.avgTbps) });
    cells.push({
      k: "Connected",
      v: d.peers ? `${d.peers.toLocaleString("en-US")} ASNs` : (d.country || "IXP").slice(0, 14),
    });
  } else if (marker.type === "peering-dc") {
    cells.push({ k: "Networks", v: `${(d.nets || 0).toLocaleString("en-US")} ASNs` });
    cells.push({ k: "Exchanges", v: `${d.ixs || 0} IXPs` });
    cells.push({ k: "Carriers", v: `${d.carriers || 0} linked` });
  } else if (marker.type === "tg-landing") {
    const parts = String(d.name || "").split(",");
    cells.push({ k: "Station", v: "Subsea CLS" });
    cells.push({ k: "Country", v: (parts.at(-1) || "Coastal").trim().slice(0, 14) });
    cells.push({ k: "Source", v: "TeleGeography" });
  } else if (marker.type === "pipeline") {
    const comm =
      d.commodity === "power"
        ? "HVDC Power"
        : d.commodity === "oil"
          ? "Crude Oil"
          : "Natural Gas";
    cells.push({ k: "Commodity", v: comm });
    cells.push({ k: "Capacity", v: (d.capacity || "Strategic").slice(0, 14) });
    cells.push({
      k: "Length",
      v: d.lengthKm ? `${d.lengthKm.toLocaleString("en-US")} km` : "Trans-Reg.",
    });
  } else if (marker.type === "gie-lng") {
    cells.push({
      k: "Send-Out",
      v: Number.isFinite(d.sendOutGwh) ? `${d.sendOutGwh} GWh/d` : "Active",
    });
    cells.push({
      k: "Inventory",
      v: Number.isFinite(d.inventoryGwh) ? `${Math.round(d.inventoryGwh)} GWh` : "—",
    });
    cells.push({
      k: "Max Regas",
      v: Number.isFinite(d.dtrsGwh) ? `${d.dtrsGwh} GWh/d` : d.countryCode || "EU",
    });
  } else if (marker.type === "gie-storage") {
    cells.push({
      k: "Fill Level",
      v: Number.isFinite(d.fullPct) ? `${d.fullPct.toFixed(1)}%` : "—",
    });
    cells.push({
      k: "Stored Gas",
      v: Number.isFinite(d.gasInStorageTwh) ? `${d.gasInStorageTwh} TWh` : "—",
    });
    cells.push({
      k: d.withdrawalGwh > 0 ? "Withdrawal" : "Injection",
      v:
        d.withdrawalGwh > 0
          ? `${d.withdrawalGwh} GWh/d`
          : `${d.injectionGwh || 0} GWh/d`,
    });
  } else if (marker.type === "subsea-landing") {
    cells.push({
      k: "Cables",
      v: d.cablesCount ? `${d.cablesCount}+ systems` : "Intercontinental",
    });
    cells.push({ k: "Region", v: (d.region || "Global").slice(0, 14) });
    cells.push({ k: "Station", v: "Subsea CLS" });
  } else if (marker.type === "infra-energy") {
    const roleLabel =
      d.role === "export"
        ? "LNG Export"
        : d.role === "import"
          ? "LNG Import"
          : d.role === "nuclear"
            ? "AI Nuclear"
            : "Oil / Refinery";
    cells.push({ k: "Role", v: roleLabel });
    cells.push({ k: "Capacity", v: (d.capacity || "Strategic").slice(0, 14) });
    cells.push({ k: "Region", v: (d.region || "Global").slice(0, 14) });
  } else if (marker.type === "infra-fab") {
    cells.push({ k: "Region", v: (d.region || "Global").slice(0, 14) });
    cells.push({ k: "Type", v: "Fab / Metal" });
    cells.push({ k: "Tickers", v: `${(d.symbols || []).length} linked` });
  } else if (marker.type === "infra-cloud") {
    const powerTxt = Number.isFinite(d.powerGw)
      ? d.powerGw >= 1
        ? `~${d.powerGw.toFixed(1)} GW`
        : `~${Math.round(d.powerGw * 1000)} MW`
      : d.code || "Cloud";
    cells.push({ k: "Est. Power", v: powerTxt });
    cells.push({
      k: "Health",
      v:
        d.status === "critical"
          ? "OUTAGE"
          : d.status === "elevated"
            ? "ADVISORY"
            : "Nominal",
    });
    cells.push({ k: "Incidents", v: `${(d.incidents || []).length} live` });
  } else if (marker.type === "catalyst") {
    cells.push({ k: "Countdown", v: d.daysAway === 0 ? "TODAY" : `In ${d.daysAway}d` });
    cells.push({
      k: "Schedule",
      v:
        d.scheduleSource === "live-official"
          ? "Official Live"
          : d.scheduleSource === "official-schedule"
            ? "Published"
            : "Est. Rule",
    });
    cells.push({ k: "Hub", v: (d.city || "Global").slice(0, 14) });
  } else if (marker.type === "corridor") {
    cells.push({
      k: "Status",
      v:
        d.liveStatus === "disrupted"
          ? "DISRUPTED"
          : d.liveStatus === "elevated"
            ? "ELEVATED"
            : "Nominal",
    });
    cells.push({
      k: Number.isFinite(d.liveTransitShips7d) ? "7D Transits" : "Transit",
      v: Number.isFinite(d.liveTransitShips7d)
        ? `${d.liveTransitShips7d}/d`
        : `${d.transitDays || "—"}d ref`,
    });
    cells.push({
      k: Number.isFinite(d.worstDeltaPct) ? "Max Delta" : "Length",
      v: Number.isFinite(d.worstDeltaPct)
        ? `${d.worstDeltaPct >= 0 ? "+" : ""}${d.worstDeltaPct}%`
        : `${(d.lengthKm || 0).toLocaleString("en-US")} km`,
    });
  } else if (
    marker.type === "osint" ||
    marker.type === "socmint" ||
    marker.type === "central-bank" ||
    marker.type === "policy" ||
    marker.type === "maritime" ||
    marker.type === "energy"
  ) {
    cells.push({ k: "Source", v: (d.provenance || marker.intType).slice(0, 14) });
    if (d.points) cells.push({ k: "Velocity", v: `${d.points} pts` });
    cells.push({ k: "Status", v: recency || "Live" });
  }

  const stocks = [];
  if (d.symbol) stocks.push(d.symbol);
  if (Array.isArray(d.symbols)) stocks.push(...d.symbols);
  if (Array.isArray(d.nearHub?.symbols)) stocks.push(...d.nearHub.symbols);
  if (Array.isArray(d.exposedStocks)) {
    stocks.push(...d.exposedStocks.map((s) => s.symbol));
  }
  const uniqueStocks = [...new Set(stocks.filter(Boolean))].slice(0, 4);

  const dispatches = [];
  if (Array.isArray(d.liveHeadlines) && d.liveHeadlines.length) {
    for (const h of d.liveHeadlines.slice(0, 2)) {
      dispatches.push({
        title: h.title,
        url: h.url,
        meta: `${h.publisher || "OSINT"}${h.publishedAt ? ` · ${formatRelativeTime(h.publishedAt)}` : ""}`,
      });
    }
  } else if (d.headline || d.excerpt || d.summary) {
    dispatches.push({
      title: d.headline || d.excerpt || d.summary,
      url: d.url || null,
      meta: `${d.provenance || marker.intType}${recency ? ` · ${recency}` : ""}`,
    });
  }

  const macroSpark = d.macroMetrics?.find((mm) => mm.points?.length >= 4) || null;
  const pfExp = d.portfolioExposure || null;
  const proxies = Array.isArray(d.proxyQuotes) ? d.proxyQuotes.slice(0, 3) : [];
  const hasEuStorage =
    (marker.type === "infra-energy" && Number.isFinite(d.storageFillPct)) ||
    (marker.type === "gie-storage" && Number.isFinite(d.fullPct)) ||
    (marker.type === "gie-lng" && Number.isFinite(d.fillPct));
  const storagePct = hasEuStorage
    ? Math.max(
        0,
        Math.min(
          100,
          Number(d.storageFillPct ?? d.fullPct ?? d.fillPct ?? 0),
        ),
      )
    : 0;
  const hasPipelineSpec =
    marker.type === "pipeline" && (d.operator || d.spec || d.route);
  const hasLiveGrid =
    marker.type === "infra-energy" &&
    (Number.isFinite(d.gridTotalGw) ||
      Number.isFinite(d.gridCleanPct) ||
      Number.isFinite(d.gridSpotEurMwh));
  const hasIxpThroughput =
    marker.type === "ixp" && Number.isFinite(d.peakTbps) && d.peakTbps > 0;
  const ixpUtilPct =
    hasIxpThroughput && Number.isFinite(d.avgTbps)
      ? Math.max(12, Math.min(100, Math.round((d.avgTbps / d.peakTbps) * 100)))
      : 60;
  const chokepointData =
    marker.type === "chokepoint"
      ? d
      : marker.type === "node" && d.chokepointTransit
        ? d.chokepointTransit
        : null;
  const hasCloudSpecs =
    marker.type === "infra-cloud" &&
    (d.gpuSpec ||
      d.ixp ||
      d.liveIxpPeakTbps ||
      d.liveDcCount ||
      (d.providers && d.providers.length));

  const provBadge = resolveEntityProvenance(marker.type, d, overview);

  return `<div class="globe-hover-card-inner" style="--card-accent:${im.color}">
    <div class="globe-hover-rim" aria-hidden="true"></div>
    <div class="globe-hover-glint" aria-hidden="true"></div>

    <div class="globe-hover-top globe-stagger" style="--stagger:0">
      <div class="globe-hover-tag-wrap">
        <span class="globe-hover-led" aria-hidden="true"></span>
        <span class="globe-int-pill ${im.cls}">${esc(im.label)}</span>
        ${provBadge && provBadge.kind !== "live" ? renderProvenanceChip(provBadge.kind, provBadge.label, provBadge.title) : ""}
        ${provBadge && provBadge.kind === "live" && (marker.type === "catalyst" || marker.type === "refinery" || marker.type === "infra-fab") ? renderProvenanceChip(provBadge.kind, provBadge.label, provBadge.title) : ""}
        ${
          marker.type === "vessel"
            ? (() => {
                const fi = resolveVesselFlag(d.flag, d.mmsi);
                return fi
                  ? `<span class="globe-corrob-pill is-flag" title="${esc(fi.name)} (${esc(fi.code)})">${renderMaritimeFlagSvg(fi.code, fi.name)}<span>${esc(fi.code)}</span></span>`
                  : "";
              })()
            : ""
        }
        ${wireCount >= 2 ? `<span class="globe-corrob-pill">${wireCount} WIRES</span>` : ""}
        ${d.liveThermalCount > 0 ? `<span class="globe-corrob-pill is-thermal" title="Live NASA FIRMS 375m thermal detections within 28 km">${d.liveThermalCount} FIRMS${d.liveMaxFrp ? ` · ${d.liveMaxFrp}MW` : ""}</span>` : ""}
        ${marker.nearbyMarkers?.length ? `<span class="globe-corrob-pill is-stack">+${marker.nearbyMarkers.length} NEARBY</span>` : ""}
      </div>
      <span class="globe-hover-time">${esc(recency || formatCoords(marker.lat, marker.lon))}</span>
    </div>

    <div class="globe-hover-header globe-stagger" style="--stagger:1">
      <div class="globe-hover-title">${esc(marker.name)}</div>
      ${marker.subtitle ? `<div class="globe-hover-sub">${esc(marker.subtitle)}</div>` : ""}
      ${marker.stockChannel ? `<div class="globe-hover-stock-link">${esc(marker.stockChannel)}</div>` : ""}
      ${marker.type === "node" && d.statusSource === "live-telemetry" && d.statusReasons?.length ? `<div class="globe-hover-live-reason">LIVE STATUS · ${esc(d.statusReasons[0])}</div>` : ""}
      ${marker.type === "corridor" && d.activeDisruptions?.length ? `<div class="globe-hover-live-reason">ACTIVE ROUTE ALERT · ${esc(d.activeDisruptions[0].name)}: ${esc(d.activeDisruptions[0].reason)}</div>` : ""}
      ${marker.type === "pipeline" && d.liveAlerts?.length ? `<div class="globe-hover-live-reason">LIVE WIRE · ${esc(d.liveAlerts[0].title)}</div>` : ""}
    </div>

    ${
      pfExp
        ? `<div class="globe-hover-pf-bar globe-stagger" style="--stagger:1">
            <span>YOUR PORTFOLIO · <strong>${pfExp.totalWeightPct}% exposed</strong></span>
            <em>${esc(pfExp.holdings.slice(0, 3).map((h) => h.symbol).join(", "))}</em>
          </div>`
        : ""
    }

    ${
      cells.length
        ? `<div class="globe-hover-grid globe-stagger" style="--stagger:2">${cells
            .slice(0, 3)
            .map(
              (c) =>
                `<div class="globe-hover-cell"><span>${esc(c.k)}</span><strong>${esc(c.v)}</strong></div>`,
            )
            .join("")}</div>`
        : ""
    }

    ${
      marker.type === "satellite" || marker.type === "starlink"
        ? `<div class="globe-hover-spec-bar globe-stagger" style="--stagger:2">
            ${d.agency ? `<div class="globe-spec-line"><strong>${marker.type === "starlink" ? "NORAD / Launch" : "Operator"}</strong><span>${marker.type === "starlink" ? `${esc(String(d.noradId || "—"))}${d.objectId ? ` · ${esc(d.objectId)}` : ""}${d.trainSiblingsCount ? ` (${d.trainSiblingsCount} in train)` : ""}` : `${esc(d.agency)} · NORAD ${esc(String(d.noradId || "—"))}`}</span></div>` : ""}
            ${d.sensor ? `<div class="globe-spec-line"><strong>Payload</strong><span>${esc(d.sensor)}</span></div>` : ""}
            <div class="globe-spec-line"><strong>Illumination</strong><span>${esc(d.sunlight?.label || "Orbiting")}${d.nextTransition?.label ? ` · ${esc(d.nextTransition.label)}` : d.nearestGateways?.[0] ? ` · GW ${esc(d.nearestGateways[0].shortName)} (${d.nearestGateways[0].distanceKm} km)` : ""}</span></div>
          </div>`
        : ""
    }

    ${
      marker.type === "starlink-gateway"
        ? `<div class="globe-hover-spec-bar globe-stagger" style="--stagger:2">
            <div class="globe-spec-line"><strong>Facility</strong><span>${d.kind === "pop" ? "Starlink Backbone PoP (PNI)" : "Ka-Band Gateway Earth Station"} · ${esc(d.country || "")}</span></div>
            <div class="globe-spec-line"><strong>Authority</strong><span>${esc(d.authority || "Public Telecom Registry")}</span></div>
            ${d.notes ? `<div class="globe-spec-line"><strong>Role</strong><span>${esc(d.notes.slice(0, 96))}</span></div>` : ""}
          </div>`
        : ""
    }

    ${
      marker.type === "firms-thermal"
        ? `<div class="globe-hover-spec-bar globe-stagger" style="--stagger:2">
            <div class="globe-spec-line"><strong>Region</strong><span>${esc(d.region || "Global")} · Total ${esc(String(d.totalFrp ?? d.maxFrp ?? "—"))} MW</span></div>
            ${d.nearHub ? `<div class="globe-spec-line"><strong>Near Hub</strong><span>${esc(d.nearHub.name)} (${esc(d.nearHub.category)}, ${d.nearHub.km} km)</span></div>` : ""}
            <div class="globe-spec-line"><strong>Latest Pass</strong><span>${esc(d.latestUtc || "Last 24h")} UTC · ${d.highConfCount || 0} high-conf</span></div>
          </div>`
        : ""
    }

    ${
      marker.type === "vessel"
        ? (() => {
            const dPct = Number.isFinite(d.draught)
              ? Math.max(8, Math.min(100, Math.round((d.draught / 16.5) * 100)))
              : 0;
            const flagCallsignHtml = renderVesselFlagCallsign(d.flag, d.mmsi, d.callsign);
            return `${
              dPct > 0
                ? `<div class="globe-hover-storage-bar globe-stagger" style="--stagger:2">
                    <div class="globe-hover-storage-head">
                      <span>REPORTED DRAUGHT · 16.5 M SCALE</span>
                      <strong>${d.draught} m</strong>
                    </div>
                    <div class="globe-storage-track"><div class="globe-storage-fill ${d.vesselClass === "lng" ? "is-lng" : ""}" style="width:${dPct}%"></div></div>
                  </div>`
                : ""
            }
            <div class="globe-hover-spec-bar globe-stagger" style="--stagger:2">
              <div class="globe-spec-line"><strong>MMSI / IMO</strong><span>${esc(d.mmsi || "—")}${d.imo ? ` · IMO ${esc(d.imo)}` : ""}</span></div>
              ${flagCallsignHtml ? `<div class="globe-spec-line"><strong>Flag / Callsign</strong>${flagCallsignHtml}</div>` : ""}
              ${d.length || d.beam ? `<div class="globe-spec-line"><strong>Hull Size</strong><span>${d.length || "?"}m x ${d.beam || "?"}m</span></div>` : ""}
              ${d.corridor ? `<div class="globe-spec-line"><strong>Sea / Lane</strong><span>${esc(d.corridor)}</span></div>` : ""}
              <div class="globe-spec-line"><strong>Last report</strong><span>${esc(ageLabel(d.seenAt))} · ${esc(d.source||"AIS")}</span></div>
            </div>`;
          })()
        : ""
    }

    ${
      marker.type === "conflict-event"
        ? (() => {
            const isUnrest = d.eventCategory === "civil_unrest" || d.conflictKind === "civil_unrest";
            const ver = formatConflictVerificationBadge(d);
            const gp = formatGeoPrecisionBadge(d.geoPrecision);
            return `<div class="globe-conflict-meta-pills globe-stagger" style="--stagger:2">
              ${isUnrest ? `<span class="globe-conflict-pill is-unrest">NON-WAR · CIVIL UNREST</span>` : `<span class="globe-conflict-pill ${esc(ver.cls)}">${esc(ver.label)}</span>`}
              ${gp ? `<span class="globe-conflict-pill ${esc(gp.cls)}">${esc(gp.label)}</span>` : ""}
              ${d.relatedDispatches?.length > 1 ? `<span class="globe-conflict-pill is-multiwire">${d.relatedDispatches.length} merged reports</span>` : ""}
            </div>`;
          })()
        : ""
    }

    ${
      (marker.type === "conflict-theater" || marker.type === "conflict-event") &&
      d.involvedNations?.length
        ? `<div class="globe-hover-spec-bar globe-stagger" style="--stagger:2">
            <div class="globe-spec-line"><strong>${d.involvedNations.every((n) => (n.role || "mentioned") === "mentioned") ? "Reported Area" : `Involved Nations (${d.involvedNations.length})`}</strong><span>Highlighted on globe</span></div>
            <div class="globe-nations-chips">
              ${d.involvedNations
                .slice(0, 8)
                .map((n) => {
                  const { cls, tag } = formatNationRoleMeta(n);
                  return `<span class="globe-nation-chip is-${esc(cls)}" title="${esc(n.detail || n.name)}"><i></i><strong>${esc(n.name)}</strong><em>${esc(tag)}</em></span>`;
                })
                .join("")}
              ${
                d.involvedNations.length > 8
                  ? `<span class="globe-nation-chip is-more">+${d.involvedNations.length - 8} more (click for full list)</span>`
                  : ""
              }
            </div>
          </div>`
        : ""
    }

    ${
      marker.type === "refinery"
        ? `<div class="globe-hover-spec-bar globe-stagger" style="--stagger:2">
            ${d.process ? `<div class="globe-spec-line"><strong>Process</strong><span>${esc(d.process)}</span></div>` : ""}
            ${d.annualThroughput ? `<div class="globe-spec-line"><strong>Annual Output</strong><span>${esc(d.annualThroughput)}${Number.isFinite(d.utilizationPct) ? ` (${d.utilizationPct}% util)` : ""}</span></div>` : ""}
            ${d.co2eMtYr ? `<div class="globe-spec-line"><strong>Satellite CO2e</strong><span>${esc(d.co2eMtYr)}</span></div>` : ""}
            ${d.inputs?.length ? `<div class="globe-spec-line"><strong>Input Feed</strong><span>${esc(d.inputs.join(" · "))}</span></div>` : ""}
            ${
              d.outputs?.length
                ? `<div class="globe-cp-commodities" style="margin-top:5px">${d.outputs
                    .slice(0, 4)
                    .map((out) => `<span>${esc(out)}</span>`)
                    .join("")}</div>`
                : ""
            }
          </div>`
        : ""
    }

    ${
      marker.type === "infra-fab"
        ? `<div class="globe-hover-spec-bar globe-stagger" style="--stagger:2">
            ${d.operator ? `<div class="globe-spec-line"><strong>Operator</strong><span>${esc(d.operator)}</span></div>` : ""}
            ${d.nodeSpec ? `<div class="globe-spec-line"><strong>Node / Ore</strong><span>${esc(d.nodeSpec)}</span></div>` : ""}
            ${d.capacity ? `<div class="globe-spec-line"><strong>Output / Scale</strong><span>${esc(d.capacity)}</span></div>` : ""}
            ${d.co2eMtYr ? `<div class="globe-spec-line"><strong>Satellite CO2e</strong><span>${esc(d.co2eMtYr)}</span></div>` : ""}
            ${
              d.outputs?.length
                ? `<div class="globe-cp-commodities" style="margin-top:5px">${d.outputs
                    .slice(0, 3)
                    .map((out) => `<span>${esc(out)}</span>`)
                    .join("")}</div>`
                : ""
            }
          </div>`
        : ""
    }

    ${
      hasEuStorage
        ? `<div class="globe-hover-storage-bar globe-stagger" style="--stagger:2">
            <div class="globe-hover-storage-head">
              <span>GIE AGSI+ · ${esc(d.countryCode || "EU")} GAS STORAGE</span>
              <strong>${storagePct.toFixed(1)}%${d.storageTwh != null ? ` · ${Number(d.storageTwh).toFixed(1)} TWh` : ""}${Number.isFinite(d.storageTrendPct) ? ` (${d.storageTrendPct >= 0 ? "+" : ""}${d.storageTrendPct.toFixed(2)}%/d)` : ""}</strong>
            </div>
            <div class="globe-storage-track"><div class="globe-storage-fill" style="width:${storagePct.toFixed(1)}%"></div></div>
          </div>`
        : ""
    }

    ${
      chokepointData
        ? `<div class="globe-stagger" style="--stagger:2">${renderChokepointTransitBlock(chokepointData, { compact: true })}</div>`
        : ""
    }

    ${
      hasPipelineSpec
        ? `<div class="globe-hover-spec-bar globe-stagger" style="--stagger:2">
            ${d.operator ? `<div class="globe-spec-line"><strong>Operator</strong><span>${esc(d.operator)}</span></div>` : ""}
            ${d.spec ? `<div class="globe-spec-line"><strong>Engineering</strong><span>${esc(d.spec)}</span></div>` : ""}
            ${d.route ? `<div class="globe-spec-line"><strong>Corridor</strong><span>${esc(d.route)}</span></div>` : ""}
            ${d.commissioned ? `<div class="globe-spec-line"><strong>Commissioned</strong><span>${esc(String(d.commissioned))}${d.status ? ` · ${esc(d.status)}` : ""}</span></div>` : ""}
          </div>`
        : ""
    }

    ${
      hasLiveGrid
        ? `<div class="globe-hover-storage-bar is-grid globe-stagger" style="--stagger:2">
            <div class="globe-hover-storage-head">
              <span>LIVE GRID · ${esc(d.countryCode || "EU")}${Number.isFinite(d.gridTotalGw) ? ` (${d.gridTotalGw} GW)` : ""}</span>
              <strong>${Number.isFinite(d.gridCleanPct) ? `${d.gridCleanPct}% clean` : ""}${Number.isFinite(d.gridSpotEurMwh) ? `${Number.isFinite(d.gridCleanPct) ? " · " : ""}€${d.gridSpotEurMwh}/MWh` : ""}</strong>
            </div>
            ${Number.isFinite(d.gridCleanPct) ? `<div class="globe-storage-track"><div class="globe-storage-fill is-clean" style="width:${Math.max(4, Math.min(100, d.gridCleanPct)).toFixed(1)}%"></div></div>` : ""}
          </div>`
        : ""
    }

    ${
      hasIxpThroughput
        ? `<div class="globe-hover-storage-bar is-ixp globe-stagger" style="--stagger:2">
            <div class="globe-hover-storage-head">
              <span>PCH LIVE THROUGHPUT${d.worldRank ? ` · WORLD #${d.worldRank}` : ""}</span>
              <strong>${d.peakTbps.toFixed(2)} Tbps peak${d.avgTbps ? ` · ${d.avgTbps.toFixed(2)}T avg` : ""}</strong>
            </div>
            <div class="globe-storage-track"><div class="globe-storage-fill is-ixp" style="width:${ixpUtilPct}%"></div></div>
          </div>`
        : ""
    }

    ${
      hasCloudSpecs
        ? `<div class="globe-hover-spec-bar globe-stagger" style="--stagger:2">
            ${d.providers?.length ? `<div class="globe-spec-providers">${d.providers.slice(0, 5).map((p) => `<span>${esc(p)}</span>`).join("")}</div>` : ""}
            ${d.liveIxpPeakTbps ? `<div class="globe-spec-line"><strong>Live IXP Flow</strong><span>${d.liveIxpPeakTbps} Tbps peak${d.liveIxpPeers ? ` · ${d.liveIxpPeers.toLocaleString("en-US")} ASNs` : ""}</span></div>` : ""}
            ${d.liveDcCount ? `<div class="globe-spec-line"><strong>PeeringDB DCs</strong><span>${d.liveDcCount} Tier-1 facilities · ${(d.liveDcNetworks || 0).toLocaleString("en-US")} nets</span></div>` : ""}
            ${d.gpuSpec ? `<div class="globe-spec-line"><strong>Fabric</strong><span>${esc(d.gpuSpec)}</span></div>` : ""}
            ${d.ixp ? `<div class="globe-spec-line"><strong>Grid / IXP</strong><span>${esc(d.ixp)}</span></div>` : ""}
          </div>`
        : ""
    }

    ${
      localWeather
        ? `<div class="globe-hover-wx-strip is-${esc(localWeather.riskLevel || "nominal")} globe-stagger" style="--stagger:2">
            <div class="globe-hover-wx-head">
              <span>LIVE WEATHER · ${esc(localWeather.beaufortLabel || "Nominal")}</span>
              <strong>${localWeather.tempC > 0 ? "+" : ""}${localWeather.tempC}°C · ${Math.round(localWeather.mslpHpa)} hPa</strong>
            </div>
            <div class="globe-hover-wx-metrics">
              <span>Wind <strong>${Math.round(localWeather.windKt)} kt ${esc(localWeather.windCompass || "")}</strong>${localWeather.gustKt > localWeather.windKt + 4 ? ` (G${Math.round(localWeather.gustKt)})` : ""}</span>
              <span>${esc(localWeather.precipPhase === "Snow" ? "Snow" : localWeather.precipPhase === "Wintry Mix" ? "Mix" : "Rain")} <strong>${localWeather.precipMmh >= 0.1 ? `${localWeather.precipMmh.toFixed(1)} mm/h` : "Dry"}</strong></span>
              <span>${marker.type === "vessel" || marker.type === "chokepoint" ? `Waves <strong>${localWeather.waveHeightM ?? "—"}m</strong>` : `RH <strong>${localWeather.rhPct ?? "—"}%</strong>`}</span>
            </div>
          </div>`
        : ""
    }

    ${
      proxies.length
        ? `<div class="globe-hover-proxies globe-stagger" style="--stagger:2">
            ${proxies
              .map(
                (p) =>
                  `<button type="button" class="globe-proxy-pill" data-select-stock="${esc(p.symbol)}"><span>${esc(p.label)}</span><strong>${esc(formatProxyVal(p))}</strong>${renderProxyDelta(p)}</button>`,
              )
              .join("")}
          </div>`
        : ""
    }

    ${
      macroSpark
        ? `<div class="globe-hover-spark globe-stagger" style="--stagger:2">
            <div class="globe-hover-spark-head"><span>${esc(macroSpark.label)} <em>${esc(shortProviderLabel(macroSpark.provider))}</em></span><strong>${esc(formatMacroVal(macroSpark))}</strong></div>
            ${renderSparklineSVG(macroSpark.points, { accent: im.color, height: 28, width: 318, animate: true })}
          </div>`
        : ""
    }

    ${
      dispatches.length
        ? `<div class="globe-hover-digest globe-stagger" style="--stagger:3">${dispatches
            .map((item) =>
              item.url
                ? `<a class="globe-hover-quote is-link" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">
                    <p>${esc(item.title.slice(0, 118))}${item.title.length > 118 ? "..." : ""}</p>
                    <span>${esc(item.meta)}</span>
                  </a>`
                : `<div class="globe-hover-quote">
                    <p>${esc(item.title.slice(0, 118))}${item.title.length > 118 ? "..." : ""}</p>
                    <span>${esc(item.meta)}</span>
                  </div>`,
            )
            .join("")}</div>`
        : ""
    }

    ${
      marker.nearbyMarkers?.length
        ? `<div class="globe-hover-stack globe-stagger" style="--stagger:3">
            <div class="globe-hover-nearby-head">ALSO AT THIS LOCATION (${marker.nearbyMarkers.length}) · CLICK TO OPEN</div>
            ${marker.nearbyMarkers
              .slice(0, 5)
              .map((nm) => {
                const nMeta = intMeta(nm.intType || "OSINT");
                const nd = nm.data || {};
                const metric =
                  nm.type === "vessel"
                    ? `${Number.isFinite(nd.sog) ? `${nd.sog}kt` : "—"}${nd.draught ? ` · ${nd.draught}m` : ""}`
                    : nm.type === "refinery"
                      ? nd.capacity || nd.country || ""
                      : nm.type === "ixp" && Number.isFinite(nd.peakTbps)
                        ? nd.peakTbps >= 1
                          ? `${nd.peakTbps.toFixed(1)}T`
                          : `${Math.round(nd.peakTbps * 1000)}G`
                        : nm.type === "peering-dc" && nd.nets
                          ? `${nd.nets} ASNs`
                          : nm.type === "infra-cloud" && nd.powerGw
                            ? `${nd.powerGw} GW`
                            : nd.countryCode || nd.country || "";
                return `<button type="button" class="globe-stack-row" data-open-stacked="${esc(nm.id)}" data-hover-marker="${esc(nm.id)}">
                  <i class="globe-stack-dot" style="background:${nMeta.color}"></i>
                  <strong>${esc(nm.shortName || nm.name)}</strong>
                  <span>${esc(nMeta.label)}</span>
                  ${metric ? `<em>${esc(metric)}</em>` : ""}
                </button>`;
              })
              .join("")}
          </div>`
        : ""
    }

    <div class="globe-hover-foot globe-stagger" style="--stagger:4">
      <div class="globe-hover-stocks">
        ${
          uniqueStocks.length
            ? uniqueStocks
                .map(
                  (sym) =>
                    `<button type="button" class="globe-hover-stock-chip" data-select-stock="${esc(sym)}" data-preview-stock="${esc(sym)}">${esc(sym)}</button>`,
                )
                .join("")
            : `<span class="globe-hover-coord-foot">${esc(d.provenance || d.region || "Multi-INT Signal")}</span>`
        }
      </div>
      <button type="button" class="globe-hover-open" data-open-hovered>${marker.type === "vessel" ? "Inspect voyage" : marker.type === "starlink" ? "Trace Orbit & Train" : marker.type === "starlink-gateway" ? "Trace Overhead Beams" : marker.type === "satellite" ? "Orbital Dossier" : marker.type === "firms-thermal" ? "Inspect 10m Pass" : "Full Dossier"} ${icon("arrowRight")}</button>
    </div>
  </div>`;
}

// ── In-Depth Multi-INT Frosted-Glass Dossier Modal ───────────────────────────

// ── 48-Hour Synoptic Meteogram SVG & Atmospheric Dossier Block ───────────────

function renderWeatherMeteogramSVG(meteogram = []) {
  if (!Array.isArray(meteogram) || meteogram.length < 2) return "";
  const W = 336;
  const H = 104;
  const padL = 28;
  const padR = 26;
  const padT = 14;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const temps = meteogram.map((m) => Number(m.tempC) || 0);
  const winds = meteogram.map((m) => Number(m.windKt) || 0);
  const precips = meteogram.map((m) => Number(m.precipMmh) || 0);

  const minT = Math.min(...temps) - 2;
  const maxT = Math.max(...temps) + 2;
  const spanT = Math.max(4, maxT - minT);
  const maxW = Math.max(30, ...winds) * 1.15;
  const maxP = Math.max(4, ...precips) * 1.15;

  const xAt = (i) => padL + (i / Math.max(1, meteogram.length - 1)) * plotW;
  const yTemp = (v) => padT + (1 - (v - minT) / spanT) * plotH;
  const yWind = (v) => padT + (1 - v / maxW) * plotH;

  const tempPath = meteogram
    .map((m, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yTemp(m.tempC).toFixed(1)}`)
    .join("");
  const windPath = meteogram
    .map((m, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yWind(m.windKt).toFixed(1)}`)
    .join("");

  const zeroY = minT < 0 && maxT > 0 ? yTemp(0) : null;

  return `<svg class="globe-wx-meteogram-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="72-hour forecast meteogram">
    <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="rgba(160,185,220,0.12)" stroke-width="1"/>
    <line x1="${padL}" y1="${padT + plotH * 0.5}" x2="${W - padR}" y2="${padT + plotH * 0.5}" stroke="rgba(160,185,220,0.09)" stroke-dasharray="2,3" stroke-width="1"/>
    <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(160,185,220,0.18)" stroke-width="1"/>
    ${
      zeroY !== null
        ? `<line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="rgba(125,240,255,0.45)" stroke-dasharray="3,2" stroke-width="1"/>`
        : ""
    }
    ${meteogram
      .map((m, i) => {
        const bw = Math.max(8, Math.min(20, plotW / meteogram.length * 0.36));
        const bh = Math.max(0, (m.precipMmh / maxP) * (plotH * 0.65));
        const x = xAt(i) - bw / 2;
        const y = padT + plotH - bh;
        return bh > 0.8
          ? `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="rgba(56,217,255,0.42)"/>`
          : "";
      })
      .join("")}
    <path d="${windPath}" fill="none" stroke="#4de8b4" stroke-width="1.5" stroke-dasharray="3.5,2.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${tempPath}" fill="none" stroke="#ffbe55" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    ${meteogram
      .map((m, i) => {
        const x = xAt(i);
        const yt = yTemp(m.tempC);
        return `<circle cx="${x.toFixed(1)}" cy="${yt.toFixed(1)}" r="2.7" fill="#ffbe55"/>
          <text x="${x.toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="rgba(182,202,232,0.78)" font-size="8.5" font-family="var(--mono,monospace)">${esc(m.label || `+${m.offsetH}h`)}</text>`;
      })
      .join("")}
    <text x="${padL - 4}" y="${padT + 4}" text-anchor="end" fill="#ffbe55" font-size="8" font-family="var(--mono,monospace)">${Math.round(maxT)}°</text>
    <text x="${padL - 4}" y="${padT + plotH}" text-anchor="end" fill="#ffbe55" font-size="8" font-family="var(--mono,monospace)">${Math.round(minT)}°</text>
    <text x="${W - padR + 4}" y="${padT + 4}" text-anchor="start" fill="#4de8b4" font-size="8" font-family="var(--mono,monospace)">${Math.round(maxW)}kt</text>
  </svg>`;
}

function renderWeatherDossierSection({ weatherPointDetail, weatherPointLoading, selection }) {
  const isWxEntity =
    selection?.type === "weather-probe" ||
    selection?.type === "weather-center" ||
    selection?.type === "weather-alert";
  if (!weatherPointDetail && !weatherPointLoading && !isWxEntity) return "";

  const cur = weatherPointDetail?.current || selection?.data?.current || null;
  const meteogram = weatherPointDetail?.meteogram || [];
  const nearbyAssets = weatherPointDetail?.nearbyAssets || [];
  const nearbyAlerts = weatherPointDetail?.nearbyAlerts || [];

  if (weatherPointLoading && !cur) {
    return `<div class="globe-dossier-block">
      <div class="globe-hud-section-title">LIVE SYNOPTIC METEOGRAM · LOADING</div>
      <div class="globe-entity-loading">Sampling NOAA GFS 72-hour atmospheric column...</div>
    </div>`;
  }
  if (!cur) return "";

  const nearbySymbols = [
    ...new Set(nearbyAssets.flatMap((a) => a.symbols || []).filter(Boolean)),
  ].slice(0, 6);

  return `<div class="globe-dossier-block">
    <div class="globe-hud-section-title">LIVE ATMOSPHERIC PROFILE · ${esc(weatherPointDetail?.provider || "NOAA GFS 0.50°")}</div>
    ${
      cur.riskReasons?.length
        ? `<div class="globe-wx-risk-banner is-${esc(cur.riskLevel || "nominal")}">
            <strong>${esc((cur.riskLevel || "nominal").toUpperCase())} RISK · ${cur.riskScore}/100</strong>
            <span>${esc(cur.riskReasons.join(" · "))}</span>
          </div>`
        : ""
    }
    <div class="globe-hover-spec-bar" style="margin-bottom:8px">
      <div class="globe-spec-line is-wrap"><strong>Surface Wind (10m)</strong><span>${cur.windKt} kt ${esc(cur.windCompass)} (${cur.windDirDeg}°) · Gusts ${cur.gustKt} kt · BF ${cur.beaufortForce} ${esc(cur.beaufortLabel)}</span></div>
      <div class="globe-spec-line is-wrap"><strong>250 hPa Jet & Sea</strong><span>Jet ${cur.jetKt} kt ${esc(cur.jetCompass)} · ${esc(cur.seaState)} (~${cur.waveHeightM ?? "—"}m Hs)</span></div>
      <div class="globe-spec-line is-wrap"><strong>Thermal & Moisture</strong><span>${cur.tempC > 0 ? "+" : ""}${cur.tempC}°C${Number.isFinite(cur.feelsLikeC) ? ` (Feels ${cur.feelsLikeC > 0 ? "+" : ""}${cur.feelsLikeC}°)` : ""} · Dew ${cur.dewpointC ?? "—"}°C · RH ${cur.rhPct ?? "—"}%</span></div>
      <div class="globe-spec-line is-wrap"><strong>Pressure & Precip</strong><span>${cur.mslpHpa} hPa · Cloud ${cur.cloudPct}% · ${esc(cur.precipPhase || "Dry")}${cur.precipMmh >= 0.05 ? ` (${cur.precipMmh.toFixed(2)} mm/h)` : ""} · CAPE ${cur.cape}</span></div>
    </div>
    ${
      meteogram.length >= 2
        ? `<div class="globe-wx-meteogram-wrap">
            <div class="globe-wx-meteogram-legend">
              <span class="is-temp"><i></i>Temp (°C)</span>
              <span class="is-wind"><i></i>Wind (kt)</span>
              <span class="is-rain"><i></i>${cur.tempC <= 0 ? "Snow/Rain" : "Precip"} (mm/h)</span>
            </div>
            ${renderWeatherMeteogramSVG(meteogram)}
            <div class="globe-wx-meteogram-table">
              ${meteogram
                .map(
                  (m) => `<div class="globe-wx-m-col">
                    <em>${esc(m.label)}</em>
                    <strong>${m.tempC > 0 ? "+" : ""}${m.tempC}°</strong>
                    <span>${Math.round(m.windKt)}kt</span>
                    <small>${m.precipMmh >= 0.05 ? `${m.precipMmh.toFixed(1)}mm` : "0.0mm"}</small>
                  </div>`,
                )
                .join("")}
            </div>
          </div>`
        : ""
    }
    ${
      nearbySymbols.length
        ? `<div class="globe-stock-chips" style="margin-top:8px">
            ${nearbySymbols
              .map((sym) => `<button type="button" class="globe-stock-chip" data-select-stock="${esc(sym)}">${esc(sym)}</button>`)
              .join("")}
          </div>`
        : ""
    }
    ${
      nearbyAssets.length
        ? `<div class="globe-wx-nearby-list">
            <div class="globe-hud-section-title" style="margin-top:8px">NEARBY STRATEGIC INFRASTRUCTURE (${nearbyAssets.length})</div>
            ${nearbyAssets
              .slice(0, 4)
              .map(
                (a) => `<button type="button" class="globe-wx-nearby-row" data-wx-fly="${a.lat},${a.lon},1.55,${esc(a.name)}">
                  <span><strong>${esc(a.shortName || a.name)}</strong><em>${esc(a.category)} · ${a.distanceKm} km</em></span>
                  <b class="is-${esc(a.riskLevel)}">${a.riskScore}/100</b>
                </button>`,
              )
              .join("")}
          </div>`
        : ""
    }
    ${
      nearbyAlerts.length
        ? `<div class="globe-wx-nearby-list">
            <div class="globe-hud-section-title" style="margin-top:8px">PROXIMATE SEVERE WEATHER ALERTS</div>
            ${nearbyAlerts
              .slice(0, 3)
              .map(
                (a) => `<div class="globe-spec-line is-wrap"><strong>${esc(a.provenance)}</strong><span>${esc(a.headline || a.name)} (${a.distanceKm} km)</span></div>`,
              )
              .join("")}
          </div>`
        : ""
    }
  </div>`;
}

export function renderDetailModal({
  selection,
  entityDetail = null,
  entityLoading = false,
  weatherPointDetail = null,
  weatherPointLoading = false,
  satPassesDetail = null,
  satPassesLoading = false,
  starlinkTelemetry = null,
  starlinkCoverage = null,
  followSatId = null,
  countriesGeo,
  corridors = [],
  stockProfile,
  trackedStocks = [],
  overview = null,
  authenticated = true,
  isAuthor = false,
  animate = true,
}) {
  if (!selection) return "";
  if (selection.type === "stock-origin") {
    return renderAssetDossier({ selection, overview, authenticated, animate });
  }
  const d = selection.data || {};
  const im = intMeta(
    selection.intType || d.intType,
    selection.severity || d.severity,
  );
  const ship=selection.type==="vessel"?{...d,...(entityDetail?.kind==="vessel"?entityDetail:{})}:null;
  const lat = ship?ship.lat:selection.lat ?? d.lat ?? 20;
  const lon = ship?ship.lon:selection.lon ?? d.lon ?? 12;

  const touchingCorridors =
    selection.type === "node"
      ? corridors.filter(
          (c) =>
            c.chokepoints?.includes(d.id) || c.from === d.id || c.to === d.id,
        )
      : [];

  const mapSvg = ship?voyageChart(ship,countriesGeo):renderMiniMapSVG({
    countriesGeo,
    centerLat: lat,
    centerLon: lon,
    spanLat: selection.type === "corridor" || selection.type === "pipeline" ? 26 : 18,
    spanLon: selection.type === "corridor" || selection.type === "pipeline" ? 42 : 30,
    waypoints:
      selection.type === "corridor" || selection.type === "pipeline"
        ? d.waypoints
        : touchingCorridors[0]?.waypoints || null,
    markers: [{ lat, lon, color: im.color }],
    accent: im.color,
  });

  const stockExposure =
    stockProfile?.exposures?.find(
      (e) => e.id === selection.id || e.nodeId === selection.id,
    ) || null;
  const pfExp = d.portfolioExposure || null;

  const kpis = [];
  if (selection.type === "satellite" || selection.type === "starlink") {
    kpis.push({
      val: Number.isFinite(d.altKm) ? `${Math.round(d.altKm).toLocaleString("en-US")} km` : "—",
      label: "Orbit Altitude",
    });
    kpis.push({
      val: Number.isFinite(d.velKmh) ? `${d.velKmh.toLocaleString("en-US")} km/h` : "—",
      label: "Orbital Speed",
    });
    kpis.push({
      val:
        selection.type === "starlink"
          ? d.isDtc
            ? "Direct-to-Cell"
            : d.isRaising
              ? "Raising / Train"
              : d.shellLabel || "Starlink"
          : d.resolution || d.cadence || "Active",
      label: selection.type === "starlink" ? "Starlink Shell" : d.agency || "Resolution",
    });
  } else if (selection.type === "starlink-gateway") {
    kpis.push({
      val: d.kind === "pop" ? "Backbone PoP" : "Ka-Band GW",
      label: "Station Class",
    });
    kpis.push({
      val: Number.isFinite(starlinkCoverage?.totalOverhead)
        ? `${starlinkCoverage.totalOverhead} overhead`
        : starlinkTelemetry?.status === "offline"
          ? "Cooldown"
          : "Scanning…",
      label: "Live ≥25° Links",
    });
    kpis.push({
      val: Number.isFinite(starlinkCoverage?.bestElevDeg)
        ? `${starlinkCoverage.bestElevDeg}° el`
        : d.country || d.region || "Active",
      label: "Peak Beam Elev.",
    });
  } else if (selection.type === "firms-thermal") {
    kpis.push({ val: `${d.maxFrp ?? "—"} MW`, label: "Peak FRP" });
    kpis.push({ val: `${d.count || 1}`, label: "VIIRS 375m Hits" });
    kpis.push({
      val: d.nearHub ? `${d.nearHub.km} km` : d.dayNight === "N" ? "Night" : "Day",
      label: d.nearHub ? d.nearHub.name : "Pass Lighting",
    });
  } else if (selection.type === "sat-probe") {
    kpis.push({
      val: satPassesDetail?.optical
        ? `${satPassesDetail.optical.cloudCoverPct ?? 0}% cld`
        : satPassesLoading
          ? "Scanning…"
          : "—",
      label: "Sentinel-2 10m",
    });
    kpis.push({
      val: satPassesDetail?.sar
        ? satPassesDetail.sar.polarizations?.join("+") || "C-Band"
        : satPassesLoading
          ? "Scanning…"
          : "—",
      label: "Sentinel-1 SAR",
    });
    kpis.push({
      val: satPassesDetail?.nextOverpasses?.[0]
        ? formatPassEta(satPassesDetail.nextOverpasses[0].etaMin)
        : satPassesLoading
          ? "…"
          : "—",
      label: satPassesDetail?.nextOverpasses?.[0]?.shortName || "Next Overpass",
    });
  } else if (selection.type === "seismic") {
    kpis.push({ val: `M${d.magnitude}`, label: "Magnitude" });
    kpis.push({
      val: d.depthKm != null ? `${d.depthKm} km` : "—",
      label: "Focal Depth",
    });
    kpis.push({ val: d.tsunami ? "Alert" : "None", label: "Tsunami" });
  } else if (selection.type === "cyber") {
    kpis.push({ val: d.vendor || "Vendor", label: "Target" });
    kpis.push({
      val: d.ransomware ? "Known" : "Tracked",
      label: "Ransomware",
    });
    kpis.push({ val: d.dueDate || "—", label: "CISA Due" });
  } else if (selection.type === "earth") {
    kpis.push({ val: d.category || "Event", label: "NASA Class" });
    kpis.push({
      val: d.nearestNode ? `${d.nearestNode.km} km` : "Remote",
      label: d.nearestNode ? d.nearestNode.name : "Proximity",
    });
    kpis.push({
      val: formatRelativeTime(d.publishedAt) || "Active",
      label: "Observed",
    });
  } else if (selection.type === "corridor") {
    kpis.push({
      val: `${d.lengthKm.toLocaleString("en-US")} km`,
      label: "Ref. Distance",
    });
    kpis.push({
      val: Number.isFinite(d.liveTransitShips7d)
        ? `${d.liveTransitShips7d}/d`
        : `${d.transitDays}d`,
      label: Number.isFinite(d.liveTransitShips7d) ? "7D Chokepoint Transits" : "Ref. Transit",
    });
    kpis.push({
      val: Number.isFinite(d.worstDeltaPct)
        ? `${d.worstDeltaPct >= 0 ? "+" : ""}${d.worstDeltaPct}%`
        : `${d.chokepoints?.length || 0}`,
      label: Number.isFinite(d.worstDeltaPct) ? "Worst Delta vs Base" : "Chokepoints",
    });
  } else if (selection.type === "storm") {
    kpis.push({ val: d.windKt ? `${d.windKt} kt` : "Active", label: "Max Winds" });
    kpis.push({ val: d.pressureMb ? `${d.pressureMb} mb` : "—", label: "Pressure" });
    kpis.push({ val: "NOAA NHC", label: "Source" });
  } else if (selection.type === "weather-probe") {
    const cur = weatherPointDetail?.current || d.current || {};
    kpis.push({
      val: Number.isFinite(cur.tempC) ? `${cur.tempC > 0 ? "+" : ""}${cur.tempC}°C` : "—",
      label: "2m Air Temp",
    });
    kpis.push({
      val: Number.isFinite(cur.windKt) ? `${Math.round(cur.windKt)} kt ${cur.windCompass || ""}` : "—",
      label: cur.beaufortLabel || "10m Wind",
    });
    kpis.push({
      val: Number.isFinite(cur.mslpHpa) ? `${Math.round(cur.mslpHpa)} hPa` : "—",
      label: "Sea-Level Press.",
    });
  } else if (selection.type === "weather-center") {
    kpis.push({ val: `${d.hpa || "—"} hPa`, label: d.kind === "L" ? "Cyclone Core" : "High Core" });
    kpis.push({ val: `${d.maxWindKt || 0} kt`, label: "Surrounding Max" });
    kpis.push({ val: d.region || "Global", label: "Synoptic Basin" });
  } else if (selection.type === "weather-alert") {
    kpis.push({ val: d.code || "WX", label: d.category || "Hazard" });
    kpis.push({ val: d.alertLevel || String(d.severity || "Alert").toUpperCase(), label: "Alert Level" });
    kpis.push({ val: d.provenance || "Agency", label: "Authority" });
  } else if (selection.type === "volcano") {
    kpis.push({ val: "Active", label: "Volcano" });
    kpis.push({
      val: d.nearestNode ? `${d.nearestNode.km} km` : "Remote",
      label: d.nearestNode ? d.nearestNode.name : "Proximity",
    });
    kpis.push({ val: "USGS/GVP", label: "Source" });
  } else if (selection.type === "conflict-theater") {
    kpis.push({ val: `${d.intensity || 60}/100`, label: resolveConflictIndexLabel(d) });
    kpis.push({ val: `${d.recent24hCount ?? 0} / 24h`, label: "Live Velocity" });
    kpis.push({
      val: d.lastActivityAt ? formatRelativeTime(d.lastActivityAt) : d.since || "Live",
      label: "Last Dispatch",
    });
  } else if (selection.type === "conflict-event") {
    const isUnrest = d.eventCategory === "civil_unrest" || d.conflictKind === "civil_unrest";
    const isFlash = d.eventCategory === "flashpoint_activity";
    kpis.push({
      val: isUnrest ? "CIVIL UNREST" : isFlash ? "FLASHPOINT" : String(d.conflictKind || "kinetic").toUpperCase(),
      label: "Event Class",
    });
    const verBadge = formatConflictVerificationBadge(d);
    kpis.push({ val: isUnrest ? "Non-War" : verBadge.label.split("·")[0].trim(), label: isUnrest ? "Category" : "Verification" });
    kpis.push({ val: d.provenance || "OSINT", label: "Wire Source" });
  } else if (selection.type === "chokepoint") {
    kpis.push({
      val: Number.isFinite(d.avg7dTotal) ? `${d.avg7dTotal}/d` : "Live",
      label: "7D Avg Ships",
    });
    kpis.push({
      val: formatMetricTons(d.avg7dTons),
      label: "Cargo Volume",
    });
    kpis.push({
      val: d.annualTotal ? `${d.annualTotal.toLocaleString("en-US")}` : "—",
      label: "Annual Vessels",
    });
  } else if (selection.type === "ixp") {
    const fmtFlow = (v) =>
      !Number.isFinite(v) || v <= 0
        ? "—"
        : v >= 1
          ? `${v.toFixed(2)} Tbps`
          : `${Math.round(v * 1000)} Gbps`;
    kpis.push({ val: fmtFlow(d.peakTbps), label: "Peak Throughput" });
    kpis.push({ val: fmtFlow(d.avgTbps), label: "Average Flow" });
    kpis.push({
      val: d.peers ? `${d.peers.toLocaleString("en-US")}` : "—",
      label: "Connected ASNs",
    });
  } else if (selection.type === "peering-dc") {
    kpis.push({
      val: `${(entityDetail?.netCount ?? d.nets ?? 0).toLocaleString("en-US")}`,
      label: "Networks (ASNs)",
    });
    kpis.push({
      val: `${entityDetail?.ixCount ?? d.ixs ?? 0}`,
      label: "Internet Exchanges",
    });
    kpis.push({
      val: `${entityDetail?.carrierCount ?? d.carriers ?? 0}`,
      label: "Carriers",
    });
  } else if (selection.type === "tg-landing") {
    kpis.push({
      val:
        entityDetail?.cablesCount != null
          ? `${entityDetail.cablesCount}`
          : entityLoading
            ? "..."
            : "CLS",
      label: "Subsea Cables",
    });
    kpis.push({
      val: entityDetail?.country || String(d.name || "").split(",").at(-1)?.trim() || "Coastal",
      label: "Country",
    });
    kpis.push({ val: "TeleGeography", label: "Live Source" });
  } else if (selection.type === "tg-cable") {
    kpis.push({
      val: entityDetail?.capacityTbps
        ? `${entityDetail.capacityTbps} Tbps`
        : entityDetail?.length || "Subsea",
      label: entityDetail?.capacityTbps ? "Design Capacity" : "Cable Length",
    });
    kpis.push({
      val: entityDetail?.length || (d.lengthKm ? `${d.lengthKm.toLocaleString("en-US")} km` : "—"),
      label: "Total Length",
    });
    kpis.push({
      val: entityDetail?.rfs || d.rfs || (entityDetail?.isPlanned ? "Planned" : "Active"),
      label: "Ready For Service",
    });
  } else if (selection.type === "pipeline") {
    kpis.push({ val: d.capacity || "Strategic", label: "Design Capacity" });
    kpis.push({
      val: d.lengthKm ? `${d.lengthKm.toLocaleString("en-US")} km` : "—",
      label: "Corridor Length",
    });
    kpis.push({
      val: d.commissioned ? String(d.commissioned) : d.commodity?.toUpperCase() || "Flow",
      label: d.commissioned ? "Commissioned" : "Commodity",
    });
  } else if (selection.type === "gie-lng") {
    kpis.push({
      val: Number.isFinite(d.sendOutGwh) ? `${d.sendOutGwh} GWh/d` : "—",
      label: "Live Send-Out",
    });
    kpis.push({
      val: Number.isFinite(d.fillPct) ? `${d.fillPct.toFixed(1)}%` : "—",
      label: "LNG Tank Fill",
    });
    kpis.push({
      val: Number.isFinite(d.dtrsGwh) ? `${d.dtrsGwh} GWh/d` : "—",
      label: "Max Regas Cap",
    });
  } else if (selection.type === "gie-storage") {
    kpis.push({
      val: Number.isFinite(d.fullPct) ? `${d.fullPct.toFixed(1)}%` : "—",
      label: "Storage Fill",
    });
    kpis.push({
      val: Number.isFinite(d.gasInStorageTwh) ? `${d.gasInStorageTwh} TWh` : "—",
      label: `of ${d.workingGasTwh || "—"} TWh`,
    });
    kpis.push({
      val:
        d.withdrawalGwh > 0
          ? `-${d.withdrawalGwh} GWh/d`
          : `+${d.injectionGwh || 0} GWh/d`,
      label: "Daily Net Flow",
    });
  } else if (selection.type === "subsea-landing") {
    kpis.push({
      val: d.cablesCount ? `${d.cablesCount}+` : "CLS",
      label: "Subsea Cables",
    });
    kpis.push({ val: d.region || "Global", label: "Region" });
    kpis.push({ val: "TeleGeography", label: "Optical Mesh" });
  } else if (selection.type === "infra-cloud") {
    const powerTxt = Number.isFinite(d.powerGw)
      ? d.powerGw >= 1
        ? `${d.powerGw.toFixed(1)} GW`
        : `${Math.round(d.powerGw * 1000)} MW`
      : d.code || "Cloud";
    kpis.push({ val: powerTxt, label: "Power Capacity" });
    kpis.push({
      val:
        d.status === "critical"
          ? "OUTAGE"
          : d.status === "elevated"
            ? "ADVISORY"
            : "Nominal",
      label: "Live Health",
    });
    kpis.push({ val: `${(d.incidents || []).length}`, label: "Incidents" });
  } else if (selection.type === "catalyst") {
    kpis.push({ val: d.daysAway === 0 ? "TODAY" : `${d.daysAway}d`, label: "Countdown" });
    kpis.push({ val: d.category || "Macro", label: "Event Type" });
    kpis.push({
      val: d.scheduledAt ? new Date(d.scheduledAt).toISOString().slice(0, 10) : "—",
      label: "Target Date",
    });
  } else if (selection.type === "infra-energy") {
    kpis.push({ val: d.capacity || "Strategic", label: "Capacity" });
    kpis.push({
      val: Number.isFinite(d.storageFillPct)
        ? `${Number(d.storageFillPct).toFixed(1)}%`
        : d.region || "Global",
      label: Number.isFinite(d.storageFillPct)
        ? `${d.countryCode || "EU"} Gas Storage`
        : "Region",
    });
    kpis.push({
      val:
        d.role === "export"
          ? "LNG Export"
          : d.role === "import"
            ? "LNG Import"
            : d.role === "nuclear"
              ? "AI Nuclear"
              : "Oil / Refining",
      label: "Role",
    });
  } else if (selection.type === "vessel") {
    const v = entityDetail?.kind === "vessel" ? { ...d, ...entityDetail } : d;
    const hdgStr = Number.isFinite(v.cog)?formatHeadingCardinal(v.cog):"";
    kpis.push({
      val: Number.isFinite(v.sog) ? `${v.sog} kt` : "—",
      label: hdgStr ? `Course ${hdgStr}` : "Reported speed",
    });
    kpis.push({
      val: Number.isFinite(v.draught) ? `${v.draught} m` : "—",
      label: "Draught",
    });
    kpis.push({
      val:
        Number.isFinite(entityDetail?.trackDistanceNm) && entityDetail.trackDistanceNm > 0
          ? `${entityDetail.trackDistanceNm.toLocaleString("en-US")} nm`
          : v.length
            ? `${v.length} m`
            : "—",
      label:
        Number.isFinite(entityDetail?.trackDistanceNm) && entityDetail.trackDistanceNm > 0
          ? `Traced (${entityDetail.trackPointsCount || 0} pts)`
          : "Hull Length",
    });
  } else if (selection.type === "refinery") {
    kpis.push({ val: d.capacity || "Active", label: "Nameplate Capacity" });
    kpis.push({
      val:
        d.category === "ree"
          ? "Rare Earths"
          : d.category === "metals"
            ? "Metals / Alumina"
            : d.category === "petrochem"
              ? "Petrochem / Chem"
              : d.category === "gas"
                ? "Gas / LNG"
                : "Crude Oil",
      label: "Refining Class",
    });
    kpis.push({
      val: Number.isFinite(d.utilizationPct) ? `${d.utilizationPct}%` : d.country || d.region || "Global",
      label: Number.isFinite(d.utilizationPct) ? "Satellite Util." : "Jurisdiction",
    });
  } else if (selection.type === "infra-fab") {
    kpis.push({ val: d.capacity || "Strategic", label: "Scale / Output" });
    kpis.push({
      val:
        d.category === "fab"
          ? "Semi Fab"
          : d.category === "battery"
            ? "Battery Min."
            : d.category === "ree_uranium"
              ? "REE / Uranium"
              : d.category === "copper"
                ? "Copper Mine"
                : "Bauxite / Iron",
      label: "Asset Class",
    });
    kpis.push({ val: d.country || d.region || "Global", label: "Jurisdiction" });
  } else if (selection.type === "node") {
    if (d.globalSharePct)
      kpis.push({ val: `${d.globalSharePct}%`, label: "Global Share" });
    if (d.liveHeadlines?.length)
      kpis.push({ val: `${d.liveHeadlines.length}`, label: "OSINT Live" });
    if (d.macroMetrics?.length && d.macroMetrics[0].value != null) {
      const mm = d.macroMetrics[0];
      kpis.push({ val: formatMacroVal(mm), label: mm.label });
    } else if (d.nearbyGeoint?.length) {
      kpis.push({ val: `${d.nearbyGeoint.length}`, label: "GEOINT Near" });
    } else if (touchingCorridors.length) {
      kpis.push({ val: `${touchingCorridors.length}`, label: "Corridors" });
    }
  }

  const sectorDefaults = {
    hormuz: ["XOM", "CVX", "LMT"],
    suez: ["AMZN", "TSLA", "XOM"],
    "bab-el-mandeb": ["XOM", "LMT", "AMZN"],
    "ukraine-black-sea": ["RHM.DE", "LMT", "XOM"],
    "taiwan-strait": ["NVDA", "TSM", "AAPL", "ASML"],
    "hsinchu-tsmc": ["TSM", "NVDA", "ASML", "AAPL"],
    "us-tariff-corridor": ["NVDA", "AAPL", "TSLA", "LMT"],
    "eu-sanctions-brussels": ["SAP.DE", "ASML", "RHM.DE", "MSFT"],
  };
  const stockChips = [
    ...(d.symbol ? [d.symbol] : []),
    ...(d.symbols || []),
    ...(entityDetail?.linkedSymbols || []),
    ...(d.exposedStocks || []).map((s) => s.symbol),
    ...trackedStocks
      .filter((t) => t.exposedNodeIds?.includes(d.id))
      .map((t) => t.symbol),
    ...(selection.type === "node" ? sectorDefaults[d.id] || [] : []),
  ];
  const uniqueChips = [...new Set(stockChips.filter(Boolean))].slice(0, 6);

  const headlines = [
    ...(stockExposure?.headlines || []),
    ...(d.liveHeadlines || []),
  ].slice(0, 6);
  const journalRefs = [
    ...(stockExposure?.journalRefs || []),
    ...(d.journalRefs || []),
  ].slice(0, 4);
  const capitolRefs = [
    ...(stockExposure?.disclosures || []),
    ...(d.capitolFilings || []),
  ].slice(0, 5);
  const cyberRefs = [
    ...(stockExposure?.cyberRefs || []),
    ...(d.relatedCyber || []),
  ].slice(0, 4);
  const geointRefs = [
    ...(stockExposure?.geointRefs || []),
    ...(d.nearbyGeoint || []),
  ].slice(0, 4);
  const secFilings = stockProfile?.secFilings?.slice(0, 4) || [];

  const modalProv = resolveEntityProvenance(selection.type, ship || d, overview);

  return `<aside class="globe-modal${ship?" is-voyage":""}${animate ? "" : " is-static"}" role="dialog" style="--card-accent:${im.color}" aria-label="${esc(selection.name || d.name || "Intelligence Dossier")}">
    <div class="globe-hover-rim" aria-hidden="true"></div>
    <div class="globe-modal-map">
      ${mapSvg}
      ${ship ? `<button type="button" class="voyage-fold" data-voyage="fold" aria-expanded="${!ship.folded}">${ship.folded?"Expand":"Minimize"}</button>` : ""}
      ${ship && isFix(ship) ? `<button type="button" class="voyage-chart-toggle" data-voyage="chart" aria-pressed="${!!ship.localChart}">${ship.localChart ? "Full track" : "Local chart"}</button>` : ""}
      <button type="button" class="globe-modal-close" data-close-modal aria-label="Close dossier">${icon("close")}</button>
      <div class="globe-modal-map-badges">
        <span class="globe-int-pill ${im.cls}">${esc(ship?.subtypeInferred ? im.label+"?" : im.label)}</span>
        ${modalProv ? renderProvenanceChip(modalProv.kind, modalProv.label, modalProv.title) : ""}
        <span class="globe-coord-pill">${ship&&!isFix(ship)?"No position":esc(formatCoords(lat, lon))}</span>
      </div>
    </div>
    <div class="globe-modal-body">
      <div class="globe-modal-head">
        <h2>${esc(selection.name || d.name || d.title)}</h2>
      </div>
      ${ship?voyagePanel(ship,entityLoading):""}
      <p class="globe-modal-sub">${esc(d.subType || d.connection || d.place || d.region || d.provenance || "")}</p>

      ${
        selection.type === "node" && d.statusSource === "live-telemetry" && d.statusReasons?.length
          ? `<div class="globe-live-status-banner is-${esc(d.status || "elevated")}">
              <div class="globe-live-status-head">
                <strong>LIVE OPERATIONAL STATUS · ${esc(String(d.status || "elevated").toUpperCase())}</strong>
                ${renderProvenanceChip("live", "LIVE TELEMETRY")}
              </div>
              <ul>${d.statusReasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
            </div>`
          : ""
      }

      ${
        selection.type === "corridor"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-head">
                <div class="globe-hud-section-title">CORRIDOR HEALTH & REFERENCE GEOMETRY</div>
                ${renderProvenanceChip(
                  d.telemetrySource === "live-imf+intel" ? "hybrid" : "curated",
                  d.telemetrySource === "live-imf+intel" ? "LIVE IMF + REF" : "CURATED ROUTE",
                )}
              </div>
              <div class="globe-hover-spec-bar is-dossier">
                <div class="globe-spec-line"><strong>Live Route Status</strong><span>${esc(String(d.liveStatus || "nominal").toUpperCase())}</span></div>
                <div class="globe-spec-line"><strong>Reference Transit</strong><span>${d.transitDays} days · ${d.lengthKm.toLocaleString("en-US")} km</span></div>
                ${Number.isFinite(d.liveTransitShips7d) ? `<div class="globe-spec-line"><strong>Live Chokepoint Flow</strong><span>${d.liveTransitShips7d.toLocaleString("en-US")} transits/day (7d avg across checkpoints)</span></div>` : ""}
                ${Number.isFinite(d.worstDeltaPct) ? `<div class="globe-spec-line"><strong>Worst Strait Deviation</strong><span>${d.worstDeltaPct >= 0 ? "+" : ""}${d.worstDeltaPct}% vs baseline</span></div>` : ""}
              </div>
              ${
                d.activeDisruptions?.length
                  ? `<div class="globe-live-status-banner is-elevated" style="margin-top:8px">
                      <div class="globe-live-status-head"><strong>ACTIVE ROUTE DISRUPTIONS (${d.activeDisruptions.length})</strong></div>
                      <ul>${d.activeDisruptions.map((x) => `<li><strong>${esc(x.name)}</strong> — ${esc(x.reason)}</li>`).join("")}</ul>
                    </div>`
                  : ""
              }
            </div>`
          : ""
      }

      ${
        selection.type === "catalyst"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-head">
                <div class="globe-hud-section-title">MACRO CATALYST SCHEDULE PROVENANCE</div>
                ${renderProvenanceChip(
                  d.scheduleSource === "live-official" ? "live" : d.scheduleSource === "official-schedule" ? "curated" : "est",
                  d.scheduleSource === "live-official" ? "OFFICIAL LIVE" : d.scheduleSource === "official-schedule" ? "PUBLISHED SCHED." : "EST. RULE",
                )}
              </div>
              <div class="globe-hover-spec-bar is-dossier">
                <div class="globe-spec-line"><strong>Scheduled UTC</strong><span>${d.scheduledAt ? esc(new Date(d.scheduledAt).toISOString().replace("T", " ").slice(0, 16) + "Z") : "—"}</span></div>
                <div class="globe-spec-line"><strong>Schedule Origin</strong><span>${
                  d.scheduleSource === "live-official"
                    ? `Live official calendar${d.scheduleVerifiedAt ? ` (synced ${formatRelativeTime(d.scheduleVerifiedAt)})` : ""}`
                    : d.scheduleSource === "official-schedule"
                      ? "Official published central bank calendar (baseline)"
                      : "Estimated monthly release rule (live BLS/CB fetch offline)"
                }</span></div>
              </div>
            </div>`
          : ""
      }

      ${
        pfExp
          ? `<div class="globe-pf-callout">
              <div class="globe-pf-callout-top">
                <span>Your Portfolio Exposure</span>
                <strong>${pfExp.totalWeightPct}% of portfolio</strong>
              </div>
              <div class="globe-stock-chips">
                ${pfExp.holdings
                  .slice(0, 5)
                  .map(
                    (h) =>
                      `<button type="button" class="globe-stock-chip is-pf" data-select-stock="${esc(h.symbol)}">${esc(h.symbol)} · ${h.weightPct}%</button>`,
                  )
                  .join("")}
              </div>
            </div>`
          : ""
      }

      ${
        stockExposure
          ? `<div class="globe-stock-callout">
              <div class="globe-stock-callout-top">
                <span>${esc(stockProfile.symbol)} · <strong>Score ${esc(stockExposure.weight)}/100</strong></span>
                <span class="globe-dir-tag is-${esc(stockExposure.direction)}">${esc(stockExposure.direction)}</span>
                <span class="globe-prov-tag">${esc(stockExposure.provenanceLabel)}</span>
              </div>
              <p>${esc(stockExposure.channel)}</p>
            </div>`
          : ""
      }

      ${
        kpis.length
          ? `<div class="globe-kpi-3">${kpis
              .slice(0, 3)
              .map(
                (k) =>
                  `<div><strong>${esc(k.val)}</strong><span>${esc(k.label)}</span></div>`,
              )
              .join("")}</div>`
          : ""
      }

      ${renderWeatherDossierSection({ weatherPointDetail, weatherPointLoading, selection })}

      ${
        selection.type === "infra-energy" && Number.isFinite(d.storageFillPct)
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">GIE AGSI+ · Live Underground Gas Storage (${esc(d.countryCode || "EU")})</div>
              <div class="globe-hover-storage-bar is-dossier">
                <div class="globe-hover-storage-head">
                  <span>Fill Level</span>
                  <strong>${Number(d.storageFillPct).toFixed(1)}%${d.storageTwh != null ? ` · ${Number(d.storageTwh).toFixed(1)} TWh` : ""}${Number.isFinite(d.storageTrendPct) ? ` · ${d.storageTrendPct >= 0 ? "+" : ""}${d.storageTrendPct.toFixed(2)}%/d` : ""}</strong>
                </div>
                <div class="globe-storage-track"><div class="globe-storage-fill" style="width:${Math.max(0, Math.min(100, Number(d.storageFillPct))).toFixed(1)}%"></div></div>
              </div>
            </div>`
          : ""
      }

      ${
        selection.type === "vessel"
          ? (() => {
              const v =
                entityDetail?.kind === "vessel"
                  ? {
                      ...d,
                      ...entityDetail,
                      flag: entityDetail.flag || d.flag || "",
                      callsign: entityDetail.callsign || d.callsign || "",
                      imo: entityDetail.imo || d.imo || "",
                    }
                  : d;
              const flagCallsignHtml = renderVesselFlagCallsign(v.flag, v.mmsi || v.id, v.callsign);
              const draughtPct = Number.isFinite(v.draught)
                ? Math.max(8, Math.min(100, Math.round((v.draught / 16.5) * 100)))
                : 0;
              return `<div class="globe-dossier-block">
                <div class="globe-hud-section-title">VESSEL PARTICULARS</div>
                ${
                  draughtPct > 0
                    ? `<div class="globe-hover-storage-bar is-dossier" style="margin-bottom:6px">
                        <div class="globe-hover-storage-head">
                          <span>REPORTED DRAUGHT · 16.5 M SCALE</span>
                          <strong>${v.draught} m</strong>
                        </div>
                        <div class="globe-storage-track"><div class="globe-storage-fill ${v.vesselClass === "lng" ? "is-lng" : ""}" style="width:${draughtPct}%"></div></div>
                      </div>`
                    : ""
                }
                <div class="globe-hover-spec-bar is-dossier">
                  <div class="globe-spec-line"><strong>MMSI / IMO</strong><span>${esc(v.mmsi || v.id || "—")}${v.imo ? ` · IMO ${esc(v.imo)}` : ""}</span></div>
                  ${flagCallsignHtml ? `<div class="globe-spec-line"><strong>Flag / Callsign</strong>${flagCallsignHtml}</div>` : ""}
                  ${v.destination ? `<div class="globe-spec-line"><strong>Declared Destination</strong><span>${esc(v.destination)}${v.eta && v.nextCall ? ` (Reported ETA ${esc(v.eta)})` : ""}</span></div>` : ""}
                  ${v.length || v.beam ? `<div class="globe-spec-line"><strong>Dimensions (L x B)</strong><span>${v.length || "?"}m x ${v.beam || "?"}m</span></div>` : ""}
                  ${v.navStatus ? `<div class="globe-spec-line"><strong>Nav Status</strong><span>${esc(v.navStatus)}</span></div>` : ""}
                  ${v.corridor ? `<div class="globe-spec-line"><strong>Maritime Corridor</strong><span>${esc(v.corridor)}</span></div>` : ""}
                  <div class="globe-spec-line"><strong>Source</strong><span>${esc(v.source||"AIS")}</span></div>
                </div>
                ${
                  entityDetail?.nearestChokepoint || entityDetail?.nearestTerminal
                    ? `<div class="globe-spec-providers" style="margin-top:8px">
                        ${entityDetail.nearestChokepoint ? `<button type="button" class="globe-dock-jump" data-focus-marker="${esc(entityDetail.nearestChokepoint.id)}">Nearest Strait: ${esc(entityDetail.nearestChokepoint.name)} (${entityDetail.nearestChokepoint.km} km)</button>` : ""}
                        ${entityDetail.nearestTerminal ? `<button type="button" class="globe-dock-jump" data-focus-marker="${esc(entityDetail.nearestTerminal.id)}">Nearest Hub: ${esc(entityDetail.nearestTerminal.name)} (${entityDetail.nearestTerminal.km} km)</button>` : ""}
                      </div>`
                    : ""
                }
              </div>`;
            })()
          : ""
      }

      ${
        selection.type === "refinery"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">PRODUCTION · INPUT FEEDSTOCK & OUTPUT YIELDS</div>
              <div class="globe-hover-spec-bar is-dossier">
                ${d.operator ? `<div class="globe-spec-line"><strong>Operator</strong><span>${esc(d.operator)}</span></div>` : ""}
                ${d.subCategory ? `<div class="globe-spec-line"><strong>Classification</strong><span>${esc(d.subCategory)}</span></div>` : ""}
                ${d.annualThroughput ? `<div class="globe-spec-line"><strong>Annual Throughput</strong><span>${esc(d.annualThroughput)}${Number.isFinite(d.utilizationPct) ? ` · ${d.utilizationPct}% util` : ""}</span></div>` : ""}
                ${d.co2eMtYr ? `<div class="globe-spec-line"><strong>Satellite CO2e</strong><span>${esc(d.co2eMtYr)}${d.emissionsIntensity ? ` (${esc(d.emissionsIntensity)})` : ""}</span></div>` : ""}
                ${d.liveThermalCount > 0 ? `<div class="globe-spec-line"><strong>Live NASA FIRMS</strong><span>${d.liveThermalCount} thermal detection${d.liveThermalCount === 1 ? "" : "s"} (24h)${d.liveMaxFrp ? ` · Peak ${d.liveMaxFrp} MW` : ""}</span></div>` : ""}
                ${d.process ? `<div class="globe-spec-line is-wrap"><strong>Process / NCI</strong><span>${esc(d.process)}</span></div>` : ""}
                <div class="globe-spec-line"><strong>Data Source</strong><span>${esc(d.climateTraceEnriched ? `Curated Flagship I/O + Climate TRACE v6${overview?.refineriesMeta?.inventoryYear ? ` (${overview.refineriesMeta.inventoryYear})` : ""}` : d.source || (d.flagship ? "Curated Flagship Reference Profile" : "Wikidata Global Registry"))}</span></div>
              </div>
              ${
                d.inputs?.length
                  ? `<div class="globe-hud-section-title" style="margin-top:10px">Input Feedstock</div>
                     <div class="globe-spec-providers">${d.inputs.map((inp) => `<span>${esc(inp)}</span>`).join("")}</div>`
                  : ""
              }
              ${
                d.outputs?.length
                  ? `<div class="globe-hud-section-title" style="margin-top:8px">Production Outputs & Yield Split</div>
                     <div class="globe-cp-commodities">${d.outputs.map((out) => `<span>${esc(out)}</span>`).join("")}</div>`
                  : ""
              }
              ${d.globalRole ? `<p class="globe-modal-copy" style="margin-top:8px">${esc(d.globalRole)}</p>` : ""}
            </div>`
          : ""
      }

      ${
        selection.type === "conflict-theater"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">SOVEREIGN NATIONS INVOLVED (${d.involvedNations?.length || 0}) · ROLE & BASIS</div>
              ${(() => {
                const list = d.involvedNations || [];
                if (!list.length) return "";
                const renderRow = (n) => {
                  const { cls, tag } = formatNationRoleMeta(n);
                  return `<div class="globe-nation-detail-row is-${esc(cls)}">
                    <span class="globe-nation-chip is-${esc(cls)}"><i></i><strong>${esc(n.name)}</strong><em>${esc(tag)}</em></span>
                    ${n.detail ? `<span class="globe-nation-detail-txt">${esc(n.detail)}</span>` : ""}
                  </div>`;
                };
                const hasSides = list.some((n) => n.side) && list.length > 14;
                if (!hasSides) {
                  return `<div class="globe-nations-detail-list">${list.map(renderRow).join("")}</div>`;
                }
                const combatants = list.filter((n) => n.role === "belligerent");
                const russiaSide = list.filter((n) => n.role !== "belligerent" && n.side === "russia");
                const ukraineSide = list.filter((n) => n.role !== "belligerent" && n.side === "ukraine");
                const ukrainePrimary = ukraineSide.filter((n) => n.primary);
                const ukraineRest = ukraineSide.filter((n) => !n.primary);
                const neutralSide = list.filter((n) => n.role === "diplomatic" || n.side === "neutral");
                return `<div class="globe-nations-grouped">
                  ${
                    combatants.length
                      ? `<div class="globe-nations-group-lbl">Direct Combatants (${combatants.length})</div>
                         <div class="globe-nations-detail-list">${combatants.map(renderRow).join("")}</div>`
                      : ""
                  }
                  ${
                    russiaSide.length
                      ? `<div class="globe-nations-group-lbl is-ru">Supporting Russia · Deployed, Arms & Dual-Use (${russiaSide.length})</div>
                         <div class="globe-nations-detail-list">${russiaSide.map(renderRow).join("")}</div>`
                      : ""
                  }
                  ${
                    ukraineSide.length
                      ? `<div class="globe-nations-group-lbl is-ua">Supporting Ukraine · EU-27, NATO & Global Partners (${ukraineSide.length} · Non-Combat)</div>
                         <div class="globe-nations-detail-list">${ukrainePrimary.map(renderRow).join("")}</div>
                         ${
                           ukraineRest.length
                             ? `<div class="globe-nations-chips" style="margin-top:6px">
                                  ${ukraineRest
                                    .map(
                                      (n) =>
                                        `<span class="globe-nation-chip is-material_support" title="${esc(n.detail || n.name)}"><i></i><strong>${esc(n.name)}</strong></span>`,
                                    )
                                    .join("")}
                                </div>
                                <details class="globe-nations-expand">
                                  <summary>Inspect all ${ukraineRest.length} EU-27 & partner nation breakdowns</summary>
                                  <div class="globe-nations-detail-list" style="margin-top:6px">${ukraineRest.map(renderRow).join("")}</div>
                                </details>`
                             : ""
                         }`
                      : ""
                  }
                  ${
                    neutralSide.length
                      ? `<div class="globe-nations-group-lbl is-neutral">Diplomatic Mediators & Non-Aligned (${neutralSide.length})</div>
                         <div class="globe-nations-detail-list">${neutralSide.map(renderRow).join("")}</div>`
                      : ""
                  }
                </div>`;
              })()}
              ${
                d.sourceLinks?.length
                  ? `<div class="globe-actor-sources">
                      <span class="globe-actor-sources-lbl">Verified Sources:</span>
                      ${d.sourceLinks
                        .map((s) =>
                          s.url
                            ? `<a class="globe-actor-source-link" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label)}</a>`
                            : `<span>${esc(s.label)}</span>`,
                        )
                        .join(`<span class="globe-actor-sources-sep">·</span>`)}
                    </div>`
                  : d.actorSources
                    ? `<div class="globe-actor-sources">Sources: ${esc(d.actorSources)}</div>`
                    : ""
              }
              <div class="globe-hud-section-title" style="margin-top:10px">REAL-TIME THEATER INTELLIGENCE & TERRAIN PROFILE</div>
              <div class="globe-hover-spec-bar is-dossier">
                ${d.domainLabel ? `<div class="globe-spec-line"><strong>Classification</strong><span>${esc(d.domainLabel)}</span></div>` : ""}
                ${Number.isFinite(d.baseIntensityFloor) ? `<div class="globe-spec-line"><strong>${esc(resolveConflictIndexLabel(d))}</strong><span>Base ${d.baseIntensityFloor} (curated) + Live +${d.liveIntensityBoost || 0} (wires) = ${d.intensity}/100</span></div>` : ""}
                ${d.belligerents?.length ? `<div class="globe-spec-line is-wrap"><strong>${esc(resolveConflictActorsLabel(d))}</strong><span>${esc(d.belligerents.join(" vs. "))}</span></div>` : ""}
                ${d.externalActors?.length ? `<div class="globe-spec-line is-wrap"><strong>External Actors</strong><span>${esc(d.externalActors.join(" · "))}</span></div>` : ""}
                ${d.corroboratingWires ? `<div class="globe-spec-line"><strong>Live Corroboration</strong><span>${d.corroboratingWires} independent security wire${d.corroboratingWires === 1 ? "" : "s"} · ${d.liveEventCount || 0} active reports</span></div>` : ""}
                ${
                  d.wikiStats?.recentFatalities
                    ? `<div class="globe-spec-line is-wrap"><strong>UCDP / ACLED Registry</strong><span>${esc(d.wikiStats.recentFatalities)} (${esc(d.wikiStats.currYearLabel || "recent")})${d.wikiStats.cumulative ? ` · ${esc(d.wikiStats.cumulative)} cumulative` : ""} · <a class="globe-inline-ref-link" href="${esc(d.wikiStats.sourceUrl || "https://en.wikipedia.org/wiki/List_of_ongoing_armed_conflicts")}" target="_blank" rel="noopener noreferrer">Source</a></span></div>`
                    : ""
                }
                ${d.terrainFactor ? `<div class="globe-spec-line is-wrap"><strong>Terrain & Hydrography</strong><span>${esc(d.terrainFactor)}</span></div>` : ""}
              </div>
              <div class="globe-conflict-actions">
                <button type="button" class="globe-conflict-terrain-btn" data-inspect-terrain="${lat},${lon}">Inspect Theater in 3D Terrain ${icon("arrowRight")}</button>
              </div>
              ${
                d.activitySeries?.some((v) => v > 0)
                  ? `<div class="globe-hud-section-title" style="margin-top:10px">7-DAY LIVE DISPATCH VELOCITY (REAL TIMESTAMPS)</div>
                     ${renderSparklineSVG(d.activitySeries, { accent: "#ff4236", height: 42, width: 320, animate: false })}`
                  : ""
              }
              ${
                d.commodities?.length
                  ? `<div class="globe-hud-section-title" style="margin-top:10px">EXPOSED COMMODITIES & SUPPLY CHAINS</div>
                     <div class="globe-cp-commodities">${d.commodities.map((c) => `<span>${esc(c)}</span>`).join("")}</div>`
                  : ""
              }
              ${
                d.liveProxies?.length
                  ? `<div class="globe-hud-section-title" style="margin-top:10px">LIVE MARKET TRANSMISSION PROXIES</div>
                     <div class="globe-spec-providers">${d.liveProxies
                       .map(
                         (p) =>
                           `<span><strong>${esc(p.symbol)}</strong> ${esc(formatProxyVal(p))}${Number.isFinite(p.changePct) ? ` (${p.changePct >= 0 ? "+" : ""}${Number(p.changePct).toFixed(1)}%)` : ""}</span>`,
                       )
                       .join("")}</div>`
                  : ""
              }
              ${
                d.nearbyChokepoints?.length || d.nearbyRefineries?.length
                  ? `<div class="globe-hud-section-title" style="margin-top:10px">NEARBY CRITICAL INFRASTRUCTURE AT RISK</div>
                     <div class="globe-spec-providers">
                       ${(d.nearbyChokepoints || []).map((cp) => `<span>Strait: ${esc(cp.name)} (${esc(cp.tradeShare)})</span>`).join("")}
                       ${(d.nearbyRefineries || []).map((rf) => `<span>Refinery: ${esc(rf.name)}</span>`).join("")}
                     </div>`
                  : ""
              }
              ${
                d.dispatches?.length
                  ? `<div class="globe-hud-section-title" style="margin-top:10px">LIVE VERIFIED DISPATCHES (${d.dispatches.length})</div>
                     <div class="globe-dossier-wires">${d.dispatches
                       .slice(0, 6)
                       .map(
                         (w) =>
                           `<div class="globe-dossier-wire-item">
                              <span class="globe-wire-src">${esc(w.publisher || "OSINT")}</span>
                              ${w.url ? `<a href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">${esc(w.title)}</a>` : `<span>${esc(w.title)}</span>`}
                            </div>`,
                       )
                       .join("")}</div>`
                  : ""
              }
            </div>`
          : ""
      }

      ${
        selection.type === "conflict-event"
          ? (() => {
              const isUnrest = d.eventCategory === "civil_unrest" || d.conflictKind === "civil_unrest";
              const isFlash = d.eventCategory === "flashpoint_activity";
              const ver = formatConflictVerificationBadge(d);
              const gp = formatGeoPrecisionBadge(d.geoPrecision);
              return `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">${
                isUnrest
                  ? "INTERNAL CIVIL UNREST / POLITICAL TURMOIL (NON-WAR)"
                  : isFlash
                    ? "FLASHPOINT MILITARY ACTIVITY (NO OPEN WAR)"
                    : "VERIFIED KINETIC / ARMED CONFLICT DISPATCH"
              }</div>
              <div class="globe-conflict-meta-pills">
                ${!isUnrest ? `<span class="globe-conflict-pill ${esc(ver.cls)}">${esc(ver.label)}</span>` : `<span class="globe-conflict-pill is-unrest">NON-WAR · CIVIL UNREST</span>`}
                ${gp ? `<span class="globe-conflict-pill ${esc(gp.cls)}">${esc(gp.label)}</span>` : ""}
                ${d.domainLabel ? `<span class="globe-conflict-pill is-domain">${esc(d.domainLabel)}</span>` : ""}
              </div>
              <div class="globe-hover-spec-bar is-dossier">
                <div class="globe-spec-line"><strong>Wire Source</strong><span>${esc(d.provenance || "OSINT")}</span></div>
                <div class="globe-spec-line"><strong>Classification</strong><span>${esc(d.subType || d.conflictKind || "Kinetic Event")}</span></div>
                ${d.verificationBasis ? `<div class="globe-spec-line is-wrap"><strong>Verification</strong><span>${esc(d.verificationBasis)}</span></div>` : ""}
                ${d.theaterName ? `<div class="globe-spec-line"><strong>Linked Zone</strong><span>${esc(d.theaterName)}</span></div>` : ""}
              </div>
              ${
                d.involvedNations?.length
                  ? `<div class="globe-hud-section-title" style="margin-top:10px">${d.involvedNations.every((n) => (n.role || "mentioned") === "mentioned") ? "REPORTED GEOGRAPHIC AREA (UNVERIFIED STATE ROLE)" : `SOVEREIGN NATIONS INVOLVED (${d.involvedNations.length})`}</div>
                     <div class="globe-nations-detail-list">${d.involvedNations
                       .slice(0, 8)
                       .map((n) => {
                         const { cls, tag } = formatNationRoleMeta(n);
                         return `<div class="globe-nation-detail-row is-${esc(cls)}">
                           <span class="globe-nation-chip is-${esc(cls)}"><i></i><strong>${esc(n.name)}</strong><em>${esc(tag)}</em></span>
                           ${n.detail ? `<span class="globe-nation-detail-txt">${esc(n.detail)}</span>` : ""}
                         </div>`;
                       })
                       .join("")}</div>`
                  : ""
              }
              <div class="globe-conflict-actions">
                <button type="button" class="globe-conflict-terrain-btn" data-inspect-terrain="${lat},${lon}">Inspect Local Terrain & Rivers ${icon("arrowRight")}</button>
                ${d.url ? `<a class="globe-conflict-source-link" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">Open Original Dispatch ${icon("arrowRight")}</a>` : ""}
              </div>
              ${
                d.relatedDispatches?.length > 1
                  ? `<div class="globe-hud-section-title" style="margin-top:10px">CORROBORATING DISPATCHES (${d.relatedDispatches.length} MERGED REPORTS)</div>
                     <div class="globe-dossier-wires">${d.relatedDispatches
                       .slice(0, 6)
                       .map(
                         (w) =>
                           `<div class="globe-dossier-wire-item">
                              <span class="globe-wire-src">${esc(w.publisher || "OSINT")}</span>
                              ${w.url ? `<a href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">${esc(w.title)}</a>` : `<span>${esc(w.title)}</span>`}
                            </div>`,
                       )
                       .join("")}</div>`
                  : ""
              }
            </div>`;
            })()
          : ""
      }

      ${
        selection.type === "infra-fab"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">SEMICONDUCTOR & CRITICAL MINERALS PROFILE</div>
              <div class="globe-hover-spec-bar is-dossier">
                ${d.operator ? `<div class="globe-spec-line"><strong>Operator</strong><span>${esc(d.operator)}</span></div>` : ""}
                ${d.subType ? `<div class="globe-spec-line"><strong>Classification</strong><span>${esc(d.subType)}</span></div>` : ""}
                ${d.co2eMtYr ? `<div class="globe-spec-line"><strong>Satellite CO2e</strong><span>${esc(d.co2eMtYr)}</span></div>` : ""}
                ${d.liveThermalCount > 0 ? `<div class="globe-spec-line"><strong>Live NASA FIRMS</strong><span>${d.liveThermalCount} thermal detection${d.liveThermalCount === 1 ? "" : "s"} (24h)${d.liveMaxFrp ? ` · Peak ${d.liveMaxFrp} MW` : ""}</span></div>` : ""}
                ${d.nodeSpec ? `<div class="globe-spec-line is-wrap"><strong>Process Node / Ore</strong><span>${esc(d.nodeSpec)}</span></div>` : ""}
                <div class="globe-spec-line"><strong>Data Source</strong><span>${esc(d.climateTrace ? `Climate TRACE v6${overview?.fabMineralsMeta?.inventoryYear ? ` (${overview.fabMineralsMeta.inventoryYear})` : ""}` : d.source || (d.flagship ? "Curated Flagship Reference Profile" : "Climate TRACE v6"))}</span></div>
              </div>
              ${
                d.inputs?.length
                  ? `<div class="globe-hud-section-title" style="margin-top:10px">Key Inputs / Feedstock</div>
                     <div class="globe-spec-providers">${d.inputs.map((inp) => `<span>${esc(inp)}</span>`).join("")}</div>`
                  : ""
              }
              ${
                d.outputs?.length
                  ? `<div class="globe-hud-section-title" style="margin-top:8px">Strategic Products & Supply Role</div>
                     <div class="globe-cp-commodities">${d.outputs.map((out) => `<span>${esc(out)}</span>`).join("")}</div>`
                  : ""
              }
            </div>`
          : ""
      }

      ${
        selection.type === "chokepoint" || (selection.type === "node" && d.chokepointTransit)
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">MARITIME CHOKEPOINT · WHAT PASSES THROUGH & LIVE AIS</div>
              ${renderChokepointTransitBlock(
                selection.type === "chokepoint" ? d : d.chokepointTransit,
                { compact: false },
              )}
            </div>`
          : ""
      }

      ${
        selection.type === "pipeline"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-head">
                <div class="globe-hud-section-title">PIPELINE ENGINEERING & OPERATIONS</div>
                ${renderProvenanceChip(d.liveAlertCount > 0 || d.liveThermalCount > 0 ? "hybrid" : "curated", d.liveAlertCount > 0 || d.liveThermalCount > 0 ? "LIVE + SPEC" : "CURATED SPEC")}
              </div>
              <div class="globe-hover-spec-bar is-dossier">
                ${d.operator ? `<div class="globe-spec-line"><strong>Operator</strong><span>${esc(d.operator)}</span></div>` : ""}
                ${d.spec ? `<div class="globe-spec-line"><strong>Diameter / Voltage</strong><span>${esc(d.spec)}</span></div>` : ""}
                ${d.route ? `<div class="globe-spec-line"><strong>Route</strong><span>${esc(d.route)}</span></div>` : ""}
                ${d.status ? `<div class="globe-spec-line"><strong>Reference Status</strong><span>${esc(d.status)}</span></div>` : ""}
                ${d.liveThermalCount > 0 ? `<div class="globe-spec-line"><strong>Live NASA FIRMS</strong><span>${d.liveThermalCount} thermal hotspot${d.liveThermalCount === 1 ? "" : "s"} near route (24h)</span></div>` : ""}
              </div>
              ${
                d.liveAlerts?.length
                  ? `<div class="globe-hud-section-title" style="margin-top:10px">LIVE CORRELATED WIRE ALERTS (${d.liveAlerts.length})</div>
                     <div class="globe-dossier-wires">${d.liveAlerts
                       .map(
                         (w) => `<div class="globe-dossier-wire-item">
                           <span class="globe-wire-src">${esc(w.source || "Wire")}</span>
                           ${w.url ? `<a href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">${esc(w.title)}</a>` : `<span>${esc(w.title)}</span>`}
                         </div>`,
                       )
                       .join("")}</div>`
                  : ""
              }
            </div>`
          : ""
      }

      ${
        selection.type === "gie-lng"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">GIE ALSI · LIVE LNG TERMINAL TELEMETRY (${esc(d.countryCode || "EU")})</div>
              <div class="globe-hover-storage-bar is-dossier">
                <div class="globe-hover-storage-head">
                  <span>Tank Inventory</span>
                  <strong>${Number.isFinite(d.inventoryGwh) ? `${d.inventoryGwh.toLocaleString("en-US")} / ${(d.dtmiGwh || 0).toLocaleString("en-US")} GWh` : "Live"}</strong>
                </div>
                ${Number.isFinite(d.fillPct) ? `<div class="globe-storage-track"><div class="globe-storage-fill" style="width:${Math.max(2, Math.min(100, d.fillPct)).toFixed(1)}%"></div></div>` : ""}
              </div>
              <div class="globe-hover-spec-bar is-dossier" style="margin-top:6px">
                ${d.operator ? `<div class="globe-spec-line"><strong>Operator</strong><span>${esc(d.operator)}</span></div>` : ""}
                ${d.gasDay ? `<div class="globe-spec-line"><strong>Gas Day</strong><span>${esc(d.gasDay)}</span></div>` : ""}
              </div>
            </div>`
          : ""
      }

      ${
        selection.type === "gie-storage"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">GIE AGSI+ · LIVE UNDERGROUND GAS STORAGE (${esc(d.countryCode || "EU")})</div>
              <div class="globe-hover-storage-bar is-dossier">
                <div class="globe-hover-storage-head">
                  <span>Fill Level</span>
                  <strong>${Number(d.fullPct || 0).toFixed(1)}% · ${d.gasInStorageTwh} / ${d.workingGasTwh} TWh (${d.trendPct >= 0 ? "+" : ""}${d.trendPct}%/d)</strong>
                </div>
                <div class="globe-storage-track"><div class="globe-storage-fill" style="width:${Math.max(2, Math.min(100, Number(d.fullPct || 0))).toFixed(1)}%"></div></div>
              </div>
              <div class="globe-hover-spec-bar is-dossier" style="margin-top:6px">
                ${d.operator ? `<div class="globe-spec-line"><strong>Operator</strong><span>${esc(d.operator)}</span></div>` : ""}
                ${Number.isFinite(d.withdrawalCapGwh) && d.withdrawalCapGwh > 0 ? `<div class="globe-spec-line"><strong>Max Withdrawal Rate</strong><span>${d.withdrawalCapGwh} GWh/d</span></div>` : ""}
                ${d.gasDay ? `<div class="globe-spec-line"><strong>Gas Day</strong><span>${esc(d.gasDay)}</span></div>` : ""}
              </div>
            </div>`
          : ""
      }

      ${
        selection.type === "peering-dc"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">PEERINGDB · LIVE FACILITY ARCHITECTURE</div>
              ${
                entityLoading
                  ? `<p class="globe-modal-copy">Fetching live PeeringDB power, exchange & carrier records...</p>`
                  : `<div class="globe-hover-spec-bar is-dossier">
                      ${entityDetail?.org || d.org ? `<div class="globe-spec-line"><strong>Operator</strong><span>${esc(entityDetail?.org || d.org)}</span></div>` : ""}
                      ${entityDetail?.address ? `<div class="globe-spec-line"><strong>Address</strong><span>${esc(entityDetail.address)}</span></div>` : ""}
                      ${entityDetail?.property ? `<div class="globe-spec-line"><strong>Property</strong><span>${esc(entityDetail.property)}</span></div>` : ""}
                      ${entityDetail?.diverseSubstations != null ? `<div class="globe-spec-line"><strong>Diverse Substations</strong><span>${entityDetail.diverseSubstations ? "Yes" : "Single"}</span></div>` : ""}
                      ${entityDetail?.voltageServices?.length ? `<div class="globe-spec-line"><strong>Power Voltage</strong><span>${esc(entityDetail.voltageServices.join(", "))}</span></div>` : ""}
                    </div>
                    ${
                      entityDetail?.ixs?.length
                        ? `<div class="globe-hud-section-title" style="margin-top:10px">Internet Exchanges Inside Facility (${entityDetail.ixs.length})</div>
                           <div class="globe-spec-providers">${entityDetail.ixs.map((x) => `<span>${esc(x.name)}</span>`).join("")}</div>`
                        : ""
                    }
                    ${
                      entityDetail?.carriers?.length
                        ? `<div class="globe-hud-section-title" style="margin-top:8px">Connected Carriers (${entityDetail.carriers.length})</div>
                           <div class="globe-spec-providers">${entityDetail.carriers.map((c) => `<span>${esc(c.name)}</span>`).join("")}</div>`
                        : ""
                    }
                    ${entityDetail?.notes ? `<p class="globe-modal-copy" style="margin-top:8px">${esc(entityDetail.notes)}</p>` : ""}`
              }
            </div>`
          : ""
      }

      ${
        selection.type === "tg-landing" || (selection.type === "subsea-landing" && (entityLoading || entityDetail?.cables?.length))
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">TELEGEOGRAPHY · LIVE SUBMARINE CABLES AT STATION</div>
              ${
                entityLoading
                  ? `<p class="globe-modal-copy">Loading live TeleGeography submarine cable roster...</p>`
                  : entityDetail?.cables?.length
                    ? `<div class="globe-evidence-list">${entityDetail.cables
                        .slice(0, 18)
                        .map(
                          (c) => `<button type="button" class="globe-evidence-item is-cable-btn" data-open-cable="${esc(c.id)}" data-cable-name="${esc(c.name)}">
                            <strong>${esc(c.name)}${c.capacityTbps ? ` · ${c.capacityTbps} Tbps` : ""}</strong>
                            <span>${c.isPlanned ? "Planned" : "Active"}${c.rfsYear ? ` · RFS ${c.rfsYear}` : ""}${c.landingPointsCount ? ` · ${c.landingPointsCount} landing stations` : ""}</span>
                          </button>`,
                        )
                        .join("")}</div>`
                    : `<p class="globe-modal-copy">Click any flagship subsea landing hub to inspect connected submarine cable systems.</p>`
              }
            </div>`
          : ""
      }

      ${
        selection.type === "tg-cable"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">TELEGEOGRAPHY · SUBMARINE CABLE SPECIFICATION</div>
              ${
                entityLoading
                  ? `<p class="globe-modal-copy">Loading live TeleGeography submarine cable specification...</p>`
                  : `<div class="globe-hover-spec-bar is-dossier">
                      ${entityDetail?.owners ? `<div class="globe-spec-line"><strong>Owners</strong><span>${esc(entityDetail.owners)}</span></div>` : ""}
                      ${entityDetail?.suppliers ? `<div class="globe-spec-line"><strong>Supplier</strong><span>${esc(entityDetail.suppliers)}</span></div>` : ""}
                      ${entityDetail?.length ? `<div class="globe-spec-line"><strong>Length</strong><span>${esc(entityDetail.length)}</span></div>` : ""}
                      ${entityDetail?.rfs ? `<div class="globe-spec-line"><strong>RFS</strong><span>${esc(entityDetail.rfs)}</span></div>` : ""}
                    </div>
                    ${entityDetail?.notes ? `<p class="globe-modal-copy" style="margin-top:8px">${esc(entityDetail.notes)}</p>` : ""}
                    ${
                      entityDetail?.landingPoints?.length
                        ? `<div class="globe-hud-section-title" style="margin-top:10px">Connected Landing Stations (${entityDetail.landingPoints.length})</div>
                           <div class="globe-spec-providers">${entityDetail.landingPoints.slice(0, 24).map((lp) => `<button type="button" class="globe-dock-jump" data-open-landing="${esc(lp.id)}" data-landing-name="${esc(lp.name)}">${esc(lp.name)}</button>`).join("")}</div>`
                        : ""
                    }`
              }
            </div>`
          : ""
      }

      ${
        selection.type === "infra-energy" &&
        (Number.isFinite(d.gridTotalGw) ||
          Number.isFinite(d.gridCleanPct) ||
          Number.isFinite(d.gridSpotEurMwh))
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">LIVE POWER GRID TELEMETRY (${esc(d.countryCode || "EU")})</div>
              <div class="globe-hover-spec-bar is-dossier">
                ${Number.isFinite(d.gridTotalGw) ? `<div class="globe-spec-line"><strong>Live Generation</strong><span>${d.gridTotalGw} GW</span></div>` : ""}
                ${Number.isFinite(d.gridCleanPct) ? `<div class="globe-spec-line"><strong>Zero-Carbon Share</strong><span>${d.gridCleanPct}%</span></div>` : ""}
                ${Number.isFinite(d.gridNuclearGw) && d.gridNuclearGw > 0 ? `<div class="globe-spec-line"><strong>Nuclear Output</strong><span>${d.gridNuclearGw} GW</span></div>` : ""}
                ${Number.isFinite(d.gridGasGw) && d.gridGasGw > 0 ? `<div class="globe-spec-line"><strong>Gas Generation</strong><span>${d.gridGasGw} GW</span></div>` : ""}
                ${Number.isFinite(d.gridSpotEurMwh) ? `<div class="globe-spec-line"><strong>Day-Ahead Spot</strong><span>€${d.gridSpotEurMwh} / MWh</span></div>` : ""}
              </div>
            </div>`
          : ""
      }

      ${
        selection.type === "ixp" && Number.isFinite(d.peakTbps)
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">PCH LIVE INTERNET EXCHANGE THROUGHPUT</div>
              <div class="globe-hover-spec-bar is-dossier">
                ${d.worldRank ? `<div class="globe-spec-line"><strong>Global Throughput Rank</strong><span>#${d.worldRank} worldwide</span></div>` : ""}
                <div class="globe-spec-line"><strong>Peak / Avg / Trough</strong><span>${d.peakTbps.toFixed(2)} / ${(d.avgTbps || 0).toFixed(2)} / ${(d.troughTbps || 0).toFixed(2)} Tbps</span></div>
                ${d.prefixes ? `<div class="globe-spec-line"><strong>Routed BGP Prefixes</strong><span>${d.prefixes.toLocaleString("en-US")}</span></div>` : ""}
                ${Number.isFinite(d.ipv6Pct) ? `<div class="globe-spec-line"><strong>IPv6 Traffic Share</strong><span>${d.ipv6Pct}%</span></div>` : ""}
                ${d.launchYear ? `<div class="globe-spec-line"><strong>Established</strong><span>${esc(d.launchYear)}</span></div>` : ""}
                ${d.updated ? `<div class="globe-spec-line"><strong>Last Measured</strong><span>${esc(d.updated)}</span></div>` : ""}
              </div>
            </div>`
          : ""
      }

      ${
        selection.type === "infra-cloud" &&
        (d.providers?.length || d.gpuSpec || d.ixp || d.liveIxpPeakTbps || d.liveDcCount)
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">TECHINT · Hyperscale, IXP Tbps & PeeringDB Footprint</div>
              <div class="globe-hover-spec-bar is-dossier">
                ${d.providers?.length ? `<div class="globe-spec-providers">${d.providers.map((p) => `<span>${esc(p)}</span>`).join("")}</div>` : ""}
                ${d.code ? `<div class="globe-spec-line"><strong>Region Code</strong><span>${esc(d.code)}</span></div>` : ""}
                ${d.liveIxpPeakTbps ? `<div class="globe-spec-line"><strong>Live IXP Throughput</strong><span>${d.liveIxpPeakTbps} Tbps peak (${(d.liveIxpAvgTbps || 0).toFixed(2)}T avg)</span></div>` : ""}
                ${d.liveTopIxpName ? `<div class="globe-spec-line"><strong>Lead IXP</strong><span>${esc(d.liveTopIxpName)}</span></div>` : ""}
                ${d.liveDcCount ? `<div class="globe-spec-line"><strong>PeeringDB Tier-1 DCs</strong><span>${d.liveDcCount} facilities · ${(d.liveDcNetworks || 0).toLocaleString("en-US")} networks</span></div>` : ""}
                ${d.gpuSpec ? `<div class="globe-spec-line"><strong>Compute Fabric</strong><span>${esc(d.gpuSpec)}</span></div>` : ""}
                ${d.ixp ? `<div class="globe-spec-line"><strong>Grid / Peering</strong><span>${esc(d.ixp)}</span></div>` : ""}
              </div>
            </div>`
          : ""
      }

      ${
        d.proxyQuotes?.length
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">FININT · Live Cross-Asset Market Proxies</div>
              <div class="globe-hover-proxies">
                ${d.proxyQuotes
                  .slice(0, 4)
                  .map(
                    (p) => `<button type="button" class="globe-proxy-pill" data-select-stock="${esc(p.symbol)}">
                      <span>${esc(p.label)}</span>
                      <strong>${esc(formatProxyVal(p))}</strong>
                      ${renderProxyDelta(p)}
                    </button>`,
                  )
                  .join("")}
              </div>
            </div>`
          : ""
      }

      ${
        d.summary || d.excerpt || d.headline
          ? `<p class="globe-modal-copy">${esc(d.summary || d.excerpt || d.headline)}</p>`
          : ""
      }

      ${
        d.macroMetrics?.length
          ? (() => {
              const isEuroNode =
                d.id === "frankfurt-ecb" || d.id === "eu-sanctions-brussels";
              const cb = d.centralBankProfile || null;
              const ecbPulse = isEuroNode ? overview?.macroAnalytics?.ecbPulse : null;
              const sp = overview?.macroAnalytics?.spreads || {};
              const ordered = [...d.macroMetrics].sort(
                (a, b) => Number(b.value != null) - Number(a.value != null),
              );
              const heading = isEuroNode
                ? "FININT · ECB &amp; Eurozone Sovereign Telemetry"
                : "FININT · Sovereign Macro &amp; Central Bank Telemetry";

              const stanceBanner =
                cb && (cb.realRate != null || cb.policyRate != null)
                  ? `<div class="globe-cb-stance-card">
                      <div class="globe-cb-stance-top">
                        <span>${esc(cb.shortName)} Real Policy Rate</span>
                        <span class="globe-cb-stance-pill ${stanceBadgeClass(cb.stance)}">${esc(cb.stance)}${cb.cycle && cb.cycle !== "Unknown" ? ` · ${esc(cb.cycle)}` : ""}</span>
                      </div>
                      <div class="globe-cb-stance-metrics">
                        <div>
                          <em>Real Rate</em>
                          <strong>${cb.realRate != null ? `${cb.realRate > 0 ? "+" : ""}${cb.realRate.toFixed(2)}%` : "—"}</strong>
                        </div>
                        ${
                          isEuroNode && ecbPulse?.dfr != null && ecbPulse?.mlf != null
                            ? `<div><em>ECB Corridor</em><strong>${ecbPulse.dfr.toFixed(2)}–${ecbPulse.mlf.toFixed(2)}%</strong></div>`
                            : cb.inflationGapBps != null
                              ? `<div><em>vs ${cb.targetPct.toFixed(1)}% Target</em><strong>${cb.inflationGapBps >= 0 ? "+" : ""}${cb.inflationGapBps} bp</strong></div>`
                              : ""
                        }
                        ${
                          isEuroNode && sp.fedEcbBps != null
                            ? `<div><em>Fed–ECB</em><strong>${sp.fedEcbBps >= 0 ? "+" : ""}${sp.fedEcbBps} bp</strong></div>`
                            : cb.id === "fed" && sp.fedEcbBps != null
                              ? `<div><em>Fed–ECB</em><strong>${sp.fedEcbBps >= 0 ? "+" : ""}${sp.fedEcbBps} bp</strong></div>`
                              : cb.yield10y != null
                                ? `<div><em>10Y Sovereign</em><strong>${cb.yield10y.toFixed(2)}%</strong></div>`
                                : ""
                        }
                      </div>
                    </div>`
                  : "";

              const cbMatrixCount = overview?.macroAnalytics?.centralBankMatrix?.length || 11;
              return `<div class="globe-dossier-block">
                <div class="globe-hud-section-head">
                  <div class="globe-hud-section-title">${heading}</div>
                  <button type="button" class="globe-inline-matrix-btn" data-open-directory="macro">G${cbMatrixCount} Matrix ${icon("arrowRight")}</button>
                </div>
                ${stanceBanner}
                <div class="globe-macro-strip">${ordered
                  .slice(0, 8)
                  .map((mm) => {
                    const delta = formatMacroDelta(mm);
                    const prov = shortProviderLabel(mm.provider);
                    const obsDate = observationLabel(mm.id, mm.date, formatObsDate(mm.date));
                    const spark =
                      Array.isArray(mm.points) && mm.points.length >= 4
                        ? renderSparklineSVG(mm.points.slice(-16), {
                            accent: mm.stale ? "#8b98b2" : "#f3cf74",
                            height: 18,
                            width: 118,
                            animate: false,
                          })
                        : "";
                    const inner = `<div class="globe-macro-pill-top">
                        <span>${esc(mm.label)}</span>
                        <em class="globe-macro-src">${esc(prov)}</em>
                      </div>
                      <div class="globe-macro-pill-val">
                        <strong>${esc(formatMacroVal(mm))}</strong>
                        ${delta ? `<em class="globe-macro-chg">${esc(delta)}</em>` : ""}
                      </div>
                      ${spark ? `<div class="globe-macro-mini-spark">${spark}</div>` : ""}
                      <div class="globe-macro-pill-foot">
                        <span>${obsDate ? esc(obsDate) : "Pending"}${mm.stale ? " · Stale" : ""}</span>
                        <span>${esc(mm.unit || "")}</span>
                      </div>`;
                    return mm.source
                      ? `<a class="globe-macro-pill is-link" href="${esc(mm.source)}" target="_blank" rel="noopener noreferrer" title="${esc(mm.label)} — Official ${esc(mm.provider || "Source")} (${esc(mm.date || "")})">${inner}</a>`
                      : `<div class="globe-macro-pill">${inner}</div>`;
                  })
                  .join("")}</div>
              </div>`;
            })()
          : ""
      }

      ${
        geointRefs.length
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">GEOINT / MASINT · Physical Sensor Alerts</div>
              <div class="globe-evidence-list">${geointRefs
                .map((g) =>
                  g.url
                    ? `<a class="globe-evidence-item" href="${esc(g.url)}" target="_blank" rel="noopener noreferrer">
                        <strong>${esc(g.headline || g.name)}</strong>
                        <span>${esc(g.provenance)}${g.km ? ` · ${g.km} km` : ""} ${formatRelativeTime(g.publishedAt)}</span>
                      </a>`
                    : `<div class="globe-evidence-item"><strong>${esc(g.headline || g.name)}</strong><span>${esc(g.provenance)}</span></div>`,
                )
                .join("")}</div>
            </div>`
          : ""
      }

      ${
        cyberRefs.length
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">CYBINT · US CISA Known Exploited CVEs</div>
              <div class="globe-evidence-list">${cyberRefs
                .map(
                  (c) => `<a class="globe-evidence-item" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">
                    <strong>${esc(c.cveId)} · ${esc(c.vendor)} ${esc(c.product || "")}</strong>
                    <span>${esc(c.headline.slice(0, 88))} · Added ${esc(c.dateAdded || "")}</span>
                  </a>`,
                )
                .join("")}</div>
            </div>`
          : ""
      }

      ${
        d.incidents?.length
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">CYBINT · Live Cloud Status Incidents</div>
              <div class="globe-evidence-list">${d.incidents
                .map((inc) =>
                  inc.url
                    ? `<a class="globe-evidence-item" href="${esc(inc.url)}" target="_blank" rel="noopener noreferrer">
                        <strong>${esc(inc.name)}</strong>
                        <span>${esc(inc.subType)} · ${formatRelativeTime(inc.publishedAt)}</span>
                      </a>`
                    : `<div class="globe-evidence-item"><strong>${esc(inc.name)}</strong><span>${esc(inc.subType)}</span></div>`,
                )
                .join("")}</div>
            </div>`
          : ""
      }

      ${
        headlines.length
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">OSINT · Live Dispatches & Central Banks</div>
              <div class="globe-evidence-list">${headlines
                .map((h) =>
                  h.url
                    ? `<a class="globe-evidence-item" href="${esc(h.url)}" target="_blank" rel="noopener noreferrer">
                        <strong>${esc(h.title)}</strong>
                        <span>${esc(h.publisher || h.connector || "OSINT")} ${formatRelativeTime(h.publishedAt || h.published_at)}</span>
                      </a>`
                    : `<div class="globe-evidence-item"><strong>${esc(h.title)}</strong><span>${esc(h.publisher || "OSINT")}</span></div>`,
                )
                .join("")}</div>
            </div>`
          : ""
      }

      ${
        secFilings.length
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">FININT · SEC EDGAR Filings (${esc(stockProfile.symbol)})</div>
              <div class="globe-evidence-list">${secFilings
                .map((f) =>
                  f.url
                    ? `<a class="globe-evidence-item" href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">
                        <strong>${esc(f.title)}</strong>
                        <span>SEC EDGAR · ${formatRelativeTime(f.published_at)}</span>
                      </a>`
                    : `<div class="globe-evidence-item"><strong>${esc(f.title)}</strong><span>SEC EDGAR</span></div>`,
                )
                .join("")}</div>
            </div>`
          : ""
      }

      ${
        journalRefs.length
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">HUMINT · Reentry Journal</div>
              <div class="globe-evidence-list">${journalRefs
                .map(
                  (j) => `<a class="globe-evidence-item" href="${authenticated ? `#/journal?article=${encodeURIComponent(j.slug)}` : `/journal/${encodeURIComponent(j.slug)}`}">
                    <strong>${esc(j.title)}</strong>
                    <span>Verified Edition · ${esc(j.author || "RNT")}</span>
                  </a>`,
                )
                .join("")}</div>
            </div>`
          : ""
      }

      ${
        capitolRefs.length
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">FININT · US Capitol Disclosures</div>
              <div class="globe-evidence-list">${capitolRefs
                .map(
                  (f) => `<div class="globe-evidence-item">
                    <strong>${esc(f.member || "Lawmaker")}${f.symbol ? ` · ${esc(f.symbol)}` : ""}</strong>
                    <span>${esc(f.side || "")} ${esc(f.amount || "")} ${esc(f.date || "")}</span>
                  </div>`,
                )
                .join("")}</div>
            </div>`
          : ""
      }

      ${
        uniqueChips.length
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">Linked Stocks (Focus or Compare)</div>
              <div class="globe-stock-chips">${uniqueChips
                .map(
                  (sym) =>
                    `<button type="button" class="globe-stock-chip" data-select-stock="${esc(sym)}" data-preview-stock="${esc(sym)}">${esc(sym)}</button>`,
                )
                .join("")}</div>
            </div>`
          : ""
      }

      ${
        selection.type === "satellite" || selection.type === "starlink"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">${selection.type === "starlink" ? "STARLINK ORBITAL TELEMETRY & TRACE" : "ORBITAL TELEMETRY & SENSOR SUITE"}</div>
              <div class="globe-spec-lines">
                <div class="globe-spec-line"><strong>NORAD Catalog ID</strong><span>${esc(String(d.noradId || "—"))}${d.objectId ? ` · COSPAR ${esc(d.objectId)}` : ""}</span></div>
                <div class="globe-spec-line"><strong>Operator</strong><span>${esc(d.agency || "Public Agency")}</span></div>
                ${
                  selection.type === "starlink"
                    ? `<div class="globe-spec-line"><strong>Orbital Shell</strong><span>${esc(d.shellFullLabel || d.shellLabel || "LEO")} · ${Number.isFinite(d.incDeg) ? `${d.incDeg.toFixed(2)}° inc` : "LEO"}${Number.isFinite(d.periodMin) ? ` · ${d.periodMin}m period` : ""}</span></div>
                       <div class="globe-spec-line"><strong>Fleet Status</strong><span>${d.isDtc ? "Direct-to-Cell (LTE/5G)" : d.isRaising ? "Orbit Raising / Launch Train" : d.isOperational ? "Operational Broadband" : "Tracked Active"}${starlinkTelemetry?.focusedTrainCount ? ` · ${starlinkTelemetry.focusedTrainCount} launch siblings (${esc(starlinkTelemetry.focusedLaunchGroup || d.launchGroup || "")})` : ""}</span></div>`
                    : ""
                }
                <div class="globe-spec-line"><strong>Payload</strong><span>${esc(d.sensor || "Earth Observation")}</span></div>
                <div class="globe-spec-line"><strong>Cadence</strong><span>${esc(d.cadence || "Live")}</span></div>
                <div class="globe-spec-line"><strong>Solar Illumination</strong><span>${esc(d.sunlight?.label || "Daylight")} (${Number.isFinite(d.sunlight?.solarElevDeg) ? `${d.sunlight.solarElevDeg}°` : "—"})</span></div>
                ${
                  d.nextTransition?.label
                    ? `<div class="globe-spec-line"><strong>Orbital Transition</strong><span>${esc(d.nextTransition.label)}</span></div>`
                    : ""
                }
                <div class="globe-spec-line"><strong>Footprint Radius</strong><span>${Number.isFinite(d.footprintRadiusKm) ? `${d.footprintRadiusKm.toLocaleString("en-US")} km${selection.type === "starlink" ? " (25° mask)" : ""}` : "—"}</span></div>
                ${
                  selection.type === "starlink" && (starlinkTelemetry?.sourceLabel || d.epoch)
                    ? `<div class="globe-spec-line"><strong>Ephemeris Feed</strong><span>${esc(starlinkTelemetry?.sourceLabel || "CelesTrak SupGP")}${d.epoch ? ` · ${esc(String(d.epoch).slice(0, 16).replace("T", " "))}Z` : ""}</span></div>`
                    : ""
                }
              </div>
              ${
                selection.type === "starlink" && d.nearestGateways?.length
                  ? `<div class="globe-sat-next-list">
                      <div class="globe-sat-next-title">NEAREST KA-BAND GATEWAYS / POPS IN HORIZON</div>
                      ${d.nearestGateways
                        .slice(0, 3)
                        .map(
                          (gw) => `<button type="button" class="globe-sat-next-row is-btn is-orbit" data-starlink-gateway="${esc(gw.id)}" title="Show Gateways overlay & trace overhead beams at ${esc(gw.name)}">
                            <strong>${esc(gw.shortName)}</strong>
                            <span>${gw.kind === "pop" ? "Backbone PoP" : "Ka-Band Gateway"} · ${esc(gw.authority)}</span>
                            <em>${gw.distanceKm} km</em>
                          </button>`,
                        )
                        .join("")}
                    </div>`
                  : ""
              }
              <div class="globe-sat-dossier-actions">
                <button type="button" class="globe-cta-btn ${followSatId === (d.id || selection.id) ? "is-sat-following" : "is-light"}" data-sat-follow="${esc(d.id || selection.id)}">${followSatId === (d.id || selection.id) ? `Following ${esc(d.shortName || selection.name)} · Release` : `Lock Camera to ${esc(d.shortName || selection.name)}`}</button>
              </div>
            </div>`
          : ""
      }

      ${
        selection.type === "starlink-gateway"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">STARLINK GROUND INFRASTRUCTURE · ${d.kind === "pop" ? "BACKBONE POP" : "KA-BAND GATEWAY"}</div>
              <div class="globe-spec-lines">
                <div class="globe-spec-line"><strong>Region / Country</strong><span>${esc(d.region || "Global")} · ${esc(d.country || "—")}</span></div>
                <div class="globe-spec-line"><strong>Documentation</strong><span>${esc(d.authority || "Curated Registry")}</span></div>
                ${d.notes ? `<div class="globe-spec-line is-wrap"><strong>Infrastructure Role</strong><span>${esc(d.notes)}</span></div>` : ""}
              </div>
            </div>`
          : ""
      }

      ${
        starlinkCoverage &&
        selection.type !== "satellite" &&
        selection.type !== "starlink"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">STARLINK LIVE OVERHEAD COVERAGE (≥ 25° EL)</div>
              <div class="globe-spec-lines">
                <div class="globe-spec-line"><strong>Overhead Satellites</strong><span>${starlinkCoverage.totalOverhead} active beams${starlinkCoverage.dtcOverhead ? ` · ${starlinkCoverage.dtcOverhead} Direct-to-Cell` : ""}</span></div>
                ${
                  Number.isFinite(starlinkCoverage.bestElevDeg)
                    ? `<div class="globe-spec-line"><strong>Primary Link</strong><span>${esc(starlinkCoverage.links?.[0]?.name || "Starlink")} · ${starlinkCoverage.bestElevDeg}° el · ${starlinkCoverage.links?.[0]?.slantKm || "—"} km slant</span></div>`
                    : ""
                }
                ${(() => {
                  if (selection.type === "starlink-gateway") return "";
                  const nearGw = findNearestStarlinkGateways(lat, lon, 2400, 1)[0];
                  return nearGw
                    ? `<div class="globe-spec-line"><strong>Nearest Gateway</strong><span>${esc(nearGw.shortName)} (${nearGw.distanceKm} km · ${esc(nearGw.authority)})</span></div>`
                    : "";
                })()}
              </div>
              ${
                starlinkCoverage.links?.length
                  ? `<div class="globe-sat-next-list">
                      <div class="globe-sat-next-title">ACTIVE OVERHEAD BEAMS (${starlinkCoverage.links.length} PLOTTED)</div>
                      ${starlinkCoverage.links
                        .slice(0, 6)
                        .map(
                          (lk) => `<button type="button" class="globe-sat-next-row is-btn is-orbit" data-starlink-jump="${esc(lk.id)}" data-hover-marker="${esc(lk.id)}" title="Trace full orbit, launch train & footprint for ${esc(lk.name)}">
                            <strong>${esc(lk.name)}${lk.isDtc ? " · DTC" : ""}</strong>
                            <span>${esc(lk.shellLabel)} · ${lk.slantKm} km slant</span>
                            <em>${lk.elevDeg}° el</em>
                          </button>`,
                        )
                        .join("")}
                    </div>`
                  : `<p class="globe-hud-sub" style="margin-top:6px">No Starlink satellites currently above 25° elevation within the active shell filter.</p>`
              }
            </div>`
          : ""
      }

      ${
        selection.type === "firms-thermal"
          ? `<div class="globe-dossier-block">
              <div class="globe-hud-section-title">NASA FIRMS VIIRS 375m THERMAL SIGNATURE</div>
              <div class="globe-spec-lines">
                <div class="globe-spec-line"><strong>Region</strong><span>${esc(d.region || "Global")}</span></div>
                <div class="globe-spec-line"><strong>Cumulative FRP</strong><span>${esc(String(d.totalFrp ?? d.maxFrp ?? "—"))} MW (${d.highConfCount || 0} high-conf)</span></div>
                <div class="globe-spec-line"><strong>Latest Overpass</strong><span>${esc(d.latestUtc || "Last 24h")} UTC</span></div>
                ${
                  d.nearHub
                    ? `<div class="globe-spec-line"><strong>Correlated Hub</strong><span>${esc(d.nearHub.name)} (${esc(d.nearHub.category)}, ${d.nearHub.km} km)</span></div>`
                    : ""
                }
              </div>
              ${
                d.nearHub?.symbols?.length
                  ? `<div class="globe-stock-chips" style="margin-top:8px">
                      ${d.nearHub.symbols
                        .slice(0, 5)
                        .map(
                          (sym) =>
                            `<button type="button" class="globe-stock-chip" data-select-stock="${esc(sym)}">${esc(sym)}</button>`,
                        )
                        .join("")}
                    </div>`
                  : ""
              }
            </div>`
          : ""
      }

      ${
        selection.type !== "satellite" &&
        selection.type !== "starlink" &&
        Number.isFinite(lat) &&
        Number.isFinite(lon)
          ? `<div class="globe-dossier-block globe-sat-pass-block">
              <div class="globe-sat-pass-head">
                <div class="globe-hud-section-title" style="margin:0">ORBITAL GEOINT · 10M OPTICAL & SAR PASSES</div>
                <div class="globe-sat-pass-head-actions">
                  ${
                    satPassesDetail?.optical?.bbox || satPassesDetail?.sar?.bbox
                      ? `<span class="globe-sat-swath-badge">${satPassesDetail?.optical?.bbox && satPassesDetail?.sar?.bbox ? "Optical + SAR Swaths" : "3D Swath Plotted"}</span>`
                      : ""
                  }
                  ${
                    !satPassesLoading
                      ? `<button type="button" class="${satPassesDetail ? "globe-sat-rescan-btn" : "globe-sat-pass-btn"}" data-load-sat-passes="${lat.toFixed(3)},${lon.toFixed(3)}" title="Query latest Copernicus Sentinel-2 10m Optical & Sentinel-1 SAR passes">${satPassesDetail ? icon("refresh") : "Inspect Latest Pass"}</button>`
                      : ""
                  }
                </div>
              </div>
              ${
                satPassesLoading
                  ? `<p class="globe-hud-sub" style="margin-top:6px">Querying Element 84 Copernicus STAC (Sentinel-2 10m + Sentinel-1 SAR) & SGP4 next passes…</p>`
                  : satPassesDetail
                    ? `${
                        satPassesDetail.optical || satPassesDetail.sar
                          ? `<div class="globe-sat-pass-grid">
                              ${[satPassesDetail.optical, satPassesDetail.sar]
                                .filter(Boolean)
                                .map((sc) => {
                                  const dtLabel = sc.datetime
                                    ? `${sc.datetime.slice(0, 16).replace("T", " ")}Z`
                                    : "Recent";
                                  if (sc.previewUrl) {
                                    const fullUrl = sc.fullPreviewUrl || sc.previewUrl;
                                    const lbTitle = `${sc.platform} · ${sc.kind === "sar" ? "10m SAR" : "10m Optical"}`;
                                    const lbSub = [
                                      dtLabel,
                                      Number.isFinite(sc.cloudCoverPct) ? `${sc.cloudCoverPct}% cloud` : "",
                                      sc.mgrsTile ? `MGRS ${sc.mgrsTile}` : "",
                                      Number.isFinite(sc.sunElevationDeg) ? `Sun ${sc.sunElevationDeg}°` : "",
                                    ]
                                      .filter(Boolean)
                                      .join(" · ");
                                    return `<div class="globe-sat-scene-card">
                                      <button type="button" class="globe-sat-scene-zoom" data-sat-lightbox="${esc(fullUrl)}" data-sat-lightbox-title="${esc(lbTitle)}" data-sat-lightbox-sub="${esc(lbSub)}" title="Inspect full 1080px 10m Sentinel scene">
                                        <img class="globe-sat-scene-thumb" src="${esc(sc.previewUrl)}" alt="${esc(lbTitle)} preview" loading="lazy" />
                                        <span class="globe-sat-zoom-badge">1080px ⤢</span>
                                      </button>
                                      <div class="globe-sat-scene-meta">
                                        <strong>${esc(sc.platform)} · ${sc.kind === "sar" ? "All-Weather SAR" : "10m Optical"}</strong>
                                        <span>${esc(dtLabel)}${Number.isFinite(sc.cloudCoverPct) ? ` · ${sc.cloudCoverPct}% cld` : ""}${sc.mgrsTile ? ` · ${esc(sc.mgrsTile)}` : ""}</span>
                                      </div>
                                    </div>`;
                                  }
                                  return `<div class="globe-sat-scene-card is-sar-card">
                                    <div class="globe-sat-radar-card">
                                      <svg class="globe-sat-radar-svg" viewBox="0 0 120 90" aria-hidden="true">
                                        <circle cx="60" cy="45" r="34" fill="none" stroke="rgba(255,157,66,0.22)" stroke-width="1"/>
                                        <circle cx="60" cy="45" r="22" fill="none" stroke="rgba(255,157,66,0.34)" stroke-width="1" stroke-dasharray="3,3"/>
                                        <circle cx="60" cy="45" r="10" fill="none" stroke="rgba(255,157,66,0.48)" stroke-width="1"/>
                                        <line x1="20" y1="45" x2="100" y2="45" stroke="rgba(255,157,66,0.18)" stroke-width="1"/>
                                        <line x1="60" y1="8" x2="60" y2="82" stroke="rgba(255,157,66,0.18)" stroke-width="1"/>
                                        <path d="M60 45 L88 24 A34 34 0 0 1 94 45 Z" fill="rgba(255,157,66,0.18)"/>
                                        <circle cx="60" cy="45" r="2.4" fill="#ffb15c"/>
                                      </svg>
                                      <span class="globe-sat-radar-kicker">C-BAND SAR · CLOUD-PIERCING</span>
                                      <div class="globe-sat-radar-chips">
                                        ${sc.polarizations?.length ? `<em>${esc(sc.polarizations.join("+"))}</em>` : "<em>VV+VH</em>"}
                                        ${sc.instrumentMode ? `<em>${esc(sc.instrumentMode)}</em>` : ""}
                                        ${sc.orbitState ? `<em>${esc(/^asc/i.test(sc.orbitState) ? "ASC" : /^desc/i.test(sc.orbitState) ? "DESC" : sc.orbitState.slice(0, 4).toUpperCase())}</em>` : ""}
                                        ${sc.relativeOrbit ? `<em>ORB #${esc(String(sc.relativeOrbit))}</em>` : ""}
                                      </div>
                                    </div>
                                    <div class="globe-sat-scene-meta">
                                      <strong>${esc(sc.platform)} · All-Weather SAR</strong>
                                      <span>${esc(dtLabel)}${sc.orbitState ? ` · ${esc(sc.orbitState)}` : ""}</span>
                                    </div>
                                  </div>`;
                                })
                                .join("")}
                            </div>`
                          : `<p class="globe-hud-sub" style="margin-top:6px">No Sentinel-1/2 scenes indexed within 24 days for this open-ocean coordinate.</p>`
                      }
                      ${
                        satPassesDetail.nextOverpasses?.length
                          ? `<div class="globe-sat-next-list">
                              <div class="globe-sat-next-title">NEXT ORBITAL OVERPASSES</div>
                              ${satPassesDetail.nextOverpasses
                                .slice(0, 4)
                                .map((p) =>
                                  p.id
                                    ? `<button type="button" class="globe-sat-next-row is-btn is-orbit" data-sat-jump="${esc(p.id)}" data-hover-marker="${esc(p.id)}" title="Preview 3D orbit & fly to ${esc(p.name || p.shortName)}">
                                        <strong>${esc(p.shortName || p.name)}</strong>
                                        <span>${esc(p.resolution || p.sensor)} · ${p.isDaylight ? "Day" : "Night"} · ${p.maxElevDeg}° el</span>
                                        <em>in ${esc(formatPassEta(p.etaMin))}</em>
                                      </button>`
                                    : `<div class="globe-sat-next-row">
                                        <strong>${esc(p.shortName || p.name)}</strong>
                                        <span>${esc(p.resolution || p.sensor)} · ${p.isDaylight ? "Day" : "Night"} · ${p.maxElevDeg}° el</span>
                                        <em>in ${esc(formatPassEta(p.etaMin))}</em>
                                      </div>`,
                                )
                                .join("")}
                            </div>`
                          : ""
                      }
                      ${
                        satPassesDetail.nearbyThermal?.length
                          ? `<div class="globe-sat-next-list">
                              <div class="globe-sat-next-title">PROXIMATE FIRMS 375M THERMAL (${satPassesDetail.nearbyThermal.length})</div>
                              ${satPassesDetail.nearbyThermal
                                .slice(0, 3)
                                .map(
                                  (t) => `<button type="button" class="globe-sat-next-row is-btn" data-sat-open-thermal="${esc(t.id)}" title="Fly to FIRMS thermal cluster & inspect 10m pass">
                                    <strong>${t.maxFrp} MW · ${t.count} hits</strong>
                                    <span>${t.distanceKm} km away · ${esc(t.latestUtc || "24h")}Z</span>
                                    <em>${esc(t.severity.toUpperCase())}</em>
                                  </button>`,
                                )
                                .join("")}
                            </div>`
                          : ""
                      }`
                    : `<p class="globe-hud-sub" style="margin-top:4px">On-demand Copernicus 10m optical & cloud-penetrating radar scenes + SGP4 overpass predictions.</p>`
              }
            </div>`
          : ""
      }

      <div class="globe-modal-actions">
        ${stockProfile ? `<button type="button" class="globe-cta-secondary" data-open-dossier>Back to ${esc(stockProfile.symbol)} dossier</button>` : ""}
        ${
          selection.type === "journal" && d.slug
            ? `<a class="globe-cta-btn is-light" href="${authenticated ? `#/journal?article=${encodeURIComponent(d.slug)}` : `/journal/${encodeURIComponent(d.slug)}`}">Open Journal Edition</a>`
            : entityDetail?.sourceUrl || d.url
              ? `<a class="globe-cta-btn is-light" href="${esc(entityDetail?.sourceUrl || d.url)}" target="_blank" rel="noopener noreferrer">Open Primary Source (${esc(d.provenance || (entityDetail?.kind === "vessel" ? "VesselFinder" : entityDetail?.kind === "dc" ? "PeeringDB" : entityDetail?.kind ? "TeleGeography" : "External"))})</a>`
              : ""
        }
        ${
          authenticated && stockProfile
            ? `<a class="globe-cta-secondary" href="#/explore?symbol=${encodeURIComponent(stockProfile.symbol)}">Open ${esc(stockProfile.symbol)} in Research</a>`
            : ""
        }
        ${
          authenticated && isAuthor
            ? `<button type="button" class="globe-cta-secondary" data-draft-in-studio="selection">Draft in Studio</button>`
            : ""
        }
      </div>
    </div>
  </aside>`;
}

// ── Unified Search Dropdown (Portfolio + Any Global Asset + Nodes + Corridors) ──

export function renderSearchDropdown({
  open,
  query,
  results,
  trackedStocks = [],
  portfolioHoldings = [],
  comparing = false,
  activeSymbols = [],
  animate = true,
}) {
  if (!open) return "";
  const stocks = results?.stocks || [];
  const nodes = results?.nodes || [];
  const corridors = results?.corridors || [];

  const featuredStocks = [
    ...portfolioHoldings.slice(0, 5).map((h) => ({
      symbol: h.symbol,
      name: h.name,
      title: h.symbol,
      subtitle: `${h.name} · ${h.weightPct}% of portfolio`,
      inPortfolio: true,
    })),
    ...trackedStocks
      .filter((t) => !portfolioHoldings.some((p) => p.symbol === t.symbol))
      .slice(0, 3)
      .map((s) => ({
        symbol: s.symbol,
        name: s.name,
        title: s.symbol,
        subtitle: `${s.name} · Tracked`,
        tracked: true,
      })),
    ...["NVDA", "AAPL", "XOM", "RHM.DE", "TSM", "MSFT", "ASML"]
      .filter(
        (sym) =>
          !portfolioHoldings.some((p) => p.symbol === sym) &&
          !trackedStocks.some((t) => t.symbol === sym),
      )
      .slice(0, 4)
      .map((sym) => ({
        symbol: sym,
        title: sym,
        subtitle: "Search any global ticker",
        tracked: false,
      })),
  ];

  const trimmed = query.trim();
  const upperTicker = !comparing&&vesselQuery(trimmed)?"":globeSymbol(trimmed);
  const stockList = rankGlobeStocks(trimmed, trimmed ? stocks : featuredStocks)
    .filter((s) => !comparing || !activeSymbols.includes(s.symbol)).slice(0, 7);
  if (upperTicker && !stockList.some((s) => s.symbol === upperTicker)) {
    const literal = { symbol: upperTicker, title: upperTicker, subtitle: "Look up symbol" };
    if (!comparing || !activeSymbols.includes(upperTicker)) {
      if (stockList.length === 7) stockList.pop();
      if (upperTicker.length === 1) stockList.unshift(literal);
      else stockList.push(literal);
    }
  }

  return `<div class="globe-search-dropdown${animate ? "" : " is-static"}" id="globe-search-list" role="listbox" aria-label="Search results">
    <div class="globe-search-list">
      ${
        stockList.length
          ? `<div class="globe-search-group-label">${comparing ? "Compare with " + esc(activeSymbols.join(" + ")) : "Assets · Portfolio & global markets"}</div>
             ${stockList
               .slice(0, 7)
               .map((s) => {
                 const isPf =
                   s.inPortfolio ||
                   portfolioHoldings.some((p) => p.symbol === s.symbol);
                 return `<div class="globe-search-row-wrap">
                   <button type="button" class="globe-search-row" data-select-stock="${esc(s.symbol)}" data-stock-name="${esc(s.name)}">
                     <div><strong>${esc(s.title)}</strong><span>${esc(s.subtitle)}</span></div>
                     <span class="globe-int-pill ${isPf ? "is-humint" : s.tracked ? "is-cybint" : "is-finint"}">${isPf ? "PORTFOLIO" : s.tracked ? "TRACKED" : "GLOBAL"}</span>
                   </button>
                   ${activeSymbols.includes(s.symbol) || activeSymbols.length >= 3 ? "" :
                     `<button type="button" class="globe-search-cmp" data-add-compare="${esc(s.symbol)}" data-stock-name="${esc(s.name)}" title="Pin ${esc(s.symbol)} to Compare">${icon("plus")}</button>`}
                 </div>`;
               })
               .join("")}`
          : ""
      }
      ${
        nodes.length
          ? `<div class="globe-search-group-label">Global Flashpoints, Chokepoints & Hubs</div>
             ${nodes
               .slice(0, 6)
               .map((n) => {
                 const im = intMeta(n.intType || "OSINT", n.status);
                 return `<button type="button" class="globe-search-row" data-focus-marker="${esc(n.id)}">
                   <div><strong>${esc(n.title)}</strong><span>${esc(n.subtitle)}</span></div>
                   <span class="globe-int-pill ${im.cls}">${esc(im.label)}</span>
                 </button>`;
               })
               .join("")}`
          : ""
      }
      ${
        corridors.length
          ? `<div class="globe-search-group-label">Maritime, Energy & Subsea Corridors</div>
             ${corridors
               .slice(0, 4)
               .map(
                 (c) => `<button type="button" class="globe-search-row" data-focus-corridor="${esc(c.id)}">
                   <div><strong>${esc(c.title)}</strong><span>${esc(c.subtitle)}</span></div>
                   <span class="globe-int-pill is-osint">CORRIDOR</span>
                 </button>`,
               )
               .join("")}`
          : ""
      }
      ${
        !stockList.length && !nodes.length && !corridors.length
          ? `<div class="globe-search-empty">No matching stocks, signals, or regions.</div>`
          : ""
      }
    </div>
  </div>`;
}

// ── Whisper-Quiet Bottom-Right Provenance Ledger ─────────────────────────────

export function renderFeedLedger({
  feeds = {},
  totalSignals = 0,
  wireCount = 0,
  refreshedAt = null,
  refreshing = false,
  scopeLabel = "",
}) {
  const entries = [
    ["ECB", feeds.ecb],
    ["BIS", feeds.bis],
    ["US", feeds.usMacro],
    ["FRED", feeds.fred],
    ["CB", feeds.centralBanks],
    ["POL", feeds.policy],
    ["MAR", feeds.maritimeEnergy],
    ["USGS", feeds.usgs],
    ["NASA", feeds.nasa],
    ["NOAA", feeds.spaceWeather],
    ["CISA", feeds.cisa],
    ["CLD", feeds.infraCyber],
    ["PCH", feeds.peering],
    ["TG", feeds.subsea],
    ["IMF", feeds.chokepoints],
    ["AIS", feeds.ais],
    ["GIE", feeds.euGas],
    ["GRID", feeds.powerGrids],
    ["SEC", feeds.sec8k],
    ["OSINT", feeds.osint],
    ["CONF", feeds.conflicts],
    ["CAL", feeds.macroCalendar],
    ["WX", feeds.weather],
    ["SAT", feeds.satellites],
  ];
  const updated = refreshedAt ? formatRelativeTime(refreshedAt) : "Time unknown";
  const countLine = scopeLabel
    ? `<strong>${esc(scopeLabel)}</strong> · ${totalSignals} relevant node${totalSignals === 1 ? "" : "s"} · ${esc(updated)}`
    : `<strong>${totalSignals}</strong> live signals${wireCount ? ` · ${wireCount} wires` : ""} · ${esc(updated)}`;
  return `<div class="globe-feed-ledger" aria-label="Live intelligence feed status">
    <div class="globe-ledger-top">
      <span class="globe-ledger-count">${countLine}</span>
      <button type="button" class="globe-ledger-refresh ${refreshing ? "is-spinning" : ""}" data-refresh-feeds title="Refresh all intelligence feeds" aria-label="Refresh all intelligence feeds">${icon("refresh")}</button>
    </div>
    <div class="globe-ledger-dots">
      ${entries
        .map(
          ([label, st]) =>
            `<span class="globe-ledger-item ${st === "live" ? "is-live" : ["ready","warming","cached","partial"].includes(st) ? "is-ready" : "is-off"}" title="${esc(label)}: ${esc(st || "offline")}"><i></i>${esc(label)}</span>`,
        )
        .join("")}
    </div>
  </div>`;
}

// ── Real Historical 90-Day SQLite Timeline Scrubber ──────────────────────────

export function renderTimelineScrubber({
  open = false,
  days = 30,
  buckets = [],
  scrubPct = 100,
  cutoffDateLabel = "Live Now",
  matchedCount = 0,
  totalArchived = 0,
}) {
  if (!open) return "";
  const maxCount = Math.max(1, ...buckets.map((b) => b.count || 0));
  return `<div class="globe-timeline-bar" role="region" aria-label="Historical Multi-INT event timeline scrubber">
    <div class="globe-timeline-head">
      <span class="globe-timeline-title">Event archive · <strong>${esc(cutoffDateLabel)}</strong></span>
      <span class="globe-timeline-meta">${matchedCount} signals shown · ${totalArchived} archived (${days}D window)</span>
      <div class="globe-timeline-days">
        ${[7, 30, 90]
          .map(
            (d) =>
              `<button type="button" class="${days === d ? "is-active" : ""}" data-history-days="${d}">${d}D</button>`,
          )
          .join("")}
        <button type="button" data-close-timeline aria-label="Close timeline">${icon("close")}</button>
      </div>
    </div>
    <div class="globe-timeline-meta">Events only · latest 300 through the cutoff. Other layers keep their own clocks.</div>
    <div class="globe-timeline-bars" aria-hidden="true">
      ${
        buckets.length
          ? buckets
              .slice(-(days+1))
              .map((b) => {
                const h = b.count ? Math.max(5, Math.round((b.count / maxCount) * 100)) : 0;
                return `<span class="${b.critical ? "is-crit" : ""}" style="height:${h}%" title="${esc(b.date)}: ${b.count} signals"></span>`;
              })
              .join("")
          : ""
      }
    </div>
    <input type="range" class="globe-timeline-range" id="globe-timeline-range" min="0" max="100" value="${scrubPct}" aria-label="Scrub historical Multi-INT timeline" />
  </div>`;
}

// ── Novel Holographic Flagship Layer Telemetry Docks ─────────────────────────
// Surfaces live primary-source telemetry for Subsea Fiber, Energy/LNG/Pipelines,
// and Cloud & Gigawatt AI Superclusters right above the bottom command bar.

const PROVIDER_MATRIX_SPEC = [
  ["aws", "AWS"],
  ["gcp", "GCP"],
  ["azure", "AZURE"],
  ["cloudflare", "CF"],
  ["github", "GH"],
  ["openai", "OPENAI"],
  ["anthropic", "CLAUDE"],
  ["vercel", "VERCEL"],
];

function formatTbpsShort(v) {
  if (!Number.isFinite(v) || v <= 0) return "";
  if (v >= 10) return `${v.toFixed(1)}T`;
  if (v >= 1) return `${v.toFixed(2)}T`;
  return `${Math.round(v * 1000)}G`;
}

function buildRefineryQuickRail(overview) {
  const list = (overview?.refineries || []).filter((r) => r.flagship);
  if (!list.length) return [];
  const topOil = list.filter((r) => r.category === "oil").slice(0, 6);
  const topGas = list.filter((r) => r.category === "gas").slice(0, 4);
  const topRee = list.filter((r) => r.category === "ree").slice(0, 4);
  const topMet = list.filter((r) => r.category === "metals").slice(0, 4);
  return [...topOil, ...topRee, ...topGas, ...topMet].map((r) => ({
    attr: `data-focus-marker="${esc(r.id)}"`,
    label: r.shortName || r.name.slice(0, 15),
    metric:
      r.category === "ree"
        ? "REE"
        : r.category === "metals"
          ? "Metal"
          : r.category === "gas"
            ? "Gas/LNG"
            : "Oil",
    alert: r.category === "ree",
  }));
}

function buildVesselQuickRail(overview) {
  const list = [...(overview?.vessels || [])];
  if (!list.length) return [];
  return list.slice(0, 18).map((v) => ({
    attr: `data-open-vessel="${esc(v.mmsi)}" data-vessel-name="${esc(v.name)}"`,
    label: v.name.slice(0, 16),
    metric: v.vesselClass === "tanker" && v.draught ? `${v.draught}m`
      : Number.isFinite(v.sog) ? `${v.vesselClass === "lng" ? "LNG? " : ""}${v.sog}kt` : "—",
    alert: v.vesselClass === "lng" || (v.vesselClass === "tanker" && v.draught >= 12),
  }));
}

function buildChokepointQuickRail(overview) {
  const cps = [...(overview?.maritimeChokepoints || [])];
  if (!cps.length) return [];
  // Prioritize major disrupted straits first, then busiest global straits by daily AIS transits
  const disrupted = cps
    .filter((c) => Number.isFinite(c.deltaVsBaselinePct) && c.deltaVsBaselinePct <= -20)
    .sort((a, b) => a.deltaVsBaselinePct - b.deltaVsBaselinePct)
    .slice(0, 3);
  const seen = new Set(disrupted.map((c) => c.id));
  const busiest = cps
    .filter((c) => !seen.has(c.id))
    .sort((a, b) => (b.avg7dTotal || b.annualTotal / 365 || 0) - (a.avg7dTotal || a.annualTotal / 365 || 0));
  return [...disrupted, ...busiest].slice(0, 16).map((c) => ({
    attr: `data-focus-marker="${esc(c.canonicalNodeId || c.id)}"`,
    label: c.shortName || c.name,
    metric:
      Number.isFinite(c.deltaVsBaselinePct) && c.deltaVsBaselinePct <= -20
        ? `${c.deltaVsBaselinePct}%`
        : Number.isFinite(c.avg7dTotal) && c.avg7dTotal > 0
          ? `${c.avg7dTotal}/d`
          : "",
    alert: Number.isFinite(c.deltaVsBaselinePct) && c.deltaVsBaselinePct <= -20,
  }));
}

function buildCloudQuickRail(overview) {
  const hubs = [...(overview?.cloudRegions || [])]
    .sort((a, b) => (b.powerGw || 0) - (a.powerGw || 0))
    .slice(0, 9)
    .map((r) => ({
      attr: `data-focus-marker="${esc(r.id)}"`,
      label: r.shortName || r.name,
      metric: Number.isFinite(r.powerGw)
        ? r.powerGw >= 1
          ? `${r.powerGw.toFixed(1)}GW`
          : `${Math.round(r.powerGw * 1000)}MW`
        : "",
    }));
  const ixps = [...(overview?.topIxps || [])]
    .sort((a, b) => (b.peakTbps || 0) - (a.peakTbps || 0))
    .slice(0, 5)
    .map((ix) => ({
      attr: `data-focus-marker="${esc(ix.id)}"`,
      label: (ix.shortName || ix.name).split(/\s+/)[0],
      metric: formatTbpsShort(ix.peakTbps),
    }));
  const dcs = [...(overview?.dcFacilities || [])]
    .sort((a, b) => (b.nets || 0) - (a.nets || 0))
    .slice(0, 3)
    .map((dc) => ({
      attr: `data-focus-marker="${esc(dc.id)}"`,
      label: (dc.name || "").split(" - ")[0].slice(0, 15),
      metric: dc.nets ? `${dc.nets} ASNs` : "",
    }));
  return [...hubs, ...ixps, ...dcs];
}

function buildEnergyQuickRail(overview) {
  const hubs = (overview?.energyTerminals || []).slice(0, 6).map((t) => ({
    attr: `data-focus-marker="${esc(t.id)}"`,
    label: t.shortName || t.name,
    metric: Number.isFinite(t.gridTotalGw)
      ? `${t.gridTotalGw.toFixed(0)}GW`
      : t.role === "nuclear"
        ? "Nuclear"
        : t.role === "export"
          ? "LNG Exp"
          : t.role === "import"
            ? "LNG Imp"
            : "Oil",
  }));
  const pipes = (overview?.pipelines || [])
    .slice(0, 5)
    .map((p) => ({
      attr: `data-focus-marker="${esc(p.id)}"`,
      label: p.shortName || p.name.slice(0, 16),
      metric:
        p.commodity === "power"
          ? "HVDC"
          : p.commodity === "oil"
            ? "Oil"
            : "Gas",
    }));
  const lng = [...(overview?.gieLngTerminals || [])]
    .sort((a, b) => (b.sendOutGwh || 0) - (a.sendOutGwh || 0))
    .slice(0, 5)
    .map((t) => ({
      attr: `data-focus-marker="${esc(t.id)}"`,
      label: t.name.slice(0, 14),
      metric: Number.isFinite(t.sendOutGwh) ? `${Math.round(t.sendOutGwh)}GWh` : t.countryCode || "LNG",
    }));
  return [...hubs, ...pipes, ...lng];
}

function dedupeSubseaCables(cables = []) {
  const byKey = new Map();
  for (const c of cables) {
    const key = String(c.name || c.slug || String(c.id || "").replace(/^tg:/, ""))
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
    if (!key) continue;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, c);
      continue;
    }
    const prevScore =
      (Number.isFinite(prev.capacityTbps) ? 4 : 0) +
      (prev.owners ? 2 : 0) +
      (prev.lengthKm ? 1 : 0);
    const nextScore =
      (Number.isFinite(c.capacityTbps) ? 4 : 0) +
      (c.owners ? 2 : 0) +
      (c.lengthKm ? 1 : 0);
    if (nextScore > prevScore) byKey.set(key, c);
  }
  return [...byKey.values()];
}

function buildSubseaQuickRail(overview) {
  const cables = dedupeSubseaCables(overview?.subseaCables || [])
    .filter((c) => Number.isFinite(c.capacityTbps) && c.capacityTbps > 0)
    .sort((a, b) => (b.capacityTbps || 0) - (a.capacityTbps || 0))
    .slice(0, 8)
    .map((c) => {
      const slug = c.slug || String(c.id || "").replace(/^tg:/, "");
      return {
        attr: `data-open-cable="${esc(slug)}" data-cable-name="${esc(c.name)}"`,
        label: c.name.slice(0, 16),
        metric: `${c.capacityTbps}T`,
      };
    });
  const landings = [...(overview?.subseaLandings || [])]
    .sort((a, b) => (b.cablesCount || 0) - (a.cablesCount || 0))
    .slice(0, 8)
    .map((l) => ({
      attr: `data-focus-marker="${esc(l.id)}"`,
      label: l.shortName || l.name,
      metric: l.cablesCount ? `${l.cablesCount}+` : "CLS",
    }));
  return [...cables, ...landings];
}

function renderQuickJumpRail(items) {
  if (!items.length) return "";
  return `<div class="globe-dock-jumps" role="list" aria-label="Top ranked quick jump targets">
    ${items
      .map(
        (it) =>
          `<button type="button" class="globe-dock-jump ${it.alert ? "is-alert" : ""}" ${it.attr}><span>${esc(it.label)}</span>${it.metric ? `<em>${esc(it.metric)}</em>` : ""}</button>`,
      )
      .join("")}
  </div>`;
}

function buildFabMineralQuickRail(overview) {
  const priorityIds = [
    "fab-tsmc-hsinchu",
    "fab-asml-veldhoven",
    "fab-skhynix-icheon",
    "fab-samsung-pyeongtaek",
    "min-pilbara-aus",
    "min-bayan-obo",
    "min-escondida-chile",
    "min-athabasca-uranium",
  ];
  const byId = new Map((overview?.fabMinerals || []).map((f) => [f.id, f]));
  const picks = [];
  for (const id of priorityIds) {
    const f = byId.get(id);
    if (f) picks.push(f);
  }
  return picks.slice(0, 6).map((f) => ({
    id: f.id,
    label: f.shortName || f.name.slice(0, 18),
    meta: f.category === "fab" ? "FAB" : f.category === "battery" ? "LI/CO" : f.category === "ree_uranium" ? "REE/U" : "CU",
  }));
}

export function renderLayerTelemetryDock({
  layers = {},
  overview = null,
  vesselLiveSync = null,
  surfaceMode = "obsidian",
  terrainTilt = true,
  terrainTelemetry = null,
  weatherSummary = null,
  weatherConfig = null,
  weatherPlaying = false,
  weatherLoading = false,
  satSummary = null,
  satConfig = null,
  satPlaying = false,
  satLoading = false,
  starlinkLoading = false,
  satTelemetry = null,
  conflictConfig = null,
  followSatId = null,
  activeDockTab = null,
  dockCollapsed = false,
  animate = true,
} = {}) {
  const strips = [];

  if (surfaceMode !== "obsidian") {
    const tt = terrainTelemetry || {
      altitudeKm: 14500,
      tileZoom: 3,
      activeTiles: 0,
      liveHydroTiles: 0,
      riverCount: 8673,
      lakeCount: 3143,
      landformCount: 619,
      loadingTiles: 0,
      detailLabel: "Global 3D Relief & Bathymetry (LOD z3)",
    };
    const riverCountStr = (tt.riverCount || 8673).toLocaleString("en-US");
    const lakeCountStr = (tt.lakeCount || 3143).toLocaleString("en-US");
    const landformCountStr = (tt.landformCount || 619).toLocaleString("en-US");
    const hydroTag = tt.liveHydroTiles > 0 ? " · OSM HD Hydro" : "";
    const terrainJumps = [
      { label: "Alps & Rhine", metric: "4,807m", attr: 'data-fly-terrain="46.25,7.8,1.048"' },
      { label: "Himalayas · Everest", metric: "8,848m", attr: 'data-fly-terrain="27.85,86.9,1.052"' },
      { label: "Dnipro & Donbas", metric: "Steppe", attr: 'data-fly-terrain="48.2,35.1,1.075"' },
      { label: "Zagros & Hormuz", metric: "Strait", attr: 'data-fly-terrain="26.8,56.2,1.07"' },
      { label: "Andes · Aconcagua", metric: "6,959m", attr: 'data-fly-terrain="-32.6,-70.0,1.055"' },
      { label: "Nile Valley", metric: "Delta", attr: 'data-fly-terrain="28.0,31.2,1.09"' },
      { label: "Grand Canyon", metric: "Rockies", attr: 'data-fly-terrain="36.15,-112.1,1.048"' },
      { label: "Taiwan Range", metric: "3,952m", attr: 'data-fly-terrain="23.8,121.0,1.055"' },
    ];
    strips.push({
      id: "terrain",
      label: surfaceMode === "physical" ? "3D Earth" : "Topo",
      badge: `z${tt.tileZoom || 3}`,
      cls: "is-terrain",
      html: `<div class="globe-dock-strip is-terrain" data-dock-layer="terrain">
      <div class="globe-dock-strip-head">
        <span class="globe-dock-badge is-terrain">${surfaceMode === "physical" ? "3D EARTH RELIEF" : "TACTICAL TOPO"}</span>
        <strong class="globe-dock-stat" id="globe-terrain-alt">${tt.altitudeKm.toLocaleString("en-US")} km</strong>
        <span class="globe-dock-meta" id="globe-terrain-lod">${esc(tt.detailLabel)} · ${riverCountStr} rivers · ${lakeCountStr} lakes · ${landformCountStr} landforms${hydroTag}${tt.activeTiles > 0 ? ` · ${tt.activeTiles} 3D tiles` : ""}</span>
        <div class="globe-terrain-style-toggle" role="group" aria-label="Terrain surface style and 3D tilt">
          <button type="button" class="${surfaceMode === "terrain" ? "is-active" : ""}" data-surface-mode="terrain">Topo</button>
          <button type="button" class="${surfaceMode === "physical" ? "is-active" : ""}" data-surface-mode="physical">3D Earth</button>
          <button type="button" class="${terrainTilt ? "is-active" : ""}" data-toggle-tilt title="Toggle oblique 3D camera pitch on close terrain zoom">3D Tilt</button>
        </div>
      </div>
      <div class="globe-pipe-legend">
        <span class="is-ter-flat"><i></i>Flatlands</span>
        <span class="is-ter-hill"><i></i>Hills & Plateaus</span>
        <span class="is-ter-mtn"><i></i>Mountain Ranges</span>
        <span class="is-ter-peak"><i></i>Alpine Peaks</span>
        <span class="is-ter-river"><i></i>Rivers</span>
        <span class="is-ter-lake"><i></i>Lakes & Basins</span>
      </div>
      ${renderQuickJumpRail(terrainJumps)}
    </div>`,
    });
  }

  if (layers.weather) {
    const wx = weatherSummary || {};
    const cfg = weatherConfig || {
      layer: "composite",
      showIsobars: true,
      showClouds: true,
      showStreams: true,
      showCenters: true,
      forecastPos: 0,
    };
    const frames = wx.frames || [];
    const maxPos = Math.max(0, frames.length - 1);
    const curIdx = Math.min(maxPos, Math.round(cfg.forecastPos || 0));
    const curFrame = frames[curIdx] || null;
    const validLabel = curFrame?.validUtcIso
      ? `${curFrame.label} · ${curFrame.validUtcIso.slice(11, 16)}Z`
      : weatherLoading
        ? "Baking NOAA GFS + Sat IR..."
        : "Syncing live weather...";

    const resTag = wx.gridResolutionDeg ? `${wx.gridResolutionDeg.toFixed(2)}°` : "0.25°";
    const cycleTag = wx.cycleId
      ? wx.cycleId
          .replace(/^gfs-(?:0p\d+-)?(\d{4})(\d{2})(\d{2})-(\d{2}z)-.*$/i, `GFS ${resTag} $2/$3 $4`)
          .replace(/^ecmwf-(\d{4})(\d{2})(\d{2})-(\d{2}z)-.*$/i, "ECMWF 0.25° $2/$3 $4")
          .toUpperCase()
      : `NOAA GFS ${resTag}`;
    const mirrorShort = wx.mirrorUsed
      ? wx.mirrorUsed.includes("Google")
        ? "GCS"
        : wx.mirrorUsed.includes("NOMADS")
          ? "NOMADS"
          : wx.mirrorUsed.includes("ECMWF")
            ? "ECMWF"
            : "AWS"
      : "";
    const satResPrefix = wx.satelliteResolution === "2048×1024" ? "2K IR" : "IR";
    const satTag = wx.hasSatelliteIr && wx.satelliteTimeIso
      ? ` · ${satResPrefix} ${wx.satelliteTimeIso.slice(11, 16)}Z`
      : "";

    const wxLayers = [
      ["composite", "Composite"],
      ["wind", "Wind 10m"],
      ["jet", "Jet 250hPa"],
      ["precip", "Precip & CAPE"],
      ["temp", "Temp & 0°C"],
      ["clouds", "Sat Clouds"],
    ];

    const scaleMeta =
      cfg.layer === "temp"
        ? {
            cls: "is-temp",
            ticks: ["-40°", "-15°", "0°C", "+15°", "+38°"],
          }
        : cfg.layer === "jet"
          ? {
              cls: "is-jet",
              ticks: ["40", "80", "120", "160+ kt"],
            }
          : cfg.layer === "precip"
            ? {
                cls: "is-precip",
                ticks: ["0.2", "2", "6", "15", "30+ mm/h"],
              }
            : cfg.layer === "clouds"
              ? {
                  cls: "is-clouds",
                  ticks: ["Clear", "Low", "Mid", "Storm IR"],
                }
              : {
                  cls: "is-wind",
                  ticks: ["0", "15", "30", "45", "64+ kt"],
                };

    const wxJumps = [];
    for (const a of (wx.alerts || []).filter((x) => x.code === "TC" || x.severity === "critical").slice(0, 2)) {
      wxJumps.push({
        label: a.shortName || a.name.slice(0, 18),
        metric: a.windKt ? `${a.windKt}kt` : a.code,
        alert: true,
        attr: `data-focus-marker="${esc(a.id)}"`,
      });
    }
    if (wx.extremes?.deepestLowHpa) {
      const low = wx.extremes.deepestLowHpa;
      wxJumps.push({
        label: `Deep Low · ${low.region.split("/")[0].trim()}`,
        metric: `${low.value}hPa`,
        alert: low.value <= 975,
        attr: `data-wx-fly="${low.lat},${low.lon},1.95,Deepest Low (${low.value} hPa)"`,
      });
    }
    if (wx.extremes?.peakJetKt) {
      const jet = wx.extremes.peakJetKt;
      wxJumps.push({
        label: `Jet Core · ${jet.region.split("/")[0].trim()}`,
        metric: `${jet.value}kt`,
        attr: `data-wx-fly="${jet.lat},${jet.lon},2.05,Peak Jet Core (${jet.value} kt)"`,
      });
    }
    for (const imp of (wx.assetImpacts || []).slice(0, 3)) {
      wxJumps.push({
        label: imp.shortName || imp.name.slice(0, 18),
        metric: `${imp.now?.tempC > 0 ? "+" : ""}${imp.now?.tempC}° · ${Math.round(imp.now?.windKt || 0)}kt`,
        alert: imp.riskLevel === "critical" || imp.riskLevel === "elevated",
        attr: `data-wx-fly="${imp.lat},${imp.lon},1.6,${esc(imp.name)}"`,
      });
    }
    const euIdx = (wx.regionalIndices || []).find((r) => r.id === "eu-energy");
    if (euIdx) {
      wxJumps.push({
        label: "EU Gas & Wind",
        metric: euIdx.headlineMetric.split("·")[0].trim(),
        alert: euIdx.severity !== "normal",
        attr: `data-wx-fly="${euIdx.lat},${euIdx.lon},1.68,NW Europe Gas & Wind"`,
      });
    }

    const totalWxIntel =
      (wx.assetImpacts?.length || 0) +
      (wx.alerts?.length || 0) +
      (wx.pressureCenters?.length || 0);

    strips.push({
      id: "weather",
      label: "Weather",
      badge: wx.status === "live" ? `${wx.stats?.activeAlerts || 0}` : "…",
      cls: "is-weather",
      html: `<div class="globe-dock-strip is-weather" data-dock-layer="weather">
      <div class="globe-dock-strip-head">
        <span class="globe-dock-badge is-weather">GLOBAL WEATHER · ${wx.status === "live" ? "LIVE" : "SYNC"}</span>
        <strong class="globe-dock-stat" id="globe-wx-valid">${esc(validLabel)}</strong>
        <span class="globe-dock-meta" title="Space: Play/Pause 72h · [ / ]: Step · Click anywhere on globe for 72h meteogram">${esc(cycleTag)}${mirrorShort ? ` (${esc(mirrorShort)})` : ""}${esc(satTag)} · ${wx.stats?.lowCenters || 0}L/${wx.stats?.highCenters || 0}H · ${wx.stats?.activeAlerts || 0} alerts</span>
        <button type="button" class="globe-dock-explore-btn is-weather" data-open-directory="weather">Weather Intel (${totalWxIntel}) ${icon("arrowRight")}</button>
      </div>
      <div class="globe-wx-controls-row">
        <div class="globe-wx-mode-pills" role="group" aria-label="Weather atmospheric layer">
          ${wxLayers
            .map(
              ([id, lbl]) =>
                `<button type="button" class="${cfg.layer === id ? "is-active" : ""}" data-wx-layer="${id}">${esc(lbl)}</button>`,
            )
            .join("")}
        </div>
        <div class="globe-wx-toggles" role="group" aria-label="Weather overlays">
          <button type="button" class="${cfg.showIsobars ? "is-active" : ""}" data-wx-toggle="showIsobars" title="Toggle 4/16 hPa Sea-Level Pressure Isobars">Isobars</button>
          <button type="button" class="${cfg.showClouds ? "is-active" : ""}" data-wx-toggle="showClouds" title="Toggle 3D Volumetric Clouds (2K NASA/EUMETSAT IR + 0.25° GFS 3-Layer)">Clouds</button>
          <button type="button" class="${cfg.showStreams ? "is-active" : ""}" data-wx-toggle="showStreams" title="Toggle Animated Spherical Wind Streamlines">Streams</button>
          <button type="button" class="${cfg.showCenters ? "is-active" : ""}" data-wx-toggle="showCenters" title="Toggle Synoptic High/Low Pressure Centers">H/L</button>
          <button type="button" class="${cfg.showTerminator ? "is-active" : ""}" data-wx-toggle="showTerminator" title="Toggle real-time astronomical Day/Night Solar Terminator synced to forecast UTC">Day/Night</button>
        </div>
      </div>
      <div class="globe-wx-forecast-row">
        <button type="button" class="globe-wx-play-btn ${weatherPlaying ? "is-playing" : ""}" data-wx-play title="${weatherPlaying ? "Pause 72h forecast animation (Space)" : "Play smooth 72h global weather animation (Space)"}" ${frames.length < 2 ? "disabled" : ""}>${weatherPlaying ? "❚❚ Pause" : "▶ Play 72h"}</button>
        <div class="globe-wx-steps" role="group" aria-label="Forecast horizon steps">
          ${(frames.length ? frames : [{ idx: 0, label: "NOW" }])
            .map(
              (fr) =>
                `<button type="button" class="${curIdx === fr.idx ? "is-active" : ""}" data-wx-step="${fr.idx}">${esc(fr.label)}</button>`,
            )
            .join("")}
        </div>
        <input id="globe-wx-forecast-range" class="globe-wx-slider" type="range" min="0" max="${Math.max(100, maxPos * 100)}" value="${Math.round((cfg.forecastPos || 0) * 100)}" ${frames.length < 2 ? "disabled" : ""} aria-label="Scrub 72-hour forecast timeline" />
        <div class="globe-wx-scale">
          <div class="globe-wx-scale-bar ${scaleMeta.cls}"></div>
          <div class="globe-wx-scale-ticks">${scaleMeta.ticks.map((t) => `<span>${esc(t)}</span>`).join("")}</div>
        </div>
      </div>
      ${renderQuickJumpRail(wxJumps.slice(0, 7))}
    </div>`,
    });
  }

  if (layers.satellites) {
    const sat = satSummary || {};
    const cfg = satConfig || {
      mode: "clouds",
      showOrbits: true,
      showSwaths: true,
      showTerminator: true,
      showThermal: true,
      showStarlink: false,
      starlinkFilter: "all",
      showStarlinkTrails: true,
      showStarlinkTrain: true,
      showStarlinkCone: true,
      showStarlinkBeams: true,
      showStarlinkGateways: false,
      roleFilter: "all",
      thermalFilter: "all",
      framePos: 0,
      viirsDateOffset: 1,
    };
    const slTel = satTelemetry?.starlink || null;
    const slMeta = sat.starlink || null;
    const slStats = slTel?.stats || slMeta?.stats || {};
    const slTotal = slTel?.totalCount || slStats.total || 0;
    const slActive = slTel?.activeCount || slTotal;
    const slSourceLabel =
      slTel?.sourceLabel ||
      slMeta?.sourceLabel ||
      (starlinkLoading ? "Syncing SupGP…" : "CelesTrak SupGP");
    const slUpdatedAt = slTel?.updatedAt || slMeta?.updatedAt || 0;
    const slAgeHours = slUpdatedAt
      ? Math.max(0, (Date.now() - slUpdatedAt) / 3600_000)
      : null;
    const slIsStale = slAgeHours !== null && slAgeHours > 18;

    const frames = sat.frames || [];
    const maxPos = Math.max(0, frames.length - 1);
    const curIdx = Math.min(maxPos, Math.round(cfg.framePos ?? maxPos));
    const curFrame = frames[curIdx] || frames.at(-1) || null;
    const catCounts = sat.firms?.categoryCounts || {
      all: sat.firms?.thermalPoints?.length || 0,
      conflict: 0,
      industrial: 0,
      mine: 0,
      wildfire: 0,
    };

    const slStatus = slTotal > 0 ? (slIsStale ? "stale" : "live") : starlinkLoading ? "warming" : slMeta?.status || slTel?.status || "idle";
    const statLabel =
      cfg.mode === "starlink"
        ? slTotal > 0
          ? `${slActive.toLocaleString("en-US")} Starlink${cfg.starlinkFilter && cfg.starlinkFilter !== "all" ? ` / ${slTotal.toLocaleString("en-US")}` : " Live"}`
          : starlinkLoading
            ? "Syncing Starlink…"
            : slStatus === "offline"
              ? "Feed Cooldown"
              : "Starlink Ready"
        : cfg.mode === "viirs-day"
          ? `VIIRS 375m · ${cfg.viirsDateOffset === 0 ? "Today NRT" : cfg.viirsDateOffset === 1 ? "Yesterday" : `-${cfg.viirsDateOffset}d`}`
          : cfg.mode === "viirs-night"
            ? "VIIRS Night Lights"
            : cfg.mode === "thermal"
              ? `FIRMS ${(sat.firms?.thermalPoints?.length || 0).toLocaleString("en-US")} anomalies`
              : cfg.mode === "orbits"
                ? `${satTelemetry?.activeCount || sat.orbitsCount || 0} Live Orbits`
                : curFrame?.validUtcIso
                  ? `${satPlaying ? "LOOP" : "10m IR"} · ${curFrame.validUtcIso.slice(11, 16)}Z`
                  : satLoading
                    ? "Syncing 5-Sat Ring…"
                    : "Syncing Orbits…";

    const satModes = [
      ["clouds", "Live Clouds (10m)"],
      ["viirs-day", "VIIRS 375m"],
      ["thermal", "Thermal / Fires"],
      ["viirs-night", "Night Lights"],
      ["orbits", "Orbits"],
      ["starlink", "Starlink"],
    ];

    const satJumps = [];
    if (cfg.mode === "starlink") {
      satJumps.push(
        {
          label: "Direct-to-Cell",
          metric: slStats.dtc ? `${slStats.dtc}` : "DTC",
          attr: 'data-starlink-filter="dtc"',
        },
        {
          label: cfg.showStarlinkGateways ? "Gateways ON" : "Gateways",
          metric: `${STARLINK_GATEWAYS.length} Hubs`,
          attr: 'data-sat-toggle="showStarlinkGateways"',
        },
        { label: "Frankfurt PoP", metric: "DE-CIX", attr: 'data-starlink-gateway="gw-de-fra-pop"' },
        { label: "Ashburn PoP", metric: "US-East", attr: 'data-starlink-gateway="gw-us-iad-pop"' },
        { label: "Goonhilly UK", metric: "Ka GW", attr: 'data-starlink-gateway="gw-uk-goonhilly"' },
        { label: "Tokyo PoP", metric: "APAC", attr: 'data-starlink-gateway="gw-jp-tyo-pop"' },
        { label: "Tromsø Polar", metric: "97.6°", attr: 'data-starlink-gateway="gw-no-tromso"' },
      );
    } else {
      for (const h of (sat.firms?.thermalHubAlerts || []).slice(0, 3)) {
        satJumps.push({
          label: `${h.nearHub?.name || h.region}`.slice(0, 18),
          metric: `${Math.round(h.maxFrp)}MW`,
          alert: h.severity === "critical",
          attr: `data-sat-open-thermal="${esc(h.id)}"`,
        });
      }
      satJumps.push(
        { label: "Sentinel-2C", metric: "10m Opt", attr: 'data-sat-jump="sat-s2c"' },
        { label: "Sentinel-1C", metric: "10m SAR", attr: 'data-sat-jump="sat-s1c"' },
        { label: "NISAR Radar", metric: "L-Band", attr: 'data-sat-jump="sat-nisar"' },
        { label: "NOAA-21", metric: "375m", attr: 'data-sat-jump="sat-noaa21"' },
        { label: "MTG-I1 GEO", metric: "10m IR", attr: 'data-sat-jump="sat-mtg1"' },
      );
    }

    const activeRingCount = sat.activeSatellites?.length || 0;
    const firmsHubsCount = sat.firms?.thermalHubAlerts?.length || 0;
    const trackedOrbitsCount = satTelemetry?.totalCount || sat.orbitsCount || CURATED_SATELLITES.length;
    const totalSatIntel = firmsHubsCount + trackedOrbitsCount;
    const followedCurated = followSatId
      ? (satTelemetry?.satellites || []).find((s) => s.id === followSatId) || null
      : null;
    const followedStarlink =
      !followedCurated && followSatId && String(followSatId).startsWith("starlink:")
        ? slTel?.focused?.id === followSatId
          ? slTel.focused
          : { id: followSatId, name: followSatId.replace(/^starlink:/, "STARLINK #"), shortName: followSatId.replace(/^starlink:/, "SL-") }
        : null;
    const followedSat = followedCurated || followedStarlink;

    const metaLine =
      cfg.mode === "starlink"
        ? `${slSourceLabel}${slTel?.meanRmsKm ? ` · ${slTel.meanRmsKm}km RMS` : ""}${slStats.dtc ? ` · ${slStats.dtc} DTC` : ""}${slIsStale ? ` · Cached ${Math.round(slAgeHours)}h` : ""} · Click sat to trace or Earth for ≥25° beams`
        : `${activeRingCount || 5} GEO IR ring · ${satTelemetry?.totalCount || sat.orbitsCount || 0} SGP4 orbits${firmsHubsCount ? ` · ${firmsHubsCount} hub thermals` : ""} · Click globe for 10m Recon`;

    const starlinkActive = cfg.mode === "starlink" || Boolean(cfg.showStarlink);

    strips.push({
      id: "satellites",
      label: "Live Sat",
      badge:
        cfg.mode === "starlink" && slTotal > 0
          ? `${(slTotal / 1000).toFixed(1)}k`
          : sat.status === "live"
            ? `${frames.length || 1}F`
            : "…",
      cls: "is-satellite",
      html: `<div class="globe-dock-strip is-satellite" data-dock-layer="satellites">
      <div class="globe-dock-strip-head">
        <span class="globe-dock-badge is-satellite">${cfg.mode === "starlink" ? `STARLINK SGP4 · ${slTotal > 0 ? (slIsStale ? "CACHED" : "LIVE") : slStatus === "offline" ? "COOLDOWN" : "SYNC"}` : `ORBITAL GEOINT · ${sat.status === "live" ? "LIVE" : "SYNC"}`}</span>
        <strong class="globe-dock-stat" id="globe-sat-valid">${esc(statLabel)}</strong>
        ${
          followedSat
            ? `<button type="button" class="globe-sat-follow-pill" data-sat-follow="${esc(followSatId)}" title="Release camera lock on ${esc(followedSat.name)}"><i></i>Locked: ${esc(followedSat.shortName)} ×</button>`
            : `<span class="globe-dock-meta" title="${cfg.mode === "starlink" ? "Click any Starlink satellite to trace full orbit & launch train, or click Earth for live overhead beams" : "Click anywhere on Earth for Copernicus 10m Optical & SAR Reconnaissance Probe"}">${esc(metaLine)}</span>`
        }
        <button type="button" class="globe-dock-explore-btn is-satellite" data-open-directory="satellites">Orbital Intel (${cfg.mode === "starlink" && slTotal > 0 ? `${(slTotal / 1000).toFixed(1)}k` : totalSatIntel}) ${icon("arrowRight")}</button>
      </div>
      <div class="globe-wx-controls-row">
        <div class="globe-wx-mode-pills is-sat-pills" role="group" aria-label="Satellite imagery mode">
          ${satModes
            .map(
              ([id, lbl]) =>
                `<button type="button" class="${cfg.mode === id ? "is-active" : ""}" data-sat-mode="${id}">${esc(lbl)}</button>`,
            )
            .join("")}
        </div>
        <div class="globe-wx-toggles is-sat-toggles" role="group" aria-label="Satellite overlays">
          ${
            cfg.mode !== "starlink"
              ? `<button type="button" class="${starlinkActive ? "is-active" : ""}" data-sat-toggle="showStarlink" title="Combine full ~11k Starlink constellation overlay onto the current surface">Starlink</button>`
              : ""
          }
          <button type="button" class="${cfg.showStarlinkGateways ? "is-active" : ""}" data-sat-toggle="showStarlinkGateways" title="Toggle curated/open global Starlink Gateway Earth Stations & Backbone PoPs (${STARLINK_GATEWAYS.length} hubs)">Gateways</button>
          <button type="button" class="${cfg.showOrbits ? "is-active" : ""}" data-sat-toggle="showOrbits" title="Toggle live 60fps SGP4 curated EO/SAR/GEO orbits & spacecraft">Orbits</button>
          <button type="button" class="${cfg.showSwaths ? "is-active" : ""}" data-sat-toggle="showSwaths" title="Toggle volumetric sensor scan cones & nadir footprints">Swaths</button>
          <button type="button" class="${cfg.showTerminator ? "is-active" : ""}" data-sat-toggle="showTerminator" title="Toggle astronomical Day/Night solar terminator & eclipse shading">Day/Night</button>
          <button type="button" class="${cfg.showThermal ? "is-active" : ""}" data-sat-toggle="showThermal" title="Toggle NASA FIRMS VIIRS 375m global thermal anomalies">Thermals</button>
        </div>
      </div>
      ${
        cfg.mode === "starlink"
          ? `<div class="globe-wx-forecast-row globe-starlink-subbar">
              <span class="globe-sat-date-label">SHELLS</span>
              <div class="globe-wx-steps globe-sat-filter-pills" role="group" aria-label="Starlink shell filter">
                ${[
                  ["all", `All${slTotal ? ` (${(slTotal / 1000).toFixed(1)}k)` : ""}`],
                  ["dtc", `DTC${slStats.dtc ? ` (${slStats.dtc})` : ""}`],
                  ["core53", `53° Core${slStats.core53 ? ` (${(slStats.core53 / 1000).toFixed(1)}k)` : ""}`],
                  ["gen43", `43° Gen2${slStats.gen43 ? ` (${(slStats.gen43 / 1000).toFixed(1)}k)` : ""}`],
                  ["polar", `70°/Polar${slStats.polar ? ` (${slStats.polar})` : ""}`],
                  ["low33", `33° Low${slStats.low33 ? ` (${slStats.low33})` : ""}`],
                  ["raising", `Raising${slStats.raising ? ` (${slStats.raising})` : ""}`],
                ]
                  .map(
                    ([id, lbl]) =>
                      `<button type="button" class="${(cfg.starlinkFilter || "all") === id ? "is-active" : ""}" data-starlink-filter="${id}">${esc(lbl)}</button>`,
                  )
                  .join("")}
              </div>
              <div class="globe-wx-toggles is-sat-toggles is-starlink-trace-toggles" role="group" aria-label="Starlink trace overlays">
                <button type="button" class="${cfg.showStarlinkTrails !== false ? "is-active" : ""}" data-sat-toggle="showStarlinkTrails" title="Toggle subtle GPU velocity streaks behind satellites">Streaks</button>
                <button type="button" class="${cfg.showStarlinkTrain !== false ? "is-active" : ""}" data-sat-toggle="showStarlinkTrain" title="Highlight Falcon 9 launch-train & co-planar siblings on select/hover">Train</button>
                <button type="button" class="${cfg.showStarlinkCone !== false ? "is-active" : ""}" data-sat-toggle="showStarlinkCone" title="Show 25° service footprint cone for focused Starlink satellite">Cone</button>
                <button type="button" class="${cfg.showStarlinkBeams !== false ? "is-active" : ""}" data-sat-toggle="showStarlinkBeams" title="Project live ≥25° overhead Starlink beams when clicking Earth or a Gateway">Beams</button>
              </div>
            </div>`
          : cfg.mode === "clouds"
            ? `<div class="globe-wx-forecast-row">
                <button type="button" class="globe-wx-play-btn is-sat-play ${satPlaying ? "is-playing" : ""}" data-sat-play ${frames.length < 2 ? "disabled" : ""} title="Play/Pause seamless 2-hour 5-satellite IR cloud motion loop">${satPlaying ? "❚❚ Pause" : "▶ Play 2h"}</button>
                <div class="globe-wx-steps" role="group" aria-label="Satellite scan timestamps">
                  ${(frames.length ? frames.slice(-6) : [{ slotId: "live", validUtcIso: "" }])
                    .map((fr, idx, arr) => {
                      const realIdx = Math.max(0, frames.length - arr.length + idx);
                      const lbl = fr.validUtcIso ? fr.validUtcIso.slice(11, 16) + "Z" : "LIVE";
                      return `<button type="button" class="${curIdx === realIdx ? "is-active" : ""}" data-sat-step="${realIdx}">${esc(lbl)}</button>`;
                    })
                    .join("")}
                </div>
                <input id="globe-sat-frame-range" class="globe-wx-slider is-sat-slider" type="range" min="0" max="${Math.max(100, maxPos * 100)}" value="${Math.round((cfg.framePos ?? maxPos) * 100)}" ${frames.length < 2 ? "disabled" : ""} aria-label="Scrub live 10-minute IR cloud ring timeline" />
                <span class="globe-sat-attrib">5-Sat Calibrated IR · NASA GIBS · EUMETSAT · JMA</span>
              </div>`
            : cfg.mode === "viirs-day" || cfg.mode === "viirs-night"
              ? `<div class="globe-wx-forecast-row">
                  <span class="globe-sat-date-label">OBSERVATION PASS</span>
                  <div class="globe-wx-steps" role="group" aria-label="VIIRS observation day">
                    ${[
                      [0, "Today (NRT)"],
                      [1, "Yesterday (Full)"],
                      [3, "-3 Days"],
                      [7, "-7 Days"],
                    ]
                      .map(
                        ([off, lbl]) =>
                          `<button type="button" class="${(cfg.viirsDateOffset ?? 1) === off ? "is-active" : ""}" data-sat-viirs-offset="${off}">${esc(lbl)}</button>`,
                      )
                      .join("")}
                  </div>
                  <span class="globe-sat-attrib">Single-sensor NOAA-21 VIIRS · Zoom for 375m tiles</span>
                </div>`
              : cfg.mode === "thermal"
                ? `<div class="globe-wx-forecast-row">
                    <span class="globe-sat-date-label">THERMAL FILTER</span>
                    <div class="globe-wx-steps globe-sat-filter-pills" role="group" aria-label="Thermal anomaly category filter">
                      ${[
                        ["all", `All (${catCounts.all || 0})`],
                        ["conflict", `Conflicts (${catCounts.conflict || 0})`],
                        ["industrial", `Refineries & LNG (${catCounts.industrial || 0})`],
                        ["mine", `Mines (${catCounts.mine || 0})`],
                        ["wildfire", `Wildfires (${catCounts.wildfire || 0})`],
                      ]
                        .map(
                          ([id, lbl]) =>
                            `<button type="button" class="${(cfg.thermalFilter || "all") === id ? "is-active" : ""}" data-sat-thermal-filter="${id}">${esc(lbl)}</button>`,
                        )
                        .join("")}
                    </div>
                    <span class="globe-sat-attrib">NASA FIRMS NOAA-20 VIIRS 375m (24h)</span>
                  </div>`
                : `<div class="globe-wx-forecast-row">
                    <span class="globe-sat-date-label">CONSTELLATION</span>
                    <div class="globe-wx-steps globe-sat-filter-pills" role="group" aria-label="Satellite constellation filter">
                      ${[
                        ["all", `All (${trackedOrbitsCount})`],
                        ["optical", "10m Optical"],
                        ["sar", "SAR Radar"],
                        ["geo", "GEO Ring"],
                        ["station", "Stations"],
                      ]
                        .map(
                          ([id, lbl]) =>
                            `<button type="button" class="${(cfg.roleFilter || "all") === id ? "is-active" : ""}" data-sat-role-filter="${id}">${esc(lbl)}</button>`,
                        )
                        .join("")}
                    </div>
                    <span class="globe-sat-attrib">CelesTrak SGP4 · 60fps 3D Propagation</span>
                  </div>`
      }
      ${renderQuickJumpRail(satJumps.slice(0, 7))}
    </div>`,
    });
  }

  if (layers.conflicts) {
    const theaters = overview?.conflictTheaters || [];
    const events = overview?.conflictEvents || [];
    const unrest = overview?.conflictUnrestEvents || [];
    const cm = overview?.conflictMeta || {};
    const cCfg = conflictConfig || { filter: "all", showUnrest: false };
    const filteredQuick = theaters.filter((t) => {
      if (cCfg.filter === "wars") return t.status === "war";
      if (cCfg.filter === "insurgencies") return t.status === "active" || t.status === "emerging";
      if (cCfg.filter === "flashpoints") return t.status === "flashpoint" || t.status === "escalated";
      return true;
    });
    const quickTheaters = filteredQuick.slice(0, 8).map((t) => ({
      label: t.shortName,
      metric: `${t.intensity}`,
      alert: t.status === "war" || t.isDynamic,
      attr: `data-focus-marker="conflict:${esc(t.id)}"`,
    }));
    const updatedAgo = cm.updatedAt ? formatRelativeTime(cm.updatedAt) : "live";
    const warsCnt = cm.activeWarsCount ?? theaters.filter((t) => t.status === "war").length;
    const insCnt = cm.armedConflictsCount ?? theaters.filter((t) => t.status === "active").length;
    const flashCnt = cm.flashpointsCount ?? theaters.filter((t) => t.status === "flashpoint" || t.status === "escalated").length;
    const filterPills = [
      ["all", `All Active (${theaters.length})`],
      ["wars", `Wars (${warsCnt})`],
      ["insurgencies", `Insurgencies (${insCnt + (cm.emergingCount || 0)})`],
      ["flashpoints", `Flashpoints · No War (${flashCnt})`],
    ];
    strips.push({
      id: "conflicts",
      label: "Conflicts",
      badge: `${warsCnt + insCnt}`,
      cls: "is-conflicts",
      html: `<div class="globe-dock-strip is-conflicts" data-dock-layer="conflicts">
      <div class="globe-dock-strip-head">
        <span class="globe-dock-badge is-conflicts">ARMED CONFLICTS · VERIFIED</span>
        <strong class="globe-dock-stat">${warsCnt} active wars</strong>
        <span class="globe-dock-meta">${insCnt} insurgencies · ${flashCnt} flashpoints (non-war)${cm.emergingCount ? ` · ${cm.emergingCount} emerging` : ""} · ${events.length} verified dispatches${cm.registryCountriesCount ? ` · ${cm.registryCountriesCount} registry states` : ""} · Synced ${esc(updatedAgo)}</span>
        <button type="button" class="globe-dock-explore-btn is-conflicts" data-open-directory="conflicts">Explore all ${(theaters.length + events.length).toLocaleString("en-US")} ${icon("arrowRight")}</button>
      </div>
      <div class="globe-wx-forecast-row globe-conflict-filter-row">
        <span class="globe-sat-date-label">TIER FILTER</span>
        <div class="globe-wx-steps globe-sat-filter-pills" role="group" aria-label="Conflict tier filter">
          ${filterPills
            .map(
              ([id, lbl]) =>
                `<button type="button" class="${(cCfg.filter || "all") === id ? "is-active" : ""}" data-conflict-filter="${id}">${esc(lbl)}</button>`,
            )
            .join("")}
        </div>
        <button type="button" class="globe-conflict-unrest-toggle ${cCfg.showUnrest ? "is-active" : ""}" data-conflict-toggle="showUnrest" title="Toggle separated domestic civil unrest / protests layer on the globe (Non-War; OFF by default)">${cCfg.showUnrest ? "− Hide" : "+ Show"} Civil Unrest (${unrest.length} · Non-War)</button>
      </div>
      <div class="globe-pipe-legend">
        <span class="is-con-war"><i></i>Active War (Hatched)</span>
        <span class="is-con-ins"><i></i>Insurgency (Stipple)</span>
        <span class="is-con-flash"><i></i>Flashpoint · No War (Dashed)</span>
        <span class="is-con-unrest"><i></i>Civil Unrest (Opt-In)</span>
      </div>
      ${renderQuickJumpRail(quickTheaters)}
    </div>`,
    });
  }

  if (layers.fabs) {
    const fm = overview?.fabMinerals || [];
    const meta = overview?.fabMineralsMeta || {};
    strips.push({
      id: "fabs",
      label: "Fabs & Mines",
      badge: `${fm.length.toLocaleString("en-US")}`,
      cls: "is-fabs",
      html: `<div class="globe-dock-strip is-fabs" data-dock-layer="fabs">
      <div class="globe-dock-strip-head">
        <span class="globe-dock-badge is-fabs">FABS & MINERALS</span>
        <strong class="globe-dock-stat">${fm.length.toLocaleString("en-US")}</strong>
        <span class="globe-dock-meta">${meta.countriesCount || 70}+ countries · ${meta.fabCount || 0} curated fabs · ${meta.climateTraceCount || 0} Climate TRACE${meta.inventoryYear ? ` (${meta.inventoryYear})` : ""} mines</span>
        <button type="button" class="globe-dock-explore-btn is-fabs" data-open-directory="fabs">Explore all ${fm.length.toLocaleString("en-US")} ${icon("arrowRight")}</button>
      </div>
      <div class="globe-pipe-legend">
        <span class="is-fab"><i></i>${meta.fabCount || 0} Semi Fabs</span>
        <span class="is-power"><i></i>${meta.batteryCount || 0} Battery/Li</span>
        <span class="is-lng"><i></i>${meta.reeUraniumCount || 0} REE/U</span>
        <span class="is-oil"><i></i>${meta.copperCount || 0} Copper</span>
        <span class="is-gas"><i></i>${meta.bauxiteIronCount || 0} Bauxite/Fe</span>
      </div>
      ${renderQuickJumpRail(buildFabMineralQuickRail(overview))}
    </div>`,
    });
  }

  if (layers.refineries) {
    const refs = overview?.refineries || [];
    const rm = overview?.refineriesMeta || {};
    strips.push({
      id: "refineries",
      label: "Refineries",
      badge: `${refs.length.toLocaleString("en-US")}`,
      cls: "is-refineries",
      html: `<div class="globe-dock-strip is-refineries" data-dock-layer="refineries">
      <div class="globe-dock-strip-head">
        <span class="globe-dock-badge is-refineries">REFINERIES</span>
        <strong class="globe-dock-stat">${refs.length.toLocaleString("en-US")}</strong>
        <span class="globe-dock-meta">${rm.countriesCount || 100}+ countries · ${rm.climateTraceCount || 0} Climate TRACE${rm.inventoryYear ? ` (${rm.inventoryYear})` : ""} · ${rm.flagshipCount || 105} curated I/O profiles</span>
        <button type="button" class="globe-dock-explore-btn is-refineries" data-open-directory="refineries">Explore all ${refs.length.toLocaleString("en-US")} ${icon("arrowRight")}</button>
      </div>
      <div class="globe-pipe-legend">
        <span class="is-oil"><i></i>${rm.oilCount || 0} Oil</span>
        <span class="is-container"><i></i>${rm.petrochemCount || 0} Petrochem</span>
        <span class="is-gas"><i></i>${rm.gasCount || 0} Gas/LNG</span>
        <span class="is-ree"><i></i>${rm.reeCount || 0} REE</span>
        <span class="is-power"><i></i>${rm.metalsCount || 0} Metals/Alu</span>
      </div>
      ${renderQuickJumpRail(buildRefineryQuickRail(overview))}
    </div>`,
    });
  }

  if (layers.vessels) {
    const vessels = overview?.vessels || [];
    const vm = overview?.vesselsMeta || {};
    const tankerTot = (vm.tankerCount || 0) + (vm.lngCount || 0);
    const cargoTot = (vm.containerCount || 0) + (vm.cargoCount || 0);
    const netTxt = vm.networkActiveVessels
      ? `${vm.networkActiveVessels.toLocaleString("en-US")} active AIS`
      : "AIS coverage";

    const motionLabel=vm.cached?"Cached reports":(vm.zonesAnswered!=null?vm.zonesAnswered+"/"+vm.zonesTotal+" areas"+(vm.zonesTruncated?" · "+vm.zonesTruncated+" capped":"")+" · ":"")+
      (vesselLiveSync?.polls?vesselLiveSync.movedCount+" updated":(vm.underwayCount||0)+" underway");
    strips.push({
      id: "vessels",
      label: "Vessels",
      badge: `${vessels.length.toLocaleString("en-US")}`,
      cls: "is-vessels",
      html: `<div class="globe-dock-strip is-vessels" data-dock-layer="vessels">
      <div class="globe-dock-strip-head">
        <span class="globe-dock-badge is-vessels" title="${esc(vm.availableCount ? "Showing "+vessels.length+" of "+vm.availableCount+" reports across queried areas" : "Sample of commercial reports")}">AIS SAMPLE</span>
        <strong class="globe-dock-stat">${vessels.length.toLocaleString("en-US")}</strong>
        <span class="globe-dock-meta">${tankerTot} tankers/LNG · ${cargoTot} cargo · ${netTxt}${vm.eventsPerSec ? ` (${vm.eventsPerSec}/s)` : ""}</span>
        <button type="button" class="globe-dock-explore-btn is-vessels" data-open-directory="vessels">Explore all ${vessels.length.toLocaleString("en-US")} ${icon("arrowRight")}</button>
      </div>
      <div class="globe-vessels-subrow">
        <div class="globe-pipe-legend">
          <span class="is-oil"><i></i>${vm.tankerCount || 0} Tankers</span>
          <span class="is-lng"><i></i>${vm.lngCount || 0} LNG</span>
          <span class="is-container"><i></i>${vm.containerCount || 0} Containers</span>
          <span class="is-gas"><i></i>${vm.cargoCount || 0} Bulk/Cargo</span>
        </div>
        <span class="globe-live-motion-pill" title="Reported positions from Open Waters and Digitraffic. Checked every 45 seconds. Vectors indicate one hour at reported course and speed. Vessel subtypes are estimates."><i></i>${esc(motionLabel)}</span>
      </div>
      ${renderQuickJumpRail(buildVesselQuickRail(overview))}
    </div>`,
    });
  }

  if (layers.chokepoints) {
    const cps = overview?.maritimeChokepoints || [];
    const meta = overview?.chokepointsMeta || {};
    const shipsDay = meta.totalDailyShips || 0;
    const mTonsDay = meta.totalDailyMillionTons || 0;
    const movers = cps
      .filter((c) => Number.isFinite(c.deltaVsBaselinePct) && Math.abs(c.deltaVsBaselinePct) >= 12)
      .sort((a, b) => Math.abs(b.deltaVsBaselinePct) - Math.abs(a.deltaVsBaselinePct))
      .slice(0, 3);

    strips.push({
      id: "chokepoints",
      label: "Straits",
      badge: `${cps.length}`,
      cls: "is-chokepoint",
      html: `<div class="globe-dock-strip is-chokepoint" data-dock-layer="chokepoints">
      <div class="globe-dock-strip-head">
        <span class="globe-dock-badge is-chokepoint">CHOKEPOINTS</span>
        <strong class="globe-dock-stat">${cps.length} straits</strong>
        <span class="globe-dock-meta">${shipsDay ? `${shipsDay.toLocaleString("en-US")} transits/d` : ""}${mTonsDay ? ` · ${mTonsDay}M t/d` : ""} · IMF PortWatch</span>
        <button type="button" class="globe-dock-explore-btn is-chokepoint" data-open-directory="chokepoints">Explore all ${cps.length} ${icon("arrowRight")}</button>
      </div>
      ${
        movers.length
          ? `<div class="globe-energy-ticker">${movers
              .map(
                (m) =>
                  `<span class="${m.deltaVsBaselinePct < 0 ? "is-drop" : "is-surge"}">${esc(m.shortName)} ${m.deltaVsBaselinePct >= 0 ? "+" : ""}${m.deltaVsBaselinePct}%</span>`,
              )
              .join("")}</div>`
          : ""
      }
      ${renderQuickJumpRail(buildChokepointQuickRail(overview))}
    </div>`,
    });
  }

  if (layers.cloud) {
    const regions = overview?.cloudRegions || [];
    const totalGw = regions.reduce((sum, r) => sum + (Number(r.powerGw) || 0), 0);
    const aiCount = regions.filter((r) => r.isAiSupercluster).length;
    const health = overview?.providerHealth || {};
    const pm = overview?.peeringMeta || {};
    const ixpCount = (overview?.topIxps || []).length;
    const dcCount = (overview?.dcFacilities || []).length;
    const totalCloudEntities = regions.length + ixpCount + dcCount;
    const tbpsText =
      pm.totalPeakTbps > 0
        ? `${pm.totalPeakTbps.toFixed(0)} Tbps (${pm.reportingIxpCount || ixpCount} IXPs)`
        : "";
    const dcText =
      dcCount > 0
        ? `${dcCount} DCs${pm.dcLive === false ? " (fallback)" : ""}`
        : "";

    strips.push({
      id: "cloud",
      label: "Cloud & AI",
      badge: `~${totalGw.toFixed(0)}GW`,
      cls: "is-cloud",
      html: `<div class="globe-dock-strip is-cloud" data-dock-layer="cloud">
      <div class="globe-dock-strip-head">
        <span class="globe-dock-badge is-ai">CLOUD & AI</span>
        <strong class="globe-dock-stat" title="Sum of curated estimated regional power capacity across ${regions.length} Cloud/AI hubs">~${totalGw.toFixed(1)} GW est.</strong>
        <span class="globe-dock-meta">${regions.length} hubs · ${aiCount} AI superclusters${tbpsText ? ` · ${tbpsText}` : ""}${dcText ? ` · ${dcText}` : ""}</span>
        ${pm.dcLive === false ? renderProvenanceChip("fallback", "DC FALLBACK", "PeeringDB live API offline — showing curated flagship DC catalog") : ""}
        <button type="button" class="globe-dock-explore-btn is-cloud" data-open-directory="cloud">Explore all ${totalCloudEntities.toLocaleString("en-US")} ${icon("arrowRight")}</button>
      </div>
      <div class="globe-provider-matrix" role="list" aria-label="Live Cloud and AI provider status">
        ${PROVIDER_MATRIX_SPEC.map(([key, label]) => {
          const st = health[key] || "unknown";
          const cls =
            st === "incident"
              ? "is-incident"
              : st === "degraded"
                ? "is-degraded"
                : st === "operational"
                  ? "is-ok"
                  : "is-unknown";
          return `<span class="globe-provider-led ${cls}" role="listitem" title="${esc(label)}: ${esc(st)}"><i></i>${esc(label)}</span>`;
        }).join("")}
      </div>
      ${renderQuickJumpRail(buildCloudQuickRail(overview))}
    </div>`,
    });
  }

  if (layers.energy) {
    const euStorage = overview?.euGas?.euStorage || null;
    const euLng = overview?.euGas?.euLng || null;
    const grids = overview?.powerGrids || {};
    const bench = overview?.benchmarks || {};
    const pipes = overview?.pipelines || [];
    const hubs = overview?.energyTerminals || [];
    const gieLng = overview?.gieLngTerminals || [];
    const gieStor = overview?.gieStorageFacilities || [];
    const totalEnergyEntities = pipes.length + hubs.length + gieLng.length + gieStor.length;
    const oilCount = pipes.filter((p) => p.commodity === "oil").length;
    const gasCount = pipes.filter((p) => p.commodity === "gas").length;
    const hvdcCount = pipes.filter((p) => p.commodity === "power").length;
    const fillPct = Number.isFinite(euStorage?.fullPct)
      ? Math.max(0, Math.min(100, euStorage.fullPct))
      : null;

    const benchChips = [];
    if (Number.isFinite(bench.wtiFutures?.value))
      benchChips.push(`WTI futures $${bench.wtiFutures.value.toFixed(1)}`);
    if (Number.isFinite(bench.henryHub?.value))
      benchChips.push(`HH $${bench.henryHub.value.toFixed(2)}`);
    if (Number.isFinite(bench.ttfGas?.value))
      benchChips.push(`TTF €${bench.ttfGas.value.toFixed(1)}`);
    if (Number.isFinite(grids.avgSpotEurMwh))
      benchChips.push(`EU Power €${grids.avgSpotEurMwh}/MWh`);
    if (Number.isFinite(grids.totalMappedGw) && grids.totalMappedGw > 0)
      benchChips.push(`Live Grid ${grids.totalMappedGw} GW`);

    strips.push({
      id: "energy",
      label: "Energy",
      badge: fillPct !== null ? `${fillPct.toFixed(0)}%` : `${pipes.length}`,
      cls: "is-energy",
      html: `<div class="globe-dock-strip is-energy" data-dock-layer="energy">
      <div class="globe-dock-strip-head">
        <span class="globe-dock-badge is-energy">ENERGY & GRIDS</span>
        <span class="globe-pipe-legend">
          <span class="is-oil"><i></i>${oilCount} Oil</span>
          <span class="is-gas"><i></i>${gasCount} Gas</span>
          ${hvdcCount ? `<span class="is-power"><i></i>${hvdcCount} HVDC</span>` : ""}
        </span>
        <button type="button" class="globe-dock-explore-btn is-energy" data-open-directory="energy">Explore all ${totalEnergyEntities} ${icon("arrowRight")}</button>
      </div>
      <div class="globe-gas-telemetry">
        ${
          fillPct !== null
            ? `<div class="globe-gas-meter" title="Official Gas Infrastructure Europe AGSI+ EU underground storage fill">
                <div class="globe-gas-meter-top">
                  <span>EU GAS STORAGE</span>
                  <strong>${fillPct.toFixed(1)}%</strong>
                  <em>${euStorage.gasInStorageTwh} TWh${Number.isFinite(euStorage.trendPct) ? ` · ${euStorage.trendPct >= 0 ? "+" : ""}${euStorage.trendPct}%/d` : ""}</em>
                </div>
                <div class="globe-gas-track"><div class="globe-gas-fill" style="width:${fillPct.toFixed(1)}%"></div></div>
              </div>`
            : `<span class="globe-dock-meta">${hubs.length} LNG, Oil, Nuclear & Hydro Hubs</span>`
        }
        ${
          Number.isFinite(euLng?.sendOutGwh)
            ? `<div class="globe-lng-pill" title="Official Gas Infrastructure Europe ALSI EU LNG daily send-out">
                <span>EU LNG SEND-OUT</span>
                <strong>${euLng.sendOutGwh.toLocaleString("en-US")} GWh/d</strong>
              </div>`
            : ""
        }
      </div>
      ${
        benchChips.length
          ? `<div class="globe-energy-ticker">${benchChips.map((txt) => `<span>${esc(txt)}</span>`).join("")}</div>`
          : ""
      }
      ${renderQuickJumpRail(buildEnergyQuickRail(overview))}
    </div>`,
    });
  }

  if (layers.subsea) {
    const meta = overview?.subseaMeta || {};
    const uniqueCables = dedupeSubseaCables(overview?.subseaCables || []);
    const rendered = uniqueCables.length || meta.renderedCount || 0;
    const catalog = Math.max(rendered, meta.totalCatalogCount || rendered);
    const lpTotal = meta.totalLandingPoints || meta.landingsCount || (overview?.subseaLandingPoints || []).length || (overview?.subseaLandings || []).length;
    const totalSubseaEntities = rendered + lpTotal;
    const flagshipPbps = meta.totalFlagshipTbps
      ? `${(meta.totalFlagshipTbps / 1000).toFixed(1)} Pbps ref`
      : "";
    const iodaCount = (overview?.iodaOutages || []).length;

    strips.push({
      id: "subsea",
      label: "Subsea",
      badge: `${rendered}`,
      cls: "is-subsea",
      html: `<div class="globe-dock-strip is-subsea" data-dock-layer="subsea">
      <div class="globe-dock-strip-head">
        <span class="globe-dock-badge is-subsea">SUBSEA FIBER</span>
        <strong class="globe-dock-stat">${rendered}</strong>
        <span class="globe-dock-meta">/ ${catalog} cables · ${lpTotal.toLocaleString("en-US")} landings${flagshipPbps ? ` · ${flagshipPbps}` : ""}</span>
        ${meta.live === false ? renderProvenanceChip("fallback", "FALLBACK", "TeleGeography live feed offline — showing curated fallback cable set") : ""}
        <button type="button" class="globe-dock-explore-btn is-subsea" data-open-directory="subsea">Explore all ${totalSubseaEntities.toLocaleString("en-US")} ${icon("arrowRight")}</button>
      </div>
      <div class="globe-subsea-status ${iodaCount > 0 ? "is-alert" : "is-ok"}">
        <i></i>
        <span>${iodaCount > 0 ? `${iodaCount} live IODA BGP outage${iodaCount === 1 ? "" : "s"}` : "Global IODA BGP telemetry nominal"}</span>
      </div>
      ${renderQuickJumpRail(buildSubseaQuickRail(overview))}
    </div>`,
    });
  }

  if (!strips.length) return "";
  const active = strips.find((s) => s.id === activeDockTab) || strips[0];
  const tabsHtml = strips
    .map((s) => {
      const isAct = !dockCollapsed && s.id === active.id;
      return `<button type="button" role="tab" class="globe-deck-tab ${s.cls} ${isAct ? "is-active" : ""}" data-dock-tab="${esc(s.id)}" aria-selected="${isAct ? "true" : "false"}"><i></i><span>${esc(s.label)}</span>${s.badge ? `<em>${esc(s.badge)}</em>` : ""}</button>`;
    })
    .join("");

  return `<div class="globe-layer-dock ${dockCollapsed ? "is-collapsed" : ""}${animate ? "" : " is-static"}" role="region" aria-label="Active mode telemetry deck">
    <div class="globe-deck-bar">
      <div class="globe-deck-tabs" role="tablist" aria-label="Switch active mode telemetry">${tabsHtml}</div>
      <button type="button" class="globe-deck-collapse-btn" data-toggle-dock-collapse title="${dockCollapsed ? "Expand telemetry panel" : "Collapse telemetry panel"}" aria-expanded="${dockCollapsed ? "false" : "true"}">${dockCollapsed ? `Expand (${strips.length}) ▴` : "Hide ▾"}</button>
    </div>
    ${dockCollapsed ? "" : active.html}
  </div>`;
}

// ── Exhaustive Holographic Infrastructure Explorer Drawer ────────────────────
// Lets analysts search, filter, sort, and 1-click fly to EVERY entity across
// Straits (28), Cloud & AI (42 hubs + 634 live IXPs + 30-1,130 PeeringDB DCs),
// Energy (33 pipelines/HVDC + 36 global hubs + 30 EU LNG + 87 EU Gas Storage),
// and Subsea Fiber (736 submarine cables + 30 flagship CLS + 1,930 landings).

const DIR_ROW_CAP = 120;

function dirDefaultSubTab(layer) {
  if (layer === "weather") return "impacts";
  if (layer === "satellites") return "hubs";
  if (layer === "conflicts") return "theaters";
  if (layer === "macro") return "banks";
  if (layer === "refineries") return "all";
  if (layer === "fabs") return "all";
  if (layer === "vessels") return "all";
  if (layer === "chokepoints") return "all";
  if (layer === "cloud") return "ixps";
  if (layer === "energy") return "pipelines";
  if (layer === "subsea") return "cables";
  return "all";
}

function dirDefaultSort(layer) {
  if (layer === "macro") return "policy";
  if (layer === "satellites") return "frp";
  if (layer === "chokepoints") return "ships";
  if (layer === "vessels") return "priority";
  return "default";
}

function isChinaOrBri(item) {
  return /china|bri|hong kong|taiwan|shenzhen|shanghai|beijing|qingdao|guizhou|guian|ulanqab|hangzhou|khorgos|baotou|chancay|gwadar|hambantota|piraeus|morowali|three gorges|changji|baihetan|smic|ymtc|catl|\bcn\b|\bhk\b/i.test(
    `${item.name || ""} ${item.region || ""} ${item.country || ""} ${item.countryCode || ""} ${item.route || ""} ${item.subType || ""} ${item.corridor || ""}`,
  );
}

function isRussiaOrArctic(item) {
  return /russia|arctic|yamal|siberia|ust-luga|primorsk|novorossiysk|kozmino|sakhalin|murmansk|vladivostok|moscow|kalinin|pevek|vostok|norilsk|rosatom|druzhba|turkstream|bluestream|baltic|black sea|bosporus|\bru\b/i.test(
    `${item.name || ""} ${item.region || ""} ${item.country || ""} ${item.countryCode || ""} ${item.route || ""} ${item.subType || ""} ${item.corridor || ""} ${item.flag || ""}`,
  );
}

function getDirectorySubTabs(layer, overview, weatherSummary = null, satSummary = null, satTelemetry = null) {
  if (layer === "satellites") {
    const hubs = satSummary?.firms?.thermalHubAlerts || [];
    const sats = satTelemetry?.satellites || [];
    const globalPts = satSummary?.firms?.thermalPoints || [];
    const slCount =
      satTelemetry?.starlink?.totalCount || satSummary?.starlink?.stats?.total || 0;
    return [
      ["hubs", `Hub Thermals (${hubs.length})`],
      ["orbits", `Active Orbits (${sats.length || satSummary?.orbitsCount || 19})`],
      ["starlink", `Starlink (${slCount ? slCount.toLocaleString("en-US") : "Sync"})`],
      ["gateways", `Gateways (${STARLINK_GATEWAYS.length})`],
      ["global", `Global Hotspots (${globalPts.length})`],
    ];
  }
  if (layer === "macro") {
    const banks = overview?.macroAnalytics?.centralBankMatrix || [];
    const allInds = overview?.macroIndicators || [];
    const euroInds = allInds.filter((i) => /euro/i.test(i.region || ""));
    const providers = Object.keys(overview?.macroProviderHealth || {}).length || 8;
    return [
      ["banks", `Central Banks (${banks.length})`],
      ["ecb", `ECB & Eurozone (${euroInds.length})`],
      ["indicators", `All Indicators (${allInds.length})`],
      ["sources", `Sources & Health (${providers})`],
    ];
  }
  if (layer === "weather") {
    const wx = weatherSummary || {};
    return [
      ["impacts", `Supply Risk (${(wx.assetImpacts || []).length})`],
      ["alerts", `Storms & Alerts (${(wx.alerts || []).length})`],
      ["centers", `Pressure H/L (${(wx.pressureCenters || []).length})`],
      ["macro", `Regional Macro (${(wx.regionalIndices || []).length})`],
    ];
  }
  if (layer === "conflicts") {
    const theaters = overview?.conflictTheaters || [];
    const events = overview?.conflictEvents || [];
    const unrest = overview?.conflictUnrestEvents || [];
    const wars = theaters.filter((t) => t.status === "war").length;
    const ins = theaters.filter((t) => t.status === "active" || t.status === "emerging").length;
    const flash = theaters.filter((t) => t.status === "flashpoint" || t.status === "escalated").length;
    return [
      ["theaters", `All Zones (${theaters.length})`],
      ["wars", `Active Wars (${wars})`],
      ["insurgencies", `Insurgencies (${ins})`],
      ["flashpoints", `Flashpoints · Non-War (${flash})`],
      ["events", `Kinetic Dispatches (${events.length})`],
      ["unrest", `Unrest & Turmoil · Non-War (${unrest.length})`],
    ];
  }
  if (layer === "refineries") {
    const refs = overview?.refineries || [];
    const oil = refs.filter((r) => r.category === "oil").length;
    const petro = refs.filter((r) => r.category === "petrochem").length;
    const gas = refs.filter((r) => r.category === "gas").length;
    const ree = refs.filter((r) => r.category === "ree").length;
    const metals = refs.filter((r) => r.category === "metals").length;
    const cnRu = refs.filter((r) => isChinaOrBri(r) || isRussiaOrArctic(r)).length;
    return [
      ["all", `All (${refs.length.toLocaleString("en-US")})`],
      ["oil", `Oil (${oil})`],
      ["petrochem", `Petrochem (${petro})`],
      ["gas", `Gas/LNG (${gas})`],
      ["ree", `REE (${ree})`],
      ["metals", `Metals (${metals})`],
      ["cn-ru", `CN & RU (${cnRu})`],
    ];
  }
  if (layer === "fabs") {
    const fm = overview?.fabMinerals || [];
    const fabs = fm.filter((f) => f.category === "fab").length;
    const bat = fm.filter((f) => f.category === "battery").length;
    const reeU = fm.filter((f) => f.category === "ree_uranium").length;
    const cu = fm.filter((f) => f.category === "copper").length;
    const ore = fm.filter((f) => f.category === "bauxite_iron").length;
    const cnRu = fm.filter((f) => isChinaOrBri(f) || isRussiaOrArctic(f)).length;
    return [
      ["all", `All (${fm.length.toLocaleString("en-US")})`],
      ["fab", `Semi Fabs (${fabs})`],
      ["battery", `Battery/Li (${bat})`],
      ["ree_uranium", `REE/U (${reeU})`],
      ["copper", `Copper (${cu})`],
      ["bauxite_iron", `Bauxite/Fe (${ore})`],
      ["cn-ru", `CN & RU (${cnRu})`],
    ];
  }
  if (layer === "vessels") {
    const v = overview?.vessels || [];
    const tankers = v.filter((x) => x.vesselClass === "tanker").length;
    const lng = v.filter((x) => x.vesselClass === "lng").length;
    const cargo = v.filter((x) => x.vesselClass === "container" || x.vesselClass === "cargo").length;
    const laden = v.filter((x) => x.draught >= 11).length;
    const ru = v.filter((x) => isRussiaOrArctic(x) || x.flag === "RU").length;
    const cn = v.filter((x) => isChinaOrBri(x) || x.flag === "CN" || x.flag === "HK").length;
    return [
      ["all", `All (${v.length})`],
      ["tanker", `Tankers (${tankers})`],
      ["lng", `LNG/Gas (${lng})`],
      ["cargo", `Cargo (${cargo})`],
      ["laden", `Draught ≥11 m (${laden})`],
      ["russia", `Russia/Baltic (${ru})`],
      ["china", `China/APAC (${cn})`],
    ];
  }
  if (layer === "chokepoints") {
    const cps = overview?.maritimeChokepoints || [];
    const disrupted = cps.filter(
      (c) => Number.isFinite(c.deltaVsBaselinePct) && c.deltaVsBaselinePct <= -15,
    ).length;
    return [
      ["all", `All (${cps.length})`],
      ["disrupted", `Disrupted (${disrupted})`],
      ["energy", "Oil & LNG"],
      ["containers", "Containers"],
      ["bulk", "Grain & Bulk"],
    ];
  }
  if (layer === "cloud") {
    const regions = overview?.cloudRegions || [];
    const ai = regions.filter((r) => r.isAiSupercluster).length;
    const ixps = (overview?.topIxps || []).length;
    const dcs = (overview?.dcFacilities || []).length;
    const cnRu = regions.filter((r) => isChinaOrBri(r) || isRussiaOrArctic(r)).length;
    return [
      ["hubs", `Cloud & AI (${regions.length})`],
      ["ai", `GW Campuses (${ai})`],
      ["ixps", `Live IXPs (${ixps})`],
      ["dcs", `Data Centers (${dcs.toLocaleString("en-US")})`],
      ["cn-ru", `China & Russia (${cnRu})`],
    ];
  }
  if (layer === "energy") {
    const pipes = overview?.pipelines || [];
    const hubs = overview?.energyTerminals || [];
    const lng = (overview?.gieLngTerminals || []).length;
    const stor = (overview?.gieStorageFacilities || []).length;
    const cnRu =
      pipes.filter((p) => isChinaOrBri(p) || isRussiaOrArctic(p)).length +
      hubs.filter((h) => isChinaOrBri(h) || isRussiaOrArctic(h)).length;
    return [
      ["pipelines", `Pipelines & HVDC (${pipes.length})`],
      ["hubs", `Global Hubs (${hubs.length})`],
      ["lng", `EU LNG Live (${lng})`],
      ["storage", `EU Gas Storage (${stor})`],
      ["cn-ru", `China & Russia (${cnRu})`],
    ];
  }
  if (layer === "subsea") {
    const cables = dedupeSubseaCables(overview?.subseaCables || []);
    const flagship = cables.filter((c) => Number.isFinite(c.capacityTbps) && c.capacityTbps > 0).length;
    const majorCls = (overview?.subseaLandings || []).length;
    const allLp = (overview?.subseaLandingPoints || []).length;
    return [
      ["flagship", `Flagship Tbps (${flagship})`],
      ["cables", `All Cables (${cables.length})`],
      ["major-cls", `Major CLS (${majorCls})`],
      ["landings", `All Landings (${allLp.toLocaleString("en-US")})`],
    ];
  }
  return [];
}

function buildDirectoryRows({
  pageSize = DIR_ROW_CAP,
  layer,
  subTab,
  query = "",
  sortBy = "",
  overview = null,
  weatherSummary = null,
  satSummary = null,
  satTelemetry = null,
  starlinkMatches = null,
  selectedId = null,
}) {
  const ql = String(query || "").trim().toLowerCase();
  const activeTab = subTab || dirDefaultSubTab(layer);
  const activeSort = sortBy || dirDefaultSort(layer);
  const rows = [];

  if (layer === "satellites") {
    if (activeTab === "starlink") {
      const slList = Array.isArray(starlinkMatches) ? starlinkMatches : [];
      for (const s of slList) {
        const tag = s.isDtc ? "DIRECT-TO-CELL" : s.isRaising ? "RAISING / TRAIN" : s.shellLabel.toUpperCase();
        const tagCls = s.isDtc ? "is-live" : s.isRaising ? "is-oil" : "is-subsea";
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === s.id ? "is-selected" : ""}" data-starlink-jump="${esc(s.id)}" data-hover-marker="${esc(s.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(s.name)}</strong>
                <span class="globe-dir-sub-tag ${tagCls}">${esc(tag)}</span>
              </div>
              <div class="globe-dir-row-sub">NORAD ${esc(String(s.noradId))}${s.objectId ? ` · Launch ${esc(s.objectId)}` : ""} · ${Number.isFinite(s.incDeg) ? `${s.incDeg.toFixed(1)}° inc` : ""} · ${esc(s.shellFullLabel)}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>~${s.meanAltKm} km</strong>
                <span>${s.periodMin}m</span>
              </div>
              <div class="globe-dir-metric-sub">Trace Orbit</div>
            </div>
          </button>`,
        });
      }
      return {
        totalMatched:
          !ql && (satTelemetry?.starlink?.totalCount || 0) > rows.length
            ? satTelemetry.starlink.totalCount
            : rows.length,
        rows: rows.slice(0, pageSize),
      };
    }

    if (activeTab === "gateways") {
      const filtered = STARLINK_GATEWAYS.filter(
        (g) =>
          !ql ||
          `${g.name} ${g.shortName} ${g.region} ${g.country} ${g.authority} ${g.kind} ${g.notes}`
            .toLowerCase()
            .includes(ql),
      );
      for (const g of filtered) {
        const isPop = g.kind === "pop";
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === g.id ? "is-selected" : ""}" data-starlink-gateway="${esc(g.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(g.name)}</strong>
                <span class="globe-dir-sub-tag ${isPop ? "is-live" : "is-oil"}">${isPop ? "BACKBONE POP" : "KA GATEWAY"}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(g.region)} (${esc(g.country)}) · ${esc(g.authority)} · ${esc(g.notes.slice(0, 72))}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>Trace Beams</strong>
              </div>
              <div class="globe-dir-metric-sub">${esc(formatCoords(g.lat, g.lon))}</div>
            </div>
          </button>`,
        });
      }
      return { totalMatched: rows.length, rows: rows.slice(0, pageSize) };
    }

    if (activeTab === "orbits") {
      const sats = [...(satTelemetry?.satellites || [])];
      const filtered = sats.filter(
        (s) =>
          !ql ||
          `${s.name} ${s.shortName} ${s.agency} ${s.sensor} ${s.role} ${s.resolution} ${s.noradId}`
            .toLowerCase()
            .includes(ql),
      );
      filtered.sort(
        (a, b) =>
          Number(a.role === "geo") - Number(b.role === "geo") ||
          String(a.name).localeCompare(String(b.name)),
      );
      for (const s of filtered) {
        const roleTag =
          s.role === "sar"
            ? "SAR RADAR"
            : s.role === "optical"
              ? "10M OPTICAL"
              : s.role === "geo"
                ? "GEO RING"
                : "STATION";
        const tagCls =
          s.role === "sar"
            ? "is-oil"
            : s.role === "optical"
              ? "is-subsea"
              : s.role === "geo"
                ? "is-ai"
                : "is-live";
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === s.id ? "is-selected" : ""}" data-sat-jump="${esc(s.id)}" data-hover-marker="${esc(s.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(s.name)}</strong>
                <span class="globe-dir-sub-tag ${tagCls}">${esc(roleTag)}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(s.agency)} · ${esc(s.sensor)} (${esc(s.resolution || s.cadence)}) · ${esc(s.sunlight?.label || "Orbiting")}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${Number.isFinite(s.altKm) ? `${Math.round(s.altKm).toLocaleString("en-US")} km` : "—"}</strong>
                ${Number.isFinite(s.velKmh) ? `<span>${s.velKmh.toLocaleString("en-US")} km/h</span>` : ""}
              </div>
              <div class="globe-dir-metric-sub">${esc(formatCoords(s.lat, s.lon))}</div>
            </div>
          </button>`,
        });
      }
      return { totalMatched: rows.length, rows: rows.slice(0, pageSize) };
    }

    const baseList =
      activeTab === "global"
        ? [...(satSummary?.firms?.thermalPoints || [])]
        : [...(satSummary?.firms?.thermalHubAlerts || [])];
    const filtered = baseList.filter((t) => {
      if (!ql) return true;
      return `${t.region} ${t.nearHub?.name || ""} ${t.nearHub?.category || ""} ${(t.nearHub?.symbols || []).join(" ")} ${t.severity}`
        .toLowerCase()
        .includes(ql);
    });
    if (activeSort === "hits") {
      filtered.sort((a, b) => (b.count || 0) - (a.count || 0) || (b.maxFrp || 0) - (a.maxFrp || 0));
    } else {
      filtered.sort((a, b) => (b.maxFrp || 0) - (a.maxFrp || 0) || (b.totalFrp || 0) - (a.totalFrp || 0));
    }
    for (const t of filtered) {
      const cat = t.nearHub?.category || "Wildfire";
      const tagCls =
        t.severity === "critical" || cat === "Conflict"
          ? "is-critical"
          : cat === "Refinery" || cat === "Energy"
            ? "is-oil"
            : "is-subsea";
      const syms = (t.nearHub?.symbols || []).slice(0, 4).join(", ");
      rows.push({
        html: `<button type="button" class="globe-dir-row ${selectedId === t.id ? "is-selected" : ""}" data-sat-open-thermal="${esc(t.id)}">
          <div class="globe-dir-row-main">
            <div class="globe-dir-row-title">
              <strong>${esc(t.nearHub ? `${t.nearHub.name} (${t.nearHub.km} km)` : `Thermal Cluster · ${t.region}`)}</strong>
              <span class="globe-dir-sub-tag ${tagCls}">${esc(cat.toUpperCase())}</span>
            </div>
            <div class="globe-dir-row-sub">${esc(t.region)} · ${t.count} VIIRS 375m hits · ${t.totalFrp} MW total${syms ? ` · ${esc(syms)}` : ""}</div>
          </div>
          <div class="globe-dir-row-metrics">
            <div class="globe-dir-metric-top">
              <strong>${t.maxFrp} MW</strong>
              <span>${t.dayNight === "N" ? "Night" : "Day"}</span>
            </div>
            <div class="globe-dir-metric-sub">Inspect 10m Pass</div>
          </div>
        </button>`,
      });
    }
    return { totalMatched: rows.length, rows: rows.slice(0, pageSize) };
  }

  if (layer === "macro") {
    const analytics = overview?.macroAnalytics || {};
    const banks = analytics.centralBankMatrix || [];
    const ecbPulse = analytics.ecbPulse || {};
    const sp = analytics.spreads || {};
    const allInds = overview?.macroIndicators || [];
    const providerHealth = overview?.macroProviderHealth || {};

    if (activeTab === "banks") {
      let list = banks.filter(
        (b) =>
          !ql ||
          `${b.bank} ${b.shortName} ${b.region} ${b.currency} ${b.stance} ${b.cycle} ${b.policyProvider || ""} ${b.inflationProvider || ""}`
            .toLowerCase()
            .includes(ql),
      );
      if (activeSort === "real") {
        list = [...list].sort((a, b) => (b.realRate ?? -99) - (a.realRate ?? -99));
      } else if (activeSort === "cpi") {
        list = [...list].sort((a, b) => (b.inflation ?? -99) - (a.inflation ?? -99));
      } else if (activeSort === "y10") {
        list = [...list].sort((a, b) => (b.yield10y ?? -99) - (a.yield10y ?? -99));
      } else {
        list = [...list].sort((a, b) => (b.policyRate ?? -99) - (a.policyRate ?? -99));
      }

      for (const b of list) {
        const stanceCls = stanceBadgeClass(b.stance);
        const moveTxt =
          b.lastMoveBps != null && b.lastMoveBps !== 0
            ? `${b.lastMoveBps > 0 ? "+" : ""}${b.lastMoveBps}bp`
            : "Hold";
        const spark =
          b.policySparkline?.length >= 4
            ? renderSparklineSVG(b.policySparkline, {
                accent: "#f3cf74",
                height: 20,
                width: 72,
                animate: false,
              })
            : "";
        const actionAttrs = b.nodeId
          ? `data-focus-marker="${esc(b.nodeId)}" data-hover-marker="${esc(b.nodeId)}"`
          : `data-wx-fly="${b.lat},${b.lon},1.9,${esc(b.shortName)}"`;
        rows.push({
          html: `<button type="button" class="globe-dir-row ${b.nodeId && selectedId === b.nodeId ? "is-selected" : ""}" ${actionAttrs}>
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(b.shortName)} · ${esc(b.region)}</strong>
                <span class="globe-cb-stance-pill ${stanceCls}">${esc(b.stance)}</span>
                <span class="globe-dir-sub-tag">${esc(b.cycle)} (${esc(moveTxt)})</span>
              </div>
              <div class="globe-dir-row-sub">
                ${esc(b.bank)} · Policy ${esc(shortProviderLabel(b.policyProvider))} (${esc(formatObsDate(b.policyDate))}) · CPI ${b.inflation != null ? `${b.inflation.toFixed(2)}%` : "—"} (${esc(shortProviderLabel(b.inflationProvider))})${b.yield10y != null ? ` · 10Y ${b.yield10y.toFixed(2)}%` : ""}
              </div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${b.policyRate != null ? `${b.policyRate.toFixed(2)}%` : "—"}</strong>
                <em class="globe-macro-real-val ${b.realRate != null ? (b.realRate >= 0.25 ? "is-pos" : b.realRate <= -0.5 ? "is-neg" : "") : ""}">Real ${b.realRate != null ? `${b.realRate > 0 ? "+" : ""}${b.realRate.toFixed(2)}%` : "—"}</em>
              </div>
              <div class="globe-dir-metric-sub">${spark || esc(b.currency)}</div>
            </div>
          </button>`,
        });
      }
    } else if (activeTab === "ecb") {
      if (!ql || "ecb eurozone corridor deposit mrr mlf estr hicp spread bund".includes(ql)) {
        rows.push({
          html: `<div class="globe-dir-summary-card">
            <div class="globe-dir-summary-head">
              <strong>ECB Monetary Transmission &amp; Eurozone Corridor</strong>
              <button type="button" class="globe-inline-matrix-btn" data-focus-marker="frankfurt-ecb">Fly to Frankfurt ${icon("arrowRight")}</button>
            </div>
            <div class="globe-dir-summary-grid">
              <div><span>Deposit (DFR)</span><strong>${ecbPulse.dfr != null ? `${ecbPulse.dfr.toFixed(2)}%` : "—"}</strong></div>
              <div><span>Main Refi (MRR)</span><strong>${ecbPulse.mrr != null ? `${ecbPulse.mrr.toFixed(2)}%` : "—"}</strong></div>
              <div><span>Marginal (MLF)</span><strong>${ecbPulse.mlf != null ? `${ecbPulse.mlf.toFixed(2)}%` : "—"}</strong></div>
              <div><span>€STR Overnight</span><strong>${ecbPulse.estr != null ? `${ecbPulse.estr.toFixed(2)}%` : "—"}</strong></div>
              <div><span>HICP Headline</span><strong>${ecbPulse.hicpHeadline != null ? `${ecbPulse.hicpHeadline.toFixed(2)}%` : "—"}</strong></div>
              <div><span>HICP Core</span><strong>${ecbPulse.hicpCore != null ? `${ecbPulse.hicpCore.toFixed(2)}%` : "—"}</strong></div>
              <div><span>ECB Real Rate</span><strong>${ecbPulse.realPolicyRate != null ? `${ecbPulse.realPolicyRate > 0 ? "+" : ""}${ecbPulse.realPolicyRate.toFixed(2)}%` : "—"}</strong></div>
              <div><span>EU 10Y AAA</span><strong>${ecbPulse.yield10y != null ? `${ecbPulse.yield10y.toFixed(2)}%` : "—"}</strong></div>
              <div><span>Fed–ECB Spread</span><strong>${sp.fedEcbBps != null ? `${sp.fedEcbBps >= 0 ? "+" : ""}${sp.fedEcbBps} bp` : "—"}</strong></div>
              <div><span>US–EU 10Y</span><strong>${sp.usEu10yBps != null ? `${sp.usEu10yBps >= 0 ? "+" : ""}${sp.usEu10yBps} bp` : "—"}</strong></div>
              <div><span>Euro Real GDP</span><strong>${ecbPulse.gdpYoy != null ? `${ecbPulse.gdpYoy.toFixed(1)}%` : "—"}</strong></div>
              <div><span>Eurosystem BS</span><strong>${ecbPulse.balanceSheetEurTn != null ? `€${ecbPulse.balanceSheetEurTn.toFixed(2)}T` : "—"}</strong></div>
            </div>
          </div>`,
        });
      }
      const euroInds = allInds.filter(
        (i) =>
          /euro/i.test(i.region || "") &&
          (!ql ||
            `${i.label} ${i.id} ${i.group} ${i.provider || ""}`.toLowerCase().includes(ql)),
      );
      for (const ind of euroInds) {
        const delta = formatMacroDelta(ind);
        const spark =
          ind.points?.length >= 4
            ? renderSparklineSVG(ind.points.slice(-18), {
                accent: "#f3cf74",
                height: 20,
                width: 74,
                animate: false,
              })
            : "";
        rows.push({
          html: `<a class="globe-dir-row is-ext-link" href="${esc(ind.source || "#")}" target="_blank" rel="noopener noreferrer">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(ind.label)}</strong>
                <span class="globe-dir-sub-tag">${esc(shortProviderLabel(ind.provider))}</span>
                <span class="globe-dir-sub-tag">${esc(ind.group || "Macro")}</span>
              </div>
              <div class="globe-dir-row-sub">Series ${esc(ind.id)} · ${esc(observationLabel(ind.id, ind.date, "Observed " + (formatObsDate(ind.date) || "—")))} · ${esc(ind.provider || "ECB Data Portal")}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${esc(formatMacroVal(ind))}</strong>
                ${delta ? `<em class="globe-macro-chg">${esc(delta)}</em>` : ""}
              </div>
              <div class="globe-dir-metric-sub">${spark || esc(ind.unit || "")}</div>
            </div>
          </a>`,
        });
      }
    } else if (activeTab === "indicators") {
      const matched = allInds.filter(
        (i) =>
          !ql ||
          `${i.label} ${i.id} ${i.region} ${i.group} ${i.provider || ""}`
            .toLowerCase()
            .includes(ql),
      );
      for (const ind of matched) {
        const delta = formatMacroDelta(ind);
        const spark =
          ind.points?.length >= 4
            ? renderSparklineSVG(ind.points.slice(-18), {
                accent: "#f3cf74",
                height: 18,
                width: 68,
                animate: false,
              })
            : "";
        rows.push({
          html: `<a class="globe-dir-row is-ext-link" href="${esc(ind.source || "#")}" target="_blank" rel="noopener noreferrer">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(ind.label)}</strong>
                <span class="globe-dir-sub-tag">${esc(ind.region || "Global")}</span>
                <span class="globe-dir-sub-tag">${esc(shortProviderLabel(ind.provider))}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(ind.group || "Macro")} · ${esc(ind.id)} · ${esc(observationLabel(ind.id, ind.date, "Observed " + (formatObsDate(ind.date) || "—")))}${ind.stale ? " · Stale" : ""}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${esc(formatMacroVal(ind))}</strong>
                ${delta ? `<em class="globe-macro-chg">${esc(delta)}</em>` : ""}
              </div>
              <div class="globe-dir-metric-sub">${spark || esc(ind.unit || "")}</div>
            </div>
          </a>`,
        });
      }
    } else if (activeTab === "sources") {
      const cbTotal = overview?.macroAnalytics?.centralBankMatrix?.length || 11;
      const PROVIDER_META = [
        ["ecb", "ECB Data Portal (SDMX REST)", "Policy corridor (DFR/MRR/MLF), HICP Headline & Core, AAA Yield Curve, €STR, Euribor, M3, Eurosystem BS, Unemployment", "https://data.ecb.europa.eu/"],
        ["eurostat", "Eurostat Dissemination API", "Eurozone EA20 Quarterly Real GDP YoY (namq_10_gdp)", "https://ec.europa.eu/eurostat/"],
        ["bis", "Bank for International Settlements (SDMX)", `Daily/Monthly Central Bank Policy Rates (WS_CBPOL) & Monthly CPI YoY (WS_LONG_CPI) across ${cbTotal} major economies`, "https://data.bis.org/"],
        ["usOfficial", "US Official Agencies (NY Fed · Treasury · BLS · Fed · BEA · CBOE)", "EFFR, SOFR, Daily Treasury Curve (2Y/10Y/10Y-2Y), BLS CPI & Unemployment, Fed H.4.1/H.6/H.10/SLOOS, BEA Core PCE & Real GDP, CBOE VIX", "https://www.newyorkfed.org/markets/reference-rates"],
        ["ukOfficial", "Bank of England IADB & UK ONS", "BoE Official Bank Rate (IUDBEDR), UK 10Y Gilt Yield (IUDMNPY), UK ONS Monthly CPI YoY (D7G7)", "https://www.bankofengland.co.uk/statistics"],
        ["jpOfficial", "Japan Ministry of Finance", "Daily Japanese Government Bond (JGB) 10Y Benchmark Yield Curve", "https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/"],
        ["ofr", "US Treasury Office of Financial Research", "Daily Global Financial Stress Index (OFR FSI)", "https://www.financialresearch.gov/financial-stress-index/"],
        ["fred", "St. Louis Fed FRED (Edge-Cached)", "ICE BofA High-Yield OAS (BAMLH0A0HYM2), Chicago Fed NFCI, Europe Brent Spot FOB & automatic failover", "https://fred.stlouisfed.org/"],
      ];
      for (const [key, title, desc, url] of PROVIDER_META) {
        if (ql && !`${title} ${desc} ${key}`.toLowerCase().includes(ql)) continue;
        const h = providerHealth[key] || { status: "live", available: 0, total: 0 };
        const badgeCls =
          h.status === "live"
            ? "is-live"
            : h.status === "degraded"
              ? "is-oil"
              : "is-critical";
        rows.push({
          html: `<a class="globe-dir-row is-ext-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(title)}</strong>
                <span class="globe-dir-sub-tag ${badgeCls}">${esc(String(h.status || "ready").toUpperCase())}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(desc)}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${h.total ? `${h.available}/${h.total}` : "Active"}</strong>
              </div>
              <div class="globe-dir-metric-sub">Official Primary</div>
            </div>
          </a>`,
        });
      }
    }
    return { totalMatched: rows.length, rows: rows.slice(0, pageSize) };
  }

  if (layer === "weather") {
    const wx = weatherSummary || {};
    if (activeTab === "macro") {
      for (const r of wx.regionalIndices || []) {
        if (ql && !`${r.name} ${r.regime} ${r.detail} ${(r.symbols || []).join(" ")}`.toLowerCase().includes(ql)) {
          continue;
        }
        const tagCls = r.severity === "critical" ? "is-critical" : r.severity === "elevated" ? "is-oil" : "is-subsea";
        rows.push({
          html: `<button type="button" class="globe-dir-row" data-wx-fly="${r.lat},${r.lon},1.68,${esc(r.name)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(r.name)}</strong>
                <span class="globe-dir-sub-tag ${tagCls}">${esc(r.regime)}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(r.detail)} · Tickers: ${esc((r.symbols || []).join(", "))}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${esc(r.headlineMetric)}</strong>
              </div>
              <div class="globe-dir-metric-sub">72h Meteogram</div>
            </div>
          </button>`,
        });
      }
    } else if (activeTab === "alerts") {
      for (const a of wx.alerts || []) {
        if (ql && !`${a.name} ${a.category} ${a.headline} ${a.country || ""} ${a.provenance}`.toLowerCase().includes(ql)) {
          continue;
        }
        const tagCls = a.severity === "critical" ? "is-critical" : a.severity === "elevated" ? "is-oil" : "is-subsea";
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === a.id ? "is-selected" : ""}" data-focus-marker="${esc(a.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(a.name)}</strong>
                <span class="globe-dir-sub-tag ${tagCls}">${esc(a.code || a.category)}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(a.provenance)} · ${esc(a.headline || a.summary || "")}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${esc(a.alertLevel || (a.windKt ? `${a.windKt} kt` : "Active"))}</strong>
              </div>
              <div class="globe-dir-metric-sub">${esc(formatCoords(a.lat, a.lon))}</div>
            </div>
          </button>`,
        });
      }
    } else if (activeTab === "centers") {
      for (const c of wx.pressureCenters || []) {
        if (ql && !`${c.name} ${c.region} ${c.kind} ${c.hpa}`.toLowerCase().includes(ql)) continue;
        const tagCls = c.kind === "L" ? "is-critical" : "is-subsea";
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === c.id ? "is-selected" : ""}" data-focus-marker="${esc(c.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(c.name)}</strong>
                <span class="globe-dir-sub-tag ${tagCls}">${c.kind === "L" ? "LOW CYCLONE" : "HIGH RIDGE"}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(c.region)} · Max surrounding wind ${c.maxWindKt} kt</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${c.hpa} hPa</strong>
              </div>
              <div class="globe-dir-metric-sub">${esc(formatCoords(c.lat, c.lon))}</div>
            </div>
          </button>`,
        });
      }
    } else {
      // Supply Risk (default)
      for (const a of wx.assetImpacts || []) {
        if (ql && !`${a.name} ${a.category} ${a.region} ${(a.symbols || []).join(" ")} ${(a.reasons || []).join(" ")}`.toLowerCase().includes(ql)) {
          continue;
        }
        const tagCls = a.riskLevel === "critical" ? "is-critical" : a.riskLevel === "elevated" ? "is-oil" : a.riskLevel === "advisory" ? "is-gas" : "is-subsea";
        rows.push({
          html: `<button type="button" class="globe-dir-row" data-wx-fly="${a.lat},${a.lon},1.55,${esc(a.name)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(a.name)}</strong>
                <span class="globe-dir-sub-tag ${tagCls}">${esc(a.category)}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(a.reasons?.[0] || "Nominal")} · Now ${a.now?.tempC > 0 ? "+" : ""}${a.now?.tempC}°C, ${Math.round(a.now?.windKt || 0)} kt ${esc(a.now?.windCompass || "")} · 72h peak ${Math.round(a.peak48h?.windKt || 0)} kt${a.symbols?.length ? ` · ${esc(a.symbols.slice(0, 3).join(", "))}` : ""}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${a.riskScore}/100</strong>
              </div>
              <div class="globe-dir-metric-sub">${esc(a.riskLevel.toUpperCase())}</div>
            </div>
          </button>`,
        });
      }
    }
  }

  if (layer === "conflicts") {
    if (activeTab === "unrest") {
      let evs = [...(overview?.conflictUnrestEvents || [])];
      if (ql) {
        evs = evs.filter((e) =>
          `${e.name || ""} ${e.headline || ""} ${e.provenance || ""} ${e.subType || ""}`
            .toLowerCase()
            .includes(ql),
        );
      }
      for (const e of evs) {
        const hasCoords = Number.isFinite(e.lat) && Number.isFinite(e.lon);
        const inner = `<div class="globe-dir-row-main">
            <div class="globe-dir-row-title">
              <strong>${esc(e.headline || e.name)}</strong>
              <span class="globe-dir-sub-tag is-unrest">NON-WAR · CIVIL UNREST</span>
            </div>
            <div class="globe-dir-row-sub">${esc(e.provenance || "OSINT")} · Internal protests, riots, or domestic turmoil (excluded from armed-conflict layer) · ${esc(formatRelativeTime(e.publishedAt) || "Live")}</div>
          </div>
          <div class="globe-dir-row-metric">
            <strong>${esc(e.name || "Domestic")}</strong>
            <span>${hasCoords ? esc(formatCoords(e.lat, e.lon)) : "Non-War"}</span>
          </div>`;
        rows.push({
          html: hasCoords
            ? `<button type="button" class="globe-dir-row ${selectedId === e.id ? "is-selected" : ""}" data-focus-marker="${esc(e.id)}">${inner}</button>`
            : e.url
              ? `<a class="globe-dir-row" href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
              : `<div class="globe-dir-row">${inner}</div>`,
        });
      }
    } else if (activeTab === "events") {
      let evs = [...(overview?.conflictEvents || [])];
      if (ql) {
        evs = evs.filter((e) =>
          `${e.name || ""} ${e.headline || ""} ${e.theaterName || ""} ${e.provenance || ""} ${e.subType || ""}`
            .toLowerCase()
            .includes(ql),
        );
      }
      for (const e of evs) {
        const isFlashAct = e.eventCategory === "flashpoint_activity";
        const ver = formatConflictVerificationBadge(e);
        const gp = formatGeoPrecisionBadge(e.geoPrecision);
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === e.id ? "is-selected" : ""}" data-focus-marker="${esc(e.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(e.headline || e.name)}</strong>
                <span class="globe-dir-sub-tag ${isFlashAct ? "is-flashpoint" : "is-critical"}">${esc(isFlashAct ? "FLASHPOINT" : (e.conflictKind || "KINETIC").toUpperCase())}</span>
                <span class="globe-dir-sub-tag ${esc(ver.cls)}">${esc(ver.label.split("·")[0].trim())}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(e.provenance || "OSINT")}${e.corroboratingSources > 1 ? ` · ${e.corroboratingSources} sources` : ""}${e.theaterName ? ` · ${esc(e.theaterName)}` : ""}${gp ? ` · ${esc(gp.label)}` : ""} · ${esc(formatRelativeTime(e.publishedAt) || "Live")}</div>
            </div>
            <div class="globe-dir-row-metric">
              <strong>${esc(e.theaterName || "Verified")}</strong>
              <span>${esc(formatCoords(e.lat, e.lon))}</span>
            </div>
          </button>`,
        });
      }
    } else {
      let items = [...(overview?.conflictTheaters || [])];
      if (activeTab === "wars") items = items.filter((t) => t.status === "war");
      else if (activeTab === "insurgencies")
        items = items.filter((t) => t.status === "active" || t.status === "emerging");
      else if (activeTab === "flashpoints")
        items = items.filter((t) => t.status === "flashpoint" || t.status === "escalated");
      if (ql) {
        items = items.filter((t) =>
          `${t.name} ${t.region} ${t.belligerents.join(" ")} ${t.commodities.join(" ")} ${t.terrainFactor || ""}`
            .toLowerCase()
            .includes(ql),
        );
      }
      items.sort((a, b) => (b.intensity || 0) - (a.intensity || 0));
      for (const t of items) {
        const markerId = `conflict:${t.id}`;
        const tagCls =
          t.status === "war"
            ? "is-critical"
            : t.status === "active" || t.status === "emerging"
              ? "is-oil"
              : "is-flashpoint";
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === markerId ? "is-selected" : ""}" data-focus-marker="${esc(markerId)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(t.name)}</strong>
                <span class="globe-dir-sub-tag ${tagCls}">${esc(formatConflictStatusBadge(t.status))}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(t.region)} · ${esc(t.belligerents.slice(0, 2).join(" vs "))}${t.liveEventCount ? ` · ${t.liveEventCount} verified dispatches` : ""}</div>
            </div>
            <div class="globe-dir-row-metric">
              <strong>${t.intensity}/100</strong>
              <span>${esc(t.since)}</span>
            </div>
          </button>`,
        });
      }
    }
  }

  if (layer === "refineries") {
    let items = [...(overview?.refineries || [])];
    if (activeTab === "oil") items = items.filter((r) => r.category === "oil");
    else if (activeTab === "petrochem") items = items.filter((r) => r.category === "petrochem");
    else if (activeTab === "gas") items = items.filter((r) => r.category === "gas");
    else if (activeTab === "ree") items = items.filter((r) => r.category === "ree");
    else if (activeTab === "metals") items = items.filter((r) => r.category === "metals");
    else if (activeTab === "cn-ru")
      items = items.filter((r) => isChinaOrBri(r) || isRussiaOrArctic(r));
    if (ql) {
      items = items.filter((r) =>
        `${r.name} ${r.operator} ${r.country} ${r.region} ${r.category} ${r.subCategory} ${r.capacity} ${(r.inputs || []).join(" ")} ${(r.outputs || []).join(" ")}`
          .toLowerCase()
          .includes(ql),
      );
    }
    items.sort(
      (a, b) =>
        Number(Boolean(b.flagship)) - Number(Boolean(a.flagship)) ||
        (b.capacityNumeric || 0) - (a.capacityNumeric || 0),
    );
    for (const r of items) {
      const catCls =
        r.category === "ree"
          ? "is-ree"
          : r.category === "metals"
            ? "is-power"
            : r.category === "petrochem"
              ? "is-container"
              : r.category === "gas"
                ? "is-gas"
                : "is-oil";
      const catLbl =
        r.category === "ree"
          ? "REE"
          : r.category === "metals"
            ? "METALS"
            : r.category === "petrochem"
              ? "PETRO"
              : r.category === "gas"
                ? "GAS/LNG"
                : "OIL";
      const outSummary = (r.outputs || []).slice(0, 2).join(" · ");
      rows.push({
        html: `<button type="button" class="globe-dir-row ${selectedId === r.id ? "is-selected" : ""}" data-focus-marker="${esc(r.id)}">
          <div class="globe-dir-row-main">
            <div class="globe-dir-row-title">
              <strong>${esc(r.name)}</strong>
              <span class="globe-dir-sub-tag ${catCls}">${catLbl}</span>
              <span class="globe-dir-sub-tag">${esc(r.country || "Global")}</span>
            </div>
            <div class="globe-dir-row-sub">${esc(r.operator || "Refinery")}${r.utilizationPct ? ` · ${r.utilizationPct}% util` : ""}${outSummary ? ` · Out: ${esc(outSummary)}` : ""}</div>
          </div>
          <div class="globe-dir-row-metrics">
            <div class="globe-dir-metric-top">
              <strong>${esc(r.capacity || "Active")}</strong>
            </div>
            ${r.co2eMtYr ? `<div class="globe-dir-metric-sub">${esc(r.co2eMtYr)}</div>` : ""}
          </div>
        </button>`,
      });
    }
  } else if (layer === "fabs") {
    let items = [...(overview?.fabMinerals || [])];
    if (activeTab === "fab") items = items.filter((f) => f.category === "fab");
    else if (activeTab === "battery") items = items.filter((f) => f.category === "battery");
    else if (activeTab === "ree_uranium") items = items.filter((f) => f.category === "ree_uranium");
    else if (activeTab === "copper") items = items.filter((f) => f.category === "copper");
    else if (activeTab === "bauxite_iron") items = items.filter((f) => f.category === "bauxite_iron");
    else if (activeTab === "cn-ru")
      items = items.filter((f) => isChinaOrBri(f) || isRussiaOrArctic(f));
    if (ql) {
      items = items.filter((f) =>
        `${f.name} ${f.operator || ""} ${f.country || ""} ${f.region || ""} ${f.subType || ""} ${f.nodeSpec || ""} ${f.capacity || ""} ${(f.outputs || []).join(" ")}`
          .toLowerCase()
          .includes(ql),
      );
    }
    items.sort(
      (a, b) =>
        Number(Boolean(b.flagship)) - Number(Boolean(a.flagship)) ||
        Number(b.category === "fab") - Number(a.category === "fab") ||
        (b.activityNumeric || 0) - (a.activityNumeric || 0),
    );
    for (const f of items) {
      const catCls =
        f.category === "fab"
          ? "is-ree"
          : f.category === "battery"
            ? "is-power"
            : f.category === "ree_uranium"
              ? "is-lng"
              : f.category === "copper"
                ? "is-oil"
                : "is-gas";
      const catLbl =
        f.category === "fab"
          ? "FAB"
          : f.category === "battery"
            ? "BATTERY"
            : f.category === "ree_uranium"
              ? "REE/U"
              : f.category === "copper"
                ? "COPPER"
                : "ORE";
      rows.push({
        html: `<button type="button" class="globe-dir-row ${selectedId === f.id ? "is-selected" : ""}" data-focus-marker="${esc(f.id)}">
          <div class="globe-dir-row-main">
            <div class="globe-dir-row-title">
              <strong>${esc(f.name)}</strong>
              <span class="globe-dir-sub-tag ${catCls}">${catLbl}</span>
              <span class="globe-dir-sub-tag">${esc(f.country || f.region || "Global")}</span>
            </div>
            <div class="globe-dir-row-sub">${esc(f.operator || f.subType || "Strategic Site")}${f.nodeSpec ? ` · ${esc(f.nodeSpec)}` : ""}</div>
          </div>
          <div class="globe-dir-row-metrics">
            <div class="globe-dir-metric-top">
              <strong>${esc(f.capacity || "Active")}</strong>
            </div>
            ${f.co2eMtYr ? `<div class="globe-dir-metric-sub">${esc(f.co2eMtYr)}</div>` : ""}
          </div>
        </button>`,
      });
    }
  } else if (layer === "vessels") {
    const rawQ = String(query || "").trim();
    const key=vesselQuery(rawQ);
    if (key && !(overview.vessels||[]).some(v=>v[key.type.toLowerCase()]===key.id)) {
      rows.push({
        html: `<button type="button" class="globe-dir-row is-selected" data-open-vessel="${key.id}" data-vessel-name="${key.type} ${key.id}">
          <div class="globe-dir-row-main">
            <div class="globe-dir-row-title">
              <strong>Trace ${key.type} ${key.id}</strong>
              <span class="globe-dir-sub-tag is-subsea">ON-DEMAND AIS</span>
            </div>
            <div class="globe-dir-row-sub">Query Open Waters global AIS network & plot multi-day GPS wake trail</div>
          </div>
          <div class="globe-dir-row-metrics">
            <div class="globe-dir-metric-top"><strong>Trace Live</strong></div>
          </div>
        </button>`,
      });
    }
    let items = [...(overview?.vessels || [])];
    if (activeTab === "tanker") items = items.filter((v) => v.vesselClass === "tanker");
    else if (activeTab === "lng") items = items.filter((v) => v.vesselClass === "lng");
    else if (activeTab === "cargo")
      items = items.filter((v) => v.vesselClass === "container" || v.vesselClass === "cargo");
    else if (activeTab === "laden") items = items.filter((v) => v.draught >= 11);
    else if (activeTab === "russia")
      items = items.filter((v) => isRussiaOrArctic(v) || v.flag === "RU");
    else if (activeTab === "china")
      items = items.filter((v) => isChinaOrBri(v) || v.flag === "CN" || v.flag === "HK");
    if (ql) {
      items = items.filter((v) =>
        `${v.name} ${v.mmsi} ${v.imo} ${v.flag} ${v.destination} ${v.corridor} ${v.region} ${v.vesselClass}`
          .toLowerCase()
          .includes(ql),
      );
    }
    if (activeSort === "speed") items.sort((a, b) => (b.sog || 0) - (a.sog || 0));
    else if (activeSort === "draught") items.sort((a, b) => (b.draught || 0) - (a.draught || 0));
    else if (activeSort === "length") items.sort((a, b) => (b.length || 0) - (a.length || 0));

    for (const v of items) {
      const clsTag =
        v.vesselClass === "lng"
          ? "is-lng"
          : v.vesselClass === "tanker"
            ? "is-oil"
            : v.vesselClass === "container"
              ? "is-subsea"
              : "is-gas";
      const clsLabel =
        v.vesselClass === "lng"
          ? "LNG"
          : v.vesselClass === "tanker"
            ? "TANKER"
            : v.vesselClass === "container"
              ? "CONTAINER"
              : "CARGO";
      const vFlag = resolveVesselFlag(v.flag, v.mmsi);
      const dPct = Number.isFinite(v.draught) ? Math.min(100, Math.round((v.draught / 16.5) * 100)) : 0;
      rows.push({
        html: `<button type="button" class="globe-dir-row ${selectedId === v.id ? "is-selected" : ""}" data-open-vessel="${esc(v.mmsi)}" data-vessel-name="${esc(v.name)}">
          <div class="globe-dir-row-main">
            <div class="globe-dir-row-title">
              <strong>${esc(v.name)}</strong>
              <span class="globe-dir-sub-tag ${clsTag}">${clsLabel}</span>
              ${vFlag ? `<span class="globe-dir-sub-tag is-flag" title="${esc(vFlag.name)} (${esc(vFlag.code)})">${renderMaritimeFlagSvg(vFlag.code, vFlag.name)}<span>${esc(vFlag.code)}</span></span>` : ""}
            </div>
            <div class="globe-dir-row-sub">${esc(ageLabel(v.seenAt))} · ${esc(v.corridor || v.region || "AIS")}${v.destination ? ` -> ${esc(v.destination)}` : ""}${v.imo ? ` · IMO ${esc(v.imo)}` : ` · MMSI ${esc(v.mmsi)}`}</div>
          </div>
          <div class="globe-dir-row-metrics">
            <div class="globe-dir-metric-top">
              <strong>${Number.isFinite(v.sog) ? `${v.sog} kt` : "—"}</strong>
              ${Number.isFinite(v.heading ?? v.cog) && v.sog >= 0.5 ? `<span>${esc(formatHeadingCardinal(v.heading ?? v.cog).replace(" deg ", " "))}</span>` : ""}
              ${Number.isFinite(v.draught) ? `<span>${v.draught}m</span>` : ""}
            </div>
            ${dPct > 0 ? `<div class="globe-dir-mini-bar"><i class="${v.vesselClass === "lng" ? "is-lng" : v.vesselClass === "tanker" ? "is-tanker" : "is-container"}" style="width:${dPct}%"></i></div>` : ""}
          </div>
        </button>`,
      });
    }
  } else if (layer === "chokepoints") {
    let items = [...(overview?.maritimeChokepoints || [])];
    if (activeTab === "disrupted") {
      items = items.filter(
        (c) => Number.isFinite(c.deltaVsBaselinePct) && c.deltaVsBaselinePct <= -15,
      );
    } else if (activeTab === "energy") {
      items = items.filter((c) =>
        `${(c.commodities || []).join(" ")} ${c.tradeShare || ""}`
          .toLowerCase()
          .match(/oil|crude|lng|gas|energy|refined/),
      );
    } else if (activeTab === "containers") {
      items = items.filter((c) =>
        `${(c.commodities || []).join(" ")} ${c.tradeShare || ""}`
          .toLowerCase()
          .match(/container|electronics|auto|machinery|trade/),
      );
    } else if (activeTab === "bulk") {
      items = items.filter((c) =>
        `${(c.commodities || []).join(" ")} ${c.tradeShare || ""}`
          .toLowerCase()
          .match(/grain|wheat|soy|iron|coal|ore|copper|bulk|fertilizer/),
      );
    }
    if (ql) {
      items = items.filter((c) =>
        `${c.name} ${c.shortName} ${c.region} ${c.tradeShare} ${(c.commodities || []).join(" ")} ${(c.industries || []).join(" ")}`
          .toLowerCase()
          .includes(ql),
      );
    }
    items.sort((a, b) => {
      if (activeSort === "cargo") return (b.avg7dTons || 0) - (a.avg7dTons || 0);
      if (activeSort === "disruption")
        return (a.deltaVsBaselinePct ?? 999) - (b.deltaVsBaselinePct ?? 999);
      if (activeSort === "annual") return (b.annualTotal || 0) - (a.annualTotal || 0);
      return (b.avg7dTotal || b.annualTotal / 365 || 0) - (a.avg7dTotal || a.annualTotal / 365 || 0);
    });

    for (const c of items) {
      const targetId = c.canonicalNodeId || c.id;
      const tot = Math.max(1, c.avg7dTotal || 0);
      const tPct = Math.round(((c.avg7dTanker || 0) / tot) * 100);
      const cPct = Math.round(((c.avg7dContainer || 0) / tot) * 100);
      const bPct = Math.round(((c.avg7dBulk || 0) / tot) * 100);
      const oPct = Math.max(0, 100 - tPct - cPct - bPct);
      const delta = c.deltaVsBaselinePct;
      const deltaHtml = Number.isFinite(delta)
        ? `<span class="globe-dir-delta ${delta <= -15 ? "is-drop" : delta >= 15 ? "is-surge" : ""}">${delta >= 0 ? "+" : ""}${delta}%</span>`
        : "";
      const comms = (c.commodities || []).slice(0, 3).join(" · ");
      rows.push({
        html: `<button type="button" class="globe-dir-row ${selectedId === targetId ? "is-selected" : ""}" data-focus-marker="${esc(targetId)}">
          <div class="globe-dir-row-main">
            <div class="globe-dir-row-title">
              <strong>${esc(c.name)}</strong>
              <span class="globe-dir-sub-tag">${esc(c.region || "Global")}</span>
            </div>
            <div class="globe-dir-row-sub">${esc(comms || c.tradeShare || "Maritime chokepoint")}</div>
          </div>
          <div class="globe-dir-row-metrics">
            <div class="globe-dir-metric-top">
              <strong>${Number.isFinite(c.avg7dTotal) ? `${c.avg7dTotal}/d` : "—"}</strong>
              <span>${esc(formatMetricTons(c.avg7dTons))}</span>
              ${deltaHtml}
            </div>
            <div class="globe-dir-mini-bar" title="Vessel mix: Tanker ${tPct}% · Container ${cPct}% · Bulk ${bPct}%">
              <i class="is-tanker" style="width:${tPct}%"></i>
              <i class="is-container" style="width:${cPct}%"></i>
              <i class="is-bulk" style="width:${bPct}%"></i>
              <i class="is-other" style="width:${oPct}%"></i>
            </div>
          </div>
        </button>`,
      });
    }
  } else if (layer === "cloud") {
    if (activeTab === "hubs" || activeTab === "ai" || activeTab === "cn-ru") {
      let items = [...(overview?.cloudRegions || [])];
      if (activeTab === "ai") items = items.filter((r) => r.isAiSupercluster);
      else if (activeTab === "cn-ru") items = items.filter((r) => isChinaOrBri(r) || isRussiaOrArctic(r));
      if (ql) {
        items = items.filter((r) =>
          `${r.name} ${r.code} ${r.region} ${r.subType} ${r.gpuSpec || ""} ${(r.providers || []).join(" ")}`
            .toLowerCase()
            .includes(ql),
        );
      }
      items.sort((a, b) => (b.powerGw || 0) - (a.powerGw || 0));
      for (const r of items) {
        const power = Number.isFinite(r.powerGw)
          ? r.powerGw >= 1
            ? `${r.powerGw.toFixed(1)} GW`
            : `${Math.round(r.powerGw * 1000)} MW`
          : "—";
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === r.id ? "is-selected" : ""}" data-focus-marker="${esc(r.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(r.name)}</strong>
                <span class="globe-dir-sub-tag ${r.isAiSupercluster ? "is-ai" : ""}">${esc(r.isAiSupercluster ? "GW AI" : r.code || "CLOUD")}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(r.gpuSpec || r.subType || r.region || "")}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${esc(power)}</strong>
                ${r.liveIxpPeakTbps ? `<span>${esc(formatTbpsShort(r.liveIxpPeakTbps))}</span>` : `<span>${esc(r.region || "")}</span>`}
              </div>
            </div>
          </button>`,
        });
      }
    } else if (activeTab === "ixps") {
      let items = [...(overview?.topIxps || [])];
      if (ql) {
        items = items.filter((ix) =>
          `${ix.name} ${ix.shortName} ${ix.city} ${ix.country} ${ix.region}`
            .toLowerCase()
            .includes(ql),
        );
      }
      items.sort((a, b) => (b.peakTbps || 0) - (a.peakTbps || 0));
      const maxPeak = Math.max(1, items[0]?.peakTbps || 30);
      for (const ix of items) {
        const pct = Math.max(5, Math.min(100, Math.round(((ix.peakTbps || 0) / maxPeak) * 100)));
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === ix.id ? "is-selected" : ""}" data-focus-marker="${esc(ix.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(ix.name)}</strong>
                ${ix.rank ? `<span class="globe-dir-sub-tag is-ixp">#${ix.rank}</span>` : ""}
              </div>
              <div class="globe-dir-row-sub">${esc([ix.city, ix.country].filter(Boolean).join(", "))}${ix.peers ? ` · ${ix.peers.toLocaleString("en-US")} ASNs` : ""}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${esc(ix.peakTbps >= 1 ? `${ix.peakTbps.toFixed(2)} Tbps` : `${Math.round(ix.peakTbps * 1000)} Gbps`)}</strong>
                ${Number.isFinite(ix.avgTbps) && ix.avgTbps > 0 ? `<span>avg ${esc(formatTbpsShort(ix.avgTbps))}</span>` : ""}
              </div>
              <div class="globe-dir-mini-bar"><i class="is-ixp" style="width:${pct}%"></i></div>
            </div>
          </button>`,
        });
      }
    } else if (activeTab === "dcs") {
      let items = [...(overview?.dcFacilities || [])];
      if (ql) {
        items = items.filter((dc) =>
          `${dc.name} ${dc.org} ${dc.city} ${dc.country}`.toLowerCase().includes(ql),
        );
      }
      items.sort((a, b) => (b.nets || 0) - (a.nets || 0));
      for (const dc of items) {
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === dc.id ? "is-selected" : ""}" data-focus-marker="${esc(dc.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(dc.name)}</strong>
                <span class="globe-dir-sub-tag">${esc(dc.country || "DC")}</span>
              </div>
              <div class="globe-dir-row-sub">${esc([dc.org, dc.city].filter(Boolean).join(" · "))}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${(dc.nets || 0).toLocaleString("en-US")} ASNs</strong>
                <span>${dc.ixs || 0} IXPs · ${dc.carriers || 0} car.</span>
              </div>
            </div>
          </button>`,
        });
      }
    }
  } else if (layer === "energy") {
    if (activeTab === "cn-ru") {
      const pipes = (overview?.pipelines || []).filter((p) => isChinaOrBri(p) || isRussiaOrArctic(p));
      const hubs = (overview?.energyTerminals || []).filter((h) => isChinaOrBri(h) || isRussiaOrArctic(h));
      const combined = [
        ...pipes.map((p) => ({
          id: p.id,
          name: p.name,
          tag: p.commodity === "power" ? "UHVDC" : p.commodity === "oil" ? "OIL PIPE" : "GAS PIPE",
          tagCls: p.commodity === "power" ? "is-power" : p.commodity === "oil" ? "is-oil" : "is-gas",
          sub: p.route || p.operator || "Strategic energy corridor",
          m1: p.capacity || "Strategic",
          m2: p.lengthKm ? `${p.lengthKm.toLocaleString("en-US")} km` : "",
        })),
        ...hubs.map((t) => ({
          id: t.id,
          name: t.name,
          tag: t.countryCode || "HUB",
          tagCls: "is-energy",
          sub: t.subType || t.region || "",
          m1: t.capacity || "Active",
          m2: t.region || "",
        })),
      ].filter((x) => !ql || `${x.name} ${x.sub} ${x.m1} ${x.m2}`.toLowerCase().includes(ql));
      for (const x of combined) {
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === x.id ? "is-selected" : ""}" data-focus-marker="${esc(x.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(x.name)}</strong>
                <span class="globe-dir-sub-tag ${x.tagCls}">${esc(x.tag)}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(x.sub)}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${esc(x.m1)}</strong>
                ${x.m2 ? `<span>${esc(x.m2)}</span>` : ""}
              </div>
            </div>
          </button>`,
        });
      }
    } else if (activeTab === "pipelines") {
      let items = [...(overview?.pipelines || [])];
      if (ql) {
        items = items.filter((p) =>
          `${p.name} ${p.code} ${p.commodity} ${p.operator || ""} ${p.route || ""} ${p.capacity || ""}`
            .toLowerCase()
            .includes(ql),
        );
      }
      for (const p of items) {
        const commCls =
          p.commodity === "power"
            ? "is-power"
            : p.commodity === "oil"
              ? "is-oil"
              : "is-gas";
        const commLbl =
          p.commodity === "power" ? "HVDC" : p.commodity === "oil" ? "OIL" : "GAS";
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === p.id ? "is-selected" : ""}" data-focus-marker="${esc(p.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(p.name)}</strong>
                <span class="globe-dir-sub-tag ${commCls}">${commLbl}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(p.route || p.operator || "Strategic energy corridor")}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${esc(p.capacity || "Strategic")}</strong>
                ${p.lengthKm ? `<span>${p.lengthKm.toLocaleString("en-US")} km</span>` : ""}
              </div>
            </div>
          </button>`,
        });
      }
    } else if (activeTab === "hubs") {
      let items = [...(overview?.energyTerminals || [])];
      if (ql) {
        items = items.filter((t) =>
          `${t.name} ${t.shortName} ${t.region} ${t.subType} ${t.role || ""} ${t.capacity || ""}`
            .toLowerCase()
            .includes(ql),
        );
      }
      for (const t of items) {
        const roleTag =
          t.role === "export"
            ? "LNG EXP"
            : t.role === "import"
              ? "LNG IMP"
              : t.role === "nuclear"
                ? "NUCLEAR"
                : "OIL/REF";
        const liveGrid = Number.isFinite(t.gridTotalGw)
          ? `${t.gridTotalGw.toFixed(1)} GW${Number.isFinite(t.gridSpotEurMwh) ? ` · €${t.gridSpotEurMwh}` : ""}`
          : t.capacity || "";
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === t.id ? "is-selected" : ""}" data-focus-marker="${esc(t.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(t.name)}</strong>
                <span class="globe-dir-sub-tag is-energy">${roleTag}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(t.subType || t.region || "")}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${esc(liveGrid || "Active")}</strong>
                <span>${esc(t.region || "")}</span>
              </div>
            </div>
          </button>`,
        });
      }
    } else if (activeTab === "lng") {
      let items = [...(overview?.gieLngTerminals || [])];
      if (ql) {
        items = items.filter((t) =>
          `${t.name} ${t.operator} ${t.countryCode}`.toLowerCase().includes(ql),
        );
      }
      items.sort((a, b) => (b.sendOutGwh || 0) - (a.sendOutGwh || 0));
      for (const t of items) {
        const pct = Number.isFinite(t.fillPct) ? Math.max(0, Math.min(100, t.fillPct)) : 0;
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === t.id ? "is-selected" : ""}" data-focus-marker="${esc(t.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(t.name)}</strong>
                <span class="globe-dir-sub-tag is-energy">${esc(t.countryCode || "EU")}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(t.operator || "GIE ALSI LNG Terminal")}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${Number.isFinite(t.sendOutGwh) ? `${t.sendOutGwh} GWh/d` : "Active"}</strong>
                ${Number.isFinite(t.inventoryGwh) ? `<span>${Math.round(t.inventoryGwh)} GWh</span>` : ""}
              </div>
              ${pct > 0 ? `<div class="globe-dir-mini-bar"><i class="is-tanker" style="width:${pct}%"></i></div>` : ""}
            </div>
          </button>`,
        });
      }
    } else if (activeTab === "storage") {
      let items = [...(overview?.gieStorageFacilities || [])];
      if (ql) {
        items = items.filter((f) =>
          `${f.name} ${f.operator} ${f.countryCode}`.toLowerCase().includes(ql),
        );
      }
      items.sort((a, b) => (b.gasInStorageTwh || 0) - (a.gasInStorageTwh || 0));
      for (const f of items) {
        const pct = Number.isFinite(f.fullPct) ? Math.max(0, Math.min(100, f.fullPct)) : 0;
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === f.id ? "is-selected" : ""}" data-focus-marker="${esc(f.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(f.name)}</strong>
                <span class="globe-dir-sub-tag is-energy">${esc(f.countryCode || "EU")}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(f.operator || "GIE AGSI+ Underground Storage")}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${pct.toFixed(1)}%</strong>
                ${Number.isFinite(f.gasInStorageTwh) ? `<span>${f.gasInStorageTwh} TWh</span>` : ""}
              </div>
              <div class="globe-dir-mini-bar"><i class="is-bulk" style="width:${pct}%"></i></div>
            </div>
          </button>`,
        });
      }
    }
  } else if (layer === "subsea") {
    if (activeTab === "flagship" || activeTab === "cables") {
      let items = dedupeSubseaCables(overview?.subseaCables || []);
      if (activeTab === "flagship") {
        items = items.filter((c) => Number.isFinite(c.capacityTbps) && c.capacityTbps > 0);
      }
      if (ql) {
        items = items.filter((c) =>
          `${c.name} ${c.owners || ""} ${c.slug || ""} ${c.rfs || ""}`
            .toLowerCase()
            .includes(ql),
        );
      }
      items.sort(
        (a, b) =>
          (b.capacityTbps || 0) - (a.capacityTbps || 0) ||
          (b.lengthKm || 0) - (a.lengthKm || 0) ||
          String(a.name).localeCompare(String(b.name)),
      );
      for (const c of items) {
        const slug = c.slug || String(c.id || "").replace(/^tg:/, "");
        const selMatch = selectedId === `tg:${slug}` || selectedId === c.id;
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selMatch ? "is-selected" : ""}" data-open-cable="${esc(slug)}" data-cable-name="${esc(c.name)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(c.name)}</strong>
                ${c.rfs ? `<span class="globe-dir-sub-tag is-subsea">RFS ${esc(String(c.rfs))}</span>` : ""}
              </div>
              <div class="globe-dir-row-sub">${esc(c.owners || "TeleGeography Global Submarine Fiber")}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${c.capacityTbps ? `${c.capacityTbps} Tbps` : c.lengthKm ? `${c.lengthKm.toLocaleString("en-US")} km` : "Live Route"}</strong>
                ${c.capacityTbps && c.lengthKm ? `<span>${c.lengthKm.toLocaleString("en-US")} km</span>` : ""}
              </div>
            </div>
          </button>`,
        });
      }
    } else if (activeTab === "major-cls") {
      let items = [...(overview?.subseaLandings || [])];
      if (ql) {
        items = items.filter((l) =>
          `${l.name} ${l.shortName} ${l.region} ${l.subType || ""}`.toLowerCase().includes(ql),
        );
      }
      items.sort((a, b) => (b.cablesCount || 0) - (a.cablesCount || 0));
      for (const l of items) {
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selectedId === l.id ? "is-selected" : ""}" data-focus-marker="${esc(l.id)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(l.name)}</strong>
                <span class="globe-dir-sub-tag is-subsea">${esc(l.region || "CLS")}</span>
              </div>
              <div class="globe-dir-row-sub">${esc(l.subType || "Intercontinental cable landing station")}</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>${l.cablesCount ? `${l.cablesCount}+ cables` : "Major CLS"}</strong>
              </div>
            </div>
          </button>`,
        });
      }
    } else if (activeTab === "landings") {
      let items = [...(overview?.subseaLandingPoints || [])];
      if (ql) {
        items = items.filter((lp) => String(lp.name || "").toLowerCase().includes(ql));
      }
      for (const lp of items) {
        const slug = String(lp.id || "").replace(/^tg-lp:/, "");
        const selMatch = selectedId === `tg-lp:${slug}`;
        rows.push({
          html: `<button type="button" class="globe-dir-row ${selMatch ? "is-selected" : ""}" data-open-landing="${esc(slug)}" data-landing-name="${esc(lp.name)}">
            <div class="globe-dir-row-main">
              <div class="globe-dir-row-title">
                <strong>${esc(lp.name)}</strong>
                <span class="globe-dir-sub-tag is-subsea">CLS</span>
              </div>
              <div class="globe-dir-row-sub">${esc(formatCoords(lp.lat, lp.lon))} · TeleGeography Coastal Station</div>
            </div>
            <div class="globe-dir-row-metrics">
              <div class="globe-dir-metric-top">
                <strong>Inspect</strong>
              </div>
            </div>
          </button>`,
        });
      }
    }
  }

  return { totalMatched: rows.length, rows: rows.slice(0, pageSize) };
}

export function renderInfrastructureDirectoryList(opts) {
  const { totalMatched, rows } = buildDirectoryRows(opts);
  if (!rows.length) {
    return `<div class="globe-dir-empty">No matching entities${opts.query ? ` for "${esc(opts.query)}"` : ""}. Try clearing the filter or switching sub-tabs.</div>`;
  }
  const footer =
    totalMatched > rows.length
      ? `<div class="globe-dir-footer"><button type="button" data-dir-more>Show more · ${rows.length.toLocaleString("en-US")} of ${totalMatched.toLocaleString("en-US")}</button></div>`
      : `<div class="globe-dir-footer">Showing all ${totalMatched.toLocaleString("en-US")} ${totalMatched === 1 ? "entity" : "entities"} · Click any row to fly & inspect live dossier</div>`;
  return `${rows.map((r) => r.html).join("")}${footer}`;
}

export function renderInfrastructureDirectory({
  pageSize = DIR_ROW_CAP,
  layer = null,
  subTab = "",
  query = "",
  sortBy = "",
  overview = null,
  weatherSummary = null,
  satSummary = null,
  satTelemetry = null,
  starlinkMatches = null,
  selectedId = null,
  animate = true,
} = {}) {
  if (!layer || !overview) return "";
  const activeTab = subTab || dirDefaultSubTab(layer);
  const activeSort = sortBy || dirDefaultSort(layer);
  const subTabs = getDirectorySubTabs(layer, overview, weatherSummary, satSummary, satTelemetry);

  const weatherTotalCount =
    (weatherSummary?.assetImpacts?.length || 0) +
    (weatherSummary?.alerts?.length || 0) +
    (weatherSummary?.pressureCenters?.length || 0);
  const satTotalCount =
    (satSummary?.firms?.thermalHubAlerts?.length || 0) +
    (satTelemetry?.satellites?.length || satSummary?.orbitsCount || CURATED_SATELLITES.length);

  const layerSwitchers = [
    ["macro", "Macro & CBs", (overview.macroIndicators || []).length || 52, "is-finint"],
    ["satellites", "Orbital Intel", satTotalCount, "is-satellite"],
    ["weather", "Weather", weatherTotalCount, "is-weather"],
    [
      "conflicts",
      "Conflicts",
      (overview.conflictTheaters || []).length + (overview.conflictEvents || []).length,
      "is-conflicts",
    ],
    ["refineries", "Refineries", (overview.refineries || []).length, "is-refineries"],
    ["fabs", "Fabs & Mines", (overview.fabMinerals || []).length, "is-fabs"],
    ["vessels", "Vessels", (overview.vessels || []).length, "is-vessels"],
    ["chokepoints", "Straits", (overview.maritimeChokepoints || []).length, "is-chokepoint"],
    [
      "cloud",
      "Cloud & AI",
      (overview.cloudRegions || []).length +
        (overview.topIxps || []).length +
        (overview.dcFacilities || []).length,
      "is-cloud",
    ],
    [
      "energy",
      "Energy",
      (overview.pipelines || []).length +
        (overview.energyTerminals || []).length +
        (overview.gieLngTerminals || []).length +
        (overview.gieStorageFacilities || []).length,
      "is-energy",
    ],
    [
      "subsea",
      "Subsea",
      dedupeSubseaCables(overview.subseaCables || []).length +
        (overview.subseaLandingPoints || []).length,
      "is-subsea",
    ],
  ];

  const subseaCableCount = dedupeSubseaCables(overview.subseaCables || []).length;
  const subseaLpCount = (overview.subseaLandingPoints || []).length;
  const ixpTotalCount = (overview.topIxps || []).length;
  const straitTotalCount = (overview.maritimeChokepoints || []).length;
  const vesselTotalCount = (overview.vessels || []).length;
  const refineryTotalCount = (overview.refineries || []).length;
  const fabTotalCount = (overview.fabMinerals || []).length;

  const cbTotalCount = overview.macroAnalytics?.centralBankMatrix?.length || 11;
  const placeholder =
    layer === "macro"
      ? `Filter G${cbTotalCount} central banks, ECB / Eurozone series, CPI, yields, or primary sources...`
      : layer === "satellites"
      ? activeTab === "starlink"
        ? "Search 11,100+ Starlink IDs, 6-digit NORADs, launch batch (2026-256), DTC, or shell..."
        : activeTab === "gateways"
          ? "Filter 66 Starlink Ka-band gateways & PNI PoPs by city, country, region, or authority..."
          : "Filter FIRMS thermal hubs, Sentinel/SAR spacecraft, sensors, regions, or tickers..."
      : layer === "weather"
      ? "Filter weather-impacted hubs, cyclones, alerts, pressure centers, or tickers..."
      : layer === "conflicts"
      ? `Filter ${(overview.conflictTheaters || []).length} theaters & ${(overview.conflictEvents || []).length} live conflict dispatches...`
      : layer === "refineries"
      ? `Filter ${refineryTotalCount.toLocaleString("en-US")} oil, petrochem, gas, REE & metal refineries...`
      : layer === "fabs"
        ? `Filter ${fabTotalCount.toLocaleString("en-US")} semi fabs, lithium, cobalt, uranium & copper mines...`
        : layer === "vessels"
        ? `Search ${vesselTotalCount.toLocaleString("en-US")} ships or enter any 9-digit MMSI...`
        : layer === "chokepoints"
          ? `Filter ${straitTotalCount} straits, regions, or commodities...`
          : layer === "cloud"
            ? `Filter cloud hubs, ${ixpTotalCount} live IXPs, or DCs...`
            : layer === "energy"
              ? "Filter pipelines, HVDC, LNG, or storage..."
              : `Filter ${subseaCableCount} cables or ${subseaLpCount.toLocaleString("en-US")} landings...`;

  const sorts =
    layer === "macro" && activeTab === "banks"
      ? [
          ["policy", "Policy Rate"],
          ["real", "Real Rate"],
          ["cpi", "Inflation"],
          ["y10", "10Y Yield"],
        ]
      : layer === "satellites" && !["orbits", "starlink", "gateways"].includes(activeTab)
      ? [
          ["frp", "Peak MW"],
          ["hits", "Detections"],
        ]
      : layer === "chokepoints"
      ? [
          ["ships", "Ships/d"],
          ["cargo", "Cargo t/d"],
          ["disruption", "Disrupted"],
          ["annual", "Annual"],
        ]
      : layer === "vessels"
        ? [
            ["priority", "Top"],
            ["speed", "Speed"],
            ["draught", "Draught"],
            ["length", "Length"],
          ]
        : [];

  const dirProvenance = (() => {
    if (layer === "energy" && (activeTab === "pipelines" || activeTab === "cn-ru")) {
      return renderProvenanceChip("curated", "CURATED + LIVE ALERTS", "Curated pipeline & energy hub catalog correlated with live wire & FIRMS alerts");
    }
    if (layer === "subsea" && activeTab === "major-cls") {
      return renderProvenanceChip("curated", "CURATED HUBS", "Curated flagship submarine cable landing hubs");
    }
    if (layer === "subsea" && overview?.subseaMeta?.live === false) {
      return renderProvenanceChip("fallback", "STATIC FALLBACK", "TeleGeography live feed offline — displaying fallback cable list");
    }
    if (layer === "cloud" && activeTab === "dcs" && overview?.peeringMeta?.dcLive === false) {
      return renderProvenanceChip("fallback", "STATIC FALLBACK", "PeeringDB API offline — displaying curated flagship colocation catalog");
    }
    if (layer === "cloud" && (activeTab === "hubs" || activeTab === "ai" || activeTab === "cn-ru")) {
      return renderProvenanceChip("hybrid", "LIVE + EST. GW", "Live PCH IXP & incident health paired with curated estimated regional capacity");
    }
    if (layer === "fabs" && (activeTab === "fab" || activeTab === "battery" || activeTab === "ree_uranium")) {
      return renderProvenanceChip("curated", "CURATED REF", "Curated flagship semiconductor fabs & critical mineral reference profiles");
    }
    if (layer === "refineries" && overview?.refineriesMeta?.inventoryYear) {
      return renderProvenanceChip("hybrid", `CLIMATE TRACE ${overview.refineriesMeta.inventoryYear} + REF`, "Live Climate TRACE satellite inventory paired with curated flagship I/O profiles");
    }
    if (layer === "satellites" && activeTab === "starlink") {
      const slCnt = satTelemetry?.starlink?.totalCount || satSummary?.starlink?.stats?.total || 0;
      const slSrc = satTelemetry?.starlink?.source || satSummary?.starlink?.source || "";
      const srcLabel = satTelemetry?.starlink?.sourceLabel || satSummary?.starlink?.sourceLabel || "CelesTrak SupGP";
      const stale = Boolean(satSummary?.starlink?.stale);
      if (slCnt === 0) {
        return renderProvenanceChip("fallback", "UPSTREAM COOLDOWN", "Waiting for fresh Starlink ephemeris sync");
      }
      if (slSrc === "hf-starlink-mirror") {
        return renderProvenanceChip("hybrid", "DAILY CDN MIRROR · SGP4", `Live client SGP4 propagation sourced from ${srcLabel} while CelesTrak cools down`);
      }
      return renderProvenanceChip(stale ? "fallback" : "live", stale ? "STARLINK CACHED" : "SUPGP · SGP4 LIVE", `Live client SGP4 propagation sourced from ${srcLabel}`);
    }
    if (layer === "satellites" && activeTab === "gateways") {
      return renderProvenanceChip("hybrid", "CURATED + LIVE BEAMS", "FCC / ACMA / SUBTEL / Starlink PNI documented gateways paired with live ≥25° overhead Starlink links");
    }
    return "";
  })();

  return `<div class="globe-directory-drawer is-${esc(layer)}${animate ? "" : " is-static"}" role="region" aria-label="Exhaustive infrastructure explorer">
    <div class="globe-dir-head">
      <div class="globe-dir-layers" role="tablist" aria-label="Infrastructure layer directory">
        ${layerSwitchers
          .map(
            ([key, label, count, cls]) =>
              `<button type="button" role="tab" class="globe-dir-layer-btn ${cls} ${key === layer ? "is-active" : ""}" data-open-directory="${key}" aria-selected="${key === layer ? "true" : "false"}">${esc(label)} <em>${count.toLocaleString("en-US")}</em></button>`,
          )
          .join("")}
      </div>
      <div class="globe-dir-search-wrap">
        ${icon("research", "globe-dir-search-icon")}
        <input id="globe-dir-search" type="text" class="globe-dir-search" value="${esc(query)}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false" aria-label="Filter infrastructure directory" />
      </div>
      <button type="button" class="globe-dir-close" data-close-directory title="Collapse explorer" aria-label="Collapse explorer">${icon("close")}</button>
    </div>
    <div class="globe-dir-toolbar">
      <div class="globe-dir-tabs" role="tablist">
        ${subTabs
          .map(
            ([id, label]) =>
              `<button type="button" role="tab" class="globe-dir-tab ${id === activeTab ? "is-active" : ""}" data-dir-tab="${esc(id)}" aria-selected="${id === activeTab ? "true" : "false"}">${esc(label)}</button>`,
          )
          .join("")}
      </div>
      ${dirProvenance ? `<div class="globe-dir-prov">${dirProvenance}</div>` : ""}
      ${
        sorts.length
          ? `<div class="globe-dir-sorts" aria-label="Sort chokepoints">
              ${sorts
                .map(
                  ([id, label]) =>
                    `<button type="button" class="globe-dir-sort ${id === activeSort ? "is-active" : ""}" data-dir-sort="${esc(id)}">${esc(label)}</button>`,
                )
                .join("")}
            </div>`
          : ""
      }
    </div>
    <div class="globe-dir-list" id="globe-dir-list">
      ${renderInfrastructureDirectoryList({
        pageSize,
        layer,
        subTab: activeTab,
        query,
        sortBy: activeSort,
        overview,
        weatherSummary,
        satSummary,
        satTelemetry,
        starlinkMatches,
        selectedId,
      })}
    </div>
  </div>`;
}

// ── 10m Copernicus Optical Scene Lightbox Modal ──────────────────────────────

export function renderSatLightbox(lightbox = null) {
  if (!lightbox?.url) return "";
  return `<div class="globe-sat-lightbox" role="dialog" aria-modal="true" aria-label="${esc(lightbox.title || "10m Copernicus Satellite Scene")}" data-close-sat-lightbox>
    <div class="globe-sat-lightbox-card" data-sat-lightbox-inner>
      <div class="globe-sat-lightbox-head">
        <div>
          <strong>${esc(lightbox.title || "Sentinel-2 · 10m True Color")}</strong>
          ${lightbox.subtitle ? `<span>${esc(lightbox.subtitle)}</span>` : ""}
        </div>
        <button type="button" class="globe-sat-lightbox-close" data-close-sat-lightbox aria-label="Close high-resolution scene">${icon("close")}</button>
      </div>
      <div class="globe-sat-lightbox-media">
        <img src="${esc(lightbox.url)}" alt="${esc(lightbox.title || "Copernicus 10m optical pass")}" />
      </div>
      <div class="globe-sat-lightbox-foot">
        <span>Copernicus Sentinel-2 L2A · 10m Ground Sample Distance · Element 84 Earth Search STAC (Same-origin WebP proxy)</span>
      </div>
    </div>
  </div>`;
}
