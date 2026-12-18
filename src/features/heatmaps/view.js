import { assetActions } from "../watchlists/asset-actions.js";
import { esc } from "../../shared/format.js";
import { icon } from "../../shared/icons.js";
import { heatLevel, heatPercent } from "../../shared/heat.js";
import { treemap, replayLength, heatOrders } from "../../domain/heatmaps.js";

const risk = ["Open", "Elevated", "Critical"];
export const sequential = (metric) =>
  ["count", "share", "risk"].includes(metric.type);
export function format(value, metric) {
  if (!Number.isFinite(value)) return "—";
  if (metric.type === "risk") return risk[value];
  if (metric.type === "count") return String(value);
  if (metric.type === "share")
    return value > 0 && value < 0.05 ? "<0.1%" : value.toFixed(1) + "%";
  if (metric.type === "net")
    return (
      (value > 0 ? "+" : value < 0 ? "−" : "") + Math.abs(value).toFixed(0)
    );
  return heatPercent(value);
}
function tint(metric, value) {
  const scale =
    metric.type === "risk" ? "risk" : sequential(metric) ? "quantity" : "move";
  return `data-scale="${scale}" data-heat="${heatLevel(value, metric.max, sequential(metric))}"`;
}
function link([label, href]) {
  return `<a href="${esc(href)}">${esc(label)} ${icon("arrow")}</a>`;
}
function spark(values) {
  if (!values || values.length < 2 || !values.every(Number.isFinite)) return "";
  const low = Math.min(...values),
    span = Math.max(...values) - low;
  const path = values
    .map(
      (v, i) =>
        `${i ? "L" : "M"}${((i * 200) / (values.length - 1)).toFixed(2)} ${span ? (56 - (52 * (v - low)) / span).toFixed(2) : 30}`,
    )
    .join("");
  return `<svg class="hm-spark" viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden="true"><path d="${path}V60H0Z" fill="currentColor" opacity=".1"/><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
export function inspector(row, metrics, index) {
  if (!row) return "";
  return `<span class="hm-kicker">${esc(row.group)}${row.held ? " · Held" : ""}</span><h2>${esc(row.label)}</h2>
    ${row.name !== row.label ? `<p>${esc(row.name)}</p>` : ""}
    ${assetActions(row.asset)}<div class="hm-measure">${esc(metrics[index].label)}</div><strong class="hm-reading" ${tint(metrics[index], row.values[index])}>${esc(format(row.values[index], metrics[index]))}</strong>
    <p>${esc(row.detail)}</p>${spark(row.trace)}
    <div class="hm-facts">${metrics.map((m, i) => `<div><span>${esc(m.label)}</span><b ${tint(m, row.values[i])}>${esc(format(row.values[i], m))}</b></div>`).join("")}</div>
    <p>${esc(row.note)}</p><nav>${row.links.map(link).join("")}</nav>`;
}

export function legend(metric, rows, index) {
  const single = sequential(metric);
  const values = rows.map((r) => r.values[index]).filter(Number.isFinite);
  const counts = single
    ? ""
    : `<span class="hm-up">↑ ${values.filter((v) => v > 0).length}</span> <span>– ${values.filter((v) => v === 0).length}</span> <span class="hm-down">↓ ${values.filter((v) => v < 0).length}</span>`;
  const edge =
    metric.max + (["count", "net", "risk"].includes(metric.type) ? "" : "%");
  const levels =
    metric.type === "risk"
      ? [0, 2, 4]
      : single
        ? [0, 1, 2, 3, 4]
        : [-4, -3, -2, -1, 0, 1, 2, 3, 4];
  return `<div class="hm-counts">${counts}<span>${values.length}/${rows.length} available</span>${rows.some((r) => r.stale) ? "<span>* Stale</span>" : ""}</div>
    <div class="hm-scale">${metric.type === "risk" ? "Open" : single ? "0" : "−" + edge}
    <span>${levels.map((n) => `<i ${tint(metric, (n * metric.max) / 4)}></i>`).join("")}</span>
    ${metric.type === "risk" ? "Critical" : single ? edge : "+" + edge}</div>`;
}

export function toolbar(data, opts) {
  const { index, table, weighted, group, held } = opts;
  const groups = [...new Set(data.rows.map((r) => r.group))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  const selection = (label, key, items, chosen) =>
    `<select data-native aria-label="${label}" data-${key}>${items.map(([id, text]) => `<option value="${esc(id)}" ${id === chosen ? "selected" : ""}>${esc(text)}</option>`).join("")}</select>`;
  return `<div class="hm-toolbar">
    ${data.lists ? selection("Watchlist", "list", [["all", "All assets"], ...data.lists.map((l) => [l.id, l.name])], data.list) : ""}
    <div class="hm-segment hm-metrics" role="group" aria-label="Colour by">${data.metrics.map((m, i) => `<button data-metric="${i}" aria-pressed="${index === i}">${esc(m.label)}</button>`).join("")}</div>
    ${groups.length > 1 ? selection("Group", "group", [["", "All groups"], ...groups.map((g) => [g, g])], group) : ""}
    ${data.rows.some((r) => r.held) ? `<button class="hm-held" data-held aria-pressed="${held}" title="Only show listings in my portfolio">${icon("portfolio")} Held</button>` : ""}
    ${
      data.size
        ? selection(
            "Size tiles by",
            "size",
            [
              ["weighted", "Size · " + data.size],
              ["equal", "Equal tiles"],
            ],
            weighted ? "weighted" : "equal",
          )
        : ""
    }
    <div class="hm-display"><label class="hm-search">${icon("research")}<input type="search" aria-label="Filter heatmap" placeholder="Filter…" maxlength="60" autocomplete="off"></label>
    <label class="hm-sort">${icon("sort")}${selection("Sort heatmap", "sort", Object.entries(heatOrders), opts.order)}</label>
    <div class="hm-segment hm-layout" role="group" aria-label="Display"><button data-layout="map" aria-label="Tile view" title="Tiles" aria-pressed="${!table}">${icon("heatmap")}</button><button data-layout="table" aria-label="Comparison table" title="Compare all metrics" aria-pressed="${table}">${icon("table")}</button></div></div>
  </div>`;
}

export function replay() {
  return `<div class="hm-replay"><button data-play aria-label="Play history"></button>
    <input type="range" min="0" max="${replayLength}" step="1" aria-label="Historical observation">
    <output></output><button data-latest aria-label="Return to the latest observation">Latest</button></div>`;
}

export function matrix(rows, data, { index, order }) {
  const { metrics } = data;
  const byName = order === "az" || order === "za";
  const direction =
    order === "az" || order === "low" ? "ascending" : "descending";
  function heading(key, title, sorted) {
    return `<th scope="col" ${sorted ? `aria-sort="${direction}"` : ""}><button data-column="${key}">${esc(title)}${icon(sorted ? (direction === "ascending" ? "arrowUp" : "arrowDown") : "sort")}</button></th>`;
  }
  return `<table class="hm-matrix" aria-label="${esc(data.title)}">
    <thead><tr>${heading("name", data.descriptive ? "Name" : "Symbol", byName)}
    ${metrics.map((m, i) => heading(i, m.label, !byName && index === i)).join("")}</tr></thead>
    <tbody>${rows
      .map((r) => {
        const context = [r.group, r.sublabel, r.held ? "Held" : null].filter(
          (v, i, items) => v && items.indexOf(v) === i,
        );
        return `<tr data-row="${esc(r.id)}">
        <th scope="row"><button data-cell="${esc(r.id)}">${esc(r.label)}${r.stale ? "*" : ""}${!data.descriptive && r.name && r.name !== r.label ? `<span>${esc(r.name)}</span>` : ""}<small>${esc(context.join(" · "))}</small></button></th>
        ${metrics.map((m, i) => `<td ${tint(m, r.values[i])}><span>${esc(format(r.values[i], m))}</span></td>`).join("")}</tr>`;
      })
      .join("")}</tbody></table>`;
}

function rect({ x, y, w, h }) {
  return `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
}

