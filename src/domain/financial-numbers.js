const languages = new Set(["en", "de"]);
const groupingSpace = "[ \\u00a0\\u202f]";
const numericToken =
  /[+−-]?(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?|\d(?:[\d.,]*\d)?)/gu;
const protectedPatterns = [
  /(`+)[\s\S]*?(?<!`)\1(?!`)/gu,
  /^(?: {4}|\t)[^\r\n]*/gmu,
  /\]\((?:\\.|[^)\r\n])*\)/gu,
  /^ {0,3}\[[^\]\r\n]+\]:[^\r\n]*/gmu,
  /\b(?:https?:\/\/|www\.)[^\s<>]+/giu,
  /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/giu,
  /<[^>\r\n]*>/gu,
  /\[\^?\s*\d+(?:[.,]\d+)*(?:\s*[,;–-]\s*\d+(?:[.,]\d+)*)*\s*\]/gu,
  /\b\d{1,4}[-/]\d{1,2}[-/]\d{1,4}\b/gu,
  /\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/gu,
];
const identifierLabel =
  /\b(?:version|ver|v|revision|rev|build|release|chapter|section|figure|fig|table|page|reference|ref|note|footnote|exhibit|item|paragraph|document|record|transaction|receipt|ticket|commit|hash|date|year|quarter|code|eventkey|id|identifier|account|invoice|order|form|schema|protocol|model|api|route|port|ip|isbn|isin|cik|cusip|abschnitt|kapitel|abbildung|tabelle|seite|referenz|datum|jahr|quartal|kennung|konto|auftrag|modell)\s*(?:[#:=-]\s*)?$/iu;
const financialWords =
  /\b(?:revenue|sales|profit|earnings|income|cashflow|cash|margin|price|valuation|dividend|yield|debt|equity|capital|shares|eps|ebitda|ebit|umsatz|erlös|erlöse|gewinn|ertrag|erträge|cashflow|marge|kurs|preis|bewertung|dividende|rendite|schulden|eigenkapital|kapital|aktien)\b/iu;
const currencyBefore =
  /(?:[$€£¥]|\b(?:USD|EUR|GBP|JPY|CHF|CAD|AUD|CNY|SEK|NOK|DKK))\s*$/iu;
const financialSuffix =
  /^\s*(?:%|‰|×|x\b|percent\b|per cent\b|prozent\b|bps\b|basis points?\b|basispunkte?\b|billion[s]?\b|million[s]?\b|trillion[s]?\b|thousand[s]?\b|milliarden?\b|millionen?\b|billionen?\b|tausend\b|bn\b|mn\b|mrd\.?\b|mio\.?\b|USD\b|EUR\b|GBP\b|JPY\b|CHF\b|CAD\b|AUD\b|CNY\b)/iu;

function fencedCodeRanges(text) {
  const openings = /^ {0,3}(`{3,}|~{3,})[^\r\n]*(?:\r?\n|$)/gm;
  const ranges = [];
  let opening;
  while ((opening = openings.exec(text))) {
    const delimiter = opening[1];
    const closing = new RegExp(
      `^ {0,3}${delimiter[0]}{${delimiter.length},}[ \\t]*(?:\\r?$)`,
      "gm",
    );
    closing.lastIndex = openings.lastIndex;
    const match = closing.exec(text);
    const end = match ? match.index + match[0].length : text.length;
    ranges.push({ start: opening.index, end });
    openings.lastIndex = end;
  }
  return ranges;
}

function checkLanguages(sourceLanguage, targetLanguage) {
  if (!languages.has(sourceLanguage) || !languages.has(targetLanguage))
    throw new RangeError(
      "Financial number languages must be English or German.",
    );
}

// Use only for a known amount. Integer and fractional digits are retained as
// strings, including trailing zeros and values beyond JavaScript's safe range.
export function localizeFinancialNumber(value, sourceLanguage, targetLanguage) {
  checkLanguages(sourceLanguage, targetLanguage);
  if (typeof value !== "string" || sourceLanguage === targetLanguage)
    return value;
  const decimal = sourceLanguage === "en" ? "." : ",";
  const group = sourceLanguage === "en" ? "," : ".";
  const escapedDecimal = decimal === "." ? "\\." : decimal;
  const escapedGroup = group === "." ? "\\." : group;
  const pattern = new RegExp(
    `^([+−-]?)((?:[1-9]\\d{0,2}(?:${escapedGroup}\\d{3})+|[1-9]\\d{0,2}(?:${groupingSpace}\\d{3})+|(?:0|[1-9]\\d*)))(?:${escapedDecimal}(\\d+))?$`,
    "u",
  );
  const match = pattern.exec(value);
  if (!match) return value;
  const [, sign, integer, fraction] = match;
  const targetDecimal = targetLanguage === "en" ? "." : ",";
  const targetGroup = targetLanguage === "en" ? "," : ".";
  return (
    sign +
    integer.replaceAll(group, targetGroup) +
    (fraction === undefined ? "" : targetDecimal + fraction)
  );
}

// Prose requires an explicit financial context. Set numericCell only for a
// figure cell already known to contain an amount, never an ID or category.
export function localizeTranslationNumbers(
  text,
  sourceLanguage,
  targetLanguage,
  { numericCell = false } = {},
) {
  checkLanguages(sourceLanguage, targetLanguage);
  if (typeof text !== "string" || sourceLanguage === targetLanguage)
    return text;
  if (numericCell) {
    const match = /^(\s*)([\s\S]*?)(\s*)$/u.exec(text);
    const localized = localizeFinancialNumber(
      match[2],
      sourceLanguage,
      targetLanguage,
    );
    if (localized !== match[2]) return match[1] + localized + match[3];
  }
  const protectedRanges = [
    ...fencedCodeRanges(text),
    ...protectedPatterns.flatMap((pattern) =>
      [...text.matchAll(pattern)].map((match) => ({
        start: match.index,
        end: match.index + match[0].length,
      })),
    ),
  ].sort((a, b) => a.start - b.start);
  let protectedIndex = 0;
  return text.replace(numericToken, (value, offset) => {
    while (
      protectedIndex < protectedRanges.length &&
      protectedRanges[protectedIndex].end <= offset
    )
      protectedIndex++;
    if (
      protectedRanges[protectedIndex]?.start < offset + value.length &&
      protectedRanges[protectedIndex]?.end > offset
    )
      return value;
    const before = text.slice(0, offset);
    const after = text.slice(offset + value.length);
    // Adjacent letters and punctuation identify versions, paths and IDs. A
    // recognised unit may be attached directly, as in 1.25bn or 1.25x.
    if (
      (/[\p{L}\p{N}_./:+−-]$/u.test(before) && !currencyBefore.test(before)) ||
      /^[\p{N}_/:+−-]/u.test(after) ||
      (/^\p{L}/u.test(after) && !financialSuffix.test(after)) ||
      identifierLabel.test(before.slice(-50))
    )
      return value;
    const explicitAmount =
      currencyBefore.test(before) || financialSuffix.test(after);
    if (
      !explicitAmount &&
      /^(?:(?:19|20)\d{2}\.(?:0?[1-9]|1[0-2])|(?:0?[1-9]|1[0-2])\.(?:19|20)\d{2})$/u.test(
        value,
      )
    )
      return value;
    const context = before.slice(-64) + " " + after.slice(0, 40);
    if (!explicitAmount && !financialWords.test(context)) return value;
    return localizeFinancialNumber(value, sourceLanguage, targetLanguage);
  });
}
