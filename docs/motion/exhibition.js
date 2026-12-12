import { player } from "../../src/features/motion/player.js";
import { ease } from "../../src/features/motion/model.js";
import { port } from "../../src/features/motion/port.js";
import { silicon } from "../../src/features/motion/silicon.js";
import { mint } from "../../src/features/motion/mint.js";
import { district } from "../../src/features/motion/district.js";
import { hill } from "../../src/features/motion/hill.js";
import portStill from "../../public/motion/port.webp";
import siliconStill from "../../public/motion/silicon.webp";
import mintStill from "../../public/motion/mint.webp";
import districtStill from "../../public/motion/district.webp";
import hillStill from "../../public/motion/hill.webp";
import { basket } from "./sample.js";
import {
  calculatorExample,
  calculatorEstimate,
} from "../../src/features/calculator/model.js";
import { icon } from "../../src/shared/icons.js";
import { heatPercent } from "../../src/shared/heat.js";

const studies = [
  {
    id: "port",
    create: port,
    poster: portStill,
    title: "Port of <em>entry</em>",
    nav: "Port of entry",
    label: "Globe",
    location: "Port dossier",
    alt: "A pilot boat circles a moored container ship as two gantry cranes shuttle cargo at a miniature port.",
    summary:
      "Take a closer look at the quay. A pilot boat threads between buoys while two cranes unload the ship, one container at a time.",
    note: "Add a small port scene below the existing map. Keep vessel reports, timestamps and route gaps in the voyage panel. The miniature is an illustration, independent of AIS.",
  },
  {
    id: "silicon",
    create: silicon,
    poster: siliconStill,
    title: "Under <em>the lid</em>",
    nav: "Under the lid",
    label: "Journal",
    location: "Semiconductors",
    alt: "An exploded chip package bearing the Reentry wave. Pulses run along copper traces and through its layers.",
    summary:
      "The tide stays on the cover. Further down, a chip opens layer by layer beside an edition about the economics of making silicon.",
    note: "Place the illustration next to semiconductor coverage below the cover. Let readers open the package, then leave it still while they read. Keep article text and published editions intact.",
  },
  {
    id: "mint",
    create: mint,
    poster: mintStill,
    title: "The share <em>press</em>",
    nav: "The share press",
    label: "Buybacks",
    location: "Worked example",
    start: 0.62,
    alt: "A brass and enamel press turns euros into share tiles. Each tile in the output stack represents five shares.",
    summary:
      "The same cash has to stretch further. Add five or ten shares and watch the gold tiles stack up as the price per share falls.",
    note: "Add the press beside the calculator’s worked example. Each output tile stands for five shares. The coins and moving belt illustrate the steps. Keep the exact amounts in the ledger.",
  },
  {
    id: "district",
    create: district,
    poster: districtStill,
    title: "Market <em>lights</em>",
    nav: "Market lights",
    label: "Markets",
    location: "Sector heatmap",
    alt: "A miniature city with eleven sector ETF towers. The lit height is the size of the move. Plus signs indicate gains and minus signs indicate losses.",
    summary:
      "Each tower follows one sector ETF. The lit floors show the size of its move. Pick a rooftop to inspect the signed return.",
    note: "Offer a skyline alongside the Sectors heatmap. Keep positions fixed through replay. Use the same readings as the tiles and let the existing table handle exact comparisons.",
  },
  {
    id: "hill",
    create: hill,
    poster: hillStill,
    title: "Signal <em>Hill</em>",
    nav: "Signal Hill",
    label: "Home",
    location: "Sign-in background",
    start: 1.55,
    alt: "A radio telescope turns above a wooded hillside. A cable car crosses a waterfall as birds circle the station.",
    summary:
      "A quiet station in the hills fills the space beside sign-in. The dish sweeps the sky until the first field gets focus.",
    note: "Use the empty side of a wide sign-in screen. Stop motion while entering credentials. At phone widths, move the scene below the primary actions so it never delays access.",
  },
];

const $ = (s) => document.querySelector(s),
  root = document.body;
const media = matchMedia("(prefers-reduced-motion: reduce)");
const money = (n) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR" }).format(
    n,
  );
const two = (n) => String(n).padStart(2, "0");
const initial = Math.max(
  0,
  studies.findIndex((s) => s.id === location.hash.slice(1)),
);
let current,
  mode = "study",
  paused = media.matches,
  focused = false,
  expanded = false;
let selected = 0,
  snapshot = 0,
  previous = 0,
  auto = true,
  nextStep = 3;
let spread = "cycle",
  dusk = 0,
  hillNight = 0,
  extra = 5,
  changeTime = -10,
  origin = 0,
  failed = false;
const canvas = $("#art"),
  modal = $("dialog"),
  pin = $("#pin");
