import { test } from "node:test";
import assert from "node:assert/strict";
import { inferJournalDraftGeography } from "../src/domain/journal-draft-geography.js";
import { inferJournalGeography } from "../src/domain/journal-geography.js";

const brazil =
  "Brazil’s central bank cut interest rates after inflation slowed. The policy decision changes borrowing costs and the economic outlook for households.";
const kenya =
  "Kenya’s central bank cut interest rates after inflation slowed. The policy decision changes borrowing costs and the economic outlook for households.";
const germany =
  "Die deutsche Wirtschaft wächst nach der Zinssenkung wieder. Deutschlands Regierung plant weitere Investitionen und verändert damit den wirtschaftlichen Ausblick für Unternehmen.";
const neutral =
  "The earnings outlook depends on recurring orders and cash conversion. Management has to show stronger execution before a higher valuation is justified.";

test("draft geography infers a substantive national policy subject from readable body prose", () => {
  assert.deepEqual(
    inferJournalDraftGeography({
      title: "The next policy decision",
      body: kenya,
    }),
    {
      regions: ["africa"],
      countries: ["KE"],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      title: "The next policy decision",
      body: brazil,
    }),
    {
      regions: ["central-south-america"],
      countries: ["BR"],
    },
  );
  assert.deepEqual(
    inferJournalGeography({ title: "The next policy decision", body: brazil }),
    {
      regions: [],
      countries: [],
    },
  );
});

test("German-first drafts and both language manuscripts contribute to a deterministic union", () => {
  const draft = {
    translations: { de: { title: "Der nächste Beschluss", body: germany } },
  };
  assert.deepEqual(inferJournalDraftGeography(draft), {
    regions: ["europe"],
    countries: ["DE"],
  });
  assert.deepEqual(
    inferJournalDraftGeography({
      ...draft,
      title: "The next policy decision",
      body: brazil,
    }),
    {
      regions: ["central-south-america", "europe"],
      countries: ["BR", "DE"],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      ...draft,
      title: "The next policy decision",
      body: "",
    }),
    {
      regions: ["europe"],
      countries: ["DE"],
    },
  );
});

test("late prose requires repeated substantive country evidence in separate paragraphs", () => {
  const introduction = [neutral, neutral].join("\n\n");
  assert.deepEqual(
    inferJournalDraftGeography({ body: introduction + "\n\n" + kenya }),
    {
      regions: [],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      body:
        introduction +
        "\n\n" +
        kenya +
        "\n\n" +
        "Kenya’s government also changed its budget after weak growth reduced tax revenue. Fiscal policy remains a second source of uncertainty.",
    }),
    {
      regions: ["africa"],
      countries: ["KE"],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      body: introduction + "\n\n" + kenya,
      translations: { de: { body: introduction + "\n\n" + kenya } },
    }),
    {
      regions: [],
      countries: [],
    },
  );
});

test("source sections, inline citation labels and URLs do not become geographic subjects", () => {
  const body = [
    neutral,
    "[Kenya’s central bank cut interest rates after inflation slowed](https://example.test/kenya-policy).",
    "## Sources",
    brazil,
    "## Further reading",
    kenya,
    "https://example.test/Germany/economy/central-bank",
    "## Model inputs",
    "The model uses recurring revenue and cash conversion to test the valuation.",
  ].join("\n\n");
  assert.deepEqual(
    inferJournalDraftGeography({ title: "The earnings outlook", body }),
    {
      regions: [],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      body: "Sources:\n\n" + brazil + "\n\n" + kenya,
    }),
    {
      regions: [],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({ body: "## Quellen\n\n" + germany }),
    {
      regions: [],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      body: "## References\n\n" + brazil + "\n\n## Policy outlook\n\n" + kenya,
    }),
    {
      regions: ["africa"],
      countries: ["KE"],
    },
  );
});

test("footnotes, media metadata, source lists, datelines and currency lines are excluded", () => {
  const body = [
    "*Research cutoff 3 December 2026 in Germany. Review date 3 December 2027. Values are US dollars per common share.*",
    "All values are US dollars per share, using current exchange rates.",
    "[^1]: Brazil’s central bank cut interest rates after inflation slowed.\n    The policy decision changes borrowing costs in Brazil.",
    "```reentry-media\n" +
      JSON.stringify({
        title: "Germany’s government increased investment after growth slowed",
        caption: kenya,
      }) +
      "\n```",
    "- " + brazil,
    "1. " + kenya,
    "Source: " + germany,
    "The earnings model uses US dollars and a conversion rate to evaluate cash flow.",
  ].join("\n\n");
  assert.deepEqual(
    inferJournalDraftGeography({ title: "The earnings outlook", body }),
    {
      regions: [],
      countries: [],
    },
  );
});

test("single incidental comparisons and country references outside substantive economic sentences are excluded", () => {
  assert.deepEqual(
    inferJournalDraftGeography({
      body:
        neutral +
        " This growth rate is similar to Brazil’s central bank forecast for the economy.",
    }),
    {
      regions: [],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      body: "Kenya is where I spent a quiet holiday last summer. The company’s growth now depends on recurring orders and careful capital allocation.",
    }),
    {
      regions: [],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      body:
        neutral +
        " Im Vergleich zu Deutschlands Wirtschaft war das Wachstum stärker.",
    }),
    {
      regions: [],
      countries: [],
    },
  );
});

