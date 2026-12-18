import { build } from "esbuild";
import { mkdir, copyFile, cp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import sharp from "sharp";
import { buildLaunchImages } from "./launch-images.mjs";
import { routeEntries } from "../src/app/route-entries.js";

const outdir = "dist/public";
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const common = {
  bundle: true,
  minify: true,
  target: ["es2022"],
  outdir,
  entryNames: "assets/[name]-[hash]",
  metafile: true,
};
const js = {
  app: "src/app.js",
  motion: "src/features/motion/embed.js",
  workspace: "src/app/workspace.js",
  journal: "src/features/journal/reader.js",
  "journal-cover": "src/features/journal/cover.js",
  "journal-about": "src/features/journal/appearance.js",
  calculator: "src/features/calculator/public.js",
};
const css = Object.fromEntries(
  ["auth", "style", "journal", "calculator"].map((name) => [
    name,
    `src/${name}.css`,
  ]),
);
css.legal = "public/legal.css";
const routeCss = {
  globe: "src/styles/globe.css",
  politics: "src/styles/route-politics.css",
  heatmaps: "src/styles/heatmaps.css",
  markets: "src/styles/macro.css",
  owner: "src/styles/admin.css",
  studio: "src/styles/route-studio.css",
};
for (const [name, src] of Object.entries(routeCss)) {
  css["route-" + name] = src;
}
const { app, workspace, motion, ...publicPages } = js;
const views = Object.fromEntries(
  Object.entries(routeEntries).map(([name, entry]) => [
    "view-" + name,
    path.posix.join("src/app", entry),
  ]),
);
const [scripts, publicScripts, styles, theme] = await Promise.all([
  build({
    ...common,
    entryPoints: { app, workspace, motion, ...views },
    format: "esm",
    splitting: true,
    chunkNames: "chunks/[name]-[hash]",
    external: ["node:module", "node:worker_threads"],
    legalComments: "eof",
  }),
  build({
    ...common,
    entryPoints: publicPages,
    format: "esm",
    legalComments: "eof",
  }),
  build({ ...common, entryPoints: css, external: ["/fonts/*"] }),
  build({
    entryPoints: ["src/theme-init.js"],
    bundle: true,
    minify: true,
    target: common.target,
    format: "iife",
    outfile: outdir + "/theme-init.js",
    write: false,
  }),
]);
const outputs = {
  ...scripts.metafile.outputs,
  ...publicScripts.metafile.outputs,
  ...styles.metafile.outputs,
};
const url = (file) =>
  "/" + path.relative(outdir, file).split(path.sep).join("/");
const names = new Map([
  ...Object.entries({ ...js, ...views }).map(([name, src]) => [
    src,
    name + ".js",
  ]),
  ...Object.entries(css).map(([name, src]) => [src, name + ".css"]),
]);
const entries = {};
for (const [file, output] of Object.entries(outputs)) {
  const name = names.get(output.entryPoint);
  if (!name) continue;
  const dependencies = new Set();
  function visit(parent) {
    for (const reference of outputs[parent].imports) {
      if (
        reference.kind !== "import-statement" ||
        dependencies.has(reference.path)
      )
        continue;
      dependencies.add(reference.path);
      visit(reference.path);
    }
  }
  visit(file);
  entries[name] = { url: url(file), imports: [...dependencies].map(url) };
}
// The workspace already has its shared imports. Hint only the extra files a
// destination needs, so its dependencies can start alongside the route itself.
const shared = new Set(entries["workspace.js"].imports);
const routes = {};
for (const name of Object.keys(routeEntries)) {
  const entry = entries["view-" + name + ".js"];
  const styleEntry = entries["route-" + name + ".css"];
  routes[name] = [
    entry.url,
    ...entry.imports.filter((file) => !shared.has(file)),
    ...(styleEntry ? [styleEntry.url] : []),
  ];
  delete entries["view-" + name + ".js"];
  delete entries["route-" + name + ".css"];
}
const themeScript = theme.outputFiles[0].text.trim();
await writeFile(outdir + "/theme-init.js", themeScript);
await writeFile(
  "dist/page-assets.json",
  JSON.stringify({ entries, routes, themeScript }),
);
// Compress once at build time. Browsers and proxies negotiate the representation.
await Promise.all(
  Object.keys(outputs).map(async (file) => {
    const body = await readFile(file);
    if (body.length < 1024) return;
    await Promise.all([
      writeFile(
        file + ".br",
        brotliCompressSync(body, {
          params: { [constants.BROTLI_PARAM_QUALITY]: 9 },
        }),
      ),
      writeFile(file + ".gz", gzipSync(body, { level: 9 })),
    ]);
  }),
);
const template = await readFile("src/index.html", "utf8");
const launch = await buildLaunchImages(outdir);
await writeFile(
  outdir + "/index.html",
  template.replace("<!-- launch images -->", launch),
);
await cp("public", "dist/public", { recursive: true });
await Promise.all(
  [640, 1200, 1440].map((width) =>
    sharp("public/journal-tide.webp")
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 78, effort: 6 })
      .toFile(`dist/public/journal-tide-${width}.webp`),
  ),
);
await mkdir("dist/public/data", { recursive: true });
const atlasPath = "dist/public/data/countries-50m.json";
await copyFile("node_modules/world-atlas/countries-50m.json", atlasPath);
const atlasBody = await readFile(atlasPath);
await Promise.all([
  writeFile(
    atlasPath + ".br",
    brotliCompressSync(atlasBody, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 9 },
    }),
  ),
  writeFile(atlasPath + ".gz", gzipSync(atlasBody, { level: 9 })),
]);
for (const terrainJson of [
  "dist/public/data/terrain/rivers-10m.json",
  "dist/public/data/terrain/lakes-10m.json",
  "dist/public/data/terrain/hydro-labels.json",
  "dist/public/data/terrain/landforms.json",
]) {
  try {
    const body = await readFile(terrainJson);
    await Promise.all([
      writeFile(
        terrainJson + ".br",
        brotliCompressSync(body, {
          params: { [constants.BROTLI_PARAM_QUALITY]: 9 },
        }),
      ),
      writeFile(terrainJson + ".gz", gzipSync(body, { level: 9 })),
    ]);
  } catch {
    // Terrain JSONs are optional if not yet generated
  }
}
await mkdir("dist/public/fonts", { recursive: true });
await copyFile(
  "node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2",
  "dist/public/fonts/manrope.woff2",
);
for (const font of ["geist", "geist-mono"])
  await copyFile(
    `node_modules/@fontsource-variable/${font}/files/${font}-latin-wght-normal.woff2`,
    `dist/public/fonts/${font}.woff2`,
  );
for (const font of ["manrope", "geist", "geist-mono"])
  await copyFile(
    `node_modules/@fontsource-variable/${font}/LICENSE`,
    `dist/public/fonts/${font}-LICENSE.txt`,
  );
console.log("Built dist/public");
