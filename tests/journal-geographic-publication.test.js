import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { createApp } from "../server/app.js";
import { openStore } from "../server/store.js";
import { installReviewedJournalGeography } from "../server/journal/geography-backfill.js";

async function fixture(t) {
  const db = openStore(":memory:");
  const app = await createApp({
    db,
    logger: false,
    origin: "http://localhost:4173",
    disableRateLimit: true,
    platform: {
      authorUsernames: "author",
      startWorker: false,
      workerEnabled: false,
      connectors: {
        status: () => [],
        collect: async () => ({ sources: [], coverage: [] }),
      },
    },
  });
  await app.ready();
  const token = randomBytes(32).toString("base64url"),
    now = Date.now();
  db.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(
    "author",
    "author",
    "hash",
    "recovery",
    now,
  );
  db.prepare("INSERT INTO sessions VALUES(?,?,?,?,?,?)").run(
    createHash("sha256").update(token).digest("hex"),
    "author",
    now,
    now,
    now,
    now + 86400000,
  );
  t.after(async () => {
    await app.close();
    db.close();
  });
  const call = (url, method = "GET", payload) =>
    app.inject({
      url,
      method,
      payload,
      headers: {
        origin: "http://localhost:4173",
        "x-reentry-request": "1",
        cookie: "reentry_dev=" + token,
      },
    });
  return { db, call };
}

const macro = {
  coverage: "macro",
  symbol: "",
  assets: [],
  branches: [],
  title: "Brazil's monetary policy and inflation outlook",
  body: "Brazil's central bank faces a difficult balance between slower inflation and persistent pressure on public finances. Domestic policy decisions will shape the economy over the coming year.",
  geography: { regions: [], countries: ["BR"] },
  sources: [
    { title: "Central bank policy report", url: "https://example.com/policy" },
  ],
  translations: {
    de: {
      title: "Brasiliens Geldpolitik und Inflationsaussichten",
      body: "Brasiliens Zentralbank muss zwischen sinkender Inflation und dem anhaltenden Druck auf die öffentlichen Finanzen abwägen. Die innenpolitischen Entscheidungen prägen die Wirtschaft im kommenden Jahr.",
      branches: [],
      sources: [
        {
          title: "Geldpolitischer Bericht der Zentralbank",
          url: "https://example.com/policy",
        },
      ],
    },
  },
};

async function create(f, payload = macro) {
  const r = await f.call("/api/journal", "POST", payload);
  assert.equal(r.statusCode, 200, r.body);
  return "/api/journal/" + r.json().id;
}

async function publish(f, url, revision) {
  const r = await f.call(url + "/publish", "POST", {
    revision,
    reviewed: true,
  });
  assert.equal(r.statusCode, 200, r.body);
  return r.json().url;
}

test("economic articles publish bilingually with immutable geography and no asset actions", async (t) => {
  const f = await fixture(t),
    url = await create(f);
  const draft = (await f.call(url)).json();
  assert.equal(draft.coverage, "macro");
  assert.equal(draft.symbol, "");
  assert.deepEqual(draft.assets, []);
  assert.deepEqual(draft.geography.countries, ["BR"]);
  assert.deepEqual(draft.geography.regions, []);
  assert.deepEqual(draft.resolvedGeography.regions, ["central-south-america"]);
  const preview = await f.call(url + "/preview", "POST", {
    ...draft,
    lang: "de",
  });
  assert.equal(preview.statusCode, 200, preview.body);
  assert.match(preview.json().html, /Brasiliens/);
  const publicURL = await publish(f, url, draft.revision);
  const slug = publicURL.split("/").at(-1);
  const published = await f.call("/api/public/journal/" + slug);
  assert.equal(published.statusCode, 200, published.body);
  const edition = published.json();
  assert.equal(edition.coverage, "macro");
  assert.deepEqual(edition.assets, []);
  assert.deepEqual(edition.scenario.branches, []);
  assert.deepEqual(edition.geography.countries, ["BR"]);
  assert.deepEqual(
    (await f.call("/api/public/journal/" + slug + "?lang=de")).json().geography,
    edition.geography,
  );
  assert.equal(
    (await f.call(url + "/map", "POST", { requestKey: "macro-map" }))
      .statusCode,
    400,
  );
  assert.equal(
    (await f.call("/api/public/journal/" + slug + "/fork", "POST", {}))
      .statusCode,
    400,
  );
  const scenarios = await f.call("/api/scenarios");
  assert.equal(scenarios.statusCode, 200, scenarios.body);
  assert.deepEqual(scenarios.json().sets, []);
  const saved = await f.call(url, "PUT", {
    ...draft,
    geography: { regions: ["europe"], countries: ["DE"] },
  });
  assert.equal(saved.statusCode, 200, saved.body);
  assert.deepEqual(
    (await f.call("/api/public/journal/" + slug)).json().geography,
    edition.geography,
  );
  const conflicting = await f.call(url, "PUT", {
    ...draft,
    geography: { regions: ["asia"], countries: [] },
  });
  assert.equal(conflicting.statusCode, 409, conflicting.body);
  assert.deepEqual((await f.call(url)).json().geography.countries, ["DE"]);
  await publish(f, url, saved.json().revision);
  assert.deepEqual(
    (await f.call("/api/public/journal/" + slug)).json().geography.countries,
    ["DE"],
  );
  assert.deepEqual(
    (await f.call("/api/public/journal/" + slug + "?v=1")).json().geography,
    edition.geography,
  );
});

