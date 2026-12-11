import { esc } from "../../shared/format.js";
import { ageLabel, FRESH_MS, isFix, wrappedBounds } from "../../domain/globe-voyage.js";
import { renderMiniMapSVG } from "./minimap.js";

export function voyagePoints(v) {
  return [
    v,
    ...(v?.segments || []).flat(),
    ...(v?.route?.path || []),
    v?.departure?.approach || v?.departure,
    v?.nextCall?.approach || v?.nextCall,
  ].filter(isFix);
}
export function voyageChart(v, countriesGeo) {
  const local = v.localChart && isFix(v);
  const bounds = local ? v : wrappedBounds(voyagePoints(v));
  if (!bounds) return '<div class="voyage-empty">Awaiting a reported position</div>';
  const pairs = (s) => s.map((p) => [p.lat, p.lon]);
  const routeLines = (v.segments || []).map((s) => ({ waypoints: pairs(s) }));
  if (v.route?.path) routeLines.push({ waypoints: pairs(v.route.path), estimated: true });
  const markers = [];
  const pin = (p, color) => {
    if (isFix(p)) markers.push({ lat: p.lat, lon: p.lon, color });
  };
  pin(v.departure?.approach || v.departure, "#65e7cc");
  pin(v.nextCall?.approach || v.nextCall, "#bdcaff");
  for (const [i, s] of (v.segments || []).entries()) {
    if (i > 0) pin(s[0], "#ffbf6d");
    if (i < v.segments.length - 1) pin(s.at(-1), "#ffbf6d");
  }
  if (local) {
    for (const p of (v.segments || []).flat().slice(-60)) {
      if (isFix(p)) markers.push({ lat: p.lat, lon: p.lon, color: "#64eed3", sample: true });
    }
  }
  pin(v, "#f1ffff");
  return renderMiniMapSVG({
    countriesGeo,
    centerLat: bounds.lat,
    centerLon: bounds.lon,
    spanLat: local ? 0.6 : Math.max(1.4, (bounds.north - bounds.south) * 1.8),
    spanLon: local ? 0.6 : Math.max(2, bounds.span * 1.35),
    width: 360,
    height: local ? 184 : 138,
    routeLines,
    markers,
    accent: "#62ebcd",
    ariaLabel: "Recorded sections and estimated onward route",
    wrap: true,
  });
}
const utc = (t) =>
  t ? new Date(t).toISOString().slice(5, 16).replace("T", " ") + " UTC" : "No report time";
const distance = (n) =>
  Number.isFinite(n) ? Number(n.toFixed(1)).toLocaleString("en-US") + " nm" : "—";
const port = (p, placeholder, action) =>
  p
    ? `<button type="button" class="voyage-port" data-voyage="${action}"><strong>${esc(p.name)}</strong><small>${esc([p.status, p.code || p.country].filter(Boolean).join(" · "))}</small></button>`
    : `<div class="voyage-port is-empty"><strong>${placeholder}</strong><small>Unconfirmed</small></div>`;
