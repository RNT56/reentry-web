import test from "node:test";
import assert from "node:assert/strict";
import { skylineSnapshot } from "../src/features/motion/skyline.js";
import { sectors } from "../src/features/heatmaps/catalog.js";
import {
  calculatorEstimate,
  calculatorExample,
} from "../src/features/calculator/model.js";
import { motionEnabled } from "../src/shared/motion-study.js";
import { basket } from "../docs/motion/sample.js";
import { ease } from "../src/features/motion/easing.js";
import { editionList } from "../src/features/journal/edition-list.js";

test("only the first public semiconductor story carries the chip in either language", () => {
  const story = (slug, category) => ({
    slug,
    title: slug,
    categories: [category],
  });
  const list = [
    story("currency", "macro"),
    story("foundry", "semiconductors"),
    story("optics", "semiconductors"),
  ];
  for (const language of ["en", "de"]) {
    const html = editionList(list, "Reentry", { language });
    assert.equal(html.match(/data-chip-story/g)?.length, 1);
    assert.match(
      html,
      /href="\/journal\/foundry[^"]*">\s*<div class="journal-entry-copy" data-chip-story>/,
    );
  }
  assert.doesNotMatch(editionList(list.slice(0, 1)), /data-chip-story/);
  assert.doesNotMatch(
    editionList(list, "Reentry", { workspace: true }),
    /data-chip-story/,
  );
});

test("motion layers respect Save-Data and explicit URL choices", () => {
  assert.equal(motionEnabled("", false), true);
  assert.equal(motionEnabled("?lang=de", true), false);
  assert.equal(motionEnabled("?lang=de&motion=0", false), false);
  assert.equal(motionEnabled("?motion=1", true), true);
});

test("skyline retains sites across sorting, removal, missing readings and flat returns", () => {
  const rows = [
    { id: "XLE", values: [-2.1, null] },
    { id: "XLC", values: [0, 0.5] },
    { id: "XLK", values: [1.1, -8.7] },
  ];
  const first = skylineSnapshot(rows, 0, "XLC", false);
  assert.equal(first.values.length, 11);
  assert.deepEqual(first.values.slice(0, 3), [1.1, 0, undefined]);
  assert.equal(first.values[5], -2.1);
  assert.equal(first.selected, 1);
  const same = skylineSnapshot(rows.toReversed(), 0, "XLE", true, first);
  assert.equal(same.changed, false);
  assert.equal(same.selected, 5);
  assert.equal(same.alt, true);
  const next = skylineSnapshot(
    rows.filter((r) => r.id !== "XLC"),
    1,
    "XLK",
    true,
    same,
  );
  assert.equal(next.changed, true);
  assert.deepEqual(next.prior, first.values);
  assert.equal(next.priorUnit, first.unit);
  assert.equal(next.values[1], undefined);
  assert.equal(next.values[5], null);
  assert.equal(next.high, 8.7);
  assert.equal(next.unit * next.high, 5.22);
});

test("study sample covers all mapped sectors and five observations", () => {
  assert.deepEqual(
    basket.map((b) => b.symbol),
    sectors.map((s) => s.symbol),
  );
  for (const { returns } of basket) {
    assert.equal(returns.length, 5);
    assert.ok(returns.every(Number.isFinite));
  }
});

test("the three share press settings fit the output stack and match the public calculator", () => {
  for (const [extraShares, price] of [
    [0, 139.98],
    [5, 133.31],
    [10, 127.25],
  ]) {
    const { ceiling } = calculatorEstimate({
      ...calculatorExample,
      extraShares,
    });
    assert.equal(ceiling.qty / 5, 20 + extraShares / 5);
    assert.equal(ceiling.price, price);
  }
  assert.deepEqual([-1, 0, 0.5, 1, 1.1].map(ease), [0, 0, 0.5, 1, 1]);
});
