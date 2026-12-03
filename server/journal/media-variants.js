import { createHash } from "node:crypto";
import sharp from "sharp";
import { fail } from "../platform/util.js";

import { mediaVariantWidths } from "../../src/domain/article-media.js";

async function resizeImage(content, width) {
  const result = await sharp(content, { limitInputPixels: 32000000 })
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 80, effort: 4 })
    .toBuffer({ resolveWithObject: true });
  return {
    content: result.data,
    width: result.info.width,
    height: result.info.height,
    mime: "image/webp",
  };
}

// A per-app cache bounds retained bytes and work. Busy requests never create a queue.
export function createMediaVariants({
  maxBytes = 32 * 1024 * 1024,
  maxEntries = 64,
  maxActive = 2,
  resize = resizeImage,
} = {}) {
  const cache = new Map(),
    pending = new Map();
  let bytes = 0;
  return {
    async get(content, width) {
      if (!mediaVariantWidths.includes(width))
        throw fail("Choose an image width of 480 or 960 pixels.");
      const key =
        createHash("sha256").update(content).digest("hex") + ":webp:" + width;
      const cached = cache.get(key);
      if (cached) {
        cache.delete(key);
        cache.set(key, cached);
        return cached;
      }
      if (pending.has(key)) return pending.get(key);
      if (pending.size >= maxActive) return null;
      const operation = (async () => {
        const result = await resize(content, width);
        const variant = {
          ...result,
          etag:
            '"' +
            createHash("sha256")
              .update("webp:" + width + ":")
              .update(result.content)
              .digest("hex") +
            '"',
        };
        if (variant.content.length <= maxBytes && maxEntries > 0) {
          while (
            cache.size &&
            (bytes + variant.content.length > maxBytes ||
              cache.size >= maxEntries)
          ) {
            const oldest = cache.keys().next().value;
            bytes -= cache.get(oldest).content.length;
            cache.delete(oldest);
          }
          cache.set(key, variant);
          bytes += variant.content.length;
        }
        return variant;
      })();
      pending.set(key, operation);
      try {
        return await operation;
      } finally {
        pending.delete(key);
      }
    },
    clear() {
      cache.clear();
      bytes = 0;
    },
  };
}
