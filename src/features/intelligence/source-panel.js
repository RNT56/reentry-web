import { icon } from "../../shared/ui.js";
import { esc } from "../../shared/format.js";
import { externalURL } from "../../shared/external-url.js";
import { when } from "./shared.js";

export const sourceCollectionBusy = (collection) =>
  ["pending", "collecting"].includes(collection?.status);

const published = (s) => s.published_at || s.publishedAt;
const fetched = (s) => s.fetched_at || s.fetchedAt;
const sourceDate = (s) => published(s) || fetched(s) || 0;
const pageSize = 8;
const kindName = (kind) =>
  kind === "note"
    ? "Private note"
    : kind.charAt(0).toUpperCase() + kind.slice(1);

export function citedSourceIds(result) {
  return new Set([
    ...(result?.claims || []).flatMap((claim) => claim.sourceIds),
    ...(result?.sentiment || []).map((item) => item.sourceId),
    ...(result?.eventMatches || []).flatMap((match) => match.sourceIds),
  ]);
}

const metricNames = {
  Assets: "Total assets",
  CashAndCashEquivalentsAtCarryingValue: "Cash & equivalents",
  Revenues: "Revenue",
  NetIncomeLoss: "Net income",
};

export function reportedMetrics(source) {
  if (source?.kind !== "fundamentals") return [];
  try {
    const { metrics } = JSON.parse(source.content);
    return Object.entries(metricNames).flatMap(([key, name]) => {
      const value = metrics?.[key];
      if (!Number.isFinite(value?.val) || (value.unit && value.unit !== "USD"))
        return [];
      return [
        {
          name,
          amount: value.val,
          period: value.start
            ? `${value.start} → ${value.end}`
            : `As of ${value.end}`,
          filing: `Filed ${value.filed} · ${value.form}`,
        },
      ];
    });
  } catch {
    // Older or truncated snapshots may only contain a fragment of the payload.
    return [];
  }
}

function sourceText(source) {
  const metrics = reportedMetrics(source);
  const raw = `<p class="small">${esc(source.content)}</p>`;
  if (!metrics.length) return raw;
  return `<dl class="source-facts">${metrics
    .map(
      ({ name, amount, period, filing }) =>
        `<div><dt>${esc(name)}</dt><dd>${esc(amount.toLocaleString("en-US"))} USD<small>${esc(period)} · ${esc(filing)}</small></dd></div>`,
    )
    .join("")}</dl>
    <details><summary class="disclosure-summary">Original data</summary>${raw}</details>`;
}

