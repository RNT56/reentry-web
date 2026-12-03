import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractTranslation,
  reconstructTranslation,
  makeTranslationPrompt,
} from "../server/ai/translation-contract.js";
import {
  articleMedia,
  articleContainsPassage,
} from "../src/domain/article-format.js";

const figure = {
  version: 1,
  type: "table",
  title: "Earnings model",
  caption: "Annual revenue in USD billions.",
  width: "wide",
  basis: "scenario",
  asOf: "15 Nov 2026",
  sources: [{ title: "Annual report", url: "https://example.com/2026/report" }],
  columns: ["Assumption", "Lower", "Upper"],
  rows: [
    ["Revenue", 64, 70],
    ["Margin", "10.0%", "12.0%"],
  ],
  unit: "USD bn",
  chart: "line",
  transform: "raw",
  aggregate: "latest",
  retainedMetadata: { template: 789, fileId: "keep-this-identity" },
};
function fixture(overrides = {}) {
  return {
    id: "article-one",
    revision: 3,
    symbol: "INTC",
    title: "Earnings rise",
    body:
      "Before. Earnings rise when sales hold at USD 7.3bn. After.\n\n## Earnings model\n\n| Assumption | Revenue |\n| --- | --- |\n| Lower | 64 |\n\n```reentry-media\n" +
      JSON.stringify(figure) +
      "\n```\n\n[Annual report](https://example.com/2026/report) and `literal_code(123)`.",
    branches: [
      {
        eventKey: "earnings-recovery",
        title: "Earnings rise",
        condition: "Sales hold at USD 7.3bn.",
        invalidation: "Sales fall below USD 5bn.",
        passage: "Earnings rise when sales hold at USD 7.3bn.",
        low: 27,
        high: 41,
        currency: "USD",
        horizonDays: 365,
      },
    ],
    sources: [
      { title: "Annual report", url: "https://example.com/2026/report" },
    ],
    ...overrides,
  };
}
function translated(
  context,
  transform = (text) =>
    text
      .replace(/Earnings/gu, "Gewinne")
      .replace(/earnings/gu, "Gewinne")
      .replace(/rise/gu, "steigen"),
) {
  return {
    segments: context.segments.map(({ id, text }) => ({
      id,
      text: transform(text),
    })),
  };
}

test("complete translation reconstructs Markdown, figures and a mapped excerpt from the same body output", () => {
  const context = JSON.parse(
    JSON.stringify(extractTranslation(fixture(), "en")),
  );
  const result = reconstructTranslation(context, translated(context));
  assert.equal(result.title, "Gewinne steigen");
  assert.match(
    result.body,
    /Before\. Gewinne steigen when sales hold at USD 7,3bn\. After\./u,
  );
  assert.equal(
    result.branches[0].passage,
    "Gewinne steigen when sales hold at USD 7,3bn.",
  );
  assert(articleContainsPassage(result.body, result.branches[0].passage));
  assert.match(
    result.body,
    /\[Annual report\]\(https:\/\/example\.com\/2026\/report\)/u,
  );
  assert.match(result.body, /`literal_code\(123\)`/u);
  assert.deepEqual(articleMedia(result.body)[0].rows, [
    ["Revenue", 64, 70],
    ["Margin", "10,0%", "12,0%"],
  ]);
  const rawFigure = JSON.parse(
    result.body.split("```reentry-media\n")[1].split("\n```")[0],
  );
  assert.deepEqual(rawFigure.retainedMetadata, figure.retainedMetadata);
  const prompt = makeTranslationPrompt(context);
  assert(prompt.includes('"literal":"7,3"'));
  assert(prompt.includes('"literal":"USD"'));
});

test("visible passages spanning emphasis and a link label reuse translated body text", () => {
  const body =
    "A sentence before. **Earnings** [rise](https://example.com/2026/report) when sales hold. A sentence after.";
  const draft = fixture({ body });
  draft.branches[0].passage = "Earnings rise when sales hold.";
  const context = extractTranslation(draft);
  const result = reconstructTranslation(context, translated(context));
  assert.equal(result.branches[0].passage, "Gewinne steigen when sales hold.");
  assert(articleContainsPassage(result.body, result.branches[0].passage));
  assert.match(
    result.body,
    /\*\*Gewinne\*\* \[steigen\]\(https:\/\/example\.com\/2026\/report\)/u,
  );
});

test("overlapping excerpts and multiline boundaries are reconstructed without a second translation", () => {
  const draft = fixture({
    body: "Before. Earnings rise\nwhen sales hold. After.",
  });
  draft.branches[0].passage = "Earnings rise\nwhen sales hold.";
  draft.branches.push({
    ...draft.branches[0],
    eventKey: "nested",
    passage: "rise\nwhen sales hold.",
  });
  const context = extractTranslation(draft);
  const result = reconstructTranslation(context, translated(context));
  assert.equal(result.branches[0].passage, "Gewinne steigen\nwhen sales hold.");
  assert.equal(result.branches[1].passage, "steigen\nwhen sales hold.");
  result.branches.forEach((branch) =>
    assert(articleContainsPassage(result.body, branch.passage)),
  );
});

