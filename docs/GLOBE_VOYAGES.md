# Reentry Globe · A voyage users can verify

11 December 2026 · [Full review](GLOBE_FIDELITY_REVIEW.md) · Design proposal · [Implementation and verification notes](GLOBE_UPGRADE.md)

**Make every plotted point accountable.** A reported position is where an AIS source placed a vessel at a specific time. A current position between reports is an estimate. A declared next port can change. Coverage can end before departure or in mid-ocean. These limits prevent a guarantee of perfect real-world tracking. Reentry can require every visible assertion to carry evidence, show the supplied precision faithfully and refuse to invent missing facts. This is an analytical view, unsuitable for navigation.

## What selection should feel like

1. **Pick anywhere.** Search, map, directory, link and ticker rail resolve to the same vessel. Immediately pin the last accepted report, time, source and uncertainty. If a location is pending, show the name and a loading state in place. Keep the camera still until a valid coordinate arrives.
2. **See the leg.** Keep the user's zoom. Draw the available wake toward the ship, highlight the last supported departure, and show the next port when resolved. Give an explicit **Fit voyage** action. A route extending beyond the horizon gets a complete linked inset and a discreet edge direction cue. Never project through the planet.
3. **Read the answer first.** The top of the card is “Last port → next port,” confidence per endpoint, last fix time, source age, reported speed/course, observed miles, remaining estimate, ETA range and route basis. Identity, draught, linked assets, nearby hubs, weather and satellite passes remain below. A missing field has a short reason and an expandable evidence trail.
4. **Inspect or follow.** Offer Follow, Fit voyage, Replay and Sources. Tapping the history selects the nearest actual report and shows UTC, speed and confidence. Explicitly stop at a gap with duration and “Jump to next report.” Live updates buffer during replay. Return to latest is one action. Drag releases follow. Back restores previous camera, filters, directory and scroll.
5. **Leave cleanly.** Clear the previous route, in-flight work, label reservations and follow state on switch or dismissal. Preserve the selected ship through a coverage or sampling change with an age badge. Show a stale report only at its recorded place.

| Visual grammar | Meaning and behavior |
|---|---|
| Solid high-contrast line with a dark casing | Track between accepted, contiguous reports. Show actual sample dots on inspection. Lines between fixes are approximations. |
| Hollow endpoints and open water between them | Reception gap. Display duration and optional straight separation in the evidence panel. Exclude from observed miles. |
| Center dot and directional hull | Report anchor and known bow heading. A separate short arrow shows course over ground for a labeled duration. Use an unoriented marker for unknown direction. |
| Hollow ghost and uncertainty envelope | Optional short estimate with horizon and age. Keep the last report dot visible. Disable in poor geometry, stale or conflicting conditions. |
| Dashed route with an outlined destination | A modeled remaining sea path to the declared or inferred port. Label the destination evidence separately from the geometry. A supplied voyage plan has its own “Filed plan” style and revision. |
| No progress bar | An end, route or latest projection is unsupported. Retain the report, reliable track sections and raw declaration. |

