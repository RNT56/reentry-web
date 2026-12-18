import { assetActions } from "../watchlists/asset-actions.js";
import { esc } from "../../shared/format.js";
import { icon, monogram } from "../../shared/ui.js";
import { avatar, chamber } from "./people.js";

const count = (n) => Number(n || 0).toLocaleString();
export const filingDate = (v) =>
  v
    ? new Date(v + "T12:00:00Z").toLocaleDateString("en-GB", {
        timeZone: "UTC",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";
const compact = (n) =>
  new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(n);
function band(r) {
  return Number.isFinite(r.low) && Number.isFinite(r.high)
    ? "$" + compact(r.low) + "–" + compact(r.high)
    : Number.isFinite(r.low)
      ? "$" + compact(r.low) + "+"
      : r.amount || "Not specified";
}
export function disclosureRow(r, expanded = false) {
  return `<article class="disclosure-row" data-disclosure="${esc(r.id)}"><button class="disclosure-person" data-person="${esc(r.memberId)}">${avatar(r)}<span><strong>${esc(r.member)}</strong><small>${esc(chamber(r.chamber))}${r.state ? " · " + esc(r.state) : ""}${r.party ? " · " + esc(r.party) : ""}</small></span></button><button class="disclosure-asset" ${r.ticker ? `data-ticker="${esc(r.ticker)}"` : "disabled"}>${r.ticker ? monogram({ symbol: r.ticker, name: r.asset }) : '<span class="disclosure-unlisted">—</span>'}<span><strong>${esc(r.ticker || "No ticker")}</strong><small>${esc(r.asset)}</small></span></button><span class="disclosure-side ${r.side}">${icon(r.side === "buy" ? "arrowUpRight" : r.side === "sell" ? "arrowDownRight" : "swap")}${r.side === "buy" ? "Buy" : r.side === "sell" ? "Sell" : r.side === "exchange" ? "Exchange" : "Other"}</span><span class="disclosure-amount" title="${esc(r.amount || "Reported USD range")}">${esc(r.amount || band(r))}<small>Reported range · USD</small></span><span class="disclosure-dates"><span class="disclosure-field-label">Filed</span><time datetime="${r.filed}">${filingDate(r.filed)}</time><small>${Number.isFinite(r.lag) ? count(r.lag) + "d after trade" : "Lag unavailable"}</small></span><button class="icon-button disclosure-expand" data-details="${esc(r.id)}" aria-label="Details for ${esc(r.member)} ${esc(r.ticker || r.asset)}" aria-expanded="${expanded}" aria-controls="filing-${esc(encodeURIComponent(r.id))}">${icon(expanded ? "minus" : "plus")}</button><div class="disclosure-detail" id="filing-${esc(encodeURIComponent(r.id))}" role="region" aria-label="Filing provenance for ${esc(r.member)} ${esc(r.ticker || r.asset)}" ${expanded ? "" : "hidden"}><dl><div class="disclosure-instrument"><dt>Asset as reported${r.assetType ? " · " + esc(r.assetType) : ""}</dt><dd>${esc(r.asset)}</dd></div><div><dt>Transaction date</dt><dd>${filingDate(r.traded)}</dd></div><div><dt>Filing date</dt><dd>${filingDate(r.filed)}</dd></div><div><dt>Disclosure lag</dt><dd>${Number.isFinite(r.lag) ? count(r.lag) + " days after transaction" : "Unavailable"}</dd></div><div><dt>Owner</dt><dd>${esc(r.owner)}</dd></div><div><dt>Transaction</dt><dd>${esc(r.type)}</dd></div><div><dt>Reported range · USD</dt><dd>${esc(r.amount || band(r))}</dd></div></dl>${r.comment ? `<p>${esc(r.comment)}</p>` : ""}<div class="disclosure-detail-actions"><a class="link" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Official document ${icon("arrow")}</a><button class="link" data-estimate-person="${esc(r.memberId)}">Modeled performance ${icon("arrow")}</button>${r.ticker ? `${assetActions({ symbol: r.ticker, name: r.asset })}<button class="link" data-research="${esc(r.ticker)}">Research ${icon("arrow")}</button>` : ""}</div></div></article>`;
}
