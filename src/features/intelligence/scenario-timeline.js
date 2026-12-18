import { esc } from "../../shared/format.js";
import { icon } from "../../shared/ui.js";
import { empty, scenarioCards, when } from "./shared.js";

function provenance(origin) {
  switch (origin?.kind) {
    case "published-article":
      return "Journal · Edition " + origin.revision;
    case "public-fork":
      return "Private copy · Edition " + origin.revision;
    case "private-revision":
      return "Private revision";
    case "ai-chart":
      return "Chart analysis · Daily close";
    case "ai-research":
      return "AI proposal";
    default:
      return "Private scenario";
  }
}

function entry(set, selected, expanded) {
  const id = esc(set.id);
  const verified = (set.observations || []).filter(
    (o) => o.kind === "event" && o.verified,
  );
  const counts = [
    set.counts?.prices && set.counts.prices + " price samples",
    set.lastCheck && "Checked " + when(set.lastCheck),
  ].filter(Boolean);
  return `<section class="live-scenario timeline-entry ${selected ? "is-focused" : ""}" data-scenario-set="${id}">
    <div class="scenario-set-meta">
      <div class="timeline-origin"><time>${esc(when(set.createdAt))}</time><span>${esc(provenance(set.provenance))}</span></div>
      <div class="scenario-set-tools">
        ${set.provenance?.kind !== "published-article" ? `<button class="link" data-revise-set="${id}">Revise privately</button>` : ""}
        <button class="link" data-check-set="${id}">Refresh price ${icon("refresh")}</button>
      </div>
    </div>
    <h2><button class="timeline-toggle" data-toggle-thesis aria-expanded="${expanded}" aria-controls="thesis-${id}"><span>${esc(set.title)}</span>${icon("chevron")}</button></h2>
    <div class="timeline-contents" id="thesis-${id}">
    ${scenarioCards(set, true, { selectedKey: selected?.aiEventKey })}
    ${counts.length ? `<div class="timeline-counts">${esc(counts.join(" · "))}</div>` : ""}
    ${verified.length ? `<details><summary class="disclosure-summary">Verified events · ${verified.length}</summary>${verified.map((o) => `<p>${esc(o.source)} · ${esc(when(o.occurredAt))} <button class="link" data-retract="${esc(o.id)}" data-set="${id}">Retract verification</button></p>`).join("")}</details>` : ""}
  </div></section>`;
}

export function scenarioTimeline(
  sets,
  memory,
  { loading = false, failed = false, next = null, expanded = new Map() } = {},
) {
  const visible = sets
    .filter((s) => s.symbol === memory.symbol && s.branches?.length)
    .sort((a, b) => b.createdAt - a.createdAt);
  const title = memory.symbol ? esc(memory.symbol) + " scenarios" : "Scenarios";
  const tools = memory.monitorJobId
    ? '<button class="link" data-return-evidence>Return to evidence</button>'
    : "";
  const issue = failed
    ? '<p role="status">Couldn’t load scenarios. <button class="link" data-retry-timeline>Try again</button></p>'
    : "";
  if (!visible.length) {
    if (loading) return '<p class="small" role="status">Loading scenarios…</p>';
    if (failed) return tools + issue;
    if (!memory.symbol)
      return empty("Choose a listing to view its scenarios", "");
    return (
      tools +
      empty(
        "No scenarios for " + memory.symbol,
        "Start with a chart analysis or save a scenario from a Journal article.",
        `<button class="secondary" data-tab="chart">Open chart</button> <a class="link" href="#/journal">Explore Journal ${icon("arrow")}</a>`,
      )
    );
  }
  return `<header class="timeline-heading"><h2>${title}</h2><span>${next ? "" : visible.length + (visible.length === 1 ? " thesis" : " theses") + " · "}Newest first</span>${tools}</header>${issue}
    <div class="scenario-timeline">${visible.map((s, index) => entry(s, s.id === memory.focusSetId ? memory : null, expanded.get(s.id) ?? (memory.focusSetId && visible.some((item) => item.id === memory.focusSetId) ? s.id === memory.focusSetId : index === 0))).join("")}</div>
    ${next ? `<button type="button" class="link" data-older-scenarios="${esc(next)}">Show earlier scenarios ${icon("arrowDown")}</button>` : ""}`;
}
