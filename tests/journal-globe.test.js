import assert from "node:assert/strict";
import test from "node:test";
import { openStore } from "../server/store.js";
import { migratePlatform } from "../server/platform/schema.js";
import {
  globeTagEntries,
  inferJournalGlobe,
  validateJournalGlobe,
} from "../src/domain/journal-globe.js";
import {
  globeTagsFor,
  resolvedDraftGlobe,
  saveGlobeTags,
} from "../server/journal/globe-tags.js";
import { createJournalArchive } from "../server/journal/archive.js";

test("Phase 4: journal-globe validates & infers strategic nodes and conflict theaters", () => {
  const valid = validateJournalGlobe({
    nodes: ["hormuz", "taiwan-strait", "hormuz"],
    theaters: ["red-sea-yemen"],
  });
  assert.deepEqual(valid, {
    nodes: ["hormuz", "taiwan-strait"],
    theaters: ["red-sea-yemen"],
  });
  assert.throws(() => validateJournalGlobe({ nodes: ["not-a-real-node"] }));

  const inferred = inferJournalGlobe({
    title: "Taiwan Strait foundry concentration and Strait of Hormuz tanker transit",
    body: "TSMC fabs in Taiwan face Strait of Hormuz energy shocks and Red Sea shipping reroutes.",
    symbol: "NVDA",
  });
  assert.ok(inferred.nodes.includes("taiwan-strait"));
  const entries = globeTagEntries(valid);
  assert.equal(entries.length, 3);
  assert.ok(entries.some((e) => e.href.includes("#/globe?node=hormuz")));
});

test("Phase 4: journal_draft_globe persists and archive.related boosts shared geography & globe tags", () => {
  const db = openStore(":memory:");
  try {
    migratePlatform(db);
    const now = Date.now();
    db.prepare(
      "INSERT INTO users(id,username,password_hash,recovery_hash,created_at) VALUES(?,?,?,?,?)",
    ).run("u1", "author", "h", "r", now);

    const makePublished = (id, slug, symbol, title, body, geo, globeTags) => {
      db.prepare(
        "INSERT INTO articles(id,user_id,slug,symbol,title,body,branches,sources,revision,published_revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,1,1,?,?)",
      ).run(id, "u1", slug, symbol, title, body, "[]", "[]", now, now);
      db.prepare(
        "INSERT INTO scenario_sets(id,user_id,symbol,title,branches,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
      ).run(`set-${id}`, "u1", symbol, title, "[]", now, now);
      db.prepare(
        "INSERT INTO article_revisions(id,article_id,revision,author,symbol,title,body,branches,sources,set_id,published_at) VALUES(?,?,1,'RNT',?,?,?,'[]','[]',?,?)",
      ).run(`rev-${id}`, id, symbol, title, body, `set-${id}`, now);
      db.prepare("INSERT INTO journal_edition_geography(id,geography) VALUES(?,?)").run(
        `rev-${id}`,
        JSON.stringify(geo),
      );
      saveGlobeTags(db, id, globeTags, false);
      saveGlobeTags(db, `rev-${id}`, globeTags, true);
    };

    makePublished(
      "a1",
      "hormuz-energy-shock",
      "",
      "Strait of Hormuz LNG Stress",
      "Energy markets react to Strait of Hormuz tanker delays and European gas storage levels.",
      { regions: ["asia", "europe"], countries: ["QA", "DE"] },
      { nodes: ["hormuz"], theaters: ["red-sea-yemen"] },
    );
    makePublished(
      "a2",
      "red-sea-shipping-routes",
      "",
      "Red Sea Rerouting and Tanker Insurance",
      "Container and LNG ships bypass Suez around the Cape of Good Hope after Red Sea disruptions.",
      { regions: ["asia", "europe"], countries: ["QA"] },
      { nodes: ["hormuz"], theaters: ["red-sea-yemen"] },
    );
    makePublished(
      "a3",
      "brazil-iron-ore",
      "",
      "Brazilian Iron Ore Logistics",
      "Port capacity expansion in Santos supports South American dry bulk exports.",
      { regions: ["central-south-america"], countries: ["BR"] },
      { nodes: ["santos-brazil"], theaters: [] },
    );

    assert.deepEqual(globeTagsFor(db, "a1"), {
      nodes: ["hormuz"],
      theaters: ["red-sea-yemen"],
    });
    const resolved = resolvedDraftGlobe({ title: "x", body: "y" }, globeTagsFor(db, "a1"));
    assert.deepEqual(resolved.nodes, ["hormuz"]);

    const archive = createJournalArchive(db);
    const rel = archive.related({
      slug: "hormuz-energy-shock",
      language: "en",
      assets: [],
      categories: [],
      geography: { regions: ["asia", "europe"], countries: ["QA", "DE"] },
      globe: { nodes: ["hormuz"], theaters: ["red-sea-yemen"] },
    });
    assert.ok(rel.length >= 1);
    assert.equal(rel[0].slug, "red-sea-shipping-routes");
  } finally {
    db.close();
  }
});
