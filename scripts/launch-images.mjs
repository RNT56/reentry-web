import { mkdir } from "node:fs/promises";
import sharp from "sharp";

// Safari matches launch artwork against screen dimensions in portrait points,
// then needs an exact pixel match for the current launch orientation.
const screens = [
  [320, 568, 2],
  [375, 667, 2],
  [375, 812, 3],
  [390, 844, 3],
  [393, 852, 3],
  [402, 874, 3],
  [414, 736, 3],
  [414, 896, 2],
  [414, 896, 3],
  [420, 912, 3],
  [428, 926, 3],
  [430, 932, 3],
  [440, 956, 3],
  [744, 1133, 2],
  [768, 1024, 2],
  [810, 1080, 2],
  [820, 1180, 2],
  [834, 1112, 2],
  [834, 1194, 2],
  [834, 1210, 2],
  [1024, 1366, 2],
  [1032, 1376, 2],
];

export async function buildLaunchImages(outdir, devices = screens) {
  const links = [];
  await mkdir(outdir + "/launch", { recursive: true });
  // Reuse the bundled mark at a fixed optical size. Render sequentially so
  // the deploy host only needs to hold one full-size surface at a time.
  const marks = new Map();
  for (const [w, h, ratio] of devices) {
    const size = (w >= 700 ? 108 : 84) * ratio;
    if (!marks.has(size))
      marks.set(
        size,
        await sharp("public/reentry-mark.svg", { density: 432 })
          .resize(size, size)
          .png()
          .toBuffer(),
      );
    for (const orientation of ["portrait", "landscape"]) {
      const portrait = orientation === "portrait";
      const width = (portrait ? w : h) * ratio;
      const height = (portrait ? h : w) * ratio;
      const href = `/launch/${width}x${height}.png`;
      await sharp({
        create: { width, height, channels: 3, background: "#101412" },
      })
        .composite([{ input: marks.get(size), gravity: "center" }])
        .removeAlpha()
        .png({ compressionLevel: 6 })
        .toFile(outdir + href);
      const media = `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: ${orientation})`;
      links.push(
        `<link rel="apple-touch-startup-image" media="${media}" href="${href}">`,
      );
    }
  }
  return links.join("\n");
}