const reel = $("#reel"),
  copy = $("#copy"),
  actions = $("#actions"),
  cover = $("#cover");
const id = () => studies[current].id;
const isPage = () => mode === "page";
const options = (name, labels, values, active) =>
  '<div class="choices" role="group" aria-label="' +
  name +
  '">' +
  labels
    .map(
      (label, i) =>
        '<button data-value="' +
        values[i] +
        '" aria-pressed="' +
        (String(values[i]) === String(active)) +
        '">' +
        label +
        "</button>",
    )
    .join("") +
  "</div>";
function still() {
  failed = true;
  view?.destroy();
  view = undefined;
  snapshot = 0;
  extra = 0;
  hillNight = 0;
  root.classList.add("still");
  canvas.hidden = true;
  pin.hidden = true;
  $("#fallback").hidden = false;
  $("#unsupported").hidden = false;
  $("#playback").hidden = true;
  if (current !== undefined) layout();
}
let view;
try {
  view = player(canvas, {
    onLost: still,
    onPick(index) {
      if (id() === "district") chooseSector(index);
    },
    renderState(t, clock) {
      if (id() === "district" && auto && t >= nextStep) {
        step((snapshot + 1) % 5);
        nextStep = t + 3;
      }
      const f = media.matches ? 1 : ease((clock - changeTime) / 0.69);
      if (id() === "hill")
        return {
          dusk: isPage() ? 0 : 0.875 * (origin + (hillNight - origin) * f),
        };
      if (id() === "port") return { dusk: origin + (dusk - origin) * f };
      if (id() === "silicon") {
        const target =
          spread === "cycle"
            ? ease(0.517 + 0.575 * Math.cos((t * Math.PI * 2) / 11))
            : Number(spread);
        return { spread: origin + (target - origin) * f };
      }
      if (id() === "mint") return { extra: origin + (extra - origin) * f };
      if (id() === "district")
        return {
          values: basket.map((b) => b.returns[snapshot]),
          prior: basket.map((b) => b.returns[previous]),
          progress: f,
          selected,
        };
      return {};
    },
    onDraw(stage, model) {
      if (!model.roofPins) return;
      const [x, y] = stage.project(model.roofPins[selected]);
      pin.style.left = Math.max(16, Math.min(84, x)) + "%";
      pin.style.top = Math.max(0, Math.min(92, y)) + "%";
      pin.classList.toggle("below", y < 12);
    },
  });
} catch {
  still();
}
function refresh() {
  view?.play(!paused && !focused && !modal.open);
  const el = $("#playback"),
    name = paused ? "Play motion" : "Pause motion";
  el.innerHTML = icon(paused ? "play" : "pause");
  el.title = name;
  el.setAttribute("aria-label", name);
}
function transition(from) {
  origin = from;
  changeTime = view?.clock ?? 0;
  view?.redraw(0.76);
}
function step(n) {
  previous = snapshot;
  snapshot = n;
  transition(0);
  readings();
}
function chooseSector(n) {
  selected = n;
  auto = false;
  readings();
  view?.redraw();
}
function readings() {
  const item = basket[selected],
    v = item.returns[snapshot];
  pin.textContent = item.symbol + "   " + heatPercent(v);
  pin.dataset.down = String(v < 0);
  if (!$("#replay")) return;
  $("#replay").value = String(snapshot);
  $("#day").textContent = "Day " + (snapshot + 1) + " / 5";
  $("#play").innerHTML = icon(auto && !paused ? "pause" : "play");
  $("#play").setAttribute(
    "aria-label",
    auto && !paused ? "Pause sample replay" : "Play sample replay",
  );
  $("#selection").textContent = heatPercent(v);
  $("#selection").dataset.down = String(v < 0);
  $("#basket").value = String(selected);
  document.querySelectorAll("[data-issuer]").forEach((b) => {
    const i = Number(b.dataset.issuer);
    b.setAttribute("aria-pressed", i === selected);
    const value = basket[i].returns[snapshot];
    b.lastElementChild.textContent = heatPercent(value);
    b.lastElementChild.dataset.down = String(value < 0);
  });
}
function context() {
  switch (id()) {
    case "port":
      return (
        '<div class="locator">' +
        ARTWORK.map +
        '</div><p class="overline">Globe / Europe</p><h1>' +
        ARTWORK.name +
        '</h1><p class="minor">Cargo mix · Catalogue example</p><div class="cargo">' +
        Object.values(ARTWORK.cargo)
          .map((p) => '<i style="flex:' + p + '"></i>')
          .join("") +
        '</div><ul class="facts">' +
        Object.values(ARTWORK.cargo)
          .map(
            (v, i) =>
              "<li><span>" +
              ["Energy", "Containers", "Dry bulk", "General cargo"][i] +
              "</span><b>" +
              v +
              "%</b></li>",
          )
          .join("") +
        '</ul><p class="minor">Illustrative terminal · No live vessel positions</p>'
      );
    case "silicon":
      return (
        '<p class="overline">Semiconductors / INTC</p><h1>' +
        ARTWORK.article.title +
        '</h1><p class="description">' +
        ARTWORK.article.excerpt +
        '</p><p class="minor">15 November 2026 &nbsp; · &nbsp; Edition excerpt</p>'
      );
    case "mint":
      return '<p class="overline">Buyback calculator</p><h1>Worked example</h1><p class="description">Sell 100 shares at €150 after buying at €100. This example uses a 20% tax rate and a €1 fee on each trade.</p><ul class="facts"><li>Gross proceeds<b>€15,000.00</b></li><li>Estimated tax<b>€999.80</b></li><li>Fees<b>€2.00</b></li><li>Available for shares<b>€13,998.20</b></li></ul>';
    case "district":
      return (
        '<p class="overline">Markets / Heatmaps</p><h1>Sector ETFs</h1><p class="minor">Sample returns · Lit height shows absolute change.</p><div class="sector-list">' +
        basket
          .map(
            (s, i) =>
              '<button data-issuer="' +
              i +
              '" title="' +
              s.name +
              '">' +
              s.symbol +
              "<b></b></button>",
          )
          .join("") +
        "</div>"
      );
    case "hill":
      return (
        '<p class="overline">Home / Sign-in preview</p><h1>Sign in</h1><div class="form"><div class="passkey">' +
        icon("passkey") +
        'Continue with passkey</div><div class="divider">or use your password</div><span>Username</span><button data-field="username">Your username</button><span>Password</span><button data-field="password">Your password ' +
        icon("eye") +
        '</button><div class="submit">Sign in ' +
        icon("arrow") +
        '</div></div><p class="minor">Select a field to pause the scene. This preview accepts no credentials.</p>'
      );
  }
}
function controls() {
  switch (id()) {
    case "port":
      return options(
        "Harbour lighting",
        ["Daylight", "Blue hour"],
        [0, 1],
        dusk,
      );
    case "silicon":
      return options(
        "Chip layers",
        ["Cycle", "Open", "Closed"],
        ["cycle", 1, 0],
        spread,
      );
    case "mint":
      return (
        '<div class="quote" aria-live="polite"></div>' +
        options("Extra shares", ["Same", "+5%", "+10%"], [0, 5, 10], extra) +
        '<p class="minor">One tile = five shares &nbsp; · &nbsp; Worked example</p>'
      );
    case "district":
      return (
        '<div class="instrument"><div><select id="basket" aria-label="Sector ETF">' +
        basket
          .map(
            (b, i) =>
              '<option value="' +
              i +
              '">' +
              b.symbol +
              " · " +
              b.name +
              "</option>",
          )
          .join("") +
        '</select><strong id="selection"></strong></div><div><button class="round" id="play"></button><input id="replay" type="range" min="0" max="4" step="1" aria-label="Sample trading day"><span id="day"></span></div></div><p class="minor">Illustrative returns · Five sample days</p>'
      );
    case "hill":
      return isPage()
        ? ""
        : options(
            "Hill lighting",
            ["Daylight", "Night shift"],
            [0, 1],
            hillNight,
          );
  }
}
function quote() {
  const { ceiling } = calculatorEstimate({
    ...calculatorExample,
    extraShares: extra,
  });
  $(".quote").innerHTML =
    "<div><small>Target shares</small><strong>" +
    ceiling.qty +
    "</strong></div><div><small>Buy back at or below</small><strong>" +
    money(ceiling.price) +
    "</strong></div>";
}
function layout() {
  const item = studies[current];
  root.classList.toggle("context", isPage());
  root.classList.toggle("moon", !!hillNight);
  for (const el of document.querySelectorAll(".mode [data-mode]"))
    el.setAttribute("aria-pressed", el.dataset.mode === mode);
  cover.hidden = !isPage() || id() !== "silicon";
  if (!cover.hidden) {
    cover.style.backgroundImage = "url(" + ARTWORK.tide + ")";
    cover.innerHTML =
      '<small class="overline">Independent investment research</small><h2>Reentry <em>Journal</em></h2>';
  }
  copy.innerHTML = isPage()
    ? context()
    : '<div class="overline eyebrow"><i></i>' +
      item.label +
      " &nbsp; / &nbsp; " +
      item.location +
      "</div><h1>" +
      item.title +
      '</h1><p class="description">' +
      item.summary +
      "</p>";
  actions.innerHTML = controls();
  pin.hidden = id() !== "district" || failed;
  canvas.setAttribute("aria-label", item.alt);
  $("#fallback").alt = item.alt;
  $("#fallback").src = item.poster;
  if (id() === "district") readings();
  if (id() === "mint") quote();
  view?.redraw();
  refresh();
}
function show(index) {
  if (current === index) return;
  current = index;
  focused = false;
  changeTime = -10;
  const item = studies[index];
  root.dataset.scene = item.id;
  document.title = item.nav + " · Reentry motion studies";
  for (const [i, el] of [...reel.children].entries())
    el.setAttribute("aria-pressed", i === index);
  layout();
  if (!failed) {
    view.show(item.create(), item.start || 0);
    nextStep = 3;
  }
}
function toggleExpand() {
  expanded = !expanded;
  root.classList.toggle("expanded", expanded);
  const label = expanded ? "Exit enlarged view" : "Expand artwork";
  $("#expand").title = label;
  $("#expand").setAttribute("aria-label", label);
  $("#expand").innerHTML = expanded ? icon("close") : expandIcon;
  if (innerWidth < 800) window.scrollTo(0, 0);
}
function select(index) {
  if (expanded) toggleExpand();
  show(index);
  history.replaceState(null, "", "#" + id());
}
const expandIcon = $("#expand").innerHTML;
reel.innerHTML = studies
  .map(
    (s, i) =>
      '<button data-index="' +
      i +
      '"><img alt="" src="' +
      s.poster +
      '"><span><small><u>' +
      two(i + 1) +
      " <i>/</i></u> " +
      s.label +
      "</small><b>" +
      s.nav +
      "</b></span></button>",
  )
  .join("");