test("German source drafts preserve base scenario identity and repeated source URL occurrences", () => {
  const draft = fixture();
  const de = {
    title: "Gewinne steigen",
    body: "Gewinne steigen bei stabilen Umsätzen.",
    branches: [
      {
        eventKey: "earnings-recovery",
        title: "Gewinne steigen",
        condition: "Umsätze halten.",
        invalidation: "Umsätze fallen.",
        passage: "Gewinne steigen bei stabilen Umsätzen.",
      },
    ],
    sources: [
      { url: draft.sources[0].url, title: "Jahresbericht" },
      { url: draft.sources[0].url, title: "Anhang zum Jahresbericht" },
    ],
  };
  draft.sources.push({ ...draft.sources[0], title: "Appendix" });
  draft.translations = { de };
  const context = extractTranslation(draft, "de");
  assert.equal(context.targetLanguage, "en");
  const result = reconstructTranslation(
    context,
    translated(context, (text) =>
      text.replace(/Gewinne/gu, "Earnings").replace(/steigen/gu, "rise"),
    ),
  );
  assert.equal(result.branches[0].eventKey, "earnings-recovery");
  assert.equal(result.sources.length, 2);
  assert.equal(result.sources[0].url, result.sources[1].url);
  assert(!Object.hasOwn(result.branches[0], "low"));
});

test("long drafts fit bounded units and retain every paragraph separator", () => {
  const body = (
    "Earnings rise when customers pay for systems. ".repeat(220) + "\n\n"
  ).repeat(3);
  const context = extractTranslation(fixture({ body, branches: [] }));
  assert(body.length > 28000);
  assert(
    context.segments.every(
      (segment) => Buffer.byteLength(segment.text, "utf8") <= 3000,
    ),
  );
  assert(
    context.segments.every((segment) => segment.text === segment.text.trim()),
  );
  const result = reconstructTranslation(context, translated(context));
  assert.equal(
    result.body,
    body.replaceAll("Earnings rise", "Gewinne steigen"),
  );
});

test("truncated, duplicated, echoed, structurally changed or numerically changed responses are rejected", () => {
  const context = extractTranslation(fixture());
  const response = translated(context);
  assert.throws(() =>
    reconstructTranslation(context, { segments: response.segments.slice(1) }),
  );
  assert.throws(() =>
    reconstructTranslation(context, {
      segments: [...response.segments.slice(1), response.segments[1]],
    }),
  );
  assert.throws(() =>
    reconstructTranslation(context, { segments: context.segments }),
  );
  const altered = (change) => ({
    segments: response.segments.map((segment, index) =>
      index ? segment : { ...segment, text: change(segment.text) },
    ),
  });
  assert.throws(() =>
    reconstructTranslation(
      context,
      altered((text) => text + "\nextra paragraph"),
    ),
  );
  assert.throws(() =>
    reconstructTranslation(
      context,
      altered((text) => text + " 999"),
    ),
  );
  assert.throws(() =>
    reconstructTranslation(
      context,
      altered((text) => "**" + text + "**"),
    ),
  );
  const withMarker = response.segments.findIndex((segment) =>
    segment.text.includes("⟪RNT"),
  );
  const brokenMarker = structuredClone(response);
  brokenMarker.segments[withMarker].text = brokenMarker.segments[
    withMarker
  ].text.replace(/⟪RNT\d+⟫/u, "");
  assert.throws(() => reconstructTranslation(context, brokenMarker));
});

test("target field expansion beyond Journal limits is rejected before application", () => {
  const context = extractTranslation(fixture());
  const response = translated(context);
  const titleIndex = context.templates[
    context.template.title.template
  ].pieces.find((piece) => piece.id).id;
  response.segments.find((segment) => segment.id === titleIndex).text =
    "Gewinn".repeat(40);
  assert.throws(() => reconstructTranslation(context, response));
});

test("nested media and mapped code preserve their literal structure and CRLF boundaries", () => {
  const body =
    "Earnings rise.\r\n\r\n> ```reentry-media\r\n> " +
    JSON.stringify(figure) +
    "\r\n> ```\r\n\r\nExample `literal_code(123)` remains.\r\n\r\n```js\r\nconst earnings = 123;\r\n```";
  const draft = fixture({ body });
  draft.branches[0].passage = "literal_code(123)";
  const context = extractTranslation(draft);
  const result = reconstructTranslation(context, translated(context));
  assert.match(result.body, /> ```reentry-media\r\n> \{/u);
  assert.match(result.body, /\r\n> ```\r\n/u);
  assert.match(result.body, /```js\r\nconst earnings = 123;\r\n```$/u);
  assert.equal(result.branches[0].passage, "literal_code(123)");
  assert.equal(articleMedia(result.body).length, 1);
});

test("financial string cells localize while identifiers and typed data retain their values", () => {
  const media = {
    ...figure,
    rows: [
      ["Revenue", "1.234", "2.345"],
      ["Version", "1.234", "2.345"],
      ["Revenue", 1.234, 2.345],
    ],
  };
  const draft = fixture({
    body:
      "Earnings rise.\n\n```reentry-media\n" + JSON.stringify(media) + "\n```",
    branches: [],
  });
  const context = extractTranslation(draft);
  const result = reconstructTranslation(context, translated(context));
  assert.deepEqual(articleMedia(result.body)[0].rows, [
    ["Revenue", "1,234", "2,345"],
    ["Version", "1.234", "2.345"],
    ["Revenue", 1.234, 2.345],
  ]);
});
