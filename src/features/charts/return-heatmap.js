import { relativeChange } from "../../domain/heatmaps.js";
import { heatLevel, heatPercent } from "../../shared/heat.js";
import { esc } from "../../shared/format.js";
import { chartTimeLabel } from "./chart-time.js";

// Use only visible observations. Recompute lazily so scrolling a chart with
// a collapsed strip never allocates cells or triggers another history request.
export function attachReturnHeatmap(root, inspect) {
  const panel = document.createElement("details");
  panel.className = "chart-heat";
  panel.hidden = true;
  panel.innerHTML = `<summary>Return heatmap</summary><p></p><output></output><div role="group" aria-label="Visible bar changes"></div>`;
  root.append(panel);
  const field = panel.querySelector("div");
  let source, start, end, rendered;
  const output = panel.querySelector("output");
  function highlight(cell) {
    const previous = field.querySelector('[aria-current="true"]');
    previous?.removeAttribute("aria-current");
    if (previous) previous.tabIndex = -1;
    cell.setAttribute("aria-current", "true");
    cell.tabIndex = 0;
    output.textContent = cell.getAttribute("aria-label");
  }
  function paint() {
    if (!panel.open || panel.hidden || rendered) return;
    const label = chartTimeLabel(source, {
      visibleFrom: start,
      visibleTo: end,
    });
    const points = source.points,
      items = [];
    for (let i = start + 1; i <= end; i++) {
      const change = relativeChange(points[i].price, points[i - 1].price);
      const text = heatPercent(change);
      const title =
        label(points[i - 1].time) +
        " – " +
        label(points[i].time) +
        " · " +
        text;
      items.push(
        `<button type="button" tabindex="-1" data-bar="${i}" data-heat="${heatLevel(change, 3)}" aria-label="${esc(title)}">${esc(text)}</button>`,
      );
    }
    panel.querySelector("p").textContent =
      `${items.length} visible bar ${items.length === 1 ? "change" : "changes"} · ${source.currency || "Native price"} · colour saturates at ±3%`;
    field.innerHTML = items.join("");
    highlight(field.lastElementChild);
    rendered = true;
  }
  panel.ontoggle = paint;
  function pick(event) {
    const cell = event.target.closest("[data-bar]");
    if (!cell) return;
    inspect(Number(cell.dataset.bar), true);
    highlight(cell);
  }
  field.addEventListener("focusin", pick);
  field.onpointerover = field.onclick = pick;
  field.onkeydown = (event) => {
    const cells = [...field.children];
    const current = cells.indexOf(event.target);
    if (current < 0) return;
    const columns = cells.filter(
      (cell) => cell.offsetTop === cells[0].offsetTop,
    ).length;
    const next = {
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      ArrowUp: current - columns,
      ArrowDown: current + columns,
      Home: 0,
      End: cells.length - 1,
    }[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    cells[next]?.focus();
  };
  return (data, geometry) => {
    panel.hidden = !geometry || geometry.visibleFrom >= geometry.visibleTo;
    if (panel.hidden) return;
    const from = Math.max(geometry.visibleFrom, geometry.visibleTo - 30);
    if (source === data && start === from && end === geometry.visibleTo) return;
    source = data;
    start = from;
    end = geometry.visibleTo;
    rendered = false;
    paint();
  };
}