test("geography validation and coverage transitions preserve existing asset draft rules", async (t) => {
  const f = await fixture(t);
  const invalid = await f.call("/api/journal", "POST", {
    ...macro,
    geography: { regions: ["imaginary"], countries: [] },
  });
  assert.equal(invalid.statusCode, 400, invalid.body);
  const missingAsset = await f.call("/api/journal", "POST", {
    title: "An unfinished asset article",
  });
  assert.equal(missingAsset.statusCode, 400, missingAsset.body);
  const url = await create(f, {
    ...macro,
    coverage: "asset",
    symbol: "INTC",
    assets: undefined,
    geography: null,
  });
  const draft = (await f.call(url)).json();
  assert.equal(draft.coverage, "asset");
  assert.equal(draft.assets[0].symbol, "INTC");
  assert.equal(draft.geography, null);
  assert.ok(draft.resolvedGeography.countries.includes("US"));
  assert.ok(draft.resolvedGeography.countries.includes("BR"));
  const unsafe = await f.call(url, "PUT", { ...draft, coverage: "macro" });
  assert.equal(unsafe.statusCode, 400, unsafe.body);
  const saved = await f.call(url, "PUT", {
    ...draft,
    coverage: "macro",
    symbol: "",
    assets: [],
    branches: [],
    geography: { regions: [], countries: [] },
  });
  assert.equal(saved.statusCode, 200, saved.body);
  assert.deepEqual(saved.json().resolvedGeography, {
    regions: [],
    countries: [],
  });
  assert.deepEqual(saved.json().assets, []);
  const countryOnly = await f.call(url, "PUT", {
    ...saved.json(),
    geography: { regions: [], countries: ["BR"] },
  });
  assert.equal(countryOnly.statusCode, 200, countryOnly.body);
  assert.deepEqual(countryOnly.json().geography.regions, []);
  assert.deepEqual(countryOnly.json().resolvedGeography.regions, [
    "central-south-america",
  ]);
  const removedCountry = await f.call(url, "PUT", {
    ...countryOnly.json(),
    geography: { ...countryOnly.json().geography, countries: [] },
  });
  assert.equal(removedCountry.statusCode, 200, removedCountry.body);
  assert.deepEqual(removedCountry.json().resolvedGeography, {
    regions: [],
    countries: [],
  });
});

