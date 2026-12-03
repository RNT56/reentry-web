import { test } from "node:test";
import assert from "node:assert/strict";
import {
  localizeFinancialNumber,
  localizeTranslationNumbers,
} from "../src/domain/financial-numbers.js";

test("known financial values retain every digit, sign and decimal place across locales", () => {
  for (const [en, de] of [
    ["1.234", "1,234"],
    ["1,234", "1.234"],
    ["1,234.50", "1.234,50"],
    ["10.000", "10,000"],
    ["0.00100", "0,00100"],
    ["−1,234.0050", "−1.234,0050"],
    ["+123456789012345678901234.567890", "+123456789012345678901234,567890"],
    ["1 234.50", "1 234,50"],
    ["1\u202f234.50", "1\u202f234,50"],
    ["1234", "1234"],
  ]) {
    assert.equal(localizeFinancialNumber(en, "en", "de"), de, en);
    assert.equal(localizeFinancialNumber(de, "de", "en"), en, de);
  }
});

test("malformed and identifier-like numeric literals remain unchanged", () => {
  for (const value of [
    "01.234",
    "001,234",
    "0,001",
    "1,23",
    "1,234,50",
    "1.2.3",
    "1e6",
    "192.168.1.1",
    "1,234 567",
    "1.234-release",
    "v1.234",
    "2026-11-15",
    "15.11.2026",
  ])
    assert.equal(localizeFinancialNumber(value, "en", "de"), value);
  for (const value of ["01,234", "0.001", "1.23", "1.234.50", "1,2,3"])
    assert.equal(localizeFinancialNumber(value, "de", "en"), value);
});

test("financial prose localises decimals and grouping with explicit amounts and units", () => {
  const english =
    "Revenue of $1.234 billion rose 12.50%; EPS was USD 1,234.0050. A 24.00x multiple and 1.25bn profit.";
  const germanNotation =
    "Revenue of $1,234 billion rose 12,50%; EPS was USD 1.234,0050. A 24,00x multiple and 1,25bn profit.";
  assert.equal(localizeTranslationNumbers(english, "en", "de"), germanNotation);
  assert.equal(localizeTranslationNumbers(germanNotation, "de", "en"), english);
  assert.equal(
    localizeTranslationNumbers(
      "Der Umsatz liegt bei 1.234,50 EUR; die Marge beträgt 12,00 Prozent.",
      "de",
      "en",
    ),
    "Der Umsatz liegt bei 1,234.50 EUR; die Marge beträgt 12.00 Prozent.",
  );
});

test("compact currency amounts remain distinguishable from identifiers", () => {
  assert.equal(
    localizeTranslationNumbers("USD1.234 billion and EUR1,234.50", "en", "de"),
    "USD1,234 billion and EUR1.234,50",
  );
  assert.equal(
    localizeTranslationNumbers("Revenue FIELDUSD1.234", "en", "de"),
    "Revenue FIELDUSD1.234",
  );
});

test("standalone ambiguous strings require a known financial figure cell", () => {
  assert.equal(localizeTranslationNumbers("1.234", "en", "de"), "1.234");
  assert.equal(
    localizeTranslationNumbers("1.234", "en", "de", { numericCell: true }),
    "1,234",
  );
  assert.equal(
    localizeTranslationNumbers(" 1,234.50 ", "en", "de", { numericCell: true }),
    " 1.234,50 ",
  );
  assert.equal(
    localizeTranslationNumbers("release-1.234", "en", "de", {
      numericCell: true,
    }),
    "release-1.234",
  );
  assert.equal(localizeTranslationNumbers(1234.5, "en", "de"), 1234.5);
  assert.equal(
    localizeTranslationNumbers("note\n1.234", "en", "de", {
      numericCell: true,
    }),
    "note\n1.234",
  );
});

test("financial surroundings preserve dates, versions, identifiers, citations, destinations and code", () => {
  const protectedText = [
    "Revenue on 2026-11-15 and 15.11.2026, with revenue periods 2026.01 and 11.2026, was reported in version 1.234.",
    "Revenue model 1.234, account 1.234, ID: 1.234, reference 1.234 and release-1.234.",
    "Revenue [1,234] [1.234] [^1.234] [1, 2] references https://example.com/1.234?amount=1.234 and finance1.234@example.com.",
    "Revenue `1.234 billion` and [the $1.234 billion report](https://example.com/1.234).",
    'Revenue <a data-amount="1.234" href="/1.234">$1.234 billion</a>.',
    "```js\nconst revenue = 1.234;\n```\nRevenue was $1.234 billion.",
  ].join("\n");
  const localized = localizeTranslationNumbers(protectedText, "en", "de");
  assert.equal(
    localized,
    protectedText
      .replace("the $1.234 billion report", "the $1,234 billion report")
      .replace(">$1.234 billion</a>", ">$1,234 billion</a>")
      .replace("Revenue was $1.234 billion.", "Revenue was $1,234 billion."),
  );
});

test("longer closing fences, inline code delimiters and unclosed code preserve literals", () => {
  for (const text of [
    "``code `revenue = 1.234` here``",
    "```js\nconst revenue = 1.234;\n````",
    "````js\nconst revenue = 1.234;\n```\nrevenue 2.345",
    "    const revenue = 1.234;",
  ])
    assert.equal(localizeTranslationNumbers(text, "en", "de"), text);
});

test("source locale defines the value while the locale round trip preserves exact precision", () => {
  assert.equal(
    localizeTranslationNumbers("$1.234 billion", "en", "de"),
    "$1,234 billion",
  );
  assert.equal(
    localizeTranslationNumbers("1.234 Milliarden EUR", "de", "en"),
    "1,234 Milliarden EUR",
  );
  assert.equal(
    localizeTranslationNumbers("$1,234.567800 billion", "en", "en"),
    "$1,234.567800 billion",
  );
  assert.throws(
    () => localizeFinancialNumber("1.2", "fr", "de"),
    /English or German/,
  );
});