// Keep small targets readable. If a weighted layout cannot fit, use equal
// responsive cells and disclose the change instead of hiding tiny positions.
function layout(groups, width, height, weighted) {
  if (width < 500 || groups.length > 12) return null;
  const outer = treemap(groups, width, height);
  for (const box of outer) {
    if (box.w < 122 || box.h < 92) return null;
    const items = box.item.rows.map((row) => ({
      row,
      weight: weighted ? row.weight : 1,
    }));
    if (items.some((r) => !Number.isFinite(r.weight) || r.weight <= 0))
      return null;
    box.tiles = treemap(items, box.w - 6, box.h - 32);
    if (
      box.tiles.some(
        (b) =>
          b.w < Math.max(71, b.item.row.label.length * 11 + 12) || b.h < 57,
      )
    )
      return null;
  }
  return outer;
}

export function drawBoard(host, data, rows, opts) {
  const { index, table, weighted, group } = opts;
  const ranked = opts.order !== "grouped" && !table;
  const metric = data.metrics[index];
  const width = host.clientWidth;
  const byGroup = new Map();
  for (const row of rows) {
    if (!byGroup.has(row.group)) byGroup.set(row.group, []);
    byGroup.get(row.group).push(row);
  }
  const groups = ranked
    ? [{ rows }]
    : [...byGroup].map(([name, list]) => ({
        name,
        rows: list,
        weight: list.reduce((sum, r) => sum + (weighted ? r.weight : 1), 0),
      }));
  const readable =
    data.descriptive ||
    data.showNames ||
    rows.some(
      (r) => r.label.length > 8 || format(r.values[index], metric).length > 9,
    );
  let height = Math.min(
    860,
    Math.max(
      240,
      Math.min(innerHeight * 0.56, 630, 185 + rows.length * 53),
      rows.length * 14,
    ),
  );
  let boxes = null;
  const packed =
    !table &&
    !ranked &&
    !readable &&
    rows.length > 1 &&
    rows.length <= 80 &&
    width >= 500;
  if (packed) {
    if (groups.every((g) => g.weight > 0)) {
      for (let extra = 0; extra <= 180; extra += 45) {
        boxes = layout(groups, width, height + extra, weighted);
        if (boxes) {
          height += extra;
          break;
        }
      }
    }
  }
  const fallback = !boxes && !table && !ranked && weighted && rows.length > 1;
  if (fallback && packed)
    boxes = layout(
      groups.map((g) => ({ ...g, weight: g.rows.length })),
      width,
      height,
      false,
    );
  const old = host.querySelectorAll(".hm-tile");
  const tiles = new Map(Array.from(old, (b) => [b.dataset.cell, b]));
  const motion =
    !matchMedia("(prefers-reduced-motion: reduce)").matches &&
    rows.length <= 100;
  const before = new Map();
  if (motion)
    for (const [id, b] of tiles)
      before.set(id, {
        box: b.getBoundingClientRect(),
        color: getComputedStyle(b).backgroundColor,
      });
  const focus = host.contains(document.activeElement)
    ? document.activeElement.dataset
    : null;
  host.className = "hm-board" + (boxes ? " hm-packed" : "");
  host.classList.toggle("hm-ranked", ranked);
  host.classList.toggle("hm-readable", readable);
  host.classList.toggle("hm-descriptive", !!data.descriptive);
  host.classList.toggle("hm-table", table);
  host.style.height = boxes ? height + "px" : "";
  if (!rows.length) {
    const filtered = data.rows.length > 0;
    host.innerHTML = `<div class="hm-empty">${icon("heatmap")}<p>${filtered ? "No matching tiles." : esc(data.empty || "No observations available.")}</p>${filtered ? "<button data-reset>Clear filters</button>" : data.action ? link(data.action) : ""}</div>`;
  } else if (table) {
    host.innerHTML = matrix(rows, data, opts);
  } else {
    const fragment = document.createDocumentFragment();
    let order = 0;
    for (const [i, g] of groups.entries()) {
      const box = boxes?.[i];
      const section = document.createElement("section");
      if (box) section.style.cssText = rect(box);
      const drill = group || groups.length > 1;
      section.innerHTML = ranked
        ? '<div class="hm-field"></div>'
        : `<button class="hm-group" data-drill="${esc(group ? "" : g.name)}" ${drill ? "" : "disabled"}><span>${group ? icon("arrowLeft") + " All · " : ""}${esc(g.name)}</span><small>${g.rows.length}${drill && !group ? icon("arrow") : ""}</small></button><div class="hm-field"></div>`;
      const field = section.lastChild;
      for (const [j, row] of g.rows.entries()) {
        const pos = box?.tiles[j];
        const existing = tiles.get(row.id);
        const button = existing || document.createElement("button");
        button.className = "hm-tile" + (row.held ? " is-held" : "");
        button.dataset.cell = row.id;
        button.dataset.heat = heatLevel(
          row.values[index],
          metric.max,
          sequential(metric),
        );
        button.dataset.scale =
          metric.type === "risk"
            ? "risk"
            : sequential(metric)
              ? "quantity"
              : "move";
        button.style.cssText = pos ? rect(pos) : "";
        const text = format(row.values[index], metric);
        const context = ranked
          ? [
              data.showNames ? row.sublabel || row.name : row.group,
              row.sublabel,
            ]
              .filter((v, i, items) => v && items.indexOf(v) === i)
              .join(" · ")
          : row.sublabel && row.sublabel !== g.name
            ? row.sublabel
            : row.name !== row.label
              ? row.name
              : "";
        const subtitle = context && context !== g.name ? context : "";
        // Lead with the displayed value so speech commands match the tile.
        const label = row.label + (row.stale ? "*" : "");
        button.setAttribute(
          "aria-label",
          [label, text, subtitle].filter(Boolean).join(" "),
        );
        button.setAttribute(
          "aria-description",
          [
            metric.label,
            text === "—" && "unavailable",
            row.held && "held",
            row.name !== row.label && row.name,
            row.group,
            row.sublabel,
            row.stale && "stale",
          ]
            .filter(
              (v, i, items) => v && v !== subtitle && items.indexOf(v) === i,
            )
            .join(", "),
        );
        button.innerHTML = `${row.held ? '<i aria-hidden="true"></i>' : ""}
          <b>${esc(label)}</b><span>${esc(text)}</span>
          ${row.trace?.length ? spark(row.trace) : ""}
          ${subtitle ? `<small>${esc(subtitle)}</small>` : ""}`;
        field.append(button);
        if (!existing && motion)
          button.animate(
            [
              { opacity: 0, translate: "0 5px" },
              { opacity: 1, translate: "0 0" },
            ],
            {
              duration: 260,
              delay: Math.min(order++, 20) * 12,
              fill: "backwards",
            },
          );
      }
      fragment.append(section);
    }
    host.replaceChildren(fragment);
    if (motion)
      for (const [id, button] of tiles) {
        if (!button.isConnected) continue;
        const previous = before.get(id),
          box = button.getBoundingClientRect();
        const dx = previous.box.x - box.x,
          dy = previous.box.y - box.y;
        if (
          Math.abs(dx) + Math.abs(dy) > 1 ||
          previous.color !== getComputedStyle(button).backgroundColor
        )
          button.animate(
            [
              {
                transform: `translate(${dx}px,${dy}px) scale(${previous.box.width / box.width},${previous.box.height / box.height})`,
                transformOrigin: "top left",
                backgroundColor: previous.color,
              },
              { transform: "none", transformOrigin: "top left" },
            ],
            { duration: 320, easing: "cubic-bezier(.2,.7,.25,1)" },
          );
      }
  }
  if (focus) {
    const key = ["cell", "column", "drill", "reset"].find(
      (key) => key in focus,
    );
    if (key)
      host
        .querySelector(`[data-${key}="${CSS.escape(focus[key])}"]`)
        ?.focus({ preventScroll: true });
  }
  return fallback;
}
