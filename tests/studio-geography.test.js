import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readArticleGeography,
  articleGeographyMarkup,
  geographyLabel,
} from "../src/features/intelligence/article-geography.js";
import {
  journalDraftInLanguage,
  updateJournalDraftLanguage,
} from "../src/domain/journal-draft.js";

function selection({ automatic = false, regions = [], countries = [] } = {}) {
  return {
    querySelector: () => ({ checked: automatic }),
    querySelectorAll: (selector) =>
      (selector.includes("journal-region") ? regions : countries).map(
        (value) => ({ value }),
      ),
  };
}

test("Studio preserves the distinction between automatic geography and an explicitly unclassified article", () => {
  assert.equal(
    readArticleGeography(selection({ automatic: true, countries: ["DE"] })),
    null,
  );
  assert.deepEqual(readArticleGeography(selection()), {
    regions: [],
    countries: [],
  });
  assert.deepEqual(
    readArticleGeography(
      selection({ regions: ["europe", "asia"], countries: ["DE", "JP"] }),
    ),
    { regions: ["europe", "asia"], countries: ["DE", "JP"] },
  );
});

test("editing the German macro manuscript retains geographic coverage and source structure", () => {
  const draft = {
    coverage: "macro",
    symbol: "",
    assets: [],
    title: "Europe and Japan",
    body: "English economic outlook",
    branches: [],
    sources: [{ title: "Central bank", url: "https://example.com/report" }],
    geography: { regions: ["europe", "asia"], countries: ["DE", "JP"] },
    translations: {
      de: {
        title: "Europa und Japan",
        body: "Deutscher Wirtschaftsausblick",
        branches: [],
        sources: [{ title: "Zentralbank", url: "https://example.com/report" }],
      },
    },
  };
  const german = journalDraftInLanguage(draft, "de");
  german.body = "Überarbeiteter Wirtschaftsausblick";
  const saved = updateJournalDraftLanguage(draft, german, "de");
  assert.deepEqual(saved.geography, draft.geography);
  assert.equal(saved.coverage, "macro");
  assert.deepEqual(saved.assets, []);
  assert.deepEqual(saved.branches, []);
  assert.equal(saved.body, draft.body);
  assert.equal(saved.translations.de.body, german.body);
  assert.deepEqual(saved.sources, draft.sources);
});

test("Studio renders both automatic suggestions and manually selected countries for further editing", () => {
  const automatic = articleGeographyMarkup({
    geography: null,
    title: "Germany's economic outlook",
    body: "",
    assets: [],
    coverage: "macro",
  });
  assert.match(automatic, /name="journal-geography-auto" checked/);
  assert.match(automatic, /Europe · Germany/);
  const manual = articleGeographyMarkup({
    geography: { regions: ["asia"], countries: ["JP"] },
  });
  assert.match(manual, /name="journal-region" value="asia" checked/);
  assert.match(manual, /name="journal-country" value="JP" checked/);
  assert.doesNotMatch(manual, /name="journal-geography-auto" checked/);
});

class GeographyControl extends EventTarget {
  constructor(value = "", checked = false) {
    super();
    this.value = value;
    this.checked = checked;
    this.hidden = false;
    this.disabled = false;
    this.textContent = "";
  }
}

function geographyControls({
  automatic = true,
  regions = [],
  countries = [],
} = {}) {
  const root = new EventTarget();
  const auto = new GeographyControl("", automatic);
  const regionInputs = ["europe", "asia", "global"].map(
    (value) => new GeographyControl(value, regions.includes(value)),
  );
  const countryInputs = ["DE", "JP"].map(
    (value) => new GeographyControl(value, countries.includes(value)),
  );
  const status = new GeographyControl();
  const count = new GeographyControl();
  const full = new GeographyControl();
  const search = new GeographyControl();
  const panel = new GeographyControl();
  root.querySelector = (selector) =>
    ({
      '[name="journal-geography-auto"]': auto,
      ".article-geography-selection": panel,
      "[data-country-search]": search,
      "[data-geography-status]": status,
      "[data-country-count]": count,
      "[data-geography-full]": full,
    })[selector];
  root.querySelectorAll = (selector) => {
    const inputs = selector.includes("journal-region")
      ? regionInputs
      : countryInputs;
    return selector.endsWith(":checked")
      ? inputs.filter((input) => input.checked)
      : inputs;
  };
  function change(target = auto) {
    const event = new Event("change");
    Object.defineProperty(event, "target", { value: target });
    root.dispatchEvent(event);
  }
  return {
    root,
    auto,
    regionInputs,
    countryInputs,
    status,
    count,
    full,
    search,
    panel,
    change,
  };
}

