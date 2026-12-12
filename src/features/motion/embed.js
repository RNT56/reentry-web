import { icon } from "../../shared/icons.js";
import { heatPercent } from "../../shared/heat.js";
import { calculatorExample, calculatorEstimate } from "../calculator/model.js";
import { sectors } from "../heatmaps/catalog.js";
import { skylineSnapshot } from "./skyline.js";
import { ease } from "./easing.js";
import style from "./world.css" with { type: "text" };

const loaders = {
  hill: () => import("./hill.js"),
  port: () => import("./port.js"),
  silicon: () => import("./silicon.js"),
  district: () => import("./district.js"),
  mint: () => import("./mint.js"),
};
const de = document.documentElement.lang === "de";
const local = (english, german) => (de ? german : english);
const titles = {
  hill: "Signal Hill",
  port: "Illustrative terminal",
  silicon: local("Inside a chip", "Im Inneren eines Chips"),
  district: "Sector skyline",
  mint: local("The same cash, more shares", "Mehr Aktien für das gleiche Geld"),
};
const copy = {
  hill: "An observatory above a forested ravine.",
  port: "For vessel positions, use the map.",
  silicon: local(
    "Open the package to see how the silicon die sits between the protective lid and the contacts that connect it to the board.",
    "Öffnen Sie das Gehäuse. Der Siliziumchip sitzt zwischen dem schützenden Deckel und den Kontakten zur Platine.",
  ),
  district:
    "Lit height shows absolute change. Pick a roof to inspect a sector. Empty sites have no visible reading.",
  mint: local(
    "Each tile in the stack represents five shares. Gold tiles show how many more shares you want in this example.",
    "Jede Platte im Stapel steht für fünf Aktien. Goldene Platten zeigen, wie viele Aktien in diesem Beispiel dazukommen.",
  ),
};
const choices = {
  port: ["Day", "Blue hour"],
  silicon: [
    local("Cycle", "Automatisch"),
    local("Open", "Geöffnet"),
    local("Closed", "Geschlossen"),
  ],
  mint: [local("Same", "Gleich"), "+5%", "+10%"],
};
function prefersStill() {
  try {
    return localStorage.getItem("reentry:art-paused") === "1";
  } catch {
    return false;
  }
}