test("reviewed geographic backfill matches exact editions, preserves overrides and replays safely", async (t) => {
  const f = await fixture(t);
  const url = await create(f, {
    ...macro,
    coverage: "asset",
    symbol: "AAOI",
    assets: undefined,
  });
  const draft = (await f.call(url)).json();
  await publish(f, url, draft.revision);
  const savedDraft = (await f.call(url)).json();
  const edition = f.db
    .prepare("SELECT * FROM article_revisions WHERE article_id=?")
    .get(draft.id);
  f.db
    .prepare("DELETE FROM journal_edition_geography WHERE id=?")
    .run(edition.id);
  const target = {
    slug: draft.slug,
    revision: edition.revision,
    symbol: edition.symbol,
    bodySHA256: createHash("sha256").update(edition.body).digest("hex"),
    countries: ["CN", "TW", "US"],
  };
  const install = (changes = {}) =>
    installReviewedJournalGeography(f.db, [{ ...target, ...changes }]);
  const geography = () =>
    f.db
      .prepare("SELECT geography FROM journal_edition_geography WHERE id=?")
      .get(edition.id);
  for (const change of [
    { symbol: "NVDA" },
    { revision: 99 },
    { slug: "different-article" },
    { bodySHA256: "wrong-manuscript" },
  ]) {
    install(change);
    assert.equal(geography(), undefined);
  }
  install();
  const first = geography();
  assert.deepEqual(JSON.parse(first.geography), {
    regions: ["north-america", "asia"],
    countries: ["CN", "TW", "US"],
  });
  install();
  assert.deepEqual(geography(), first);
  assert.deepEqual(
    f.db.prepare("SELECT * FROM article_revisions WHERE id=?").get(edition.id),
    edition,
  );
  assert.deepEqual((await f.call(url)).json(), savedDraft);
  const manual = JSON.stringify({ regions: [], countries: [] });
  f.db
    .prepare("UPDATE journal_edition_geography SET geography=? WHERE id=?")
    .run(manual, edition.id);
  install();
  assert.equal(geography().geography, manual);
});

test("automatic authoring geography follows both current manuscripts through preview, save and publication", async (t) => {
  const f = await fixture(t);
  const germanBody =
    "Die deutsche Wirtschaft wächst nach der Zinssenkung wieder. Deutschlands Regierung plant weitere Investitionen und verändert damit den wirtschaftlichen Ausblick für Unternehmen.";
  const englishBody =
    "Brazil’s central bank cut interest rates after inflation slowed. The policy decision changes borrowing costs and the economic outlook for households.";
  const url = await create(f, {
    ...macro,
    title: "",
    body: "",
    geography: null,
    translations: {
      de: {
        ...macro.translations.de,
        title: "Der nächste Beschluss",
        body: germanBody,
      },
    },
  });
  const initial = (await f.call(url)).json();
  assert.deepEqual(initial.resolvedGeography, {
    regions: ["europe"],
    countries: ["DE"],
  });
  assert.deepEqual(
    (await f.call("/api/journal")).json().articles[0].resolvedGeography,
    initial.resolvedGeography,
  );
  const manual = await f.call(url, "PUT", {
    ...initial,
    geography: { regions: [], countries: ["CN"] },
  });
  assert.equal(manual.statusCode, 200, manual.body);
  const edited = {
    ...manual.json(),
    title: "The next policy decision",
    body: englishBody,
    geography: null,
  };
  for (const lang of ["en", "de"]) {
    const preview = await f.call(url + "/preview", "POST", { ...edited, lang });
    assert.equal(preview.statusCode, 200, preview.body);
    const coverage = /<nav[^>]*journal-story-geography[\s\S]*?<\/nav>/.exec(
      preview.json().html,
    )?.[0];
    assert.match(coverage, /country=BR/);
    assert.match(coverage, /country=DE/);
    assert.doesNotMatch(coverage, /country=CN/);
  }
  const saved = await f.call(url, "PUT", edited);
  assert.equal(saved.statusCode, 200, saved.body);
  assert.deepEqual(saved.json().resolvedGeography, {
    regions: ["central-south-america", "europe"],
    countries: ["BR", "DE"],
  });
  assert.equal(saved.json().geography, null);
  const publishedURL = await publish(f, url, saved.json().revision);
  const slug = publishedURL.split("/").at(-1);
  const edition = (await f.call("/api/public/journal/" + slug)).json();
  assert.deepEqual(edition.geography, saved.json().resolvedGeography);
  assert.deepEqual(
    (await f.call("/api/public/journal/" + slug + "?lang=de")).json().geography,
    edition.geography,
  );
  const cleared = await f.call(url, "PUT", {
    ...saved.json(),
    geography: { regions: [], countries: [] },
  });
  assert.equal(cleared.statusCode, 200, cleared.body);
  assert.deepEqual(cleared.json().resolvedGeography, {
    regions: [],
    countries: [],
  });
  assert.deepEqual(
    (await f.call("/api/public/journal/" + slug)).json().geography,
    edition.geography,
  );
});
