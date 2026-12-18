import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

export function pageAssets({ entries = {}, routes = {}, themeScript } = {}) {
  const url = (name) => entries[name]?.url || "/" + name;
  const preload = (paths) =>
    [...new Set(paths)]
      .map((href) => `<link rel="modulepreload" href="${href}">`)
      .join("");
  return {
    entries,
    routes,
    url,
    styleHint: (name) =>
      `<${url(name)}>; rel=preload; as=style; fetchpriority=high`,
    theme: themeScript
      ? `<script data-theme-init>${themeScript}</script>`
      : '<script src="/theme-init.js"></script>',
    themeHash:
      themeScript &&
      "'sha256-" +
        createHash("sha256").update(themeScript).digest("base64") +
        "'",
    head(style, script, next) {
      const imports = entries[script]?.imports || [];
      const nextFiles = next
        ? [url(next), ...(entries[next]?.imports || [])]
        : [];
      const fonts = ["geist", "manrope"]
        .map((font) => `<link rel="preload" href="/fonts/${font}.woff2" as="font" type="font/woff2" crossorigin>`)
        .join("");
      return `${fonts}<link rel="stylesheet" href="${url(style)}" fetchpriority="high">${preload([...imports, ...nextFiles])}<script type="module" src="${url(script)}"></script>`;
    },
  };
}

export async function readPageAssets(root) {
  try {
    return pageAssets(
      JSON.parse(
        await readFile(path.resolve(root, "../page-assets.json"), "utf8"),
      ),
    );
  } catch (error) {
    // Source-only tests and custom static roots can supply plain entry files.
    if (error.code !== "ENOENT") throw error;
    return pageAssets();
  }
}

export function validatePublicHTML(req, reply, body, done) {
  if (
    reply.statusCode === 200 &&
    (req.method === "GET" || req.method === "HEAD") &&
    reply.getHeader("cache-control") === "no-cache" &&
    reply.getHeader("content-type")?.startsWith("text/html") &&
    typeof body === "string"
  ) {
    const tag =
      '"' + createHash("sha256").update(body).digest("base64url") + '"';
    reply.header("ETag", "W/" + tag);
    const matches = req.headers["if-none-match"]
      ?.split(",")
      .some(
        (value) =>
          value.trim() === "*" || value.trim().replace(/^W\//, "") === tag,
      );
    if (matches) {
      reply.code(304);
      return done(null, null);
    }
  }
  done(null, body);
}
