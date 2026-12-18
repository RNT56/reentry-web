import { createHash, randomBytes } from "node:crypto";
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

test("page assets follow the session and public HTML revalidates without sharing account pages", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "reentry-delivery-"));
  const root = path.join(dir, "public");
  await mkdir(root);
  await copyFile(
    new URL("../src/index.html", import.meta.url),
    path.join(root, "index.html"),
  );
  const themeScript = "document.documentElement.dataset.theme='dark'";
  const entries = Object.fromEntries(
    ["auth.css", "style.css", "app.js", "workspace.js"].map((name) => [
      name,
      {
        url: "/assets/" + name,
        imports: name.endsWith(".js") ? ["/chunks/shared-test.js"] : [],
      },
    ]),
  );
  await writeFile(
    path.join(dir, "page-assets.json"),
    JSON.stringify({ themeScript, entries }),
  );
  const db = openStore(":memory:");
  const app = await createApp({ db, staticRoot: root, logger: false });
  t.after(async () => {
    await app.close();
    db.close();
    await rm(dir, { recursive: true, force: true });
  });
  const guest = await app.inject({
    url: "/",
    headers: { "sec-fetch-site": "none" },
  });
  assert.match(guest.body, /<form id="auth-form" method="post">/);
  assert.match(guest.body, /rel="stylesheet" href="\/assets\/auth.css"/);
  assert.doesNotMatch(
    guest.body,
    /data-confirm-session|rel="modulepreload" href="\/assets\/workspace.js"/,
  );
  assert.match(guest.headers["cache-control"], /private, no-store/);
  assert.match(
    guest.headers.link,
    /<\/assets\/auth.css>; rel=preload; as=style/,
  );
  assert.match(
    (
      await app.inject({
        url: "/",
        headers: { "sec-fetch-site": "cross-site" },
      })
    ).body,
    /data-confirm-session/,
  );
  const hash = createHash("sha256").update(themeScript).digest("base64");
  assert.ok(
    guest.headers["content-security-policy"].includes("'sha256-" + hash + "'"),
  );
  const token = randomBytes(32).toString("base64url"),
    now = Date.now();
  db.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(
    "user",
    "fixture",
    "hash",
    "recovery",
    now,
  );
  db.prepare("INSERT INTO sessions VALUES(?,?,?,?,?,?)").run(
    createHash("sha256").update(token).digest("hex"),
    "user",
    now,
    now,
    now,
    now + 60000,
  );
  const headers = { cookie: "reentry_dev=" + token };
  const member = await app.inject({ url: "/", headers });
  assert.doesNotMatch(member.body, /id="auth-form"/);
  assert.match(
    member.body,
    /class="workspace-start".*role="status">Opening workspace…/s,
  );
  assert.match(member.body, /rel="stylesheet" href="\/assets\/style.css"/);
  assert.equal(
    member.body.match(/rel="modulepreload" href="\/chunks\/shared-test.js"/g)
      .length,
    1,
  );
  assert.match(
    member.headers.link,
    /<\/assets\/style.css>; rel=preload; as=style/,
  );
  assert.equal(member.headers.etag, undefined);
  assert.equal(
    (
      await app.inject({
        url: "/api/portfolio",
        headers: { ...headers, "x-reentry-owner": "another" },
      })
    ).statusCode,
    409,
  );
  const page = await app.inject("/journal");
  assert.ok(page.headers.etag);
  const unchanged = await app.inject({
    url: "/journal",
    headers: { "if-none-match": page.headers.etag },
  });
  assert.equal(unchanged.statusCode, 304);
  assert.equal(unchanged.body, "");
  const personal = await app.inject({
    url: "/journal",
    headers: { ...headers, "if-none-match": page.headers.etag },
  });
  assert.equal(personal.statusCode, 200);
  assert.match(personal.headers["cache-control"], /no-store/);
});