**Worked example for the interface.** MV Northlight is fictional. Its 33 half-hourly positions describe a synthetic 274.1 nm leg between the approaches to [Rotterdam](https://www.portofrotterdam.com/sites/default/files/2026-02/port-information-guide.pdf#page=3) and the [Port of Tyne](https://www.legislation.gov.uk/uksi/2026/1088/schedules/made?view=plain). The coast comes from [Natural Earth via world-atlas](https://github.com/topojson/world-atlas). The line illustrates how to read a route and has no navigational authority.

At 11:30 UTC the example has 162.8 nm of connected track. Remove reception from 04:00 to 07:00 and it drops to 111.3 nm. The ship still matches the same place on the modeled route, so the estimate stays at 59%. Change the declaration to “FOR ORDERS” and the destination, remaining path, percentage and arrival estimate disappear. The simulated course is a true bearing. The bow rotates to the corresponding projected screen direction. In production, show course separately from measured heading.

## Evidence from the live service

I compared two signed-out [fleet responses](https://reentry.xn--pav-dma.tech/api/globe/vessels) 107 seconds apart. Ages below are HTTP response Date minus each normalized `seenAt`. Times are UTC. These sample ages tell us how old the data were at read time. They cannot establish geographic error or long-run service levels.

| Statistic | 20:37:37 | 20:39:24 |
|---|---:|---:|
| Fleet records | 1,850 | 1,850 |
| Provider network active count | 46,665 | 46,738 |
| Snapshot checked | 20:35:17.825 | 20:38:45.783 |
| Median fix age | 5m 00s | 1m 52s |
| 95th percentile age | 27m 47s | 24m 18s |
| Reports older than 90 s | 1,850 | 1,342 |
| Reports older than 15 min | 230 | 191 |
| Reports older than 1 h | 24 | 23 |
| Eligible by speed, direction and navigation-status rules but older than 90 s | 1,286 | 798 |
| Blank destination / blank ETA | 21 / 148 | 20 / 145 |
| Exact text “FOR ORDERS” | 22 | 21 |
| Records over the global DEM filter threshold in an offline replay | 31 | 29 |

**Fleet churn.** 1,707 IDs overlapped, 143 were new, 143 dropped and 361 shared IDs had the same timestamp. A missing ID can simply lose a sampling slot. The network counter covers a different population from the filtered commercial subset. Neither number is a denominator for worldwide tracking coverage.

**One consequential trace.** A selected tanker, GEORGIY BRUSILOV, declared “FOR ORDERS.” The live UI initially showed 273 points and 382 nm. A subsequent [Reentry detail response](https://reentry.xn--pav-dma.tech/api/globe/entity/vessel/212770000) at 20:39:24 returned 273 source points, 274 plotted pairs including the appended fix, and 383 nm. A [direct Open Waters track](https://ais.openwaters.io/v1/vessels/212770000/track) for a window ending at 20:40:14 had 274 points, with the last fix at 20:39:24. The provider marked it simplified. After reversing coordinate order and applying Reentry's `toFixed(5)`, 272 coordinate pairs matched by index, including every break endpoint below. Indices 0 and 272 differed between reads. I used Reentry's geometry for all distances.

| Upstream break before index | Last to next report on 11 Dec, UTC | Gap | Straight join included today |
|---|---|---:|---:|
| 260 | 11:00:41 → 13:46:41 | 2h 46m | 41.1 nm |
| 261 | 13:46:41 → 14:19:44 | 33m 03s | 7.0 nm |
| 262 | 14:19:44 → 20:04:29 | 5h 44m 45s | 82.8 nm |

Replaying the repository's distance formula gave **382.61 nm of joined segments, including 130.93 nm across reception gaps**. Removing those joins leaves **251.68 nm** on the remaining segments, about 66% of the displayed total. This does not establish how far the ship really sailed in the gaps. A suitable card would show “≈252 nm of connected track · 3 gaps · next port unknown · FOR ORDERS.” No arrival countdown or percent. The first point of the lookback is not evidence of departure.

**Two valid-looking positions.** At the second fleet request the same ship's position timestamp was 20:38:18. Detail reported 20:39:24, about 584 meters away. These can both be legitimate observations. The distinction matters because a later-arriving older response can pull the card or marker backward.

**How to repeat.** Save the response Date and JSON from two non-forced reads. Join by ID and compare `seenAt`, including unchanged IDs. Sort ages and use the rounded index `p × (n − 1)`. For the DEM check, decode the shipped 2048 × 1024 PNG as Terrarium, round to Int16 meters and call [the same bilinear sampler](../src/features/globe/terrain-conflicts.js#L38) with u = (lon + 180)/360, v = (90 − lat)/180 and longitude wrapping. Count values above 280. This measures **eligibility for exclusion when the DEM is loaded**. It cannot establish how many ships were ashore or how many the browser hid. For tracks compare matching adjacent coordinate pairs with upstream break indices before using a later response. Sum [haversineKm](../src/domain/globe-geography.js) × 0.539957 to reproduce the current calculation. Future live samples will change. Retain synthetic gap fixtures in tests instead of committing provider data.

## Why the current implementation can diverge

| Code path | Diagnosis | Correction |
|---|---|---|
| [Fleet collection](../server/globe/intel-feeds.js#L2766) | 37 configured regional boxes, 120-minute Open Waters query, optional Finnish feed, ship types 70–89, regional scoring/thinning and global cap 1,850. An earlier box wins, then Finland can overwrite without a time comparison. `corridorsCovered` counts contributing zones, not tracked voyages. | Ingest before selection. Record queried cells, truncation, age and failures. Reconcile by identity, fix time and source quality. Thin only at view time. Protect followed ships outside the cap. |
| [Feed slot](../server/globe/intel-feeds.js#L428) and [fallback](../server/globe/intel-feeds.js#L2994) | A 60 s TTL allows stale reads during refresh. A retained nonempty fleet can return as live with a new check time after a failed collection. Invalid/missing times can be replaced with now. | Separate attempted, fetched, source-reported and last-success times. Status is fresh, partial, cached, delayed, unavailable or unknown per layer and report. Never manufacture a report time. |
| [Classification](../server/globe/intel-feeds.js#L330) and [detail](../server/globe/service.js#L2324) | Type 84 or gas-like names promote LNG. Types 71–74 promote container. Detail has no container branch. Absolute draught and a 16.5 m bar imply cargo load. | Use broad AIS categories, verified registry subtype with evidence, otherwise “possible” or unknown. The second digit can indicate hazard category. Draught alone cannot establish cargo, load fraction, charterer or exposure. [USCG Class A fields](https://www.navcen.uscg.gov/ais-class-a-reports) |
| [Server search](../server/globe/service.js#L2048), [client results](../src/features/globe/workspace.js#L3691) and [Enter](../src/features/globe/workspace.js#L5296) | Server takes 600, emits `vessel:` and reads `shipClass`. Client uses `ais:` and `vesselClass`, offers generic 7–9 digit lookup and prefers stocks on Enter. | Normalize both prefixes at the boundary, deduplicate before ranking, disambiguate IMO and MMSI, and keep search independent from the draw list. |
| [Manual lookup](../src/features/globe/workspace.js#L2894) and [detail arrival](../src/features/globe/workspace.js#L2280) | Unknown identity inherits prior coordinates or 30° N, 20° E. Detail can move the camera again. The fleet buffer still comes from overview. | Pending has no position. A successful lookup creates a durable selected record and render slot, even outside the sample. Reject late selection tokens and stop old wake display immediately. |
| [Entity service](../server/globe/service.js#L2212) | The two requests share a rejecting Promise.all. Optional keys provide point fallback only in some cases. Geometry drops times and breaks, expects a line, strides before measuring, and appends a live pair by angular threshold. A track alone can set live. | Fetch independently. Preserve null, Point, LineString, gaps and aligned fields. Store and measure before drawing simplification. Append only a verified newer contiguous observation. Historical availability never implies a live fix. |
| [Client polling](../src/features/globe/workspace.js#L4074) | 45 s fleet, 90 s overview, 90 s detail cache and “60s AIS” copy diverge. First movement can slice the active trace to 40 pairs, retain old distance/count and replace the whole modal. Overview can replace newer fleet data. | Merge by event time and revision, maintain the entire leg outside the rolling render buffer, derive summary and geometry together, preserve scroll and focus. Display actual age. |
| [Fleet update](../src/features/globe/engine.js#L3698) | Incremental path skips new IDs, retains missing ones and compares incoming coordinates to animated state. Unchanged fixes can trigger another glide. Reduced motion skips the step that normally applies movement. | Diff membership explicitly. A repeated report is a no-op. Update source state and pick buffers together even with motion disabled. Keep animation state disposable. |
| [Kinematics](../src/features/globe/engine.js#L3592) | A glide ends by setting fix time to now. The elevation guard accepts unchecked intermediate steps. Obsidian or missing tiles can yield zero elevation. [Initial validation](../src/features/globe/engine.js#L1896) rejects global heights >280 m. | Preserve source time. Use navigable-water geometry only as a quality signal for reports and a hard stop for estimates. Keep conflicting observations inspectable. Remove elevation-based disappearance. |
| [Projection](../src/features/globe/engine.js#L34) | Report validation accepts up to 85°, prediction clamps to 84°, fly-to clamps to about 75.6°. A one-second test from 84.8° N, 20° E at 12 kn due east returned 84° N. | Keep geodetic coordinates independent of camera or tile coverage. Use a polar-capable globe/local projection. Never change a latitude to fit Mercator. Show unavailable chart coverage explicitly. |
| [Anomaly helper](../server/globe/live-modalities.js#L24) | A standalone speed >34 kn rule is tested but absent from the fleet merge. A fast observation alone cannot diagnose interference. | Evaluate time series, identity and source consistency. Flag suspect data and retain competing evidence without asserting a cause. |

## A position and voyage model that survives real feeds

### 1 · Keep four layers of information separate

- **Reception.** Capture provider, original source, upstream record ID, payload hash, receive time, actual position time or explicitly labeled proxy, time precision, original units, identity fields and attribution. Retain raw data only under allowed terms. Preserve associated source, timing and quality for each field. Never mix a new static report with an older coordinate and call the coordinate new.
- **Accepted report.** Normalize to WGS 84 longitude and latitude as named double-precision numbers. GeoJSON arrays are [longitude, latitude]. Convert once at any legacy [latitude, longitude] interface. Keep knots, degrees true and UTC explicit. Missing is null. Reject non-finite/out-of-domain data before casting. Preserve genuine zero course, speed, longitude and latitude. Isolate suspect default pairs without treating a square around 0°,0° as impossible geography.
- **Voyage evidence.** Link identity epochs, port events, route versions and continuous track segments. Store endpoint status, sources, effective time and when they became known. Never use a later declaration to rewrite old replay states.
- **Presentation.** Track, marker, halo, hover target, inset and card read one immutable revision. Playback and prediction are derived. Neither can modify the accepted report. Keep a distinct, inspectable reported-position layer at every zoom.

### 2 · Validate and merge

1. Keep MMSI as a nine-digit string including leading zeros. Distinguish vessel identities from other AIS station classes. Validate IMO format and check digit where available, query an IMO as IMO and maintain dated MMSI associations. Flag a reused identifier, impossible simultaneous positions or conflicting registry records. Never silently splice tracks across an identity change. [Open Waters identity behavior](https://openwaters.io/api/ais/)
2. Decode raw sentinels only in the relevant adapter. Class A examples include 181° longitude, 91° latitude, SOG 1023 in tenths of a knot, COG 3600 in tenths of a degree and heading 511. Preserve saturation and the quality flag when supplied. A high-accuracy flag describes quality at report time. Present-day error remains unknown. Some APIs already return decimal units or null. [USCG encoding](https://www.navcen.uscg.gov/ais-class-a-reports)
3. Rank compatible reports by trusted observation time, quality and source lineage. Check seconds vs milliseconds, clock skew and implausible future values. A later receipt cannot make an older fix current. Deduplicate identical reports even across relays. Keep plausible late data for ordered history. Fuse static data independently with field provenance and age. Quarantine impossible jumps for review. In a conflict retain the last uncontested point, show alternatives and suspend prediction.
4. Compute implied geodesic speed, acceleration, course change, turn rate, status consistency and separation from plausible water at the available chart resolution. Include antenna offset if a verified hull footprint is rendered. The dot anchors the reported reference point. Never snap a report onto the nearest shipping lane. A coarse land intersection may be a harbor, lock, river, lake, chart error or bad report.
5. Segment at every provider break, identity change or failed continuity check. Respect time-dependent gaps by source cadence, speed and environment. Preserve singleton fixes on both sides. Calculate distance and events before any viewport simplification. Keep turns, report times, port boundaries, closest approaches, gap ends and latest point protected. Deduplicate the current position against history by time and identity.
6. Publish an ordered snapshot and idempotent deltas with sequence numbers. Recover a missed revision by resnapshotting. Separate a removed record from a temporarily uncovered one. Keep the selected record independent of the sampled fleet and request it directly while active, subject to quota.

### 3 · Handle time explicitly

Default to **last reported position**. Use an optional separate estimate only for good, recent underway data with valid speed and course, consistent recent fixes and clear water. Start experiments with a ceiling of the smaller of two recent report intervals or 60 seconds in open water. Disable prediction near berths, locks, shore uncertainty, turns, variable speed, missing course, excessive age, conflicting identities and provider outages. The threshold is a proposal to backtest per source and vessel class. At 18 kn a 90-second straight projection covers 0.45 nm, about 833 m. It does not bound actual error.

Use [WGS 84 direct and inverse geodesics](https://geographiclib.sourceforge.io/html/js/) for distance, bearing and bounded projection. Preserve today's globe projection for all layers until a coordinated migration passes registration tests. An ellipsoidal calculation alone does not improve the raw position. A global ellipsoid swap without reprojecting coast, elevation, picking and overlays can introduce offsets.

Interpolate only between known neighboring times in contiguous playback, labeling the interpolated instant. On arrival of a fresh fix, commit the anchor immediately. Ease only a separate presentation cue for a small correction. For a large discrepancy break the line and surface the conflict. Calibrate prediction uncertainty against withheld future reports by speed, source, area and horizon. Until calibrated use age and an unavailable uncertainty label. Never imply an exact radius from a decorative glow.

### 4 · Establish the leg

**Origin.** Establish the last departure from a port call. The first coordinate in a lookback, a coverage zone, the nearest facility and a guessed loading port cannot establish departure. Prefer a dated port authority, terminal or vetted provider call, with evidence of departure. As an alternative, backfill bounded historical windows until the last supported call, a gap or the retention limit. Maintain versioned port limits, approaches, berths and anchorages. Associate vessel type and hull with appropriate facilities.

Use a state sequence of outside → approach → anchorage or berth candidate → dwell confirmed → exit pending → departed. Start calibration with multiple consistent reports showing low speed inside a berth area for 30 minutes and two subsequent outward fixes beyond a buffered boundary. Refit for short calls, ferries, tides and geography. Keep arrival, all-fast and actual departure times distinct. Do not equate anchorage, canal transit, offshore transfer, drifting or a brief fly-by with a berth visit. Carry time intervals where coverage clips entry or exit. A large gap stays unknown. If only a departure is declared, say “Declared origin.”

**Destination.** Preserve the raw AIS string and declaration time. Parse paired origin and next-call codes where valid, normalize spacing, padding and aliases, then resolve against a versioned [UN/LOCODE release](https://unlocode.unece.org/publications/) with the appropriate maritime or inland function. A location code can describe a city with a port. Use verified port geometry or a charted entrance for the endpoint. [UNECE Recommendation 16](https://unlocode.unece.org/recommendation16/)

- Treat “NLRTM” and “NL RTM” as candidates for the same location. Keep paired codes in order, and disambiguate duplicated names with country, plausible reachability and schedule. Show the candidate list if still ambiguous.
- “FOR ORDERS,” blank, anchorage instructions, broad areas, placeholder text and ambiguous offshore destinations do not resolve to a named port. Preserve the declaration. A nearest port is optional context only.
- An unambiguous declared port is still **declared**. A provider interpretation of the same text is not independent confirmation. Keep carrier schedule, port booking, modeled prediction, actual call and actual arrival distinct. AIS ETA fields need UTC validation, year rollover and explicit missing-component handling. Preserve the raw value. [IMO guidance on manual inputs](https://wwwcdn.imo.org/localresources/en/OurWork/Safety/Documents/AIS/Resolution%20A.1106%2829%29.pdf#page=10)
- A destination change creates a new intent and route revision with its own effective time. Preserve the completed wake. A subsequent confirmed port call closes the leg. Do not infer the final cargo destination from a next port.

### 5 · Estimate a sea route and progress

1. Use a dated, authorized voyage plan when available. Otherwise build a **modeled** maritime path using a provider or a curated network with sea lanes, port approaches, canals, locks, direction restrictions, land exclusions and relevant size, draught, ice and closure constraints. Record missing constraints and validity. Verify land/water continuity at the route's supported scale. A generic great circle, the nearest hub and Reentry's strategic corridors cannot establish an individual route.
2. Measure cumulative geodesic distance along that fixed route version. Project the latest high-quality report onto plausible nearby edges using cross-track distance, course, elapsed time, allowed direction and prior matched edge. Resolve self-crossings with sequence context. Hold uncertainty when parallel channels, loops, reversal or a long gap make the result ambiguous. Never move the observed marker to the matched centerline.
3. Let L be total route length and s the supported distance along it. Show **estimated route progress = 100 × s / L** with sensible rounding. Remaining route distance is L − s plus any validated rejoin segment, shown separately if significant. A 600 nm model with a report at 240 nm is 40% along the model, with 360 nm remaining. Recorded miles can differ. Keep **observed miles** as the sum of distances in accepted continuous segments. Never divide the last 24 h wake by a port-to-port straight line.
4. If only a remaining route is supported, show its estimated distance without percent. If the origin, route, fresh position or unambiguous match is missing, suppress current percentage. A historic gap can still permit a current match with strong independent evidence. Mark incomplete history. Off-route, pause progress and offer a revised estimate with change reason. Never force monotonic progress through a reversal. Distinguish reaching the approach from actual arrival and berthing.
5. Show the ship's declared ETA separately from a modeled arrival interval. Model each segment with robust recent speeds, route-specific traffic and weather if available, plus queue and handling delays. Suppress when unsupported. Validate on future calls held out by time and geography. Report median and p90 errors by lead time and the actual coverage of displayed intervals.

| Available evidence | Display |
|---|---|
| Current report, confirmed departure, declared next port, credible full route and match | Both endpoints with their evidence labels, recorded track, dashed remainder, estimated progress and ETA basis |
| Declared next port only | Port marker, route from last report if feasible, remaining distance estimate, no full-leg percentage |
| Departure only or “FOR ORDERS” | Departure where supported, observed sections, raw intent, destination unknown |
| Stale or conflicting position | Last uncontested point and time, no advancing hull or current progress. Optional dated last estimate |
| Destination revised or vessel off route | Preserve completed track, mark superseded intent, pause percentage until new geometry is supported |
| Port call verified | Arrival time and evidence, close leg, start another only after departure evidence |

## Implementation path

**Use the richer data the existing feed already returns first.** [Open Waters' track contract](https://openwaters.io/api/ais/) includes coordinate-aligned times, speed, course, heading, navigation status, breaks and truncation metadata. Default geometry may already be simplified. Support null, Point and LineString, explicit date windows and pagination where provided. Honor availability limits and retain source attribution. The [Finnish service](https://www.digitraffic.fi/en/marine-traffic/) provides a regional cross-check. Verify shared upstream lineage before claiming independent corroboration.

| Option | Value | Decision rule |
|---|---|---|
| Current feeds + normalized history | Fixes continuity now. Enables retrospective port inference where the track and port data support it. | Ship this first. Publish coverage by cell, class and age, and allow unknowns. |
| Selected-vessel enrichment | Trial [Searoutes position](https://developer.searoutes.com/reference/getvesselpositionbyimo) for recent origin call, raw and resolved destination and ETA, plus [sea-route geometry](https://developer.searoutes.com/reference/getsearoute). The API documents omission of unresolved origins and speed in km/h. | Compare with current data-key options using actual contracted products and credits. Normalize units. Request only on selection or follow. Never describe a computed route as the bridge's plan. |
| Fleet-wide continuity | Evaluate licensed terrestrial plus satellite coverage and historical port-call feeds against independently dated port records. Existing optional point lookups do not provide this alone. | Expand only after a blind comparison by region, ocean/coast, vessel type, time, latency, replay availability, misidentification, rights and cost per resolved call. No vendor was purchased or tested on a paid tier. |

Before persisting, combining or redistributing data, verify commercial eligibility, individual source licenses, retention, export rights, attribution, quotas and geographic restrictions. Carry credits through UI, caches and images. A link to VesselFinder does not identify an Open Waters or Digitraffic observation. [Open Waters terms overview](https://openwaters.io/ais/) · [Access tiers](https://openwaters.io/ais/pricing/)

### Suggested boundaries

| Component to add | Responsibility |
|---|---|
| `server/globe/ais-adapters.js` | Provider-specific parsing, time/units, declared fields, provenance, retries and source health. Treat provider failures independently. |
| `server/globe/voyage-store.js` | Append permitted observations and revisions. Use the existing SQLite migration practice for a bounded pilot. Index reports by identity epoch and fix time, deduplicate on provider record key, store retention metadata and expire under source rules. Keep high-frequency fixes outside the event archive. |
| `src/domain/globe-voyage.js` | Pure validation, continuity, identity resolution interfaces, geodesics, route matching, progress and state labels. Keep transport and browser concerns separate. |
| `server/globe/voyage-service.js` | Assemble latest accepted report, segmented track, calls, intents, geometry and derived metrics. Deduplicate concurrent requests. Return independent partial results. A warm read snapshot can feed the existing facade. |
| `src/features/globe/voyage-layer.js` and inspector | Shared revision for ship instance, track, pick index, minimap, evidence and replay. Use local-coordinate geometry near ports, split dateline crossings and retain per-sample timestamps after simplification. |
| [Shared minimap](../src/domain/globe-minimap.js#L153) | Distinguish missing bounds from zero before numeric conversion. Fit the smallest wrapped longitude interval, support polar routes and draw each segment separately. Preserve the existing SSR/Journal API. |

**Contract sketch.** Keep `/api/globe/vessels` and `/api/globe/entity/vessel/:id` compatible for existing consumers. Add a versioned voyage read such as `GET /api/globe/voyages/:mmsi?at=<UTC>&cursor=<opaque>` with bounded windows. Keep public telemetry separate from a user's saved follows. Do not send a flat joined path to legacy readers when a track has gaps. Use only a single contiguous segment in that compatibility field and explicitly flag partial history.

~~~text
revision, asOfUtc, knowledgeCutoffUtc, coverage, sourceHealth[], attributions[]
identity    { vesselId, epoch, mmsi, imo?, registryEvidence[] }
position    { fixId, lon, lat, fixAt?, receivedAt, timeBasis, sogKn?, cogDeg?,
              headingDeg?, status?, qualityFlags[], sourceId } or null
segments[]  { id, fixes[], breakBefore?, observedNm, simplified, truncated }
departure   { portId?, locode?, timeRange?, status, evidence[] } or null
nextCall    { raw, locode?, declaredAt?, status, evidence[], declaredEta? } or null
route       { id, version, basis, geometry, effectiveAt, constraints[], lengthNm } or null
progress    { routeVersion, fixId, alongNm, crossTrackNm, percent?, remainingNm?,
              etaRange?, coverageFlags[], withheldReason? } or null
~~~

Order of publication matters. Persist and validate the event, derive the track revision, then publish the marker and all derived values together. The client must ignore superseded selection tokens and older sequence numbers. No replay can access evidence beyond its chosen knowledge cutoff. A late observation may improve a reconstructed historical view only if labeled as a reconstruction.

## Acceptance tests

| Fixture | Required outcome |
|---|---|
| Known MMSI, valid IMO, leading zero, malformed ID, provider timeout and late first lookup | Exactly one correct vessel result where known. No placeholder coordinate, stale camera flight, mistaken asset or wrong ship wake. |
| Same snapshot twice, then older overview after newer detail, then 143 changed members | No rewind or duplicate trace. Adds, removals, stale selection and directory count reconcile correctly. |
| One report, empty track, two timestamp arrays of different lengths, consecutive breaks, 273 points, 300+ points | Preserve singletons. Invalid array alignment fails safely. Zero drawn bridges and zero gap miles. A new point cannot trim the active leg or leave stale distance. |
| Null fields, 0° heading, 511 heading, 360° course sentinel, 0 kn, km/h source, seconds vs milliseconds | Unknown remains unknown, real zero survives, units are correct, no fabricated current timestamp. |
| High lake, fjord, lock, tidal port, below-sea-level land, 84.8° N and ±180° | Position stays faithful at every surface and LOD. Test hidden hemisphere, tilt, aspect, DPR and split minimap. No land snap, polar clamp or wraparound line. |
| Moored with drift, conflicting speed, suspect jump, outage, device sleep, reduced motion | No invented travel. Static display still commits fresh observations and hit targets. No timer reset on duplicate receipts. |
| Port transit without stopping, offshore anchorage, quick ferry, missing departure, multiple destinations, New Year ETA | No false port call. Record ambiguity and date uncertainty. Show only supported endpoints and durations. |
| Self-intersection, course reversal, closure, reroute, deviation and terminal arrival | No teleport to a later segment. Pause and re-version as needed. Confirm arrival independently. |
| Layer change, stock focus, full-screen inspector, fast A→B switch, export, permalink, fallback | One identity, route version, timestamp and attribution across every visible surface. No leaked personal data or previous vessel. |

**Measure the system in three independent ways.** Require 100% traceability and zero invalid joins on deterministic fixtures. Measure geographic rendering error against known inputs in CSS pixels and geodesic round trips. Separately publish report-age percentiles, missing/truncated coverage, confirmed port precision and recall, percentage of voyages for which the system abstains, and forecast errors on held-out calls. Where independently authorized reference positions exist, time-align them and report p50/p95/p99 separation by area and age. Evaluate any smoother against a last-report baseline at identical horizons. Provider agreement alone is not ground truth.

**Proposed rollout gate.** Shadow a stratified sample for at least 30 days and extend underrepresented groups. Label inferred calls as inferred. Require a pre-agreed precision level, for example a 95% confidence lower bound above 99% for automatically promoted port matches in each supported segment, with minimum coverage and abstention reported alongside it. If evidence is insufficient, keep the match tentative. Improvements in one trade lane must not mask regressions in another.
