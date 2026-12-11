// Compact Geopolitical Concentration, Natural Hedge & Catalyst Strip
// used on Portfolio (#/portfolio) and Watchlists (#/explore?list=...).

import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { icon } from "../../shared/icons.js";

export function mountPortfolioRiskStrip(
  root,
  { watchlistId = null, label = "Global exposure & hedges" } = {},
) {
  if (!root) return { destroy() {} };
  const aborter = new AbortController();
  let alive = true;

  const url = watchlistId
    ? `/api/globe/portfolio-risk?list=${encodeURIComponent(watchlistId)}`
    : "/api/globe/portfolio-risk";

  request(url, "GET", undefined, { signal: aborter.signal })
    .then((data) => {
      if (!alive || !root.isConnected || !data?.holdingCount) {
        if (root.isConnected) root.innerHTML = "";
        return;
      }
      const top = (data.sharedExposures || []).slice(0, 3);
      const hedges = (data.hedges || []).slice(0, 2);
      const nextCat = (data.upcomingCatalysts || [])[0] || null;
      const newCount = data.newSignalsSinceLastVisit || 0;
      if (!top.length && !hedges.length && !nextCat && !newCount) {
        root.innerHTML = "";
        return;
      }
      root.classList.add("portfolio-risk-strip");
      root.innerHTML = `<div class="risk-strip-head"><span>${icon("globe")} <strong>${esc(label)}</strong></span><a class="link" href="#/globe${watchlistId ? "" : "?preset=portfolio"}">Open Globe ${icon("arrow")}</a></div><div class="risk-strip-items">${top
        .map(
          (e) =>
            `<a class="risk-strip-chip" href="#/globe?node=${encodeURIComponent(e.nodeId || e.id || "")}"><b>${esc(e.name)}</b><span>${Number.isFinite(e.headwindPct) ? `${Math.round(e.headwindPct)}% headwind` : ""}${Number.isFinite(e.tailwindPct) && e.tailwindPct > 0 ? ` · ${Math.round(e.tailwindPct)}% tailwind` : ""}</span></a>`,
        )
        .join("")}${hedges
        .map(
          (h) =>
            `<a class="risk-strip-chip is-hedge" href="#/globe?node=${encodeURIComponent(h.nodeId || "")}"><b>Natural hedge · ${esc(h.name)}</b><span>${esc((h.symbols || []).join(" vs ") || h.summary)}</span></a>`,
        )
        .join("")}${newCount > 0 ? `<a class="risk-strip-chip is-new" href="#/globe?preset=portfolio"><b>${newCount} new signal${newCount === 1 ? "" : "s"}</b><span>Since your last Globe visit</span></a>` : ""}${nextCat ? `<a class="risk-strip-chip is-catalyst" href="#/globe?node=${encodeURIComponent(nextCat.nodeId || "")}"><b>${esc(nextCat.shortName || nextCat.title)}</b><span>${nextCat.daysAway <= 0 ? "Today" : `In ${nextCat.daysAway}d`} · macro catalyst</span></a>` : ""}</div>`;
    })
    .catch(() => {
      // Non-fatal enhancement strip
    });

  return {
    destroy() {
      alive = false;
      aborter.abort();
    },
  };
}
