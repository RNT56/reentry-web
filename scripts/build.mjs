import { build } from "esbuild";
import { mkdir, copyFile, cp, rm } from "node:fs/promises";
import sharp from "sharp";
await rm("dist/public", { recursive: true, force: true });
await mkdir("dist/public", { recursive: true });
await build({
  entryPoints: ["src/theme-init.js"],
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2022"],
  outfile: "dist/public/theme-init.js",
});
await build({
  entryPoints: ["src/app.js"],
  bundle: true,
  minify: true,
  format: "esm",
  target: ["es2022"],
  outdir: "dist/public",
  splitting: true,
  chunkNames: "chunks/[name]-[hash]",
  legalComments: "eof",
});
await build({
  entryPoints: ["src/style.css", "src/journal.css", "src/calculator.css"],
  bundle: true,
  minify: true,
  outdir: "dist/public",
  external: ["/fonts/*"],
});
await build({
  entryPoints: {
    journal: "src/features/journal/reader.js",
    "journal-cover": "src/features/journal/cover.js",
    calculator: "src/features/calculator/public.js",
  },
  bundle: true,
  minify: true,
  format: "esm",
  target: ["es2022"],
  outdir: "dist/public",
});
await copyFile("src/index.html", "dist/public/index.html");
await cp("public", "dist/public", { recursive: true });
await Promise.all(
  [640, 1200, 1440].map((width) =>
    sharp("public/journal-tide.webp")
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 78, effort: 6 })
      .toFile(`dist/public/journal-tide-${width}.webp`),
  ),
);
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
