// Lazy in-memory loader for Natural Earth 110m countries TopoJSON -> GeoJSON
// used by server-side SSR map blocks and asset-context exposure minimaps.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { feature as topoFeature } from "topojson-client";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CANDIDATES = [
  path.resolve(__dirname, "../../node_modules/world-atlas/countries-110m.json"),
  path.resolve(__dirname, "../../node_modules/world-atlas/countries-50m.json"),
  path.resolve(__dirname, "../../dist/public/data/countries-50m.json"),
];

let cachedGeo = null;
let loadAttempted = false;

export function getWorldCountriesGeo() {
  if (cachedGeo || loadAttempted) return cachedGeo;
  loadAttempted = true;
  for (const filePath of CANDIDATES) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const topo = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (topo?.objects?.countries) {
        cachedGeo = topoFeature(topo, topo.objects.countries);
        return cachedGeo;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}
