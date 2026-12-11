# Globe port and coastline data

The server ships two offline datasets. The browser receives only the port matches and the path for the selected vessel.

## Port reference points

The snapshot from 11 December 2026 contains 3,824 records from the [NGA World Port Index layer hosted by the US Department of Energy](https://arcgis.netl.doe.gov/server/rest/services/Hosted/CCS_EJ_SJ_Data/FeatureServer/17). Each row in `ports.json` contains the WPI number, normalized location code where supplied, port name, alternate name, country, latitude and longitude in degrees. The count describes records. Some WPI numbers occur more than once. The resolver abstains on ambiguous matches.

Run `node scripts/build-globe-ports.mjs` to refresh from the source or pass ordered ArcGIS JSON result pages as file arguments for an offline rebuild. Review the diff before adopting a new release. No dataset downloads take place at application startup.

[The resolver](../voyage-service.js) also includes Singapore and the Port of Tyne. The Rotterdam and Tyne offshore reference points are approximate. See the [Rotterdam port information guide](https://www.portofrotterdam.com/sites/default/files/2026-02/port-information-guide.pdf#page=3) and [Tyne geographic references](https://www.legislation.gov.uk/uksi/2026/1088/schedules/made?view=plain). An approach point, a directory location, a reported vessel position and a berth are different places. The analytical model never moves the observed vessel onto an approach point.

## Coast mask

Run `node scripts/build-globe-water.mjs` to regenerate `coast-mask.gz` from the pinned [world-atlas](https://github.com/topojson/world-atlas) Natural Earth 1:10m country polygons. The uncompressed file is a north-to-south 14,400 × 7,200 bit grid. Longitude starts at −180°. Bits are packed least-significant first and set for land and sampled boundary cells.

The grid is generalized at 40 cells per degree. It can miss small obstacles, close narrow channels and disagree with higher-resolution imagery. A line through open cells establishes no safe passage. No depth, draft, traffic separation, clearance, tide, current, ice, closure, canal, bridge or berth constraints are evaluated.
