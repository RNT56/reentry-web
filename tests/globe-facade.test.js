import assert from "node:assert/strict";
import test from "node:test";
import { openStore } from "../server/store.js";
import { migratePlatform } from "../server/platform/schema.js";
import { createGlobeService } from "../server/globe/service.js";
import { createGlobeEventStore } from "../server/globe/event-store.js";
import { getWorldCountriesGeo } from "../server/globe/world-geo.js";
import { buildMapSpecFromGlobe, renderMiniMapSVG } from "../src/domain/globe-minimap.js";

test("Phase 0: schema v18 creates journal globe tables and globe_events indexes idempotently", () => {
  const db = openStore(":memory:");
  try {
    migratePlatform(db);
    migratePlatform(db); // idempotent re-run
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((r) => r.name);
    assert.ok(tables.includes("journal_draft_globe"));
    assert.ok(tables.includes("journal_edition_globe"));
    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE type='index'")
      .all()
      .map((r) => r.name);
    assert.ok(indexes.includes("globe_events_node"));
    assert.ok(indexes.includes("globe_events_symbol"));
  } finally {
    db.close();
  }
});

test("Phase 0: globe facade is strictly non-reentrant and never deadlocks connectors", async () => {
  const db = openStore(":memory:");
  try {
    migratePlatform(db);
    const eventStore = createGlobeEventStore(db);
    eventStore.recordEvents([
      {
        id: "ev-taiwan-1",
        type: "osint",
        intType: "OSINT",
        severity: "elevated",
        name: "Taiwan Strait shipping advisory",
        lat: 24.1,
        lon: 119.8,
        nodeId: "taiwan-strait",
        symbol: "NVDA",
        publishedAt: Date.now() - 3600_000,
        url: "https://portwatch.imf.org/",
      },
    ]);

    const globe = createGlobeService({
      db,
      enableLiveFeeds: false,
    });

    let reentrantCompleted = false;
    const mockConnectors = {
      async collect(asset) {
        // Calling facade from inside connectors.collect while stockFocus awaits connectors.collect
        const exp = globe.facade.getStockExposure(asset.symbol, { name: asset.name });
        assert.equal(exp.symbol, "NVDA");
        reentrantCompleted = true;
        return { sources: [], coverage: [] };
      },
    };
    globe.setConnectors(mockConnectors);

    const t0 = Date.now();
    const focus = await globe.stockFocus(null, "NVDA", "NVIDIA");
    const elapsed = Date.now() - t0;

    assert.equal(focus.symbol, "NVDA");
    assert.equal(reentrantCompleted, true);
    assert.ok(elapsed < 2000, `Expected non-reentrant completion <2000ms, got ${elapsed}ms`);

    const packet = globe.facade.getGeographyPacket({
      regions: ["asia"],
      countries: ["TW"],
      nodes: ["taiwan-strait"],
      maxChars: 5000,
    });
    assert.ok(JSON.stringify(packet).length <= 5000);
    assert.ok(packet.nodes.some((n) => n.id === "taiwan-strait"));
    assert.ok(packet.events.some((e) => e.url === "https://portwatch.imf.org/"));

    const brief = globe.facade.getBrief({ window: "7d" });
    assert.equal(brief.window, "7d");
    assert.ok(Array.isArray(brief.signals));
    assert.ok(brief.signals.some((s) => s.id === "ev-taiwan-1"));

    const ds = globe.facade.getDataset("events-timeline", { symbol: "NVDA", days: 30 });
    assert.equal(ds.recommendedType, "timeline");
    assert.ok(ds.nodes.length >= 1);
    assert.ok(ds.sources.every((s) => s.url.startsWith("https://")));
  } finally {
    db.close();
  }
});

test("Phase 0: shared globe-minimap generates unique gradient IDs and loads server world-atlas GeoJSON", () => {
  const geo = getWorldCountriesGeo();
  assert.ok(geo && Array.isArray(geo.features) && geo.features.length > 50);

  const spec = buildMapSpecFromGlobe({
    nodes: ["hormuz", "suez"],
    theaters: ["red-sea-yemen"],
  });
  const svgA = renderMiniMapSVG({
    countriesGeo: geo,
    ...spec,
    accent: "#ff7849",
    width: 640,
    height: 300,
    showLabels: true,
  });
  const svgB = renderMiniMapSVG({
    countriesGeo: geo,
    ...spec,
    accent: "#38bdf8",
    width: 640,
    height: 300,
  });

  const idA = svgA.match(/id="(mm-glow-[^"]+)"/)?.[1];
  const idB = svgB.match(/id="(mm-glow-[^"]+)"/)?.[1];
  assert.ok(idA && idB && idA !== idB, `Expected unique gradient IDs, got ${idA} vs ${idB}`);
  assert.ok(svgA.includes("<path d=\"M"), "Expected Natural Earth landmass paths in SSR SVG");
});
