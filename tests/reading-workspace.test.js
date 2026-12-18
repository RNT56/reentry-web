import { test } from "node:test";
import assert from "node:assert/strict";
import { applyAssetRoute } from "../src/app/router.js";
import { evidenceText } from "../src/features/intelligence/evidence.js";
import { briefEvidence } from "../src/features/intelligence/source-panel.js";
import { scenarioTimeline } from "../src/features/intelligence/scenario-timeline.js";
import { writingReview } from "../src/features/intelligence/writing-review.js";
import { researchTabs } from "../src/features/intelligence/research-header.js";

test("Research defaults to the chart, with Evidence last and links preserved", () => {
  for (const [query, view] of [
    ["", "chart"],
    ["?symbol=AMD", "chart"],
    ["?view=evidence", "evidence"],
    ["?job=abc", "evidence"],
    ["?monitor=job&change=2", "evidence"],
    ["?analysis=job&branch=1", "chart"],
  ]) {
    const model = {};
    applyAssetRoute(model, "#/explore" + query);
    assert.equal(model.intelligence.view, view);
  }
  assert.match(
    researchTabs("research", "#/markets"),
    /Heatmap[\s\S]*aria-current="page">Evidence<\/button>\s*<\/nav>/,
  );
});

test("Macro records show observation dates and meaningful change units in snapshots and stored briefs", () => {
  const content = JSON.stringify({
    series: "EUHICPCORE",
    value: 2.4,
    unit: "% YoY",
    changeFromPrevious: -0.20000000000000018,
    region: "Euro area",
    observationDate: "2026-11-01",
    status: "stale",
  });
  for (const text of [
    evidenceText(content),
    evidenceText(JSON.stringify(content)),
    briefEvidence({ result: {}, sources: [{ content, kind: "macro" }] }),
  ]) {
    assert.match(text, /2\.4 % YoY/);
    assert.match(text, /-0\.2 pp/);
    assert.match(text, /Observation/);
    assert.match(text, /stale/);
    assert.doesNotMatch(text, /0000000000|changeFromPrevious|[{}]/);
  }
});
test("Quotes retain native and reporting currencies, small prices and zero changes", () => {
  const result = evidenceText(
    JSON.stringify({
      price: 0.00000024,
      symbol: "Q",
      currency: "EUR",
      previousClose: 10,
      originalCurrency: "USD",
      previousCloseEUR: 9,
      originalPrice: 11,
    }),
  );
  for (const v of ["0.00000024 EUR", "10 USD", "9 EUR", "11 USD"])
    assert.ok(result.includes(v), v);
  assert.match(
    evidenceText({ value: 0, series: "Price", changeFromPrevious: 0 }),
    />0</,
  );
});
test("Strategy fractions, exposure names, filing amounts and untrusted plain text stay readable", () => {
  const result = evidenceText({
    currency: "EUR",
    comparisons: [
      { method: "A < B", totalReturn: 1.12345, drawdown: 0.018, orders: 0 },
    ],
  });
  assert.match(result, /112.35%/);
  assert.match(result, /1.8%/);
  assert.match(result, /A &lt; B/);
  const geography = evidenceText({
    elevatedNodes: [{ name: "<svg onload=alert(1)>", reasons: ["Flood risk"] }],
  });
  assert.match(geography, /Elevated Nodes/);
  assert.match(geography, /Flood risk/);
  assert.doesNotMatch(geography, /<svg|\[object Object\]/);
  assert.match(
    evidenceText({
      metrics: { Assets: { val: 4500, unit: "USD", form: "10-K" } },
    }),
    /4,500 USD · 10-K/,
  );
  assert.match(evidenceText("[12] Borrowing costs"), /\[12\] Borrowing costs/);
  assert.match(
    evidenceText("[Editorial note] <aside>"),
    /\[Editorial note\] &lt;aside&gt;/,
  );
});
test("Truncated records don't invent a closing number or leak a raw payload", () => {
  const excerpt = evidenceText('{"name":"Sample <record>","value":193.8');
  assert.match(excerpt, /Sample &lt;record&gt;/);
  assert.match(excerpt, /Incomplete snapshot/);
  assert.doesNotMatch(excerpt, /193|[{}]/);
  assert.doesNotMatch(evidenceText('{"metrics":{"Assets":'), /[{}]/);
  assert.doesNotThrow(() =>
    evidenceText("[".repeat(500) + "0" + "]".repeat(500)),
  );
});

