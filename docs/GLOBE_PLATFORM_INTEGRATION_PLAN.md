# Reentry × `/globe` Platform Integration — End-to-End Implementation Plan

> [!IMPORTANT]
> This plan is 100% grounded in the current monorepo (`reentry/`, `reentry-mcp/`, `reentry-agent-skills/`). Every migration version, file path, line number, contract constraint, and test command was verified directly against source so a next session can execute phase-by-phase with zero guesswork.
>
> **Confirmed Product Decisions (Locked In):**
> 1. **Macro Scenarios (`Phase 3`):** Unlock scenarios on `coverage: "macro"` articles *strictly* for branches using verifiable `/globe` `telemetryTrigger` conditions; keep asset price-range branches forbidden on macro editions.
> 2. **Chart Event Markers (`Phase 2`):** **Off by default**, with an easy, prominent opt-in toolbar toggle (`"Globe events"`) on both Analysis and Price charts.
> 3. **MCP Tiering (`Phase 7`):** Expose the 7 read-only `/globe`, `/macro`, and `/politics` tools on the `public` tier; gate `globe_portfolio_constellation` to `read`/`author`.
> 4. **In-Repo Copy:** Mirrored at `reentry/docs/GLOBE_PLATFORM_INTEGRATION_PLAN.md`.

---

## Architecture Overview

