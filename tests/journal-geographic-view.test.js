import { test } from "node:test";
import assert from "node:assert/strict";
import {
  archiveURL,
  archiveView,
  assetReadingLinks,
  journalReturnURL,
  relatedReading,
} from "../src/features/journal/archive-view.js";
import { editionList } from "../src/features/journal/edition-list.js";

const macro = {
  slug: "european-outlook",
  title: "Europe’s economic outlook",
  symbol: "",
  assets: [],
  geography: { regions: ["europe"], countries: ["DE"] },
  categories: ["macro"],
  minutes: 8,
  revision: 1,
  publishedAt: Date.UTC(2026, 11, 3),
};

test("geographic filters remain in form submissions, pagination and edition return links", () => {
  const filters = {
    q: "growth",
    region: "europe",
    country: "DE",
    category: "macro",
    sort: "region",
    portfolio: true,
    lang: "de",
    page: 2,
  };
  const archive = archiveView(
    {
      articles: [macro],
      total: 14,
      pages: 2,
      filters,
      regionFacets: { europe: 14 },
      countryFacets: { DE: 14 },
    },
    { signedIn: true, workspace: true },
  );
  assert.match(archive, /name="region" value="europe"/);
  assert.match(archive, /name="country" value="DE"/);
  // Live results defer changing the native country menu while it has focus.
  assert.match(archive, /<select[^>]*id="journal-country"[^>]*data-native/);
  assert.match(archive, /value="DE" selected>Deutschland \(14\)/);
  assert.match(archive, /value="region" selected>Region A–Z/);
  assert.match(archive, /<h2>Artikel nach Region<\/h2>/);
  assert.match(archive, /Europa · Deutschland/);
  assert.match(archive, /Europa/);
  assert.match(archive, /Alle Regionen/);
  assert.match(archive, /Land oder Gebiet/);
  // The card's URL carries the selected geography back into the workspace.
  const cardHref = /class="journal-entry-row[^"]*" href="([^"]+)"/.exec(
    archive,
  )[1];
  const destination = new URL(
    cardHref.replaceAll("&amp;", "&"),
    "https://example.com",
  );
  const from = destination.searchParams.get("from");
  assert.match(from, /region=europe&country=DE/);
  assert.match(from, /page=2/);
  assert.match(from, /entry=european-outlook/);
  assert.equal(
    journalReturnURL(from, "en"),
    "/" + archiveURL({ ...filters, lang: "en", entry: macro.slug }, true),
  );
});

test("switching region resets country while retaining the other selected filters", () => {
  const html = archiveView({
    articles: [],
    total: 0,
    filters: {
      q: "growth",
      region: "europe",
      country: "DE",
      category: "macro",
      sort: "oldest",
    },
  });
  const link = /<a href="([^"]*region=asia[^"]*)"/.exec(html)[1];
  const query = new URL(link.replaceAll("&amp;", "&"), "https://example.com")
    .searchParams;
  assert.equal(query.get("q"), "growth");
  assert.equal(query.get("category"), "macro");
  assert.equal(query.get("sort"), "oldest");
  assert.equal(query.has("country"), false);
});

test("macro editions show geographic context without empty asset logos or workspace actions", () => {
  const html = editionList([macro, { ...macro, slug: "older" }], "RNT", {
    signedIn: true,
  });
  assert.match(html, /edition-geography/);
  assert.match(html, /Germany/);
  assert.match(html, /Economy &amp; policy/);
  assert.doesNotMatch(
    html,
    /journal-entry-actions|journal-linked-asset|logos\/symbol|class="edition-assets"|undefined/,
  );
  assert.equal(assetReadingLinks(macro), "");
  const related = relatedReading([macro]);
  assert.match(related, /<small>8 min read<\/small>/);
  assert.doesNotMatch(related, /<small> ·|undefined/);
});
