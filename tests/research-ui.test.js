import { test } from "node:test";
import assert from "node:assert/strict";
import {
  researchHeading,
  researchTabs,
} from "../src/features/intelligence/research-header.js";
import {
  briefEvidence,
  citedSourceIds,
  reportedMetrics,
  sourcePanelMarkup,
} from "../src/features/intelligence/source-panel.js";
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
  const queued = sourcePanelMarkup({
    sources: [],
    collection: { status: "pending" },
  });
  assert.match(queued, /Collection pending/);
  assert.doesNotMatch(queued, /data-collect[^>]*disabled/);
  const collecting = sourcePanelMarkup({
    sources: [],
    collection: { status: "collecting" },
  });
  assert.match(collecting, /data-collect[^>]*disabled/);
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

test("the evidence preview orders by publication with retrieval fallback and includes the whole collection for filtering", () => {
  const sources = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    kind: "headline",
    connector: "news",
    title: "Headline " + i,
    content: "Body " + i,
    published_at: checked + i * 1000,
    fetched_at: checked + 100000,
  }));
  sources.push({
    id: "note",
    kind: "note",
    connector: "manual",
    title: "Private",
    content: "My notes",
    fetchedAt: checked + 4500,
  });
  const markup = sourcePanelMarkup({ sources, cited: new Set(["1", "gone"]) });
  assert.deepEqual(
    [...markup.matchAll(/data-source-id="([^"]+)"/g)].map((m) => m[1]),
    ["9", "8", "7", "6", "5", "note", "4", "3", "2", "1", "0"],
  );
  assert.match(markup, /data-source-filter="headline"[^>]*>Headline <span>10/);
  assert.match(markup, /Cited in brief <span>1/);
  assert.match(markup, /data-source-id="1"[^>]*data-cited[^>]*hidden/);
  assert.match(markup, /Show all 11 sources/);
  assert.equal(sources[0].id, "0");
});

test("saved briefs retain read-only source excerpts and distinguish cited inputs from the rest", () => {
  const result = {
    claims: [{ sourceIds: ["a", "b"] }],
    sentiment: [{ sourceId: "b" }],
    eventMatches: [{ sourceIds: ["c"] }],
    limitations: ["Missing <figures>"],
  };
  assert.deepEqual([...citedSourceIds(result)], ["a", "b", "c"]);
  const markup = briefEvidence({
    result,
    sources: [
      {
        id: "a",
        title: "A",
        content: "<aside>private</aside>",
        connector: "manual",
        truncated: true,
        url: "javascript:alert(1)",
      },
      {
        id: "other",
        title: "Other",
        content: "Not cited",
        url: "https://example.com/report",
      },
    ],
  });
  assert.equal(markup.match(/class="source-cited"/g).length, 1);
  assert.match(markup, /Missing &lt;figures&gt;/);
  assert.match(markup, /&lt;aside&gt;private&lt;\/aside&gt;/);
  assert.match(markup, /Excerpt only/);
  assert.match(markup, /https:\/\/example.com\/report/);
  assert.doesNotMatch(markup, /data-delete-source|javascript:/);
});

test("reported figures preserve exact amounts and filing periods and tolerate partial snapshots", () => {
  const source = {
    kind: "fundamentals",
    content: JSON.stringify({
      metrics: {
        NetIncomeLoss: {
          val: -1225000,
          unit: "USD",
          start: "2026-01-01",
          end: "2026-03-31",
          filed: "2026-05-01",
          form: "10-Q",
        },
        Revenues: { val: 3, unit: "EUR" },
        Assets: null,
      },
    }),
  };
  assert.deepEqual(reportedMetrics(source), [
    {
      name: "Net income",
      amount: -1225000,
      period: "2026-01-01 → 2026-03-31",
      filing: "Filed 2026-05-01 · 10-Q",
    },
  ]);
  assert.deepEqual(reportedMetrics({ ...source, content: '{"metrics":' }), []);
  assert.deepEqual(reportedMetrics({ ...source, kind: "note" }), []);
});

test("Research keeps one asset switcher and independent actions in both picker states", () => {
  const asset = { symbol: "ABC", name: "Acme <Industries>", exchange: "XETRA" };
  const closed = researchHeading(asset);
  const open = researchHeading(asset, true);
  assert.equal(
    closed.replace('aria-expanded="false"', 'aria-expanded="true"'),
    open,
  );
  assert.match(closed, /aria-controls="research-picker"/);
  assert.match(closed, /Change asset, Acme &lt;Industries&gt; · ABC · XETRA/);
  assert.match(closed, /data-save-asset="watchlist"/);
  assert.match(closed, /data-save-asset="portfolio"/);
  assert.doesNotMatch(
    researchHeading(null),
    /research-switcher|data-save-asset/,
  );
  assert.doesNotMatch(researchHeading({ symbol: "ABC" }), /ABC · ABC/);
});

test("Research tabs preserve their order and heatmap destination across views", () => {
  const tabs = ["research", "chart", "scenarios", "strategies"];
  for (const active of tabs) {
    const nav = researchTabs(active, "#/markets?view=heatmap&tile=ABC");
    assert.deepEqual(
      [...nav.matchAll(/data-tab="([^"]+)"/g)].map((m) => m[1]),
      tabs,
    );
    assert.equal(nav.match(/aria-current="page"/g).length, 1);
    assert.ok(nav.includes(`data-tab="${active}" aria-current="page"`));
    assert.match(nav, /aria-label="Watchlist heatmap"/);
    assert.match(nav, /href="#\/markets\?view=heatmap&amp;tile=ABC"/);
  }
});