test("live geographic controls seed detected countries and retain intentional manual selections across automatic mode", async () => {
  const { mountArticleGeography } = await import(
    "../src/features/intelligence/article-geography.js"
  );
  const controls = geographyControls();
  let manuscript = {
    coverage: "macro",
    symbol: "",
    assets: [],
    title: "Germany's economic outlook",
    body: "",
    branches: [],
    sources: [],
  };
  const controller = mountArticleGeography(controls.root, () => manuscript);
  assert.match(controls.status.textContent, /Automatic · Europe · Germany/);
  controls.auto.checked = false;
  controls.change();
  assert.deepEqual(readArticleGeography(controls.root), {
    regions: [],
    countries: ["DE"],
  });
  assert.match(controls.status.textContent, /Manual · Europe · Germany/);
  assert.equal(controls.panel.disabled, false);
  controls.auto.checked = true;
  manuscript = { ...manuscript, title: "Japan's economic outlook" };
  controls.change();
  assert.match(controls.status.textContent, /Automatic · Asia · Japan/);
  controls.auto.checked = false;
  controls.change();
  assert.deepEqual(readArticleGeography(controls.root), {
    regions: [],
    countries: ["DE"],
  });
  controls.countryInputs[0].checked = false;
  controls.change(controls.countryInputs[0]);
  assert.equal(
    controls.status.textContent,
    "Manual · No geographic coverage selected",
  );
  controls.auto.checked = true;
  controls.change();
  controls.auto.checked = false;
  controls.change();
  assert.deepEqual(readArticleGeography(controls.root), {
    regions: [],
    countries: [],
  });
  controller.destroy();
});

test("manual empty overrides survive initialization and scheduled geography updates stop on teardown", async () => {
  const { mountArticleGeography } = await import(
    "../src/features/intelligence/article-geography.js"
  );
  const controls = geographyControls({ automatic: false });
  const manuscript = {
    coverage: "macro",
    title: "Japan's economic outlook",
    body: "",
    assets: [],
    branches: [],
    sources: [],
  };
  const controller = mountArticleGeography(controls.root, () => manuscript);
  assert.equal(
    controls.status.textContent,
    "Manual · No geographic coverage selected",
  );
  controls.auto.checked = true;
  controls.change();
  controls.auto.checked = false;
  controls.change();
  assert.deepEqual(readArticleGeography(controls.root), {
    regions: [],
    countries: [],
  });
  controls.auto.checked = true;
  controller.schedule();
  controller.destroy();
  await new Promise((resolve) => setTimeout(resolve, 210));
  assert.equal(
    controls.status.textContent,
    "Manual · No geographic coverage selected",
  );
});

test("scheduled manuscript changes update the visible geography summary once after typing settles", async () => {
  const { mountArticleGeography } = await import(
    "../src/features/intelligence/article-geography.js"
  );
  const controls = geographyControls();
  let manuscript = {
    title: "Germany's economic outlook",
    body: "",
    assets: [],
  };
  let reads = 0;
  const controller = mountArticleGeography(controls.root, () => {
    reads++;
    return manuscript;
  });
  assert.equal(reads, 1);
  manuscript = { ...manuscript, title: "Japan's economic outlook" };
  controller.schedule();
  controller.schedule();
  assert.match(controls.status.textContent, /Germany/);
  assert.equal(reads, 1);
  await new Promise((resolve) => setTimeout(resolve, 210));
  assert.equal(reads, 2);
  assert.match(controls.status.textContent, /Automatic · Asia · Japan/);
  controller.destroy();
});

test("manual status uses the canonical country-implied region order", async () => {
  const { mountArticleGeography } = await import(
    "../src/features/intelligence/article-geography.js"
  );
  const controls = geographyControls({
    automatic: false,
    regions: ["asia"],
    countries: ["DE"],
  });
  const controller = mountArticleGeography(controls.root, () => ({}));
  assert.equal(controls.status.textContent, "Manual · Europe · Asia · Germany");
  controller.destroy();
});

test("long automatic coverage keeps every place readable in the expanded panel and supports compact draft labels", () => {
  const geography = {
    regions: ["north-america", "europe", "asia", "africa"],
    countries: ["DE", "JP", "KE", "US"],
  };
  assert.equal(
    geographyLabel(geography, 3),
    "North America · Europe · Asia · 5 more",
  );
  const markup = articleGeographyMarkup({
    geography: null,
    resolvedGeography: geography,
  });
  assert.match(
    markup,
    /data-geography-status>Automatic · North America · Europe · Asia · Africa · Germany · Japan · 2 more/,
  );
  assert.match(
    markup,
    /data-geography-full>North America · Europe · Asia · Africa · Germany · Japan · Kenya · United States/,
  );
});
