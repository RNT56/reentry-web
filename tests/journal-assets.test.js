import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { openStore } from "../server/store.js";
import { migratePlatform } from "../server/platform/schema.js";
import { registerJournalRoutes } from "../server/journal/routes.js";
import { completeTranslation } from "../server/journal/translations.js";
import { createJournalArchive } from "../server/journal/archive.js";
import { assetContext } from "../server/intelligence/asset-context.js";
import { createAssetLookup } from "../src/features/intelligence/article-assets.js";

const intel = {
  symbol: "INTC",
  name: "Intel Corporation",
  exchange: "NASDAQ",
  assetType: "EQUITY",
};
const nvidia = {
  symbol: "NVDA",
  name: "NVIDIA Corporation",
  exchange: "NASDAQ",
  assetType: "EQUITY",
};
const german = {
  symbol: "NVD.DE",
  name: "NVIDIA Corporation",
  exchange: "XETRA",
  assetType: "EQUITY",
};
const body =
  "If delivery improves, the operating thesis becomes more credible.";
const branch = {
  title: "Delivery",
  condition: "Delivery improves",
  eventKey: "delivery",
  low: 20,
  high: 30,
  currency: "USD",
  horizonDays: 365,
  invalidation: "Repeated delays",
  passage: body,
};
async function fixture(t) {
  const db = openStore(":memory:");
  migratePlatform(db);
  for (const id of ["author", "other"])
    db.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(
      id,
      id,
      "test",
      "test",
      1,
    );
  const app = Fastify();
  await app.register(cookie);
  app.decorate("requireUser", async (req, reply) => {
    if (!req.headers.authorization)
      return reply.code(401).send({ error: "Sign in" });
    req.auth = {
      user_id: req.headers.authorization,
      username: req.headers.authorization,
    };
  });
  app.decorate("readSession", async (req) =>
    req.headers.authorization ? { user_id: req.headers.authorization } : null,
  );
  const mapped = [];
  const notified = [];
  registerJournalRoutes(app, {
    db,
    engine: {
      enqueue: (_u, data) => {
        mapped.push(data);
        return { id: "mapping" };
      },
    },
    isAuthor: () => true,
    authorName: "RNT",
    notifyPublicChange: (event) => {
      db.exec("BEGIN; ROLLBACK;");
      notified.push(event);
    },
  });
  await app.ready();
  const call = (url, method = "GET", payload, user = "author") =>
    app.inject({
      url,
      method,
      payload,
      headers: user ? { authorization: user } : {},
    });
  t.after(async () => {
    await app.close();
    db.close();
  });
  const create = async (assets = [intel, nvidia]) => {
    const r = await call("/api/journal", "POST", {
      symbol: assets[0].symbol,
      assets,
      title: "One thesis",
      body,
      translations: {
        de: {
          title: "Eine These",
          body: "Eine bessere Lieferung stärkt die operative These.",
        },
      },
    });
    assert.equal(r.statusCode, 200, r.body);
    return "/api/journal/" + r.json().id;
  };
  return { db, app, call, create, mapped, notified };
}

test("selected listings and metadata persist and stale saves cannot change asset associations", async (t) => {
  const f = await fixture(t),
    url = await f.create([german, intel]);
  let draft = (await f.call(url)).json();
  assert.equal(draft.symbol, "NVD.DE");
  assert.deepEqual(
    draft.assets.map((a) => [a.symbol, a.name, a.exchange]),
    [
      ["NVD.DE", german.name, "XETRA"],
      ["INTC", intel.name, "NASDAQ"],
    ],
  );
  const r = await f.call(url, "PUT", {
    ...draft,
    symbol: "INTC",
    assets: [intel, nvidia],
  });
  assert.equal(r.statusCode, 200, r.body);
  const stale = await f.call(url, "PUT", { ...draft, assets: [german] });
  assert.equal(stale.statusCode, 409);
  draft = (await f.call(url)).json();
  assert.deepEqual(
    draft.assets.map((a) => a.symbol),
    ["INTC", "NVDA"],
  );
  assert.equal(draft.revision, 2);
  await f.call(url + "/map", "POST", { requestKey: "test-map" });
  assert.equal(f.mapped[0].symbol, "INTC");
  assert.equal(
    f.db.prepare("SELECT name FROM research_assets WHERE symbol=?").get("INTC")
      .name,
    intel.name,
  );
  assert.equal((await f.call(url, "GET", undefined, "other")).statusCode, 404);
  assert.equal((await f.call(url, "GET", undefined, null)).statusCode, 401);
});

test("published asset links are immutable per edition and exact listing filters include related assets", async (t) => {
  const f = await fixture(t),
    url = await f.create();
  let draft = (await f.call(url)).json();
  draft = (
    await f.call(url, "PUT", {
      ...draft,
      branches: [branch],
      translations: {
        de: {
          title: "Eine These",
          body: "Eine bessere Lieferung stärkt die operative These.",
          branches: [
            {
              eventKey: branch.eventKey,
              title: "Lieferung",
              condition: "Die Lieferung verbessert sich",
              invalidation: "Wiederholte Verzögerungen",
              passage: "Eine bessere Lieferung stärkt die operative These.",
            },
          ],
        },
      },
    })
  ).json();
  const published = await f.call(url + "/publish", "POST", {
    revision: draft.revision,
    reviewed: true,
  });
  assert.equal(published.statusCode, 200, published.body);
  const publicUrl = "/api/public/journal/" + draft.slug;
  const saved = await f.call(url, "PUT", {
    ...draft,
    symbol: "NVD.DE",
    assets: [german],
  });
  assert.equal(saved.statusCode, 200, saved.body);
  const live = (await f.call(publicUrl)).json();
  assert.deepEqual(
    live.assets.map((a) => a.symbol),
    ["INTC", "NVDA"],
  );
  assert.equal(live.scenario.symbol, "INTC");
  assert.equal(
    (await f.call("/api/public/journal?symbol=NVDA")).json().articles.length,
    1,
  );
  assert.equal(
    (await f.call("/api/public/journal?symbol=NVD.DE")).json().articles.length,
    0,
  );
  assert.equal(assetContext(f.db, "other", "NVDA").journal.count, 1);
  assert.equal(assetContext(f.db, "other", "NVD.DE").journal.count, 0);
  assert.equal(
    assetContext(f.db, "other", "NVDA").scenarios.count,
    0,
    "Related tags must not create a price scenario for another asset",
  );
  await f.call(url + "/publish", "POST", {
    revision: saved.json().revision,
    reviewed: true,
  });
  assert.equal(
    (await f.call("/api/public/journal?symbol=NVDA")).json().articles.length,
    0,
  );
  assert.equal(assetContext(f.db, "other", "NVD.DE").journal.count, 1);
  assert.deepEqual(
    (await f.call(publicUrl + "?v=2")).json().assets.map((a) => a.symbol),
    ["INTC", "NVDA"],
  );
  const html = await f.call("/journal/" + draft.slug + "?v=2");
  assert.match(html.body, /NVIDIA Corporation/);
  await f.call(url + "/publication", "DELETE");
  assert.equal(assetContext(f.db, "other", "NVD.DE").journal.count, 0);
});

