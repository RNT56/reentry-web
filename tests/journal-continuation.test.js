import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../server/store.js";
import { migratePlatform } from "../server/platform/schema.js";
import { createJournalArchive } from "../server/journal/archive.js";
import { publicDocument } from "../server/journal/public.js";

function publicationFixture(t) {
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
  const cards = [];
  for (let i = 0; i < 15; i++) {
    const slug = "essay-" + i;
    const publishedAt = Date.UTC(2026, 11, 3) - i * 86400000;
    const card = {
      slug,
      symbol: "INTC",
      title: "Essay " + i,
      body: "Published operating evidence for the current edition.",
      author: "RNT",
      revision: 1,
      currentRevision: 1,
      publishedAt,
      language: "en",
      assets: [{ symbol: "INTC" }],
      categories: [],
      scenario: { branches: [], observations: [] },
      sources: [],
      editions: [{ revision: 1, published_at: publishedAt }],
    };
    cards.push(card);
    db.prepare(
      "INSERT INTO articles(id,user_id,slug,symbol,title,body,published_revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
    ).run(
      slug,
      "author",
      slug,
      card.symbol,
      card.title,
      card.body,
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
      card.author,
      card.symbol,
      card.title,
      card.body,
      "[]",
      "[]",
      "map",
      publishedAt,
    );
    if (i !== 1)
      db.prepare("INSERT INTO journal_edition_translations VALUES(?,?)").run(
        slug,
        JSON.stringify({
          de: {
            title: "Analyse " + i,
            body: "Veröffentlichte operative Belege für diese Ausgabe.",
            branches: [],
            sources: [],
          },
        }),
      );
  }
  return { db, cards, archive: createJournalArchive(db) };
}

test("chronological continuation follows current publications across pages and language gaps", (t) => {
  const { db, cards, archive } = publicationFixture(t);
  assert.equal(archive.readingPosition(cards[0]).earlier.slug, "essay-1");
  assert.equal(archive.readingPosition(cards[11]).earlier.slug, "essay-12");
  assert.equal(archive.readingPosition(cards[14]).earlier, undefined);
  assert.equal(
    archive.readingPosition({ ...cards[0], revision: 0 }).earlier,
    undefined,
  );
  assert.equal(
    archive.readingPosition({ ...cards[0], slug: "private-draft" }).earlier,
    undefined,
  );
  assert.equal(
    archive.readingPosition({ ...cards[0], language: "de" }).earlier.slug,
    "essay-2",
  );
  assert.equal(archive.readingPosition(cards[11]).archivePage, 1);
  assert.equal(archive.readingPosition(cards[12]).archivePage, 2);
  assert.equal(
    archive.readingPosition({ ...cards[12], revision: 0 }).archivePage,
    2,
  );
  assert.equal(
    archive.readingPosition({ ...cards[12], language: "de" }).archivePage,
    1,
  );
  db.prepare("UPDATE articles SET published_revision=NULL WHERE slug=?").run(
    "essay-1",
  );
  assert.equal(archive.readingPosition(cards[0]).earlier.slug, "essay-2");
  assert.equal(archive.readingPosition(cards[12]).archivePage, 1);
});

test("direct and language-only readers continue chronologically while filtered readers retain related stories", (t) => {
  const { cards } = publicationFixture(t);
  const article = cards[0],
    earlier = cards[1],
    other = cards[2];
  const base = {
    article,
    earlier,
    authorName: "RNT",
    related: [earlier, other],
  };
  const direct = publicDocument(base);
  assert.match(direct, /class="journal-continuation"/);
  assert.match(direct, /Earlier in the Journal/);
  assert.equal(
    (direct.match(/href="\/journal\/essay-1(?:\?[^"]*)?"/g) || []).length,
    1,
  );
  for (const returnTo of [
    "/journal?lang=de#edition-essay-0",
    "/journal#edition-essay-0",
    "/journal?page=2&lang=de#edition-essay-0",
  ])
    assert.match(
      publicDocument({ ...base, returnTo }),
      /class="journal-continuation"/,
    );
  for (const returnTo of [
    "/journal?q=earnings",
    "/journal?sort=oldest",
    "#/journal",
    "https://elsewhere.test/journal",
  ]) {
    const html = publicDocument({ ...base, returnTo });
    assert.doesNotMatch(html, /class="journal-continuation"/);
    assert.match(html, /href="\/journal\/essay-1/);
  }
  assert.doesNotMatch(
    publicDocument({ ...base, preview: true }),
    /class="journal-continuation"/,
  );
  assert.doesNotMatch(
    publicDocument({ ...base, earlier: undefined }),
    /class="journal-continuation"/,
  );
});

test("direct late-archive and historical articles return to their actual public archive page", (t) => {
  const { cards, archive } = publicationFixture(t);
  for (const article of [cards[12], { ...cards[12], revision: 0 }]) {
    const html = publicDocument({
      article,
      authorName: "RNT",
      ...archive.readingPosition(article),
    });
    assert.match(
      html,
      /data-back-to-journal href="\/journal\?page=2#edition-essay-12"/,
    );
  }
  const german = { ...cards[14], language: "de" };
  const html = publicDocument({
    article: german,
    authorName: "RNT",
    ...archive.readingPosition(german),
  });
  assert.match(
    html,
    /data-back-to-journal href="\/journal\?page=2&amp;lang=de#edition-essay-14"/,
  );
});
