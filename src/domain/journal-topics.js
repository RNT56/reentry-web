export const journalTopics = Object.freeze({
  semiconductors: "Semiconductors",
  software: "AI & software",
  capital: "Capital allocation",
  policy: "Governance & policy",
  digital: "Digital assets",
  macro: "Markets & macro",
  companies: "Company research",
});

// Use the editorial focus of the title and section headings for untagged editions.
export function suggestedTopics({ symbol, title, sections = [] }) {
  const subject = [title, ...sections.map((s) => s.text)].join(" ");
  const topics = [];
  if (
    /^(NVDA|INTC|AMD|ARM|AVGO|TSM|ASML)(?:\.|$)/.test(symbol) ||
    /\b(foundry|semiconductors?|chips?)\b/i.test(subject)
  )
    topics.push("semiconductors");
  if (
    /^(ANT|MSFT|PLTR|CRM|ADBE)$/.test(symbol) ||
    /\b(software|inference|claude|azure|language models?)\b/i.test(subject)
  )
    topics.push("software");
  if (
    /\b(bitcoin|crypto|digital assets?)\b/i.test(subject) ||
    symbol === "MSTR" ||
    /^(BTC|ETH)-/.test(symbol)
  )
    topics.push("digital");
  if (
    /\b(dilution|warrants?|share count|financing|capital allocation|buybacks?|shareholders?|shareholder returns?)\b/i.test(
      subject,
    )
  )
    topics.push("capital");
  if (
    /\b(governance|leadership|oversight|export|regulation|huang.s return)\b/i.test(
      subject,
    )
  )
    topics.push("policy");
  if (
    !symbol ||
    /\b(inflation|monetary policy|interest rates?|business cycle|macroeconomic)\b/i.test(
      subject,
    )
  )
    topics.push("macro");
  return topics.length ? topics : ["companies"];
}
