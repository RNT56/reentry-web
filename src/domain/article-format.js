import MarkdownIt from "markdown-it";
import { validateMedia, renderMedia, mediaText } from "./article-media.js";

const markdown = new MarkdownIt({
  html: false,
  breaks: true,
  linkify: false,
  typographer: false,
});
const escape = markdown.utils.escapeHtml;
const renderFence = markdown.renderer.rules.fence;
markdown.renderer.rules.fence = (tokens, index, options, env, self) => {
  if (tokens[index].info.trim() !== "reentry-media")
    return renderFence(tokens, index, options, env, self);
  try {
    const media = JSON.parse(tokens[index].content);
    const html = renderMedia(media, {
      language: env.language,
      priority: tokens[index].meta?.priorityImage === true,
      dimensions: env.imageDimensions?.[media.fileId],
      countriesGeo: env.countriesGeo || null,
    });
    const id = tokens[index].attrGet("id");
    return id ? html.replace("<figure ", `<figure id="${escape(id)}" `) : html;
  } catch {
    return `<p class="media-empty">${env.language === "de" ? "Ungültiger Medienblock" : "Invalid media block"}</p>`;
  }
};
export function articleMedia(body) {
  return markdown
    .parse(String(body), {})
    .filter((t) => t.type === "fence" && t.info.trim() === "reentry-media")
    .map((t) => validateMedia(JSON.parse(t.content)));
}
export function safeArticleLink(value) {
  if (
    typeof value !== "string" ||
    value.length > 2000 ||
    [...value].some(
      (character) => character.charCodeAt(0) <= 32 || character === "\\",
    )
  )
    return false;
  if (/^#[-\w]+$/.test(value) || /^\/journal(?:\/|\?|$)/.test(value))
    return true;
  try {
    const url = new URL(value);
    return (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}
markdown.validateLink = safeArticleLink;
markdown.renderer.rules.image = (tokens, index) =>
  escape(tokens[index].content);
markdown.renderer.rules.link_open = (tokens, index, options, env, self) => {
  const link = tokens[index];
  const href = link.attrGet("href") || "";
  link.attrSet("rel", "noopener noreferrer");
  if (/^https?:/.test(href)) link.attrSet("target", "_blank");
  if (env.language === "de" && /^\/journal(?:\/|\?|$)/.test(href)) {
    const url = new URL(href, "https://journal.invalid");
    if (
      /^\/journal(?:\/|$)/.test(url.pathname) &&
      !url.searchParams.has("lang")
    ) {
      url.searchParams.set("lang", "de");
      link.attrSet("href", url.pathname + url.search + url.hash);
    }
  }
  return self.renderToken(tokens, index, options);
};
markdown.renderer.rules.table_open = (tokens, index, options, env, self) =>
  `<div class="journal-table" role="region" aria-label="${env.language === "de" ? "Artikeltabelle" : "Article table"}" tabindex="0">${self.renderToken(tokens, index, options)}`;
markdown.renderer.rules.table_close = () => "</table></div>\n";

const inlineText = (tokens) =>
  tokens
    .map((token) => {
      if (["softbreak", "hardbreak"].includes(token.type)) return "\n";
      if (token.children) return inlineText(token.children);
      return token.type === "text" ||
        token.type === "code_inline" ||
        token.type === "image"
        ? token.content
        : "";
    })
    .join("");
const normalized = (text) =>
  String(text || "")
    .replace(/\s+/g, " ")
    .trim();

export function formatArticle(
  body = "",
  { language = "en", imageDimensions, countriesGeo = null } = {},
) {
  const tokens = markdown.parse(String(body), {}),
    blocks = [],
    sections = [];
  let block, openingParagraph, encounteredImage;
  for (const token of tokens) {
    if (
      token.level === 0 &&
      token.map &&
      (token.nesting === 1 || token.nesting === 0)
    ) {
      const id = `passage-${blocks.length + 1}`;
      token.attrSet("id", id);
      // The title owns h1. Imported Markdown headings stay within the article hierarchy.
      if (token.type === "heading_open" && token.tag === "h1") token.tag = "h2";
      block = {
        id,
        text: "",
        startLine: token.map[0],
        endLine: token.map[1],
        heading: token.type === "heading_open",
        level: Number(token.tag.slice(1)) || 0,
      };
      blocks.push(block);
      if (token.type === "paragraph_open") openingParagraph ??= block;
      if (block.heading) sections.push(block);
    }
    if (token.type === "heading_close" && token.tag === "h1") token.tag = "h2";
    if (block && token.type === "inline")
      block.text += (block.text ? "\n" : "") + inlineText(token.children || []);
    if (block && ["fence", "code_block"].includes(token.type)) {
      if (token.info?.trim() === "reentry-media") {
        try {
          const media = validateMedia(JSON.parse(token.content));
          if (media.type === "image") {
            // Prioritize an early large illustration, while deeper figures stay lazy.
            token.meta = {
              priorityImage:
                !encounteredImage &&
                token.level === 0 &&
                blocks.length <= 3 &&
                normalized(blocks.map((b) => b.text).join(" ")).length <= 600 &&
                (imageDimensions?.[media.fileId]?.width || media.pixelWidth) >=
                  600,
            };
            encounteredImage = true;
          }
          block.text += mediaText(media);
        } catch {
          block.text += "Invalid media";
        }
      } else block.text += token.content;
    }
  }
  const plainText = blocks.map((b) => b.text).join("\n\n");
  const wordCount = plainText.trim()
    ? plainText.trim().split(/\s+/u).length
    : 0;
  const premise = normalized(
    openingParagraph?.text || blocks.find((b) => !b.heading && b.text)?.text,
  );
  const excerpt =
    premise.length <= 180
      ? premise
      : premise
          .slice(0, 180)
          .replace(/\s+\S*$/, "")
          .trimEnd() + "…";
  return {
    html: markdown.renderer.render(tokens, markdown.options, {
      language,
      imageDimensions,
      countriesGeo,
    }),
    excerpt,
    blocks,
    sections,
    plainText,
    wordCount,
    minutes: Math.max(1, Math.ceil(wordCount / 220)),
  };
}
export function articleContainsPassage(body, passage) {
  if (!normalized(passage)) return false;
  return (
    String(body).includes(passage) ||
    normalized(formatArticle(body).plainText).includes(normalized(passage))
  );
}
export function articlePassageAnchor(
  body,
  passage,
  formatted = formatArticle(body),
) {
  const needle = normalized(passage);
  const block = formatted.blocks.find((b) =>
    normalized(b.text).includes(needle),
  );
  if (block) return block.id;
  const start = String(body).indexOf(passage);
  if (start >= 0) {
    const line = String(body).slice(0, start).split("\n").length - 1;
    return (
      formatted.blocks.find((b) => b.startLine <= line && b.endLine > line)
        ?.id || null
    );
  }
  return (
    formatted.blocks.find(
      (b) => needle.startsWith(normalized(b.text)) && normalized(b.text),
    )?.id || null
  );
}

// Token line ranges preserve ordinary code examples, even when they contain fences.
export function articleMarkdown(body, origin) {
  const markdownText = (value) =>
    String(value)
      .replace(/\r?\n/g, " ")
      .replace(/[\\`*_[\]<>#]/g, "\\$&");
  const source = String(body).replace(/\r\n?/g, "\n");
  const lines = source.split("\n");
  const blocks = markdown
    .parse(source, {})
    .filter((t) => t.type === "fence" && t.info.trim() === "reentry-media");
  for (const token of blocks.reverse()) {
    let media;
    try {
      media = validateMedia(JSON.parse(token.content));
    } catch {
      continue;
    }
    const parts = [
      media.title ? "**" + markdownText(media.title) + "**" : "",
      media.caption,
      media.credit ? markdownText(media.credit) : "",
      [media.asOf, media.basis, media.unit].filter(Boolean).join(" · "),
    ].filter(Boolean);
    if (media.rows) {
      const row = (cells) =>
        "| " +
        cells
          .map((c) =>
            String(c ?? "")
              .replaceAll("|", "\\|")
              .replaceAll("\n", " "),
          )
          .join(" | ") +
        " |";
      parts.push(
        [
          row(media.columns),
          row(media.columns.map(() => "---")),
          ...media.rows.map(row),
        ].join("\n"),
      );
    }
    if (media.type === "map") {
      const items = [
        ...(media.nodes || []).map((id) => `Node: ${id}`),
        ...(media.corridors || []).map((id) => `Corridor: ${id}`),
        ...(media.theaters || []).map((id) => `Theater: ${id}`),
        ...(media.markers || []).map((mk) => `${mk.label || "Marker"} (${mk.lat.toFixed(2)}, ${mk.lon.toFixed(2)})`),
      ];
      if (items.length) parts.push(items.map((x) => "- " + markdownText(x)).join("\n"));
      const qs = new URLSearchParams(media.globeLink || {});
      parts.push(`Interactive Globe: ${origin}/#/globe${qs.size ? `?${qs}` : ""}`);
    } else if (media.nodes)
      parts.push(
        media.nodes
          .map(
            (n) =>
              "- " +
              [n.tag, n.label, n.detail]
                .filter(Boolean)
                .map(markdownText)
                .join(" — "),
          )
          .join("\n"),
      );
    if (media.type === "image")
      parts.push(
        (media.alt || "Image") +
          ": " +
          origin +
          "/journal-media/" +
          media.fileId,
      );
    if (media.type === "youtube")
      parts.push("Video: https://www.youtube.com/watch?v=" + media.videoId);
    if (media.sources.length)
      parts.push(media.sources.map((s) => s.title + ": " + s.url).join("\n"));
    lines.splice(token.map[0], token.map[1] - token.map[0], parts.join("\n\n"));
  }
  return lines.join("\n");
}