// One shadow root per surface keeps figure controls out of the parent form,
// the Globe's event delegation and the application's chart keyboard controls.
class MotionWorld extends HTMLElement {
  #view;
  #abort;
  #observer;
  #paused;
  #motion = matchMedia("(prefers-reduced-motion: reduce)");
  #kind;
  #state = {};
  #target = 0;
  #origin = 0;
  #lastChange = -1;
  #query = (selector) => this.shadowRoot.querySelector(selector);
  #syncPlayback() {
    const busy =
      this.#kind === "hill" &&
      this.parentElement?.querySelector(".auth-card:focus-within");
    this.#view?.play(!this.#paused && !busy);
  }
  #play() {
    this.#syncPlayback();
    const button = this.#query(".play");
    const text = this.#paused
      ? local("Play animation", "Animation abspielen")
      : local("Pause animation", "Animation anhalten");
    button.setAttribute("aria-label", text);
    button.title = text;
    button.innerHTML = icon(this.#paused ? "play" : "pause");
  }
  #quote(extra) {
    const { ceiling } = calculatorEstimate({
      ...calculatorExample,
      extraShares: extra,
    });
    const price = ceiling.price.toLocaleString(de ? "de-DE" : "en-GB", {
      style: "currency",
      currency: "EUR",
    });
    this.#query("output").textContent =
      ceiling.qty + local(" shares at or below ", " Aktien bis ") + price;
  }
  #select(i) {
    this.#origin = this.#value(this.#view?.clock ?? 0);
    this.#target = i;
    this.#lastChange = this.#view?.clock ?? -1;
    this.shadowRoot
      .querySelectorAll("[data-option]")
      .forEach((btn, j) => btn.setAttribute("aria-pressed", i === j));
    if (this.#kind === "mint") this.#quote(i * 5);
    this.#view?.redraw(0.7);
  }
  #progress(clock) {
    return this.#motion.matches ? 1 : ease((clock - this.#lastChange) / 0.65);
  }
  #value(clock) {
    let dest = this.#target;
    if (this.#kind === "silicon")
      dest =
        dest === 0
          ? ease(
              0.517 +
                0.575 * Math.cos(((this.#view?.time ?? 0) * Math.PI * 2) / 11),
            )
          : 2 - dest;
    return this.#origin + (dest - this.#origin) * this.#progress(clock);
  }
  #stateAt(clock) {
    const k = this.#value(clock);
    if (this.#kind === "hill") return { dusk: k * 0.875 };
    if (this.#kind === "port") return { dusk: k };
    if (this.#kind === "mint") return { extra: 5 * k };
    if (this.#kind === "silicon") return { spread: k };
    if (this.#kind === "district")
      return { ...this.#state, progress: this.#progress(clock) };
    return {};
  }
  set snapshot({ rows, index, selected, alt }) {
    const next = skylineSnapshot(rows, index, selected, alt, this.#state);
    if (next.changed) this.#lastChange = this.#view?.clock ?? -1;
    this.#state = next;
    if (this.shadowRoot) {
      const reading = rows.find((r) => r.id === selected);
      this.#query("output").textContent = reading
        ? reading.label +
          "  " +
          heatPercent(next.values[next.selected]) +
          (reading.stale ? " · Stale" : "")
        : "";
      this.#query(".limit").textContent =
        "Full scale " + next.high.toFixed(2) + "%";
    }
    this.#view?.redraw(next.changed ? 0.7 : 0);
  }
  async #start(signal) {
    const kind = this.#kind;
    const fallback = () => {
      if (signal.aborted) return;
      this.#view?.destroy();
      this.#view = null;
      this.#query("figure").classList.remove("ready");
      this.#query(".play").hidden = true;
      this.#query(".options").hidden = true;
      if (kind === "district") this.setAttribute("unavailable", "");
      if (kind === "mint") {
        this.#quote(0);
        this.#query("p").textContent = local(
          "Each of the twenty tiles in the stack represents five shares.",
          "Jede der zwanzig Platten im Stapel steht für fünf Aktien.",
        );
      }
      if (kind === "silicon")
        this.#query("p").textContent = local(
          "The silicon die sits between the protective lid and the contacts that connect it to the board.",
          "Der Siliziumchip sitzt zwischen dem schützenden Deckel und den Kontakten zur Platine.",
        );
      this.#query(".stage").setAttribute(
        "aria-label",
        titles[kind] + ". " + this.#query("p").textContent,
      );
      this.#query("canvas").hidden = true;
    };
    try {
      const [{ player }, factories] = await Promise.all([
        import("./player.js"),
        loaders[kind](),
      ]);
      if (signal.aborted) return;
      this.#view = player(this.#query("canvas"), {
        renderState: (_, clock) => this.#stateAt(clock),
        onPick: (i) =>
          this.dispatchEvent(
            new CustomEvent("inspect-sector", { detail: sectors[i].symbol }),
          ),
        onDraw: () => this.#query("figure").classList.add("ready"),
        onLost: fallback,
      });
      this.#view.show(factories[kind](), kind === "hill" ? 1.5 : 0);
      const canvas = this.#query("canvas");
      canvas.tabIndex = 0;
      canvas.setAttribute(
        "aria-label",
        local(
          "Drag or use the arrow keys to rotate. Home resets the view.",
          "Ziehen oder mit den Pfeiltasten drehen. Pos1 setzt die Ansicht zurück.",
        ),
      );
      this.#query(".play").hidden = false;
      this.#query(".options").hidden = false;
      this.#play();
    } catch {
      fallback();
    }
  }
  connectedCallback() {
    if (this.#abort) return;
    const kind = this.getAttribute("scene");
    if (!Object.hasOwn(loaders, kind)) return;
    this.#kind = kind;
    this.#abort = new AbortController();
    const { signal } = this.#abort;
    this.#paused ??= this.#motion.matches || prefersStill();
    const shadow = this.shadowRoot || this.attachShadow({ mode: "open" });
    const options = (choices[kind] ?? [])
      .map(
        (text, i) =>
          '<button data-option="' +
          i +
          '" aria-pressed="' +
          (i === this.#target) +
          '">' +
          text +
          "</button>",
      )
      .join("");
    const poster =
      kind === "district"
        ? ""
        : '<img src="/motion/' + kind + '.webp" alt="" loading="lazy">';
    shadow.innerHTML =
      "<style>" +
      style +
      '</style><section><div class="info"><h2>' +
      titles[kind] +
      "</h2><p>" +
      copy[kind] +
      '</p><output></output><small class="limit"></small><div class="options" hidden>' +
      options +
      '</div></div><figure><div class="stage" role="group" aria-label="' +
      titles[kind] +
      ". " +
      copy[kind] +
      '">' +
      poster +
      '<canvas></canvas></div><button hidden class="play"></button></figure></section>';
    if (kind === "mint") this.#quote(this.#target * 5);
    if (kind === "silicon" && this.hasAttribute("show-archive")) {
      const link = document.createElement("a");
      link.href = "/journal?category=semiconductors" + (de ? "&lang=de" : "");
      link.textContent = local(
        "Read about semiconductors",
        "Artikel zu Halbleitern",
      );
      this.#query(".info").append(link);
    }
    if (kind !== "district") {
      const expand = local("Enlarge", "Vergrößern");
      const label = expand + " · " + titles[kind];
      this.#query(kind === "port" ? ".info" : "figure").insertAdjacentHTML(
        "beforeend",
        '<button class="expand" aria-haspopup="dialog" aria-label="' +
          label +
          '" title="' +
          label +
          '">' +
          (kind === "port" ? expand + " " : "") +
          icon("arrowUpRight") +
          "</button>",
      );
      shadow
        .querySelector("section")
        .insertAdjacentHTML(
          "afterend",
          '<dialog aria-label="' +
            titles[kind] +
            '"><button class="close" aria-label="' +
            local("Close enlarged view", "Vergrößerte Ansicht schließen") +
            '">' +
            icon("close") +
            "</button></dialog>",
        );
      this.#query("dialog").addEventListener(
        "close",
        () => {
          shadow.prepend(this.#query("section"));
          this.style.removeProperty("min-height");
          this.#query(".expand").focus({ preventScroll: true });
        },
        { signal },
      );
    }
    // Data may have arrived before the entry module upgraded the element.
    if (Object.hasOwn(this, "snapshot")) {
      const data = this.snapshot;
      delete this.snapshot;
      this.snapshot = data;
    }
    shadow.addEventListener(
      "click",
      (event) => {
        const btn = event.target.closest("button");
        if (!btn) return;
        if (btn.classList.contains("expand")) {
          const panel = this.#query("dialog");
          const section = this.#query("section");
          this.style.minHeight = this.offsetHeight + "px";
          panel.append(section);
          panel.showModal();
          return;
        }
        if (btn.classList.contains("close")) {
          this.#query("dialog").close();
          return;
        }
        if (btn.hasAttribute("data-option")) {
          const index = Number(btn.dataset.option);
          if (this.#kind === "silicon" && index === 0) {
            this.#paused = false;
            this.#play();
          }
          this.#select(index);
        } else {
          this.#paused = !this.#paused;
          try {
            if (this.#paused) localStorage.setItem("reentry:art-paused", "1");
            else localStorage.removeItem("reentry:art-paused");
          } catch {
            // The local button still works with storage disabled.
          }
          this.#play();
        }
      },
      { signal },
    );
    this.#motion.addEventListener(
      "change",
      () => {
        this.#paused = this.#motion.matches || prefersStill();
        this.#play();
      },
      { signal },
    );
    if (kind === "hill") {
      this.#target = Number(document.documentElement.dataset.theme === "dark");
      window.addEventListener(
        "reentry:theme-change",
        ({ detail }) => this.#select(Number(detail.theme === "dark")),
        { signal },
      );
      const card = this.parentElement.querySelector(".auth-card");
      for (const type of ["focusin", "focusout"])
        card?.addEventListener(
          type,
          () =>
            queueMicrotask(() => {
              // Moving focus out of the form can fall between pointerdown
              // and click on the pause icon. Keep that target in the DOM.
              if (!signal.aborted) this.#syncPlayback();
            }),
          { signal },
        );
    }
    this.#observer = new IntersectionObserver((entries) => {
      if (!signal.aborted && entries.some((e) => e.isIntersecting)) {
        this.#observer.disconnect();
        this.#start(signal);
      }
    });
    this.#observer.observe(this);
  }
  disconnectedCallback() {
    // A refreshed Globe dossier can reattach the same scene in this task.
    queueMicrotask(() => {
      if (this.isConnected) return;
      this.#observer?.disconnect();
      this.#abort?.abort();
      this.#abort = null;
      this.#view?.destroy();
      this.#view = null;
    });
  }
}
customElements.define("reentry-world", MotionWorld);