const branch = {
  title: "Demand",
  eventKey: "demand",
  condition: "Next report",
  low: 10,
  high: 20,
  currency: "EUR",
  horizonDays: 40,
  status: { status: "watching", evidence: [] },
};
const base = {
  id: "base",
  title: "Base",
  symbol: "AMD",
  branches: [branch],
  createdAt: 1700000000000,
  observations: [],
};
test("Timeline excludes blank maps and other symbols, orders by time and opens a deep-linked older branch", () => {
  const sets = [
    base,
    { ...base, id: "empty", title: "No branches", branches: [] },
    {
      ...base,
      id: "newer",
      createdAt: base.createdAt + 1000,
      provenance: { kind: "published-article", slug: "work", revision: 2 },
    },
    { ...base, id: "different", symbol: "INTC" },
  ];
  const html = scenarioTimeline(
    sets,
    { symbol: "AMD", focusSetId: "base", aiEventKey: "demand" },
    { next: "base" },
  );
  assert.ok(
    html.indexOf('data-scenario-set="newer"') <
      html.indexOf('data-scenario-set="base"'),
  );
  assert.doesNotMatch(
    html,
    /No branches|different|data-revise-set="newer"|NaN/,
  );
  assert.match(html, /data-revise-set="base"/);
  assert.match(html, /class="timeline-details" open/);
  assert.match(html, /Show earlier scenarios/);
  assert.equal(sets[0].id, "base");
});
test("Range scales share a currency and preserve actual prices even when the range is a point", () => {
  const html = scenarioTimeline(
    [
      {
        ...base,
        branches: [
          branch,
          { ...branch, eventKey: "usd", currency: "USD", high: 999 },
          { ...branch, low: 30, high: 30, eventKey: "target" },
        ],
      },
    ],
    { symbol: "AMD" },
  );
  assert.match(html, /--span:50%/);
  assert.equal(html.match(/range-scale/g).length, 2);
  assert.doesNotMatch(html, /NaN|Infinity|Next to review/);
});
test("Empty, loading and unavailable timelines never offer a private revision", () => {
  for (const state of [{}, { loading: true }, { failed: true }]) {
    const html = scenarioTimeline(
      [{ ...base, branches: [] }],
      { symbol: "AMD" },
      state,
    );
    assert.doesNotMatch(html, /data-revise-set|data-check-set/);
    if (state.failed) assert.match(html, /data-retry-timeline/);
  }
});
const job = {
  article: { body: "## Original\n\nThe draft.", language: "en" },
  model: "Model",
  id: "task",
  writing: { task: "rewrite", selection: "<excerpt>" },
  result: {
    summary: "Review",
    title: "Title",
    content: "## Proposed\n\nNew text.",
    issues: [],
  },
};
test("Review compares a passage in place, protects stale drafts, and keeps copy available", () => {
  const review = writingReview(job, {
    context: { text: "<excerpt>" },
    stale: true,
    task: "Rewrite",
  });
  assert.match(review, /Compare with original passage/);
  assert.match(review, /&lt;excerpt&gt;/);
  assert.doesNotMatch(review, /<excerpt>|id="passage-/);
  assert.match(review, /data-writing-apply="selection" disabled/);
  assert.match(review, /data-writing-title disabled/);
  assert.match(review, /data-writing-copy>Copy suggestion/);
});
test("Historical responses without a cursor never offer an unanchored insertion", () => {
  const review = writingReview(
    { ...job, writing: {} },
    { task: "Full article" },
  );
  assert.match(review, /Compare with original article/);
  assert.match(review, /The draft./);
  assert.doesNotMatch(review, /data-writing-apply="selection"|id="passage-/);
  assert.match(review, /data-writing-apply="replace"/);
});
