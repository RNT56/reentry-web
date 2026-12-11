// Rebuild the offline routing mask from the pinned Natural Earth 1:10m atlas.
// Equirectangular cells, north to south. A set bit means land or shoreline.
import { feature } from "topojson-client";
import atlas from "world-atlas/countries-10m.json" with { type: "json" };
import { gzipSync } from "node:zlib";
import { writeFileSync } from "node:fs";
const scale = 40,
  width = 360 * scale,
  height = 180 * scale;
const mask = new Uint8Array((width * height) / 8);
function block(x, y) {
  if (y < 0 || y >= height || x < 0 || x >= width) return;
  const i = y * width + x;
  mask[i >> 3] |= 1 << (i & 7);
}
function paint(polygon) {
  const rows = new Map();
  for (const ring of polygon) {
    for (let i = 1; i < ring.length; i++) {
      const [a, b] = ring[i - 1],
        [c, d] = ring[i];
      const x = (a + 180) * scale,
        y = (90 - b) * scale,
        dx = (c - a) * scale,
        dy = (b - d) * scale;
      const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 2);
      for (let j = 0; j < steps; j++)
        block(Math.floor(x + (dx * j) / steps), Math.floor(y + (dy * j) / steps));
      for (let r = Math.ceil(Math.min(y, y + dy) - 0.5); r < Math.max(y, y + dy) - 0.5; r++) {
        if (!rows.has(r)) rows.set(r, []);
        rows.get(r).push(x + (dx * (r + 0.5 - y)) / dy);
      }
    }
  }
  for (const [y, xs] of rows) {
    xs.sort((a, b) => a - b);
    for (let k = 1; k < xs.length; k += 2)
      for (let x = Math.floor(xs[k - 1]); x <= xs[k]; x++) block(x, y);
  }
}
for (const { geometry: g } of feature(atlas, atlas.objects.countries).features) {
  if (g.type === "MultiPolygon") g.coordinates.forEach(paint);
  else if (g.type === "Polygon") paint(g.coordinates);
}
writeFileSync(
  new URL("../server/globe/data/coast-mask.gz", import.meta.url),
  gzipSync(mask, { level: 9 }),
);
