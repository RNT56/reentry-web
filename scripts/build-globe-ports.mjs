// Feed maintenance only. The runtime reads the versioned snapshot without network requests.
import { readFile, writeFile } from "node:fs/promises";
import { isFix } from "../src/domain/globe-voyage.js";
const source =
  "https://arcgis.netl.doe.gov/server/rest/services/Hosted/CCS_EJ_SJ_Data/FeatureServer/17/query";
const files = process.argv.slice(2);
const rows = [];
for (let i = 0; ; i++) {
  const params = new URLSearchParams({
    where: "1=1",
    outFields: "wpinumber,unlocode,main_port_name,alternate_name,wpi_cc",
    returnGeometry: "true",
    outSR: "4326",
    orderByFields: "objectid ASC",
    resultOffset: String(rows.length),
    resultRecordCount: "2000",
    f: "json",
  });
  const page = files.length
    ? JSON.parse(await readFile(files[i], "utf8"))
    : await (await fetch(source + "?" + params, { signal: AbortSignal.timeout(30000) })).json();
  if (!Array.isArray(page.features) || page.error) throw Error("Port index request failed");
  for (const { attributes: a, geometry: g } of page.features) {
    if (!a.main_port_name || !isFix({ lat: g.y, lon: g.x })) throw Error("Unusable port record");
    rows.push([
      a.wpinumber,
      (a.unlocode || "").replace(/\s/g, ""),
      a.main_port_name,
      a.alternate_name || "",
      a.wpi_cc,
      +g.y.toFixed(6),
      +g.x.toFixed(6),
    ]);
  }
  if (files.length ? i + 1 === files.length : !page.exceededTransferLimit) break;
  if (!page.features.length || rows.length > 30000) throw Error("Unexpected paging");
}
if (rows.length < 3500 || new Set(rows.map((r) => JSON.stringify(r))).size !== rows.length)
  throw Error("Incomplete or overlapping port export");
rows.sort((a, b) => a[0] - b[0]);
await writeFile(
  new URL("../server/globe/data/ports.json", import.meta.url),
  "[\n" + rows.map((row) => JSON.stringify(row)).join(",\n") + "\n]\n",
);