test("unsaved preview assets remain private and deleting a draft removes their associations", async (t) => {
  const f = await fixture(t),
    url = await f.create();
  const r = await f.call(url + "/preview", "POST", {
    symbol: "NVD.DE",
    assets: [german],
    body,
    title: "Preview",
  });
  assert.equal(r.statusCode, 200, r.body);
  assert.match(r.json().html, /NVD\.DE/);
  assert.deepEqual(
    (await f.call(url)).json().assets.map((a) => a.symbol),
    ["INTC", "NVDA"],
  );
  assert.equal(assetContext(f.db, "other", "NVD.DE").journal.count, 0);
  assert.equal((await f.call(url, "DELETE", { revision: 1 })).statusCode, 200);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM article_assets").get().n,
    0,
  );
});

test("asset input rejects duplicate, mismatched, unbounded or malformed associations atomically", async (t) => {
  const f = await fixture(t),
    url = await f.create();
  const draft = (await f.call(url)).json();
  for (const assets of [
    [],
    [nvidia],
    [intel, intel],
    Array(9).fill(intel),
    [{ ...intel, symbol: "bad symbol" }],
    [{ ...intel, isin: "invalid" }],
  ]) {
    const r = await f.call(url, "PUT", { ...draft, assets });
    assert.equal(r.statusCode, 400, r.body);
  }
  assert.equal((await f.call(url)).json().revision, 1);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM article_assets").get().n,
    2,
  );
});

test("additive asset migration leaves existing articles and editions unchanged", async (t) => {
  const f = await fixture(t);
  f.db.exec(
    `DROP TABLE ai_model_catalogs;
     ALTER TABLE ai_preferences DROP COLUMN model_catalogued;
     DROP TABLE article_revision_media;
     DROP TABLE journal_media;
     DROP TABLE ai_media_preferences;
     DROP TABLE article_revision_assets;
     DROP TABLE article_assets;
     UPDATE module_migrations SET version=8 WHERE module='intelligence';`,
  );
  f.db
    .prepare(
      "INSERT INTO articles(id,user_id,slug,symbol,title,body,created_at,updated_at) VALUES('legacy','author','legacy','INTC','Legacy',?,1,1)",
    )
    .run(body);
  const before = f.db.prepare("SELECT * FROM articles").all();
  migratePlatform(f.db);
  migratePlatform(f.db);
  assert.deepEqual(f.db.prepare("SELECT * FROM articles").all(), before);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM article_assets").get().n,
    0,
  );
  assert.equal(
    (await f.call("/api/journal/legacy")).json().assets[0].symbol,
    "INTC",
  );
});

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
test("autocomplete aborts superseded searches and ignores late results or destroyed views", async () => {
  const pending = [],
    results = [],
    statuses = [];
  const lookup = createAssetLookup({
    delay: 0,
    onResults: (r) => results.push(r),
    onStatus: (s) => statuses.push(s),
    search: (query, signal) =>
      new Promise((resolve) => pending.push({ query, signal, resolve })),
  });
  lookup.query("intel");
  await tick();
  lookup.query("nvidia");
  await tick();
  assert.ok(pending[0].signal.aborted);
  pending[1].resolve({ results: [nvidia, german] });
  await tick();
  assert.deepEqual(
    results.at(-1).map((a) => a.symbol),
    ["NVDA", "NVD.DE"],
  );
  pending[0].resolve({ results: [intel] });
  await tick();
  assert.deepEqual(
    results.at(-1).map((a) => a.symbol),
    ["NVDA", "NVD.DE"],
  );
  lookup.query("asml");
  await tick();
  lookup.cancel();
  const count = results.length;
  pending[2].resolve({ results: [{ symbol: "ASML.AS", name: "ASML" }] });
  await tick();
  assert.equal(results.length, count);
  assert.ok(pending[2].signal.aborted);
});

test("discovery follows the published edition through draft edits, new editions and withdrawal", async (t) => {
  const f = await fixture(t),
    path = await f.create(),
    draft = (await f.call(path)).json();
  const slug = draft.slug,
    article = "/journal/" + slug,
    md = article + "/markdown";
  const indexes = ["/sitemap.xml", "/llms.txt", "/journal/feed.xml"];
  const read = (p) => f.call(p, "GET", undefined, null);
  for (const p of indexes) assert.ok(!(await read(p)).body.includes(slug));
  assert.equal((await read(md)).statusCode, 404);
  assert.equal(
    (await f.call(path + "/publish", "POST", { revision: 1, reviewed: true }))
      .statusCode,
    200,
  );
  const updated = (
    await f.call(path, "PUT", {
      ...draft,
      title: "Revised public title",
      body: "A later body with revised analysis.",
    })
  ).json();
  for (const p of indexes) {
    const r = await read(p);
    assert.equal(r.statusCode, 200);
    assert.ok(r.body.includes(slug));
    assert.ok(!r.body.includes(updated.title));
  }
  assert.ok((await read(md)).body.includes(draft.body));
  assert.equal(
    (
      await f.call(path + "/publish", "POST", {
        revision: updated.revision,
        reviewed: true,
      })
    ).statusCode,
    200,
  );
  assert.ok((await read(md)).body.includes(updated.body));
  const historical = await read(article + "?v=1");
  assert.ok(historical.body.includes('content="noindex,follow"'));
  assert.ok((await read(md + "?v=1")).body.includes(draft.body));
  const current = (await read(article)).body;
  const graph = JSON.parse(
    current.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1],
  );
  assert.equal(graph.headline, updated.title);
  assert.equal(graph.url, "http://localhost:4173" + article);
  assert.equal((await f.call(path + "/publication", "DELETE")).statusCode, 200);
  for (const p of indexes) assert.ok(!(await read(p)).body.includes(slug));
  assert.equal((await read(md + "?v=1")).statusCode, 404);
});

