import { test } from "node:test";
import assert from "node:assert/strict";
import {
  geographyTerms,
  inferJournalGeography,
  journalCountries,
  journalCountryName,
  journalRegionsFor,
  validateJournalGeography,
} from "../src/domain/journal-geography.js";

test("Journal geography validates editorial selections and country-derived regions separately", () => {
  assert.deepEqual(
    validateJournalGeography({
      regions: ["asia", "europe"],
      countries: ["MX", "DE", "MX"],
    }),
    {
      regions: ["central-south-america", "europe", "asia"],
      countries: ["DE", "MX"],
    },
  );
  assert.deepEqual(
    validateJournalGeography(
      { regions: [], countries: ["DE"] },
      { includeCountryRegions: false },
    ),
    { regions: [], countries: ["DE"] },
  );
  assert.deepEqual(validateJournalGeography({}), {
    regions: [],
    countries: [],
  });
  for (const value of [
    null,
    [],
    { regions: "asia" },
    { regions: ["unknown"] },
    { countries: ["ZZ"] },
    { countries: ["de"] },
    { countries: [null] },
  ])
    assert.throws(
      () => validateJournalGeography(value),
      /Choose Journal regions and countries/,
    );
});

test("Journal country taxonomy covers ISO countries and preserves the documented American grouping", () => {
  assert.equal(Object.keys(journalCountries).length, 249);
  for (const code of ["MX", "CU", "PR", "BR", "AR"])
    assert.equal(journalCountries[code].region, "central-south-america");
  for (const code of ["US", "CA", "GL"])
    assert.equal(journalCountries[code].region, "north-america");
  assert.equal(journalCountries.AE.region, "asia");
  assert.equal(journalCountries.CX.region, "oceania");
  assert.equal(journalCountries.IO.region, "africa");
  assert.equal(journalCountries.AQ.region, "");
  assert.equal(journalCountryName("DE", "de"), "Deutschland");
  assert.equal(journalRegionsFor("de").africa, "Afrika");
  assert.deepEqual(validateJournalGeography({ countries: ["AQ"] }).regions, []);
});

