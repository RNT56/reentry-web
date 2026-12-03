import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../server/store.js";
import { migratePlatform } from "../server/platform/schema.js";
import {
  archiveFilters,
  createJournalArchive,
  saveTopics,
} from "../server/journal/archive.js";
import {
  saveGeography,
  validateGeography,
} from "../server/journal/geography.js";
import { journalRegionsFor } from "../src/domain/journal-geography.js";
import { archiveView } from "../src/features/journal/archive-view.js";

function fixture(t) {
  const db = openStore(":memory:");
  migratePlatform(db);
  t.after(() => db.close());
  db.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(
    "author",
    "author",
    "test",
    "test",
    1,
  );
  db.prepare(
    "INSERT INTO scenario_sets(id,user_id,symbol,title,branches,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
  ).run("map", "author", "INTC", "Fixture", "[]", 1, 1);
  let sequence = 0;
  function publish(
    slug,
    {
      geography,
      symbol = "",
      category = "macro",
      title = "Economic outlook",
      body = "Demand, output and financing conditions.",
      translatedTitle = "Wirtschaftsausblick",
    } = {},
  ) {
    const publishedAt = 1700000000000 + sequence++ * 86400000;
    db.prepare(
      "INSERT INTO articles(id,user_id,slug,symbol,title,body,published_revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
    ).run(
      slug,
      "author",
      slug,
      symbol,
      title,
      body,
      1,
      publishedAt,
      publishedAt,
    );
    db.prepare(
      "INSERT INTO article_revisions(id,article_id,revision,author,symbol,title,body,branches,sources,set_id,published_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      slug,
      slug,
      1,
      "RNT",
      symbol,
      title,
      body,
      "[]",
      "[]",
      "map",
      publishedAt,
    );
    db.prepare("INSERT INTO journal_edition_translations VALUES(?,?)").run(
      slug,
      JSON.stringify({
        de: {
          title: translatedTitle,
          body: "Nachfrage, Produktion und Finanzierung im wirtschaftlichen Überblick.",
          branches: [],
          sources: [],
        },
      }),
    );
    saveTopics(db, slug, [category], true);
    if (geography !== undefined)
      saveGeography(db, slug, validateGeography(geography), true);
    return slug;
  }
  const archive = createJournalArchive(db);
  const search = (query = {}, options) =>
    archive.search(archiveFilters(query), options);
  return { db, publish, archive, search };
}

const places = {
  us: { countries: ["US"], regions: [] },
  cn: { countries: ["CN"], regions: [] },
  de: { countries: ["DE"], regions: [] },
  mx: { countries: ["MX"], regions: [] },
  za: { countries: ["ZA"], regions: [] },
  au: { countries: ["AU"], regions: [] },
  world: { countries: [], regions: ["global"] },
};

test("archive geographic filters accept exact stable identifiers and reject malformed selections", () => {
  const filters = archiveFilters({
    region: "europe",
    country: "de",
    sort: "region",
  });
  assert.equal(filters.region, "europe");
  assert.equal(filters.country, "DE");
  assert.equal(filters.sort, "region");
  for (const query of [
    { region: "euro" },
    { region: ["europe"] },
    { country: "Germany" },
    { country: ["DE"] },
    { country: "ZZ" },
    { sort: "country" },
  ])
    assert.throws(() => archiveFilters(query));
});

test("regional economies and asset research share country and region discovery in both languages", (t) => {
  const { publish, search } = fixture(t);
  for (const [slug, geography] of Object.entries(places))
    publish(slug, { geography });
  publish("issuer", { symbol: "INTC", category: "semiconductors" });
  publish("trade", { geography: { regions: [], countries: ["US", "CN"] } });
  publish("unspecified", { geography: { regions: [], countries: [] } });
  for (const lang of ["en", "de"]) {
    assert.deepEqual(
      search({ lang, country: "CN" }).articles.map((a) => a.slug),
      ["trade", "cn"],
    );
    assert.deepEqual(
      search({ lang, region: "north-america" }).articles.map((a) => a.slug),
      ["trade", "issuer", "us"],
    );
    assert.deepEqual(
      search({ lang, region: "central-south-america" }).articles.map(
        (a) => a.slug,
      ),
      ["mx"],
    );
    assert.deepEqual(
      search({ lang, region: "global" }).articles.map((a) => a.slug),
      ["world"],
    );
    assert.ok(
      search({ lang, q: "USA" }).articles.some((a) => a.slug === "issuer"),
    );
    assert.ok(
      search({ lang, q: "Deutschland" }).articles.some((a) => a.slug === "de"),
    );
    assert.ok(
      search({ lang, q: "Europe" }).articles.some((a) => a.slug === "de"),
    );
    assert.ok(
      search({ lang, q: "Europa" }).articles.some((a) => a.slug === "de"),
    );
    assert.ok(
      search({ lang, q: "China" }).articles.some((a) => a.slug === "cn"),
    );
    const macro = search({ lang, country: "DE" }).articles[0];
    assert.equal(macro.symbol, "");
    assert.deepEqual(macro.assets, []);
    assert.deepEqual(macro.geography, {
      regions: ["europe"],
      countries: ["DE"],
    });
  }
});

