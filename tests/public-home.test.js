import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApp } from "../server/app.js";
import { openStore } from "../server/store.js";
import { homeDescription } from "../src/shared/public-home.js";

test("the public home follows the publication pointer and caches only versioned assets immutably", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "reentry-home-"));
  const db = openStore(":memory:");
  await copyFile(
    new URL("../src/index.html", import.meta.url),
    path.join(root, "index.html"),
  );
  await mkdir(path.join(root, "chunks"));
  await writeFile(
    path.join(root, "chunks", "reader-12345678.js"),
    "export {};",
  );
  await writeFile(path.join(root, "app.js"), "export {};");
  await writeFile(path.join(root, "font.woff2"), "test font");
  const app = await createApp({ db, staticRoot: root, logger: false });
  t.after(async () => {
    await app.close();
    db.close();
    await rm(root, { recursive: true, force: true });
  });
  db.exec(`
    INSERT INTO users VALUES ('u','author','hash','recovery',1);
    INSERT INTO articles (id,user_id,slug,symbol,title,body,created_at,updated_at)
      VALUES ('a','u','an-edition','EX','Private working title','Draft',1,1);
    INSERT INTO scenario_sets (id,user_id,symbol,title,branches,created_at,updated_at)
      VALUES ('s','u','EX','Scenarios','[]',1,1);
    INSERT INTO article_revisions (id,article_id,revision,author,symbol,title,body,branches,sources,set_id,published_at)
      VALUES ('r','a',1,'RNT','EX','Public <edition>','Public body','[]','[]','s',1);
  `);
  const initial = await app.inject("/");
  assert.equal(initial.statusCode, 200);
  assert.equal(initial.headers["content-language"], "en");
  assert.ok(initial.body.includes(homeDescription));
  assert.match(initial.body, /href="\/buyback-calculator"/);
  const sitemap = (await app.inject("/sitemap.xml")).body;
  for (const suffix of ["", "?lang=de"])
    assert.ok(
      sitemap.includes(
        "<loc>http://localhost:4173/buyback-calculator" + suffix + "</loc>",
      ),
    );

  assert.match(initial.body, /href="\/journal\?lang=de"/);
  assert.match(
    initial.body,
    /<\/div>\s*<footer class="app-legal">\s*<nav class="legal-links" aria-label="Legal">/,
  );
  assert.match(initial.body, /href="\/impressum\?lang=en">Legal notice<\/a>/);
  assert.match(
    initial.body,
    /href="\/datenschutz\?lang=en">Privacy policy<\/a>/,
  );
  assert.doesNotMatch(
    initial.body,
    /Private working title|Public &lt;edition|an-edition/,
  );
  db.exec("UPDATE articles SET published_revision=1 WHERE id='a'");
  const published = await app.inject("/");
  assert.match(
    published.body,
    /href="\/journal\/an-edition">Public &lt;edition&gt;/,
  );
  assert.doesNotMatch(published.body, /Private working title/);
  db.exec("UPDATE articles SET published_revision=NULL WHERE id='a'");
  assert.doesNotMatch((await app.inject("/")).body, /an-edition/);
  for (const [file, policy] of [
    ["/chunks/reader-12345678.js", /immutable/],
    ["/font.woff2", /max-age=604800/],
    ["/app.js", /max-age=0/],
  ]) {
    const response = await app.inject(file);
    assert.equal(response.statusCode, 200);
    assert.match(response.headers["cache-control"], policy);
  }
});