$("#guide").innerHTML = studies
  .map(
    (s, i) =>
      '<section><button data-index="' +
      i +
      '"><img alt="" src="' +
      s.poster +
      '"><span>' +
      s.label +
      " · " +
      s.location +
      "</span>" +
      icon("arrowUpRight") +
      "</button><p>" +
      s.note +
      "</p></section>",
  )
  .join("");
document.addEventListener("click", (event) => {
  const btn = event.target.closest("button");
  if (!btn) return;
  const data = btn.dataset;
  if (data.index !== undefined) {
    if (modal.open) modal.close();
    select(Number(data.index));
    return;
  }
  if (data.mode) {
    if (expanded) toggleExpand();
    mode = data.mode;
    layout();
    return;
  }
  if (data.issuer !== undefined) chooseSector(Number(data.issuer));
  if (data.value !== undefined) {
    if (id() === "hill") {
      transition(hillNight);
      hillNight = Number(data.value);
      root.classList.toggle("moon", !!hillNight);
    }
    if (id() === "port") {
      transition(dusk);
      dusk = Number(data.value);
    }
    if (id() === "mint") {
      transition(extra);
      extra = Number(data.value);
      quote();
    }
    if (id() === "silicon") {
      transition(
        spread === "cycle"
          ? ease(
              0.517 + 0.575 * Math.cos(((view?.time || 0) * Math.PI * 2) / 11),
            )
          : Number(spread),
      );
      spread = data.value;
    }
    for (const node of actions.querySelectorAll("[data-value]"))
      node.setAttribute("aria-pressed", node === btn);
  }
  switch (btn.id) {
    case "play":
      auto = paused || !auto;
      paused = false;
      nextStep = (view?.time || 0) + 1.85;
      refresh();
      readings();
      break;
    case "expand":
      toggleExpand();
      break;
    case "playback":
      paused = !paused;
      refresh();
      if (id() === "district") readings();
      break;
    case "out":
      view.zoom(0.85);
      break;
    case "in":
      view.zoom(1 / 0.85);
      break;
    case "reset":
      view.reset();
      break;
    case "notes":
      modal.showModal();
      refresh();
      break;
    case "dismiss":
      modal.close();
      break;
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "replay") {
    auto = false;
    step(Number(e.target.value));
  }
  if (e.target.id === "basket") chooseSector(Number(e.target.value));
});
copy.addEventListener("focusin", (e) => {
  if (e.target.dataset.field) {
    focused = true;
    refresh();
  }
});
copy.addEventListener("focusout", () => {
  focused = false;
  refresh();
});
modal.addEventListener("close", refresh);
modal.addEventListener("click", (e) => {
  if (e.target === modal && e.clientX < modal.getBoundingClientRect().left)
    modal.close();
});
media.addEventListener("change", () => {
  paused = media.matches;
  refresh();
});
document.addEventListener("keydown", (event) => {
  if (
    modal.open ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.target.matches("input,select")
  )
    return;
  if (event.key === "Escape" && expanded) toggleExpand();
  if (/^[1-5]$/.test(event.key)) select(Number(event.key) - 1);
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    view?.turn(event.key === "ArrowLeft" ? -0.22 : 0.22, 0);
  }
});
show(initial);
