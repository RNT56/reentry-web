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
  district: "Sector skyline",
  mint: local("The same cash, more shares", "Mehr Aktien für das gleiche Geld"),
};
const copy = {
  hill: "An observatory above a forested ravine.",
  port: "For vessel positions, use the map.",
  district:
    "Lit height shows absolute change. Pick a roof to inspect a sector. Empty sites have no visible reading.",
  mint: local(
    "Each tile in the stack represents five shares. Gold tiles show how many more shares you want in this example.",
    "Jede Platte im Stapel steht für fünf Aktien. Goldene Platten zeigen, wie viele Aktien in diesem Beispiel dazukommen.",
  ),
};
const choices = {
  port: ["Day", "Blue hour"],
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
    const quiet =
      this.#kind === "silicon" &&
      document.documentElement.dataset.readingMotion === "reduce";
    this.#view?.play(!this.#paused && !busy && !quiet);
  }
  #play() {
    this.#syncPlayback();
    if (this.#kind === "silicon") return;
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
    return this.#origin + (this.#target - this.#origin) * this.#progress(clock);
  }
  #stateAt(clock) {
    const k = this.#value(clock);
    if (this.#kind === "hill") return { dusk: k * 0.875 };
    if (this.#kind === "port") return { dusk: k };
    if (this.#kind === "mint") return { extra: 5 * k };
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
  // Give layout and input a turn between the module, WebGL and model work.
  // Leave the poster in place while someone is using the account form.
  async #idle(signal) {
    do {
      await new Promise((resolve) => {
        if (window.requestIdleCallback)
          window.requestIdleCallback(resolve, { timeout: 200 });
        else setTimeout(resolve, 0);
      });
      if (signal.aborted || this.#kind !== "hill") return;
      const card = this.parentElement?.querySelector(".auth-card:focus-within");
      if (!card) return;
      await new Promise((resolve) => {
        const resume = () => {
          signal.removeEventListener("abort", resume);
          resolve();
        };
        card.addEventListener("focusout", resume, { once: true, signal });
        signal.addEventListener("abort", resume, { once: true });
      });
    } while (!signal.aborted);
  }
  async #start(signal) {
    const kind = this.#kind;
    const fallback = () => {
      if (signal.aborted) return;
      this.#view?.destroy();
      this.#view = null;
      this.#query("figure").classList.remove("ready");
      if (kind === "silicon") return;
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
      await this.#idle(signal);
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
      await this.#idle(signal);
      if (signal.aborted || !this.#view) return;
      await this.#view.show(factories[kind](), kind === "hill" ? 1.5 : 0, () =>
        this.#idle(signal),
      );
      if (signal.aborted || !this.#view) return;
      if (kind === "silicon") {
        this.#syncPlayback();
        return;
      }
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
    if (kind === "silicon") {
      // A decorative part of the article link. Keep it out of the tab order.
      shadow.innerHTML =
        "<style>" +
        style +
        '</style><figure><div class="stage"><img src="/motion/silicon.webp" alt="" loading="lazy"><canvas></canvas></div></figure>';
      window.addEventListener(
        "reentry:reading-motion",
        () => this.#syncPlayback(),
        { signal },
      );
    } else {
      this.#controls(kind, shadow, signal);
    }

    this.#motion.addEventListener(
      "change",
      () => {
        this.#paused = this.#motion.matches || prefersStill();
        this.#play();
      },
      { signal },
    );
    this.#observer = new IntersectionObserver((entries) => {
      if (!signal.aborted && entries.some((e) => e.isIntersecting)) {
        this.#observer.disconnect();
        this.#start(signal);
      }
    });
    this.#observer.observe(this);
  }
  #controls(kind, shadow, signal) {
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
          this.#select(Number(btn.dataset.option));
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
