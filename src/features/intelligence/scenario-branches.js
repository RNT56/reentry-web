import { esc } from "../../shared/format.js";
import { icon } from "../../shared/ui.js";
import { externalURL } from "../../shared/external-url.js";
import { labels, when } from "./scenario-format.js";
const day = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const price = new Intl.NumberFormat(undefined, {
  maximumSignificantDigits: 10,
});

function evidence(observation) {
  const href = externalURL(observation.url);
  const title = esc(observation.source);
  return `<li><time>${esc(when(observation.occurredAt))}</time> ${href ? `<a href="${esc(href)}" rel="noopener noreferrer" target="_blank">${title} ${icon("arrow")}</a>` : title}${observation.kind === "price" ? " · " + price.format(observation.value) + " " + esc(observation.currency) : ""}</li>`;
}

function range(branch, branches) {
  if (branch.telemetryTrigger && !branch.high) return "";
  const peers = branches.filter(
    (b) => b.currency === branch.currency && (!b.telemetryTrigger || b.high),
  );
  const min = Math.min(...peers.map((b) => b.low)),
    max = Math.max(...peers.map((b) => b.high));
  const from = ((branch.low - min) / (max - min)) * 100,
    width = ((branch.high - branch.low) / (max - min)) * 100;
  const band =
    peers.length > 1 && max > min
      ? `<span aria-hidden="true" class="range-scale" style="--start:${from}%;--span:${width}%"></span>`
      : "";
  return `<div class="timeline-price"><span class="node-range">${price.format(branch.low)}${branch.high !== branch.low ? `<span>–</span>${price.format(branch.high)}` : ""} <small>${esc(branch.currency)}</small></span>${band}<small>Conditional range</small></div>`;
}

function branchRow(set, branch, i, { selectedKey, chartJob, citations }) {
  const key = esc(branch.eventKey),
    id = esc(set.id),
    focused = selectedKey === branch.eventKey;
  const status = branch.status?.status || "watching";
  const records = (set.observations || [])
    .filter((o) => branch.status?.evidence?.includes(o.id))
    .sort((a, b) => b.occurredAt - a.occurredAt);
  const last = records[0];
  const deadline = set.createdAt + branch.horizonDays * 86400000;
  const links = citations(branch, i);
  const actions = chartJob
    ? `<button type="button" class="link" data-ai-chart="${esc(chartJob)}" data-ai-symbol="${esc(set.symbol)}" data-event-key="${key}">View on chart ${icon("arrow")}</button>`
    : `<button type="button" class="link" data-verify="${id}" data-key="${key}">Verify condition ${icon("arrow")}</button><button type="button" class="link muted" data-verify="${id}" data-key="${key}-invalidated">Invalidate</button>`;
  return `<article class="scenario-node timeline-branch ${focused ? "is-focused" : ""}" data-state="${esc(status)}" data-scenario-key="${key}">
    <div class="scenario-evidence-summary">
      <span class="node-status"><i></i>${esc(labels[status] || status)}${branch.status?.invalidatedAfterOutcome ? " · later invalidated" : ""}</span>
      <time title="${esc(when(deadline))}">Deadline ${esc(day.format(deadline))} · ${branch.horizonDays} days</time>
    </div>
    <h3>${esc(branch.title)}</h3>
    ${range(branch, set.branches)}
    <p class="branch-condition">${esc(branch.condition)}</p>
    ${last ? `<p class="timeline-latest">Latest evidence · ${esc(last.source)} · ${esc(when(last.occurredAt))}</p>` : ""}
    <details class="timeline-details" ${focused ? "open" : ""}>
      <summary class="disclosure-summary">${chartJob ? "Levels & evidence" : "Review condition"}${records.length ? " · " + records.length + (records.length === 1 ? " record" : " records") : ""}</summary>
      ${branch.invalidation ? `<p><b>Invalidation</b> ${esc(branch.invalidation)}</p>` : ""}
      ${branch.invalidationRationale ? `<p>${esc(branch.invalidationRationale)}</p>` : ""}
      ${branch.passage && branch.passage !== branch.condition ? `<blockquote>${esc(branch.passage)}</blockquote>` : ""}
      ${records.length ? `<ol>${records.map(evidence).join("")}</ol>` : ""}
      <div class="scenario-actions">${actions}</div>
      ${links}
    </details>
  </article>`;
}
export function timelineBranches(set, options) {
  return set.branches.map((b, i) => branchRow(set, b, i, options)).join("");
}