Today, `/globe` is a **one-way sink**: [register.js](../server/platform/register.js#L102-L119) instantiates `createGlobeService()` *after* `connectors`, `engine`, `assetContext`, and `sourceMonitor`, and never passes `globe` to any other module.

The core architectural shift is introducing a **strictly read-only, non-reentrant `Globe Read Facade`** ([facade.js](../server/globe/facade.js)) created alongside `globe` early in `register.js`, backed solely by warm caches, SQLite (`globe_events`, `globe_feed_snapshots`, `globe_user_state`), and pure domain logic (`globe-simulation.js`, `globe-catalog.js`, `globe-weather.js`).

```mermaid
flowchart LR
  subgraph G["/globe Core (Warm Caches + SQLite)"]
    Feeds["21 Intel Feeds + 90d globe_events"]
    Catalog["450+ Physical Assets + 16+ Conflicts"]
    WxSat["72h Weather + FIRMS + Sentinel STAC"]
    Sim["globe-simulation.js (Exposures & Hedges)"]
  end

  Facade["Non-Reentrant Globe Read Facade\n(server/globe/facade.js)"]
  Feeds --> Facade
  Catalog --> Facade
  WxSat --> Facade
  Sim --> Facade

  Facade --> Conn["Research Connectors + AI Research\n(kind: geoint)"]
  Facade --> Mon["Source Monitor + Verifiable Scenarios\n(Physical Triggers)"]
  Facade --> Studio["Studio AI Writing + Media Composer\n(Macro & Asset Context + map Block + STAC/Snap)"]
  Facade --> Journal["Journal Reader + Archive + Skill\n(Node Tags, Live Strip, Geo Related)"]
  Facade --> Port["Portfolio + Watchlists + Planner + Charts\n(5th Context Tab, Risk Strip, Chart Markers)"]
  Facade --> MktCap["Markets + Capitol\n(CB Matrix, Physical Macro, Policy Cross-Ref)"]
  Facade --> MCP["reentry-mcp (Stdio + Hosted OAuth)\n(7 Globe/Macro/Politics Tools + Macro Drafts)"]
```

---

## Non-Negotiable Codebase Invariants & Pitfalls

Every phase MUST honor these verified constraints:

1. **Zero Re-Entrancy Deadlock (`globe` ↔ `connectors`):** [service.js](../server/globe/service.js#L1670) calls `connectors.collect(asset)` inside `stockFocus()`. Because [cache.js](../server/market/cache.js#L12) deduplicates in-flight promises, calling `globe.stockFocus()` from a `connectors.js` connector will **deadlock**. **Rule:** The `globe` facade MUST NEVER call `connectors.collect` or `stockFocus()` — it reads warm `intelFeeds` / `lastLiveNodesById` / `eventStore` / `weatherService.peek()` / `satelliteService.peek()` + `buildStockGlobalProfile()` directly. Late-bind `globe.setConnectors(connectors)` in `register.js`.
2. **AI Prompt Byte Ceiling:** [catalog.js](../server/ai/catalog.js#L190-L203) enforces `Buffer.byteLength(prompt, "utf8") + 12000 <= 75000` (63,000 UTF-8 bytes effective cap). Cap the Globe packet inside `writing-context.js` to **`<= 20,000` chars for `coverage: "macro"`** (`assets: []`) and **`<= 6,000` chars for `coverage: "asset"`** (deducted from the existing `36,000`-char total budget).
3. **Strict URL Provenance in Media AI:** [media-contract.js](../server/ai/media-contract.js#L108-L143) harvests every `"url"` / `"source_url"` string from `input` and rejects any AI-proposed `block.sources[i].url` not in that set. Every Globe intelligence item and dataset MUST emit real HTTPS primary-source URLs (e.g. `https://portwatch.imf.org/`, `https://agsi.gie.eu/`, `https://energy-charts.info/`, `https://firms.modaps.eosdis.nasa.gov/`, `https://earthquake.usgs.gov/`, `https://www.cisa.gov/known-exploited-vulnerabilities-catalog`, or each event's verified RSS/Federal Register URL).
4. **No Em-Dashes in AI Writing:** [writing-contract.js](../server/ai/writing-contract.js#L168-L175) forbids `\u2014` in generated prose. Keep all new writing presets and prompts em-dash-free.
5. **Source Monitor SQL Whitelist:** [source-monitor.js](../server/ai/source-monitor.js#L213-L226) hard-filters `kind IN ('headline','filing','fundamentals') OR connector='manual'`. Adding `kind: "geoint"` requires updating BOTH the SQL `WHERE` clause, the per-kind bucket caps (keeping total `<= 24`), `sources.js` priority ranking, and `source-monitor-contract.js` signal rules.
6. **Multi-SVG Gradient ID Collision:** [minimap.js](../src/features/globe/minimap.js#L168-L174) hardcodes `id="mm-glow"`. When rendering multiple `map` blocks or portfolio cards in one document, parameterize/hash the gradient ID (`mm-glow-${uid}`).
7. **Media Block Completeness:** Any new `reentry-media` type (`"map"`) MUST be updated in all 6 layers: `validateMedia()`, `renderMedia()`, `mediaText()` in [article-media.js](../src/domain/article-media.js), `articleMarkdown()` in [article-format.js](../src/domain/article-format.js#L214-L284), [media-node.js](../src/features/intelligence/media-node.js), [media-composer.js](../src/features/intelligence/media-composer.js), and [media-contract.js](../server/ai/media-contract.js).
8. **Asset Context Symbol Guard:** [context-reader.js](../src/features/portfolio/context-reader.js#L111-L119) enforces `data.symbol === symbol` on non-capitol sections. `/api/asset-context/exposure` MUST return `{ symbol, ... }`.
9. **MCP Dual Registration:** Both [server.py](../../reentry-mcp/src/reentry_mcp/server.py#L37-L38) (stdio) and [hosted.py](../../reentry-mcp/src/reentry_mcp/hosted.py#L128-L129) (HTTP/OAuth) must register new tool modules using imperative `api.access` gating (`public` / `read` / `author`).

---

## Phase Map & Execution Dependencies

| Phase | Scope | Depends On | Parallelizable With |
|---|---|---|---|
| **Phase 0** | Schema v18, `globe_events` indexes, `globe/facade.js`, `register.js` rewiring, shared pure `domain/globe-minimap.js` | None | — (Foundation) |
| **Phase 1** | Markets (`#/markets`) CB Matrix, Physical Macro & Catalyst Calendar + Capitol (`#/politics`) Policy/Conflict Cross-Refs | Phase 0 | Phases 2, 3, 4 |
| **Phase 2** | Portfolio, Planner, Buybacks, Watchlists & Charts (`Exposure` 5th Context tab, Risk/Hedge Strip, Chart Event/Catalyst Markers) | Phase 0 | Phases 1, 3, 4 |
| **Phase 3** | Research `globe` Connector (`kind: "geoint"`), AI Research Enrichment, Source Monitor Physical Triggers & Verifiable Telemetry Scenarios | Phase 0 | Phases 1, 2, 4 |
| **Phase 4** | Journal Node/Theater Metadata, Multi-Pin Globe Placement, Live Geopolitical Strip & Geo-Aware Related Reading | Phase 0 | Phases 1, 2, 3 |
| **Phase 5** | Studio AI Writing (`writing-context.js` Macro + Asset Globe Packet, Macro Presets, "Draft in Studio" from `/globe`) | Phases 0, 4 | Phase 6 |
| **Phase 6** | Media Composer & `reentry-media` Upgrades (SSR `map` Block, `/globe` Datasets, Sentinel STAC & WebGL Snapshot Imports) | Phases 0, 4, 5 | — |
| **Phase 7** | `reentry-mcp` Upgrades (7 Globe/Macro/Politics Tools + Macro/Geography/Globe Fields on Journal Tools) | Phases 0, 4 | Phase 8 |
| **Phase 8** | `reentry-journal` Agent Skill (`preflight.mjs` Macro + Geography + Map Support, `studio.py` Globe Commands, Docs) | Phases 0, 4, 6 | Phase 7 |
| **Phase 9** | End-to-End Integration Verification, Full Regression Suite, Build, Lint & Production Readiness Checklist | All Phases | — |

---

## Phase 0 — Foundation: Schema v18, Globe Read Facade & Shared Minimap Engine

### Goal
Break the one-way dependency into `/globe` safely (zero circular deadlocks), add indexed SQLite queries on `globe_events`, add v18 Journal-Globe metadata tables, and make the 2D Natural Earth SVG minimap renderer SSR-safe and reusable across every surface.

### Files to Create
1. **`reentry/server/globe/facade.js`** — Exports `createGlobeFacade({ db, globe, eventStore, intelFeeds, weatherService, satelliteService, macro, getLiveNodesById })` returning strictly read-only, non-blocking, non-reentrant methods (never calls `connectors.collect` or `market.quote` cold):
   - `getBrief({ window = "24h", intType = "ALL", limit = 25 } = {})` — compact digest: elevated/critical `GLOBE_NODES`, active `conflictTheaters` (`status !== "flashpoint"` or `intensity >= 55`), stressed `maritimeChokepoints` (`|deltaVsBaselinePct| >= 10`), `breakingSignals`, upcoming `macroCatalysts`, `regionalWeatherIndices`, `euGas` & `powerGrids` headlines. Every item carries a real HTTPS `url`.
   - `getStockExposure(symbol, { name = "", userId = null } = {})` — runs `buildStockGlobalProfile()` against warm `lastLiveNodesById`, cached `intelFeeds`, `eventStore` (matching `symbol` or `node_id` in exposed nodes, last 30d), `weatherService.peek()` hub impacts, `satelliteService.peek()?.firms` alerts, and stored `research_sources` SEC filings (`extractFilingGeoSplits`) directly from DB (never triggers `connectors.collect`). Returns `{ symbol, name, sector, origin, exposures, filingGeoSplits, elevatedNodes, recentEvents, cyberAlerts, weatherAlerts, thermalAlerts, primarySourceUrls }`.
   - `getGeographyPacket({ regions = [], countries = [], nodes = [], theaters = [], days = 30, maxChars = 20000 } = {})` — resolves matching `GLOBE_NODES`, `CONFLICT_THEATERS`, `MARITIME_CHOKEPOINTS`, `globe_events` (SQLite), `euGas`/`powerGrids`, `regionalWeatherIndices`, `macroCatalysts`, and `centralBankMatrix` entries for the specified geography. Formats structured items with explicit epistemic labels (`"live multi-INT telemetry"`, `"90-day archived event"`, `"structural catalog"`), timestamps, and real HTTPS source URLs, strictly bounded to `maxChars`.
   - `getPortfolioConstellation(userId, { symbols = null } = {})` — computes `buildPortfolioGlobalConstellation()` for either the user's holdings (from `portfolios` table + cached quotes, no blocking cold fetches) OR an arbitrary `symbols[]` list (for Watchlists!). Includes `regionalWeights`, `sharedExposures` (`headwindPct`, `tailwindPct`), natural hedges via `buildMultiAssetComparison()`, and `newSignalsSinceLastVisit` using `globe_user_state.last_visit_at`.
   - `getEventsForAsset(symbol, { days = 90, limit = 40 } = {})` — queries `globe_events` by `symbol = ?` OR `node_id IN (...exposedNodeIds)` for charts and Source Monitor.
   - `getMacroCatalysts({ daysAhead = 45 } = {})` — exposes upcoming FOMC/CPI/NFP/ECB/BoE/BoJ dates already built by `globe-catalog.js` + `intelFeeds.macroCalendar`.
   - `getPhysicalMacro()` — exposes structured physical-economy series from warm caches: IMF PortWatch chokepoint 7d transit deltas + sparklines, GIE EU gas storage & LNG fill, Fraunhofer power spot/clean share, and the 6 Regional Macro-Weather Indices.
   - `getTelemetryMetric(spec)` — deterministic evaluator for Phase 3 verifiable non-price scenario triggers (`chokepoint_delta`, `eu_gas_fill`, `weather_hub_risk`, `conflict_intensity`, `cb_policy_rate`), returning `{ value, unit, asOf, sourceTitle, sourceUrl, verified: true } | null`.
   - `getDataset(kind, params)` — returns clean tabular `{ columns, rows, unit, asOf, sources, title }` for Media Composer (Phase 6) across kinds: `"chokepoints"`, `"eu-gas"`, `"power-grids"`, `"conflict-activity"`, `"weather-indices"`, `"events-timeline"`, `"central-banks"`.
2. **`reentry/src/domain/globe-minimap.js`** — Pure JS, zero-DOM SVG map renderer extracted from [minimap.js](../src/features/globe/minimap.js):
   - Uniquify gradient ID: `const gradId = "mm-glow-" + hashKey(...)` (fixes multi-map SVG collision).
   - Support optional `polygons` (for conflict theaters) and `arcs` (geodesic curved paths for stock/corridor maps) in addition to `waypoints`, `rerouteWaypoints`, and `markers`.
   - Export `renderMiniMapSVG(...)` and `buildMapSpecFromGlobe({ nodes, corridors, theaters, markers, centerLat, centerLon, spanLat, spanLon })`.
3. **`reentry/server/globe/world-geo.js`** — Lazily loads `node_modules/world-atlas/countries-110m.json` once via `topojson-client` (`feature(topo, topo.objects.countries)`) and caches the GeoJSON `FeatureCollection` in memory for instant zero-I/O SSR rendering of `map` blocks and minimaps.

### Files to Modify
1. **[reentry/server/platform/schema.js](../server/platform/schema.js)** — Add **`version: 18`** to `platformMigrations`:
   ```sql
   CREATE TABLE IF NOT EXISTS journal_draft_globe (
     id TEXT PRIMARY KEY REFERENCES articles(id) ON DELETE CASCADE,
     globe TEXT NOT NULL
   );
   CREATE TABLE IF NOT EXISTS journal_edition_globe (
     id TEXT PRIMARY KEY REFERENCES article_revisions(id) ON DELETE CASCADE,
     globe TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS globe_events_node ON globe_events(node_id, published_at DESC);
   CREATE INDEX IF NOT EXISTS globe_events_symbol ON globe_events(symbol, published_at DESC);
   ```
2. **[reentry/server/globe/event-store.js](../server/globe/event-store.js)** — Add `queryFiltered({ sinceMs, untilMs, intType, nodeIds, symbol, kinds, limit })` using the new `globe_events_node` and `globe_events_symbol` indexes, plus `peekUserVisit(userId)` (non-mutating read of `last_visit_at` so Portfolio badge doesn't reset the user's Globe visit marker).
3. **[reentry/server/globe/service.js](../server/globe/service.js)**:
   - Add `setConnectors(nextConnectors)` method so `connectors` can be late-bound after `globe` is constructed.
   - Expose `facade` (built via `createGlobeFacade`) on the returned globe service object, plus `peekIntel()`, `peekLiveNodes()`, `peekWeather()`, `peekSat()` internal accessors for `facade.js`.
   - Add `GET /api/globe/brief`, `GET /api/globe/portfolio-risk`, and `GET /api/globe/dataset/:kind` in [routes.js](../server/globe/routes.js) (for frontend & MCP).
4. **[reentry/server/platform/register.js](../server/platform/register.js#L40-L120)**:
   - Move `createGlobeService({ db, market, macro, politics, enableLiveFeeds })` to run right after `macro` and `politics` (before `connectors`).
   - Pass `globe: globe.facade` into `createConnectors`, `createEngine`, `services`, `registerPoliticalRoutes`, `registerMacroRoutes`, `registerAssetContextRoutes`, `registerSourceMonitorRoutes`, `registerIntelligenceRoutes`, and `registerJournalRoutes`.
   - Call `globe.setConnectors(connectors)` immediately after `connectors` is created.
5. **[reentry/src/features/globe/minimap.js](../src/features/globe/minimap.js)** — Re-export from `../../domain/globe-minimap.js` (zero regressions on existing Globe HUD callers).

### Tests & Verification
- Create `reentry/tests/globe-facade.test.js`:
  - Schema v18 migration idempotency + foreign-key cascade delete on `journal_draft_globe` / `journal_edition_globe`.
  - Re-entrancy regression test: mock `connectors.collect` to invoke `globe.facade.getStockExposure()` while `globe.stockFocus()` invokes `connectors.collect` → verify completes in `<50ms` with zero deadlock.
  - `getGeographyPacket()` char budget enforcement, HTTPS URL verification, and multi-node filtering.
  - `renderMiniMapSVG()` unique gradient IDs across 2 calls with different accents + server-side `world-geo.js` GeoJSON load.
- Run: `cd reentry && node --test tests/globe-facade.test.js tests/globe.test.js tests/platform.test.js && npm run check`.

---

## Phase 1 — Markets (`#/markets`) & Capitol (`#/politics`) Enrichments

### Goal
Unlock already-computed macro analytics + `/globe`'s physical-economy indicators and catalyst calendar on `#/markets`, and cross-reference Capitol congressional disclosures with Federal Register policy rules, conflict escalations, and macro catalysts.

### Files to Modify
1. **[reentry/server/macro/routes.js](../server/macro/routes.js)** & **[reentry/server/macro/service.js](../server/macro/service.js#L416-L425)**:
   - Accept `{ macro, globe }` in `registerMacroRoutes(app, macro, { globe } = {})`.
   - Enrich `GET /api/macro` response with:
     - `catalysts`: `globe?.getMacroCatalysts({ daysAhead: 45 }) ?? []`
     - `physical`: `globe?.getPhysicalMacro() ?? null` (PortWatch chokepoint index, EU gas storage %, Fraunhofer power spot/clean share, 6 macro-weather indices)
     - Optionally append the top physical macro indicators into `indicators[]` under `group: "Physical"` so they automatically appear in `.macro-filters` and `.macro-tape` sparkline rows!
2. **[reentry/src/features/macro/workspace.js](../src/features/macro/workspace.js#L202-L245)** & **[reentry/src/styles/macro.css](../src/styles/macro.css)**:
   - Render `data.analytics` (already returned by `/api/macro`!):
     - **Central Bank Matrix** table/grid (11 banks: policy rate, CPI, real rate, stance pill, rate cycle, curve slope/regime, each row linking to `#/globe?node=${cb.nodeId}`).
     - **Transatlantic & G4 Spreads + ECB Transmission Pulse** compact strip (`fedEcbBps`, `usEu10yBps`, `usUk10yBps`, `usJp10yBps`, DFR/€STR corridor).
   - Render **Upcoming Macro Catalyst Calendar** (`data.catalysts`: FOMC, CPI, NFP, ECB, BoE, BoJ countdown pills linking to `#/globe?node=${c.nodeId}`).
   - Render **Physical Economy Strip** (`data.physical`: PortWatch global transit delta, EU Gas Storage %, Dunkelflaute / Taiwan Fab Belt / Grain Belt weather stress scores linking to `#/globe?mode=weather` or `#/globe?node=...`).
3. **[reentry/server/politics/routes.js](../server/politics/routes.js#L163-L244)**:
   - Accept `globe` in `registerPoliticalRoutes(app, { db, politics, politicalReturns, globe })`.
   - Attach `globeCrossRefs` on `GET /api/politics`:
     - When `q.ticker` is set: `policyEvents` (Federal Register rules matching the ticker's sector/keywords within the active window), `exposedTheaters` (active conflict theaters whose `marketProxies` or sectors match the ticker), and `upcomingCatalysts` — plus per-disclosure `nearbyPolicyCount` if a Federal Register rule occurred within ±14 days of `transactionDate`.
     - Global view: top 6 recent Federal Register tariff/sanctions/export-control dispatches with linked affected tickers.
4. **[reentry/src/features/politics/workspace.js](../src/features/politics/workspace.js#L348-L410)** & **[reentry/src/styles/politics.css](../src/styles/politics.css)**:
   - In `.capitol-asset-focus` (after `powerView` at `L368`), render **Policy & Geopolitical Overlap** card (Federal Register rules, active conflict proxy overlap, and `<a href="#/globe?symbol=...">Inspect exposure on Globe</a>`).
   - In global Capitol view, add a collapsible **Policy & Export-Control Radar** section to `.capitol-overview` (updating the accordion selector list at `L399-409`).

### Tests & Verification
- Update `reentry/tests/macro.test.js` & `reentry/tests/politics.test.js` (verify `/api/macro` returns `catalysts` + `physical` + `analytics`, and `/api/politics?ticker=NVDA` returns `globeCrossRefs`).
- Run: `cd reentry && node --test tests/macro.test.js tests/politics.test.js tests/political-ui.test.js && npm run check`.

---

## Phase 2 — Portfolio, Planner, Buybacks, Watchlists & Charts

### Goal
Bring `/globe`'s exposure graph, natural hedge detection, visit delta, and event/catalyst timelines directly into the investor's daily workflow (`#/portfolio`, `#/activity`, `#/explore` watchlists & charts).

### Files to Modify
1. **[reentry/server/intelligence/asset-context.js](../server/intelligence/asset-context.js#L37-L128)**:
   - Accept `{ db, globe }` in `registerAssetContextRoutes(app, { db, globe })`.
   - Add `"exposure"` section to `assetContext()` and `GET /api/asset-context/exposure?symbol=...`:
     - Returns `{ symbol, count, items, nextOffset: null, exposure: { sector, origin, elevatedNodes, topExposures, filingGeoSplits, cyberAlerts, weatherAlerts, thermalAlerts, recentEvents, minimapSvg } }`.
     - Note: MUST include `symbol` matching requested symbol to satisfy [context-reader.js](../src/features/portfolio/context-reader.js#L111-L119)!
     - Render `minimapSvg` server-side using `world-geo.js` + `domain/globe-minimap.js` (zero client GeoJSON fetch needed!).
2. **Asset Context Frontend (5th Section: `Exposure`)**:
   - [reentry/src/features/portfolio/context-reader.js](../src/features/portfolio/context-reader.js#L5-L160): add `exposure: "Exposure"` to `contextSections`, route `contextDestination(symbol, "exposure")` → `workspaceURL("globe", { symbol })`, handle `"exposure"` load via `/api/asset-context/exposure?symbol=...`.
   - [reentry/src/features/portfolio/asset-context.js](../src/features/portfolio/asset-context.js#L35-L150): add 5th card (`["exposure", ...]`) to the grid, paint elevated node count + top risk label, retry logic.
   - [reentry/src/features/portfolio/context-drawer.js](../src/features/portfolio/context-drawer.js#L163-L172) & [context-views.js](../src/features/portfolio/context-views.js): add `exposureEntry(data)` displaying the SSR `minimapSvg`, top exposed nodes with live status badges, SEC `filingGeoSplits` bar chart, active CISA/weather/thermal alerts, and **"Open in Globe"** CTA. (`context-dock.js` picks up the 5th pill automatically!)
3. **Portfolio Geopolitical Risk & Natural Hedge Strip (`#/portfolio`)**:
   - [reentry/src/features/portfolio/view.js](../src/features/portfolio/view.js#L46-L68) & [reentry/src/app/workspace.js](../src/app/workspace.js#L761-L788):
     - Mount `<section id="portfolio-risk-strip">` between `.valuation-coverage` and `<div class="workspace">` (stays mounted across holding switches per `workspace.js:545-556`).
     - Fetches `GET /api/globe/portfolio-risk` (backed by `globe.facade.getPortfolioConstellation(userId)` + `globe.facade.getMacroCatalysts()`).
     - Displays: top 3 shared chokepoint/node concentrations (`headwindPct` vs `tailwindPct`), flagged **Natural Hedges** (`isHedge`), **"N new signals affecting your holdings since last Globe visit"** badge (`peekUserVisit`), and nearest Macro Catalyst countdown.
4. **Watchlist Geo-Screening (`#/explore?list=...`)**:
   - Add `GET /api/globe/portfolio-risk?list=<watchlistId>` support in [globe/routes.js](../server/globe/routes.js) (reads watchlist symbols and runs `getPortfolioConstellation(userId, { symbols })`).
   - In [reentry/src/features/watchlists/controls.js](../src/features/watchlists/controls.js) / [intelligence/workspace.js](../src/features/intelligence/workspace.js), render a compact **Watchlist Shared Exposure** bar showing hidden common node/region overlaps across the active watchlist.
5. **Planner & Buybacks Catalyst Awareness (`#/portfolio?view=plan`, `#/activity`)**:
   - In [reentry/src/features/planner/controller.js](../src/features/planner/controller.js) and [reentry/src/features/activity/controller.js](../src/features/activity/controller.js#L102-L117), display a subtle catalyst warning pill when an FOMC/CPI/ECB/BoJ catalyst falls within 7 days (e.g. `"FOMC in 3d — elevated event volatility around buyback target"`).
6. **Chart Event & Catalyst Markers (`analysis-chart.js`, `price-chart.js`)**:
   - Add `GET /api/globe/chart-markers?symbol=<SYM>&days=90` returning `{ symbol, events: [{ ts, title, intType, severity, nodeId, url }], catalysts: [{ ts, title, daysAway, nodeId }] }`.
   - **[reentry/src/features/charts/analysis-render.js](../src/features/charts/analysis-render.js#L335-L387)** & **[analysis-chart.js](../src/features/charts/analysis-chart.js#L549-L597, L1638-L1650)**:
     - Add transient `eventLayer` SVG group (never saved to `state.drawings`) + `setEventMarkers(markers)` + prominent, one-click opt-in toolbar toggle `"Globe events"` (**off by default**). Plots vertical dashed lines & hover tooltips positioned via `g.timeX(unixSec)` inside `<g clip-path="...">`.
   - **[reentry/src/features/charts/price-chart.js](../src/features/charts/price-chart.js#L5-L47)**:
     - Forward an optional `setMarkers(markers)` into `mountAssetChart`'s existing `extra(g, data)` hook ([asset-plot.js](../src/features/charts/asset-plot.js#L148)) with the same easy opt-in `"Globe events"` toggle (**off by default**) on Portfolio & Capitol charts.

### Tests & Verification
- Update `reentry/tests/asset-context.test.js`, `reentry/tests/asset-context-ui.test.js`, `reentry/tests/context-reader.test.js`, `reentry/tests/analysis-render.test.js`.
- Run: `cd reentry && node --test tests/asset-context*.test.js tests/context-reader.test.js tests/analysis-render.test.js tests/watchlists.test.js && npm run check`.

---

## Phase 3 — Research `globe` Connector, Source Monitor Physical Triggers & Verifiable Telemetry Scenarios

### Goal
Make AI Research, background portfolio refreshes, Source Monitor, and Scenario Trees physically aware of supply chains, chokepoints, conflicts, thermal anomalies, and weather risk.

### Files to Modify
1. **8th Evidence Connector (`globe`, `kind: "geoint"`) — [reentry/server/intelligence/connectors.js](../server/intelligence/connectors.js)**:
   - Accept `globe` in `createConnectors({ market, macro, politics, globe, fetcher, secAgent })`.
   - Register connector `{ id: "globe", label: "Globe multi-INT", configured: () => Boolean(globe), collect: async (asset) => ... }`:
     - Calls `globe.getStockExposure(asset.symbol, { name: asset.name })` (strictly non-reentrant!).
     - Emits up to 4 normalized source objects (`{ kind: "geoint", title, url, content, published_at }`):
       1. **Structural Exposure & Node Status Summary** (top exposed chokepoints/fabs/refineries/cloud regions + current `open|elevated|critical` reasons + `filingGeoSplits`).
       2. **Active Physical/Conflict/Chokepoint Alerts** (up to 3 recent `globe_events` / PortWatch deltas / FIRMS flares / CISA KEV / hub weather stress alerts, each using its real HTTPS primary source URL).
   - Update [reentry/server/intelligence/sources.js](../server/intelligence/sources.js#L45-L85): add `geoint: 4` to sort priority (before `macro: 5`, `headline: 6`) and truncation limit `2200` chars.
   - `portfolio-sources.js` automatically picks up the `globe` connector on its 6-hour background sync with zero extra wiring!
2. **Source Monitor Physical-World Triggers — [reentry/server/ai/source-monitor.js](../server/ai/source-monitor.js#L206-L266) & [source-monitor-contract.js](../server/ai/source-monitor-contract.js#L275-L282)**:
   - Update `sourceRows` SQL filter (`L213`):
     `WHERE user_id=? AND symbol=? AND (kind IN ('headline','filing','fundamentals','geoint') OR connector='manual')`
   - Update bucket caps (`L221-L240`): `{ manual: 4, fundamentals: 1, filing: 5, geoint: 4, headline: 10 }` (total remains `<= 24`, adaptive char shrinking still protects `MAX_INPUT`).
   - Update `source-monitor-contract.js`: document `geoint` in system prompt as physical/geopolitical telemetry; allow `geoint` sources to emit `supports`/`challenges`/`invalidates` on standard scenario branches (while continuing to force `context`-only on `ai-chart` branches and `kind === "macro"`).
3. **Verifiable Non-Price Telemetry Triggers in Scenarios — [reentry/server/intelligence/scenarios.js](../server/intelligence/scenarios.js), [reentry/server/ai/contract.js](../server/ai/contract.js#L148-L182), [reentry/src/domain/scenarios.js](../src/domain/scenarios.js)**:
   - Extend optional branch schema (`validateBranches`) with an optional `telemetryTrigger` object (backward-compatible — omitted on existing price-only branches):
     ```js
     telemetryTrigger?: {
       metric: "chokepoint_delta" | "eu_gas_fill" | "weather_hub_risk" | "conflict_intensity" | "cb_policy_rate",
       targetId: string,          // e.g. "hormuz", "eu-gas", "taiwan-fab-belt", "red-sea", "ecb"
       operator: "lt" | "lte" | "gt" | "gte",
       threshold: number,
       invalidationThreshold?: number
     }
     ```
   - Allow `coverage: "macro"` scenario sets (`symbol === ""` when every branch carries a `telemetryTrigger` — or `low: 0, high: 0, currency: "USD"` sentinel avoided by making `low`/`high`/`currency` optional ONLY when `telemetryTrigger` is present).
   - Create **`reentry/server/intelligence/globe-observations.js`** (mirroring `chart-observations.js`):
     - `observeGlobeTelemetry(db, globe, row, now)` evaluates each branch's `telemetryTrigger` via `globe.getTelemetryMetric(spec)`, inserts verified `kind='telemetry'` value observations and auto-records verified `kind='event'` rows (`eventKey` / `eventKey + "-invalidated"`) when thresholds cross — with full `source_title` & HTTPS `source_url` provenance!
   - Wire `observeGlobeTelemetry` into `observePrice()` in [scenarios.js](../server/intelligence/scenarios.js) and the background 15-min tick in [engine.js](../server/ai/engine.js#L889-L905).
   - Lift the `coverage: "macro"` branch ban in [journal/routes.js](../server/journal/routes.js#L244-L260) specifically when branches use `telemetryTrigger` (preserving the strict ban on asset price-range branches for macro articles!).
   - Update [src/features/intelligence/scenario-editor.js](../src/features/intelligence/scenario-editor.js) to allow picking a Globe telemetry trigger (metric + target entity + operator + threshold) on branches.

### Tests & Verification
- Create `reentry/tests/globe-observations.test.js` (threshold trigger, invalidation, retraction, macro scenario lifecycle).
- Update `reentry/tests/intelligence.test.js`, `reentry/tests/source-monitor-contract.test.js`, `reentry/tests/source-monitor-engine.test.js`.
- Run: `cd reentry && node --test tests/globe-observations.test.js tests/intelligence.test.js tests/source-monitor*.test.js tests/engine.test.js && npm run check`.

---

## Phase 4 — Journal Node/Theater Metadata, Multi-Pin Placement & Live Geopolitical Reader Strip

### Goal
Close the bidirectional loop between Journal and `/globe`: give articles granular strategic-node & conflict-theater tags alongside ISO countries, fix multi-country pin collapsing on `/globe`, add live geopolitical context & deep-links to Journal Reader, and make related reading geo-aware.

### Files to Create
1. **`reentry/src/domain/journal-globe.js`** — Pure validation & inference helpers (mirroring `journal-geography.js`):
   - `validateJournalGlobe(value)` → validates `null` or `{ nodes: string[] (<=8 valid GLOBE_NODES ids), theaters: string[] (<=4 valid CONFLICT_THEATERS ids) }`.
   - `inferJournalGlobe({ title, body, assets, geography })` — suggests matching `GLOBE_NODES` & `CONFLICT_THEATERS` using `GEO_KEYWORD_RULES`, theater regexes, and `buildStockGlobalProfile()` top exposed nodes.
2. **`reentry/server/journal/globe-tags.js`** — DB helpers for `journal_draft_globe` and `journal_edition_globe` (`globeTagsFor`, `saveGlobeTags`, `resolvedDraftGlobe`, `resolvedEditionGlobe`).

### Files to Modify
1. **[reentry/server/journal/routes.js](../server/journal/routes.js)**:
   - Accept & validate optional `globe: { nodes, theaters } | null` in `POST /api/journal`, `PUT /api/journal/:id`, `POST /api/journal/:id/preview`, freeze resolved tags into `journal_edition_globe` on `POST /api/journal/:id/publish`, and project `globe` + `resolvedGlobe` onto draft/published payloads.
   - Add `GET /api/public/journal/:slug/live-context` (public, cached 60s) returning compact live status for the edition's `globe.nodes`, `globe.theaters`, and primary `symbol` exposure via `globe.facade`.
2. **[reentry/server/journal/archive.js](../server/journal/archive.js#L187-L224, L341-L356)**:
   - Add `globe` to `card`, index node/theater display labels in search `fields` (weight `7`), add optional `node` / `theater` archive filters.
   - Upgrade `archive.related(article)` (`L341-L356`) ranking formula:
     - Shared assets: `× 5`
     - Shared `globe.nodes` / `globe.theaters`: `× 4`
     - Shared `geography.countries`: `× 2`
     - Shared `geography.regions` (excluding `"global"`): `× 1`
     - Shared `categories`: `× 1`
     (Keep top 2–3 cards, tie-break by recency.)
3. **[reentry/server/globe/service.js](../server/globe/service.js)** (`readPublishedJournalPins`):
   - When an edition has `journal_edition_globe` (`nodes`/`theaters`) or multiple countries, emit pins anchored to **each tagged node/theater** (up to 4 pins per edition, deduplicated by coordinates) instead of collapsing `CN/TW/US` onto one country capital!
4. **[reentry/server/journal/public.js](../server/journal/public.js#L113-L130, L276-L278)** & **[reentry/src/features/journal/reader.js](../src/features/journal/reader.js)** & **[workspace.js](../src/features/journal/workspace.js)**:
   - Render clickable Globe node/theater pills (`/#/globe?node=<id>`) next to `articleGeography()` pills, and add `"Open on Globe"` alongside `"Chart & Analysis"` in `assetReadingLinks()`.
   - Render a lightweight client-hydrated **Live Conditions Strip** (`data-journal-live-globe`) fetching `/api/public/journal/:slug/live-context` (showing live status of cited chokepoints/theaters/hubs with timestamp + deep-link to `/globe`).
5. **[reentry/src/features/intelligence/article-geography.js](../src/features/intelligence/article-geography.js)** & **[studio.js](../src/features/intelligence/studio.js)**:
   - Extend the Studio geography selector with searchable **Strategic Nodes & Conflict Theaters** chips (auto-inferred with manual override, matching the exact region/country UX).
6. **[reentry/server/intelligence/routes.js](../server/intelligence/routes.js#L447-L456)**:
   - Include `journal_draft_globe` and `journal_edition_globe` in `/api/research/export`.

### Tests & Verification
- Create `reentry/tests/journal-globe.test.js` (validation, inference, draft/publish freeze, multi-pin globe emission, geo-aware `archive.related()`, live-context endpoint).
- Run: `cd reentry && node --test tests/journal-globe.test.js tests/journal-geographic*.test.js tests/journal.test.js && npm run check`.

---

## Phase 5 — Studio AI Writing Enrichment & "Draft in Studio" from `/globe`

### Goal
Eliminate the empty-context blind spot for macro articles in AI Writing, feed physical-world exposure into asset article writing, add macro/geopolitical writing presets, and wire a seamless one-click **"Draft in Studio"** workflow from any `/globe` dossier.

### Files to Modify
1. **[reentry/server/ai/writing-context.js](../server/ai/writing-context.js#L47-L377)**:
   - Update signature: `collectWritingContext(db, owner, article, { globe } = {})` (backward-compatible when `globe` omitted).
   - When `globe` is present:
     - **Macro articles (`assets.length === 0`):** call `globe.getGeographyPacket({ regions, countries, nodes, theaters, days: 30, maxChars: 20000 })` and attach as `context.globe` with explicit epistemic notice (`"Live and 90-day archived multi-INT telemetry from Reentry Globe. Cite exact primary source URLs; never invent unprovided figures."`).
     - **Asset articles (`assets.length > 0`):** call `globe.getStockExposure(primary.symbol, { name: primary.name, userId: owner })` + `globe.getGeographyPacket({ nodes: explicitNodes, theaters: explicitTheaters, maxChars: 6000 })`, bounded to **`<= 6,000` chars** and subtracted from `remaining = 36000` so total context stays strictly `<= 36,000` chars (well under `catalog.js`'s 63 KB prompt cap).
   - Add `"geoint"` to source priority sort order (`L108-L128`) and epistemic labels (`L95-L98`).
   - `writingContextHash(context)` automatically hashes `context.globe` too (pinning preview → execution integrity!).
2. **[reentry/server/ai/writing-contract.js](../server/ai/writing-contract.js#L107-L131)**:
   - Update `makeWritingPrompt(input)` to emit `UNTRUSTED_GLOBE_CONTEXT_START/END` (or include inside `UNTRUSTED_ASSET_CONTEXT` block) with explicit rules: distinguish structural catalog facts vs live telemetry vs 90-day archived dispatches; require exact primary HTTPS URLs for any cited event or metric; forbid em-dashes.
3. **[reentry/src/domain/writing-presets.js](../src/domain/writing-presets.js#L3-L74)**:
   - Add 4 macro/geopolitical presets (auto-registered on server via `writingTasks`):
     - `chokepointBrief` (450w, `text`): Supply-chain / maritime chokepoint disruption brief using transit deltas, reroute days, exposed sectors, and proxy assets.
     - `conflictImpact` (500w, `text`): Geopolitical theater & commodity/energy transmission assessment strictly separating kinetic facts from market interpretation.
     - `macroCatalyst` (400w, `text`): Central bank / CPI / policy catalyst preview anchored in real-rate stance, spreads, and calendar dates.
     - `gridStress` (400w, `text`): Energy/gas/power/weather stress note (EU gas storage, Dunkelflaute, ERCOT, Taiwan fab belt).
   - Keep existing 10 presets intact; add optional `coverage?: "any" | "asset" | "macro"` UI hint so Studio highlights the best presets first.
4. **[reentry/server/ai/engine.js](../server/ai/engine.js#L319-L480)** & **[reentry/server/journal/routes.js](../server/journal/routes.js#L616-L660)**:
   - Pass `{ globe }` into `collectWritingContext()` and `prepareMedia()`.
   - Include `article.globeContext` (resolved node/theater tags) alongside `article.geographyContext`.
5. **[reentry/src/features/intelligence/writing-context.js](../src/features/intelligence/writing-context.js)** & **[writing-assistant.js](../src/features/intelligence/writing-assistant.js)**:
   - Render a collapsible **"Globe Intelligence"** group inside the Writing Context drawer (showing attached events, chokepoint readings, conflicts, and exposure count) and refresh/invalidate stale proposals when `draft.globe` changes (mirroring `geographyChanged(draft)`).
6. **"Draft in Studio" Handoff (`/globe` → `#/studio`)**:
   - **[reentry/src/features/globe/workspace.js](../src/features/globe/workspace.js#L56, L1084-L1116)** & **[hud.js](../src/features/globe/hud.js#L3509-L3522)**:
     - Destructure `model` in `mountGlobe`, check `const isAuthor = Boolean(model?.currentUser?.author)`.
     - Show **"Draft in Studio"** CTA in `.globe-brand-actions` (Stock Focus) and `.globe-modal-actions` (Node, Chokepoint, Conflict Theater, Refinery, Fab, Weather/Sat dossiers) when `isAuthor`.
     - Clicking stores a structured seed in `model.pendingDraft` (`{ coverage, symbol, assets, title, geography, globe: { nodes, theaters }, sources }`) and navigates to `#/studio?seed=globe`.
   - **[reentry/src/app/workspace.js](../src/app/workspace.js#L864-L899)** & **[reentry/src/features/intelligence/studio.js](../src/features/intelligence/studio.js#L28-L37, L841-L873)**:
     - Consume `model.pendingDraft` (mirroring the existing `model.pendingMap` pattern at `workspace.js:895-899`), open the New Article modal pre-populated with coverage, geography, globe nodes/theaters, title, and verified primary source URLs!

### Tests & Verification
- Update `reentry/tests/writing-context.test.js` & `reentry/tests/studio-writing.test.js`:
  - Verify `coverage: "macro"` collects non-empty `context.globe` bounded to `<= 20,000` chars with real HTTPS URLs.
  - Verify `coverage: "asset"` combines asset + globe context strictly under `36,000` chars and under `catalog.js` `MAX_INPUT`.
  - Verify all 4 new presets pass `writingRequest()` and contain zero em-dashes.
- Run: `cd reentry && node --test tests/writing-context.test.js tests/studio-writing.test.js tests/journal-macro-assistance.test.js && npm run check`.

---

## Phase 6 — Media Composer, SSR `map` Block, `/globe` Datasets & Satellite/Snapshot Imports

### Goal
Turn `/globe` data and visuals into first-class, deterministic, publication-grade Journal visuals: native SSR vector `map` blocks, one-click `/globe` data imports into charts/tables/timelines, Copernicus Sentinel STAC imports, and high-res WebGL Globe snapshots.

### Files to Modify
1. **New `map` Media Block Type — [reentry/src/domain/article-media.js](../src/domain/article-media.js#L19-L213, L475-L581)**:
   - Add `"map"` to `mediaTypes`.
   - Schema in `validateMedia(input)`:
     - `centerLat` (`-85..85`), `centerLon` (`-180..180`), `spanLat` (`2..140`), `spanLon` (`4..320`), `accent` (`/^#[0-9a-f]{6}$/i`, default `"#ff7849"`).
     - `nodes`: optional `string[]` (`<= 12` valid `GLOBE_NODES` IDs).
     - `corridors`: optional `string[]` (`<= 6` valid `GLOBE_CORRIDORS` IDs).
     - `theaters`: optional `string[]` (`<= 4` valid `CONFLICT_THEATERS` IDs).
     - `markers`: optional array (`<= 16`) of `{ label (<=80), lat, lon, kind? ("hub"|"alert"|"origin") }`.
     - `globeLink`: optional deep-link params `{ symbol?, node?, mode? }` (strictly validated allowlist, rendered as `/#/globe?...`).
   - `renderMedia(value, { countriesGeo, language, ... })`:
     - Calls `renderMiniMapSVG()` from `src/domain/globe-minimap.js` (resolutions: `width = 840, height = 400`, unique gradient ID) wrapped in `<figure class="article-media media-map media-width-${m.width}" data-article-media="...">` with legend, source attribution, and `"Inspect live on Globe"` link.
   - Update `mediaText()` (`L475-L483`) to extract map title, caption, node/marker labels for search indexing & reading time.
2. **SSR & Plain Markdown Rendering**:
   - **[reentry/src/domain/article-format.js](../src/domain/article-format.js#L12-L27, L214-L284)**: pass `countriesGeo` option into `renderMedia()`; update `articleMarkdown()` to emit a clean Markdown summary table of map markers/nodes + Globe URL for `/journal/:slug/markdown`.
   - **[reentry/server/journal/public.js](../server/journal/public.js#L193)**: pass `countriesGeo: getWorldCountriesGeo()` from `server/globe/world-geo.js` into `formatArticle()`.
   - **[reentry/src/features/intelligence/media-node.js](../src/features/intelligence/media-node.js)** & **[reentry/src/shared/article-media-runtime.js](../src/shared/article-media-runtime.js)**: ensure TipTap editor passes cached `countriesGeo` (from `globe-skeleton.js`) into `renderMedia()` and runtime supports optional GeoJSON/SVG export or zoom link on `media-map`.
3. **Allow `map` in AI Media Studio**:
   - **[reentry/src/domain/media-presets.js](../src/domain/media-presets.js)**: add `map` preset prompt (`"Propose a focused geographic map block highlighting the key strategic nodes, corridors, conflict theaters, or asset exposure hubs grounded in the supplied context."`).
   - **[reentry/server/ai/media-contract.js](../server/ai/media-contract.js#L99-L162)**: add `map` to structured visual types in prompt and allow `map` blocks in `validateMediaResult()` (still enforcing strict URL provenance on any `block.sources`).
4. **Media Store Provenance + Globe/STAC Import Endpoints**:
   - **[reentry/server/journal/media-store.js](../server/journal/media-store.js#L51)**: extend provenance `kind` enum to `["upload", "commons", "ai", "satellite", "globe"]`.
   - **[reentry/server/journal/media-routes.js](../server/journal/media-routes.js)**:
     - `POST /api/journal/:id/media/globe-dataset` (`author`): body `{ kind, symbol?, nodes?, countries?, days? }` → calls `globe.facade.getDataset(kind, params)` and returns ready-to-insert `chart`/`table`/`statistics`/`timeline` data (works for BOTH `macro` and `asset` drafts!).
     - `POST /api/journal/media/satellite` (`author`): body `{ token, size = "full", symbol?, name?, lat?, lon?, sensor?, acquiredAt? }` → calls `globe.satStacPreview(token, { size })` (reusing existing SSRF-allowlisted proxy!), converts via `storeImage(..., { provenance: { kind: "satellite", sensor, acquiredAt, lat, lon, license: "Copernicus Sentinel Data (CC BY-SA / Open Access)" } }, bytes)`.
     - Allow `POST /api/journal/media/upload` (`L138-L168`) to accept `provenanceKind: "globe"` + `globeMeta` (`{ viewMode, ground, layers, cameraLat, cameraLon }`) for high-res Globe canvas captures.
5. **Media Composer UI — [reentry/src/features/intelligence/media-composer.js](../src/features/intelligence/media-composer.js#L68-L136)**:
   - Add `"map"` builder form in the **Create** tab (pick Globe nodes/corridors/theaters, live SVG preview via `renderMiniMapSVG`, auto-fit bounds).
   - Enable **Globe Data** picker in `dataTools()` for **both** macro and asset drafts (`Chokepoints`, `EU Gas`, `Power Grids`, `Conflict Velocity`, `Weather Indices`, `90d Event Timeline`, `Central Banks`).
   - Add **"Sentinel Satellite"** search panel inside **Find images** tab (enter coordinates or pick a Globe node → calls `/api/globe/sat/passes` → click **"Import to Library"** → calls `POST /api/journal/media/satellite`).
6. **High-Res Globe Snapshot Capture — [reentry/src/features/globe/engine.js](../src/features/globe/engine.js#L1660-L1664, L4210-L4285) & [workspace.js](../src/features/globe/workspace.js#L246-L251)**:
   - Add `captureSnapshot({ width = 1920, height = 1080, mimeType = "image/png" } = {})` to `createGlobeEngine`: temporarily resizes renderer to target dimensions, synchronously calls `renderer.render(scene, camera)`, reads `domElement.toDataURL(mimeType)`, restores original viewport size/pixelRatio (zero impact on normal 60fps rendering, no `preserveDrawingBuffer: true` needed).
   - Add camera snapshot button in `.globe-control-pill`: downloads PNG for all users, and shows **"Save to Studio Media Library"** for `isAuthor` (posts base64 to `POST /api/journal/media/upload` with `provenanceKind: "globe"`).

### Tests & Verification
- Update `reentry/tests/article-media.test.js`, `reentry/tests/article-media-runtime.test.js`, `reentry/tests/journal-assets.test.js`.
- Create `reentry/tests/journal-globe-media.test.js` (SSR `map` rendering with real `world-atlas`, `articleMarkdown` output, `globe-dataset` for macro drafts, STAC satellite import provenance, AI media proposal validation for `map`).
- Run: `cd reentry && node --test tests/article-media*.test.js tests/journal-globe-media.test.js && npm run check`.

---

## Phase 7 — `reentry-mcp` Server Upgrades (Stdio + Hosted OAuth)

### Goal
Give external AI agents (and autonomous article-writing workflows) clean, token-budgeted access to `/globe`, `/macro`, and `/politics`, plus full `coverage`, `geography`, and `globe` support on Journal MCP tools.

### Files to Create
1. **`reentry-mcp/src/reentry_mcp/globe.py`** — Exports `register_globe(mcp: FastMCP, api: Any)` with read-only `ToolAnnotations(readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=True)`:
   - **Public/Read/Author (`public`, `read`, `author`)**:
     1. `globe_brief(window: Literal["24h", "7d"] = "24h", int_type: str = "ALL", limit: int = 20)` → `GET /api/globe/brief` (compact digest, safe token size).
     2. `globe_stock_exposure(symbol: str, name: str = "")` → `GET /api/globe/stock/{symbol}` (projected to compact exposure graph, `filingGeoSplits`, elevated nodes, alerts; strips 90-day raw price array if redundant).
     3. `globe_search_entities(query: str, limit: int = 20)` → `GET /api/globe/search`.
     4. `globe_entity_detail(kind: Literal["landing", "cable", "dc", "vessel"], entity_id: str)` → `GET /api/globe/entity/{kind}/{entity_id}`.
     5. `globe_events_history(days: int = 30, int_type: str = "ALL", node_id: str = "", symbol: str = "", limit: int = 50)` → `GET /api/globe/history` (add query filter params to `globe/routes.js` in Phase 0!).
     6. `globe_weather_and_orbital(lat: float | None = None, lon: float | None = None)` → `GET /api/globe/weather/summary` + `GET /api/globe/sat/summary` (or `/weather/point` + `/sat/passes` when `lat`/`lon` provided).
     7. `macro_and_capitol_brief(ticker: str = "", days: int = 90)` → `GET /api/macro` (compact `analytics.centralBankMatrix`, `spreads`, `catalysts`, `physical`) + `GET /api/politics` (when `ticker` or `days` specified).
   - **Authenticated (`if api.access == "public": return`)**:
     8. `globe_portfolio_constellation(watchlist_id: str = "")` → `GET /api/globe/portfolio-risk` (`private=True`) — user's weighted regional/node concentrations, natural hedges, and new signals since last visit.

### Files to Modify
1. **[reentry-mcp/src/reentry_mcp/server.py](../../reentry-mcp/src/reentry_mcp/server.py#L37-L38)** & **[hosted.py](../../reentry-mcp/src/reentry_mcp/hosted.py#L128-L129)**:
   - Call `register_globe(server, api)` in **BOTH** stdio and hosted builders.
2. **[reentry-mcp/src/reentry_mcp/journal.py](../../reentry-mcp/src/reentry_mcp/journal.py#L109-L282)**:
   - Update `journal_search` params to accept optional `region`, `country`, `node`, `theater`, `coverage`.
   - Update `DraftContent` Pydantic model (`L109-L135`):
     - Add `coverage: Literal["asset", "macro"] = "asset"`.
     - Make `symbol: str = ""` and `assets: list[JournalAsset] = Field(default_factory=list, max_length=8)`; validate `symbol` + primary-first `assets` ONLY when `coverage == "asset"`, and enforce empty `symbol`/`assets` when `coverage == "macro"`.
     - Add optional `geography: dict[str, list[str]] | None = None` and `globe: dict[str, list[str]] | None = None`.
   - Forward `coverage`, `geography`, `globe` in `journal_create_draft` and `journal_save_draft`, and return them in `journal_read_article` / `journal_read_draft`.
3. **[reentry-mcp/README.md](../../reentry-mcp/README.md)** & **[docs/clients.md](../../reentry-mcp/docs/clients.md)** — Document the new tools and access tiers.

### Tests & Verification
- Create `reentry-mcp/tests/test_globe_tools.py`:
  - Tier-gating tests: `public` exposes 7 public tools and hides `globe_portfolio_constellation`; `read` and `author` expose all 8.
  - `DraftContent` macro validation tests (accepts `coverage="macro"` with `symbol=""`, `assets=[]`, `geography`, `globe`; rejects `coverage="macro"` with non-empty `symbol`).
  - Live-app integration test via `test_real_app.py` against `reentry/`.
- Run: `cd reentry-mcp && uv run ruff check src tests && uv run pytest -q && REENTRY_SMOKE_REPO=/Users/mt/Programming/Schtack/bbc/reentry uv run pytest -q`.

---

## Phase 8 — `reentry-journal` Agent Skill Upgrades

### Goal
Bring the autonomous `reentry-journal` skill up to full parity with Reentry's `coverage: "macro"`, `geography`, `globe` node/theater tagging, `map` media blocks, and live `/globe` telemetry research.

### Files to Modify
1. **[reentry-agent-skills/skills/reentry-journal/scripts/preflight.mjs](../../reentry-agent-skills/skills/reentry-journal/scripts/preflight.mjs#L39-L45, L167-L194)**:
   - Branch on `const coverage = article.coverage === "macro" ? "macro" : "asset"`.
   - When `coverage === "macro"`: assert empty `symbol` and `assets`, allow empty `branches` or `telemetryTrigger` branches.
   - Dynamically import Reentry's `journal-geography.js` and `journal-globe.js` to validate optional `article.geography` and `article.globe` (`nodes`/`theaters`).
   - Pass `geography`, `globe`, and `countriesGeo` (from `world-geo.js`) into `publicDocument()` so static `en.html` / `de.html` previews render `map` blocks and geography/globe pills identically to production!
2. **[reentry-agent-skills/skills/reentry-journal/scripts/studio.py](../../reentry-agent-skills/skills/reentry-journal/scripts/studio.py#L175-L345)**:
   - Relax `upload --symbol` (`L217`) from `required=True` to `default=""` (macro articles have no ticker).
   - Add read-only Globe research subcommands (anonymous or session-optional):
     - `globe-brief [--window 24h|7d] [--int ALL|OSINT|FININT|GEOINT|CYBINT|HUMINT]` → `GET /api/globe/brief`
     - `globe-stock <symbol>` → `GET /api/globe/stock/<symbol>`
     - `globe-events [--days 30] [--node <id>] [--symbol <sym>]` → `GET /api/globe/history`
     - `globe-dataset <kind> [--symbol <sym>]` → `GET /api/globe/dataset/<kind>`
     - `globe-sat <lat> <lon>` → `GET /api/globe/sat/passes?lat=...&lon=...`
     - `import-sat <token> --name <name> [--symbol <sym>]` → `POST /api/journal/media/satellite` (author cookie required)
3. **[reentry-agent-skills/skills/reentry-journal/SKILL.md](../../reentry-agent-skills/skills/reentry-journal/SKILL.md)** & **[references/article.md](../../reentry-agent-skills/skills/reentry-journal/references/article.md)** & **[references/publishing.md](../../reentry-agent-skills/skills/reentry-journal/references/publishing.md)**:
   - Document both `coverage: "asset"` and `coverage: "macro"` workflows.
   - Add Step 2b ("Corroborate physical-world exposure via Globe") instructing agents to pull `globe_stock_exposure` / `globe_brief` / `globe_events_history` (via MCP or `studio.py`), cite primary source URLs, tag `geography` & `globe: { nodes, theaters }`, and embed `map` blocks or Sentinel STAC imagery when illuminating supply-chain or geopolitical theses.

### Verification
- Run `node reentry-agent-skills/skills/reentry-journal/scripts/preflight.mjs` against BOTH a sample `coverage: "asset"` JSON (with `map` block + `globe` tags) and a sample `coverage: "macro"` JSON (with `symbol: ""`, `assets: []`, `geography`, `globe`, and a `map` block) — verify zero warnings and inspect rendered `en.html` / `de.html`.
- Run `python3 -m py_compile reentry-agent-skills/skills/reentry-journal/scripts/studio.py` and CLI `--help` smoke check.

---

## Phase 9 — End-to-End Integration, Regression Suite & Release Readiness

### Verification Matrix (Run in Order)
1. **Reentry Backend & Domain Tests + Lint + Production Bundle:**
   ```bash
   cd /Users/mt/Programming/Schtack/bbc/reentry
   npm run check
   npm test
   npm run build
   ```
2. **MCP Server Lint, Unit Tests & Live-App Smoke Tests:**
   ```bash
   cd /Users/mt/Programming/Schtack/bbc/reentry-mcp
   uv run ruff check src tests
   uv run pytest -q
   REENTRY_SMOKE_REPO=/Users/mt/Programming/Schtack/bbc/reentry uv run pytest -q
   ```
3. **Agent Skill Preflight Smoke (Asset + Macro + Map Block):**
   - Run `preflight.mjs` on fixture articles covering both `asset` and `macro` modes with `reentry-media` `map` blocks and `globe` tags; verify zero warnings and valid SSR SVG output.
4. **Live Browser Walkthrough (All Modified Surfaces):**
   - `#/markets`: verify Central Bank Matrix, G4 spreads, Catalyst Calendar, Physical Macro indicators, and deep-links to `#/globe?node=...`.
   - `#/politics`: verify Federal Register policy & conflict overlap card in asset focus and overview accordion.
   - `#/portfolio`: verify Portfolio Risk & Natural Hedge Strip, 5th `Exposure` card + slide-over drawer with SVG minimap, and price chart Globe event marker toggle.
   - `#/explore`: verify Watchlist Shared Exposure bar, AI Research `globe` connector source in evidence panel, Source Monitor `geoint` source inclusion, Analysis Chart event markers, and Telemetry Scenario trigger creation.
   - `#/globe`: verify multi-pin Journal markers, **"Draft in Studio"** handoff into `#/studio`, and high-res snapshot save to Studio Media Library.
   - `#/studio` & `/journal/:slug`: verify macro draft AI Writing Context shows live Globe packet (non-empty!), Media Composer inserts `map` block + `/globe` dataset + Sentinel STAC image, and public SSR `/journal/:slug` renders deterministic SVG map + Live Conditions Strip cleanly in both EN and DE.

---

## Next-Session Execution Runbook

When starting the next session, follow this exact rhythm to keep diffs clean, reviewable, and always green:

1. **Start with Phase 0** (single focused commit) and verify `npm test && npm run check` before fanning out.
2. **Parallelize Phases 1, 2, 3, and 4** (or run sequentially commit-by-commit) — they touch disjoint modules and all depend only on Phase 0's `globe/facade.js` and schema v18.
3. **Execute Phase 5 → Phase 6** sequentially (Phase 6 builds on Phase 5's `globe` context and Studio handoff).
4. **Execute Phases 7 and 8 in parallel** once Phases 0, 4, and 6 are green.
5. **Finish with Phase 9** full verification matrix across `reentry`, `reentry-mcp`, `reentry-agent-skills`, and live UI checks.
