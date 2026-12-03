import { test } from "node:test";
import assert from "node:assert/strict";
import { journalIssuerCountry } from "../src/domain/journal-issuer-geography.js";

const listings = [
  ["Toyota Motor Corporation", "JP", ["TM", "7203.T"]],
  [
    "Taiwan Semiconductor Manufacturing Company Limited",
    "TW",
    ["TSM", "2330.TW"],
  ],
  ["ASML Holding N.V.", "NL", ["ASML", "ASML.AS"]],
  ["SAP SE", "DE", ["SAP", "SAP.DE"]],
  [
    "Petróleo Brasileiro S.A. - Petrobras",
    "BR",
    ["PBR", "PBR-A", "PETR3.SA", "PETR4.SA"],
  ],
  ["Naspers Limited", "ZA", ["NPSNY", "NPN.JO"]],
  ["BHP Group Limited", "AU", ["BHP", "BHP.AX", "BHP.L", "BHG.JO"]],
];

test("verified international issuer identity survives US depositary receipts and local listings", () => {
  for (const [name, expected, symbols] of listings)
    for (const symbol of symbols)
      assert.equal(
        journalIssuerCountry({ symbol, name, assetType: "EQUITY" }),
        expected,
        symbol,
      );
  assert.equal(
    journalIssuerCountry({
      symbol: "TM",
      title: "Toyota margins and capacity",
    }),
    "JP",
  );
  assert.equal(
    journalIssuerCountry({ symbol: "TSM", title: "Quarterly outlook" }),
    "TW",
  );
  assert.equal(
    journalIssuerCountry({ symbol: "ASML.AS", title: "Quarterly outlook" }),
    "NL",
  );
});

test("country inference requires exact issuer listings and guards ambiguous ticker identities", () => {
  for (const asset of [
    { symbol: "TM", title: "Quarterly outlook" },
    { symbol: "TM", name: "Unknown business", title: "Toyota demand" },
    { symbol: "PBR", name: "Pabst Blue Ribbon" },
    { symbol: "SAP", name: "Unrelated publisher", title: "SAP results" },
    { symbol: "TSMCF", name: "Tesmec S.p.A." },
    { symbol: "TM.DE", name: "Toyota Motor Corporation" },
    {
      symbol: "ASML-USD",
      name: "ASML tokenized stock",
      assetType: "CRYPTOCURRENCY",
    },
    { symbol: "ASML", name: "ASML fund", assetType: "ETF" },
    {
      symbol: "UNKNOWN.DE",
      name: "Unknown company",
      exchange: "XETRA",
      currency: "EUR",
      isin: "DE0007164600",
    },
  ])
    assert.equal(journalIssuerCountry(asset), undefined, asset.symbol);
});

test("listing venue, currency and depositary ISIN do not change verified issuer headquarters", () => {
  assert.equal(
    journalIssuerCountry({
      symbol: "TM",
      name: "Toyota Motor Corporation",
      exchange: "NYSE",
      currency: "USD",
      isin: "US8923313071",
    }),
    "JP",
  );
  assert.equal(
    journalIssuerCountry({
      symbol: "BHP.L",
      name: "BHP Group Limited",
      exchange: "LSE",
      currency: "GBP",
    }),
    "AU",
  );
  assert.equal(
    journalIssuerCountry({
      symbol: "ASML",
      name: "Unrelated company",
      exchange: "Amsterdam",
      isin: "NL0010273215",
    }),
    undefined,
  );
});
