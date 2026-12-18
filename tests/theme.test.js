import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import {
  normalizeTheme,
  themePicker,
  setTheme,
  installTheme,
} from "../src/shared/theme.js";

function page() {
  const root = { dataset: { theme: "dark" }, style: {} };
  const pickers = [{ value: "dark" }, { value: "dark" }];
  const meta = {};
  const documentEvents = {};
  const windowEvents = {};
  const events = [];
  const saved = new Map();
  return {
    root,
    pickers,
    meta,
    events,
    saved,
    documentEvents,
    windowEvents,
    document: {
      documentElement: root,
      querySelector: () => ({
        setAttribute: (key, value) => {
          meta[key] = value;
        },
      }),
      querySelectorAll: () => pickers,
      addEventListener: (name, callback) => {
        documentEvents[name] = callback;
      },
    },
    window: {
      dispatchEvent: (event) => events.push(event),
      addEventListener: (name, callback) => {
        windowEvents[name] = callback;
      },
    },
    localStorage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
    },
    CustomEvent: class {
      constructor(type, options) {
        this.type = type;
        this.detail = options.detail;
      }
    },
  };
}

test("pre-paint appearance restores every mode and tolerates unavailable storage", async () => {
  const result = await build({
    entryPoints: [
      fileURLToPath(new URL("../src/theme-init.js", import.meta.url)),
    ],
    bundle: true,
    minify: true,
    format: "iife",
    target: ["es2022"],
    write: false,
  });
  const script = result.outputFiles[0].text;
  for (const theme of ["dark", "light", "paper", "invalid", null]) {
    const context = page();
    context.saved.set("reentry:theme", theme);
    runInNewContext(script, context);
    assert.equal(context.root.dataset.theme, normalizeTheme(theme));
    assert.equal(
      context.root.style.colorScheme,
      ["light", "paper"].includes(theme) ? "light" : "dark",
    );
  }
  const direct = page();
  direct.location = { search: "", hash: "#/globe?symbol=SAP.DE" };
  direct.navigator = {};
  direct.URLSearchParams = URLSearchParams;
  runInNewContext(script, direct);
  assert.equal(direct.root.dataset.motionStudies, "");
  assert.equal(direct.root.dataset.globeEntry, "");
  const reduced = page();
  reduced.location = { search: "?motion=0", hash: "#/portfolio" };
  reduced.navigator = {};
  reduced.URLSearchParams = URLSearchParams;
  runInNewContext(script, reduced);
  assert.equal(reduced.root.dataset.motionStudies, undefined);
  assert.equal(reduced.root.dataset.globeEntry, undefined);
  const blocked = page();
  blocked.localStorage.getItem = () => {
    throw Error("Storage blocked");
  };
  runInNewContext(script, blocked);
  assert.equal(blocked.root.dataset.theme, "dark");
});

test("theme changes persist, synchronize selectors and notify active visualizations", () => {
  const context = page();
  const names = ["document", "window", "localStorage", "CustomEvent"];
  const previous = Object.fromEntries(
    names.map((name) => [
      name,
      Object.getOwnPropertyDescriptor(globalThis, name),
    ]),
  );
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      value: context[name],
      configurable: true,
    });
  try {
    assert.equal(setTheme("paper"), "paper");
    assert.equal(context.saved.get("reentry:theme"), "paper");
    assert.deepEqual(
      context.pickers.map((picker) => picker.value),
      ["paper", "paper"],
    );
    assert.equal(context.meta.content, "#f3eddf");
    assert.equal(context.events[0].type, "reentry:theme-change");
    assert.deepEqual(context.events[0].detail, { theme: "paper" });
    setTheme("paper");
    assert.equal(context.events.length, 1);
    installTheme();
    context.saved.set("reentry:theme", "light");
    context.windowEvents.storage({ key: "reentry:theme", newValue: "light" });
    assert.equal(context.root.dataset.theme, "light");
    // A delayed notification must respect the most recent committed choice.
    context.windowEvents.storage({ key: "reentry:theme", newValue: "paper" });
    assert.equal(context.root.dataset.theme, "light");
    context.windowEvents.storage({ key: "other", newValue: "dark" });
    assert.equal(context.root.dataset.theme, "light");
    context.saved.clear();
    context.windowEvents.storage({ key: null, newValue: null });
    assert.equal(context.root.dataset.theme, "dark");
    context.localStorage.setItem = () => {
      throw Error("Storage blocked");
    };
    assert.equal(setTheme("paper"), "paper");
    assert.equal(setTheme("invalid"), "dark");
  } finally {
    for (const name of names) {
      if (previous[name])
        Object.defineProperty(globalThis, name, previous[name]);
      else delete globalThis[name];
    }
  }
});

test("public and workspace controls share named native choices", () => {
  const picker = themePicker("paper");
  assert.match(picker, /aria-label="Appearance"/);
  assert.match(picker, /data-native/);
  assert.match(picker, /value="paper" selected/);
  assert.equal((picker.match(/<option /g) || []).length, 3);
  assert.match(themePicker("invalid"), /value="dark" selected/);
});
