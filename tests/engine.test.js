import { test } from "node:test";
import assert from "node:assert/strict";
import { calculate, target, fifo } from "../src/domain/reentry.js";
const lots = [{ qty: 100, price: 100, fee: 0, date: "2025-01-01" }];
test("original 27% example", () => {
  const r = calculate(lots, 100, 150, 0, 0, 27);
  assert.equal(r.tax, 1350);
  assert.equal(r.cash, 13650);
  assert.equal(target(r, 0).price, 136.5);
  assert.equal(target(r, 5).price, 130);
  assert.equal(target(r, 10).price, 124.09);
});
test("FIFO partial sale and proportional purchase fees", () => {
  const l = [
    { qty: 10, price: 150, fee: 10, date: "2025-02-01" },
    { qty: 10, price: 100, fee: 10, date: "2025-01-01" },
  ];
  const f = fifo(l, 15);
  assert.equal(f.basis, 1765);
  assert.equal(f.remaining[0].qty, 5);
  assert.equal(f.remaining[0].fee, 5);
});
test("German rate, sale fees and offsets", () => {
  const r = calculate(lots, 100, 150, 10, 1, 26.375, 1000, 500);
  assert.equal(r.tax, 920.49);
  assert.equal(r.cash, 14069.51);
});
test("loss creates no assumed tax refund", () =>
  assert.equal(calculate(lots, 100, 90, 1, 1, 27).tax, 0));
test("whole share rounding and affordability", () => {
  const r = calculate(lots, 3, 150, 1, 1, 27);
  const t = target(r, 5, true);
  assert.equal(t.qty, 4);
  assert.ok(t.qty * t.price + 1 <= r.cash);
});
test("invalid and oversell rejected", () => {
  assert.throws(() => fifo(lots, 101));
  assert.throws(() => fifo(lots, 0));
  assert.throws(() => calculate(lots, 100, NaN, 0, 0, 27));
  assert.throws(() => calculate(lots, 100, 150, -1, 0, 27));
});
test("small crypto prices retain meaningful precision", () => {
  const t = target(
    { q: 10000, cash: 12, buyFee: 0, price: 0.002, precision: 8 },
    5,
  );
  assert.ok(t.price > 0);
  assert.ok(t.qty * t.price <= 12);
  assert.ok(t.price < 0.002);
});

test("sale proceeds and cash preserve exact decimal multiplication before setting a ceiling", () => {
  for (const quantity of [1, 3]) {
    const sale = calculate(lots, quantity, 2.01, 0, 0, 0);
    assert.equal(sale.proceeds, quantity === 1 ? 2.01 : 6.03);
    assert.equal(sale.cash, quantity === 1 ? 2.01 : 6.03);
    assert.equal(target(sale, 0).price, 2.01);
  }
  const fees = calculate(lots, 3, 2.01, 0.1, 0.1, 0);
  assert.equal(fees.cash, 5.93);
  assert.equal(target(fees, 0).price, 1.94);
  const crypto = calculate(lots, 3, 0.12345678, 0, 0, 0);
  assert.equal(crypto.cash, 0.37037034);
  assert.equal(target({ ...crypto, precision: 8 }, 0).price, 0.12345678);
});

test("recorded cash budgets retain exact affordable cent and crypto ceilings", () => {
  for (const [cash, buyFee, quantity, precision, expected] of [
    [2.01, 0, 1, 2, 2.01],
    [6.03, 0, 3, 2, 2.01],
    [1.01, 0.1, 1, 2, 0.91],
    [2.0099999999999993, 0, 1, 2, 2],
    [6.029999999999999, 0, 3, 2, 2],
    [0.00000003, 0, 1, 8, 0.00000003],
    [2.999999999999999e-8, 0, 1, 8, 0.00000002],
    [0.37037034, 0, 3, 8, 0.12345678],
  ]) {
    assert.equal(
      target({ q: quantity, cash, buyFee, price: 3, precision }, 0).price,
      expected,
      `cash ${cash}, fee ${buyFee}, quantity ${quantity}, precision ${precision}`,
    );
  }
});

test("whole target quantities respect tiny positive gains and exact integer thresholds", () => {
  const result = { q: 1, cash: 10, buyFee: 0, price: 10 };
  for (const gain of [1e-8, 1e-10, Number.MIN_VALUE]) {
    const ceiling = target(result, gain, true);
    assert.equal(ceiling.qty, 2);
    assert.equal(ceiling.price, 5);
  }
  assert.equal(target(result, 0, true).qty, 1);
  assert.equal(target({ ...result, q: 25 }, 12, true).qty, 28);
  assert.equal(target({ ...result, q: 100 }, 10, true).qty, 110);
  const fractional = target({ ...result, q: 0.1, cash: 0.6 }, 200);
  assert.equal(fractional.qty, 0.3);
  assert.equal(fractional.price, 2);
});

test("illustrative tax rounds exact half cents upward after fees and offsets", () => {
  const estimate = (
    purchase,
    sale,
    rate = 10,
    fee = 0,
    allowance = 0,
    losses = 0,
  ) =>
    calculate(
      [{ qty: 1, price: purchase, fee: 0, date: "2025-01-01" }],
      1,
      sale,
      fee,
      0,
      rate,
      allowance,
      losses,
    );
  assert.equal(estimate(1, 1.15).tax, 0.02);
  assert.equal(estimate(1.34, 1.39).tax, 0.01);
  assert.equal(estimate(1, 1.1499999999999997).tax, 0.01);
  assert.equal(estimate(1.34, 1.3899999999999997).tax, 0);
  assert.equal(estimate(1, 1.25, 10, 0.1).tax, 0.02);
  assert.equal(estimate(1, 1.35, 10, 0, 0.1, 0.1).tax, 0.02);
  const wholeLot = calculate(
    [{ qty: 3, price: 2.01, fee: 0, date: "2025-01-01" }],
    3,
    2.06,
    0,
    0,
    10,
  );
  assert.equal(wholeLot.basis, 6.03);
  assert.equal(wholeLot.gain, 0.15);
  assert.equal(wholeLot.tax, 0.02);
  assert.equal(wholeLot.cash, 6.16);
});

test("new sale targets use original decimal inputs when projected cash rounds across a unit boundary", () => {
  const sale = calculate(lots, 3, 1.0999999999999999, 0, 0, 0);
  assert.equal(sale.cash, 3.3);
  assert.equal(target(sale, 0).price, 1.09);
  assert.throws(
    () => calculate(lots, NaN, 1, 0, 0, 0),
    /positive share quantity/,
  );
});