export function voyagePanel(v, loading) {
  const credits =
    typeof v.attribution === "string"
      ? [v.attribution]
      : Object.values(v.attribution || {}).filter((x) => typeof x === "string");
  const steps = v.reports ?? v.trackPointsCount ?? 0;
  const index = v.replay ?? steps - 1;
  const gaps = Math.max(0, (v.segments?.length || 0) - 1);
  const old = !v.seenAt || Date.now() - v.seenAt > FRESH_MS;
  const live = v.replay == null;
  const state = !live
    ? "Replay"
    : v.conflict ||
      (!isFix(v)
        ? loading
          ? "Looking up"
          : "No fix"
        : !v.seenAt
          ? "Undated"
          : old
            ? "Last known"
            : "Reported");
  const route = live && !old && !v.conflict ? v.route : null;
  const pct = route?.percent;
  const status = loading ? "Loading track…" : !isFix(v) ? "Position unavailable" : utc(v.seenAt);
  const segments = v.segments || [];
  const gapList = segments
    .slice(1)
    .map((s, i) => {
      const from = segments[i].at(-1)?.seenAt,
        to = s[0].seenAt;
      const min = to && from ? Math.round((to - from) / 60000) : null;
      return `<li>${esc(s[0].breakBefore || "Gap")} · ${utc(from)}${min ? " · " + min + " min" : ""}</li>`;
    })
    .join("");
  return `<section class="voyage" aria-label="Voyage">
    <div class="voyage-status"><span class="${old || v.conflict ? "is-aged" : ""}">${esc(state)}</span><time>${status}</time></div>
    ${v.departureConflict && live ? '<div class="voyage-intent">Port evidence conflicts with the declaration. Route withheld.</div>' : ""}
    ${v.localChart ? `<div class="voyage-intent">Centered on the report · recent fixes · generalized coastline</div>` : ""}
    <div class="voyage-ports">${port(v.departure, "Origin unknown", "from")}<span aria-hidden="true">→</span>${port(v.nextCall, "Next port unknown", "to")}</div>
    ${!v.nextCall && v.destination ? `<div class="voyage-intent">AIS declaration · ${esc(v.destination)}</div>` : ""}
    ${Number.isFinite(pct) ? `<div class="voyage-status"><b>Estimated route progress</b><strong>${pct}%</strong></div><progress aria-label="Estimated route progress" value="${pct}" max="100"></progress>` : ""}
    <div class="voyage-miles"><span>Connected track<b>${distance(steps ? v.trackDistanceNm : null)}</b></span><span>Est. remaining<b>${distance(route?.lengthNm)}</b></span></div>
    <div class="voyage-legend">${segments.some((s) => s.length > 1) ? "<span>Track</span>" : "No connected track"}${route ? "<span class='is-estimate'>Estimated</span>" : ""}${gaps ? `<span class="is-gap">${gaps} gap${gaps === 1 ? "" : "s"} excluded</span>` : ""}</div>
    ${steps > 1 ? `<div class="voyage-scrub"><button type="button" data-voyage="back" aria-label="Previous report" ${index ? "" : "disabled"}>‹</button><input data-voyage="report" type="range" min="0" max="${steps - 1}" value="${index}" aria-label="Report playback" aria-valuetext="${utc(v.seenAt)}"><button type="button" data-voyage="next" aria-label="Next report" ${index >= steps - 1 ? "disabled" : ""}>›</button></div>` : ""}
    <div class="voyage-actions">
      <button type="button" data-voyage="fit" ${voyagePoints(v).length ? "" : "disabled"}>Fit voyage</button>
      <button type="button" data-voyage="follow" aria-pressed="${!!v.follow}" ${isFix(v) ? "" : "disabled"}>${v.follow ? "Following" : "Follow"}</button>
      <button type="button" data-voyage="latest">${live ? "Refresh" : "Latest"}</button>
    </div>
    <details><summary>${esc(v.source || "AIS")}${isFix(v) && live ? " · " + ageLabel(v.seenAt) : ""} · Evidence</summary>
      ${isFix(v) ? `<p>${v.lat.toFixed(5)}°, ${v.lon.toFixed(5)}° · COG ${v.cog != null ? v.cog + "°" : "—"} · Heading ${v.heading != null ? v.heading + "°" : "—"}</p>` : ""}
      ${v.departure?.from ? `<p>Inferred departure · ${utc(v.departure.from)} to ${utc(v.departure.to)}. Moored reports near a unique port followed by movement offshore.</p>` : ""}
      ${Number.isFinite(pct) ? `<p>${distance(route.alongNm)} along a ${distance(route.totalNm)} model. Progress is measured on the modeled leg. Actual track miles exclude gaps.</p>` : ""}
      <p>${v.trackPointsCount || 0} reports${v.simplified ? " · simplified" : ""}${v.truncated ? " · truncated" : ""}${v.rejected ? " · " + v.rejected + " rejected" : ""}. Gaps are excluded from track miles.</p>
      ${route?.offsetNm > 0.1 ? `<p>The model ends ${distance(route.offsetNm)} from the port reference. The final harbor approach is excluded.</p>` : ""}
      ${gapList ? `<ul>${gapList}</ul>` : ""}
      <p>${!live ? "Replay uses recorded fixes. Current port declarations are hidden." : route ? "Dashed path to the port vicinity. Open water only. Depth, traffic rules, canals and closures are unavailable." : !v.nextCall ? "No unique port matches the declaration." : old ? "Waiting for a fresh fix." : "No reliable route match."} For analysis only.</p>
      ${v.historyAvailable === false ? `<p>Track history unavailable. Only the point report was returned.</p>` : ""}
      ${credits.map((t) => `<p>${esc(t)}</p>`).join("")}
      <p>Port references · NGA World Port Index. Coast · Natural Earth. ${v.subtypeInferred ? "Vessel subtype inferred from name." : ""}</p>
    </details>
  </section>`;
}
