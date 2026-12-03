import MarkdownIt from "markdown-it";
import { journalIssuerCountry } from "./journal-issuer-geography.js";
import {
  inferJournalGeography,
  validateJournalGeography,
} from "./journal-geography.js";

const markdown = new MarkdownIt({ html: false, linkify: false });
const referenceHeading =
  /^(?:sources?|references?|citations?|bibliography|further reading|footnotes?|quellen|quellennachweise|literatur|belege|fußnoten)(?:\s+(?:and|&|und)\s+(?:sources?|references?|notes?|methods?|methodology|quellen|hinweise|anmerkungen|methodik))?\s*:?$/iu;
const metadataParagraph =
  /^(?:(?:sources?|references?|citations?|quellen?)\s*:|(?:research cutoff|research date|review date|as of|all (?:amounts|values|figures)|values? (?:are|in)|currency|fiscal (?:year|\d)|recherchestand|rechercheabschluss|datenstand|stichtag|prüfdatum|werte (?:in|sind)|alle (?:werte|beträge)|währung)(?:\s|:|$))/iu;
const economicSubject =
  /\b(?:econom(?:y|ies|ic\w*)|macroeconomic\w*|central bank\w*|monetary|inflation\w*|interest rates?|rates?|tariffs?|exports?|imports?|trade|sanctions?|elections?|government\w*|parliament\w*|budgets?|fiscal|tax\w*|sovereign|debt|recession\w*|gdp|growth|invest\w*|markets?|war|conflict\w*|invasion\w*|ceasefire\w*|shipping|energy|supply chains?|migration|wirtschaft\w*|weltwirtschaft\w*|weltmarkt\w*|welthandel\w*|konjunktur\w*|zentralbank\w*|notenbank\w*|geldpolitik\w*|zinsen?|zinssatz\w*|zolle\w*|export\w*|import\w*|handel\w*|sanktion\w*|wahl\w*|regierung\w*|parlament\w*|haushalt\w*|fiskal\w*|steuer\w*|staatsanleih\w*|staatsverschuld\w*|schulden\w*|rezession\w*|bruttoinlandsprodukt\w*|bip|investition\w*|wachstum\w*|markt\w*|markte\w*|krieg\w*|konflikt\w*|waffenstillstand\w*|schifffahrt\w*|energie\w*|lieferkett\w*)\b/i;
const comparisonClause =
  /(?:^|[\s,;])(?:unlike|compared (?:with|to)|in contrast to|similar to|for example|for instance|e\.g\.|as (?:seen )?in|such as|resembles?|echoes?|recalls?|anders als|im vergleich (?:mit|zu)|ähnlich wie|zum beispiel|etwa (?:in|aus)|wie (?:in|etwa))(?:\s|,|$).*$/iu;
const normalize = (text) => text.normalize("NFKD").replace(/\p{M}/gu, "");

// Reference definitions are not ordinary Markdown paragraphs, including while a
// draft contains unfinished footnotes that markdown-it has not resolved yet.
function withoutFootnotes(body) {
  let definition = false;
  return String(body || "")
    .split(/\r?\n/)
    .filter((line) => {
      if (/^\s*\[\^[^\]]+\]:/.test(line)) {
        definition = true;
        return false;
      }
      if (definition && (!line.trim() || /^\s{2,}/.test(line))) return false;
      definition = false;
      return true;
    })
    .join("\n");
}

function readableText(tokens = [], includeLinks = true) {
  let linked = false;
  return tokens
    .map((token) => {
      if (token.type === "link_open") linked = true;
      if (token.type === "link_close") linked = false;
      if (linked && !includeLinks) return "";
      if (token.type === "text") return token.content;
      if (["softbreak", "hardbreak"].includes(token.type)) return " ";
      return "";
    })
    .join("")
    .replace(/https?:\/\/\S+/giu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function editorialBlocks(body) {
  const tokens = markdown.parse(withoutFootnotes(body), {});
  const headings = [],
    paragraphs = [];
  let referenceLevel = 0;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type === "heading_open" && token.level === 0) {
      const level = Number(token.tag.slice(1));
      if (referenceLevel && level <= referenceLevel) referenceLevel = 0;
      const text = readableText(tokens[index + 1]?.children);
      if (referenceHeading.test(text)) referenceLevel = level;
      if (!referenceLevel && text) headings.push({ text });
    }
    if (referenceLevel || token.type !== "paragraph_open" || token.level !== 0)
      continue;
    const children = tokens[index + 1]?.children;
    // A linked subject remains editorial prose when the surrounding sentence
    // contains words. A standalone reference link is not a paragraph of evidence.
    if (!/\p{L}/u.test(readableText(children, false))) continue;
    const text = readableText(children);
    if (
      referenceHeading.test(text.replace(/:$/, "")) &&
      text.split(/\s+/u).length <= 3
    ) {
      referenceLevel = 7;
      continue;
    }
    if (text && !metadataParagraph.test(text)) paragraphs.push(text);
  }
  return { headings, paragraphs };
}

function proseGeography(text) {
  // Strip comparison clauses before looking for a country so a passing example
  // cannot become an article's geographic subject. Standalone citations and
  // reference sections were already excluded during parsing.
  const sentences = text
    .replace(/\b(?:U\.S\.|US|United States)[ -]dollars?\b/giu, "dollars")
    .replace(/\bUS\$/giu, "dollars")
    .replace(/\bU\.S\.(?:A\.)?/g, "US")
    .replace(/\bU\.K\./g, "UK")
    .replace(/\bE\.U\./g, "EU")
    .split(/(?<=[.!?;])\s+/u)
    .map((sentence) => sentence.replace(comparisonClause, "").trim())
    .filter((sentence) => economicSubject.test(normalize(sentence)));
  if (!sentences.length) return { regions: [], countries: [] };
  return inferJournalGeography({ title: sentences.join(" ") });
}

export function inferJournalDraftGeography({
  title = "",
  body = "",
  symbol,
  assets = [],
  translations = {},
} = {}) {
  const countries = new Set(),
    regions = new Set();
  const editorialAssets = assets.some((asset) => asset.symbol === symbol)
    ? assets
    : [{ symbol }, ...assets];
  const editorialTitle = [title, translations?.de?.title]
    .filter(Boolean)
    .join(" ");
  for (const asset of editorialAssets) {
    const country = journalIssuerCountry({ ...asset, title: editorialTitle });
    if (country) countries.add(country);
  }
  for (const manuscript of [{ title, body }, translations?.de].filter(
    Boolean,
  )) {
    const { headings, paragraphs } = editorialBlocks(manuscript.body);
    const focus = inferJournalGeography({
      title: manuscript.title,
      sections: headings,
      symbol,
      assets,
    });
    focus.countries.forEach((country) => countries.add(country));
    focus.regions.forEach((region) => regions.add(region));
    const countryEvidence = new Map(),
      regionEvidence = new Map();
    paragraphs.forEach((paragraph, index) => {
      const evidence = proseGeography(paragraph);
      const weight = index < 2 ? 2 : 1;
      for (const country of evidence.countries)
        countryEvidence.set(
          country,
          (countryEvidence.get(country) || 0) + weight,
        );
      for (const region of evidence.regions)
        regionEvidence.set(region, (regionEvidence.get(region) || 0) + weight);
    });
    for (const [country, evidence] of countryEvidence)
      if (evidence >= 2) countries.add(country);
    for (const [region, evidence] of regionEvidence)
      if (evidence >= 2) regions.add(region);
  }
  return validateJournalGeography({
    countries: [...countries],
    regions: [...regions],
  });
}
