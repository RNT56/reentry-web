import { esc } from "./format.js";
import { icon } from "./icons.js";

export function heatPercent(value) {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  const magnitude = Math.abs(value);
  return (
    sign +
    (magnitude && magnitude < 0.005 ? "<0.01" : magnitude.toFixed(2)) +
    "%"
  );
}

export function heatLevel(value, limit, sequential = false) {
  if (!Number.isFinite(value)) return "missing";
  if (!value || !limit) return 0;
  const level = Math.min(4, Math.ceil((Math.abs(value) * 4) / limit));
  return sequential ? level : Math.sign(value) * level;
}

export function heatLink(
  map,
  label,
  values = [],
  limit = 1,
  sequential = false,
  params = {},
) {
  const query = new URLSearchParams({ view: "heatmap", map, ...params });
  const marks = values.length
    ? '<span class="heat-strip" aria-hidden="true">' +
      values
        .slice(0, 24)
        .map((v) => `<i data-heat="${heatLevel(v, limit, sequential)}"></i>`)
        .join("") +
      "</span>"
    : icon("heatmap");
  return `<a class="heat-link${sequential ? " heat-quantity" : ""}" href="#/markets?${esc(query)}">${marks}<span>${esc(label)}</span>${icon("arrow")}</a>`;
}