test("explicit global subjects and regional issuer assets work together without requiring a primary asset", () => {
  assert.deepEqual(
    inferJournalDraftGeography({
      body: "Global supply chains face a new energy shock after war disrupted shipping routes. The economic impact now reaches households and companies across multiple continents.",
    }),
    {
      regions: ["global"],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      translations: {
        de: {
          body: "Die Weltwirtschaft wächst nach dem Energiepreisschock langsamer als erwartet. Inflation und Handel verändern den wirtschaftlichen Ausblick für Unternehmen und Haushalte.",
        },
      },
    }),
    {
      regions: ["global"],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      title: "A chip investment test",
      symbol: "ARM",
      assets: [{ symbol: "ARM" }, { symbol: "NVDA" }],
      body: kenya,
    }),
    {
      regions: ["north-america", "europe", "africa"],
      countries: ["GB", "KE", "US"],
    },
  );
});

test("partial Markdown drafts remain usable while prose inference updates after edits", () => {
  assert.deepEqual(inferJournalDraftGeography(), {
    regions: [],
    countries: [],
  });
  assert.deepEqual(
    inferJournalDraftGeography({
      body: '```reentry-media\n{"title":"Brazil growth',
    }),
    { regions: [], countries: [] },
  );
  assert.deepEqual(inferJournalDraftGeography({ body: "**" + kenya }), {
    regions: ["africa"],
    countries: ["KE"],
  });
  assert.deepEqual(inferJournalDraftGeography({ body: neutral }), {
    regions: [],
    countries: [],
  });
});

test("new drafts infer verified international issuers without changing historical fallback", () => {
  const assets = [
    { symbol: "TM", name: "Toyota Motor Corporation", assetType: "EQUITY" },
    { symbol: "PBR", name: "Petrobras", assetType: "EQUITY" },
    { symbol: "NPN.JO", name: "Naspers Limited", assetType: "EQUITY" },
  ];
  assert.deepEqual(
    inferJournalDraftGeography({
      title: "A capital allocation test",
      symbol: "TM",
      assets,
    }),
    {
      regions: ["central-south-america", "asia", "africa"],
      countries: ["BR", "JP", "ZA"],
    },
  );
  assert.deepEqual(
    inferJournalGeography({
      title: "A capital allocation test",
      symbol: "TM",
      assets,
    }),
    {
      regions: [],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      title: "Quarterly outlook",
      symbol: "ASML",
      assets: [
        { symbol: "ASML", name: "Unrelated business", assetType: "EQUITY" },
      ],
    }),
    {
      regions: [],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      title: "Quarterly outlook",
      symbol: "ASML",
      assets: [{ symbol: "ASML", name: "ASML fund", assetType: "ETF" }],
    }),
    {
      regions: [],
      countries: [],
    },
  );
});

test("clear short national policy and economic leads are recognized without a word-count threshold", () => {
  assert.deepEqual(
    inferJournalDraftGeography({ body: "Kenya cuts interest rates." }),
    {
      regions: ["africa"],
      countries: ["KE"],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      translations: { de: { body: "Japans Wirtschaft wächst." } },
    }),
    {
      regions: ["asia"],
      countries: ["JP"],
    },
  );
});

test("linked geographic subjects in running prose contribute while standalone citation links do not", () => {
  assert.deepEqual(
    inferJournalDraftGeography({
      body: "[Brazil](https://example.test/central-bank) raised interest rates after inflation accelerated.",
    }),
    {
      regions: ["central-south-america"],
      countries: ["BR"],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      body: "[Brazil raised interest rates after inflation accelerated](https://example.test/report).",
    }),
    {
      regions: [],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      body: "## References\n\n[Brazil](https://example.test/central-bank) raised interest rates after inflation accelerated.",
    }),
    {
      regions: [],
      countries: [],
    },
  );
});

test("Sources of growth and inflation remain editorial section headings", () => {
  assert.deepEqual(
    inferJournalDraftGeography({
      body: "## Sources of growth in Germany\n\nInvestment remains the driver of domestic demand.",
    }),
    {
      regions: ["europe"],
      countries: ["DE"],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      body: "## Sources of inflation\n\nKenya cuts interest rates.",
    }),
    {
      regions: ["africa"],
      countries: ["KE"],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      body: "## Sources and references\n\nKenya cuts interest rates.",
    }),
    {
      regions: [],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalDraftGeography({
      body: "Sources of growth in Germany include new investment.",
    }),
    {
      regions: ["europe"],
      countries: ["DE"],
    },
  );
});

test("US-dollar currency compounds do not establish national policy coverage", () => {
  assert.deepEqual(
    inferJournalDraftGeography({
      body: "The model uses a US-dollar conversion rate for valuation. US$ cash flows are discounted using market rates.",
    }),
    {
      regions: [],
      countries: [],
    },
  );
});
