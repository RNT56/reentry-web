import assert from "node:assert/strict";
import test from "node:test";
import { openStore } from "../server/store.js";
import { migratePlatform } from "../server/platform/schema.js";
import { validateBranches } from "../server/ai/contract.js";
import { createSet, observePrice, setView } from "../server/intelligence/scenarios.js";
import { observeGlobeTelemetry } from "../server/intelligence/globe-observations.js";
import { createConnectors } from "../server/intelligence/connectors.js";

test("Phase 3: validateBranches accepts verifiable telemetryTrigger and observeGlobeTelemetry triggers & invalidates deterministically", async () => {
  const db = openStore(":memory:");
  try {
    migratePlatform(db);
    db.prepare(
      "INSERT INTO users(id,username,password_hash,recovery_hash,created_at) VALUES(?,?,?,?,?)",
    ).run("u1", "tester", "hash", "rhash", Date.now());

    const branches = validateBranches([
      {
        title: "Hormuz transit shock",
        condition: "Strait of Hormuz 7d transit drops more than 25% below baseline",
        eventKey: "hormuz-shock",
        horizonDays: 60,
        invalidation: "Transit rebounds to +5% or above",
        telemetryTrigger: {
          metric: "chokepoint_delta",
          targetId: "hormuz",
          operator: "lte",
          threshold: -25,
          invalidationThreshold: 5,
        },
      },
    ]);
    assert.equal(branches[0].telemetryTrigger.metric, "chokepoint_delta");
    assert.equal(branches[0].low, 0);

    const createdAt = Date.now() - 86_400_000;
    const setId = createSet(db, "u1", "", "Macro Strait Watch", branches, null, createdAt);
    const row = db.prepare("SELECT * FROM scenario_sets WHERE id=?").get(setId);

    const mockGlobe = {
      getTelemetryMetric(spec) {
        assert.equal(spec.targetId, "hormuz");
        return {
          metric: spec.metric,
          targetId: spec.targetId,
          value: -28.4,
          unit: "%",
          asOf: Date.now() - 1000,
          sourceTitle: "IMF PortWatch 7d transit delta (Strait of Hormuz)",
          sourceUrl: "https://portwatch.imf.org/",
          verified: true,
        };
      },
    };

    const recorded = observeGlobeTelemetry(db, mockGlobe, row, Date.now());
    assert.equal(recorded.length, 1);

    await observePrice(db, null, row, Date.now(), { globe: mockGlobe });
    const view = setView(db, db.prepare("SELECT * FROM scenario_sets WHERE id=?").get(setId));
    assert.equal(view.branches[0].status.status, "triggered");
    assert.ok(view.observations.some((o) => o.kind === "telemetry" && o.value === -28.4));
    assert.ok(view.observations.some((o) => o.kind === "event" && o.key === "hormuz-shock" && o.verified));
  } finally {
    db.close();
  }
});

test("Phase 3: globe connector emits non-reentrant geoint sources with valid HTTPS URLs", async () => {
  const mockFacade = {
    getStockExposure(sym) {
      return {
        symbol: sym,
        sector: "Semiconductors",
        elevatedNodes: [{ id: "taiwan-strait", name: "Taiwan Strait", status: "elevated", reasons: ["Transit drop"] }],
        filingGeoSplits: [{ region: "Greater China", pct: 22, sourceUrl: "https://www.sec.gov/" }],
        exposures: [
          {
            id: "taiwan-strait",
            name: "Taiwan Strait",
            direction: "headwind",
            status: "elevated",
            region: "East Asia",
            reason: "Foundry chokepoint",
          },
        ],
        recentEvents: [
          {
            id: "ev-1",
            title: "Subsea cable maintenance near Luzon",
            intType: "GEOINT",
            severity: "elevated",
            nodeId: "taiwan-strait",
            publishedAt: Date.now(),
            url: "https://portwatch.imf.org/",
          },
        ],
        cyberAlerts: [],
        weatherAlerts: [],
        thermalAlerts: [],
        primarySourceUrls: ["https://portwatch.imf.org/"],
      };
    },
  };
  const connectors = createConnectors({
    market: { quote: async () => { throw Error("skip"); }, history: async () => ({ points: [] }) },
    globe: mockFacade,
    fetcher: async () => { throw Error("offline"); },
  });
  const res = await connectors.collect({ symbol: "NVDA", name: "NVIDIA" });
  const geoint = res.sources.filter((s) => s.connector === "globe");
  assert.ok(geoint.length >= 2);
  assert.ok(geoint.every((s) => s.kind === "geoint"));
  assert.ok(geoint.every((s) => typeof s.url === "string" && s.url.startsWith("https://")));
});