function sourceBody(source, provider, snapshot) {
  const url = externalURL(source.url);
  const dates = [
    published(source) && "Published " + when(published(source)),
    fetched(source) && "Retrieved " + when(fetched(source)),
    source.truncated && "Excerpt only",
  ].filter(Boolean);
  return `<div class="source-body">
    <div class="source-meta"><span>${esc([provider, ...dates].filter(Boolean).join(" · "))}</span>
      ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open source ${icon("arrow")}</a>` : ""}
      ${!snapshot && source.connector === "manual" ? `<button class="link" data-delete-source="${esc(source.id)}">Delete note</button>` : ""}
    </div>
    ${sourceText(source)}
  </div>`;
}

// A saved brief can outlive its original sources in the rolling collection.
export function briefEvidence(job) {
  const cited = citedSourceIds(job.result);
  const limits = job.result.limitations || [];
  const sources = job.sources || [];
  return `${limits.length ? `<div class="brief-caveats"><h3>Limitations</h3><ul>${limits.map((text) => `<li>${esc(text)}</li>`).join("")}</ul></div>` : ""}
    <details class="brief-inputs"><summary class="disclosure-summary">Sources used for this brief · ${sources.length}</summary>
    ${sources.map((s) => `<details class="brief-input"><summary class="disclosure-summary"><b>${esc(s.title || s.kind)}</b>${cited.has(s.id) ? '<span class="source-cited">Cited</span>' : ""}</summary>${sourceBody(s, s.connector, true)}</details>`).join("")}
    ${(job.coverage || []).map((c) => `<p class="small">${esc(c.label || c.connector)} · ${esc(c.status)} · ${c.count} sources</p>`).join("")}
    </details>`;
}

function sourceTools(sources, cited) {
  const counts = new Map();
  for (const { kind } of sources) counts.set(kind, (counts.get(kind) || 0) + 1);
  const citedCount = sources.filter((s) => cited.has(s.id)).length;
  return `<div class="source-tools">
    <label class="source-search">${icon("research")}<input type="search" data-source-search aria-label="Search evidence by title, text or provider" placeholder="Search evidence" autocomplete="off"></label>
    <button class="source-order" data-source-order aria-label="Newest first. Sort oldest first" data-order="newest">${icon("arrowDown")} Newest</button>
    <div class="source-filters" role="group" aria-label="Filter evidence">
      <button data-source-filter="" aria-pressed="true">All <span>${sources.length}</span></button>
      ${[...counts]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(
          ([kind, count]) =>
            `<button data-source-filter="${esc(kind)}" aria-pressed="false">${esc(kindName(kind))} <span>${count}</span></button>`,
        )
        .join("")}
      ${citedCount ? `<button data-source-filter=":cited" aria-pressed="false">Cited in brief <span>${citedCount}</span></button>` : ""}
    </div>
  </div>
  <div class="source-results"><span role="status" data-source-count></span><button class="link" data-source-clear hidden>Clear filters</button></div>`;
}

export function sourcePanelMarkup({
  sources,
  coverage = [],
  collection = null,
  connectors = [],
  unavailable = false,
  loading = false,
  cited = new Set(),
}) {
  const busy = loading || sourceCollectionBusy(collection);
  const state = busy
    ? sources.length
      ? "Refreshing"
      : "Collecting"
    : collection?.status === "retrying"
      ? "Collection retry scheduled"
      : collection?.status === "partial"
        ? "Partial collection"
        : collection?.updatedAt
          ? "Collected"
          : "Collection pending";
  const status = [
    state,
    collection?.updatedAt && when(collection.updatedAt),
    !busy &&
      collection?.nextRefreshAt > Date.now() &&
      "Next check " + when(collection.nextRefreshAt),
  ]
    .filter(Boolean)
    .join(" · ");
  const connectorName = (id) =>
    id === "manual"
      ? "Added by you"
      : connectors.find((c) => c.id === id)?.label || id;
  const row = (source, index) => {
    const provider = connectorName(source.connector);
    return `<details class="source-row" data-source-id="${esc(source.id)}" data-kind="${esc(source.kind)}" ${cited.has(source.id) ? "data-cited" : ""} ${index >= pageSize ? "hidden" : ""}>
      <summary class="disclosure-summary">
        <span class="source-kind">${esc(kindName(source.kind))}</span>
        <b>${esc(source.title)}</b>
        <span class="source-provider">${esc(provider)}</span>
        <time class="source-published">${published(source) ? "" : "Retrieved "}${esc(when(sourceDate(source)))}</time>
      </summary>
      ${sourceBody(source, provider, false)}
    </details>`;
  };
  const available = coverage.filter(
    (c) => c.status === "available" && c.count > 0,
  ).length;
  return `<section class="panel source-panel" aria-label="Asset sources">
    <div class="section-line source-heading">
      <div><h3>Collected evidence <span class="source-total">${sources.length}</span></h3>
        <span class="source-collection-state ${busy ? "is-refreshing" : ""}" role="status">${esc(status)}</span>
      </div>
      <div class="source-actions"><button class="secondary small-button" data-collect aria-label="Collect sources for this asset" ${busy ? "disabled" : ""}>Collect sources ${icon("refresh")}</button><button class="link" data-add-source>${icon("plus")} Add text</button></div>
    </div>
    ${unavailable ? '<p class="source-read-error" role="status">Sources unavailable <button class="link" data-retry-sources>Retry</button></p>' : ""}
    ${
      coverage.length
        ? `<details class="source-coverage-detail"><summary class="disclosure-summary">Collection coverage · ${available} of ${coverage.length} providers with evidence</summary>
      <div class="source-coverage" aria-label="Source providers">${coverage.map((c) => `<span>${esc(c.label || connectorName(c.connector))}<b>${c.count || 0} · ${esc(c.status)}</b></span>`).join("")}</div></details>`
        : ""
    }
    ${
      sources.length
        ? `${sourceTools(sources, cited)}
      <div class="source-list">${[...sources]
        .sort((a, b) => sourceDate(b) - sourceDate(a))
        .map(row)
        .join("")}</div>
      <button class="link source-more" data-source-more ${sources.length <= pageSize ? "hidden" : ""}>Show all ${sources.length} sources</button>`
        : unavailable
          ? ""
          : `<div class="source-empty" ${busy ? 'aria-busy="true"' : ""}>${busy ? '<span role="status">Collecting evidence…</span><i></i><i></i>' : "<span>No collected evidence. Collect sources or add your own source text.</span>"}</div>`
    }
  </section>`;
}

// Keep native disclosures mounted while filtering, including matches beyond the preview.
export function bindSourcePanel(panel, previous, readingRow) {
  const search = panel?.querySelector("[data-source-search]");
  if (!search) return;
  const list = panel.querySelector(".source-list");
  const rows = [...list.children];
  const filters = [...panel.querySelectorAll("[data-source-filter]")];
  const order = panel.querySelector("[data-source-order]");
  const count = panel.querySelector("[data-source-count]");
  const clear = panel.querySelector("[data-source-clear]");
  const more = panel.querySelector("[data-source-more]");
  const oldFilter = previous?.querySelector(
    '[data-source-filter][aria-pressed="true"]',
  )?.dataset.sourceFilter;
  let filter = filters.some((b) => b.dataset.sourceFilter === oldFilter)
    ? oldFilter
    : "";
  let expanded =
    previous
      ?.querySelector("[data-source-more]")
      ?.getAttribute("aria-expanded") === "true";
  const text = new Map(
    rows.map((row) => [
      row,
      [...row.querySelectorAll("summary b, .source-provider, p")]
        .map((el) => el.textContent)
        .join(" ")
        .toLowerCase(),
    ]),
  );
  search.value = previous?.querySelector("[data-source-search]")?.value || "";
  function update() {
    const query = search.value.trim().toLowerCase();
    let matches = 0;
    for (const row of rows) {
      const inGroup =
        filter === ":cited"
          ? row.hasAttribute("data-cited")
          : !filter || row.dataset.kind === filter;
      const match = inGroup && text.get(row).includes(query);
      if (match) matches++;
      row.hidden = !match || (!expanded && matches > pageSize);
    }
    for (const button of filters)
      button.setAttribute(
        "aria-pressed",
        button.dataset.sourceFilter === filter,
      );
    clear.hidden = !query && !filter;
    count.textContent = matches
      ? `Showing ${expanded ? matches : Math.min(pageSize, matches)} of ${matches} ${matches === 1 ? "source" : "sources"}`
      : "No matching sources";
    more.hidden = matches <= pageSize;
    more.setAttribute("aria-expanded", expanded);
    more.textContent = expanded
      ? "Show fewer sources"
      : `Show all ${matches} sources`;
  }
  function reverse() {
    rows.reverse();
    list.append(...rows);
    const ascending = order.dataset.order === "newest";
    order.dataset.order = ascending ? "oldest" : "newest";
    order.setAttribute(
      "aria-label",
      ascending
        ? "Oldest first. Sort newest first"
        : "Newest first. Sort oldest first",
    );
    order.innerHTML = ascending
      ? icon("arrowUp") + " Oldest"
      : icon("arrowDown") + " Newest";
  }
  if (previous?.querySelector('[data-source-order][data-order="oldest"]'))
    reverse();
  search.oninput = () => update();
  for (const button of filters)
    button.onclick = () => {
      filter = button.dataset.sourceFilter;
      update();
    };
  order.onclick = () => {
    reverse();
    update();
  };
  clear.onclick = () => {
    search.value = "";
    filter = "";
    update();
    search.focus({ preventScroll: true });
  };
  more.onclick = () => {
    expanded = !expanded;
    update();
    if (expanded) {
      const firstNewRow = rows.filter((row) => !row.hidden)[pageSize];
      firstNewRow?.querySelector("summary").focus({ preventScroll: true });
    } else more.scrollIntoView({ block: "nearest" });
  };
  update();
  // Keep the passage being read visible when newer sources displace it.
  if (!expanded && readingRow?.hidden) {
    expanded = true;
    update();
  }
}

export function replaceSourcePanel(current, markup) {
  if (!current) return;
  const template = document.createElement("template");
  template.innerHTML = markup;
  const next = template.content.firstElementChild;
  const coverage = next.querySelector(".source-coverage-detail");
  if (coverage && current.querySelector(".source-coverage-detail[open]"))
    coverage.open = true;
  const focused = current.contains(document.activeElement)
    ? document.activeElement
    : null;
  let anchor;
  for (const row of current.querySelectorAll("[data-source-id][open]")) {
    const detail = next.querySelector(
      `[data-source-id="${CSS.escape(row.dataset.sourceId)}"]`,
    );
    if (!detail) continue;
    detail.open = true;
    if (row.querySelector(".source-body details[open]")) {
      const original = detail.querySelector(".source-body details");
      if (original) original.open = true;
    }
    if (row.hidden) continue;
    const { top, bottom } = row.getBoundingClientRect();
    if (!anchor && bottom > 0 && top < window.innerHeight && bottom > top)
      anchor = { detail, top };
  }
  const focusedSource = focused?.closest("[data-source-id]")?.dataset.sourceId;
  const focusedRow = focusedSource
    ? next.querySelector(`[data-source-id="${CSS.escape(focusedSource)}"]`)
    : null;
  bindSourcePanel(next, current, anchor?.detail || focusedRow);
  let target;
  if (focusedRow) {
    const selector = focused.matches("summary")
      ? focused.closest(".source-body")
        ? ".source-body summary"
        : ":scope > summary"
      : focused.matches("a")
        ? "a"
        : "button";
    target = focusedRow.querySelector(selector);
  } else if (focused?.closest(".source-coverage-detail")) {
    target = coverage?.querySelector("summary");
  } else if (focused) {
    const attribute = focused
      .getAttributeNames()
      .find((name) => name.startsWith("data-"));
    if (attribute)
      target = next.querySelector(
        `[${attribute}="${CSS.escape(focused.getAttribute(attribute))}"]`,
      );
  }
  current.replaceWith(next);
  if (anchor && !anchor.detail.hidden) {
    const delta = anchor.detail.getBoundingClientRect().top - anchor.top;
    if (delta) window.scrollBy({ top: delta, behavior: "instant" });
  }
  target?.focus({ preventScroll: true });
  if (target?.matches("[data-source-search]"))
    target.setSelectionRange(focused.selectionStart, focused.selectionEnd);
}
