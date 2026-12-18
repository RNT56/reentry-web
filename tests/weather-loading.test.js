import test from "node:test";
import assert from "node:assert/strict";
import { Scene, Vector3 } from "three";
import { setImmediate } from "node:timers/promises";
import { createWeatherSystem } from "../src/features/globe/weather-layer.js";

test("Weather draws the selected forecast before decoding adjacent frames and drops stale requests", async (t) => {
  const requests = [],
    canvases = [];
  const oldImage = globalThis.Image,
    oldDocument = globalThis.document;
  globalThis.Image = class {
    width = 2;
    height = 2;
    set src(url) {
      requests.push({ url, resolve: () => this.onload() });
    }
  };
  globalThis.document = {
    createElement() {
      const canvas = {
        getContext: () => ({
          drawImage() {},
          getImageData: () => ({ data: new Uint8ClampedArray(16) }),
        }),
      };
      canvases.push(canvas);
      return canvas;
    },
  };
  t.after(() => {
    globalThis.Image = oldImage;
    globalThis.document = oldDocument;
  });
  const system = createWeatherSystem({
    scene: new Scene(),
    latLonToVec3: () => new Vector3(1, 0, 0),
  });
  t.after(() => system.destroy());
  const frames = Array.from({ length: 6 }, (_, idx) => ({
    idx,
    validUtcIso: new Date(1000 * (idx + 1)).toISOString(),
    urls: {
      wind: idx + "-wind",
      atmos: idx + "-atmos",
      hazard: idx + "-hazard",
      clouds: idx + "-clouds",
    },
  }));
  system.setSummary({
    cycleId: "one",
    frames,
    hasSatelliteIr: true,
    satelliteUrl: "IR",
  });
  assert.equal(requests.length, 0);
  system.setConfig({ active: true, forecastPos: 2 });
  system.setConfig({ active: true, forecastPos: 2 });
  assert.deepEqual(
    requests.map((r) => r.url),
    Object.values(frames[2].urls),
  );
  for (const r of requests) r.resolve();
  await setImmediate();
  assert.equal(system.displayTime(), 3000);
  assert.ok(
    canvases.length === 3 &&
      canvases.every((c) => c.width === 0 && c.height === 0),
  );
  assert.deepEqual(
    requests.slice(4).map((r) => r.url),
    ["IR", ...Object.values(frames[3].urls)],
  );
  system.setConfig({ forecastPos: 5 });
  assert.equal(requests.length, 13);
  system.setConfig({ active: false });
  system.setSummary({ cycleId: "two", frames });
  for (const r of requests.slice(4)) r.resolve();
  await setImmediate();
  assert.equal(requests.length, 13);
  assert.equal(system.isLoaded(), false);
  system.setConfig({ active: true });
  assert.equal(requests.length, 17);
});
