import { test } from "node:test";
import assert from "node:assert/strict";
import { sourcePanelMarkup } from "../src/features/intelligence/source-panel.js";
import { scenarioCards, when } from "../src/features/intelligence/shared.js";

const checked = Date.parse("2026-12-03T08:30:00Z");

test("collected evidence exposes full dates and failed provider coverage during refresh", () => {
  const markup = sourcePanelMarkup({
    sources: [
      {
        id: "source",
        title: "Factory update",
        kind: "filing",
        connector: "sec",
        publishedAt: checked - 86400000,
        fetchedAt: checked,
        content: "Progress",
      },
    ],
    collection: { status: "partial", updatedAt: checked },
    coverage: [
      {
        connector: "sec",
        label: "Company filings",
        status: "available",
        count: 1,
      },
      { connector: "news", label: "News", status: "unavailable", count: 0 },
    ],
  });
  assert.ok(markup.includes("Partial collection"));
  assert.ok(markup.includes(when(checked - 86400000)));
  assert.ok(markup.includes("Retrieved " + when(checked)));
  assert.ok(markup.includes("1 of 2 providers with evidence"));
  assert.ok(markup.includes("0 · unavailable"));
  const refreshing = sourcePanelMarkup({ sources: [], loading: true });
  assert.match(refreshing, /data-collect[^>]*disabled/);
  assert.ok(refreshing.includes("Collecting evidence…"));
});

test("scenario cards place dated qualifying evidence and deadline before the conditional range", () => {
  const markup = scenarioCards({
    id: "private-tree",
    symbol: "INTC",
    title: "Execution paths",
    createdAt: checked,
    branches: [
      {
        eventKey: "launch",
        title: "Launch",
        condition: "Company launches",
        low: 60,
        high: 80,
        currency: "EUR",
        horizonDays: 90,
        invalidation: "Cancelled",
        status: { status: "triggered", evidence: ["old", "new"] },
      },
    ],
    observations: [
      {
        id: "old",
        kind: "event",
        source: "Earlier filing",
        occurredAt: checked - 86400000,
      },
      {
        id: "new",
        kind: "event",
        source: "Latest <filing>",
        occurredAt: checked,
      },
      { id: "unrelated", source: "Unrelated", occurredAt: checked + 1000 },
    ],
  });
  assert.ok(markup.includes("Deadline"));
  assert.ok(markup.includes("Latest &lt;filing&gt;"));
  assert.ok(markup.includes(when(checked)));
  assert.ok(!markup.includes("Unrelated"));
  assert.ok(
    markup.indexOf("scenario-evidence-summary") < markup.indexOf("node-range"),
  );
  assert.ok(markup.includes("Verify condition"));
});
