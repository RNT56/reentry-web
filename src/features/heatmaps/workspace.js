import { workspaceURL } from "../../app/router.js";
import {
  replayLength,
  heatOrders,
  orderHeatRows,
  replayDepth,
} from "../../domain/heatmaps.js";
import { mountChartFullscreen } from "../../shared/chart-fullscreen.js";
import { esc } from "../../shared/format.js";
import { icon } from "../../shared/icons.js";
import { motionStudy } from "../../shared/motion-study.js";
import { maps } from "./catalog.js";
import { loadMap } from "./data.js";
import {
  drawBoard,
  inspector,
  legend,
  replay,
  sequential,
  toolbar,
} from "./view.js";

export function mountHeatmaps(
  root,
  { model, params, ready, writeContext, go },
) {
  const map = Object.hasOwn(maps, params.get("map"))
    ? params.get("map")
    : "stocks";
  // Preserve old Assets bookmarks without redirecting fund holdings or futures.
  if (map === "assets") {
    params = new URLSearchParams(params);
    const oldTiles = new Map([
      ["GLD", "XAUUSD"],
      ["GC=F", "XAUUSD"],
      ["SLV", "XAGUSD"],
      ["USO", "WTI-SPOT"],
    ]);
    const replacement = oldTiles.get(params.get("tile"));
    if (replacement) params.set("tile", replacement);
    if (params.get("group") === "Commodities · funds")
      params.set("group", "Commodities");
  }
  const opts = {
    order: Object.hasOwn(heatOrders, params.get("sort"))
      ? params.get("sort")
      : "grouped",
    held: params.get("held") === "1",
    index: Number(params.get("metric")),
    group: params.get("group") || "",
    weighted: params.get("size") !== "equal",
    table: params.get("layout") === "table",
  };
  let pinned = params.get("tile"),
    offset = Number(params.get("back")) || 0;
  let data,
    snapshot,
    rows = [],
    depth = 0,
    timer,
    controller,
    loading = true,
    selected,
    toolsMarkup,
    inspectorMarkup,
    paintedWidth,
    frame;
  const compact = matchMedia("(max-width: 899px)");
  const find = (s) => root.querySelector(s);
  const href = (key) =>
    workspaceURL("markets", {
      view: "heatmap",
      map: key,
      palette: root.classList.contains("hm-alt") ? "blue" : null,
    });
  const sortOrder = () =>
    opts.table && opts.order === "grouped" ? "high" : opts.order;
  root.innerHTML = `<header class="hm-head">
    <nav aria-label="Heatmaps">${Object.entries(maps)
      .map(
        ([key, title]) =>
          `<a href="${esc(href(key))}" ${key === map ? 'aria-current="page"' : ""}>${title}</a>`,
      )
      .join("")}</nav>
    <label class="hm-map-picker">${icon("heatmap")}<select data-native data-map aria-label="Heatmap view">${Object.entries(
      maps,
    )
      .map(
        ([key, title]) =>
          `<option value="${key}" ${key === map ? "selected" : ""}>${title}</option>`,
      )
      .join("")}</select></label>
    <div class="hm-actions"><button data-palette title="Blue and amber palette" aria-label="Blue and amber palette" aria-pressed="false"><i></i></button><button data-refresh aria-label="Refresh heatmap" title="Refresh heatmap">${icon("refresh")}</button></div>
  </header>
  <div data-tools></div>
  <div class="hm-line"><h2></h2><div data-legend></div></div>
  <div class="hm-body"><div class="hm-main"><div data-timeline></div><p data-message role="status"></p><div class="hm-board"></div><details class="hm-method" hidden><summary>How to read this map</summary><p data-method></p></details></div>
    <aside class="hm-side" aria-label="Selected reading" hidden><div class="hm-inspect"></div><button data-unpin hidden>Unpin ${icon("close")}</button></aside>
  </div>
  <dialog class="hm-sheet"><button data-dismiss aria-label="Close details">${icon("close")}</button><div class="hm-inspect"></div></dialog>`;
  const board = find(".hm-board"),
    sheet = find("dialog"),
    status = find("[data-message]");
  const skyline = map === "sectors" && motionStudy("district");
  if (skyline) {
    skyline.hidden = true;
    board.after(skyline);
    skyline.addEventListener("inspect-sector", (event) => {
      board.querySelector(`[data-cell="${CSS.escape(event.detail)}"]`)?.click();
    });
  }
  function updateSkyline() {
    if (!skyline) return;
    skyline.hidden =
      opts.table ||
      !rows.some((row) => Number.isFinite(row.values[opts.index]));
    skyline.snapshot = {
      rows,
      index: opts.index,
      selected,
      alt: root.classList.contains("hm-alt"),
    };
  }
  const full = mountChartFullscreen(root, {
    buttonHost: find(".hm-actions"),
    label: maps[map] + " heatmap",
  });
  const active = find("nav [aria-current]");
  const rail = active.parentElement;
  rail.scrollLeft = Math.max(
    0,
    active.offsetLeft -
      rail.offsetLeft -
      (rail.clientWidth - active.offsetWidth) / 2,
  );
  function remember() {
    const values = {
      view: "heatmap",
      map,
      metric: opts.index || null,
      sort: opts.order === "grouped" ? null : opts.order,
      group: opts.group,
      layout: opts.table ? "table" : null,
      size: data.size && !opts.weighted ? "equal" : null,
      held: opts.held ? "1" : null,
      back: offset || null,
      tile: pinned,
      palette: root.classList.contains("hm-alt") ? "blue" : null,
    };
    if (map === "watchlist") values.list = data.list;
    if (map === "journal") values.lang = params.get("lang");
    if (map === "capitol")
      for (const key of ["days", "scope", "member", "q", "side", "chamber"])
        values[key] = params.get(key);
    writeContext("markets", values, { replace: true });
  }
  function inspect(id) {
    const row =
      rows.find((r) => r.id === id) ||
      rows.find((r) => Number.isFinite(r.values[opts.index])) ||
      rows[0];
    selected = row?.id;
    updateSkyline();
    for (const node of board.querySelectorAll("[data-cell]")) {
      const pressed = String(node.dataset.cell === pinned);
      if (node.getAttribute("aria-pressed") !== pressed)
        node.setAttribute("aria-pressed", pressed);
      (node.closest("tr") || node).classList.toggle(
        "hm-current",
        node.dataset.cell === selected,
      );
    }
    const html = inspector(row, data.metrics, opts.index);
    if (inspectorMarkup !== html) {
      find(".hm-side .hm-inspect").innerHTML = html;
      inspectorMarkup = html;
      if (sheet.open) sheet.querySelector(".hm-inspect").innerHTML = html;
    }
    find("[data-unpin]").hidden = !pinned;
    find(".hm-side").classList.toggle("hm-pinned", Boolean(pinned));
    find(".hm-side").hidden = !row;
  }
  function playbackControls() {
    if (!data?.replay) return;
    const play = find("[data-play]");
    play.innerHTML = icon(timer ? "pause" : "play");
    play.setAttribute("aria-label", timer ? "Pause history" : "Play history");
    const text = offset
      ? offset + (offset === 1 ? " bar ago" : " bars ago")
      : "Current";
    find("output").textContent = offset
      ? "−" + offset + (offset === 1 ? " bar" : " bars")
      : "";
    find("[data-latest]").disabled = !offset;
    const range = find("input[type=range]");
    range.max = depth || 1;
    range.value = (depth || 1) - offset;
    range.setAttribute("aria-valuetext", text);
    play.disabled = range.disabled = loading || !depth;
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    playbackControls();
  }
  function draw() {
    if (!data) return;
    const query = find("input[type=search]").value.toLowerCase().trim();
    rows = data.rows.filter(
      (r) =>
        (!opts.held || r.held) &&
        (!opts.group || r.group === opts.group) &&
        [r.name, r.label, r.group, r.sublabel]
          .join(" ")
          .toLowerCase()
          .includes(query),
    );
    if (data.replay && !loading) {
      depth = replayDepth(rows, opts.index);
      if ((!depth || !rows.length) && timer) stop();
      if (rows.length && offset > depth) {
        offset = depth;
        data = snapshot(offset);
        return draw();
      }
    }
    const order = sortOrder();
    rows = orderHeatRows(rows, opts.index, order);
    const sort = find("[data-sort]");
    sort.querySelector('[value="grouped"]').disabled = opts.table;
    sort.value = order;
    if (pinned && !rows.some((r) => r.id === pinned)) pinned = null;
    find("[data-palette]").hidden = sequential(data.metrics[opts.index]);
    find(".hm-line h2").textContent = data.title;
    find("[data-legend]").innerHTML = legend(
      data.metrics[opts.index],
      rows,
      opts.index,
    );
    paintedWidth = board.clientWidth;
    const fallback = drawBoard(board, data, rows, { ...opts, order });
    find(".hm-method").hidden = !data.rows.length;
    find("[data-method]").textContent =
      (fallback ? "Equal tiles for legibility. " : "") +
      (data.rows.some((r) => r.held)
        ? "Dots mark listings in your portfolio. "
        : "") +
      data.method;
    if (!loading) {
      const missing = rows.filter(
        (r) => !Number.isFinite(r.values[opts.index]),
      ).length;
      if (missing && missing === rows.length)
        status.textContent =
          "No readings available. Try another measure or refresh.";
      else if (missing)
        status.textContent = `${missing} unavailable · Hatching marks missing readings.`;
      else if (fallback && board.clientWidth >= 500)
        status.textContent = "Equal tiles keep smaller positions readable.";
      else status.textContent = "";
    }
    find("[data-held]")?.setAttribute("aria-pressed", String(opts.held));
    find("[data-size]")?.toggleAttribute(
      "hidden",
      opts.table || order !== "grouped",
    );
    for (const node of root.querySelectorAll(".hm-toolbar [data-metric]"))
      node.setAttribute(
        "aria-pressed",
        String(Number(node.dataset.metric) === opts.index),
      );
    for (const node of root.querySelectorAll("[data-layout]"))
      node.setAttribute(
        "aria-pressed",
        String((node.dataset.layout === "table") === opts.table),
      );
    playbackControls();
    inspect(pinned || selected);
  }
  function setOffset(value) {
    offset = value;
    data = snapshot(offset);
    draw();
    remember();
  }
  function adopt(result) {
    const first = !data;
    snapshot = typeof result === "function" ? result : () => result;
    if (!Number.isInteger(offset) || offset < 0 || offset > replayLength)
      offset = 0;
    data = snapshot(offset);
    if (!data.replay) offset = 0;
    if (!data.metrics[opts.index]) opts.index = 0;
    if (!data.rows.some((r) => r.group === opts.group)) opts.group = "";
    if (!data.size) opts.weighted = false;
    if (!data.rows.some((r) => r.held)) opts.held = false;
    if (first || !loading) {
      const search = find("input[type=search]");
      const text = search?.value || "";
      const active = search && document.activeElement === search;
      const tools = find("[data-tools]");
      const markup = toolbar(data, opts);
      if (first || toolsMarkup !== markup) {
        tools.innerHTML = markup;
        toolsMarkup = markup;
      }
      find("input[type=search]").value = text;
      if (active) find("input[type=search]").focus({ preventScroll: true });
      if (first)
        find("[data-timeline]").innerHTML = data.replay ? replay() : "";
    }
    draw();
  }
  async function load() {
    stop();
    loading = true;
    const refreshing = !!data;
    playbackControls();
    controller = new AbortController();
    const { signal } = controller;
    root.querySelectorAll("[data-refresh]").forEach((b) => (b.disabled = true));
    status.textContent = "Checking " + maps[map] + "…";
    if (!data)
      board.innerHTML =
        '<div class="hm-skeleton" aria-hidden="true">' +
        "<i></i>".repeat(18) +
        "</div>";
    try {
      const result = await loadMap(map, {
        model,
        params,
        signal,
        progress(step, n, total) {
          status.textContent = `Checking ${total} listings · ${n} processed`;
          if (!refreshing) adopt(step);
        },
      });
      if (signal.aborted) return;
      loading = false;
      adopt(result);
      remember();
    } catch (error) {
      if (signal.aborted) return;
      loading = false;
      playbackControls();
      if (!data)
        board.innerHTML =
          '<div class="hm-empty"><button data-refresh>Retry heatmap</button></div>';
      status.textContent = error.message;
    } finally {
      if (!signal.aborted) {
        root
          .querySelectorAll("[data-refresh]")
          .forEach((b) => (b.disabled = false));
        ready();
      }
    }
  }
  function palette(on) {
    root.classList.toggle("hm-alt", on);
    updateSkyline();
    for (const a of rail.querySelectorAll("a"))
      a.href = href(new URLSearchParams(a.hash.split("?")[1]).get("map"));
    find("[data-palette]").setAttribute("aria-pressed", String(on));
  }
  palette(params.get("palette") === "blue");
  function interact(event) {
    const el = event.target;
    const anchor = el.closest("a");
    if (anchor) {
      if (
        anchor.closest(".hm-inspect") &&
        anchor.hash.startsWith("#/markets?view=heatmap")
      ) {
        const route = new URLSearchParams(anchor.hash.split("?")[1]);
        anchor.href = workspaceURL("markets", {
          ...Object.fromEntries(route),
          metric: opts.index || null,
          back: offset || null,
          palette: root.classList.contains("hm-alt") ? "blue" : null,
        });
      }
      full.close();
      if (sheet.open) sheet.close();
      return;
    }
    const button =
      el.closest("button") ||
      el.closest("[data-row]")?.querySelector("[data-cell]");
    if (!button) return;
    const d = button.dataset;
    if ("refresh" in d && !loading) return load();
    if ("palette" in d) {
      palette(!root.classList.contains("hm-alt"));
      if (data) remember();
      return;
    }
    if (!data) return;
    if ("dismiss" in d) return sheet.close();
    if ("cell" in d || "unpin" in d) {
      stop();
      pinned = d.cell && (compact.matches || pinned !== d.cell) ? d.cell : null;
      inspect(d.cell || selected);
      if ("unpin" in d && selected)
        board.querySelector(`[data-cell="${CSS.escape(selected)}"]`)?.focus();
      if (compact.matches && pinned) {
        sheet.querySelector(".hm-inspect").innerHTML = find(
          ".hm-side .hm-inspect",
        ).innerHTML;
        sheet.setAttribute(
          "aria-label",
          rows.find((r) => r.id === pinned).label,
        );
        sheet.showModal();
      }
      remember();
      return;
    }
    if ("play" in d) {
      if (timer) return stop();
      if (!depth) return;
      if (!offset) setOffset(depth);
      timer = setInterval(() => {
        setOffset(offset - 1);
        if (!offset) stop();
      }, 850);
      playbackControls();
      return;
    }
    if ("latest" in d) {
      stop();
      find("[data-play]").focus();
      return setOffset(0);
    }
    if ("column" in d) {
      if (d.column === "name") opts.order = opts.order === "az" ? "za" : "az";
      else {
        const index = Number(d.column);
        opts.order =
          opts.index === index && sortOrder() === "high" ? "low" : "high";
        opts.index = index;
      }
    } else if ("held" in d) opts.held = !opts.held;
    else if ("layout" in d) opts.table = d.layout === "table";
    else if ("metric" in d) {
      opts.index = Number(d.metric);
      if (opts.table && ["az", "za"].includes(opts.order)) opts.order = "high";
    } else if ("drill" in d || "reset" in d) {
      opts.group = d.drill || "";
      if (find("[data-group]")) find("[data-group]").value = opts.group;
      if ("reset" in d) {
        opts.held = false;
        find("input[type=search]").value = "";
      }
    } else return;
    draw();
    remember();
    if ("drill" in d) board.querySelector(".hm-group")?.focus();

    if ("reset" in d) find("input[type=search]").focus();
  }
  sheet.addEventListener("click", (event) => {
    if (
      event.target === sheet &&
      event.clientY < sheet.getBoundingClientRect().top
    )
      sheet.close();
  });
  root.onclick = interact;
  root.onchange = ({ target: el }) => {
    if (el.matches("[data-map]")) {
      full.close();
      go(href(el.value));
      return;
    }
    if (el.matches("[data-list]")) {
      full.close();
      go(
        workspaceURL("markets", {
          view: "heatmap",
          map,
          list: el.value,
          sort: opts.order,
          layout: opts.table ? "table" : null,
          metric: opts.index || null,
          palette: root.classList.contains("hm-alt") ? "blue" : null,
        }),
      );
      return;
    }
    if (el.matches("[data-sort]")) opts.order = el.value;
    else if (el.matches("[data-size]")) opts.weighted = el.value === "weighted";
    else if (el.matches("[data-group]")) opts.group = el.value;
    else return;
    draw();
    remember();
  };
  root.oninput = ({ target: el }) => {
    if (el.type === "search") {
      draw();
      remember();
    }
    if (el.type === "range") {
      stop();
      setOffset(depth - el.valueAsNumber);
    }
  };
  function preview(event) {
    const cell = event.target.closest("[data-cell],[data-row]");
    if (cell && !pinned && !compact.matches) {
      const id = cell.dataset.cell || cell.dataset.row;
      if (id !== selected) inspect(id);
    }
  }
  board.onpointerover = preview;
  board.addEventListener("focusin", preview);
  root.onkeydown = (event) => {
    if (event.key === "Escape" && pinned && !sheet.open && !full.isActive()) {
      pinned = null;
      inspect(selected);
      remember();
      return;
    }
    const cell = event.target.closest("[data-cell]");
    if (
      !cell ||
      ![
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "Home",
        "End",
      ].includes(event.key)
    )
      return;
    event.preventDefault();
    const cells = [...board.querySelectorAll("[data-cell]")];
    const current = cell.getBoundingClientRect();
    let next,
      best = Infinity;
    for (const candidate of cells) {
      const box = candidate.getBoundingClientRect();
      const dx = box.x - current.x + (box.width - current.width) / 2,
        dy = box.y - current.y + (box.height - current.height) / 2;
      const along = {
        ArrowLeft: -dx,
        ArrowRight: dx,
        ArrowDown: dy,
        ArrowUp: -dy,
      }[event.key];
      const cross = Math.abs(
        ["ArrowLeft", "ArrowRight"].includes(event.key) ? dy : dx,
      );
      const score = along + cross * 2;
      if (along > 1 && score < best) {
        best = score;
        next = candidate;
      }
    }
    (event.key === "Home"
      ? cells[0]
      : event.key === "End"
        ? cells.at(-1)
        : next
    )?.focus();
  };
  function scheduleDraw() {
    if (!data) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  }
  window.addEventListener("resize", scheduleDraw);
  const resize = new ResizeObserver(() => {
    if (!data || board.clientWidth === paintedWidth) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  });
  resize.observe(board);
  load();
  return {
    portfolioChanged() {
      if (sheet.open) sheet.close();
      if (snapshot) adopt(snapshot);
    },
    watchlistsChanged() {
      if (map === "watchlist") {
        controller.abort();
        return load();
      }
    },
    destroy() {
      controller.abort();
      stop();
      window.removeEventListener("resize", scheduleDraw);
      resize.disconnect();
      cancelAnimationFrame(frame);
      if (sheet.open) sheet.close();
      full.destroy();
    },
  };
}