test("legacy asset geography uses verified issuers independently of their trading venue", () => {
  assert.deepEqual(
    inferJournalGeography({
      symbol: "ARM",
      title: "Arm's cash return",
      assets: [{ symbol: "ARM", exchange: "NASDAQ", isin: "US0000000000" }],
    }),
    {
      regions: ["europe"],
      countries: ["GB"],
    },
  );
  assert.deepEqual(
    inferJournalGeography({ symbol: "NVDA", title: "NVIDIA's earnings" }),
    {
      regions: ["north-america"],
      countries: ["US"],
    },
  );
  assert.deepEqual(
    inferJournalGeography({
      symbol: "UNKNOWN",
      title: "An earnings test",
      assets: [
        {
          symbol: "UNKNOWN",
          exchange: "Tokyo",
          isin: "JP0000000000",
          name: "Japan distributor",
        },
      ],
    }),
    {
      regions: [],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalGeography({ symbol: "ANT", title: "Ant Group's outlook" }),
    { regions: [], countries: [] },
  );
  assert.deepEqual(
    inferJournalGeography({
      symbol: "ANT",
      title: "Can Claude earn enough for Anthropic?",
    }).countries,
    ["US"],
  );
  assert.deepEqual(
    inferJournalGeography({ symbol: "SPCX", title: "A SPAC ETF" }).countries,
    [],
  );
});

test("country and macro subjects are inferred without requiring an asset", () => {
  assert.deepEqual(
    inferJournalGeography({
      title: "Brazil's economy and Mexico's trade outlook",
    }),
    {
      regions: ["central-south-america"],
      countries: ["BR", "MX"],
    },
  );
  assert.deepEqual(
    inferJournalGeography({
      title: "Die deutsche Wirtschaft und Chinas Handel",
    }),
    {
      regions: ["europe", "asia"],
      countries: ["CN", "DE"],
    },
  );
  assert.deepEqual(
    inferJournalGeography({ title: "EU monetary policy and the U.K. economy" }),
    {
      regions: ["europe"],
      countries: ["GB"],
    },
  );
  assert.deepEqual(
    inferJournalGeography({ title: "U.S. tariffs and Japanese exports" }),
    {
      regions: ["north-america", "asia"],
      countries: ["JP", "US"],
    },
  );
  assert.deepEqual(
    inferJournalGeography({ title: "Latin American economies" }),
    {
      regions: ["central-south-america"],
      countries: [],
    },
  );
  assert.deepEqual(
    inferJournalGeography({
      title: "British Indian Ocean Territory: an economic outlook",
    }).countries,
    ["IO"],
  );
  assert.deepEqual(
    inferJournalGeography({ title: "Equatorial Guinea’s oil economy" })
      .countries,
    ["GQ"],
  );
  assert.deepEqual(
    inferJournalGeography({ title: "Indian Ocean trade routes" }).countries,
    [],
  );
  assert.deepEqual(
    inferJournalGeography({ title: "The Middle East energy outlook" }),
    { regions: ["asia"], countries: [] },
  );
  assert.deepEqual(
    inferJournalGeography({
      title: "Global supply chains after the energy shock",
    }),
    { regions: ["global"], countries: [] },
  );
});

test("geography inference excludes body citations, loose substrings and generic multinational reach", () => {
  assert.deepEqual(
    inferJournalGeography({
      title: "Margins remain under pressure",
      sections: [{ text: "Demand and cash" }],
      body: "According to the Bank of Japan and US data, Germany's economy grew.",
      sources: [{ title: "China update" }],
    }),
    { regions: [], countries: [] },
  );
  assert.deepEqual(
    inferJournalGeography({ title: "The insurer raised guidance" }),
    { regions: [], countries: [] },
  );
  assert.deepEqual(
    inferJournalGeography({
      symbol: "MSFT",
      title: "Microsoft's global growth",
    }),
    { regions: ["north-america"], countries: ["US"] },
  );
  assert.deepEqual(
    inferJournalGeography({ title: "What the report tells us" }),
    { regions: [], countries: [] },
  );
});

test("geographic search indexes equivalent bilingual names without adding narrower subjects", () => {
  const asia = geographyTerms({ regions: ["asia"], countries: ["CN"] }, "de");
  assert.match(asia, /Asia/);
  assert.match(asia, /Asien/);
  assert.match(asia, /Chinese/);
  assert.doesNotMatch(asia, /Middle East|Southeast Asia/);
  const europe = geographyTerms({ regions: ["europe"], countries: ["GB"] });
  assert.match(europe, /United Kingdom/);
  assert.match(europe, /Großbritannien/);
  assert.doesNotMatch(europe, /Eurozone|European Union/);
  const latin = geographyTerms({ countries: ["BR"] });
  assert.match(latin, /Latin America/);
  assert.doesNotMatch(latin, /Caribbean|Mexico/);
});

test("ambiguous names require a clear country reference while explicit country tags stay searchable", () => {
  for (const title of [
    "Turkey prices ahead of Thanksgiving",
    "Georgia's state budget",
    "Jordan raises the sales outlook",
    "A cash deadline for Chad",
    "Jersey prices rise",
  ])
    assert.deepEqual(inferJournalGeography({ title }), {
      regions: [],
      countries: [],
    });
  assert.deepEqual(
    inferJournalGeography({
      title: "Turkish inflation and the Republic of Georgia's economy",
    }),
    {
      regions: ["asia"],
      countries: ["GE", "TR"],
    },
  );
  assert.match(geographyTerms({ countries: ["TR"] }), /Turkey/);
  assert.match(geographyTerms({ countries: ["GE"] }), /Georgia/);
  assert.match(geographyTerms({ regions: ["global"] }), /worldwide/);
  assert.match(geographyTerms({ regions: ["global"] }, "de"), /weltweit/);
});
