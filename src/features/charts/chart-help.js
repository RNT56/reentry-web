export const chartTouchMarkup =
  '<button type="button" class="chart-touch-toggle" data-chart-touch aria-pressed="false" aria-label="Enable touch chart interaction">Touch chart</button>';

export function chartHelpMarkup({
  drawings = false,
  touch = true,
  log = true,
} = {}) {
  return `<div class="chart-interaction-controls">
    ${touch ? chartTouchMarkup : ""}
    <details class="chart-help">
      <summary><span>Help</span></summary>
      <div class="chart-help-content">
        <strong>Explore the chart</strong>
        <dl>
          <div><dt>Inspect</dt><dd>Point at a value, or focus the chart and use ← / →. Home and End reach the visible endpoints.</dd></div>
          <div><dt>Zoom & fit</dt><dd>Scroll or pinch around a value. Use + / − to zoom and 0 to fit both axes.</dd></div>
          <div><dt>Pan & scale</dt><dd>Drag the plot, or hold Shift with an arrow key. Drag either axis to scale it. Double-click an axis to reset it.</dd></div>
          <div><dt>On a phone</dt><dd>Swipe the chart to scroll the page. Choose Touch chart to pan or pinch, then Scroll page to resume scrolling.</dd></div>
${log ? "<div><dt>Log scale</dt><dd>Equal vertical distances represent equal percentage changes. Available for positive values.</dd></div>" : ""}
          ${drawings ? "<div><dt>Your drawings</dt><dd>Open Drawing tools and choose a mark. Click its anchors, or inspect with the arrow keys and press Enter. Select a mark to edit its exact values. Escape cancels a tool and Delete removes the selected mark. Undo uses Ctrl / ⌘ + Z.</dd></div><div><dt>Chart layers</dt><dd>Observed prices use a solid line. Your analysis uses dashed marks. AI levels use dotted lines and an AI label. Gaps remain unconnected.</dd></div>" : "<div><dt>Data & reference levels</dt><dd>Observed values retain their actual dates and gaps. Reference levels use dashed lines and labels. Compare series through their labeled legend.</dd></div>"}
        </dl>
        <button type="button" data-chart-help-close>Close help</button>
      </div>
    </details>
  </div>`;
}

export function mountChartHelp(
  root,
  plot,
  { onTouchChange = () => {}, onOpen = () => {} } = {},
) {
  const button = root.querySelector("[data-chart-touch]"),
    help = root.querySelector(".chart-help");
  let touch = false;
  function setTouch(value) {
    if (touch === value) return;
    onTouchChange();
    touch = value;
    plot.classList.toggle("chart-touch-enabled", touch);
    button.setAttribute("aria-pressed", String(touch));
    button.setAttribute(
      "aria-label",
      touch ? "Return to page scrolling" : "Enable touch chart interaction",
    );
    button.textContent = touch ? "Scroll page" : "Touch chart";
  }
  const click = (event) => {
    if (event.target.closest("summary") === help.querySelector("summary"))
      help.querySelector("summary").focus({ preventScroll: true });
    if (event.target.closest("[data-chart-touch]") === button) setTouch(!touch);
    if (event.target.closest("[data-chart-help-close]")) {
      help.open = false;
      help.querySelector("summary").focus({ preventScroll: true });
    }
  };
  const keydown = (event) => {
    if (
      event.key === "Escape" &&
      help.open &&
      (root.contains(document.activeElement) ||
        root.classList.contains("chart-fullscreen"))
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      help.open = false;
      help.querySelector("summary").focus({ preventScroll: true });
    }
  };
  const toggle = () => {
    if (!help.open) return;
    if (!help.contains(document.activeElement))
      help.querySelector("summary").focus({ preventScroll: true });
    onOpen();
    if (!root.classList.contains("chart-fullscreen"))
      help
        .querySelector(".chart-help-content")
        .scrollIntoView({ block: "nearest", behavior: "instant" });
  };
  root.addEventListener("click", click);
  document.addEventListener("keydown", keydown, true);
  help.addEventListener("toggle", toggle);
  return {
    touchEnabled: () => touch,
    allowsPointer: (event) => event.pointerType !== "touch" || touch,
    enableTouch: () => setTouch(true),
    close: () => {
      help.open = false;
    },
    destroy() {
      root.removeEventListener("click", click);
      document.removeEventListener("keydown", keydown, true);
      help.removeEventListener("toggle", toggle);
    },
  };
}