test("discovery exposes only published complete language editions and machine text ignores cookies", async (t) => {
  const f = await fixture(t);
  const path = await f.create();
  const draft = (await f.call(path)).json();
  assert.equal(
    (
      await f.call(path + "/publish", "POST", {
        revision: draft.revision,
        reviewed: true,
      })
    ).statusCode,
    200,
  );
  const article = "/journal/" + draft.slug;
  const germanURL = "http://localhost:4173" + article + "?lang=de";
  const sitemap = (await f.call("/sitemap.xml")).body;
  assert.ok(sitemap.includes("<loc>" + germanURL + "</loc>"));
  assert.ok(sitemap.includes('hreflang="de" href="' + germanURL + '"'));
  const englishFeed = await f.app.inject({
    url: "/journal/feed.xml",
    headers: { cookie: "reentry-journal-language=de" },
  });
  assert.equal(englishFeed.headers["content-language"], "en");
  assert.ok(
    englishFeed.body.includes("<description>" + body + "</description>"),
  );
  assert.match(englishFeed.body, /atom:link[^>]+rel="self"/);
  const germanFeed = await f.call("/journal/feed.xml?lang=de");
  assert.match(germanFeed.body, /<title>Eine These<\/title>/);
  assert.ok(germanFeed.body.includes(germanURL));
  const markdown = await f.app.inject({
    url: article + "/markdown",
    headers: { cookie: "reentry-journal-language=de" },
  });
  assert.equal(markdown.headers["content-language"], "en");
  assert.ok(markdown.body.includes(body));
  f.db.prepare("DELETE FROM journal_edition_translations").run();
  assert.ok(!(await f.call("/sitemap.xml")).body.includes(germanURL));
  assert.doesNotMatch(
    (await f.call("/journal/feed.xml?lang=de")).body,
    /<item>/,
  );
  assert.ok(
    !(await f.call("/llms.txt")).body.includes(article + "/markdown?lang=de"),
  );
});

test("discovery reuses cached edition projections and follows translation backfills", async (t) => {
  const f = await fixture(t);
  const path = await f.create();
  const draft = (await f.call(path)).json();
  await f.call(path + "/publish", "POST", {
    revision: draft.revision,
    reviewed: true,
  });
  const translation = f.db
    .prepare("SELECT * FROM journal_edition_translations")
    .get();
  f.db.prepare("DELETE FROM journal_edition_translations").run();
  let bodyReads = 0;
  const tracked = {
    prepare(sql) {
      const statement = f.db.prepare(sql);
      if (sql === "SELECT * FROM article_revisions WHERE id=?")
        return {
          get(...params) {
            bodyReads++;
            return statement.get(...params);
          },
        };
      return statement;
    },
  };
  const archive = createJournalArchive(tracked);
  const original = archive.cards("en")[0];
  assert.equal(archive.cards("de").length, 0);
  assert.equal(archive.cards("en")[0], original);
  assert.equal(bodyReads, 1);
  f.db
    .prepare("INSERT INTO journal_edition_translations VALUES(?,?)")
    .run(translation.id, translation.content);
  const english = archive.cards("en")[0];
  const german = archive.cards("de")[0];
  assert.deepEqual(english.availableLanguages, ["en", "de"]);
  assert.equal(german.title, "Eine These");
  const afterBackfill = bodyReads;
  assert.equal(archive.cards("en")[0], english);
  assert.equal(archive.cards("de")[0], german);
  assert.equal(bodyReads, afterBackfill);
  const sitemap = (await f.call("/sitemap.xml")).body;
  const germanEntry = sitemap.match(
    new RegExp(
      "<url><loc>http://localhost:4173/journal/" +
        draft.slug +
        "\\?lang=de</loc>([^]*?)</url>",
    ),
  );
  assert.ok(germanEntry);
  assert.doesNotMatch(germanEntry[1], /<lastmod>/);
  await f.call(path + "/publication", "DELETE");
  assert.equal(archive.cards("en").length, 0);
  assert.equal(archive.cards("de").length, 0);
});

test("sitemap pagination and language alternates resolve to existing collection pages", async (t) => {
  const f = await fixture(t);
  let legacy;
  for (let index = 0; index < 13; index++) {
    const path = await f.create();
    const draft = (await f.call(path)).json();
    const saved = (
      await f.call(path, "PUT", { ...draft, categories: ["capital"] })
    ).json();
    assert.equal(
      (
        await f.call(path + "/publish", "POST", {
          revision: saved.revision,
          reviewed: true,
        })
      ).statusCode,
      200,
    );
    legacy = saved;
  }
  f.db
    .prepare(
      "DELETE FROM journal_edition_translations WHERE id IN (SELECT id FROM article_revisions WHERE article_id=?)",
    )
    .run(legacy.id);
  const sitemap = (await f.call("/sitemap.xml")).body;
  const locations = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) =>
    match[1].replaceAll("&amp;", "&"),
  );
  assert.ok(locations.includes("http://localhost:4173/journal?page=2"));
  assert.ok(
    locations.includes("http://localhost:4173/journal?category=capital&page=2"),
  );
  assert.ok(
    !locations.includes("http://localhost:4173/journal?page=2&lang=de"),
  );
  assert.ok(
    !locations.includes(
      "http://localhost:4173/journal?category=capital&page=2&lang=de",
    ),
  );
  const page = await f.call(
    "/journal?category=capital&page=2",
    "GET",
    undefined,
    null,
  );
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /hreflang="en"/);
  assert.doesNotMatch(page.body, /hreflang="de"/);
  assert.equal(
    (await f.call("/journal?category=capital&page=2&lang=de")).statusCode,
    404,
  );
  const translatedPage = await f.call(
    "/journal?category=capital&lang=de",
    "GET",
    undefined,
    null,
  );
  assert.match(translatedPage.body, /hreflang="en"/);
  assert.match(translatedPage.body, /hreflang="de"/);
  await f.call("/api/journal/" + legacy.id + "/publication", "DELETE");
  const withdrawn = (await f.call("/sitemap.xml")).body;
  assert.doesNotMatch(withdrawn, /<loc>[^<]*page=2/);
});

