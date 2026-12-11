import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { openStore } from "../server/store.js";
import { migratePlatform } from "../server/platform/schema.js";
import { getWorldCountriesGeo } from "../server/globe/world-geo.js";
import { mediaMarkdown, mediaText, renderMedia, validateMedia } from "../src/domain/article-media.js";
import { articleMarkdown, formatArticle } from "../src/domain/article-format.js";
import { validateMediaResult } from "../server/ai/media-contract.js";
import { storeImage } from "../server/journal/media-store.js";

test("Phase 6: map media block validates, renders deterministic SSR SVG via world-atlas, and exports clean Markdown", () => {
  const mapBlock = validateMedia({
    type: "map",
    title: "Middle East Chokepoints",
    caption: "Primary LNG and crude transit corridors.",
    nodes: ["hormuz", "suez"],
    theaters: ["red-sea-yemen"],
    globeLink: { node: "hormuz" },
    sources: [{ title: "IMF PortWatch", url: "https://portwatch.imf.org/" }],
  });
  assert.equal(mapBlock.type, "map");
  assert.deepEqual(mapBlock.nodes, ["hormuz", "suez"]);
  assert.ok(mediaText(mapBlock).includes("Middle East Chokepoints"));

  const geo = getWorldCountriesGeo();
  const body = `# Chokepoint Risk\n\n${mediaMarkdown(mapBlock)}\n\n${mediaMarkdown({
    ...mapBlock,
    title: "Taiwan Foundry Belt",
    nodes: ["taiwan-strait"],
    theaters: ["taiwan-strait"],
    accent: "#38bdf8",
  })}`;

  const formatted = formatArticle(body, { language: "en", countriesGeo: geo });
  assert.match(formatted.html, /media-map-frame/);
  assert.match(formatted.html, /Inspect live on Globe/);
  assert.match(formatted.html, /#\/globe\?node=hormuz/);
  const gradIds = [...formatted.html.matchAll(/id="(mm-glow-[^"]+)"/g)].map((m) => m[1]);
  assert.equal(gradIds.length, 2);
  assert.notEqual(gradIds[0], gradIds[1]);

  const md = articleMarkdown(body, "https://reentry.example");
  assert.match(md, /Node: hormuz/);
  assert.match(md, /Interactive Globe: https:\/\/reentry\.example\/#\/globe\?node=hormuz/);

  // Direct renderMedia call with German locale
  const deHtml = renderMedia(mapBlock, { language: "de", countriesGeo: geo });
  assert.match(deHtml, /Live auf Globe öffnen/);
});

test("Phase 6: validateMediaResult accepts AI-proposed map blocks with grounded URLs and rejects invented URLs", () => {
  const input = {
    context: {
      globe: {
        chokepoints: [{ id: "hormuz", url: "https://portwatch.imf.org/" }],
      },
    },
  };
  const ok = validateMediaResult(
    {
      summary: "Map the Hormuz chokepoint.",
      proposals: [
        {
          reason: "Clarifies the bottleneck.",
          placement: "After paragraph 1",
          block: JSON.stringify({
            type: "map",
            title: "Strait of Hormuz",
            nodes: ["hormuz"],
            sources: [{ title: "IMF PortWatch", url: "https://portwatch.imf.org/" }],
          }),
        },
      ],
    },
    input,
  );
  assert.equal(ok.proposals.length, 1);
  assert.equal(ok.proposals[0].block.type, "map");

  assert.throws(() =>
    validateMediaResult(
      {
        summary: "Invented source URL",
        proposals: [
          {
            reason: "Test",
            placement: "Top",
            block: JSON.stringify({
              type: "map",
              title: "Strait of Hormuz",
              nodes: ["hormuz"],
              sources: [{ title: "Fake", url: "https://invented.example/data" }],
            }),
          },
        ],
      },
      input,
    ),
  );
});

test("Phase 6: storeImage persists satellite and globe provenance kinds", async () => {
  const db = openStore(":memory:");
  try {
    migratePlatform(db);
    db.prepare(
      "INSERT INTO users(id,username,password_hash,recovery_hash,created_at) VALUES(?,?,?,?,?)",
    ).run("u1", "author", "h", "r", Date.now());

    const png = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 12, g: 18, b: 28 } },
    })
      .png()
      .toBuffer();

    const sat = await storeImage(
      db,
      "u1",
      {
        symbol: "",
        name: "Sentinel-2 Hormuz",
        provenance: {
          kind: "satellite",
          credit: "Copernicus Sentinel-2",
          source: "https://dataspace.copernicus.eu/",
          license: "Copernicus Open Access",
        },
      },
      png,
    );
    assert.equal(sat.provenance.kind, "satellite");

    const snap = await storeImage(
      db,
      "u1",
      {
        symbol: "NVDA",
        name: "Globe Snapshot",
        provenance: { kind: "globe", credit: "Reentry Globe" },
      },
      png,
    );
    assert.equal(snap.provenance.kind, "globe");
  } finally {
    db.close();
  }
});