test("geographic facets honor the other selections, asset constraints and holdings", (t) => {
  const { publish, search } = fixture(t);
  publish("de", { geography: places.de });
  publish("cn", { geography: places.cn });
  publish("trade", { geography: { regions: [], countries: ["DE", "CN"] } });
  publish("issuer", { symbol: "INTC", category: "semiconductors" });
  const europe = search({ region: "europe", category: "macro" });
  assert.equal(europe.total, 2);
  assert.deepEqual(europe.regionFacets, { europe: 2, asia: 2 });
  assert.deepEqual(europe.countryFacets, { DE: 2, CN: 1 });
  assert.equal(europe.countBeforeRegion, 3);
  assert.equal(europe.countBeforeCountry, 2);
  const country = search({ region: "europe", country: "DE" });
  assert.deepEqual(country.regionFacets, {
    europe: 2,
    asia: 2,
    "north-america": 1,
  });
  assert.deepEqual(country.countryFacets, { DE: 2, CN: 1 });
  assert.deepEqual(country.facets, { macro: 2 });
  assert.equal(
    search({ region: "asia", country: "DE" }).articles[0].slug,
    "trade",
  );
  assert.equal(search({ region: "africa", country: "DE" }).total, 0);
  assert.equal(
    search(
      { region: "north-america", portfolio: "1" },
      { holdings: new Set(["INTC"]) },
    ).articles[0].slug,
    "issuer",
  );
  assert.equal(
    search(
      { region: "europe", portfolio: "1" },
      { holdings: new Set(["INTC"]) },
    ).total,
    0,
  );
  assert.equal(search({ region: "europe", symbol: "INTC" }).total, 0);

  const selectedCountry = search({
    q: "Economic",
    category: "macro",
    country: "DE",
    region: "europe",
    sort: "oldest",
  });
  assert.equal(selectedCountry.countBeforeRegion, 3);
  assert.deepEqual(selectedCountry.regionFacets, { europe: 2, asia: 2 });
  for (const workspace of [false, true]) {
    const markup = archiveView(selectedCountry, { workspace });
    const regionLinks = markup
      .match(/<nav class="journal-regions"[^>]*>([\s\S]*?)<\/nav>/)[1]
      .matchAll(/<a href="([^"]*)"[^>]*>([^<]*) <small>(\d+)<\/small><\/a>/g);
    for (const [, escapedURL, label, count] of regionLinks) {
      const url = escapedURL.replaceAll("&amp;", "&");
      const query = Object.fromEntries(new URLSearchParams(url.split("?")[1]));
      assert.equal(query.q, "Economic");
      assert.equal(query.category, "macro");
      assert.equal(query.sort, "oldest");
      assert.equal(query.country, undefined);
      assert.equal(search(query).total, Number(count), label);
      if (label === "Asia")
        assert.equal(
          url,
          `${workspace ? "#/journal" : "/journal"}?q=Economic&category=macro&region=asia&sort=oldest`,
        );
    }
  }
});

test("geographic search spans later pages and publication geography stays independent of private drafts", (t) => {
  const { db, publish, search } = fixture(t);
  publish("europe", { geography: places.de });
  for (let i = 0; i < 13; i++) publish("company-" + i, { symbol: "INTC" });
  const first = search();
  assert.equal(first.pages, 2);
  assert.ok(!first.articles.some((a) => a.slug === "europe"));
  assert.equal(
    search({ region: "europe", q: "Europa" }).articles[0].slug,
    "europe",
  );
  saveGeography(db, "europe", validateGeography(places.cn));
  assert.equal(search({ country: "DE" }).articles[0].slug, "europe");
  assert.equal(search({ country: "CN" }).total, 0);
  db.prepare("UPDATE articles SET published_revision=NULL WHERE id=?").run(
    "europe",
  );
  assert.equal(search({ region: "europe" }).total, 0);
});

test("region sorting groups multiple geographies once and puts unassigned coverage last", (t) => {
  const { publish, search } = fixture(t);
  for (const [slug, geography] of Object.entries(places))
    publish(slug, { geography });
  publish("multi", {
    geography: { regions: ["europe", "asia"], countries: [] },
  });
  publish("multi-reversed", {
    geography: { regions: ["asia", "europe"], countries: [] },
  });
  publish("unassigned", { geography: { regions: [], countries: [] } });
  for (const lang of ["en", "de"]) {
    const data = search({ lang, sort: "region" });
    const names = journalRegionsFor(lang);
    const labeled = data.articles
      .slice(0, -1)
      .map(
        (a) =>
          a.geography.regions
            .map((r) => names[r])
            .sort((a, b) => a.localeCompare(b, lang))[0],
      );
    assert.deepEqual(
      labeled,
      labeled.toSorted((a, b) => a.localeCompare(b, lang)),
    );
    assert.equal(data.articles.at(-1).slug, "unassigned");
    assert.equal(new Set(data.articles.map((a) => a.slug)).size, data.total);
    const a = data.articles.findIndex((a) => a.slug === "multi");
    const b = data.articles.findIndex((a) => a.slug === "multi-reversed");
    assert.equal(b, a - 1);
  }
});
