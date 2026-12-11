# Globe upgrade • 11 December 2026

This document describes the working tree. The [fidelity review](GLOBE_FIDELITY_REVIEW.md) and [voyage design](GLOBE_VOYAGES.md) record the earlier baseline and broader proposals. The local build has no production rollout or data-provider entitlement changes.

## Inspect a voyage

Open `/#/globe`, choose **More → Maritime**, then select a ship, open the vessel directory, or search for a nine-digit MMSI. You can also search by callsign, ship name, a supported IMO or an exact port code such as NLRTM. A shared `node=ais:<mmsi>` link requests the latest evidence. It does not preserve a historical snapshot.

- **Fit voyage** includes the trace and available endpoints. On short screens it folds the inspector. **Expand** brings it back. The inset shows the whole leg and **Local chart** centers recent samples on the report. At high zoom the generalized coastline is for geographic context.
- **Follow** centers new reports. Interacting with the globe releases it. Use the slider, arrow keys or adjacent buttons to replay recorded positions. **Latest** restores the latest accepted state. The map can include other layers on independent clocks.
- Mint sections connect reports. Amber rings mark breaks. The connected distance sums WGS84 geodesics within sections, excluding breaks. It describes the available history, which can include more than one leg. An isolated point has no track length.
- A port can be declared or inferred. The first point in a trace is just the start of coverage. A declaration such as “FOR ORDERS” provides no named destination. The inspector retains it without fabricating a port.
- Dashed lines are analytical open-water estimates. The displayed progress measures position along a modeled leg. It is independent of historical miles and never asserts arrival. A reported ETA, when available, comes from the declaration.

## Data flow and limits

[Feed collection](../server/globe/intel-feeds.js) reconciles commercial reports before thinning the map to at most 1,850 ships. The latest regional results support additional name and callsign searches in memory. Regional queries can be incomplete. A selected ship stays available independently of the visible sample. The UI polls at 45 seconds. Repeated polls can return the same upstream observation.

[Entity lookup](../server/globe/service.js) requests the point and up to 72 hours of [Open Waters history](https://openwaters.io/api/ais/) independently. Detail responses are cached for 40 seconds. An optional server-side `OPENWATERS_TOKEN` is used for these lookups. The provider restricts direct IMO lookup to eligible accounts. A matching local MMSI can still be resolved without that entitlement. The existing optional Datalastic and VesselFinder point fallbacks remain available. No key is required to build or test.

[Track processing](../server/globe/voyage-service.js) keeps aligned report times, original precision and provider breaks. Invalid fixes, unknown times, nonmonotone reports, gaps over 30 minutes and implausible jumps interrupt continuity. Source simplification or truncation can understate actual distance. The display treats a fix over 15 minutes old as last known. These are product thresholds, not guarantees about AIS accuracy.

A departure candidate requires a continuous moored interval of at least 30 minutes at low reported speed near one reference port, followed by reports outside its vicinity. Explicit paired port declarations are also supported. No independent port-call history, berth registry or carrier schedule has been provisioned.

[Route estimation](../server/globe/sea-path.js) uses a bounded search through a [coastline grid](../server/globe/data/README.md). It can abstain on land, near an unresolved approach, above 78° latitude, beyond 4,500 nautical miles or when the search exceeds its limits. A percentage requires a unique nearby match on a plausible origin-to-destination model. Stale, conflicting, off-route and strongly reversed movement can suppress the estimate. The model omits harbor navigation and operational constraints. It must not be used for navigation.

## Rendering and controls

The globe retains Obsidian, Topo and 3D Earth. The selected track uses the same camera and relief sampling as the globe. Projection shifts to allow space for the inspector. Terrain can retain a neighboring zoom level while its replacement fades in. Weather and infrared controls use loaded frame times. Solar lighting takes its time from a loaded weather frame, then infrared, then the current clock. Satellite positions and AIS reports have separate clocks.

The compact toolbar exposes View, Ships, Layers, More and Feed. Direct measurement uses a surface pick and a great-circle distance. A direct travel time assumes constant speed. Archive day totals cover the window independently of the display limit. Releasing the scrubber requests the latest events through that cutoff. Other layers remain on their respective clocks.

## Verification and release limits

Run `npm run check`, `npm test` and `npm run build`. [Voyage tests](../tests/globe-voyage.test.js) exercise identity, gaps, stale data, route eligibility, playback, directory pagination, archive aggregation and upstream failures. Both offline datasets were regenerated and compared byte-for-byte.

Local browser checks used a captured public overview, a captured AIS point and track and an isolated synthetic route with a deliberate break. These fixtures were kept outside production assets. Checks covered the three surfaces, solar toggle, multiple simultaneous layers, search, shared vessel link, mobile trays, directory, local chart, fit, follow, replay, timeline and narrow screens down to 320 × 568. Live subscription coverage, signed-in publication, physical-device performance, prolonged load, independent position truth and real-world progress error remain unverified. The market dossier regression tests ran with the globe suite.
