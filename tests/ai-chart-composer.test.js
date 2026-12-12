import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { mountAIAnalysis } from "../src/features/charts/ai-analysis.js";

test("Analyze previews automatically and only submits the latest quote on confirmation", async (t) => {
  const elements = new Map();
  const root = {
    isConnected: true,
    classList: { add() {} },
    setAttribute() {},
    contains: () => true,
    querySelector(selector) {
      if (!elements.has(selector))
        elements.set(selector, {
          classList: { toggle() {} },
          setAttribute() {},
        });
      return elements.get(selector);
    },
  };
  const previews = [],
    submissions = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/estimate")) {
      const { promise, resolve } = Promise.withResolvers();
      previews.push({ input: JSON.parse(options.body), resolve });
      return promise;
    }
    if (url === "/api/chart-analysis") {
      submissions.push(JSON.parse(options.body));
      return Response.json({ id: "job" });
    }
    return Response.json({
      configuration: { ready: true, model: "fixture", provider: "gemini" },
      jobs: [],
    });
  });
  const chart = mountAIAnalysis(root, { asset: { symbol: "INTC" } });
  t.after(() => chart.destroy());
  const body = root.querySelector("[data-aic-body]");
  const click = (name, dataset = {}) =>
    root.onclick({
      stopPropagation() {},
      target: {
        closest: () => ({
          hasAttribute: (attr) => attr === "data-aic-" + name,
          dataset,
        }),
      },
    });
  const quote = (quoteId) =>
    Response.json({
      quoteId,
      maxCost: 50000,
      budget: { available: 5000000 },
      snapshot: { barCount: 60 },
      expiresAt: Date.now() + 300000,
    });
  await flush();
  assert.equal(previews.length, 0);
  click("open");
  assert.match(body.innerHTML, /Estimating cost/);
  click("range", { aicRange: "3mo" });
  click("currency");
  assert.deepEqual(
    previews.map((p) => [p.input.range, p.input.currency]),
    [
      ["1y", "EUR"],
      ["3mo", "EUR"],
      ["3mo", "USD"],
    ],
  );
  previews[2].resolve(quote("latest"));
  previews[0].resolve(quote("old"));
  previews[1].resolve(quote("older"));
  await flush();
  assert.match(body.innerHTML, /Max hold.*\$0.05.*Run analysis/);
  assert.equal(submissions.length, 0);
  click("confirm");
  click("confirm");
  await flush();
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].quoteId, "latest");
});
