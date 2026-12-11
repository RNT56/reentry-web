// Opt-in Globe event & macro catalyst vertical markers for SVG price/analysis charts.
// Strictly off by default; fetched lazily on user opt-in and never persisted into drawings.

import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";

const markerCache = new Map();

export async function fetchGlobeChartMarkers(symbol, { days = 90, signal } = {}) {
  const key = `${String(symbol || "").toUpperCase()}:${days}`;
  const cached = markerCache.get(key);
  if (cached && Date.now() - cached.at < 60_000) return cached.data;
  const data = await request(
    `/api/globe/chart-markers?${new URLSearchParams({ symbol: String(symbol || ""), days: String(days) })}`,
    "GET",
    undefined,
    { signal },
  );
  markerCache.set(key, { at: Date.now(), data });
  return data;
}

export function renderGlobeChartMarkers(markers, g) {
  if (!markers || !g || typeof g.timeX !== "function") return "";
  const events = Array.isArray(markers.events) ? markers.events : [];
  const catalysts = Array.isArray(markers.catalysts) ? markers.catalysts : [];
  const parts = [];

  for (const ev of events.slice(0, 24)) {
    const unixSec = Number(ev.ts) > 1e11 ? Math.floor(Number(ev.ts) / 1000) : Number(ev.ts);
    if (!Number.isFinite(unixSec)) continue;
    const x = g.timeX(unixSec);
    if (!Number.isFinite(x) || x < g.L || x > g.R) continue;
    const color =
      ev.severity === "critical"
        ? "#ff4f5e"
        : ev.severity === "elevated"
          ? "#ff9f43"
          : "#38bdf8";
    parts.push(
      `<g class="globe-chart-marker"><line x1="${x.toFixed(1)}" y1="${g.T}" x2="${x.toFixed(1)}" y2="${g.B}" stroke="${color}" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="3 3"/><circle cx="${x.toFixed(1)}" cy="${(g.T + 8).toFixed(1)}" r="3.5" fill="${color}"><title>${esc(`${ev.intType || "OSINT"} · ${ev.title}`)}</title></circle></g>`,
    );
  }

  for (const c of catalysts.slice(0, 8)) {
    const unixSec = Number(c.ts) > 1e11 ? Math.floor(Number(c.ts) / 1000) : Number(c.ts);
    if (!Number.isFinite(unixSec)) continue;
    const x = g.timeX(unixSec);
    if (!Number.isFinite(x) || x < g.L || x > g.R) continue;
    parts.push(
      `<g class="globe-chart-catalyst"><line x1="${x.toFixed(1)}" y1="${g.T}" x2="${x.toFixed(1)}" y2="${g.B}" stroke="#a78bfa" stroke-opacity="0.55" stroke-width="1" stroke-dasharray="2 2"/><rect x="${(x - 3).toFixed(1)}" y="${(g.B - 10).toFixed(1)}" width="6" height="6" rx="1" fill="#a78bfa"><title>${esc(`Catalyst · ${c.title}`)}</title></rect></g>`,
    );
  }

  return parts.join("");
}