test("Journal search ranks visible editions, snapshots editorial categories and refreshes after withdrawal", async (t) => {
  const f = await fixture(t);
  const publish = async (title, prose, categories) => {
    const url = await f.create();
    const draft = (await f.call(url)).json();
    const saved = await f.call(url, "PUT", {
      ...draft,
      title,
      body: prose,
      categories,
    });
    assert.equal(saved.statusCode, 200, saved.body);
    const r = await f.call(url + "/publish", "POST", {
      revision: saved.json().revision,
      reviewed: true,
    });
    assert.equal(r.statusCode, 200, r.body);
    return { url, draft: saved.json() };
  };
  const header = await publish(
    "Factory yields",
    "Cash collection is steady across the quarter.",
    ["capital"],
  );
  const bodyHit = await publish(
    "Margin update",
    "Gross margin depends on factory yields and customer mix.",
    ["semiconductors"],
  );
  const query = async (q) => (await f.call("/api/public/journal?" + q)).json();
  const results = await query("q=factory+yield");
  assert.deepEqual(
    results.articles.map((a) => a.slug),
    [header.draft.slug, bodyHit.draft.slug],
  );
  assert.equal(results.facets.capital, 1);
  assert.equal((await query("q=corporation&category=capital")).total, 1);
  assert.equal((await query("q=made-up-name")).total, 0);
  assert.equal((await query("q=customer&category=semiconductors")).total, 1);
  await f.call(header.url, "PUT", {
    ...header.draft,
    title: "Unreleased",
    body: "Hidden lexicon",
    categories: ["macro"],
  });
  assert.equal((await query("q=lexicon")).total, 0);
  assert.equal((await query("category=macro")).total, 0);
  assert.equal((await query("category=capital")).total, 1);
  assert.equal((await f.call("/journal?category=bad")).statusCode, 400);
  const categoryPage = await f.call("/journal?category=capital");
  assert.match(
    categoryPage.body,
    /rel="canonical" href="http:\/\/localhost:4173\/journal\?category=capital"/,
  );
  assert.match(categoryPage.body, /content="index,follow/);
  assert.match(categoryPage.body, /<h1>Capital allocation<\/h1>/);
  assert.match(
    (await f.call("/sitemap.xml")).body,
    /journal\?category=capital/,
  );
  const html = await f.call("/journal?q=factory&category=capital");
  assert.match(html.body, /name="robots" content="noindex/);
  assert.match(html.body, /aria-label="Journal categories"/);
  assert.doesNotMatch(html.body, /Margin update/);
  await f.call(header.url + "/publication", "DELETE");
  assert.equal((await query("q=factory")).total, 1);
  assert.equal((await query("category=capital")).total, 0);
});

test("Journal holdings are account-scoped, match related listings and exclude demo positions", async (t) => {
  const f = await fixture(t);
  const url = await f.create([intel, { ...nvidia, isin: "US67066G1040" }]),
    draft = (await f.call(url)).json();
  const r = await f.call(url + "/publish", "POST", {
    revision: draft.revision,
    reviewed: true,
  });
  assert.equal(r.statusCode, 200, r.body);
  const save = f.db.prepare(
    "INSERT OR REPLACE INTO portfolios(user_id,data,revision) VALUES(?,?,1)",
  );
  save.run(
    "author",
    JSON.stringify({ holdings: [{ symbol: "nvda" }, { symbol: "NVDA" }] }),
  );
  save.run(
    "other",
    JSON.stringify({
      holdings: [{ symbol: "NVD.DE" }, { symbol: "INTC", demo: true }],
    }),
  );
  const privateURL = "/api/journal-reader/archive?portfolio=1";
  assert.equal((await f.call(privateURL)).json().total, 1);
  assert.equal(
    (await f.call(privateURL, "GET", undefined, "other")).json().total,
    0,
  );
  assert.equal(
    (await f.call(privateURL, "GET", undefined, null)).statusCode,
    401,
  );
  assert.equal(
    (await f.call("/api/public/journal?portfolio=1")).json().total,
    0,
  );
  save.run(
    "other",
    JSON.stringify({ holdings: [{ symbol: "NVD.DE", isin: "US67066G1040" }] }),
  );
  assert.equal(
    (await f.call(privateURL, "GET", undefined, "other")).json().total,
    1,
  );
  const signed = await f.call("/journal/" + draft.slug);
  assert.match(signed.body, /NVDA chart/);
  assert.match(signed.body, /symbol=INTC&amp;view=evidence/);
  assert.match(signed.headers["cache-control"], /private, no-store/);
  const publicPage = await f.call(
    "/journal/" + draft.slug,
    "GET",
    undefined,
    null,
  );
  assert.doesNotMatch(publicPage.body, /Asset charts and analysis/);
  const archive = await f.call("/journal?portfolio=1");
  assert.match(archive.body, /1 article · My holdings/);
  assert.match(archive.headers.vary, /Cookie/);
  assert.doesNotMatch(archive.body, /holdings":|user_id/);
  const guest = await f.call("/journal?portfolio=1", "GET", undefined, null);
  assert.match(guest.body, /Sign in to browse your holdings/);
  assert.doesNotMatch(guest.body, /One thesis/);
});

test("Journal filters and sort apply to the entire archive before pagination", async (t) => {
  const f = await fixture(t);
  for (let i = 0; i < 14; i++) {
    const url = await f.create([intel]);
    const d = (await f.call(url)).json();
    const saved = (
      await f.call(url, "PUT", {
        ...d,
        title: "Factory " + String(i).padStart(2, "0"),
        categories: ["capital"],
      })
    ).json();
    const published = await f.call(url + "/publish", "POST", {
      revision: saved.revision,
      reviewed: true,
    });
    assert.equal(published.statusCode, 200, published.body);
    f.db
      .prepare("UPDATE article_revisions SET published_at=? WHERE article_id=?")
      .run(1000 + i, d.id);
  }
  const filters = "?q=factory&category=capital&symbol=INTC&sort=oldest";
  const first = (await f.call("/api/journal-reader/archive" + filters)).json();
  const next = (
    await f.call("/api/journal-reader/archive" + filters + "&page=2")
  ).json();
  assert.equal(first.pages, 2);
  assert.equal(first.articles.length, 12);
  assert.equal(first.articles[0].title, "Factory 00");
  assert.equal(next.total, 14);
  assert.deepEqual(
    next.articles.map((a) => a.title),
    ["Factory 12", "Factory 13"],
  );
  const page = await f.call("/journal" + filters);
  assert.match(
    page.body,
    /rel="next" href="\/journal\?q=factory&amp;symbol=INTC&amp;category=capital&amp;sort=oldest&amp;page=2"/,
  );
  assert.equal(
    (await f.call("/journal" + filters + "&page=3")).statusCode,
    404,
  );
});

test("German editions preserve scenario identity, remain immutable and are searchable by their translated prose", async (t) => {
  const f = await fixture(t),
    url = await f.create();
  const draft = (await f.call(url)).json();
  const translated = {
    title: "Eine Halbleiterthese",
    body: "## Lieferung\n\nEine bessere Lieferung stärkt die operative These.",
    branches: [
      {
        eventKey: branch.eventKey,
        title: "Lieferung",
        condition: "Die Lieferung verbessert sich",
        invalidation: "Wiederholte Verzögerungen",
        passage: "Eine bessere Lieferung stärkt die operative These.",
      },
    ],
    sources: [{ url: "https://example.com/report", title: "Geschäftsbericht" }],
  };
  const preview = await f.call(url + "/preview", "POST", {
    ...draft,
    branches: [branch],
    sources: [{ url: "https://example.com/report", title: "Annual report" }],
    lang: "de",
    translations: { de: { title: "", body: translated.body } },
  });
  assert.equal(preview.statusCode, 200, preview.body);
  assert.match(preview.json().html, /Unbenannter Entwurf/);
  assert.equal(preview.json().warnings.length, 2);
  const saved = await f.call(url, "PUT", {
    ...draft,
    branches: [branch],
    sources: [{ url: "https://example.com/report", title: "Annual report" }],
    translations: { de: translated },
  });
  assert.equal(saved.statusCode, 200, saved.body);
  const publication = await f.call(url + "/publish", "POST", {
    revision: saved.json().revision,
    reviewed: true,
  });
  assert.equal(publication.statusCode, 200, publication.body);
  const publicUrl = "/api/public/journal/" + draft.slug;
  const en = (await f.call(publicUrl)).json();
  const de = (await f.call(publicUrl + "?lang=de")).json();
  assert.equal(de.language, "de");
  assert.deepEqual(de.availableLanguages, ["en", "de"]);
  assert.equal(de.body, translated.body);
  assert.equal(de.sources[0].title, "Geschäftsbericht");
  assert.equal(de.sources[0].url, en.sources[0].url);
  assert.equal(de.scenario.branches[0].low, en.scenario.branches[0].low);
  assert.equal(de.scenario.branches[0].eventKey, branch.eventKey);
  assert.equal(de.scenario.branches[0].passage, translated.branches[0].passage);
  const preferred = await f.app.inject({
    url: publicUrl,
    headers: { cookie: "reentry-journal-language=de" },
  });
  assert.equal(preferred.json().language, "de");
  assert.equal(preferred.headers["content-language"], "de");
  const background = await f.call(publicUrl + "?lang=de");
  assert.equal(background.headers["set-cookie"], undefined);
  assert.equal(
    (await f.call("/api/public/journal?lang=de")).headers["set-cookie"],
    undefined,
  );
  const choice = await f.call("/journal/" + draft.slug + "?lang=de");
  assert.match(choice.headers["set-cookie"], /reentry-journal-language=de/);
  const englishFork = (
    await f.call(publicUrl + "/fork", "POST", {
      revision: en.revision,
      lang: "en",
      resume: true,
    })
  ).json();
  const germanFork = (
    await f.call(publicUrl + "/fork", "POST", {
      revision: en.revision,
      lang: "de",
      resume: true,
    })
  ).json();
  assert.notEqual(germanFork.id, englishFork.id);
  assert.equal(
    (
      await f.call(publicUrl + "/fork", "POST", {
        revision: en.revision,
        lang: "de",
        resume: true,
      })
    ).json().id,
    germanFork.id,
  );
  const germanSet = f.db
    .prepare("SELECT branches,provenance FROM scenario_sets WHERE id=?")
    .get(germanFork.id);
  assert.equal(JSON.parse(germanSet.provenance).language, "de");
  assert.equal(
    JSON.parse(germanSet.branches)[0].passage,
    translated.branches[0].passage,
  );
  assert.equal((await f.call(publicUrl + "?lang=fr")).statusCode, 400);
  const archive = (
    await f.call("/api/public/journal?lang=de&q=Halbleiterthese")
  ).json();
  assert.equal(archive.total, 1);
  assert.equal(archive.articles[0].title, translated.title);
  assert.equal(archive.filters.lang, "de");
  const markdown = await f.call("/journal/" + draft.slug + "/markdown?lang=de");
  assert.match(markdown.body, /Eine Halbleiterthese/);
  assert.match(markdown.headers.link, /lang=de/);
  await f.call(url, "PUT", {
    ...saved.json(),
    translations: { de: { ...translated, title: "Privater Entwurf" } },
  });
  assert.equal(
    (await f.call(publicUrl + "?lang=de")).json().title,
    translated.title,
  );
});

test("publication requires complete German passages and an older edition can receive its German translation once", async (t) => {
  const f = await fixture(t),
    url = await f.create();
  const draft = (await f.call(url)).json();
  let saved = (await f.call(url, "PUT", { ...draft, translations: {} })).json();
  const missing = await f.call(url + "/publish", "POST", {
    revision: saved.revision,
    reviewed: true,
  });
  assert.equal(missing.statusCode, 400);
  assert.match(missing.body, /German/);
  saved = (
    await f.call(url, "PUT", { ...saved, translations: draft.translations })
  ).json();
  assert.equal(
    (
      await f.call(url + "/publish", "POST", {
        revision: saved.revision,
        reviewed: true,
      })
    ).statusCode,
    200,
  );
  const edition = f.db
    .prepare("SELECT id FROM article_revisions WHERE article_id=?")
    .get(draft.id);
  f.db
    .prepare("DELETE FROM journal_edition_translations WHERE id=?")
    .run(edition.id);
  const publicUrl = "/api/public/journal/" + draft.slug;
  assert.equal((await f.call(publicUrl + "?lang=de")).statusCode, 404);
  assert.deepEqual(
    (await f.call(publicUrl)).json().editions[0].availableLanguages,
    ["en"],
  );
  assert.equal((await f.call("/api/public/journal?lang=de")).json().total, 0);
  const englishCategory = await f.call("/journal?category=semiconductors");
  assert.match(englishCategory.body, /hreflang="en"/);
  assert.doesNotMatch(englishCategory.body, /rel="alternate" hreflang="de"/);
  const missingGermanPage = await f.call("/journal/" + draft.slug + "?lang=de");
  assert.equal(missingGermanPage.statusCode, 404);
  assert.match(missingGermanPage.headers["content-type"], /text\/html/);
  assert.match(missingGermanPage.body, /Deutsche Übersetzung nicht verfügbar/);
  assert.match(missingGermanPage.body, /Diese Ausgabe auf Englisch lesen/);
  assert.match(
    missingGermanPage.body,
    new RegExp('href="/journal/' + draft.slug + '\\?lang=en"'),
  );
  const implicitGermanPage = await f.app.inject({
    url: "/journal/" + draft.slug,
    headers: { cookie: "reentry-journal-language=de" },
  });
  assert.equal(implicitGermanPage.statusCode, 200);
  assert.equal(implicitGermanPage.headers["content-language"], "en");
  assert.match(implicitGermanPage.body, /<html lang="en">/);
  assert.match(implicitGermanPage.body, /data-preserve-journal-language/);
  assert.doesNotMatch(implicitGermanPage.body, /class="journal-language"/);
  const backfillUrl = url + "/editions/" + saved.revision + "/translations/de";
  assert.equal(
    (await f.call(backfillUrl, "PUT", draft.translations.de, "other"))
      .statusCode,
    404,
  );
  assert.equal(
    (await f.call(backfillUrl, "PUT", draft.translations.de)).statusCode,
    200,
  );
  assert.equal(
    (await f.call(backfillUrl, "PUT", draft.translations.de)).statusCode,
    200,
  );
  assert.equal(
    (
      await f.call(backfillUrl, "PUT", {
        ...draft.translations.de,
        title: "Andere Fassung",
      })
    ).statusCode,
    409,
  );
  assert.equal(
    (await f.call(publicUrl + "?lang=de")).json().title,
    "Eine These",
  );
  assert.deepEqual(
    (await f.call(publicUrl)).json().editions[0].availableLanguages,
    ["en", "de"],
  );
  assert.equal((await f.call("/api/public/journal?lang=de")).json().total, 1);
  assert.match(
    (await f.call("/journal?category=semiconductors")).body,
    /rel="alternate" hreflang="de" href="http:\/\/localhost:4173\/journal\?category=semiconductors&amp;lang=de"/,
  );
  assert.equal(
    f.db
      .prepare("SELECT COUNT(*) n FROM article_revisions WHERE article_id=?")
      .get(draft.id).n,
    1,
  );
});

test("preferred public languages resolve to explicit URLs and English switches avoid redirect loops", async (t) => {
  const f = await fixture(t);
  const url = await f.create();
  const draft = (await f.call(url)).json();
  const publication = await f.call(url + "/publish", "POST", {
    revision: draft.revision,
    reviewed: true,
  });
  assert.equal(publication.statusCode, 200, publication.body);
  const articlePath = "/journal/" + draft.slug;
  const publicArticle = (
    await f.call("/api/public/journal/" + draft.slug + "?lang=de")
  ).json();
  assert.equal(
    publicArticle.links.html,
    "http://localhost:4173" + articlePath + "?lang=de",
  );
  assert.equal(
    publicArticle.links.markdown,
    "http://localhost:4173" + articlePath + "/markdown?lang=de",
  );
  assert.deepEqual(
    (await f.call("/api/public/journal?lang=de")).json().articles[0].links,
    publicArticle.links,
  );
  for (const accept of [
    "text/markdown",
    "text/markdown;q=1, text/html;q=0.5",
    "text/markdown;q=1, */*;q=0.5",
  ]) {
    const markdown = await f.app.inject({
      url: articlePath + "?v=1&lang=de",
      headers: { accept },
    });
    assert.equal(markdown.statusCode, 303);
    const destination = new URL(markdown.headers.location);
    assert.equal(destination.pathname, articlePath + "/markdown");
    assert.equal(destination.searchParams.get("v"), "1");
    assert.equal(destination.searchParams.get("lang"), "de");
    assert.match(markdown.headers.vary, /Accept/);
  }
  for (const accept of [
    "*/*",
    "text/html",
    "text/markdown;q=0",
    "text/markdown;q=0.5, text/html",
    "text/markdown, text/html",
  ]) {
    const html = await f.app.inject({ url: articlePath, headers: { accept } });
    assert.equal(html.statusCode, 200);
    assert.match(html.headers["content-type"], /text\/html/);
    assert.match(html.headers.vary, /Accept/);
  }
  for (const path of [
    "/journal?category=semiconductors",
    "/journal/" + draft.slug + "?v=1",
  ]) {
    const response = await f.app.inject({
      url: path,
      headers: { cookie: "reentry-journal-language=de" },
    });
    assert.equal(response.statusCode, 302);
    assert.equal(response.headers.location, path + "&lang=de");
    assert.equal(response.headers["cache-control"], "private, no-store");
    assert.equal(response.headers.vary, "Cookie");
    const german = await f.app.inject({ url: response.headers.location });
    assert.equal(german.statusCode, 200, german.body);
    assert.equal(german.headers["content-language"], "de");
    const english = await f.app.inject({
      url: path + "&lang=en",
      headers: { cookie: "reentry-journal-language=de" },
    });
    assert.equal(english.statusCode, 200, english.body);
    assert.equal(english.headers["content-language"], "en");
  }
  for (const path of [
    "/journal",
    "/journal/about",
    "/journal/" + draft.slug,
    "/journal/" + draft.slug + "/markdown",
  ]) {
    const alias = await f.call(path + "/?lang=de");
    assert.equal(alias.statusCode, 301);
    assert.equal(alias.headers.location, path + "?lang=de");
  }
  const updated = (
    await f.call(url, "PUT", { ...draft, title: "A revised thesis" })
  ).json();
  const secondPublication = await f.call(url + "/publish", "POST", {
    revision: updated.revision,
    reviewed: true,
  });
  assert.equal(secondPublication.statusCode, 200, secondPublication.body);
  const historical = await f.app.inject({
    url: articlePath + "?v=1&lang=de",
    headers: { accept: "text/markdown" },
  });
  assert.equal(historical.statusCode, 303);
  assert.equal(
    historical.headers.location,
    "http://localhost:4173" + articlePath + "/markdown?v=1&lang=de",
  );
});

test("public Journal guide is bilingual and preserves language without JavaScript", async (t) => {
  const f = await fixture(t);
  const german = await f.call("/journal/about?lang=de");
  assert.equal(german.statusCode, 200);
  assert.equal(german.headers["content-language"], "de");
  assert.equal(german.headers.vary, "Cookie");
  assert.match(german.body, /<html lang="de">/);
  assert.match(german.body, /<h1>Das Reentry Journal lesen<\/h1>/);
  assert.match(german.body, /Eine Ausgabe prüfen und zitieren/);
  assert.ok(german.body.includes('href="/api/public/journal?lang=de">Artikelverzeichnis als JSON'));
  assert.match(german.body, /href="\/journal\?lang=de"/);
  assert.match(german.body, /href="\/journal\/about\?lang=en" lang="en"/);
  assert.match(german.body, /href="\/impressum">Impressum<\/a>/);
  assert.match(german.body, /href="\/datenschutz">Datenschutz<\/a>/);
  assert.doesNotMatch(german.body, /Reading a scenario|Research by RNT/);
  const english = await f.call("/journal/about?lang=en");
  assert.equal(english.headers["content-language"], "en");
  assert.match(english.body, /How to read Reentry Journal/);
  assert.ok(english.body.includes('href="/api/public/journal">Article directory in JSON'));
  assert.match(english.body, /href="\/journal\/about\?lang=de" lang="de"/);
  assert.match(english.body, /href="\/impressum\?lang=en">Legal notice<\/a>/);
  assert.match(
    english.body,
    /href="\/datenschutz\?lang=en">Privacy policy<\/a>/,
  );
});

test("bilingual source occurrences survive reorder and changed draft references can be repaired", async (t) => {
  const f = await fixture(t),
    url = await f.create();
  const draft = (await f.call(url)).json();
  const repeated = "https://example.com/repeated";
  const other = "https://example.com/other";
  const translatedBody = "Eine bessere Lieferung stärkt die operative These.";
  const translatedBranch = {
    eventKey: branch.eventKey,
    title: "Lieferung",
    condition: "Die Lieferung verbessert sich",
    invalidation: "",
    passage: translatedBody,
  };
  const longTitle = "Ä".repeat(300);
  let response = await f.call(url, "PUT", {
    ...draft,
    branches: [
      { ...branch, invalidation: "" },
      { ...branch, eventKey: "removed", invalidation: "" },
    ],
    sources: [
      { url: repeated, title: "First reference" },
      { url: other, title: "Other reference" },
      { url: repeated, title: "Second reference" },
    ],
    translations: {
      de: {
        title: "Eine These",
        body: translatedBody,
        branches: [
          translatedBranch,
          { ...translatedBranch, eventKey: "removed" },
        ],
        sources: [
          { url: other, title: longTitle },
          { url: repeated, title: "Erster Verweis" },
          { url: repeated, title: "Zweiter Verweis" },
        ],
      },
    },
  });
  assert.equal(response.statusCode, 200, response.body);
  let saved = response.json();
  assert.equal(
    completeTranslation(
      {
        ...saved.translations.de,
        sources: [
          saved.translations.de.sources[0],
          saved.translations.de.sources[1],
          { url: other, title: "Ein weiterer anderer Verweis" },
        ],
      },
      saved.branches,
      saved.sources,
    ),
    false,
    "Each repeated URL needs its own translated occurrence",
  );
  let publication = await f.call(url + "/publish", "POST", {
    revision: saved.revision,
    reviewed: true,
  });
  assert.equal(publication.statusCode, 200, publication.body);
  const publicUrl = "/api/public/journal/" + draft.slug + "?lang=de";
  assert.deepEqual(
    (await f.call(publicUrl)).json().sources.map((s) => s.title),
    ["Erster Verweis", longTitle, "Zweiter Verweis"],
  );
  const preview = await f.call(url + "/preview", "POST", {
    ...saved,
    lang: "de",
  });
  assert.equal(preview.statusCode, 200, preview.body);
  assert.ok(
    preview.json().html.indexOf("Erster Verweis") <
      preview.json().html.indexOf("Zweiter Verweis"),
  );

  const english = { ...saved };
  delete english.translations;
  response = await f.call(url, "PUT", {
    ...english,
    branches: [saved.branches[0]],
    sources: [saved.sources[1], saved.sources[0], saved.sources[2]],
  });
  assert.equal(response.statusCode, 200, response.body);
  saved = response.json();
  assert.deepEqual(
    saved.translations.de.branches.map((b) => b.eventKey),
    [branch.eventKey],
  );
  assert.deepEqual(
    saved.translations.de.sources.map((s) => s.title),
    [longTitle, "Erster Verweis", "Zweiter Verweis"],
  );
  publication = await f.call(url + "/publish", "POST", {
    revision: saved.revision,
    reviewed: true,
  });
  assert.equal(publication.statusCode, 200, publication.body);
  assert.deepEqual(
    (await f.call(publicUrl)).json().sources.map((s) => s.title),
    [longTitle, "Erster Verweis", "Zweiter Verweis"],
  );

  response = await f.call(url, "PUT", {
    ...saved,
    branches: [{ ...saved.branches[0], eventKey: "replacement" }],
    sources: [
      ...saved.sources.slice(0, 2),
      { url: "https://example.com/new", title: "New reference" },
    ],
  });
  assert.equal(response.statusCode, 200, response.body);
  saved = response.json();
  assert.deepEqual(saved.translations.de.branches, []);
  assert.equal(saved.translations.de.sources.length, 2);
  assert.equal(
    (
      await f.call(url + "/publish", "POST", {
        revision: saved.revision,
        reviewed: true,
      })
    ).statusCode,
    400,
  );
  response = await f.call(url, "PUT", {
    ...saved,
    translations: {
      de: {
        ...saved.translations.de,
        branches: [{ ...translatedBranch, eventKey: "replacement" }],
        sources: [
          ...saved.translations.de.sources,
          { url: "https://example.com/new", title: "Neuer Verweis" },
        ],
      },
    },
  });
  assert.equal(response.statusCode, 200, response.body);
  saved = response.json();
  publication = await f.call(url + "/publish", "POST", {
    revision: saved.revision,
    reviewed: true,
  });
  assert.equal(publication.statusCode, 200, publication.body);
  const localized = (await f.call(publicUrl)).json();
  assert.equal(localized.scenario.branches[0].eventKey, "replacement");
  assert.deepEqual(
    localized.sources.map((s) => s.title),
    [longTitle, "Erster Verweis", "Neuer Verweis"],
  );
});

test("Markdown citations keep a dated edition across subsequent publication", async (t) => {
  const f = await fixture(t);
  const path = await f.create();
  const draft = (await f.call(path)).json();
  assert.equal(
    (
      await f.call(path + "/publish", "POST", {
        revision: draft.revision,
        reviewed: true,
      })
    ).statusCode,
    200,
  );
  const url = "/journal/" + draft.slug;
  const citation = "http://localhost:4173" + url + "?v=1";
  const current = await f.call(url + "/markdown?v=1");
  assert.ok(current.body.includes("Source: " + citation + "\n"));
  assert.ok(
    current.body.includes("Canonical URL: http://localhost:4173" + url + "\n"),
  );
  assert.ok(current.headers.link.includes("<" + citation + '>; rel="cite-as"'));
  const updated = (
    await f.call(path, "PUT", { ...draft, title: "A subsequent thesis" })
  ).json();
  assert.equal(
    (
      await f.call(path + "/publish", "POST", {
        revision: updated.revision,
        reviewed: true,
      })
    ).statusCode,
    200,
  );
  const historical = await f.call(url + "/markdown?v=1");
  assert.ok(historical.body.includes("Source: " + citation + "\n"));
  assert.ok(historical.body.includes("Canonical URL: " + citation + "\n"));
  assert.ok(historical.body.includes(draft.body));
  const german = await f.call(url + "?lang=de");
  assert.match(german.body, /href="\/journal\/feed.xml\?lang=de">RSS/);
  assert.match(german.body, /href="\/journal\/about\?lang=de#author"/);
});

test("search notifications expose only committed public transitions and skip draft deletion or retries", async (t) => {
  const f = await fixture(t);
  const url = await f.create();
  const draft = (await f.call(url)).json();
  assert.equal((await f.call(url + "/publication", "DELETE")).statusCode, 200);
  assert.deepEqual(f.notified, []);
  const publish = () =>
    f.call(url + "/publish", "POST", {
      revision: draft.revision,
      reviewed: true,
    });
  assert.equal((await publish()).statusCode, 200);
  assert.deepEqual(f.notified, [{ slug: draft.slug, languages: ["en", "de"] }]);
  assert.equal((await publish()).statusCode, 200);
  assert.equal(f.notified.length, 1);
  const backfill = url + "/editions/" + draft.revision + "/translations/de";
  assert.equal(
    (await f.call(backfill, "PUT", draft.translations.de)).statusCode,
    200,
  );
  assert.equal(f.notified.length, 1);
  const edition = f.db
    .prepare("SELECT id FROM article_revisions WHERE article_id=?")
    .get(draft.id);
  f.db
    .prepare("DELETE FROM journal_edition_translations WHERE id=?")
    .run(edition.id);
  assert.equal(
    (await f.call(backfill, "PUT", draft.translations.de)).statusCode,
    200,
  );
  assert.equal(f.notified.length, 2);
  assert.equal(
    (await f.call(backfill, "PUT", draft.translations.de)).statusCode,
    200,
  );
  assert.equal(f.notified.length, 2);
  f.db
    .prepare("DELETE FROM journal_edition_translations WHERE id=?")
    .run(edition.id);
  assert.equal((await f.call(url + "/publication", "DELETE")).statusCode, 200);
  assert.deepEqual(f.notified.at(-1), { slug: draft.slug, languages: ["en"] });
  assert.equal((await f.call(url + "/publication", "DELETE")).statusCode, 200);
  assert.equal(f.notified.length, 3);
  // Translation backfills on an unpublished edition remain private.
  assert.equal(
    (await f.call(backfill, "PUT", draft.translations.de)).statusCode,
    200,
  );
  assert.equal(f.notified.length, 3);
});
