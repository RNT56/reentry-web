import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { registerCalculatorRoutes } from "../server/public/calculator.js";
import {
  calculatorExample,
  calculatorEstimate,
} from "../src/features/calculator/model.js";
import { calculate, target } from "../src/domain/reentry.js";

test("the public example and targets use the existing after-tax engine", () => {
  const estimate = calculatorEstimate(calculatorExample);
  const sale = calculate(
    [{ qty: 100, price: 100, fee: 0, date: "2000-01-01" }],
    100,
    150,
    1,
    1,
    20,
  );
  assert.deepEqual(estimate.sale, sale);
  assert.deepEqual(estimate.ceiling, target(sale, 0));
  assert.equal(estimate.sale.tax, 999.8);
  assert.equal(estimate.sale.cash, 13999.2);
  assert.equal(estimate.ceiling.price, 139.98);
  assert.ok(
    estimate.ceiling.qty * estimate.ceiling.price + sale.buyFee <= sale.cash,
  );
  const whole = calculatorEstimate({
    ...calculatorExample,
    quantity: 3,
    extraShares: 5,
    whole: true,
  });
  assert.equal(whole.ceiling.qty, 4);
  assert.ok(
    whole.ceiling.qty * whole.ceiling.price + whole.sale.buyFee <=
      whole.sale.cash,
  );
});

test("public assumptions handle offsets, losses, currency, fractions and insufficient cash", () => {
  const offset = calculatorEstimate({
    ...calculatorExample,
    allowance: 1000,
    losses: 500,
  });
  assert.equal(offset.sale.usedLoss, 500);
  assert.equal(offset.sale.usedAllowance, 1000);
  assert.equal(offset.sale.tax, 699.8);
  const loss = calculatorEstimate({ ...calculatorExample, salePrice: 90 });
  assert.equal(loss.sale.tax, 0);
  for (const currency of ["EUR", "USD", "GBP"]) {
    const result = calculatorEstimate({ ...calculatorExample, currency });
    assert.equal(result.ceiling.price, 139.98);
    assert.equal(result.input.currency, currency);
  }
  assert.equal(
    calculatorEstimate({
      ...calculatorExample,
      quantity: "0.12345678",
      purchaseFee: 0,
      saleFee: 0,
      buybackFee: 0,
    }).input.quantity,
    0.12345678,
  );
  assert.throws(
    () => calculatorEstimate({ ...calculatorExample, saleFee: 15000 }),
    (error) => error.reason === "funds",
  );
  assert.equal(
    calculatorEstimate({
      ...calculatorExample,
      quantity: 100,
      purchasePrice: 0.0001,
      salePrice: 0.0001,
      saleFee: 0,
      buybackFee: 0,
      extraShares: 1000,
    }).ceiling.price,
    0,
  );
});

test("public numeric inputs reject blank, nonfinite, imprecise and unsafe amounts", () => {
  for (const [field, value] of [
    ["quantity", ""],
    ["quantity", 0],
    ["quantity", -1],
    ["quantity", "1.000000001"],
    ["purchasePrice", Infinity],
    ["salePrice", NaN],
    ["salePrice", "1.00001"],
    ["saleFee", -1],
    ["saleFee", 1.001],
    ["taxRate", 100.1],
    ["extraShares", 1001],
    ["allowance", undefined],
    ["losses", -1],
    ["currency", "<script>"],
  ])
    assert.throws(
      () => calculatorEstimate({ ...calculatorExample, [field]: value }),
      (error) => error.field === field,
    );
  assert.throws(
    () =>
      calculatorEstimate({
        ...calculatorExample,
        quantity: 1e9,
        salePrice: 1e12,
      }),
    (error) => error.reason === "size",
  );
});

test("public calculator pages serve bilingual metadata and a useful stateless example without login", async (t) => {
  const app = Fastify();
  registerCalculatorRoutes(app, { origin: "https://research.example" });
  t.after(() => app.close());
  const english = await app.inject({
    url: "/buyback-calculator",
    headers: { cookie: "reentry-journal-language=de" },
  });
  const german = await app.inject("/buyback-calculator?lang=de");
  assert.equal(english.statusCode, 200);
  assert.equal(english.headers["content-language"], "en");
  assert.equal(german.headers["content-language"], "de");
  assert.equal(english.headers["set-cookie"], undefined);
  assert.match(english.body, /After-tax stock buyback calculator/);
  assert.match(english.body, /€139\.98/);
  assert.match(english.body, /€999\.80/);
  assert.match(english.body, /Worked example/);
  assert.match(english.body, /data-theme-picker[^>]+aria-label="Appearance"/);
  assert.match(english.body, /href="\/datenschutz\?lang=en"/);
  assert.match(german.body, /data-theme-picker[^>]+aria-label="Darstellung"/);
  assert.match(german.body, /href="\/impressum"/);
  assert.match(english.body, /<fieldset disabled/);
  assert.match(
    english.body,
    /href="https:\/\/research.example\/buyback-calculator"/,
  );
  assert.match(german.body, /Aktien-Wiedereinstiegsrechner nach Steuern/);
  assert.match(german.body, /139,98/);
  assert.match(german.body, /Rechenbeispiel/);
  assert.match(
    german.body,
    /rel="canonical" href="https:\/\/research.example\/buyback-calculator\?lang=de"/,
  );
  const form = english.body.match(/<form[^]*?<\/form>/)[0];
  assert.doesNotMatch(form, /\bname=/);
  assert.doesNotMatch(form, /fetch\(|localStorage|sessionStorage/);
  const graph = JSON.parse(
    english.body.match(/application\/ld\+json">([^]*?)<\/script>/)[1],
  );
  assert.equal(graph["@type"], "WebApplication");
  assert.equal(graph.isAccessibleForFree, true);
  assert.equal(
    (await app.inject("/buyback-calculator?quantity=98765")).body,
    english.body,
  );
  assert.equal(
    (await app.inject("/buyback-calculator?lang=fr")).statusCode,
    400,
  );
  const slash = await app.inject("/buyback-calculator/?lang=de");
  assert.equal(slash.statusCode, 301);
  assert.equal(slash.headers.location, "/buyback-calculator?lang=de");
});
