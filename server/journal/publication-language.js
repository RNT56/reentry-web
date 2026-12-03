import MarkdownIt from "markdown-it";
import { fail } from "../platform/util.js";

const markdown = new MarkdownIt({ html: false, breaks: true, linkify: true });
const english = new Set(
  "the and with that this these those which their they there from have has will would could should were was are its than through because while about into does not been our we it if but for of to is".split(
    " ",
  ),
);
const german = new Set(
  "der die das den dem des und nicht dass sich eine einer einem einen eines werden wird wurde wurden sind ist als auch auf aus bei für mit nach noch oder über unter vom von zum zur durch kann könnte muss sollte diese dieser dieses damit aber weil während ihre ihrer ihr sein seine wenn".split(
    " ",
  ),
);

function narrationWords(body) {
  const tokens = markdown.parse(String(body), {});
  const paragraphs = [];
  let quoteDepth = 0,
    tableDepth = 0,
    paragraph = false;
  for (const token of tokens) {
    if (token.type === "blockquote_open") quoteDepth++;
    if (token.type === "blockquote_close") quoteDepth--;
    if (token.type === "table_open") tableDepth++;
    if (token.type === "table_close") tableDepth--;
    if (token.type === "paragraph_open") paragraph = true;
    if (token.type === "paragraph_close") paragraph = false;
    if (token.type !== "inline" || !paragraph || quoteDepth || tableDepth)
      continue;
    let linkDepth = 0;
    const text = [];
    for (const child of token.children || []) {
      if (child.type === "link_open") linkDepth++;
      if (child.type === "link_close") linkDepth--;
      if (!linkDepth && child.type === "text") text.push(child.content);
    }
    paragraphs.push(text.join(" "));
  }
  return (
    paragraphs
      .join(" ")
      .replace(
        /“[^”]*”|„[^“]*“|«[^»]*»|"[^"]*"|(?<!\p{L})'[^'\n]+'(?!\p{L})/gu,
        " ",
      )
      .normalize("NFKC")
      .toLowerCase()
      .match(/\p{L}+/gu) || []
  );
}

// A strong opposite-language signal requires substantial narration, many function
// words and several distinct markers. Names, numerical data and quotations alone
// cannot satisfy it. Ambiguous articles remain available for the author's review.
export function unmistakableNarrationLanguage(body) {
  const words = narrationWords(body);
  if (words.length < 60) return null;
  const hits = (dictionary) => words.filter((word) => dictionary.has(word));
  const en = hits(english),
    de = hits(german);
  const strong = (opposite, expected) =>
    opposite.length >= 18 &&
    new Set(opposite).size >= 7 &&
    opposite.length >= Math.max(1, expected.length) * 8 &&
    expected.length <= 3;
  if (strong(en, de)) return "en";
  if (strong(de, en)) return "de";
  return null;
}

export function requirePublicationLanguages(englishBody, germanBody) {
  if (unmistakableNarrationLanguage(germanBody) === "en")
    throw fail(
      "The German article still contains English narration. Translate the article before publishing.",
    );
  if (unmistakableNarrationLanguage(englishBody) === "de")
    throw fail(
      "The English article still contains German narration. Translate the article before publishing.",
    );
}
