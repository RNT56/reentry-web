import test from "node:test";
import assert from "node:assert/strict";
import { toast, dismissToast } from "../src/shared/ui.js";

test("Dismissing an account notification removes its action and invalidates a late response", async (t) => {
  const previous = globalThis.document;
  const nodes = [];
  const classes = new Set();
  const region = {
    append: (node) => nodes.push(node),
    replaceChildren: () => {
      nodes.length = 0;
    },
    classList: {
      add: (name) => classes.add(name),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      toggle: (name, enabled) =>
        enabled ? classes.add(name) : classes.delete(name),
    },
  };
  globalThis.document = {
    querySelector: (selector) => (selector === "#toast" ? region : null),
    createElement: () => ({}),
  };
  t.after(() => {
    dismissToast();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });

  const pending = Promise.withResolvers();
  toast("Buyback completed.", {
    actionLabel: "View holding",
    onAction: () => pending.promise,
  });
  const click = nodes[1].onclick();
  dismissToast();
  assert.equal(nodes.length, 0);
  assert.equal(region.inert, true);
  assert.equal(region.onfocusout, null);
  assert.equal(classes.size, 0);

  toast("New session");
  pending.reject(Error("Stale response"));
  await click;
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].textContent, "New session");
  assert.equal(region.inert, false);
});
