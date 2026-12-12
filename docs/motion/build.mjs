// Bundle this review separately from the public app. All assets stay local,
// including the original Journal cover and the map drawn by the Globe.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { feature } from "topojson-client";
import { GLOBE_NODES } from "../../src/domain/globe-catalog.js";
import { renderMiniMapSVG } from "../../src/domain/globe-minimap.js";
import { brandMark } from "../../src/shared/brand.js";
import { icon } from "../../src/shared/icons.js";

const local = (path) => new URL(path, import.meta.url);
const read = (path) => readFile(local(path), "utf8");
const modules = "../../node_modules/";
const url = async (path, type) =>
  "data:" + type + ";base64," + (await readFile(local(path), "base64"));
const topo = JSON.parse(
  await read(modules + "world-atlas/countries-110m.json"),
);
const hub = GLOBE_NODES.find((node) => node.id === "rotterdam");
const map = renderMiniMapSVG({
  countriesGeo: feature(topo, topo.objects.countries),
  centerLat: hub.lat,
  centerLon: hub.lon,
  spanLat: 12,
  spanLon: 20,
  accent: "#94efcc",
  markers: [{ ...hub, label: hub.shortName }],
  showLabels: true,
  ariaLabel: "Location of Rotterdam in the Netherlands",
  width: 380,
  height: 137,
});
const source = await read("../../content/journal/2026-11-15/01-intel.md");
const assets = {
  map,
  name: hub.name,
  cargo: hub.cargoMix,
  tide: await url("../../public/journal-tide.webp", "image/webp"),
  article: {
    title: source.split("\n")[0].slice(2),
    excerpt: source.split("\n\n")[1].split(". ")[0] + ".",
  },
};
const bundle = await build({
  entryPoints: [fileURLToPath(local("exhibition.js"))],
  write: false,
  bundle: true,
  format: "iife",
  minify: true,
  target: "es2022",
  loader: { ".webp": "dataurl" },
  define: { ARTWORK: JSON.stringify(assets) },
});
let fonts = "";
for (const name of ["geist", "geist-mono", "manrope"]) {
  const face = await url(
    modules +
      "@fontsource-variable/" +
      name +
      "/files/" +
      name +
      "-latin-wght-normal.woff2",
    "font/woff2",
  );
  fonts +=
    "@font-face{font-family:" +
    name +
    ";font-weight:100 900;src:url(" +
    face +
    ") format('woff2');}";
}
const licenses = await Promise.all(
  [
    "three/LICENSE",
    ...["geist", "geist-mono", "manrope"].map(
      (f) => "@fontsource-variable/" + f + "/LICENSE",
    ),
  ].map((path) => read(modules + path)),
);
const html = (await read("template.html"))
  .replace(
    "<!-- css -->",
    () => "<style>" + fonts + '</style><style id="styles"></style>',
  )
  .replace("<!-- brand -->", brandMark())
  .replace(/<!-- icon (\w+) -->/g, (_, name) => icon(name))
  .replace(
    "<!-- js -->",
    () =>
      "<script>" +
      bundle.outputFiles[0].text.replaceAll(/<\/script/gi, "<\\/script") +
      "</script>",
  );
const css = await read("exhibition.css");
const dest = process.argv[2] || fileURLToPath(local("reentry-in-motion.html"));
await writeFile(
  dest,
  html.replace(
    '<style id="styles"></style>',
    () => "<style>" + css + "</style>",
  ) +
    "\n<!-- " +
    licenses.join("\n").replaceAll("--", "–") +
    " -->\n",
);
console.log(dest);
