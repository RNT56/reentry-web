import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { keyboardScroll } from "../src/shared/viewport.js";

test("Keyboard clearance follows the visual viewport without moving visible fields", () => {
  const visible = { top: 100, height: 300 };
  assert.equal(
    keyboardScroll({ top: 170, bottom: 200, height: 30 }, visible, 56),
    0,
  );
  assert.equal(
    keyboardScroll({ top: 380, bottom: 410, height: 30 }, visible, 120),
    28,
  );
  assert.equal(
    keyboardScroll({ top: 72, bottom: 96, height: 24 }, visible, 128),
    -68,
  );
  assert.equal(
    keyboardScroll({ top: 72, bottom: 600, height: 528 }, visible),
    0,
  );
});
test("Installed launch stays inside the same origin and supports split-screen windows", async () => {
  const manifest = JSON.parse(
    await readFile("public/manifest.webmanifest", "utf8"),
  );
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.id, "/");
  assert.equal(manifest.orientation, undefined);
  assert.ok(manifest.shortcuts.some((s) => s.url === "/#/explore"));
  for (const { src } of manifest.icons)
    assert.ok((await readFile("public" + src)).length);
});
test("Recovery worker only caches static fallback files, bypasses private APIs and preserves online responses", async () => {
  const listeners = {},
    cached = [],
    loaded = [];
  const origin = "https://example.test";
  const cache = {
    async addAll(paths) {
      cached.push(...paths);
    },
  };
  let connected = true;
  const online = { status: 401 },
    offline = { status: 200 };
  runInNewContext(await readFile("public/reentry-worker.js", "utf8"), {
    self: {
      location: { origin },
      addEventListener: (name, fn) => (listeners[name] = fn),
    },
    caches: {
      open: async () => cache,
      match: async (path) => {
        loaded.push(path);
        return offline;
      },
    },
    URL,
    fetch: async () => {
      if (connected) return online;
      throw Error("Offline");
    },
  });
  const install = () =>
    new Promise((resolve) => listeners.install({ waitUntil: resolve }));
  await install();
  assert.deepEqual(cached, ["/offline.html", "/offline.js"]);
  function response(path, options = {}, preloadResponse) {
    let result = null;
    listeners.fetch({
      request: {
        mode: "navigate",
        method: "GET",
        url: new URL(path, origin).href,
        ...options,
      },
      preloadResponse,
      respondWith(value) {
        result = value;
      },
    });
    return result;
  }
  for (const path of [
    "/api/portfolio",
    "/journal",
    "/api/research/sources",
    "https://external.test/",
    "/assets/app.js",
  ])
    assert.equal(response(path), null);
  assert.equal(response("/", { method: "POST" }), null);
  assert.equal(response("/", { mode: "cors" }), null);
  assert.equal(await response("/"), online);
  assert.deepEqual(loaded, []);
  connected = false;
  assert.equal(await response("/", {}, Promise.resolve(online)), online);
  assert.equal(await response("/"), offline);
  assert.deepEqual(loaded, ["/offline.html"]);
  assert.equal(
    await response("/offline.js", { destination: "script", mode: "no-cors" }),
    offline,
  );
});
