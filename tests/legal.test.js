import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { registerLegalRoutes } from "../server/legal/routes.js";

test("public legal routes serve each complete notice in both languages and read updates", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "reentry-legal-"));
  const file = join(dir, "legal-notices.json");
  const app = Fastify({ logger: false });
  registerLegalRoutes(app, file);
  t.after(async () => {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });
  const get = (path) => app.inject({ url: path });
  const doc = {
    name: "Test <Person>",
    address: "Test Street 1\nTest City",
    email: "editor@example.test",
  };
  const missing = await get("/impressum");
  assert.equal(missing.statusCode, 503);
  assert.equal(missing.headers["x-robots-tag"], "noindex");
  assert.match(missing.headers["content-type"], /text\/html/);
  assert.match(missing.body, /<html lang="de">/);
  assert.match(missing.body, /name="viewport"/);
  assert.match(missing.body, /href="\/legal.css"/);
  assert.match(missing.body, /href="\/impressum\?lang=en"/);
  assert.match(missing.body, /href="\/datenschutz"/);
  assert.doesNotMatch(missing.body, /<script/);
  await writeFile(file, JSON.stringify({ ...doc, address: null }));
  const partial = await get("/datenschutz?lang=en");
  assert.equal(partial.statusCode, 503);
  assert.match(partial.body, /Interim notice/);
  assert.match(partial.body, /Postal address currently unavailable/);
  assert.match(partial.body, /mailto:editor@example.test/);
  assert.equal(partial.headers["x-robots-tag"], "noindex");
  await writeFile(file, JSON.stringify(doc));
  const german = await get("/impressum");
  assert.equal(german.statusCode, 200);
  assert.equal(german.headers["content-language"], "de");
  assert.match(german.body, /Test &lt;Person&gt;/);
  assert.doesNotMatch(german.body, /<Person>/);
  assert.equal((await get("/datenschutz")).statusCode, 503);
  doc.editor = { name: "Second Editor", address: "Press Centre" };
  const ops = { en: "Confirmed EN detail", de: "Bestätigte DE-Angabe" };
  Object.assign(doc, { hosting: ops, retention: ops, transfers: ops });
  await writeFile(file, JSON.stringify(doc));
  assert.match((await get("/impressum?lang=en")).body, /Second Editor/);
  const en = await get("/datenschutz?lang=en");
  assert.equal(en.statusCode, 200);
  assert.equal(en.headers["content-language"], "en");
  assert.match(en.body, /Confirmed EN detail/);
  assert.match(en.body, /Connected MCP clients/);
  assert.doesNotMatch(en.body, /Bestätigte|<script/);
  const de = await get("/datenschutz");
  assert.match(de.body, /Bestätigte DE-Angabe/);
  assert.match(de.body, /Verbundene MCP-Clients/);
  assert.equal(de.cookies.length, 0);
  assert.equal(
    (await app.inject({ method: "HEAD", url: "/impressum" })).statusCode,
    200,
  );
  await writeFile(file, "{");
  assert.equal((await get("/impressum")).statusCode, 503);
});
